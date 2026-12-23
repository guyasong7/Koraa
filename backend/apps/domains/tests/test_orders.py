"""Domain orders, Fapshi payment flow, webhooks and payment reconcile."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.domains import camoo, payments, provisioning, services
from apps.domains.models import DomainActivity, DomainOrder, RegisteredDomain
from apps.payments import fapshi
from apps.payments.models import PaymentTransaction

from .helpers import make_contact, make_domain, make_order, make_store, make_user

AVAILABILITY_URL = "/domains/availability"
REGISTER_URL = "/domains/register"
TRANSFER_URL = "/domains/transfer"
RENEW_URL = "/domains/renew"


def route_availability(
    camoo_fake,
    *,
    label="example",
    tld="cm",
    status="Y",
    register="6500",
    renew="7000",
    transfer="7500",
):
    camoo_fake.route(
        "POST",
        AVAILABILITY_URL,
        result={
            f"{label}.{tld}": {
                "status": status,
                "price": {
                    "addnewdomain": register,
                    "renewdomain": renew,
                    "addtransferdomain": transfer,
                },
                "currency": "XAF",
            }
        },
    )


@pytest.fixture
def contact(user):
    return make_contact(user)


@pytest.fixture
def price_cm(db):
    from apps.domains.models import TLDPrice

    return TLDPrice.objects.create(tld="cm", cost_price=Decimal("5000"), currency="XAF")


@pytest.fixture
def stub_provisioning(monkeypatch):
    calls = []

    def fake(order_id, **kwargs):
        calls.append(order_id)
        return DomainOrder.objects.get(pk=order_id)

    monkeypatch.setattr(provisioning, "provision_order", fake)
    return calls


@pytest.fixture
def direct_pay(monkeypatch):
    calls = []

    def fake(**kwargs):
        calls.append(kwargs)
        return f"tx-{len(calls)}"

    monkeypatch.setattr(fapshi, "direct_pay", fake)
    return calls


def set_payment_status(monkeypatch, status_value):
    calls = []

    def fake(trans_id):
        calls.append(trans_id)
        return status_value

    monkeypatch.setattr(fapshi, "payment_status", fake)
    return calls


def make_domain_transaction(user, order, *, trans_id="tx-1", external_id="dom-ref-1", status="pending"):
    txn = PaymentTransaction.objects.create(
        user=user,
        external_id=external_id,
        fapshi_trans_id=trans_id,
        fapshi_transaction_id=trans_id,
        fapshi_status="PENDING",
        amount=order.amount,
        currency=order.currency,
        status=status,
        provider="fapshi",
        metadata={"domain_order_id": str(order.id)},
    )
    order.payment_transaction = txn
    if order.status == DomainOrder.Status.PENDING:
        order.status = DomainOrder.Status.AWAITING_PAYMENT
        order.save(update_fields=["payment_transaction", "status", "updated_at"])
    else:
        order.save(update_fields=["payment_transaction", "updated_at"])
    return txn


class TestCreateOrder:
    def test_register_order_uses_live_price_and_snapshots_contact(
        self, user, contact, price_cm, camoo_fake
    ):
        store = make_store(user)
        route_availability(camoo_fake, status="Y", register="6500")
        order = services.create_order(
            user,
            kind=DomainOrder.Kind.REGISTER,
            domain="Example.CM",
            years=2,
            nameservers=["ns1.test", "ns2.test"],
            auto_renew=True,
            store_id=str(store.id),
            connect_to_store=True,
        )
        assert order.domain == "example.cm"
        assert order.tld == "cm"
        assert order.kind == DomainOrder.Kind.REGISTER
        assert order.status == DomainOrder.Status.PENDING
        # 2 years: first year at 6500, second at the 7000 renewal price,
        # all marked up by 20%.
        assert order.amount == Decimal("16200")
        assert order.cost_amount == Decimal("13500")
        assert order.currency == "XAF"
        assert order.contact_id == contact.id
        assert order.contact_snapshot["email"] == "jane@example.com"
        assert order.nameservers == ["ns1.test", "ns2.test"]
        assert order.auto_renew is True
        assert order.store_id == store.id
        assert order.metadata["connect_to_store"] is True
        assert DomainActivity.objects.filter(action="order.created", order=order).exists()
        call = camoo_fake.last_call("POST", AVAILABILITY_URL)
        assert call["data"] == {"domain": "example", "tlds": "cm"}

    def test_register_defaults_nameservers(self, user, contact, price_cm, camoo_fake):
        route_availability(camoo_fake)
        order = services.create_order(
            user, kind=DomainOrder.Kind.REGISTER, domain="example.cm"
        )
        assert order.nameservers == ["ns1.camoogroup.com", "ns2.camoogroup.com"]
        assert order.amount == Decimal("7800")

    def test_register_requires_contact(self, user, price_cm, camoo_fake):
        with pytest.raises(services.DomainServiceError, match="registrant contact"):
            services.create_order(
                user, kind=DomainOrder.Kind.REGISTER, domain="example.cm"
            )

    def test_register_rejects_invalid_contact_id(self, user, price_cm):
        with pytest.raises(services.DomainServiceError):
            services.create_order(
                user,
                kind=DomainOrder.Kind.REGISTER,
                domain="example.cm",
                contact_id="not-a-uuid",
            )

    def test_register_duplicate_active_order_conflicts(self, user, contact, price_cm, camoo_fake):
        route_availability(camoo_fake)
        services.create_order(user, kind=DomainOrder.Kind.REGISTER, domain="example.cm")
        with pytest.raises(services.DomainServiceError) as exc:
            services.create_order(user, kind=DomainOrder.Kind.REGISTER, domain="example.cm")
        assert exc.value.status_code == 409

    def test_register_allows_new_order_after_failed(self, user, contact, price_cm, camoo_fake):
        route_availability(camoo_fake)
        first = services.create_order(user, kind=DomainOrder.Kind.REGISTER, domain="example.cm")
        first.status = DomainOrder.Status.FAILED
        first.save(update_fields=["status"])
        second = services.create_order(user, kind=DomainOrder.Kind.REGISTER, domain="example.cm")
        assert second.id != first.id

    def test_register_rejects_existing_registered_domain(self, user, contact, price_cm, camoo_fake):
        make_domain(user, "example.cm")
        route_availability(camoo_fake)
        with pytest.raises(services.DomainServiceError) as exc:
            services.create_order(user, kind=DomainOrder.Kind.REGISTER, domain="example.cm")
        assert exc.value.status_code == 409

    def test_register_allows_cancelled_registered_domain(self, user, contact, price_cm, camoo_fake):
        make_domain(user, "example.cm", status=RegisteredDomain.Status.CANCELLED)
        route_availability(camoo_fake)
        order = services.create_order(
            user, kind=DomainOrder.Kind.REGISTER, domain="example.cm"
        )
        assert order.kind == DomainOrder.Kind.REGISTER

    def test_register_unavailable_domain_is_rejected(self, user, contact, price_cm, camoo_fake):
        route_availability(camoo_fake, status="N")
        with pytest.raises(services.DomainServiceError) as exc:
            services.create_order(user, kind=DomainOrder.Kind.REGISTER, domain="example.cm")
        assert exc.value.status_code == 400
        assert "not available" in exc.value.message

    def test_register_maps_camoo_errors(self, user, contact, price_cm, camoo_fake):
        camoo_fake.route(
            "POST", AVAILABILITY_URL, error=camoo.CamooUnavailable("timeout")
        )
        with pytest.raises(services.DomainServiceError) as exc:
            services.create_order(user, kind=DomainOrder.Kind.REGISTER, domain="example.cm")
        assert exc.value.status_code == 503
        assert exc.value.code == "unavailable"

        camoo_fake.reject("POST", AVAILABILITY_URL, "Invalid domain")
        with pytest.raises(services.DomainServiceError) as exc:
            services.create_order(user, kind=DomainOrder.Kind.REGISTER, domain="example.cm")
        assert exc.value.status_code == 400
        assert exc.value.code == "rejected"

    def test_register_without_any_price_is_503(self, user, contact, camoo_fake):
        route_availability(camoo_fake, status="Y", register="", renew="", transfer="")
        camoo_fake.route(
            "GET", "/domains/prices", error=camoo.CamooUnavailable("down")
        )
        with pytest.raises(services.DomainServiceError) as exc:
            services.create_order(user, kind=DomainOrder.Kind.REGISTER, domain="example.cm")
        assert exc.value.status_code == 503
        assert exc.value.code == "pricing"

    def test_register_connect_to_store_requires_store(self, user, contact, price_cm, camoo_fake):
        route_availability(camoo_fake)
        with pytest.raises(services.DomainServiceError, match="Choose a store"):
            services.create_order(
                user,
                kind=DomainOrder.Kind.REGISTER,
                domain="example.cm",
                connect_to_store=True,
            )

    def test_register_rejects_unmanaged_store(self, user, other_user, contact, price_cm):
        store = make_store(other_user)
        with pytest.raises(services.DomainServiceError, match="store you can manage"):
            services.create_order(
                user,
                kind=DomainOrder.Kind.REGISTER,
                domain="example.cm",
                store_id=str(store.id),
            )

    def test_invalid_kind_years_and_domain(self, user, contact):
        with pytest.raises(services.DomainServiceError):
            services.create_order(user, kind="bogus", domain="example.cm")
        with pytest.raises(services.DomainServiceError):
            services.create_order(user, kind=DomainOrder.Kind.REGISTER, domain="example.cm", years=0)
        with pytest.raises(services.DomainServiceError):
            services.create_order(user, kind=DomainOrder.Kind.REGISTER, domain="not a domain")


class TestTransferOrder:
    def test_transfer_order_success(self, user, contact, camoo_fake):
        camoo_fake.route("POST", "/domains/validate-transfer", result={"status": "Y"})
        route_availability(camoo_fake, label="moved", tld="com", transfer="8000")
        order = services.create_order(
            user,
            kind=DomainOrder.Kind.TRANSFER,
            domain="moved.com",
            auth_code="EPP-SECRET",
            years=1,
        )
        assert order.kind == DomainOrder.Kind.TRANSFER
        assert order.auth_code == "EPP-SECRET"
        assert order.amount == Decimal("9600")
        assert order.contact_snapshot["name"] == "Jane Doe"
        assert camoo_fake.last_call("POST", "/domains/validate-transfer")["data"] == {
            "domain-name": "moved.com"
        }

    def test_transfer_requires_auth_code_and_contact(self, user, contact):
        with pytest.raises(services.DomainServiceError, match="authorization"):
            services.create_order(
                user, kind=DomainOrder.Kind.TRANSFER, domain="moved.com", auth_code=""
            )
        with pytest.raises(services.DomainServiceError, match="registrant contact"):
            services.create_order(
                make_user("nocontact@koraa.test"),
                kind=DomainOrder.Kind.TRANSFER,
                domain="moved.com",
                auth_code="EPP",
            )

    @pytest.mark.parametrize("status", ["N", 0, "0", False, "no", "", None])
    def test_transfer_rejects_non_transferable(self, user, contact, camoo_fake, status):
        camoo_fake.route(
            "POST", "/domains/validate-transfer", result={"status": status}
        )
        with pytest.raises(services.DomainServiceError, match="cannot be transferred"):
            services.create_order(
                user,
                kind=DomainOrder.Kind.TRANSFER,
                domain="moved.com",
                auth_code="EPP",
            )

    def test_transfer_validation_error_maps(self, user, contact, camoo_fake):
        camoo_fake.route(
            "POST", "/domains/validate-transfer", error=camoo.CamooUnavailable("down")
        )
        with pytest.raises(services.DomainServiceError) as exc:
            services.create_order(
                user,
                kind=DomainOrder.Kind.TRANSFER,
                domain="moved.com",
                auth_code="EPP",
            )
        assert exc.value.status_code == 503

    def test_transfer_rejects_existing_domain(self, user, contact, camoo_fake):
        make_domain(user, "moved.com")
        with pytest.raises(services.DomainServiceError) as exc:
            services.create_order(
                user,
                kind=DomainOrder.Kind.TRANSFER,
                domain="moved.com",
                auth_code="EPP",
            )
        assert exc.value.status_code == 409


class TestRenewOrder:
    def test_renew_order_success(self, user, camoo_fake):
        domain = make_domain(user, "example.cm", camoo_id="1001")
        route_availability(camoo_fake, renew="7000")
        order = services.create_order(
            user, kind=DomainOrder.Kind.RENEW, domain="example.cm", years=2
        )
        assert order.registered_domain_id == domain.id
        assert order.amount == Decimal("16800")
        assert order.contact_snapshot == {}
        assert order.nameservers == []

    def test_renew_requires_owned_domain(self, user, other_user, camoo_fake):
        with pytest.raises(services.DomainServiceError) as exc:
            services.create_order(
                user, kind=DomainOrder.Kind.RENEW, domain="example.cm"
            )
        assert exc.value.status_code == 404

        make_domain(other_user, "foreign.cm")
        with pytest.raises(services.DomainServiceError) as exc:
            services.create_order(
                user, kind=DomainOrder.Kind.RENEW, domain="foreign.cm"
            )
        assert exc.value.status_code == 404

    def test_renew_requires_camoo_id(self, user):
        make_domain(user, "example.cm", camoo_id="")
        with pytest.raises(services.DomainServiceError, match="registrar"):
            services.create_order(user, kind=DomainOrder.Kind.RENEW, domain="example.cm")

    def test_renew_rejects_connect_to_store(self, user):
        domain = make_domain(user, "example.cm")
        with pytest.raises(services.DomainServiceError, match="Only new registrations"):
            services.create_order(
                user,
                kind=DomainOrder.Kind.RENEW,
                domain="example.cm",
                connect_to_store=True,
                store_id=str(make_store(user).id),
                registered_domain=domain,
            )

    def test_create_renewal_order_wrapper(self, user, camoo_fake):
        domain = make_domain(user, "example.cm")
        route_availability(camoo_fake, renew="7000")
        order = services.create_renewal_order(user, domain, years=1)
        assert order.kind == DomainOrder.Kind.RENEW
        assert order.registered_domain_id == domain.id


class TestPaymentInitiation:
    def test_initiate_creates_transaction_and_awaits_payment(
        self, user, direct_pay, db
    ):
        order = make_order(user)
        payload = payments.initiate_order_payment(order.id, user, "670000000")

        assert payload["status"] == DomainOrder.Status.AWAITING_PAYMENT
        assert payload["transaction_id"] == "tx-1"
        assert payload["reused"] is False
        assert payload["unavailable"] is False
        order.refresh_from_db()
        assert order.status == DomainOrder.Status.AWAITING_PAYMENT
        txn = order.payment_transaction
        assert txn is not None
        assert txn.fapshi_trans_id == "tx-1"
        assert txn.fapshi_status == "PENDING"
        assert txn.status == "pending"
        assert txn.provider == "fapshi"
        assert txn.metadata["domain_order_id"] == str(order.id)
        assert txn.external_id.startswith("dom-")
        assert len(direct_pay) == 1
        assert direct_pay[0]["amount"] == order.amount
        assert direct_pay[0]["phone"] == "670000000"
        assert direct_pay[0]["external_id"] == txn.external_id
        assert direct_pay[0]["email"] == user.email
        assert "example.cm" in direct_pay[0]["message"]
        assert DomainActivity.objects.filter(action="order.payment_initiated").exists()

    def test_initiate_reuses_pending_charge(self, user, direct_pay, db):
        order = make_order(user)
        payments.initiate_order_payment(order.id, user, "670000000")
        second = payments.initiate_order_payment(order.id, user, "670000000")
        assert second["reused"] is True
        assert second["transaction_id"] == "tx-1"
        assert len(direct_pay) == 1

    def test_initiate_reuses_unresolved_attempt_without_charging(
        self, user, direct_pay, db
    ):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        txn = PaymentTransaction.objects.create(
            user=user,
            external_id="dom-unresolved",
            amount=order.amount,
            currency="XAF",
            status="pending",
            provider="fapshi",
            metadata={"domain_order_id": str(order.id), "unresolved": True},
        )
        order.payment_transaction = txn
        order.save(update_fields=["payment_transaction"])
        payload = payments.initiate_order_payment(order.id, user, "670000000")
        assert payload["reused"] is True
        assert payload["unavailable"] is True
        assert "unresolved" in payload["message"]
        assert not direct_pay

    def test_initiate_completed_order_returns_reused(self, user, direct_pay, db):
        order = make_order(user, status=DomainOrder.Status.COMPLETED)
        payload = payments.initiate_order_payment(order.id, user, "670000000")
        assert payload["reused"] is True
        assert payload["status"] == DomainOrder.Status.COMPLETED
        assert "already complete" in payload["message"]
        assert not direct_pay

    @pytest.mark.parametrize(
        "status",
        [
            DomainOrder.Status.PAID,
            DomainOrder.Status.PROVISIONING,
            DomainOrder.Status.PROVISIONING_FAILED,
        ],
    )
    def test_initiate_paid_states_return_reused(self, user, direct_pay, db, status):
        order = make_order(user, status=status)
        payload = payments.initiate_order_payment(order.id, user, "670000000")
        assert payload["reused"] is True
        assert "already been received" in payload["message"]
        assert not direct_pay

    def test_initiate_rejected_marks_order_failed(self, user, monkeypatch, db):
        order = make_order(user)

        def reject(**kwargs):
            raise fapshi.FapshiRejected("Insufficient balance")

        monkeypatch.setattr(fapshi, "direct_pay", reject)
        with pytest.raises(payments.DomainPaymentError) as exc:
            payments.initiate_order_payment(order.id, user, "670000000")
        assert exc.value.status_code == 400
        order.refresh_from_db()
        assert order.status == DomainOrder.Status.FAILED
        assert order.error_message == (
            "Payment rejected: The payment was declined. Check your Mobile "
            "Money balance and try again."
        )
        assert "Insufficient balance" not in order.error_message
        txn = order.payment_transaction
        assert txn.status == "failed"
        assert txn.fapshi_status == "REJECTED"
        assert txn.metadata["error"] == order.error_message
        assert "Insufficient balance" not in txn.metadata["error"]
        assert DomainActivity.objects.filter(action="order.payment_rejected").exists()

    def test_retry_after_failed_charge_creates_new_transaction(
        self, user, monkeypatch, db
    ):
        order = make_order(user)

        def reject(**kwargs):
            raise fapshi.FapshiRejected("Insufficient balance")

        monkeypatch.setattr(fapshi, "direct_pay", reject)
        with pytest.raises(payments.DomainPaymentError):
            payments.initiate_order_payment(order.id, user, "670000000")

        first = DomainOrder.objects.get(pk=order.pk).payment_transaction
        assert first.fapshi_trans_id == ""
        assert first.status == "failed"

        calls = []

        def accept(**kwargs):
            calls.append(kwargs)
            return "tx-retry"

        monkeypatch.setattr(fapshi, "direct_pay", accept)
        payload = payments.initiate_order_payment(order.id, user, "670000000")

        assert payload["transaction_id"] == "tx-retry"
        assert len(calls) == 1
        order.refresh_from_db()
        assert order.status == DomainOrder.Status.AWAITING_PAYMENT
        assert order.payment_transaction_id != first.id
        assert order.payment_transaction.fapshi_trans_id == "tx-retry"
        first.refresh_from_db()
        assert first.status == "failed"
        assert first.fapshi_trans_id == ""

    def test_initiate_rejection_hides_raw_gateway_payload(self, user, monkeypatch, db):
        order = make_order(user)

        def reject(**kwargs):
            raise fapshi.FapshiRejected(
                'Fapshi POST /direct-pay returned 400: {"message":"IP not whitelisted"}'
            )

        monkeypatch.setattr(fapshi, "direct_pay", reject)
        with pytest.raises(payments.DomainPaymentError) as exc:
            payments.initiate_order_payment(order.id, user, "670000000")
        message = exc.value.message
        assert "Fapshi" not in message
        assert "IP not whitelisted" not in message
        assert "payment service could not start" in message.lower()
        order.refresh_from_db()
        assert "IP not whitelisted" not in order.error_message
        assert "payment service could not start" in order.error_message.lower()
        assert "IP not whitelisted" not in order.payment_transaction.metadata["error"]
        assert "payment service could not start" in order.payment_transaction.metadata["error"].lower()
        activity = DomainActivity.objects.get(action="order.payment_rejected")
        assert "Fapshi" not in activity.message
        assert "IP not whitelisted" not in activity.message

    def test_initiate_unavailable_leaves_unresolved(self, user, monkeypatch, db):
        order = make_order(user)

        def unavailable(**kwargs):
            raise fapshi.FapshiUnavailable("connection reset")

        monkeypatch.setattr(fapshi, "direct_pay", unavailable)
        payload = payments.initiate_order_payment(order.id, user, "670000000")
        assert payload["unavailable"] is True
        assert payload["status"] == DomainOrder.Status.AWAITING_PAYMENT
        order.refresh_from_db()
        assert order.status == DomainOrder.Status.AWAITING_PAYMENT
        assert order.metadata["payment_unresolved"] is True
        txn = order.payment_transaction
        assert txn.status == "pending"
        assert txn.metadata["unresolved"] is True
        assert txn.fapshi_trans_id == ""
        assert DomainActivity.objects.filter(action="order.payment_unavailable").exists()

    def test_initiate_invalid_phone_is_rejected_before_charge(
        self, user, direct_pay, db
    ):
        order = make_order(user)
        with pytest.raises(payments.DomainPaymentError) as exc:
            payments.initiate_order_payment(order.id, user, "not-a-phone")
        assert exc.value.status_code == 400
        assert not direct_pay
        order.refresh_from_db()
        assert order.payment_transaction is None
        assert order.status == DomainOrder.Status.PENDING

    def test_initiate_foreign_order_is_not_found(self, user, other_user, db):
        order = make_order(user)
        with pytest.raises(payments.DomainPaymentError) as exc:
            payments.initiate_order_payment(order.id, other_user, "670000000")
        assert exc.value.status_code == 404

    def test_initiate_zero_amount_is_rejected(self, user, direct_pay, db):
        order = make_order(user, amount=Decimal("0"))
        with pytest.raises(payments.DomainPaymentError):
            payments.initiate_order_payment(order.id, user, "670000000")
        assert not direct_pay


class TestVerifyPayment:
    def test_without_transaction_waits(self, user, db):
        order = make_order(user)
        payload = payments.verify_order_payment(order.id, user=user)
        assert payload["payment_status"] == "CREATED"
        assert "Waiting for payment" in payload["message"]

    def test_without_fapshi_id_is_unavailable(self, user, db):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        txn = PaymentTransaction.objects.create(
            user=user,
            external_id="dom-1",
            amount=order.amount,
            currency="XAF",
            status="pending",
            metadata={"domain_order_id": str(order.id)},
        )
        order.payment_transaction = txn
        order.save(update_fields=["payment_transaction"])
        payload = payments.verify_order_payment(order.id, user=user)
        assert payload["unavailable"] is True
        assert "still being confirmed" in payload["message"]

    def test_pending_status_is_paced_by_gate(self, user, monkeypatch, db):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        make_domain_transaction(user, order)
        calls = set_payment_status(monkeypatch, fapshi.STATUS_PENDING)

        first = payments.verify_order_payment(order.id, user=user)
        second = payments.verify_order_payment(order.id, user=user)

        assert first["status"] == DomainOrder.Status.AWAITING_PAYMENT
        assert first["payment_status"] == "PENDING"
        assert second["status"] == DomainOrder.Status.AWAITING_PAYMENT
        assert len(calls) == 1

    def test_failed_status_marks_order_failed(self, user, monkeypatch, db):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        txn = make_domain_transaction(user, order)
        set_payment_status(monkeypatch, fapshi.STATUS_FAILED)

        payload = payments.verify_order_payment(order.id, user=user)

        order.refresh_from_db()
        txn.refresh_from_db()
        assert order.status == DomainOrder.Status.FAILED
        assert order.failed_at is not None
        assert txn.status == "failed"
        assert txn.settled_at is not None
        assert payload["status"] == DomainOrder.Status.FAILED
        assert payload["settled"] is False
        assert DomainActivity.objects.filter(action="order.payment_failed").exists()

    def test_successful_status_settles_and_provisions(
        self, user, monkeypatch, stub_provisioning, db
    ):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        txn = make_domain_transaction(user, order)
        set_payment_status(monkeypatch, fapshi.STATUS_SUCCESSFUL)

        payload = payments.verify_order_payment(order.id, user=user)

        order.refresh_from_db()
        txn.refresh_from_db()
        assert order.status == DomainOrder.Status.PAID
        assert txn.status == "successful"
        assert txn.settled_at is not None
        assert txn.metadata["processed"] is True
        assert stub_provisioning == [order.id]
        assert payload["settled"] is True
        assert payload["payment_status"] == "SUCCESSFUL"

    def test_successful_then_provisioning_completed(self, user, monkeypatch, db, camoo_fake):
        contact = make_contact(user, camoo_contact_id="cont-1")
        order = make_order(
            user,
            status=DomainOrder.Status.AWAITING_PAYMENT,
            contact=contact,
            nameservers=["ns1.test", "ns2.test"],
        )
        make_domain_transaction(user, order)
        set_payment_status(monkeypatch, fapshi.STATUS_SUCCESSFUL)
        camoo_fake.route(
            "POST",
            REGISTER_URL,
            result={"id": "900", "domain": "example.cm", "message": "registered"},
        )

        payload = payments.verify_order_payment(order.id, user=user)

        order.refresh_from_db()
        assert order.status == DomainOrder.Status.COMPLETED
        assert order.provisioned_at is not None
        assert payload["provisioned"] is True
        assert payload["status"] == DomainOrder.Status.COMPLETED
        assert RegisteredDomain.objects.filter(
            domain="example.cm", camoo_id="900", user=user
        ).exists()

    def test_unreachable_fapshi_leaves_state_untouched(self, user, monkeypatch, db):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        txn = make_domain_transaction(user, order)

        def down(trans_id):
            raise fapshi.FapshiUnavailable("connection reset")

        monkeypatch.setattr(fapshi, "payment_status", down)
        payload = payments.verify_order_payment(order.id, user=user)
        assert payload["unavailable"] is True
        order.refresh_from_db()
        txn.refresh_from_db()
        assert order.status == DomainOrder.Status.AWAITING_PAYMENT
        assert txn.status == "pending"
        assert txn.settled_at is None

    def test_settled_successful_transaction_self_heals_failed_order(
        self, user, stub_provisioning, db
    ):
        order = make_order(user, status=DomainOrder.Status.FAILED)
        txn = make_domain_transaction(user, order, status="successful")
        txn.settled_at = timezone.now()
        txn.save(update_fields=["settled_at"])
        payload = payments.verify_order_payment(order.id, user=user)
        assert payload["settled"] is True
        order.refresh_from_db()
        assert order.status == DomainOrder.Status.PAID

    def test_provisioning_failed_returns_settled_without_fapshi(
        self, user, monkeypatch, db
    ):
        order = make_order(
            user,
            status=DomainOrder.Status.PROVISIONING_FAILED,
            error_message="Registrar rejected",
        )
        make_domain_transaction(user, order)
        calls = set_payment_status(monkeypatch, fapshi.STATUS_SUCCESSFUL)
        payload = payments.verify_order_payment(order.id, user=user)
        assert payload["settled"] is True
        assert payload["payment_status"] == "SUCCESSFUL"
        assert "Registrar rejected" in payload["message"]
        assert not calls

    def test_completed_order_short_circuits(self, user, db):
        order = make_order(user, status=DomainOrder.Status.COMPLETED)
        payload = payments.verify_order_payment(order.id, user=user)
        assert payload["settled"] is True
        assert payload["status"] == DomainOrder.Status.COMPLETED


class TestWebhooks:
    def test_webhook_fetches_verdict_from_fapshi_not_payload(
        self, user, monkeypatch, stub_provisioning, db
    ):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        txn = make_domain_transaction(user, order, trans_id="tx-wh-1")
        set_payment_status(monkeypatch, fapshi.STATUS_SUCCESSFUL)

        result = payments.handle_domain_webhook(
            {"transId": "tx-wh-1", "status": "FAILED", "externalId": txn.external_id}
        )

        assert result["status"] == "processed"
        order.refresh_from_db()
        assert order.status == DomainOrder.Status.PAID
        assert stub_provisioning == [order.id]

    def test_webhook_lookup_by_trans_id_only(self, user, monkeypatch, stub_provisioning, db):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        make_domain_transaction(user, order, trans_id="tx-wh-2")
        set_payment_status(monkeypatch, fapshi.STATUS_FAILED)
        result = payments.handle_domain_webhook({"transId": "tx-wh-2"})
        assert result["status"] == "processed"
        order.refresh_from_db()
        assert order.status == DomainOrder.Status.FAILED

    def test_webhook_ignores_unknown_and_non_domain_transactions(
        self, user, other_user, db
    ):
        assert payments.handle_domain_webhook({"transId": "nope"}) == {"status": "ignored"}
        txn = PaymentTransaction.objects.create(
            user=other_user,
            external_id="other-1",
            fapshi_trans_id="tx-other",
            amount=Decimal("1000"),
            metadata={},
        )
        assert payments.handle_domain_webhook({"transId": txn.fapshi_trans_id}) == {
            "status": "ignored"
        }

    def test_webhook_deferred_when_fapshi_unavailable(self, user, monkeypatch, db):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        make_domain_transaction(user, order, trans_id="tx-wh-3")

        def down(trans_id):
            raise fapshi.FapshiUnavailable("connection reset")

        monkeypatch.setattr(fapshi, "payment_status", down)
        result = payments.handle_domain_webhook({"transId": "tx-wh-3"})
        assert result["status"] == "deferred"
        order.refresh_from_db()
        assert order.status == DomainOrder.Status.AWAITING_PAYMENT

    def test_webhook_deferred_without_any_trans_id(self, user, db):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        txn = PaymentTransaction.objects.create(
            user=user,
            external_id="dom-1",
            amount=order.amount,
            currency="XAF",
            status="pending",
            metadata={"domain_order_id": str(order.id)},
        )
        order.payment_transaction = txn
        order.save(update_fields=["payment_transaction"])
        assert payments.handle_domain_webhook({"externalId": "dom-1"}) == {
            "status": "deferred"
        }

    def test_settled_webhook_does_not_refetch_fapshi(self, user, monkeypatch, db):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        txn = make_domain_transaction(user, order, trans_id="tx-wh-4")
        txn.status = "failed"
        txn.fapshi_status = fapshi.STATUS_FAILED
        txn.settled_at = timezone.now()
        txn.save()
        calls = set_payment_status(monkeypatch, fapshi.STATUS_SUCCESSFUL)
        result = payments.handle_domain_transaction(txn)
        assert result["status"] == "processed"
        assert not calls

    def test_settled_successful_webhook_resumes_provisioning(
        self, user, stub_provisioning, db
    ):
        order = make_order(user, status=DomainOrder.Status.PAID)
        txn = make_domain_transaction(user, order, trans_id="tx-wh-5", status="successful")
        txn.settled_at = timezone.now()
        txn.save(update_fields=["settled_at"])
        result = payments.handle_domain_transaction(txn)
        assert result["status"] == "processed"
        assert stub_provisioning == [order.id]

    def test_stale_transaction_webhook_is_ignored(self, user, db):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        old_txn = PaymentTransaction.objects.create(
            user=user,
            external_id="dom-old",
            fapshi_trans_id="tx-old",
            amount=order.amount,
            currency="XAF",
            status="failed",
            metadata={"domain_order_id": str(order.id)},
        )
        new_txn = make_domain_transaction(user, order, trans_id="tx-new")
        assert payments.handle_domain_transaction(old_txn) == {"status": "ignored"}
        assert order.payment_transaction_id == new_txn.id

    def test_shared_fapshi_webhook_routes_domain_transaction(
        self, api_client, user, monkeypatch, stub_provisioning, db
    ):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        make_domain_transaction(user, order, trans_id="tx-shared-1")
        set_payment_status(monkeypatch, fapshi.STATUS_SUCCESSFUL)

        response = api_client.post(
            "/api/v1/payments/webhook/fapshi/",
            {"transId": "tx-shared-1"},
            format="json",
        )

        assert response.status_code == 200
        assert response.data["status"] == "processed"
        order.refresh_from_db()
        assert order.status == DomainOrder.Status.PAID
        assert stub_provisioning == [order.id]

    def test_domain_webhook_endpoint_checks_secret_and_processes(
        self, api_client, user, monkeypatch, stub_provisioning, db
    ):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        make_domain_transaction(user, order, trans_id="tx-dom-wh")
        set_payment_status(monkeypatch, fapshi.STATUS_SUCCESSFUL)
        url = "/api/v1/domains/webhook/fapshi/"

        with override_settings(FAPSHI_WEBHOOK_SECRET="expected"):
            bad = api_client.post(url, {"transId": "tx-dom-wh"}, format="json")
            assert bad.status_code == 403
            good = api_client.post(
                url,
                {"transId": "tx-dom-wh"},
                format="json",
                HTTP_X_WH_SECRET="expected",
            )
            assert good.status_code == 200
            assert good.data["status"] == "processed"

    def test_domain_webhook_endpoint_returns_502_on_processing_error(
        self, api_client, monkeypatch
    ):
        monkeypatch.setattr(
            payments, "handle_domain_webhook", lambda data: (_ for _ in ()).throw(RuntimeError("boom"))
        )
        response = api_client.post(
            "/api/v1/domains/webhook/fapshi/", {"transId": "x"}, format="json"
        )
        assert response.status_code == 502


class TestReconcilePayments:
    def age(self, order, minutes=30):
        when = timezone.now() - timedelta(minutes=minutes)
        DomainOrder.objects.filter(pk=order.pk).update(created_at=when)
        order.refresh_from_db()
        return order

    def test_settles_stranded_successful_payment(
        self, user, monkeypatch, stub_provisioning, db
    ):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        self.age(order)
        make_domain_transaction(user, order, trans_id="tx-rec-1")
        set_payment_status(monkeypatch, fapshi.STATUS_SUCCESSFUL)

        report = payments.reconcile_domain_payments(older_than_minutes=15)

        assert report.examined == 1
        assert report.paid == 1
        order.refresh_from_db()
        assert order.status == DomainOrder.Status.PAID
        assert stub_provisioning == [order.id]

    def test_skips_recent_orders(self, user, monkeypatch, stub_provisioning, db):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        make_domain_transaction(user, order, trans_id="tx-rec-2")
        calls = set_payment_status(monkeypatch, fapshi.STATUS_SUCCESSFUL)
        report = payments.reconcile_domain_payments(older_than_minutes=15)
        assert report.examined == 0
        assert not calls

    def test_counts_unfollowable_and_unreachable(self, user, monkeypatch, db):
        no_txn = make_order(user, status=DomainOrder.Status.PENDING)
        self.age(no_txn)

        no_trans_id_order = make_order(
            user, status=DomainOrder.Status.AWAITING_PAYMENT, domain="two.cm"
        )
        self.age(no_trans_id_order)
        PaymentTransaction.objects.create(
            user=user,
            external_id="dom-no-trans",
            amount=no_trans_id_order.amount,
            currency="XAF",
            status="pending",
            metadata={"domain_order_id": str(no_trans_id_order.id)},
        )
        txn = PaymentTransaction.objects.get(external_id="dom-no-trans")
        no_trans_id_order.payment_transaction = txn
        no_trans_id_order.save(update_fields=["payment_transaction"])

        down_order = make_order(
            user, status=DomainOrder.Status.AWAITING_PAYMENT, domain="three.cm"
        )
        self.age(down_order)
        make_domain_transaction(user, down_order, trans_id="tx-down", external_id="dom-down")

        def down(trans_id):
            raise fapshi.FapshiUnavailable("down")

        monkeypatch.setattr(fapshi, "payment_status", down)
        report = payments.reconcile_domain_payments(older_than_minutes=15)
        assert report.examined == 3
        assert report.unfollowable == 2
        assert report.unreachable == 1

    def test_counts_still_pending_and_failed(self, user, monkeypatch, db):
        pending_order = make_order(
            user, status=DomainOrder.Status.AWAITING_PAYMENT, domain="pending.cm"
        )
        self.age(pending_order)
        make_domain_transaction(user, pending_order, trans_id="tx-pending", external_id="dom-pending")

        failed_order = make_order(
            user, status=DomainOrder.Status.AWAITING_PAYMENT, domain="failed.cm"
        )
        self.age(failed_order)
        make_domain_transaction(user, failed_order, trans_id="tx-failed", external_id="dom-failed")

        def status_for(trans_id):
            return fapshi.STATUS_PENDING if trans_id == "tx-pending" else fapshi.STATUS_EXPIRED

        monkeypatch.setattr(fapshi, "payment_status", status_for)
        report = payments.reconcile_domain_payments(older_than_minutes=15)
        assert report.examined == 2
        assert report.still_pending == 1
        assert report.failed == 1
        pending_order.refresh_from_db()
        failed_order.refresh_from_db()
        assert pending_order.status == DomainOrder.Status.AWAITING_PAYMENT
        assert failed_order.status == DomainOrder.Status.FAILED

    def test_settled_successful_row_is_completed_without_refetch(
        self, user, monkeypatch, stub_provisioning, db
    ):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        self.age(order)
        txn = make_domain_transaction(user, order, trans_id="tx-settled", status="successful")
        txn.settled_at = timezone.now()
        txn.fapshi_status = fapshi.STATUS_SUCCESSFUL
        txn.save()

        def should_not_call(trans_id):
            raise AssertionError("Fapshi should not be called for a settled transaction")

        monkeypatch.setattr(fapshi, "payment_status", should_not_call)
        report = payments.reconcile_domain_payments(older_than_minutes=15)
        assert report.paid == 1
        order.refresh_from_db()
        assert order.status == DomainOrder.Status.PAID
        assert stub_provisioning == [order.id]

    def test_reconcile_task_returns_summary(self, user, monkeypatch, db):
        from apps.domains import tasks

        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        self.age(order)
        make_domain_transaction(user, order, trans_id="tx-task")
        set_payment_status(monkeypatch, fapshi.STATUS_PENDING)
        result = tasks.reconcile_payments(older_than_minutes=15)
        assert result["examined"] == 1
        assert result["still_pending"] == 1
