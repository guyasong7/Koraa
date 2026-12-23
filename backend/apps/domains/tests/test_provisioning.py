"""Idempotent Camoo provisioning for paid domain orders."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone as dt_timezone
from decimal import Decimal

import pytest
from django.core.exceptions import ImproperlyConfigured
from django.utils import timezone

from apps.domains import camoo, provisioning
from apps.domains.models import (
    DomainActivity,
    DomainContact,
    DomainOrder,
    RegisteredDomain,
    StoreDomain,
)
from apps.stores.models import Store

from .helpers import make_contact, make_domain, make_order, make_store

REGISTER_URL = "/domains/register"
TRANSFER_URL = "/domains/transfer"
RENEW_URL = "/domains/renew"


@pytest.fixture
def contact(user):
    return make_contact(user, camoo_contact_id="cont-1")


def mcp_route(camoo_fake, payload):
    camoo_fake.route(
        "POST",
        "/mcp",
        body={"jsonrpc": "2.0", "id": 1, "result": {"structuredContent": payload}},
    )


class TestProvisionRegister:
    def test_register_success_creates_domain_and_completes(self, user, contact, camoo_fake):
        order = make_order(
            user,
            status=DomainOrder.Status.PAID,
            contact=contact,
            years=2,
            nameservers=["ns1.test", "ns2.test"],
        )
        camoo_fake.route(
            "POST",
            REGISTER_URL,
            result={"id": "900", "domain": "example.cm", "message": "registered"},
        )

        result = provisioning.provision_order(order.id)

        assert result.status == DomainOrder.Status.COMPLETED
        assert result.provisioned_at is not None
        assert result.completed_at is not None
        assert result.camoo_order_id == "900"
        domain = RegisteredDomain.objects.get(domain="example.cm")
        assert result.registered_domain_id == domain.id
        assert domain.user_id == user.id
        assert domain.camoo_id == "900"
        assert domain.status == RegisteredDomain.Status.ACTIVE
        assert domain.nameservers == ["ns1.test", "ns2.test"]
        assert domain.contact_id == contact.id
        assert domain.auto_renew is False
        assert domain.registered_at is not None
        assert abs((domain.expires_at - (timezone.now() + timedelta(days=730))).total_seconds()) < 60
        assert domain.metadata["register_order_id"] == str(order.id)
        assert DomainActivity.objects.filter(
            action="order.provisioned", success=True, order=order
        ).exists()
        call = camoo_fake.last_call("POST", REGISTER_URL)
        assert call["data"] == {
            "domain-name": "example.cm",
            "years": 2,
            "ns": "ns1.test,ns2.test",
            "reg-contact-id": "cont-1",
            "admin-contact-id": "cont-1",
            "tech-contact-id": "cont-1",
            "billing-contact-id": "cont-1",
        }

    def test_register_uses_default_nameservers_and_auto_renew(self, user, contact, camoo_fake):
        order = make_order(
            user,
            status=DomainOrder.Status.PAID,
            contact=contact,
            auto_renew=True,
            nameservers=[],
        )
        camoo_fake.route("POST", REGISTER_URL, result={"id": "901"})
        result = provisioning.provision_order(order.id)
        assert result.status == DomainOrder.Status.COMPLETED
        domain = RegisteredDomain.objects.get(domain="example.cm")
        assert domain.nameservers == ["ns1.camoogroup.com", "ns2.camoogroup.com"]
        assert domain.auto_renew is True

    def test_provision_is_idempotent(self, user, contact, camoo_fake):
        order = make_order(user, status=DomainOrder.Status.PAID, contact=contact)
        camoo_fake.route("POST", REGISTER_URL, result={"id": "902"})
        first = provisioning.provision_order(order.id)
        second = provisioning.provision_order(order.id)
        assert first.status == second.status == DomainOrder.Status.COMPLETED
        assert second.provisioning_attempts == 1
        assert len(camoo_fake.calls_for("POST", REGISTER_URL)) == 1

    def test_provision_skips_unpaid_or_failed_orders(self, user, contact, camoo_fake):
        for status in (
            DomainOrder.Status.PENDING,
            DomainOrder.Status.AWAITING_PAYMENT,
            DomainOrder.Status.FAILED,
        ):
            order = make_order(
                user,
                status=status,
                contact=contact,
                domain=f"{status}.cm",
            )
            result = provisioning.provision_order(order.id)
            assert result.status == status
            assert result.provisioning_attempts == 0
        assert not camoo_fake.calls

    def test_syncs_contact_before_register(self, user, camoo_fake):
        contact = make_contact(user, camoo_contact_id="")
        order = make_order(user, status=DomainOrder.Status.PAID, contact=contact)
        camoo_fake.route("GET", "/customers/get-by-email", result={"id": "cust-1"})
        camoo_fake.route("POST", "/contacts/add", result={"id": "cont-new"})
        camoo_fake.route("POST", REGISTER_URL, result={"id": "903"})

        result = provisioning.provision_order(order.id)

        assert result.status == DomainOrder.Status.COMPLETED
        assert camoo_fake.last_call("POST", REGISTER_URL)["data"]["reg-contact-id"] == "cont-new"
        contact.refresh_from_db()
        assert contact.camoo_contact_id == "cont-new"

    def test_snapshot_creates_contact_when_order_has_none(self, user, camoo_fake):
        snapshot = {
            "name": "Snapshot Owner",
            "company": "Snapshot Co",
            "email": "snapshot@example.com",
            "address_1": "1 Snapshot Road",
            "address_2": "",
            "address_3": "",
            "city": "Bafoussam",
            "state": "Ouest",
            "ccode": "CM",
            "zipcode": "00237",
            "phone_cc": "237",
            "phone": "670000777",
            "fax_cc": "",
            "fax": "",
        }
        order = make_order(
            user,
            status=DomainOrder.Status.PAID,
            contact=None,
            contact_snapshot=snapshot,
        )
        camoo_fake.route("GET", "/customers/get-by-email", result={"id": "cust-snap"})
        camoo_fake.route("POST", "/contacts/add", result={"id": "cont-snap"})
        camoo_fake.route("POST", REGISTER_URL, result={"id": "904"})

        result = provisioning.provision_order(order.id)

        assert result.status == DomainOrder.Status.COMPLETED
        created = DomainContact.objects.get(user=user, email="snapshot@example.com")
        assert created.name == "Snapshot Owner"
        assert created.phone == "670000777"
        assert result.contact_id == created.id
        assert camoo_fake.last_call("POST", REGISTER_URL)["data"]["reg-contact-id"] == "cont-snap"

    def test_snapshot_reuses_existing_contact_by_email(self, user, camoo_fake):
        existing = make_contact(user, email="existing@example.com", camoo_contact_id="cont-old")
        order = make_order(
            user,
            status=DomainOrder.Status.PAID,
            contact=None,
            contact_snapshot={"email": "existing@example.com", "name": "Existing"},
        )
        camoo_fake.route("POST", REGISTER_URL, result={"id": "905"})

        result = provisioning.provision_order(order.id)

        assert result.status == DomainOrder.Status.COMPLETED
        assert result.contact_id == existing.id
        assert DomainContact.objects.filter(user=user, email="existing@example.com").count() == 1

    def test_missing_contact_snapshot_is_rejected(self, user, camoo_fake):
        order = make_order(
            user, status=DomainOrder.Status.PAID, contact=None, contact_snapshot={}
        )
        result = provisioning.provision_order(order.id)
        assert result.status == DomainOrder.Status.PROVISIONING_FAILED
        assert result.error_message == (
            "The registrar rejected this order. Please check the domain "
            "details or contact support."
        )
        assert "registrant contact" not in result.error_message.lower()
        assert result.metadata["retryable"] is False


class TestProvisionTransferAndRenew:
    def test_transfer_success_marks_domain_transferring(self, user, contact, camoo_fake):
        order = make_order(
            user,
            kind=DomainOrder.Kind.TRANSFER,
            domain="moved.com",
            tld="com",
            auth_code="EPP-123",
            status=DomainOrder.Status.PAID,
            contact=contact,
            nameservers=["ns1.test", "ns2.test"],
        )
        camoo_fake.route("POST", TRANSFER_URL, result={"id": "t-1"})
        result = provisioning.provision_order(order.id)
        assert result.status == DomainOrder.Status.COMPLETED
        domain = RegisteredDomain.objects.get(domain="moved.com")
        assert domain.status == RegisteredDomain.Status.TRANSFERRING
        assert domain.camoo_id == "t-1"
        call = camoo_fake.last_call("POST", TRANSFER_URL)
        assert call["data"]["auth-code"] == "EPP-123"
        assert call["data"]["domain-name"] == "moved.com"

    def test_renew_success_extends_existing_expiry(self, user, camoo_fake):
        expiry = datetime(2027, 3, 4, 5, 6, 7, tzinfo=dt_timezone.utc)
        domain = make_domain(user, "example.cm", camoo_id="1001", expires_at=expiry)
        order = make_order(
            user,
            kind=DomainOrder.Kind.RENEW,
            status=DomainOrder.Status.PAID,
            years=2,
            registered_domain=domain,
        )
        camoo_fake.route("POST", RENEW_URL, result={"id": "r-1"})

        result = provisioning.provision_order(order.id)

        assert result.status == DomainOrder.Status.COMPLETED
        domain.refresh_from_db()
        assert domain.expires_at == expiry + timedelta(days=730)
        assert domain.status == RegisteredDomain.Status.ACTIVE
        call = camoo_fake.last_call("POST", RENEW_URL)
        assert call["data"] == {
            "id": "1001",
            "years": 2,
            "endtime": int(expiry.timestamp()),
        }

    def test_renew_expired_domain_extends_from_now_and_reactivates(self, user, camoo_fake):
        domain = make_domain(
            user,
            "example.cm",
            expires_at=timezone.now() - timedelta(days=30),
            status=RegisteredDomain.Status.EXPIRED,
        )
        order = make_order(
            user,
            kind=DomainOrder.Kind.RENEW,
            status=DomainOrder.Status.PAID,
            years=1,
            registered_domain=domain,
        )
        camoo_fake.route("POST", RENEW_URL, result={"id": "r-2"})
        before = timezone.now()
        result = provisioning.provision_order(order.id)
        assert result.status == DomainOrder.Status.COMPLETED
        domain.refresh_from_db()
        assert domain.status == RegisteredDomain.Status.ACTIVE
        assert before + timedelta(days=365) <= domain.expires_at <= timezone.now() + timedelta(days=365)

    def test_renew_without_camoo_id_is_rejected(self, user, camoo_fake):
        domain = make_domain(user, "example.cm", camoo_id="")
        order = make_order(
            user,
            kind=DomainOrder.Kind.RENEW,
            status=DomainOrder.Status.PAID,
            registered_domain=domain,
        )
        result = provisioning.provision_order(order.id)
        assert result.status == DomainOrder.Status.PROVISIONING_FAILED
        assert result.error_message == (
            "The registrar rejected this order. Please check the domain "
            "details or contact support."
        )
        assert "registrar id" not in result.error_message.lower()
        assert result.metadata["retryable"] is False


class TestProvisionFailuresAndRetry:
    def test_rejected_is_terminal_until_forced(self, user, contact, camoo_fake):
        order = make_order(user, status=DomainOrder.Status.PAID, contact=contact)
        camoo_fake.reject("POST", REGISTER_URL, "Domain already taken")

        result = provisioning.provision_order(order.id)

        assert result.status == DomainOrder.Status.PROVISIONING_FAILED
        assert result.error_message == (
            "The registrar rejected this order. Please check the domain "
            "details or contact support."
        )
        assert "Domain already taken" not in result.error_message
        assert result.metadata["retryable"] is False
        assert result.metadata["last_outcome"] == "rejected"
        assert result.provisioning_attempts == 1
        assert result.provisioned_at is None
        assert DomainActivity.objects.filter(
            action="order.provision_failed", success=False
        ).exists()

        again = provisioning.provision_order(order.id)
        assert again.provisioning_attempts == 1
        assert len(camoo_fake.calls_for("POST", REGISTER_URL)) == 1

        forced = provisioning.provision_order(order.id, force=True)
        assert forced.provisioning_attempts == 2
        assert len(camoo_fake.calls_for("POST", REGISTER_URL)) == 2

    def test_unavailable_then_mcp_confirms_absent_retries(self, user, contact, camoo_fake):
        order = make_order(user, status=DomainOrder.Status.PAID, contact=contact)
        camoo_fake.route(
            "POST", REGISTER_URL, error=camoo.CamooUnavailable("timeout")
        )

        first = provisioning.provision_order(order.id)
        assert first.status == DomainOrder.Status.PROVISIONING_FAILED
        assert first.metadata["retryable"] is True
        assert first.metadata["ambiguous"] is True
        assert first.metadata["last_outcome"] == "unavailable"
        assert first.provisioning_attempts == 1

        camoo_fake.route("POST", REGISTER_URL, result={"id": "910"})
        mcp_route(camoo_fake, {"domains": []})

        second = provisioning.provision_order(order.id)

        assert second.status == DomainOrder.Status.COMPLETED
        assert second.provisioning_attempts == 2
        assert second.camoo_order_id == "910"
        assert len(camoo_fake.calls_for("POST", REGISTER_URL)) == 2
        assert camoo_fake.calls_for("POST", "/mcp")

    def test_unavailable_then_mcp_finds_domain_completes_without_retry(
        self, user, contact, camoo_fake
    ):
        order = make_order(user, status=DomainOrder.Status.PAID, contact=contact)
        camoo_fake.route(
            "POST", REGISTER_URL, error=camoo.CamooUnavailable("timeout")
        )
        provisioning.provision_order(order.id)

        camoo_fake.route("POST", REGISTER_URL, result={"id": "should-not-be-used"})
        mcp_route(
            camoo_fake,
            {"domains": [{"domain": "example.cm", "id": "777", "status": "active"}]},
        )

        recovered = provisioning.provision_order(order.id)

        assert recovered.status == DomainOrder.Status.COMPLETED
        assert recovered.camoo_order_id == "777"
        assert len(camoo_fake.calls_for("POST", REGISTER_URL)) == 1
        domain = RegisteredDomain.objects.get(domain="example.cm")
        assert domain.camoo_id == "777"
        assert "recovered" in recovered.metadata["provisioned_message"].lower()

    def test_unavailable_then_mcp_unavailable_does_not_retry_blind(
        self, user, contact, camoo_fake
    ):
        order = make_order(user, status=DomainOrder.Status.PAID, contact=contact)
        camoo_fake.route(
            "POST", REGISTER_URL, error=camoo.CamooUnavailable("timeout")
        )
        provisioning.provision_order(order.id)
        camoo_fake.route("POST", "/mcp", error=camoo.CamooUnavailable("down"))

        second = provisioning.provision_order(order.id)

        assert second.status == DomainOrder.Status.PROVISIONING_FAILED
        assert second.provisioning_attempts == 2
        assert second.metadata["retryable"] is True
        assert "could not be verified" in second.error_message
        assert len(camoo_fake.calls_for("POST", REGISTER_URL)) == 1

    def test_ambiguous_renew_retries_when_remote_expiry_unchanged(
        self, user, camoo_fake
    ):
        expiry = datetime(2027, 1, 1, tzinfo=dt_timezone.utc)
        domain = make_domain(user, "example.cm", expires_at=expiry)
        order = make_order(
            user,
            kind=DomainOrder.Kind.RENEW,
            status=DomainOrder.Status.PAID,
            registered_domain=domain,
        )
        attempts = {"n": 0}

        def renew_handler(call):
            attempts["n"] += 1
            if attempts["n"] == 1:
                raise camoo.CamooUnavailable("timeout")
            payload = {"status": "OK", "result": {"id": "r-ok"}}
            return 200, payload, "{}"

        camoo_fake.route("POST", RENEW_URL, handler=renew_handler)
        first = provisioning.provision_order(order.id)
        assert first.status == DomainOrder.Status.PROVISIONING_FAILED
        assert first.metadata["renew_from_expires_at"] == expiry.isoformat()

        mcp_route(
            camoo_fake,
            {"domains": [{"domain": "example.cm", "expires_at": int(expiry.timestamp())}]},
        )
        second = provisioning.provision_order(order.id)

        assert second.status == DomainOrder.Status.COMPLETED
        assert attempts["n"] == 2
        domain.refresh_from_db()
        assert domain.expires_at == expiry + timedelta(days=365)

    def test_ambiguous_renew_completes_when_remote_expiry_advanced(self, user, camoo_fake):
        expiry = datetime(2027, 1, 1, tzinfo=dt_timezone.utc)
        domain = make_domain(user, "example.cm", expires_at=expiry)
        order = make_order(
            user,
            kind=DomainOrder.Kind.RENEW,
            status=DomainOrder.Status.PAID,
            registered_domain=domain,
        )
        camoo_fake.route("POST", RENEW_URL, error=camoo.CamooUnavailable("timeout"))
        provisioning.provision_order(order.id)

        mcp_route(
            camoo_fake,
            {
                "domains": [
                    {
                        "domain": "example.cm",
                        "expires_at": int((expiry + timedelta(days=365)).timestamp()),
                    }
                ]
            },
        )
        second = provisioning.provision_order(order.id)

        assert second.status == DomainOrder.Status.COMPLETED
        assert len(camoo_fake.calls_for("POST", RENEW_URL)) == 1
        domain.refresh_from_db()
        assert domain.expires_at == expiry + timedelta(days=365)

    def test_ambiguous_renew_without_remote_record_stays_failed(self, user, camoo_fake):
        expiry = datetime(2027, 1, 1, tzinfo=dt_timezone.utc)
        domain = make_domain(user, "example.cm", expires_at=expiry)
        order = make_order(
            user,
            kind=DomainOrder.Kind.RENEW,
            status=DomainOrder.Status.PAID,
            registered_domain=domain,
        )
        camoo_fake.route("POST", RENEW_URL, error=camoo.CamooUnavailable("timeout"))
        provisioning.provision_order(order.id)
        mcp_route(camoo_fake, {"domains": []})

        second = provisioning.provision_order(order.id)

        assert second.status == DomainOrder.Status.PROVISIONING_FAILED
        assert len(camoo_fake.calls_for("POST", RENEW_URL)) == 1

    def test_unconfigured_is_terminal(self, user, contact, settings):
        settings.CAMOO_HOSTING_EMAIL = ""
        settings.CAMOO_HOSTING_PASSWORD = ""
        order = make_order(user, status=DomainOrder.Status.PAID, contact=contact)
        result = provisioning.provision_order(order.id)
        assert result.status == DomainOrder.Status.PROVISIONING_FAILED
        assert result.metadata["retryable"] is False
        assert result.metadata["last_outcome"] == "configuration"
        assert "not configured" in result.error_message

    def test_generic_camoo_error_is_retryable_ambiguous(self, user, contact, camoo_fake):
        order = make_order(user, status=DomainOrder.Status.PAID, contact=contact)
        camoo_fake.route("POST", REGISTER_URL, error=camoo.CamooError("odd failure"))
        result = provisioning.provision_order(order.id)
        assert result.status == DomainOrder.Status.PROVISIONING_FAILED
        assert result.metadata["retryable"] is True
        assert result.metadata["ambiguous"] is True
        assert result.metadata["last_outcome"] == "unavailable"

    def test_attempt_cap_blocks_automatic_retries(self, user, contact, camoo_fake):
        order = make_order(
            user,
            status=DomainOrder.Status.PROVISIONING_FAILED,
            contact=contact,
            provisioning_attempts=5,
            metadata={"retryable": True, "last_outcome": "rejected"},
        )
        result = provisioning.provision_order(order.id)
        assert result.status == DomainOrder.Status.PROVISIONING_FAILED
        assert not camoo_fake.calls

        camoo_fake.route("POST", REGISTER_URL, result={"id": "999"})
        forced = provisioning.provision_order(order.id, force=True)
        assert forced.provisioning_attempts == 6
        assert camoo_fake.calls_for("POST", REGISTER_URL)


class TestConnectToStoreOnCompletion:
    def test_register_order_connects_store(self, user, contact, camoo_fake):
        store = make_store(user)
        order = make_order(
            user,
            status=DomainOrder.Status.PAID,
            contact=contact,
            store=store,
            metadata={"connect_to_store": True},
        )
        camoo_fake.route("POST", REGISTER_URL, result={"id": "920"})

        result = provisioning.provision_order(order.id)

        assert result.status == DomainOrder.Status.COMPLETED
        store.refresh_from_db()
        domain = RegisteredDomain.objects.get(domain="example.cm")
        assert store.custom_domain == "example.cm"
        assert store.domain_verified is True
        assert store.domain_expires_at == domain.expires_at
        assert domain.store_id == store.id
        mapping = StoreDomain.objects.get(domain="example.cm")
        assert mapping.store_id == store.id
        assert mapping.is_verified is True
        assert DomainActivity.objects.filter(action="store.connected").exists()

    def test_store_conflict_does_not_undo_registration(self, user, other_user, contact, camoo_fake):
        store = make_store(user, slug="shop-a")
        other_store = make_store(other_user, slug="shop-b")
        Store.objects.filter(pk=other_store.pk).update(custom_domain="example.cm")
        order = make_order(
            user,
            status=DomainOrder.Status.PAID,
            contact=contact,
            store=store,
            metadata={"connect_to_store": True},
        )
        camoo_fake.route("POST", REGISTER_URL, result={"id": "921"})

        result = provisioning.provision_order(order.id)

        assert result.status == DomainOrder.Status.COMPLETED
        domain = RegisteredDomain.objects.get(domain="example.cm")
        assert domain.user_id == user.id
        assert DomainActivity.objects.filter(
            action="store.connect_failed", success=False
        ).exists()
        store.refresh_from_db()
        assert store.custom_domain is None


class TestReconcileProvisioning:
    def test_paid_and_retryable_orders_are_provisioned(self, user, contact, camoo_fake):
        paid = make_order(user, status=DomainOrder.Status.PAID, contact=contact)
        retryable = make_order(
            user,
            status=DomainOrder.Status.PROVISIONING_FAILED,
            contact=contact,
            domain="retry.cm",
            provisioning_attempts=1,
            metadata={"retryable": True, "last_outcome": "unavailable"},
        )
        camoo_fake.route("POST", REGISTER_URL, result={"id": "930"})
        mcp_route(camoo_fake, {"domains": []})

        report = provisioning.reconcile_provisioning()

        assert report.examined == 2
        assert report.completed == 2
        paid.refresh_from_db()
        retryable.refresh_from_db()
        assert paid.status == retryable.status == DomainOrder.Status.COMPLETED

    def test_skips_non_retryable_and_exhausted(self, user, contact, camoo_fake):
        make_order(
            user,
            status=DomainOrder.Status.PROVISIONING_FAILED,
            contact=contact,
            metadata={"retryable": False, "last_outcome": "rejected"},
        )
        make_order(
            user,
            status=DomainOrder.Status.PROVISIONING_FAILED,
            contact=contact,
            domain="exhausted.cm",
            provisioning_attempts=5,
            metadata={"retryable": True},
        )
        report = provisioning.reconcile_provisioning()
        assert report.examined == 2
        assert report.skipped == 2
        assert not camoo_fake.calls

    def test_stale_provisioning_is_recovered(self, user, contact, camoo_fake):
        old = timezone.now() - timedelta(minutes=30)
        order = make_order(
            user,
            status=DomainOrder.Status.PROVISIONING,
            contact=contact,
            provisioning_attempts=1,
            provisioning_started_at=old,
        )
        camoo_fake.route("POST", REGISTER_URL, result={"id": "940"})
        mcp_route(camoo_fake, {"domains": []})

        report = provisioning.reconcile_provisioning()

        assert report.examined == 1
        assert report.completed == 1
        order.refresh_from_db()
        assert order.status == DomainOrder.Status.COMPLETED

    def test_recent_provisioning_is_not_touched(self, user, contact, camoo_fake):
        make_order(
            user,
            status=DomainOrder.Status.PROVISIONING,
            contact=contact,
            provisioning_attempts=1,
            provisioning_started_at=timezone.now(),
        )
        report = provisioning.reconcile_provisioning()
        assert report.examined == 0
        assert not camoo_fake.calls

    def test_limit_caps_work(self, user, contact, camoo_fake):
        for index in range(2):
            make_order(
                user,
                status=DomainOrder.Status.PAID,
                contact=contact,
                domain=f"limit{index}.cm",
            )
        camoo_fake.route("POST", REGISTER_URL, result={"id": "950"})
        report = provisioning.reconcile_provisioning(limit=1)
        assert report.examined == 1
        assert report.completed == 1

    def test_reconcile_task_returns_summary(self, user, contact, camoo_fake):
        from apps.domains import tasks

        make_order(user, status=DomainOrder.Status.PAID, contact=contact)
        camoo_fake.route("POST", REGISTER_URL, result={"id": "960"})
        result = tasks.reconcile_provisioning()
        assert result["examined"] == 1
        assert result["completed"] == 1


class TestHelpers:
    def test_find_remote_domain(self):
        records = [{"domain": "Example.CM."}, {"domain": "other.com"}]
        assert provisioning._find_remote_domain("example.cm", records) == records[0]
        assert provisioning._find_remote_domain("missing.cm", records) is None
        assert provisioning._find_remote_domain("example.cm", None) is None

    @pytest.mark.parametrize(
        "key,value",
        [
            ("expires_at", "2027-01-01T00:00:00Z"),
            ("expires", "2027-01-01"),
            ("expiry", 1800000000),
            ("expiration_date", "2027-01-01T00:00:00+00:00"),
            ("renewal_date", "2027-01-01T00:00:00Z"),
        ],
    )
    def test_record_expiry_reads_known_keys(self, key, value):
        parsed = provisioning._record_expiry({key: value})
        assert parsed is not None

    def test_record_expiry_unknown_shape(self):
        assert provisioning._record_expiry({"foo": "bar"}) is None
        assert provisioning._record_expiry("not a dict") is None
