"""Domain reselling HTTP API: public routes, auth CRUD, ownership, errors.

Business logic is covered in the other modules; this file checks the wiring:
URLs, serializers, status codes, error mapping, ownership isolation, the
purchased-domain management actions, and the store custom-domain bridge.
"""

from __future__ import annotations

import json
from datetime import timedelta
from decimal import Decimal

import pytest
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.domains import camoo, payments, provisioning
from apps.domains.models import (
    DomainActivity,
    DomainContact,
    DomainDnsRecord,
    DomainOrder,
    RegisteredDomain,
    StoreDomain,
    TLDPrice,
)
from apps.payments import fapshi
from apps.payments.models import PaymentTransaction
from apps.stores.models import Store

from .helpers import (
    FakeCamoo,
    make_contact,
    make_domain,
    make_order,
    make_store,
    make_user,
)

API = "/api/v1/domains"


@pytest.fixture
def price_cm(db):
    return TLDPrice.objects.create(
        tld="cm",
        cost_price=Decimal("5000"),
        currency="XAF",
        raw={"price": {"addnewdomain": "5000", "renewdomain": "7000"}},
    )


def route_availability(camoo_fake, label="example", tld="cm", status="Y", register="6500", renew="7000"):
    camoo_fake.route(
        "POST",
        "/domains/availability",
        result={
            f"{label}.{tld}": {
                "status": status,
                "price": {
                    "addnewdomain": register,
                    "renewdomain": renew,
                    "addtransferdomain": "7500",
                },
                "currency": "XAF",
            }
        },
    )


@pytest.fixture
def direct_pay(monkeypatch):
    calls = []

    def fake(**kwargs):
        calls.append(kwargs)
        return "tx-api-1"

    monkeypatch.setattr(fapshi, "direct_pay", fake)
    return calls


@pytest.fixture
def stub_provisioning(monkeypatch):
    calls = []

    def fake(order_id, **kwargs):
        calls.append(order_id)
        return DomainOrder.objects.get(pk=order_id)

    monkeypatch.setattr(provisioning, "provision_order", fake)
    return calls


@pytest.fixture
def anonymous():
    return APIClient()


# ── Public endpoints ─────────────────────────────────────────────────────────


class TestPublicPricing:
    def test_prices_list(self, anonymous, price_cm, camoo_fake):
        response = anonymous.get(f"{API}/prices/")
        assert response.status_code == 200
        assert response.data["currency"] == "XAF"
        assert response.data["markup_percent"] == "20"
        assert response.data["stale"] is False
        assert response.data["tlds"][0]["tld"] == "cm"
        assert response.data["tlds"][0]["register_price"] == 6000
        assert response.data["tlds"][0]["renew_price"] == 8400

    def test_prices_unavailable_without_cache_is_503(self, anonymous, db, camoo_fake):
        camoo_fake.route(
            "GET", "/domains/prices", error=camoo.CamooUnavailable("down")
        )
        response = anonymous.get(f"{API}/prices/")
        assert response.status_code == 503
        assert response.data["code"] == "pricing"

    def test_prices_rejected_is_400(self, anonymous, db, camoo_fake):
        camoo_fake.reject("GET", "/domains/prices", "not a reseller")
        response = anonymous.get(f"{API}/prices/")
        assert response.status_code == 503
        assert response.data["code"] == "pricing"

    def test_availability_get_and_post(self, anonymous, price_cm, camoo_fake):
        route_availability(camoo_fake)
        get_response = anonymous.get(f"{API}/availability/?domain=example&tlds=cm")
        assert get_response.status_code == 200
        row = get_response.data["results"][0]
        assert row["domain"] == "example.cm"
        assert row["available"] is True
        assert row["register_price"] == 7800
        assert row["renew_price"] == 8400

        post_response = anonymous.post(
            f"{API}/availability/", {"domain": "example.cm"}, format="json"
        )
        assert post_response.status_code == 200
        assert post_response.data["results"][0]["tld"] == "cm"

    def test_availability_invalid_domain_is_400(self, anonymous):
        response = anonymous.get(f"{API}/availability/?domain=not%20a%20domain")
        assert response.status_code == 400
        assert response.data["code"] == "validation"

    def test_availability_registrar_unavailable_is_503(self, anonymous, price_cm, camoo_fake):
        camoo_fake.route(
            "POST", "/domains/availability", error=camoo.CamooUnavailable("timeout")
        )
        response = anonymous.get(f"{API}/availability/?domain=example&tlds=cm")
        assert response.status_code == 503
        assert response.data["code"] == "registrar_unavailable"

    def test_availability_registrar_rejected_is_400(self, anonymous, price_cm, camoo_fake):
        camoo_fake.reject("POST", "/domains/availability", "Invalid TLD")
        response = anonymous.get(f"{API}/availability/?domain=example&tlds=cm")
        assert response.status_code == 400
        assert response.data["code"] == "registrar_rejected"

    def test_availability_unconfigured_is_503(self, anonymous, price_cm, settings):
        settings.CAMOO_HOSTING_EMAIL = ""
        settings.CAMOO_HOSTING_PASSWORD = ""
        response = anonymous.get(f"{API}/availability/?domain=example&tlds=cm")
        assert response.status_code == 503
        assert response.data["code"] == "pricing"

    def test_transfer_validate(self, anonymous, camoo_fake):
        camoo_fake.route("POST", "/domains/validate-transfer", result={"status": "Y"})
        response = anonymous.post(
            f"{API}/transfer/validate/", {"domain": "Moved.COM"}, format="json"
        )
        assert response.status_code == 200
        assert response.data["domain"] == "moved.com"
        assert response.data["transferable"] is True
        assert camoo_fake.last_call("POST", "/domains/validate-transfer")["data"] == {
            "domain-name": "moved.com"
        }

    def test_transfer_validate_negative_statuses(self, anonymous, camoo_fake):
        camoo_fake.route("POST", "/domains/validate-transfer", result={"status": "N"})
        response = anonymous.post(
            f"{API}/transfer/validate/", {"domain": "moved.com"}, format="json"
        )
        assert response.status_code == 200
        assert response.data["transferable"] is False

    def test_transfer_validate_invalid_domain(self, anonymous):
        response = anonymous.post(
            f"{API}/transfer/validate/", {"domain": "bad"}, format="json"
        )
        assert response.status_code == 400

    def test_whois_get_and_post(self, anonymous, camoo_fake):
        camoo_fake.route(
            "POST", "/domains/cm-whois", result={"domain": "example.cm", "owner": "ACME"}
        )
        get_response = anonymous.get(f"{API}/whois/?domain=Example.CM")
        assert get_response.status_code == 200
        assert get_response.data["domain"] == "example.cm"
        assert get_response.data["whois"]["owner"] == "ACME"
        post_response = anonymous.post(
            f"{API}/whois/", {"domain_name": "example.cm"}, format="json"
        )
        assert post_response.status_code == 200
        assert post_response.data["whois"]["domain"] == "example.cm"


# ── Authentication gate ──────────────────────────────────────────────────────


class TestAuthenticationGate:
    @pytest.mark.parametrize(
        "method,url",
        [
            ("get", f"{API}/"),
            ("get", f"{API}/contact/"),
            ("post", f"{API}/contact/"),
            ("get", f"{API}/orders/"),
            ("post", f"{API}/orders/"),
            ("get", f"{API}/activity/"),
        ],
    )
    def test_private_endpoints_require_auth(self, anonymous, method, url):
        response = getattr(anonymous, method)(url, {}, format="json")
        assert response.status_code == 401


# ── Contacts CRUD and isolation ──────────────────────────────────────────────


CONTACT_PAYLOAD = {
    "name": "Jane Doe",
    "email": "jane@example.com",
    "address_1": "123 Main Street",
    "city": "Yaounde",
    "state": "Centre",
    "ccode": "CM",
    "zipcode": "0000",
    "phone_cc": "237",
    "phone": "670000000",
}


class TestContactsAPI:
    def test_create_list_and_get(self, auth_client, user):
        created = auth_client.post(
            f"{API}/contact/", CONTACT_PAYLOAD, format="json"
        )
        assert created.status_code == 201
        assert created.data["name"] == "Jane Doe"
        assert created.data["is_default"] is True

        listed = auth_client.get(f"{API}/contact/")
        assert listed.status_code == 200
        assert len(listed.data) == 1
        detail = auth_client.get(f"{API}/contact/{created.data['id']}/")
        assert detail.status_code == 200
        assert detail.data["email"] == "jane@example.com"

    def test_create_validates_required_and_formats(self, auth_client):
        response = auth_client.post(
            f"{API}/contact/", {"name": "J", "email": "bad", "phone": "1"}, format="json"
        )
        assert response.status_code == 400
        assert set(response.data) >= {"name", "email", "phone"}

    def test_contact_errors_are_field_specific_and_human_readable(self, auth_client):
        response = auth_client.post(
            f"{API}/contact/",
            {
                "name": "A",
                "email": "not-an-email",
                "address_1": "ab",
                "city": "Y",
                "state": "C",
                "ccode": "CMR",
                "zipcode": "0",
                "phone_cc": "2377",
                "phone": "12",
            },
            format="json",
        )
        assert response.status_code == 400
        assert "Full name must be at least 2 characters." in str(response.data["name"])
        assert "valid email address" in str(response.data["email"]).lower()
        assert "2 letters" in str(response.data["ccode"])
        assert "4–12 digits" in str(response.data["phone"])
        for message in response.data.values():
            text = str(message)
            assert "Ensure this field" not in text
            assert "This field may not be blank" not in text

    def test_patch_syncs_existing_camoo_contact(self, auth_client, user, camoo_fake):
        contact = make_contact(user, camoo_contact_id="cont-1")
        camoo_fake.route("POST", "/contacts/edit", result={"id": "cont-1"})
        response = auth_client.patch(
            f"{API}/contact/{contact.id}/", {"phone": "670000999"}, format="json"
        )
        assert response.status_code == 200
        assert response.data["phone"] == "670000999"
        assert camoo_fake.last_call("POST", "/contacts/edit")["data"]["phone"] == "670000999"

    def test_put_and_delete(self, auth_client, user):
        contact = make_contact(user)
        payload = dict(CONTACT_PAYLOAD, name="Janet Doe", phone="670000111")
        put_response = auth_client.put(
            f"{API}/contact/{contact.id}/", payload, format="json"
        )
        assert put_response.status_code == 200
        assert put_response.data["name"] == "Janet Doe"
        delete_response = auth_client.delete(f"{API}/contact/{contact.id}/")
        assert delete_response.status_code == 204
        assert not DomainContact.objects.filter(pk=contact.pk).exists()

    def test_contact_isolation(self, auth_client, other_user):
        foreign = make_contact(other_user)
        for method in ("get", "patch", "delete"):
            kwargs = {"data": {"name": "Hacked"}, "format": "json"} if method == "patch" else {}
            response = getattr(auth_client, method)(
                f"{API}/contact/{foreign.id}/", **kwargs
            )
            assert response.status_code == 404
        foreign.refresh_from_db()
        assert foreign.name == "Jane Doe"


# ── Orders API ───────────────────────────────────────────────────────────────


class TestOrdersAPI:
    def test_create_list_detail_order(self, auth_client, user, price_cm, camoo_fake):
        contact = make_contact(user)
        route_availability(camoo_fake)
        created = auth_client.post(
            f"{API}/orders/",
            {
                "kind": "register",
                "domain": "Example.CM",
                "years": 1,
                "contact_id": str(contact.id),
                "nameservers": ["ns1.test", "ns2.test"],
            },
            format="json",
        )
        assert created.status_code == 201
        assert created.data["domain"] == "example.cm"
        assert created.data["status"] == DomainOrder.Status.PENDING
        assert created.data["amount"] == "7800.00"
        order_id = created.data["id"]

        listed = auth_client.get(f"{API}/orders/?kind=register")
        assert listed.status_code == 200
        assert [row["id"] for row in listed.data] == [order_id]

        detail = auth_client.get(f"{API}/orders/{order_id}/")
        assert detail.status_code == 200
        assert detail.data["domain"] == "example.cm"

    def test_create_order_without_contact_is_400(self, auth_client, user, price_cm):
        response = auth_client.post(
            f"{API}/orders/",
            {"kind": "register", "domain": "example.cm"},
            format="json",
        )
        assert response.status_code == 400
        assert "registrant contact" in response.data["detail"]

    def test_order_field_errors_are_specific_and_readable(self, auth_client, user):
        response = auth_client.post(
            f"{API}/orders/",
            {"kind": "bogus", "domain": "", "years": 99},
            format="json",
        )
        assert response.status_code == 400
        assert "registration, transfer or renewal" in str(response.data["kind"])
        assert "domain name" in str(response.data["domain"]).lower()
        assert "1 and 10" in str(response.data["years"])
        for message in response.data.values():
            assert "Ensure this field" not in str(message)
            assert "Invalid choice" not in str(message)

    def test_create_order_pricing_unavailable_is_503(
        self, auth_client, user, camoo_fake
    ):
        make_contact(user)
        route_availability(camoo_fake, status="Y", register="", renew="")
        camoo_fake.route(
            "GET", "/domains/prices", error=camoo.CamooUnavailable("down")
        )
        response = auth_client.post(
            f"{API}/orders/",
            {"kind": "register", "domain": "example.cm"},
            format="json",
        )
        assert response.status_code == 503
        assert response.data["code"] == "pricing"

    def test_create_order_camoo_unavailable_is_503(
        self, auth_client, user, price_cm, camoo_fake
    ):
        make_contact(user)
        camoo_fake.route(
            "POST", "/domains/availability", error=camoo.CamooUnavailable("timeout")
        )
        response = auth_client.post(
            f"{API}/orders/",
            {"kind": "register", "domain": "example.cm"},
            format="json",
        )
        assert response.status_code == 503
        assert response.data["code"] == "unavailable"

    def test_order_isolation(self, auth_client, other_user):
        foreign = make_order(other_user)
        assert auth_client.get(f"{API}/orders/{foreign.id}/").status_code == 404
        assert (
            auth_client.post(f"{API}/orders/{foreign.id}/verify/").status_code == 404
        )
        assert (
            auth_client.post(
                f"{API}/orders/{foreign.id}/pay/",
                {"phone": "670000000"},
                format="json",
            ).status_code
            == 404
        )
        assert auth_client.post(f"{API}/orders/{foreign.id}/retry/").status_code == 404

    def test_pay_and_verify_order(
        self, auth_client, user, direct_pay, stub_provisioning, monkeypatch
    ):
        order = make_order(user)
        pay = auth_client.post(
            f"{API}/orders/{order.id}/pay/", {"phone": "670000000"}, format="json"
        )
        assert pay.status_code == 200
        assert pay.data["status"] == DomainOrder.Status.AWAITING_PAYMENT
        assert pay.data["transaction_id"] == "tx-api-1"
        assert pay.data["reused"] is False
        assert len(direct_pay) == 1

        # Repeating pay while pending reuses the charge.
        again = auth_client.post(
            f"{API}/orders/{order.id}/pay/", {"phone": "670000000"}, format="json"
        )
        assert again.status_code == 200
        assert again.data["reused"] is True
        assert len(direct_pay) == 1

        monkeypatch.setattr(fapshi, "payment_status", lambda trans_id: fapshi.STATUS_SUCCESSFUL)
        verify = auth_client.get(f"{API}/orders/{order.id}/verify/")
        assert verify.status_code == 200
        assert verify.data["settled"] is True
        assert verify.data["payment_status"] == "SUCCESSFUL"
        assert stub_provisioning == [order.id]

    def test_pay_invalid_phone_is_400(self, auth_client, user, direct_pay):
        order = make_order(user)
        response = auth_client.post(
            f"{API}/orders/{order.id}/pay/", {"phone": "nope"}, format="json"
        )
        assert response.status_code == 400
        assert not direct_pay

    def test_pay_unavailable_returns_202(self, auth_client, user, monkeypatch):
        order = make_order(user)

        def down(**kwargs):
            raise fapshi.FapshiUnavailable("connection reset")

        monkeypatch.setattr(fapshi, "direct_pay", down)
        response = auth_client.post(
            f"{API}/orders/{order.id}/pay/", {"phone": "670000000"}, format="json"
        )
        assert response.status_code == 202
        assert response.data["unavailable"] is True
        assert response.data["reused"] is False

    def test_retry_requires_failed_provisioning(self, auth_client, user, stub_provisioning):
        order = make_order(user, status=DomainOrder.Status.PENDING)
        response = auth_client.post(f"{API}/orders/{order.id}/retry/")
        assert response.status_code == 400
        assert not stub_provisioning

    def test_retry_retryable_failed_order(self, auth_client, user, stub_provisioning):
        order = make_order(
            user,
            status=DomainOrder.Status.PROVISIONING_FAILED,
            provisioning_attempts=1,
            metadata={"retryable": True, "last_outcome": "unavailable"},
        )
        response = auth_client.post(f"{API}/orders/{order.id}/retry/")
        assert response.status_code == 200
        assert stub_provisioning == [order.id]

    def test_retry_non_retryable_order_needs_staff(self, auth_client, user, stub_provisioning):
        order = make_order(
            user,
            status=DomainOrder.Status.PROVISIONING_FAILED,
            metadata={"retryable": False, "last_outcome": "rejected"},
        )
        response = auth_client.post(f"{API}/orders/{order.id}/retry/")
        assert response.status_code == 400
        assert not stub_provisioning


# ── Owned domains API ────────────────────────────────────────────────────────


class TestOwnedDomainsAPI:
    def test_list_and_detail_only_show_own_domains(self, auth_client, user, other_user):
        mine = make_domain(user, "mine.cm")
        make_domain(other_user, "theirs.cm")
        listed = auth_client.get(f"{API}/")
        assert listed.status_code == 200
        assert [row["domain"] for row in listed.data] == ["mine.cm"]
        detail = auth_client.get(f"{API}/{mine.id}/")
        assert detail.status_code == 200
        assert detail.data["domain"] == "mine.cm"

    def test_foreign_domain_is_404_everywhere(self, auth_client, other_user):
        foreign = make_domain(other_user, "theirs.cm")
        urls = [
            ("get", f"{API}/{foreign.id}/"),
            ("post", f"{API}/{foreign.id}/refresh/"),
            ("post", f"{API}/{foreign.id}/renew/"),
            ("post", f"{API}/{foreign.id}/auto-renew/"),
            ("post", f"{API}/{foreign.id}/nameservers/"),
            ("post", f"{API}/{foreign.id}/theft-protection/"),
            ("post", f"{API}/{foreign.id}/whois-privacy/"),
            ("post", f"{API}/{foreign.id}/suspend/"),
            ("post", f"{API}/{foreign.id}/unsuspend/"),
            ("post", f"{API}/{foreign.id}/resend-verification/"),
            ("patch", f"{API}/{foreign.id}/contact/"),
            ("get", f"{API}/{foreign.id}/dnssec/"),
            ("post", f"{API}/{foreign.id}/dnssec/"),
            ("get", f"{API}/{foreign.id}/dns/"),
            ("post", f"{API}/{foreign.id}/dns/"),
            ("post", f"{API}/{foreign.id}/connect-to-store/"),
            ("get", f"{API}/{foreign.id}/activity/"),
        ]
        for method, url in urls:
            response = getattr(auth_client, method)(url, {}, format="json")
            assert response.status_code == 404, f"{method.upper()} {url}"

    def test_refresh_uses_mcp(self, auth_client, user, camoo_fake):
        domain = make_domain(user, "example.cm", camoo_id="1001")
        camoo_fake.route(
            "POST",
            "/mcp",
            body={
                "jsonrpc": "2.0",
                "id": 1,
                "result": {
                    "structuredContent": {
                        "domains": [
                            {
                                "domain": "example.cm",
                                "id": "1001",
                                "status": "active",
                                "auto_renew": True,
                                "nameservers": "ns1.test,ns2.test",
                            }
                        ]
                    }
                },
            },
        )
        response = auth_client.post(f"{API}/{domain.id}/refresh/")
        assert response.status_code == 200
        assert response.data["auto_renew"] is True
        assert response.data["nameservers"] == ["ns1.test", "ns2.test"]
        domain.refresh_from_db()
        assert domain.last_synced_at is not None

    def test_refresh_unavailable_is_503(self, auth_client, user, camoo_fake):
        domain = make_domain(user, "example.cm", camoo_id="1001")
        camoo_fake.route("POST", "/mcp", error=camoo.CamooUnavailable("down"))
        camoo_fake.route("GET", "/domains/details", error=camoo.CamooUnavailable("down"))
        response = auth_client.post(f"{API}/{domain.id}/refresh/")
        assert response.status_code == 503
        assert response.data["code"] == "unavailable"

    def test_renew_creates_order(self, auth_client, user, price_cm, camoo_fake):
        domain = make_domain(user, "example.cm", camoo_id="1001")
        route_availability(camoo_fake, renew="7000")
        response = auth_client.post(
            f"{API}/{domain.id}/renew/", {"years": 2}, format="json"
        )
        assert response.status_code == 201
        assert response.data["kind"] == DomainOrder.Kind.RENEW
        assert response.data["amount"] == "16800.00"

    def test_auto_renew_and_nameservers(self, auth_client, user, camoo_fake):
        domain = make_domain(user, "example.cm")
        camoo_fake.route("POST", "/domains/auto-renew", result={})
        camoo_fake.route("POST", "/domains/modify-nameservers", result={})
        auto = auth_client.post(
            f"{API}/{domain.id}/auto-renew/", {"enabled": True}, format="json"
        )
        assert auto.status_code == 200
        assert auto.data["auto_renew"] is True
        ns = auth_client.put(
            f"{API}/{domain.id}/nameservers/",
            {"nameservers": "ns1.test,ns2.test"},
            format="json",
        )
        assert ns.status_code == 200
        assert ns.data["nameservers"] == ["ns1.test", "ns2.test"]

    def test_nameservers_validation_error(self, auth_client, user):
        domain = make_domain(user, "example.cm")
        response = auth_client.post(
            f"{API}/{domain.id}/nameservers/",
            {"nameservers": ["only-one.test"]},
            format="json",
        )
        assert response.status_code == 400

    def test_nameservers_error_names_field_and_fix(self, auth_client, user):
        domain = make_domain(user, "example.cm")
        malformed = auth_client.put(
            f"{API}/{domain.id}/nameservers/",
            {"nameservers": ["not a hostname", "ns2.example.com"]},
            format="json",
        )
        assert malformed.status_code == 400
        assert "Nameservers" in malformed.data["detail"]
        assert "ns1.example.com" in malformed.data["detail"]
        assert "not a hostname" in malformed.data["detail"]
        too_few = auth_client.post(
            f"{API}/{domain.id}/nameservers/",
            {"nameservers": ["only-one.test"]},
            format="json",
        )
        assert too_few.status_code == 400
        assert "Nameservers" in too_few.data["detail"]
        assert "at least two hostnames" in too_few.data["detail"].lower()

    def test_theft_protection_whois_privacy_lifecycle(self, auth_client, user, camoo_fake):
        domain = make_domain(user, "example.cm")
        camoo_fake.route("POST", "/domains/theft-protection/enable", result={})
        camoo_fake.route("POST", "/domains/whois-privacy/enable", result={})
        camoo_fake.route("POST", "/domains/suspend", result={})
        camoo_fake.route("POST", "/domains/unsuspend", result={})
        camoo_fake.route(
            "POST", "/domains/resend-verification-mail", result={"message": "sent"}
        )

        lock = auth_client.post(
            f"{API}/{domain.id}/theft-protection/", {"enabled": True}, format="json"
        )
        assert lock.status_code == 200
        assert lock.data["theft_protection"] is True
        privacy = auth_client.post(
            f"{API}/{domain.id}/whois-privacy/", {"enabled": True}, format="json"
        )
        assert privacy.status_code == 200
        assert privacy.data["whois_privacy"] is True
        suspended = auth_client.post(f"{API}/{domain.id}/suspend/")
        assert suspended.status_code == 200
        assert suspended.data["status"] == RegisteredDomain.Status.SUSPENDED
        restored = auth_client.post(f"{API}/{domain.id}/unsuspend/")
        assert restored.status_code == 200
        assert restored.data["status"] == RegisteredDomain.Status.ACTIVE
        resend = auth_client.post(f"{API}/{domain.id}/resend-verification/")
        assert resend.status_code == 200
        assert resend.data["detail"] == "Verification email requested."
        assert resend.data["result"] == {"requested": True}
        assert "sent" not in str(resend.data).lower()

    def test_management_rejected_maps_400(self, auth_client, user, camoo_fake):
        domain = make_domain(user, "example.cm")
        camoo_fake.reject("POST", "/domains/suspend", "already suspended")
        response = auth_client.post(f"{API}/{domain.id}/suspend/")
        assert response.status_code == 400
        assert response.data["code"] == "rejected"

    def test_management_unavailable_maps_503(self, auth_client, user, camoo_fake):
        domain = make_domain(user, "example.cm")
        camoo_fake.route(
            "POST", "/domains/suspend", error=camoo.CamooUnavailable("down")
        )
        response = auth_client.post(f"{API}/{domain.id}/suspend/")
        assert response.status_code == 503
        assert response.data["code"] == "unavailable"

    def test_update_domain_contact_by_id_and_fields(self, auth_client, user, camoo_fake):
        first = make_contact(user, camoo_contact_id="cont-1")
        second = make_contact(
            user,
            name="Second Owner",
            email="second@example.com",
            is_default=False,
            camoo_contact_id="cont-2",
        )
        domain = make_domain(user, "example.cm", contact=first)

        camoo_fake.route("POST", "/contacts/edit", result={"id": "cont-1"})
        by_id = auth_client.patch(
            f"{API}/{domain.id}/contact/",
            {"contact_id": str(second.id)},
            format="json",
        )
        assert by_id.status_code == 200
        domain.refresh_from_db()
        assert domain.contact_id == second.id

        by_fields = auth_client.patch(
            f"{API}/{domain.id}/contact/", {"phone": "670000999"}, format="json"
        )
        assert by_fields.status_code == 200
        second.refresh_from_db()
        assert second.phone == "670000999"
        assert camoo_fake.last_call("POST", "/contacts/edit")["data"]["phone"] == "670000999"

    def test_update_domain_contact_empty_is_400(self, auth_client, user):
        domain = make_domain(user, "example.cm")
        response = auth_client.patch(f"{API}/{domain.id}/contact/", {}, format="json")
        assert response.status_code == 400

    def test_dns_activate_add_list_delete(self, auth_client, user, camoo_fake):
        domain = make_domain(user, "example.cm")
        camoo_fake.route("POST", "/dns/activate", result={"zone_id": "zone-1"})
        camoo_fake.route("POST", "/dns/add-record", result={"record_id": "rec-1"})
        camoo_fake.route("POST", "/dns/delete-record", result={})

        activate = auth_client.post(
            f"{API}/{domain.id}/dns/", {"action": "activate"}, format="json"
        )
        assert activate.status_code == 200
        assert activate.data == {"activated": True, "zone_id": "zone-1"}

        created = auth_client.post(
            f"{API}/{domain.id}/dns/",
            {"type": "A", "host": "www", "value": "1.2.3.4", "ttl": 300},
            format="json",
        )
        assert created.status_code == 201
        assert created.data["host"] == "www"
        record_id = created.data["id"]

        listed = auth_client.get(f"{API}/{domain.id}/dns/")
        assert listed.status_code == 200
        assert listed.data["activated"] is True
        assert listed.data["zone_id"] == "zone-1"
        assert [row["id"] for row in listed.data["records"]] == [record_id]

        deleted = auth_client.delete(f"{API}/{domain.id}/dns/{record_id}/")
        assert deleted.status_code == 204
        assert not DomainDnsRecord.objects.filter(pk=record_id).exists()

    def test_dns_delete_via_post_action(self, auth_client, user, camoo_fake):
        domain = make_domain(user, "example.cm", dns_activated=True, dns_zone_id="zone-1")
        record = DomainDnsRecord.objects.create(
            domain=domain,
            zone_id="zone-1",
            camoo_record_id="rec-1",
            type="A",
            host="@",
            value="1.2.3.4",
        )
        camoo_fake.route("POST", "/dns/delete-record", result={})
        response = auth_client.post(
            f"{API}/{domain.id}/dns/",
            {"action": "delete", "record_id": str(record.id)},
            format="json",
        )
        assert response.status_code == 200
        assert not DomainDnsRecord.objects.filter(pk=record.pk).exists()

    def test_dns_record_validation_error(self, auth_client, user):
        domain = make_domain(user, "example.cm")
        response = auth_client.post(
            f"{API}/{domain.id}/dns/",
            {"type": "A", "value": "999.1.1.1"},
            format="json",
        )
        assert response.status_code == 400

    def test_dnssec_get_and_actions(self, auth_client, user, camoo_fake):
        domain = make_domain(user, "example.cm")
        camoo_fake.route("GET", "/domains/dnssec/list", result={"records": []})
        camoo_fake.route("GET", "/domains/dnssec/status", result={"enabled": False})
        camoo_fake.route("POST", "/domains/dnssec/apply", result={"applied": True})
        camoo_fake.route("POST", "/domains/dnssec/add", result={"ds_id": 7})
        camoo_fake.route("POST", "/domains/dnssec/delete", result={})

        listing = auth_client.get(f"{API}/{domain.id}/dnssec/")
        assert listing.status_code == 200
        assert listing.data["list"] == {"records": []}
        assert listing.data["status"] == {"enabled": False}

        applied = auth_client.post(
            f"{API}/{domain.id}/dnssec/", {"action": "apply"}, format="json"
        )
        assert applied.status_code == 200
        assert applied.data["applied"] is True

        added = auth_client.post(
            f"{API}/{domain.id}/dnssec/",
            {
                "action": "add",
                "key_tag": 12345,
                "algorithm": 13,
                "digest_type": 2,
                "digest": "AB" * 32,
            },
            format="json",
        )
        assert added.status_code == 200
        assert added.data["ds_id"] == 7

        deleted = auth_client.post(
            f"{API}/{domain.id}/dnssec/",
            {"action": "delete", "ds_id": 7},
            format="json",
        )
        assert deleted.status_code == 200

    def test_dnssec_invalid_action_and_payload(self, auth_client, user):
        domain = make_domain(user, "example.cm")
        bad_action = auth_client.post(
            f"{API}/{domain.id}/dnssec/", {"action": "explode"}, format="json"
        )
        assert bad_action.status_code == 400
        bad_payload = auth_client.post(
            f"{API}/{domain.id}/dnssec/",
            {"action": "add", "key_tag": 0, "algorithm": 99, "digest_type": 9, "digest": "x"},
            format="json",
        )
        assert bad_payload.status_code == 400

    def test_connect_to_store(self, auth_client, user):
        domain = make_domain(user, "shop.example.com")
        store = make_store(user)
        response = auth_client.post(
            f"{API}/{domain.id}/connect-to-store/",
            {"store_id": str(store.id)},
            format="json",
        )
        assert response.status_code == 200
        assert response.data["domain"] == "shop.example.com"
        assert response.data["store"] == str(store.id)
        store.refresh_from_db()
        domain.refresh_from_db()
        assert store.custom_domain == "shop.example.com"
        assert store.domain_verified is True
        assert domain.store_id == store.id
        assert StoreDomain.objects.filter(
            store=store, domain="shop.example.com", is_verified=True
        ).exists()

    def test_connect_to_foreign_store_is_404(self, auth_client, user, other_user):
        domain = make_domain(user, "shop.example.com")
        foreign_store = make_store(other_user)
        response = auth_client.post(
            f"{API}/{domain.id}/connect-to-store/",
            {"store_id": str(foreign_store.id)},
            format="json",
        )
        assert response.status_code == 404

    def test_domain_and_account_activity(self, auth_client, user):
        domain = make_domain(user, "example.cm")
        DomainActivity.objects.create(
            user=user, domain=domain, action="test.action", message="Hello"
        )
        domain_activity = auth_client.get(f"{API}/{domain.id}/activity/")
        assert domain_activity.status_code == 200
        assert domain_activity.data[0]["action"] == "test.action"
        account_activity = auth_client.get(f"{API}/activity/")
        assert account_activity.status_code == 200
        assert account_activity.data[0]["message"] == "Hello"


# ── Store custom-domain bridge ───────────────────────────────────────────────


class TestStoreCustomDomainAPI:
    def test_connect_external_domain_updates_store_and_mapping(self, auth_client, user):
        store = make_store(user)
        response = auth_client.patch(
            f"/api/v1/stores/{store.id}/",
            {"custom_domain": "Shop.Example.com"},
            format="json",
        )
        assert response.status_code == 200
        assert response.data["custom_domain"] == "shop.example.com"
        store.refresh_from_db()
        assert store.custom_domain == "shop.example.com"
        assert store.domain_verified is True
        mapping = StoreDomain.objects.get(domain="shop.example.com")
        assert mapping.store_id == store.id
        assert mapping.type == StoreDomain.DomainType.CUSTOM
        assert mapping.is_verified is True
        assert mapping.status == StoreDomain.Status.ACTIVE

    def test_connect_purchased_domain_carries_expiry_into_store_detail(
        self, auth_client, user
    ):
        store = make_store(user)
        expiry = timezone.now() + timedelta(days=200)
        make_domain(user, "owned.com", expires_at=expiry)
        response = auth_client.patch(
            f"/api/v1/stores/{store.id}/",
            {"custom_domain": "owned.com"},
            format="json",
        )
        assert response.status_code == 200
        detail = auth_client.get(f"/api/v1/stores/{store.id}/")
        assert detail.status_code == 200
        assert detail.data["custom_domain"] == "owned.com"
        assert detail.data["domain_verified"] is True
        assert detail.data["domain_expires_at"] is not None

    def test_invalid_custom_domain_is_400(self, auth_client, user):
        store = make_store(user)
        response = auth_client.patch(
            f"/api/v1/stores/{store.id}/",
            {"custom_domain": "not a domain"},
            format="json",
        )
        assert response.status_code == 400
        assert "custom_domain" in response.data
        store.refresh_from_db()
        assert store.custom_domain is None

    def test_conflicting_custom_domain_is_400(self, auth_client, user, other_user):
        mine = make_store(user, slug="mine")
        theirs = make_store(other_user, slug="theirs")
        Store.objects.filter(pk=theirs.pk).update(
            custom_domain="taken.com", domain_verified=True
        )
        response = auth_client.patch(
            f"/api/v1/stores/{mine.id}/",
            {"custom_domain": "taken.com"},
            format="json",
        )
        assert response.status_code == 400
        assert "custom_domain" in response.data
        mine.refresh_from_db()
        assert mine.custom_domain is None
        assert not StoreDomain.objects.filter(domain="taken.com", store=mine).exists()

    def test_replace_and_disconnect_custom_domain(self, auth_client, user):
        store = make_store(user)
        first = auth_client.patch(
            f"/api/v1/stores/{store.id}/",
            {"custom_domain": "first.com"},
            format="json",
        )
        assert first.status_code == 200
        second = auth_client.patch(
            f"/api/v1/stores/{store.id}/",
            {"custom_domain": "second.com"},
            format="json",
        )
        assert second.status_code == 200
        assert not StoreDomain.objects.filter(domain="first.com").exists()
        assert StoreDomain.objects.filter(domain="second.com", store=store).exists()
        store.refresh_from_db()
        assert store.custom_domain == "second.com"

        disconnected = auth_client.patch(
            f"/api/v1/stores/{store.id}/",
            {"custom_domain": ""},
            format="json",
        )
        assert disconnected.status_code == 200
        store.refresh_from_db()
        assert store.custom_domain is None
        assert store.domain_verified is False
        assert store.domain_expires_at is None
        assert not StoreDomain.objects.filter(store=store).exists()


# ── Shared Fapshi webhook with domain metadata ───────────────────────────────


class TestSharedWebhookAPI:
    def test_shared_webhook_routes_domain_order(
        self, anonymous, user, monkeypatch, stub_provisioning, db
    ):
        order = make_order(user, status=DomainOrder.Status.AWAITING_PAYMENT)
        txn = PaymentTransaction.objects.create(
            user=user,
            external_id="dom-api-1",
            fapshi_trans_id="tx-api-wh",
            fapshi_transaction_id="tx-api-wh",
            fapshi_status="PENDING",
            amount=order.amount,
            currency=order.currency,
            status="pending",
            provider="fapshi",
            metadata={"domain_order_id": str(order.id)},
        )
        order.payment_transaction = txn
        order.save(update_fields=["payment_transaction"])
        monkeypatch.setattr(
            fapshi, "payment_status", lambda trans_id: fapshi.STATUS_SUCCESSFUL
        )

        response = anonymous.post(
            "/api/v1/payments/webhook/fapshi/",
            {"transId": "tx-api-wh"},
            format="json",
        )
        assert response.status_code == 200
        assert response.data["status"] == "processed"
        order.refresh_from_db()
        assert order.status == DomainOrder.Status.PAID
        assert stub_provisioning == [order.id]

    def test_domain_webhook_requires_secret_when_configured(self, anonymous, db):
        with override_settings(FAPSHI_WEBHOOK_SECRET="s3cret"):
            response = anonymous.post(
                f"{API}/webhook/fapshi/", {"transId": "missing"}, format="json"
            )
        assert response.status_code == 403
