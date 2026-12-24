"""Wallet top-up, Fapshi settlement, ledger idempotency and refunds."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.core.exceptions import ImproperlyConfigured
from django.utils import timezone

from apps.ads import payments, services
from apps.ads.models import (
    AdvertisingAuditLog,
    AdvertisingInvoice,
    AdvertisingTopUp,
    AdvertisingTransaction,
    AdvertisingWallet,
)
from apps.payments import fapshi
from apps.payments.fapshi import (
    FapshiRejected,
    FapshiUnavailable,
    FapshiValidationRejected,
)
from apps.payments.models import PaymentTransaction

from .conftest import PASSWORD, API, fund_wallet, make_user

pytestmark = pytest.mark.django_db


def _start_topup(monkeypatch, seller, *, amount="5000", trans_id="tx_topup_1", phone="670000001"):
    calls = []

    def fake_direct_pay(**kwargs):
        calls.append(kwargs)
        if isinstance(trans_id, Exception):
            raise trans_id
        return trans_id

    monkeypatch.setattr(fapshi, "direct_pay", fake_direct_pay)
    summary = payments.initiate_wallet_topup(seller, amount=amount, phone=phone)
    topup = AdvertisingTopUp.objects.filter(user=seller).latest("created_at")
    txn = PaymentTransaction.objects.filter(
        metadata__ads_wallet_topup_id=str(topup.id)
    ).latest("created_at")
    return summary, topup, txn, calls


# ── Top-up initiation ────────────────────────────────────────────────────────


def test_topup_validation_rejects_bad_amounts_and_phone(seller, monkeypatch):
    monkeypatch.setattr(
        fapshi,
        "direct_pay",
        lambda **kwargs: pytest.fail("direct_pay must not be called for invalid input"),
    )
    with pytest.raises(payments.TopUpError) as exc:
        payments.initiate_wallet_topup(seller, amount="499", phone="670000001")
    assert exc.value.code == "amount_too_low"

    with pytest.raises(payments.TopUpError) as exc:
        payments.initiate_wallet_topup(seller, amount="5000.50", phone="670000001")
    assert exc.value.code == "invalid_amount"

    with pytest.raises(payments.TopUpError) as exc:
        payments.initiate_wallet_topup(seller, amount="5000", phone="12345")
    assert exc.value.code == "invalid_phone"

    with pytest.raises(payments.TopUpError) as exc:
        payments.initiate_wallet_topup(seller, amount="10000001", phone="670000001")
    assert exc.value.code == "amount_too_high"
    assert not AdvertisingTopUp.objects.filter(user=seller).exists()


def test_initiate_topup_creates_pending_rows_and_payment_transaction(seller, monkeypatch):
    summary, topup, txn, calls = _start_topup(monkeypatch, seller, trans_id="tx_123")
    assert summary["status"] == "pending"
    assert summary["successful"] is False
    assert summary["settled"] is False
    assert summary["transaction_id"] == "tx_123"
    assert topup.status == AdvertisingTopUp.Status.PENDING
    assert topup.fapshi_trans_id == "tx_123"
    assert topup.phone_masked.startswith("670") and "****" in topup.phone_masked
    assert topup.phone_masked.endswith("01")
    assert txn.provider == "fapshi"
    assert txn.status == "pending"
    assert txn.fapshi_trans_id == "tx_123"
    assert txn.fapshi_status == "PENDING"
    assert txn.metadata["ads_wallet_topup_id"] == str(topup.id)
    assert txn.metadata["ads_wallet_id"] == str(topup.wallet_id)
    assert txn.amount == Decimal("5000.00")
    assert calls[0]["amount"] == Decimal("5000.00")
    assert calls[0]["external_id"].startswith("ads-topup-")
    # No money is credited until Fapshi confirms settlement.
    wallet = AdvertisingWallet.objects.get(pk=topup.wallet_id)
    assert wallet.balance == Decimal("0.00")
    assert wallet.total_deposited == Decimal("0.00")
    assert AdvertisingAuditLog.objects.filter(action="wallet.topup_initiated").count() == 1


def test_initiate_topup_reuses_in_flight_attempt_and_settles_if_completed(seller, monkeypatch):
    summary, topup, txn, calls = _start_topup(monkeypatch, seller, trans_id="tx_poll")
    assert len(calls) == 1

    polled = []

    def fake_details(trans_id):
        polled.append(trans_id)
        return {"status": "PENDING", "amount": 5000}

    monkeypatch.setattr(fapshi, "payment_details", fake_details)
    second = payments.initiate_wallet_topup(seller, amount="5000", phone="670000001")
    assert second["reused"] is True
    assert second["status"] == "pending"
    assert len(calls) == 1
    assert polled == ["tx_poll"]

    # Inside the per-transaction gate window the stored state is returned
    # without asking Fapshi again.
    third = payments.initiate_wallet_topup(seller, amount="5000", phone="670000001")
    assert third["reused"] is True
    assert polled == ["tx_poll"]

    # Once Fapshi reports success, the reused attempt settles the wallet.
    from django.core.cache import cache

    cache.clear()

    monkeypatch.setattr(
        fapshi,
        "payment_details",
        lambda trans_id: {"status": "SUCCESSFUL", "amount": 5000},
    )
    settled = payments.initiate_wallet_topup(seller, amount="5000", phone="670000001")
    assert settled["status"] == "successful"
    assert len(calls) == 1
    wallet = AdvertisingWallet.objects.get(user=seller)
    assert wallet.balance == Decimal("5000.00")


def test_initiate_topup_outage_leaves_unresolved_not_failed(seller, monkeypatch):
    summary, topup, txn, calls = _start_topup(
        monkeypatch, seller, trans_id=FapshiUnavailable("timeout")
    )
    assert summary["unavailable"] is True
    assert summary["status"] == "pending"
    assert topup.status == AdvertisingTopUp.Status.UNRESOLVED
    assert "reconciled automatically" in topup.error_message
    assert txn.status == "pending"
    assert txn.fapshi_status == "UNKNOWN"
    assert txn.metadata["unresolved"] is True
    assert not txn.settled_at
    assert AdvertisingWallet.objects.get(user=seller).balance == Decimal("0.00")
    assert not AdvertisingTransaction.objects.filter(user=seller).exists()

    # A second attempt is blocked with an unavailable response, not a charge.
    second = payments.initiate_wallet_topup(seller, amount="5000", phone="670000001")
    assert second["unavailable"] is True
    assert second["reused"] is True
    assert len(calls) == 1


@pytest.mark.parametrize(
    "failure,expected_status,expected_code",
    [
        (FapshiValidationRejected("bad phone"), 400, "topup_rejected"),
        (FapshiRejected("gateway refused"), 400, "topup_rejected"),
        (ImproperlyConfigured("FAPSHI_BASE_URL is not set"), 503, "topup_unavailable"),
    ],
)
def test_initiate_topup_rejections_and_missing_config_fail_safely(
    seller, monkeypatch, failure, expected_status, expected_code
):
    monkeypatch.setattr(fapshi, "direct_pay", lambda **kwargs: (_ for _ in ()).throw(failure))
    with pytest.raises(payments.TopUpError) as exc:
        payments.initiate_wallet_topup(seller, amount="5000", phone="670000001")
    assert exc.value.status_code == expected_status
    assert exc.value.code == expected_code
    if isinstance(failure, ImproperlyConfigured):
        assert "FAPSHI_BASE_URL" not in exc.value.message
    topup = AdvertisingTopUp.objects.get(user=seller)
    assert topup.status == AdvertisingTopUp.Status.FAILED
    txn = PaymentTransaction.objects.get(metadata__ads_wallet_topup_id=str(topup.id))
    assert txn.status == "failed"
    assert AdvertisingWallet.objects.get(user=seller).balance == Decimal("0.00")


# ── Applying Fapshi statuses ─────────────────────────────────────────────────


def test_apply_success_credits_once_with_ledger_and_invoice(meta_config, seller, monkeypatch):
    _, topup, txn, _ = _start_topup(monkeypatch, seller, trans_id="tx_success")
    result = payments.apply_topup_status(topup.id, "SUCCESSFUL")
    assert result["status"] == "successful"
    assert result["settled"] is True

    wallet = AdvertisingWallet.objects.get(user=seller)
    assert wallet.balance == Decimal("5000.00")
    assert wallet.total_deposited == Decimal("5000.00")
    assert wallet.reserved_balance == Decimal("0.00")
    assert wallet.total_spent == Decimal("0.00")
    assert wallet.last_topup_at is not None

    ledger = AdvertisingTransaction.objects.filter(user=seller)
    assert ledger.count() == 1
    entry = ledger.get()
    assert entry.kind == AdvertisingTransaction.Kind.TOPUP
    assert entry.amount == Decimal("5000.00")
    assert entry.balance_after == Decimal("5000.00")
    assert entry.idempotency_key == f"ads_topup:{topup.id}"
    assert entry.status == AdvertisingTransaction.Status.COMPLETED

    invoice = AdvertisingInvoice.objects.get(user=seller)
    assert invoice.kind == AdvertisingInvoice.Kind.TOPUP
    assert invoice.amount == Decimal("5000.00")
    assert invoice.status == AdvertisingInvoice.Status.PAID
    assert invoice.line_items[0]["amount"] == "5000.00"

    topup.refresh_from_db()
    txn.refresh_from_db()
    assert topup.status == AdvertisingTopUp.Status.SUCCESSFUL
    assert topup.settled_at is not None
    assert txn.status == "successful"
    assert txn.fapshi_status == "SUCCESSFUL"
    assert txn.metadata["credited"] is True

    # Replaying the same settlement changes nothing.
    payments.apply_topup_status(topup.id, "SUCCESSFUL")
    wallet.refresh_from_db()
    assert wallet.balance == Decimal("5000.00")
    assert AdvertisingTransaction.objects.filter(user=seller).count() == 1
    assert AdvertisingInvoice.objects.filter(user=seller).count() == 1
    assert (
        AdvertisingAuditLog.objects.filter(action="wallet.topup_successful").count() == 1
    )


def test_successful_topup_never_downgrades_on_stale_failure_or_pending(
    meta_config, seller, monkeypatch
):
    _, topup, txn, _ = _start_topup(monkeypatch, seller, trans_id="tx_success")
    payments.apply_topup_status(topup.id, "SUCCESSFUL")

    for stale_status in ("FAILED", "EXPIRED", "PENDING", "CREATED"):
        outcome = payments.apply_topup_status(topup.id, stale_status)
        assert outcome["status"] == "successful"
        topup.refresh_from_db()
        txn.refresh_from_db()
        assert topup.status == AdvertisingTopUp.Status.SUCCESSFUL
        assert txn.status == "successful"
        assert txn.fapshi_status == "SUCCESSFUL"
    assert AdvertisingWallet.objects.get(user=seller).balance == Decimal("5000.00")


def test_failed_or_expired_topup_is_not_resurrected_but_can_be_corrected(
    meta_config, seller, monkeypatch
):
    _, topup, txn, _ = _start_topup(monkeypatch, seller, trans_id="tx_failed")
    failed = payments.apply_topup_status(topup.id, "FAILED")
    assert failed["status"] == "failed"
    assert failed["settled"] is False  # money was not credited

    pending_attempt = payments.apply_topup_status(topup.id, "PENDING")
    assert pending_attempt["status"] == "failed"
    topup.refresh_from_db()
    txn.refresh_from_db()
    assert topup.status == AdvertisingTopUp.Status.FAILED
    assert txn.status == "failed"
    assert not AdvertisingTransaction.objects.filter(user=seller).exists()

    # An authoritative SUCCESSFUL answer corrects the top-up exactly once.
    corrected = payments.apply_topup_status(topup.id, "SUCCESSFUL")
    assert corrected["status"] == "successful"
    assert AdvertisingWallet.objects.get(user=seller).balance == Decimal("5000.00")
    payments.apply_topup_status(topup.id, "SUCCESSFUL")
    assert AdvertisingWallet.objects.get(user=seller).balance == Decimal("5000.00")
    assert AdvertisingTransaction.objects.filter(user=seller).count() == 1


def test_expired_topup_can_be_corrected_to_success(meta_config, seller, monkeypatch):
    _, topup, txn, _ = _start_topup(monkeypatch, seller, trans_id="tx_expired")
    assert payments.apply_topup_status(topup.id, "EXPIRED")["status"] == "expired"
    assert payments.apply_topup_status(topup.id, "SUCCESSFUL")["status"] == "successful"
    assert AdvertisingWallet.objects.get(user=seller).balance == Decimal("5000.00")


def test_apply_unknown_status_moves_pending_without_credit(meta_config, seller, monkeypatch):
    _, topup, txn, _ = _start_topup(monkeypatch, seller, trans_id="tx_pending")
    # Sanity: a CREATED notification keeps a pending top-up pending.
    outcome = payments.apply_topup_status(topup.id, "CREATED")
    assert outcome["status"] == "pending"
    topup.refresh_from_db()
    txn.refresh_from_db()
    assert txn.fapshi_status == "CREATED"
    assert AdvertisingWallet.objects.get(user=seller).balance == Decimal("0.00")


def test_apply_status_not_found_returns_not_found():
    import uuid

    assert payments.apply_topup_status(uuid.uuid4(), "SUCCESSFUL") == {"status": "not_found"}


# ── Webhook hint handler ─────────────────────────────────────────────────────


def test_handle_ads_transaction_fetches_details_and_never_trusts_webhook(
    meta_config, seller, monkeypatch
):
    _, topup, txn, _ = _start_topup(monkeypatch, seller, trans_id="tx_hook")
    calls = []

    def fake_details(trans_id):
        calls.append(trans_id)
        return {"status": "SUCCESSFUL", "amount": 5000}

    monkeypatch.setattr(fapshi, "payment_details", fake_details)
    outcome = payments.handle_ads_transaction(txn, "tx_hook")
    assert outcome["status"] == "processed"
    assert outcome["topup"]["status"] == "successful"
    assert calls == ["tx_hook"]
    assert AdvertisingWallet.objects.get(user=seller).balance == Decimal("5000.00")

    # Already-successful top-ups are idempotent and need no extra Fapshi poll.
    again = payments.handle_ads_transaction(txn, "tx_hook")
    assert again["status"] == "processed"
    assert calls == ["tx_hook"]
    assert AdvertisingWallet.objects.get(user=seller).balance == Decimal("5000.00")


def test_handle_ads_transaction_corrects_previously_failed_settled_txn(
    meta_config, seller, monkeypatch
):
    _, topup, txn, _ = _start_topup(monkeypatch, seller, trans_id="tx_correct")
    payments.apply_topup_status(topup.id, "FAILED")
    txn.refresh_from_db()
    assert txn.settled_at is not None
    monkeypatch.setattr(
        fapshi,
        "payment_details",
        lambda trans_id: {"status": "SUCCESSFUL", "amount": 5000},
    )
    outcome = payments.handle_ads_transaction(txn, "tx_correct")
    assert outcome["topup"]["status"] == "successful"
    topup.refresh_from_db()
    assert topup.status == AdvertisingTopUp.Status.SUCCESSFUL
    assert AdvertisingWallet.objects.get(user=seller).balance == Decimal("5000.00")


def test_handle_ads_transaction_defers_on_outage_and_flags_amount_mismatch(
    meta_config, seller, monkeypatch
):
    _, topup, txn, _ = _start_topup(monkeypatch, seller, trans_id="tx_mismatch")
    monkeypatch.setattr(
        fapshi,
        "payment_details",
        lambda trans_id: (_ for _ in ()).throw(FapshiUnavailable("down")),
    )
    assert payments.handle_ads_transaction(txn, "tx_mismatch") == {"status": "deferred"}
    topup.refresh_from_db()
    assert topup.status == AdvertisingTopUp.Status.PENDING

    monkeypatch.setattr(
        fapshi,
        "payment_details",
        lambda trans_id: (_ for _ in ()).throw(ImproperlyConfigured("missing")),
    )
    assert payments.handle_ads_transaction(txn, "tx_mismatch") == {"status": "deferred"}

    monkeypatch.setattr(
        fapshi,
        "payment_details",
        lambda trans_id: {"status": "SUCCESSFUL", "amount": 4999},
    )
    outcome = payments.handle_ads_transaction(txn, "tx_mismatch")
    assert outcome == {"status": "review_required"}
    topup.refresh_from_db()
    assert topup.status == AdvertisingTopUp.Status.UNRESOLVED
    assert "amount did not match" in topup.error_message
    assert AdvertisingWallet.objects.get(user=seller).balance == Decimal("0.00")


def test_handle_ads_transaction_ignores_unrelated_or_missing_topups(seller):
    txn = PaymentTransaction.objects.create(
        user=seller,
        external_id="other-ref",
        amount=Decimal("1000"),
        metadata={},
    )
    assert payments.handle_ads_transaction(txn, "tx") == {"status": "ignored"}

    txn.metadata = {"ads_wallet_topup_id": "00000000-0000-0000-0000-000000000000"}
    txn.save(update_fields=["metadata"])
    assert payments.handle_ads_transaction(txn, "tx") == {"status": "ignored"}


def test_handle_ads_transaction_defers_without_transaction_id(seller):
    wallet = services.get_wallet(seller)
    topup = AdvertisingTopUp.objects.create(
        wallet=wallet, user=seller, amount=Decimal("1000"), status="pending"
    )
    txn = PaymentTransaction.objects.create(
        user=seller,
        external_id="missing-trans",
        amount=Decimal("1000"),
        metadata={"ads_wallet_topup_id": str(topup.id)},
    )
    assert payments.handle_ads_transaction(txn, None) == {"status": "deferred"}


# ── Polling and reconciliation ───────────────────────────────────────────────


def test_poll_topup_uses_cache_gate_and_terminal_shortcut(seller, monkeypatch):
    _, topup, _, _ = _start_topup(monkeypatch, seller, trans_id="tx_gate")
    calls = []

    def fake_details(trans_id):
        calls.append(trans_id)
        return {"status": "PENDING", "amount": 5000}

    monkeypatch.setattr(fapshi, "payment_details", fake_details)
    from django.core.cache import cache

    cache.clear()
    first = payments.poll_topup(topup)
    assert first["status"] == "pending"
    second = payments.poll_topup(topup)
    assert second["status"] == "pending"
    assert calls == ["tx_gate"]  # second poll served from the gate/stored state

    cache.clear()
    monkeypatch.setattr(
        fapshi,
        "payment_details",
        lambda trans_id: {"status": "SUCCESSFUL", "amount": 5000},
    )
    settled = payments.poll_topup(topup)
    assert settled["status"] == "successful"
    # Terminal top-up no longer asks Fapshi at all.
    monkeypatch.setattr(
        fapshi,
        "payment_details",
        lambda trans_id: pytest.fail("terminal top-up must not poll Fapshi"),
    )
    assert payments.poll_topup(topup)["status"] == "successful"


def test_reconcile_settles_aged_pending_and_reports_outcomes(seller, other_seller, monkeypatch):
    counter = iter(["tx_rec_ok", "tx_rec_fail", "tx_rec_down", "tx_rec_recent"])

    monkeypatch.setattr(fapshi, "direct_pay", lambda **kwargs: next(counter))
    ok_summary = payments.initiate_wallet_topup(seller, amount="3000", phone="670000001")
    fail_summary = payments.initiate_wallet_topup(
        other_seller, amount="2000", phone="670000001"
    )

    down_user = make_user("down@koraa.test")
    down_summary = payments.initiate_wallet_topup(down_user, amount="1500", phone="670000001")

    unfollowable_user = make_user("unfollowable@koraa.test")
    wallet = services.get_wallet(unfollowable_user)
    unfollowable = AdvertisingTopUp.objects.create(
        wallet=wallet,
        user=unfollowable_user,
        amount=Decimal("1200"),
        currency="XAF",
        status=AdvertisingTopUp.Status.PENDING,
    )
    recent_user = make_user("recent@koraa.test")
    payments.initiate_wallet_topup(recent_user, amount="1000", phone="670000001")

    old = timezone.now() - timedelta(minutes=30)
    AdvertisingTopUp.objects.filter(
        user__in=[seller, other_seller, down_user, unfollowable_user]
    ).update(created_at=old)

    statuses = {
        ok_summary["transaction_id"]: {"status": "SUCCESSFUL", "amount": 3000},
        fail_summary["transaction_id"]: {"status": "FAILED", "amount": 2000},
    }

    def fake_details(trans_id):
        if trans_id == down_summary["transaction_id"]:
            raise FapshiUnavailable("timeout")
        return statuses[trans_id]

    monkeypatch.setattr(fapshi, "payment_details", fake_details)
    report = payments.reconcile_wallet_topups(older_than_minutes=10, limit=50)
    assert report == {
        "examined": 4,
        "successful": 1,
        "failed": 1,
        "still_pending": 0,
        "unfollowable": 1,
        "unreachable": 1,
    }
    assert AdvertisingWallet.objects.get(user=seller).balance == Decimal("3000.00")
    assert AdvertisingWallet.objects.get(user=other_seller).balance == Decimal("0.00")
    assert AdvertisingWallet.objects.get(user=down_user).balance == Decimal("0.00")
    unfollowable.refresh_from_db()
    assert unfollowable.status == AdvertisingTopUp.Status.PENDING


# ── HTTP integration ─────────────────────────────────────────────────────────


@pytest.mark.urls("config.urls")
def test_fapshi_webhook_routes_ads_topup_and_callback_rejects_it(seller_client, seller, monkeypatch):
    _, topup, txn, _ = _start_topup(monkeypatch, seller, trans_id="tx_webhook_http")
    monkeypatch.setattr(
        fapshi,
        "payment_details",
        lambda trans_id: {"status": "SUCCESSFUL", "amount": 5000},
    )
    response = seller_client.post(
        "/api/v1/payments/webhook/fapshi/",
        {"transId": "tx_webhook_http"},
        format="json",
    )
    assert response.status_code == 200
    assert response.data["status"] == "processed"
    assert response.data["topup"]["status"] == "successful"
    assert AdvertisingWallet.objects.get(user=seller).balance == Decimal("5000.00")

    callback = seller_client.get(
        "/api/v1/payments/callback/", {"transId": "tx_webhook_http"}
    )
    assert callback.status_code == 400
    assert "Ads wallet top-up" in callback.data["error"]
    # The plan settlement path never credited a subscription or changed money.
    assert AdvertisingWallet.objects.get(user=seller).balance == Decimal("5000.00")


# ── Refunds ──────────────────────────────────────────────────────────────────


def test_refund_disabled_by_default(seller, admin_user, settings):
    wallet = fund_wallet(seller, "5000")
    with pytest.raises(payments.TopUpError) as exc:
        payments.refund_wallet(
            wallet_id=wallet.id, amount="1000", phone="670000001", actor=admin_user
        )
    assert exc.value.status_code == 503
    assert exc.value.code == "refunds_disabled"
    wallet.refresh_from_db()
    assert wallet.balance == Decimal("5000.00")


def test_refund_deducts_sends_payout_and_is_idempotent(
    seller, admin_user, settings, monkeypatch
):
    settings.ADS_ENABLE_REFUNDS = True
    wallet = fund_wallet(seller, "5000")
    payouts = []

    def fake_payout(**kwargs):
        payouts.append(kwargs)
        return "payout_tx_99"

    monkeypatch.setattr(fapshi, "payout", fake_payout)
    result = payments.refund_wallet(
        wallet_id=wallet.id,
        amount="2000",
        phone="670000001",
        actor=admin_user,
        reason="Seller request",
        idempotency_key="refund-key-1",
    )
    assert result["status"] == "completed"
    assert result["amount"] == 2000.0
    assert result["reference"] == "payout_tx_99"
    assert len(payouts) == 1
    assert payouts[0]["amount"] == Decimal("2000.00")

    wallet.refresh_from_db()
    assert wallet.balance == Decimal("3000.00")
    assert wallet.total_refunded == Decimal("2000.00")
    txn = AdvertisingTransaction.objects.get(kind=AdvertisingTransaction.Kind.REFUND)
    assert txn.amount == Decimal("-2000.00")
    assert txn.status == AdvertisingTransaction.Status.COMPLETED
    assert txn.reference == "payout_tx_99"
    assert txn.balance_after == Decimal("3000.00")
    assert AdvertisingAuditLog.objects.filter(action="wallet.refunded").count() == 1

    reused = payments.refund_wallet(
        wallet_id=wallet.id,
        amount="2000",
        phone="670000001",
        actor=admin_user,
        idempotency_key="refund-key-1",
    )
    assert reused["reused"] is True
    assert len(payouts) == 1
    wallet.refresh_from_db()
    assert wallet.balance == Decimal("3000.00")


def test_refund_rejected_or_misconfigured_restores_wallet(
    seller, admin_user, settings, monkeypatch
):
    settings.ADS_ENABLE_REFUNDS = True
    wallet = fund_wallet(seller, "5000")

    monkeypatch.setattr(
        fapshi,
        "payout",
        lambda **kwargs: (_ for _ in ()).throw(FapshiRejected("payout refused")),
    )
    with pytest.raises(payments.TopUpError) as exc:
        payments.refund_wallet(
            wallet_id=wallet.id, amount="1500", phone="670000001", actor=admin_user
        )
    assert exc.value.status_code == 400
    assert exc.value.code == "refund_rejected"
    wallet.refresh_from_db()
    assert wallet.balance == Decimal("5000.00")
    assert wallet.total_refunded == Decimal("0.00")
    refund = AdvertisingTransaction.objects.get(kind=AdvertisingTransaction.Kind.REFUND)
    assert refund.status == AdvertisingTransaction.Status.FAILED
    assert not refund.balance_after == wallet.balance
    reversal = AdvertisingTransaction.objects.get(
        kind=AdvertisingTransaction.Kind.ADJUSTMENT
    )
    assert reversal.amount == Decimal("1500.00")
    assert reversal.balance_after == Decimal("5000.00")

    monkeypatch.setattr(
        fapshi,
        "payout",
        lambda **kwargs: (_ for _ in ()).throw(
            ImproperlyConfigured("FAPSHI_API_KEY must be set")
        ),
    )
    with pytest.raises(payments.TopUpError) as exc:
        payments.refund_wallet(
            wallet_id=wallet.id, amount="1000", phone="670000001", actor=admin_user
        )
    assert exc.value.status_code == 503
    assert exc.value.code == "refund_unavailable"
    assert "FAPSHI_API_KEY" not in exc.value.message
    wallet.refresh_from_db()
    assert wallet.balance == Decimal("5000.00")


def test_refund_outage_marks_unresolved_and_holds_funds(
    seller, admin_user, settings, monkeypatch
):
    settings.ADS_ENABLE_REFUNDS = True
    wallet = fund_wallet(seller, "5000")
    monkeypatch.setattr(
        fapshi,
        "payout",
        lambda **kwargs: (_ for _ in ()).throw(FapshiUnavailable("timeout")),
    )
    result = payments.refund_wallet(
        wallet_id=wallet.id, amount="1000", phone="670000001", actor=admin_user
    )
    assert result["unresolved"] is True
    assert result["status"] == "unresolved"
    wallet.refresh_from_db()
    assert wallet.balance == Decimal("4000.00")
    txn = AdvertisingTransaction.objects.get(kind=AdvertisingTransaction.Kind.REFUND)
    assert txn.status == AdvertisingTransaction.Status.UNRESOLVED


def test_refund_validates_amount_phone_and_available_balance(
    seller, admin_user, settings, monkeypatch
):
    settings.ADS_ENABLE_REFUNDS = True
    wallet = fund_wallet(seller, "2000")
    monkeypatch.setattr(
        fapshi,
        "payout",
        lambda **kwargs: pytest.fail("payout must not be called for invalid refunds"),
    )
    with pytest.raises(payments.TopUpError) as exc:
        payments.refund_wallet(
            wallet_id=wallet.id, amount="2000.50", phone="670000001", actor=admin_user
        )
    assert exc.value.code == "invalid_amount"
    with pytest.raises(payments.TopUpError) as exc:
        payments.refund_wallet(
            wallet_id=wallet.id, amount="1000", phone="bad", actor=admin_user
        )
    assert exc.value.code == "invalid_phone"
    with pytest.raises(payments.TopUpError) as exc:
        payments.refund_wallet(
            wallet_id=wallet.id, amount="5000", phone="670000001", actor=admin_user
        )
    assert exc.value.code == "insufficient_balance"
    wallet.refresh_from_db()
    assert wallet.balance == Decimal("2000.00")
