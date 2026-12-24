"""Wallet top-up and refund money paths for Koraa Ads.

Top-ups use Fapshi direct-pay exactly like plan purchases and domain orders:
charge the seller's Mobile Money number, then settle only from Fapshi's own
payment-status answer (webhook, browser poll or scheduled reconcile). The
browser never decides a payment succeeded, and a gateway outage leaves the
top-up pending rather than failed.

Every successful top-up credits the wallet through
``services.credit_wallet_topup`` under a row lock with the top-up UUID as the
ledger idempotency key, so a webhook and a poll racing each other can never
credit a seller twice.
"""

from __future__ import annotations

import logging
import secrets
from datetime import timedelta
from decimal import Decimal, InvalidOperation

from django.conf import settings
from django.core.cache import cache
from django.core.exceptions import ImproperlyConfigured
from django.db import transaction
from django.utils import timezone

from apps.payments import fapshi
from apps.payments.fapshi import (
    FapshiError,
    FapshiRejected,
    FapshiUnavailable,
    FapshiValidationRejected,
    STATUS_CREATED,
    STATUS_EXPIRED,
    STATUS_FAILED,
    STATUS_PENDING,
    STATUS_SUCCESSFUL,
)
from apps.payments.models import PaymentTransaction

from . import services
from .models import (
    AdvertisingTopUp,
    AdvertisingTransaction,
    AdvertisingWallet,
)

logger = logging.getLogger(__name__)

_FAPSHI_TXN_STATUS = {
    STATUS_CREATED: "initiated",
    STATUS_PENDING: "pending",
    STATUS_SUCCESSFUL: "successful",
    STATUS_FAILED: "failed",
    STATUS_EXPIRED: "expired",
}

#: A pending direct-pay prompt never expires on Fapshi's side. Reuse/block while
#: one is live so two handset prompts cannot be approved for one intended top-up.
PENDING_ATTEMPT_WINDOW_MINUTES = 30


class TopUpError(Exception):
    def __init__(self, message: str, *, status_code: int = 400, code: str = "topup_error"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


def _mask_phone(msisdn: str) -> str:
    digits = "".join(ch for ch in str(msisdn or "") if ch.isdigit())
    if len(digits) <= 4:
        return "****"
    return f"{digits[:3]}****{digits[-2:]}"


def _new_external_ref(topup: AdvertisingTopUp) -> str:
    # Fapshi externalId: ^[a-zA-Z0-9\-_]{1,100}$
    return f"ads-topup-{topup.id.hex[:20]}-{secrets.token_hex(4)}"


def serialize_topup(topup: AdvertisingTopUp, *, message: str = "", unavailable: bool = False, reused: bool = False) -> dict:
    txn_map = {
        AdvertisingTopUp.Status.INITIATED: "initiated",
        AdvertisingTopUp.Status.PENDING: "pending",
        AdvertisingTopUp.Status.UNRESOLVED: "pending",
        AdvertisingTopUp.Status.SUCCESSFUL: "successful",
        AdvertisingTopUp.Status.FAILED: "failed",
        AdvertisingTopUp.Status.EXPIRED: "expired",
    }
    return {
        "topup_id": str(topup.id),
        "amount": float(topup.amount),
        "currency": topup.currency,
        "status": txn_map.get(topup.status, topup.status),
        "settled": topup.status == AdvertisingTopUp.Status.SUCCESSFUL,
        "successful": topup.status == AdvertisingTopUp.Status.SUCCESSFUL,
        "transaction_id": topup.fapshi_trans_id or None,
        "phone_masked": topup.phone_masked,
        "message": message,
        "error": topup.error_message or None,
        "unavailable": bool(unavailable),
        "reused": bool(reused),
        "created_at": topup.created_at,
        "settled_at": topup.settled_at,
    }


def _payment_transaction_for(topup: AdvertisingTopUp) -> PaymentTransaction | None:
    return (
        PaymentTransaction.objects.filter(
            metadata__ads_wallet_topup_id=str(topup.id)
        )
        .order_by("-created_at")
        .first()
    )


def _existing_pending_attempt(user) -> tuple[AdvertisingTopUp | None, PaymentTransaction | None]:
    cutoff = timezone.now() - timedelta(minutes=PENDING_ATTEMPT_WINDOW_MINUTES)
    topup = (
        AdvertisingTopUp.objects.filter(
            user=user,
            status__in=[
                AdvertisingTopUp.Status.INITIATED,
                AdvertisingTopUp.Status.PENDING,
                AdvertisingTopUp.Status.UNRESOLVED,
            ],
            created_at__gte=cutoff,
        )
        .order_by("-created_at")
        .first()
    )
    if topup is None:
        return None, None
    return topup, _payment_transaction_for(topup)


def initiate_wallet_topup(user, *, amount, phone: str) -> dict:
    """Start a Fapshi direct-pay top-up, safely reusing an in-flight one."""
    try:
        topup_amount = services.money(amount)
    except services.AdsError as exc:
        raise TopUpError(exc.message, status_code=exc.status_code, code=exc.code) from exc
    if topup_amount <= 0 or topup_amount != topup_amount.to_integral_value():
        raise TopUpError(
            "Enter a top-up amount in whole XAF (for example 5000).",
            code="invalid_amount",
        )
    min_topup = Decimal(getattr(settings, "ADS_MIN_TOPUP_XAF", 500))
    max_topup = Decimal(getattr(settings, "ADS_MAX_TOPUP_XAF", 10_000_000))
    if topup_amount < min_topup:
        raise TopUpError(
            f"The minimum wallet top-up is {int(min_topup):,} XAF.",
            code="amount_too_low",
        )
    if topup_amount > max_topup:
        raise TopUpError(
            f"The maximum single wallet top-up is {int(max_topup):,} XAF.",
            code="amount_too_high",
        )

    try:
        msisdn = fapshi.normalise_msisdn(phone)
    except FapshiRejected as exc:
        raise TopUpError(
            fapshi.public_rejection_message(exc), status_code=400, code="invalid_phone"
        ) from exc

    existing, existing_txn = _existing_pending_attempt(user)
    if existing is not None:
        if existing.status == AdvertisingTopUp.Status.UNRESOLVED or not existing.fapshi_trans_id:
            return serialize_topup(
                existing,
                message=(
                    "Your previous top-up request could not be confirmed with the payment "
                    "service. Please wait for reconciliation before starting another."
                ),
                unavailable=True,
                reused=True,
            )
        # Ask Fapshi once (paced by cache) so a just-completed payment is
        # settled rather than answered as still pending.
        if existing.fapshi_trans_id:
            summary = _poll_existing(existing)
            if summary is not None and summary.get("status") != "pending":
                return summary
        return serialize_topup(
            existing,
            message=(
                "A Mobile Money top-up is already waiting for approval on your phone. "
                "Approve or decline that prompt before starting another."
            ),
            reused=True,
        )

    wallet = services.get_wallet(user)
    currency = wallet.currency or str(getattr(settings, "ADS_CURRENCY", "XAF")).upper()
    topup = AdvertisingTopUp.objects.create(
        wallet=wallet,
        user=user,
        amount=topup_amount,
        currency=currency,
        status=AdvertisingTopUp.Status.INITIATED,
        phone_masked=_mask_phone(msisdn),
    )
    external_ref = _new_external_ref(topup)
    txn = PaymentTransaction.objects.create(
        user=user,
        external_id=external_ref,
        amount=topup_amount,
        currency=currency,
        status="initiated",
        provider="fapshi",
        metadata={
            "ads_wallet_topup_id": str(topup.id),
            "ads_wallet_id": str(wallet.id),
            "user_id": str(user.id),
        },
    )

    try:
        trans_id = fapshi.direct_pay(
            amount=topup_amount,
            phone=phone,
            external_id=external_ref,
            name=(getattr(user, "full_name", "") or "")[:100],
            email=getattr(user, "email", "") or "",
            message="Koraa Ads wallet top-up"[:200],
        )
    except ImproperlyConfigured as exc:
        # Missing Fapshi credentials/base URL means no charge request could
        # have been sent. Fail the top-up safely rather than surfacing a 500.
        logger.error("Ads top-up %s cannot start: Fapshi is not configured", topup.id)
        message = (
            "Mobile Money top-ups are temporarily unavailable because the payment "
            "service is not configured. Please contact Koraa support."
        )
        _mark_topup_failed(topup, txn, message, fapshi_status="NOT_CONFIGURED")
        raise TopUpError(message, status_code=503, code="topup_unavailable") from exc
    except FapshiValidationRejected as exc:
        message = fapshi.public_rejection_message(exc)
        _mark_topup_failed(topup, txn, message, fapshi_status="REJECTED")
        raise TopUpError(message, status_code=400, code="topup_rejected") from exc
    except FapshiRejected as exc:
        logger.warning("Ads top-up %s rejected by Fapshi: %s", topup.id, exc)
        message = fapshi.public_rejection_message(
            exc,
            default=(
                "The Mobile Money top-up could not be started. Check your number "
                "and try again, or contact support."
            ),
        )
        _mark_topup_failed(topup, txn, message, fapshi_status="REJECTED")
        raise TopUpError(message, status_code=400, code="topup_rejected") from exc
    except (FapshiUnavailable, FapshiError) as exc:
        logger.warning("Ads top-up %s outcome unknown: %s", topup.id, exc)
        message = (
            "The payment service did not respond, so we could not confirm the top-up. "
            "Do not start another top-up yet; this attempt will be reconciled automatically."
        )
        with transaction.atomic():
            topup.status = AdvertisingTopUp.Status.UNRESOLVED
            topup.error_message = message[:255]
            topup.save(update_fields=["status", "error_message", "updated_at"])
            txn.status = "pending"
            txn.fapshi_status = "UNKNOWN"
            metadata = dict(txn.metadata or {})
            metadata["unresolved"] = True
            metadata["error"] = message[:300]
            txn.metadata = metadata
            txn.save(update_fields=["status", "fapshi_status", "metadata", "updated_at"])
        return serialize_topup(topup, message=message, unavailable=True)

    trans_id = str(trans_id or "").strip()
    with transaction.atomic():
        txn.fapshi_trans_id = trans_id
        txn.fapshi_transaction_id = trans_id
        txn.fapshi_status = STATUS_PENDING
        txn.status = "pending"
        txn.save(
            update_fields=[
                "fapshi_trans_id",
                "fapshi_transaction_id",
                "fapshi_status",
                "status",
                "updated_at",
            ]
        )
        topup.fapshi_trans_id = trans_id
        topup.status = AdvertisingTopUp.Status.PENDING
        topup.error_message = ""
        topup.save(update_fields=["fapshi_trans_id", "status", "error_message", "updated_at"])
    services.audit(
        user,
        "wallet.topup_initiated",
        "topup",
        topup.id,
        summary=f"Started Ads wallet top-up of {topup_amount} XAF",
        metadata={"transaction_id": trans_id},
    )
    return serialize_topup(
        topup,
        message="Top-up started. Approve the Mobile Money prompt on your phone.",
    )


def _mark_topup_failed(topup: AdvertisingTopUp, txn: PaymentTransaction, message: str, *, fapshi_status: str) -> None:
    with transaction.atomic():
        topup.status = AdvertisingTopUp.Status.FAILED
        topup.error_message = message[:255]
        topup.save(update_fields=["status", "error_message", "updated_at"])
        txn.status = "failed"
        txn.fapshi_status = fapshi_status[:32]
        txn.settled_at = timezone.now()
        metadata = dict(txn.metadata or {})
        metadata["error"] = message[:300]
        txn.metadata = metadata
        txn.save(
            update_fields=["status", "fapshi_status", "settled_at", "metadata", "updated_at"]
        )


# ── Settlement ────────────────────────────────────────────────────────────────


def _check_payment_details(trans_id: str, topup: AdvertisingTopUp | None = None) -> dict:
    """Fetch Fapshi payment details and reject an amount mismatch."""
    details = fapshi.payment_details(trans_id)
    if topup is not None and details.get("amount") is not None:
        try:
            paid = Decimal(str(details["amount"]))
        except (InvalidOperation, ValueError, TypeError):
            paid = None
        if paid is not None and services.money(paid) != services.money(topup.amount):
            logger.error(
                "Ads top-up %s amount mismatch: expected %s, Fapshi reports %s",
                topup.id,
                topup.amount,
                paid,
            )
            return {**details, "_amount_mismatch": True}
    return details


def apply_topup_status(topup_id, fapshi_status: str, *, trans_id: str = "") -> dict:
    """Apply a confirmed Fapshi status to a top-up, idempotently.

    Terminal states are sticky: a credited top-up is never downgraded by a
    stale/failed notification, and a failed/expired top-up is never resurrected
    to pending. The one authoritative correction allowed is Fapshi reporting
    SUCCESSFUL for a top-up we had previously marked failed/expired, which
    credits the wallet exactly once through the ledger idempotency key.
    """
    with transaction.atomic():
        topup = (
            AdvertisingTopUp.objects.select_for_update()
            .select_related("wallet", "user")
            .filter(pk=topup_id)
            .first()
        )
        if topup is None:
            return {"status": "not_found"}
        txn = (
            PaymentTransaction.objects.select_for_update()
            .filter(metadata__ads_wallet_topup_id=str(topup.id))
            .order_by("-created_at")
            .first()
        )
        status_upper = str(fapshi_status or "").upper()
        previous_status = topup.status
        tracking_changed = bool(trans_id and txn is not None and not txn.fapshi_trans_id)
        if tracking_changed:
            txn.fapshi_trans_id = trans_id
            txn.fapshi_transaction_id = trans_id

        def _save_tracking_only():
            if txn is not None and tracking_changed:
                txn.save(
                    update_fields=[
                        "fapshi_trans_id", "fapshi_transaction_id", "updated_at"
                    ]
                )
            return serialize_topup(topup, message=_status_message(topup.status))

        if status_upper == STATUS_SUCCESSFUL:
            # Credit under the wallet row lock through the ledger. Even if this
            # handler runs twice, the idempotency key makes it a no-op.
            services.credit_wallet_topup(
                wallet_id=topup.wallet_id,
                amount=topup.amount,
                currency=topup.currency,
                reference=topup.fapshi_trans_id or trans_id,
                idempotency_key=f"ads_topup:{topup.id}",
                topup=topup,
                metadata={"fapshi_status": status_upper},
            )
            topup.status = AdvertisingTopUp.Status.SUCCESSFUL
            topup.error_message = ""
            topup.settled_at = topup.settled_at or timezone.now()
            topup.save(
                update_fields=["status", "error_message", "settled_at", "updated_at"]
            )
            if txn is not None:
                txn.status = "successful"
                txn.fapshi_status = status_upper
                txn.settled_at = txn.settled_at or timezone.now()
                metadata = dict(txn.metadata or {})
                metadata["credited"] = True
                txn.metadata = metadata
                txn.save(
                    update_fields=[
                        "status",
                        "fapshi_status",
                        "settled_at",
                        "fapshi_trans_id",
                        "fapshi_transaction_id",
                        "metadata",
                        "updated_at",
                    ]
                )
            if previous_status != AdvertisingTopUp.Status.SUCCESSFUL:
                services.audit(
                    None,
                    "wallet.topup_successful",
                    "topup",
                    topup.id,
                    summary=f"Credited {topup.amount} XAF to Ads wallet",
                    metadata={"transaction_id": topup.fapshi_trans_id},
                )
        elif status_upper in (STATUS_FAILED, STATUS_EXPIRED):
            if previous_status == AdvertisingTopUp.Status.SUCCESSFUL:
                # Credited money is final; never downgrade on a stale event.
                return _save_tracking_only()
            new_status = (
                AdvertisingTopUp.Status.EXPIRED
                if status_upper == STATUS_EXPIRED
                else AdvertisingTopUp.Status.FAILED
            )
            topup.status = new_status
            topup.error_message = (
                "The Mobile Money top-up expired before it was approved."
                if status_upper == STATUS_EXPIRED
                else "The Mobile Money top-up was declined or failed. No money was added to your wallet."
            )[:255]
            topup.settled_at = topup.settled_at or timezone.now()
            topup.save(
                update_fields=["status", "error_message", "settled_at", "updated_at"]
            )
            if txn is not None:
                txn.status = "expired" if status_upper == STATUS_EXPIRED else "failed"
                txn.fapshi_status = status_upper
                txn.settled_at = txn.settled_at or timezone.now()
                txn.save(
                    update_fields=[
                        "status",
                        "fapshi_status",
                        "settled_at",
                        "fapshi_trans_id",
                        "fapshi_transaction_id",
                        "updated_at",
                    ]
                )
        else:
            if previous_status in (
                AdvertisingTopUp.Status.SUCCESSFUL,
                AdvertisingTopUp.Status.FAILED,
                AdvertisingTopUp.Status.EXPIRED,
            ):
                # Never resurrect a terminal top-up to pending.
                return _save_tracking_only()
            topup.status = AdvertisingTopUp.Status.PENDING
            topup.save(update_fields=["status", "updated_at"])
            if txn is not None:
                txn.status = "pending"
                txn.fapshi_status = status_upper[:32] or STATUS_PENDING
                txn.save(
                    update_fields=[
                        "status",
                        "fapshi_status",
                        "fapshi_trans_id",
                        "fapshi_transaction_id",
                        "updated_at",
                    ]
                )
        txn = txn or _payment_transaction_for(topup)
    return serialize_topup(topup, message=_status_message(topup.status))


def _status_message(status: str) -> str:
    if status == AdvertisingTopUp.Status.SUCCESSFUL:
        return "Top-up confirmed and added to your Ads wallet."
    if status == AdvertisingTopUp.Status.FAILED:
        return "The top-up failed. No money was added to your wallet."
    if status == AdvertisingTopUp.Status.EXPIRED:
        return "The top-up expired. No money was added to your wallet."
    if status == AdvertisingTopUp.Status.UNRESOLVED:
        return "We could not confirm the top-up yet. It will be reconciled automatically."
    return "Waiting for approval on your phone."


def handle_ads_transaction(txn: PaymentTransaction, trans_id: str | None = None) -> dict:
    """Webhook hint handler for a ``PaymentTransaction`` tied to an Ads top-up.

    The status is fetched from Fapshi, never trusted from the webhook body.
    """
    metadata = txn.metadata or {}
    topup_id = metadata.get("ads_wallet_topup_id")
    if not topup_id:
        return {"status": "ignored"}
    topup = AdvertisingTopUp.objects.filter(pk=topup_id).first()
    if topup is None:
        return {"status": "ignored"}
    if topup.status == AdvertisingTopUp.Status.SUCCESSFUL or txn.status == "successful":
        return {"status": "processed", "topup": serialize_topup(topup)}
    lookup = txn.fapshi_trans_id or trans_id
    if not lookup:
        return {"status": "deferred"}
    try:
        details = _check_payment_details(lookup, topup)
    except (FapshiUnavailable, FapshiRejected, ImproperlyConfigured) as exc:
        logger.info("Ads webhook deferred for topup %s: %s", topup.id, exc)
        return {"status": "deferred"}
    if details.get("_amount_mismatch"):
        topup.status = AdvertisingTopUp.Status.UNRESOLVED
        topup.error_message = (
            "The payment amount did not match the top-up request. Support must review this payment."
        )[:255]
        topup.save(update_fields=["status", "error_message", "updated_at"])
        return {"status": "review_required"}
    fapshi_status = str(details.get("status") or "").upper()
    outcome = apply_topup_status(topup.id, fapshi_status, trans_id=lookup)
    return {"status": "processed", "topup": outcome}


def _poll_existing(topup: AdvertisingTopUp) -> dict | None:
    """Poll Fapshi for a pending top-up behind a per-transaction cache gate."""
    txn = _payment_transaction_for(topup)
    trans_id = topup.fapshi_trans_id or (txn.fapshi_trans_id if txn else "")
    if not trans_id:
        return serialize_topup(
            topup,
            message=(
                "Your previous top-up could not be confirmed. Please wait for "
                "reconciliation before starting another."
            ),
            unavailable=True,
            reused=True,
        )
    gate = f"ads:topup-status-gate:{trans_id}"
    if cache.add(gate, 1, timeout=fapshi.STATUS_MIN_INTERVAL_SECONDS):
        try:
            details = _check_payment_details(trans_id, topup)
        except (FapshiUnavailable, FapshiRejected, ImproperlyConfigured) as exc:
            logger.info("Ads top-up status deferred for %s: %s", topup.id, exc)
            return serialize_topup(
                topup,
                message="Still waiting to confirm your top-up with the payment service.",
                unavailable=True,
                reused=True,
            )
        if details.get("_amount_mismatch"):
            return serialize_topup(
                topup,
                message="Payment is being reviewed by Koraa support. Please do not retry.",
                unavailable=True,
                reused=True,
            )
        fapshi_status = str(details.get("status") or "").upper()
        return apply_topup_status(topup.id, fapshi_status, trans_id=trans_id)
    # Inside the gate window: answer from stored state.
    return serialize_topup(topup, message=_status_message(topup.status), reused=True)


def poll_topup(topup: AdvertisingTopUp) -> dict:
    if topup.status in (
        AdvertisingTopUp.Status.SUCCESSFUL,
        AdvertisingTopUp.Status.FAILED,
        AdvertisingTopUp.Status.EXPIRED,
    ):
        return serialize_topup(topup, message=_status_message(topup.status))
    summary = _poll_existing(topup)
    topup.refresh_from_db()
    return summary or serialize_topup(topup, message=_status_message(topup.status))


# ── Reconcile ────────────────────────────────────────────────────────────────


def reconcile_wallet_topups(*, older_than_minutes: int = 10, limit: int = 100) -> dict:
    """Settle top-ups whose webhook or browser poll was lost or never arrived."""
    cutoff = timezone.now() - timedelta(minutes=older_than_minutes)
    topups = (
        AdvertisingTopUp.objects.filter(
            status__in=[
                AdvertisingTopUp.Status.INITIATED,
                AdvertisingTopUp.Status.PENDING,
                AdvertisingTopUp.Status.UNRESOLVED,
            ],
            created_at__lte=cutoff,
        )
        .select_related("wallet", "user")
        .order_by("created_at")[:limit]
    )
    report = {
        "examined": 0,
        "successful": 0,
        "failed": 0,
        "still_pending": 0,
        "unfollowable": 0,
        "unreachable": 0,
    }
    for topup in topups:
        report["examined"] += 1
        if not topup.fapshi_trans_id:
            # Fapshi never confirmed the charge request, so the money may or may
            # not have moved and nothing here can resolve it automatically.
            report["unfollowable"] += 1
            continue
        try:
            details = _check_payment_details(topup.fapshi_trans_id, topup)
        except (FapshiUnavailable, ImproperlyConfigured):
            report["unreachable"] += 1
            continue
        except FapshiRejected as exc:
            logger.warning("Ads top-up reconcile rejected for %s: %s", topup.id, exc)
            topup.status = AdvertisingTopUp.Status.UNRESOLVED
            topup.error_message = "The payment service did not recognise this top-up. Support must review it."
            topup.save(update_fields=["status", "error_message", "updated_at"])
            report["unreachable"] += 1
            continue
        if details.get("_amount_mismatch"):
            topup.status = AdvertisingTopUp.Status.UNRESOLVED
            topup.error_message = "The payment amount did not match the top-up request. Support must review this payment."
            topup.save(update_fields=["status", "error_message", "updated_at"])
            continue
        fapshi_status = str(details.get("status") or "").upper()
        outcome = apply_topup_status(topup.id, fapshi_status, trans_id=topup.fapshi_trans_id)
        if outcome.get("status") == "successful":
            report["successful"] += 1
        elif outcome.get("status") in ("failed", "expired"):
            report["failed"] += 1
        else:
            report["still_pending"] += 1
    return report


# ── Refund ───────────────────────────────────────────────────────────────────


def refund_wallet(*, wallet_id, amount, phone: str, actor, reason: str = "", idempotency_key: str | None = None) -> dict:
    """Send unused wallet balance back to the seller's Mobile Money number.

    Disabled unless ``ADS_ENABLE_REFUNDS`` is explicitly switched on and Fapshi
    payout is configured. A pending refund deducts the wallet under a row lock
    before the network call so concurrent campaign launches/refunds cannot spend
    the same cash; a rejected payout is returned to the wallet with a visible
    adjustment ledger entry.
    """
    if not bool(getattr(settings, "ADS_ENABLE_REFUNDS", False)):
        raise TopUpError(
            "Mobile Money refunds are not enabled. Unused campaign budget stays in "
            "the seller's Ads wallet and can be used for another campaign.",
            status_code=503,
            code="refunds_disabled",
        )
    try:
        refund_amount = services.money(amount)
    except services.AdsError as exc:
        raise TopUpError(exc.message, status_code=400, code="invalid_amount") from exc
    if refund_amount <= 0 or refund_amount != refund_amount.to_integral_value():
        raise TopUpError("Enter a whole XAF refund amount.", code="invalid_amount")
    try:
        msisdn = fapshi.normalise_msisdn(phone)
    except FapshiRejected as exc:
        raise TopUpError(fapshi.public_rejection_message(exc), code="invalid_phone") from exc

    key = (idempotency_key or "").strip() or None
    if key and len(key) > 120:
        raise TopUpError("Idempotency key is too long.", code="invalid_idempotency_key")
    if key:
        existing = AdvertisingTransaction.objects.filter(idempotency_key=f"refund:{key}").first()
        if existing is not None:
            return {
                "transaction_id": str(existing.id),
                "status": existing.status,
                "amount": float(abs(existing.amount)),
                "message": "Refund request already exists.",
                "reused": True,
            }

    with transaction.atomic():
        wallet = AdvertisingWallet.objects.select_for_update().select_related("user").get(pk=wallet_id)
        if refund_amount > wallet.balance:
            raise TopUpError(
                f"Refund exceeds the seller's available Ads wallet balance ({wallet.balance} {wallet.currency}).",
                code="insufficient_balance",
            )
        ref = f"ads-refund-{secrets.token_hex(8)}"
        balance_before = wallet.balance
        wallet.balance = services.money(wallet.balance - refund_amount)
        wallet.save(update_fields=["balance", "updated_at"])
        txn = AdvertisingTransaction.objects.create(
            wallet=wallet,
            user=wallet.user,
            kind=AdvertisingTransaction.Kind.REFUND,
            amount=-refund_amount,
            balance_after=wallet.balance,
            reserved_after=wallet.reserved_balance,
            currency=wallet.currency,
            status=AdvertisingTransaction.Status.PENDING,
            description=(reason or "Refund to Mobile Money")[:255],
            reference=ref,
            idempotency_key=f"refund:{key}" if key else f"refund:{ref}",
            metadata={"phone_masked": _mask_phone(msisdn), "initiated_by": getattr(actor, "email", "")},
        )

    try:
        payout_trans_id = fapshi.payout(
            phone=msisdn,
            amount=refund_amount,
            external_id=ref,
        )
    except (FapshiRejected, ImproperlyConfigured) as exc:
        config_error = isinstance(exc, ImproperlyConfigured)
        if config_error:
            logger.error("Ads refund %s cannot start: Fapshi is not configured", txn.id)
            message = (
                "Mobile Money refunds are temporarily unavailable because the payment "
                "service is not configured. The funds remain in the seller's wallet."
            )
        else:
            logger.warning("Ads refund %s rejected by Fapshi: %s", txn.id, exc)
            message = fapshi.public_rejection_message(
                exc,
                default="The Mobile Money refund was rejected by the payment service. The funds remain in the seller's wallet.",
            )
        with transaction.atomic():
            wallet = AdvertisingWallet.objects.select_for_update().get(pk=wallet_id)
            wallet.balance = services.money(wallet.balance + refund_amount)
            wallet.save(update_fields=["balance", "updated_at"])
            txn.status = AdvertisingTransaction.Status.FAILED
            txn.metadata = {**(txn.metadata or {}), "error": message[:300]}
            txn.save(update_fields=["status", "metadata"])
            AdvertisingTransaction.objects.create(
                wallet=wallet,
                user=wallet.user,
                kind=AdvertisingTransaction.Kind.ADJUSTMENT,
                amount=refund_amount,
                balance_after=wallet.balance,
                reserved_after=wallet.reserved_balance,
                currency=wallet.currency,
                status=AdvertisingTransaction.Status.COMPLETED,
                description="Reversal of rejected Mobile Money refund",
                reference=ref,
                idempotency_key=f"refund_reversal:{txn.id}",
                metadata={"refund_transaction_id": str(txn.id)},
            )
        services.audit(
            actor,
            "wallet.refund_rejected",
            "refund",
            txn.id,
            summary=f"Refund of {refund_amount} XAF rejected; funds returned to wallet",
        )
        raise TopUpError(
            message,
            status_code=503 if config_error else 400,
            code="refund_unavailable" if config_error else "refund_rejected",
        ) from exc
    except (FapshiUnavailable, FapshiError) as exc:
        logger.error("Ads refund %s payout outcome unknown: %s", txn.id, exc)
        message = (
            "The payment service did not respond to the refund request. Its outcome is unknown; "
            "check Fapshi before retrying. The amount is held from the wallet in the meantime."
        )
        with transaction.atomic():
            txn.status = AdvertisingTransaction.Status.UNRESOLVED
            txn.metadata = {**(txn.metadata or {}), "unresolved": True, "error": message[:300]}
            txn.save(update_fields=["status", "metadata"])
        services.audit(
            actor,
            "wallet.refund_unresolved",
            "refund",
            txn.id,
            summary=f"Refund of {refund_amount} XAF outcome unknown; held for review",
        )
        return {
            "transaction_id": str(txn.id),
            "status": "unresolved",
            "amount": float(refund_amount),
            "message": message,
            "unresolved": True,
        }

    with transaction.atomic():
        wallet = AdvertisingWallet.objects.select_for_update().get(pk=wallet_id)
        wallet.total_refunded = services.money(wallet.total_refunded + refund_amount)
        wallet.save(update_fields=["total_refunded", "updated_at"])
        txn.status = AdvertisingTransaction.Status.COMPLETED
        txn.reference = str(payout_trans_id or ref)[:120]
        txn.metadata = {**(txn.metadata or {}), "fapshi_payout_reference": str(payout_trans_id or "")}
        txn.save(update_fields=["status", "reference", "metadata"])
    services.audit(
        actor,
        "wallet.refunded",
        "refund",
        txn.id,
        summary=f"Refunded {refund_amount} XAF to seller Mobile Money",
        metadata={"wallet_id": str(wallet_id), "balance_before": str(balance_before)},
    )
    return {
        "transaction_id": str(txn.id),
        "status": "completed",
        "amount": float(refund_amount),
        "message": "Refund sent to the seller's Mobile Money number.",
        "reference": str(payout_trans_id or ""),
    }
