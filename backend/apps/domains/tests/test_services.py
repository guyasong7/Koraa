"""Domain business logic: contacts, stores, management, sync, DNS, DNSSEC."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone as dt_timezone
from decimal import Decimal

import pytest
from django.core.exceptions import ImproperlyConfigured
from django.utils import timezone

from apps.domains import camoo, services
from apps.domains.models import (
    DomainActivity,
    DomainContact,
    DomainDnsRecord,
    RegisteredDomain,
    StoreDomain,
)
from apps.stores.models import Store

from .helpers import make_contact, make_domain, make_store, make_user


class TestContactHelpers:
    def test_parse_camoo_id_variants(self):
        assert services._parse_camoo_id({"id": 5}) == "5"
        assert services._parse_camoo_id({"zone_id": "z1"}) == "z1"
        assert services._parse_camoo_id({"record_id": "r1"}) == "r1"
        assert services._parse_camoo_id({"identities": [{"id": 9}]}) == "9"
        assert services._parse_camoo_id("abc") == "abc"
        assert services._parse_camoo_id({}) == ""

    def test_create_contact_keeps_one_default(self, user):
        first = services.create_contact(
            user,
            {
                "name": "One",
                "email": "one@example.com",
                "address_1": "Street 1",
                "city": "Douala",
                "state": "Littoral",
                "ccode": "CM",
                "zipcode": "0000",
                "phone_cc": "237",
                "phone": "670000001",
                "is_default": True,
            },
        )
        second = services.create_contact(
            user,
            {
                "name": "Two",
                "email": "two@example.com",
                "address_1": "Street 2",
                "city": "Douala",
                "state": "Littoral",
                "ccode": "CM",
                "zipcode": "0000",
                "phone_cc": "237",
                "phone": "670000002",
                "is_default": True,
            },
        )
        first.refresh_from_db()
        assert first.is_default is False
        assert second.is_default is True

    def test_sync_contact_reuses_customer_and_creates_contact(self, user, camoo_fake):
        contact = make_contact(user)
        camoo_fake.route("GET", "/customers/get-by-email", result={"id": "cust-1"})
        camoo_fake.route("POST", "/contacts/add", result={"id": "cont-1"})

        assert services.sync_contact_to_camoo(contact) == "cont-1"

        contact.refresh_from_db()
        assert contact.camoo_customer_id == "cust-1"
        assert contact.camoo_contact_id == "cont-1"
        payload = camoo_fake.last_call("POST", "/contacts/add")["data"]
        assert payload["customer-id"] == "cust-1"
        assert payload["name"] == "Jane Doe"
        assert payload["company"] == "N/A"
        assert payload["address-1"] == "123 Main Street"
        assert payload["phone-cc"] == "237"

        # Second call is local-only.
        assert services.sync_contact_to_camoo(contact) == "cont-1"
        assert len(camoo_fake.calls_for("POST", "/contacts/add")) == 1

    def test_sync_contact_creates_customer_when_lookup_rejected(self, user, camoo_fake):
        contact = make_contact(user)
        camoo_fake.reject("GET", "/customers/get-by-email", "Customer not found")
        camoo_fake.route("POST", "/customers/add", result={"id": "cust-2"})
        camoo_fake.route("POST", "/contacts/add", result={"id": "cont-2"})

        assert services.sync_contact_to_camoo(contact) == "cont-2"

        customer_payload = camoo_fake.last_call("POST", "/customers/add")["data"]
        assert customer_payload["email"] == "jane@example.com"
        assert customer_payload["terms"] == "true"
        assert customer_payload["lang-pref"] == "en_GB"
        contact.refresh_from_db()
        assert contact.camoo_customer_id == "cust-2"

    def test_sync_contact_survives_refused_customer_create(self, user, camoo_fake):
        contact = make_contact(user)
        lookups = {"n": 0}

        def lookup(call):
            lookups["n"] += 1
            if lookups["n"] == 1:
                payload = {"status": "KO", "result": {"message": "not found"}}
                return 200, payload, json.dumps(payload)
            payload = {"status": "OK", "result": {"identities": [{"id": "cust-3"}]}}
            return 200, payload, json.dumps(payload)

        camoo_fake.route("GET", "/customers/get-by-email", handler=lookup)
        camoo_fake.reject("POST", "/customers/add", "Already exists")
        camoo_fake.route("POST", "/contacts/add", result={"id": "cont-3"})

        assert services.sync_contact_to_camoo(contact) == "cont-3"
        assert lookups["n"] == 2
        contact.refresh_from_db()
        assert contact.camoo_customer_id == "cust-3"

    def test_sync_contact_without_id_is_rejected(self, user, camoo_fake):
        contact = make_contact(user)
        camoo_fake.reject("GET", "/customers/get-by-email", "not found")
        camoo_fake.reject("POST", "/customers/add", "not allowed")
        camoo_fake.reject("GET", "/customers/get-by-email", "not found")
        camoo_fake.route("POST", "/contacts/add", result={})
        with pytest.raises(camoo.CamooRejected):
            services.sync_contact_to_camoo(contact)
        contact.refresh_from_db()
        assert contact.camoo_contact_id == ""

    def test_sync_contact_propagates_unavailable(self, user, camoo_fake):
        contact = make_contact(user)
        camoo_fake.route(
            "GET", "/customers/get-by-email", error=camoo.CamooUnavailable("down")
        )
        with pytest.raises(camoo.CamooUnavailable):
            services.sync_contact_to_camoo(contact)

    def test_edit_camoo_contact_updates_remote(self, user, camoo_fake):
        contact = make_contact(user, camoo_contact_id="cont-9")
        camoo_fake.route("POST", "/contacts/edit", result={"id": "cont-9"})
        assert services.edit_camoo_contact(contact) == {"id": "cont-9"}
        payload = camoo_fake.last_call("POST", "/contacts/edit")["data"]
        assert payload["id"] == "cont-9"
        assert payload["name"] == "Jane Doe"

    def test_edit_camoo_contact_creates_when_missing(self, user, camoo_fake):
        contact = make_contact(user)
        camoo_fake.route("GET", "/customers/get-by-email", result={"id": "cust-1"})
        camoo_fake.route("POST", "/contacts/add", result={"id": "cont-new"})
        assert services.edit_camoo_contact(contact) == {"id": "cont-new"}
        contact.refresh_from_db()
        assert contact.camoo_contact_id == "cont-new"

    def test_update_contact_with_sync_pushes_edit(self, user, camoo_fake):
        contact = make_contact(user, camoo_contact_id="cont-9")
        camoo_fake.route("POST", "/contacts/edit", result={"id": "cont-9"})
        services.update_contact(contact, {"name": "Janet Doe"}, sync=True)
        assert contact.name == "Janet Doe"
        payload = camoo_fake.last_call("POST", "/contacts/edit")["data"]
        assert payload["name"] == "Janet Doe"

    def test_update_contact_sync_failure_is_logged_not_raised(self, user, camoo_fake, caplog):
        contact = make_contact(user, camoo_contact_id="cont-9")
        camoo_fake.reject("POST", "/contacts/edit", "refused")
        updated = services.update_contact(contact, {"name": "Janet Doe"}, sync=True)
        assert updated.name == "Janet Doe"
        assert "Could not sync contact" in caplog.text

    def test_update_contact_without_camoo_id_does_not_call_camoo(self, user, camoo_fake):
        contact = make_contact(user)
        services.update_contact(contact, {"name": "Janet Doe"}, sync=True)
        assert not camoo_fake.calls


class TestDomainContactUpdate:
    def test_requires_contact_when_none_and_no_fields(self, user):
        domain = make_domain(user)
        with pytest.raises(services.DomainServiceError) as exc:
            services.update_domain_contact(domain)
        assert exc.value.status_code == 400

    def test_creates_contact_from_full_fields_with_defaults(self, user):
        domain = make_domain(user)
        updated = services.update_domain_contact(
            domain,
            fields={
                "name": "New Owner",
                "email": "owner@example.com",
                "address_1": "1 Rue",
                "city": "Yaounde",
                "state": "Centre",
                "phone": "670000123",
            },
        )
        contact = updated.contact
        assert contact.name == "New Owner"
        assert contact.company == "N/A"
        assert contact.ccode == "CM"
        assert contact.zipcode == "0000"
        assert contact.phone_cc == "237"
        assert contact.is_default is True
        assert DomainContact.objects.filter(user=user).count() == 1

    def test_incomplete_new_contact_lists_missing_fields(self, user):
        domain = make_domain(user)
        with pytest.raises(services.DomainServiceError) as exc:
            services.update_domain_contact(
                domain,
                fields={
                    "name": "New Owner",
                    "email": "owner@example.com",
                    "address_1": "1 Rue",
                    "city": "Yaounde",
                    "state": "Centre",
                },
            )
        assert "phone number" in exc.value.message

    def test_updates_existing_contact_and_pushes_edit(self, user, camoo_fake):
        contact = make_contact(user, camoo_contact_id="cont-1")
        domain = make_domain(user, contact=contact)
        camoo_fake.route("POST", "/contacts/edit", result={"id": "cont-1"})
        services.update_domain_contact(domain, fields={"phone": "670000999"})
        contact.refresh_from_db()
        assert contact.phone == "670000999"
        assert camoo_fake.last_call("POST", "/contacts/edit")["data"]["phone"] == "670000999"

    def test_switches_to_another_owned_contact(self, user):
        first = make_contact(user, is_default=True)
        second = make_contact(user, name="Second", email="second@example.com", is_default=False)
        domain = make_domain(user, contact=first)
        updated = services.update_domain_contact(domain, contact_id=str(second.pk))
        assert updated.contact_id == second.pk

    def test_rejects_foreign_or_malformed_contact_id(self, user, other_user):
        domain = make_domain(user)
        foreign = make_contact(other_user)
        with pytest.raises(services.DomainServiceError):
            services.update_domain_contact(domain, contact_id=str(foreign.pk))
        with pytest.raises(services.DomainServiceError):
            services.update_domain_contact(domain, contact_id="not-a-uuid")


class TestStoreDomainConnection:
    def test_connect_creates_verified_mapping_and_carries_expiry(self, user):
        store = make_store(user)
        expiry = timezone.now() + timedelta(days=300)
        domain = make_domain(user, "shop.example.com", expires_at=expiry)

        mapping = services.connect_domain_to_store(
            store, "Shop.Example.com", user, domain_obj=domain
        )

        mapping.refresh_from_db()
        store.refresh_from_db()
        domain.refresh_from_db()
        assert mapping.domain == "shop.example.com"
        assert mapping.type == StoreDomain.DomainType.CUSTOM
        assert mapping.is_verified is True
        assert mapping.status == StoreDomain.Status.ACTIVE
        assert mapping.is_primary is True
        assert store.custom_domain == "shop.example.com"
        assert store.domain_verified is True
        assert store.domain_expires_at == expiry
        assert domain.store_id == store.id
        assert DomainActivity.objects.filter(action="store.connected").exists()

    def test_connect_external_domain_without_local_record(self, user):
        store = make_store(user)
        mapping = services.connect_domain_to_store(store, "external.com", user)
        assert mapping.store_id == store.id
        store.refresh_from_db()
        assert store.custom_domain == "external.com"
        assert store.domain_expires_at is None

    def test_connect_conflicts_with_other_store_mapping(self, user, other_user):
        store_a = make_store(user, slug="shop-a")
        store_b = make_store(other_user, slug="shop-b")
        services.connect_domain_to_store(store_a, "taken.com", user)
        with pytest.raises(services.DomainServiceError) as exc:
            services.connect_domain_to_store(store_b, "taken.com", other_user)
        assert exc.value.status_code == 409

    def test_connect_conflicts_with_other_store_custom_domain_field(self, user, other_user):
        store_a = make_store(user, slug="shop-a")
        store_b = make_store(other_user, slug="shop-b")
        Store.objects.filter(pk=store_a.pk).update(custom_domain="taken.com")
        with pytest.raises(services.DomainServiceError) as exc:
            services.connect_domain_to_store(store_b, "taken.com", other_user)
        assert exc.value.status_code == 409

    def test_connect_conflicts_with_other_users_registered_domain(self, user, other_user):
        store = make_store(user)
        make_domain(other_user, "owned.com")
        with pytest.raises(services.DomainServiceError) as exc:
            services.connect_domain_to_store(store, "owned.com", user)
        assert exc.value.status_code == 409

    def test_connect_rejects_other_users_domain_obj(self, user, other_user):
        store = make_store(user)
        foreign = make_domain(other_user, "foreign.com")
        with pytest.raises(services.DomainServiceError) as exc:
            services.connect_domain_to_store(store, "foreign.com", user, domain_obj=foreign)
        assert exc.value.status_code == 404

    def test_connecting_new_domain_replaces_old_one(self, user):
        store = make_store(user)
        old_domain = make_domain(user, "old.com")
        new_domain = make_domain(user, "new.com")
        services.connect_domain_to_store(store, "old.com", user, domain_obj=old_domain)
        services.connect_domain_to_store(store, "new.com", user, domain_obj=new_domain)

        store.refresh_from_db()
        old_domain.refresh_from_db()
        new_domain.refresh_from_db()
        assert store.custom_domain == "new.com"
        assert old_domain.store_id is None
        assert new_domain.store_id == store.id
        assert not StoreDomain.objects.filter(domain="old.com").exists()
        assert StoreDomain.objects.filter(domain="new.com", store=store).exists()

    def test_reconnect_same_external_domain_preserves_expiry(self, user):
        store = make_store(user)
        expiry = timezone.now() + timedelta(days=90)
        Store.objects.filter(pk=store.pk).update(
            custom_domain="external.com", domain_verified=True, domain_expires_at=expiry
        )
        store.refresh_from_db()
        services.connect_domain_to_store(store, "external.com", user)
        store.refresh_from_db()
        assert store.domain_expires_at == expiry

    def test_disconnect_clears_store_and_mapping(self, user):
        store = make_store(user)
        domain = make_domain(user, "connected.com")
        services.connect_domain_to_store(store, "connected.com", user, domain_obj=domain)

        services.disconnect_domain_from_store(store, user=user)

        store.refresh_from_db()
        domain.refresh_from_db()
        assert store.custom_domain is None
        assert store.domain_verified is False
        assert store.domain_expires_at is None
        assert domain.store_id is None
        assert not StoreDomain.objects.filter(store=store).exists()
        assert DomainActivity.objects.filter(action="store.disconnected").exists()

    def test_connect_invalid_domain_is_validation_error(self, user):
        store = make_store(user)
        with pytest.raises(services.DomainServiceError):
            services.connect_domain_to_store(store, "not a domain", user)


class TestValidationHelpers:
    def test_validate_years(self):
        assert services.validate_years("2") == 2
        for bad in (0, 11, "x", None):
            with pytest.raises(services.DomainServiceError):
                services.validate_years(bad)

    def test_validate_nameservers(self, settings):
        settings.CAMOO_HOSTING_DEFAULT_NAMESERVERS = "ns1.test,ns2.test"
        assert services.validate_nameservers(None) == ["ns1.test", "ns2.test"]
        assert services.validate_nameservers("NS1.Test.,ns2.test") == [
            "ns1.test",
            "ns2.test",
        ]
        assert services.validate_nameservers(["a.test", "a.test", "b.test"]) == [
            "a.test",
            "b.test",
        ]
        with pytest.raises(services.DomainServiceError):
            services.validate_nameservers(["only.test"])
        with pytest.raises(services.DomainServiceError):
            services.validate_nameservers([f"ns{i}.test" for i in range(6)])
        with pytest.raises(services.DomainServiceError):
            services.validate_nameservers(["bad host", "ns2.test"])
        with pytest.raises(services.DomainServiceError):
            services.validate_nameservers(123)

    def test_as_bool(self):
        assert services._as_bool(True) is True
        assert services._as_bool(0) is False
        assert services._as_bool("yes") is True
        assert services._as_bool("off") is False
        with pytest.raises(services.DomainServiceError):
            services._as_bool("maybe")

    def test_clean_dns_host(self):
        assert services._clean_dns_host(None) == "@"
        assert services._clean_dns_host("@") == "@"
        assert services._clean_dns_host("WWW.Example.COM.") == "www.example.com"
        assert services._clean_dns_host("_dmarc") == "_dmarc"
        assert services._clean_dns_host("_https._tcp") == "_https._tcp"
        assert services._clean_dns_host("*.sub") == "*.sub"
        for bad in ("a b", "sub.*", "*.*", "a..b", "-bad", "x" * 64, "a." * 130):
            with pytest.raises(services.DomainServiceError):
                services._clean_dns_host(bad)


class TestOwnedDomainManagement:
    def test_requires_camoo_id(self, user):
        domain = make_domain(user, camoo_id="")
        with pytest.raises(services.DomainServiceError) as exc:
            services.update_nameservers(domain, ["ns1.test", "ns2.test"])
        assert exc.value.status_code == 400

    def test_update_nameservers_success(self, user, camoo_fake):
        domain = make_domain(user)
        camoo_fake.route("POST", "/domains/modify-nameservers", result={})
        updated = services.update_nameservers(domain, ["ns1.test", "ns2.test"])
        assert updated.nameservers == ["ns1.test", "ns2.test"]
        assert camoo_fake.last_call("POST", "/domains/modify-nameservers")["data"] == {
            "id": "1001",
            "ns": "ns1.test,ns2.test",
        }
        assert DomainActivity.objects.filter(action="nameservers.update").exists()

    @pytest.mark.parametrize(
        "exc,status_code,code",
        [
            (camoo.CamooRejected("refused"), 400, "rejected"),
            (camoo.CamooUnavailable("down"), 503, "unavailable"),
            (camoo.CamooRateLimited("slow"), 429, "rate_limited"),
            (ImproperlyConfigured("missing"), 503, "not_configured"),
        ],
    )
    def test_management_failure_maps_error_and_keeps_state(
        self, user, camoo_fake, exc, status_code, code
    ):
        domain = make_domain(user, nameservers=["old1.test", "old2.test"])
        camoo_fake.route("POST", "/domains/modify-nameservers", error=exc)
        with pytest.raises(services.DomainServiceError) as error:
            services.update_nameservers(domain, ["ns1.test", "ns2.test"])
        assert error.value.status_code == status_code
        assert error.value.code == code
        domain.refresh_from_db()
        assert domain.nameservers == ["old1.test", "old2.test"]
        assert DomainActivity.objects.filter(
            action="nameservers.update.failed", success=False
        ).exists()

    def test_auto_renew_toggle(self, user, camoo_fake):
        domain = make_domain(user)
        camoo_fake.route("POST", "/domains/auto-renew", result={})
        services.set_auto_renew(domain, True)
        domain.refresh_from_db()
        assert domain.auto_renew is True
        assert camoo_fake.last_call("POST", "/domains/auto-renew")["data"]["enabled"] == 1
        services.set_auto_renew(domain, "false")
        domain.refresh_from_db()
        assert domain.auto_renew is False

    def test_theft_protection_and_whois_privacy(self, user, camoo_fake):
        domain = make_domain(user)
        camoo_fake.route("POST", "/domains/theft-protection/enable", result={})
        camoo_fake.route("POST", "/domains/whois-privacy/enable", result={})
        services.set_theft_protection(domain, True)
        services.set_whois_privacy(domain, True)
        domain.refresh_from_db()
        assert domain.theft_protection is True
        assert domain.whois_privacy is True
        camoo_fake.last_call("POST", "/domains/theft-protection/enable")
        camoo_fake.last_call("POST", "/domains/whois-privacy/enable")

    def test_suspend_and_unsuspend(self, user, camoo_fake):
        domain = make_domain(user)
        camoo_fake.route("POST", "/domains/suspend", result={})
        camoo_fake.route("POST", "/domains/unsuspend", result={})
        services.suspend_domain(domain)
        domain.refresh_from_db()
        assert domain.status == RegisteredDomain.Status.SUSPENDED
        services.unsuspend_domain(domain)
        domain.refresh_from_db()
        assert domain.status == RegisteredDomain.Status.ACTIVE

    def test_resend_verification(self, user, camoo_fake):
        domain = make_domain(user)
        camoo_fake.route(
            "POST", "/domains/resend-verification-mail", result={"message": "sent"}
        )
        assert services.resend_verification(domain) == {"message": "sent"}
        assert camoo_fake.last_call("POST", "/domains/resend-verification-mail")["data"] == {
            "id": "1001"
        }


class TestSyncFromCamoo:
    def _mcp_route(self, camoo_fake, payload):
        camoo_fake.route(
            "POST",
            "/mcp",
            body={"jsonrpc": "2.0", "id": 1, "result": {"structuredContent": payload}},
        )

    def test_sync_applies_mcp_record(self, user, camoo_fake):
        domain = make_domain(user, "example.cm", camoo_id="1001")
        expiry = datetime(2028, 1, 2, 3, 4, 5, tzinfo=dt_timezone.utc)
        self._mcp_route(
            camoo_fake,
            {
                "domains": [
                    {
                        "domain": "Example.CM.",
                        "id": "2002",
                        "status": "pending-transfer",
                        "expires_at": int(expiry.timestamp()),
                        "created_at": "2024-01-01T00:00:00Z",
                        "auto_renew": "1",
                        "theft_protection": True,
                        "whois_privacy": "0",
                        "nameservers": "ns1.test, ns2.test",
                        "tld": "cm",
                    }
                ]
            },
        )
        assert services.sync_domains_from_camoo([domain]) is True
        domain.refresh_from_db()
        assert domain.camoo_id == "2002"
        assert domain.status == RegisteredDomain.Status.TRANSFERRING
        assert domain.expires_at == expiry
        assert domain.registered_at == datetime(2024, 1, 1, tzinfo=dt_timezone.utc)
        assert domain.auto_renew is True
        assert domain.theft_protection is True
        assert domain.whois_privacy is False
        assert domain.nameservers == ["ns1.test", "ns2.test"]
        assert domain.last_synced_at is not None

    def test_sync_matches_by_camoo_id_when_domain_differs(self, user, camoo_fake):
        domain = make_domain(user, "example.cm", camoo_id="1001")
        self._mcp_route(
            camoo_fake,
            {"domains": [{"domain": "other.cm", "id": "1001", "status": "suspended"}]},
        )
        services.sync_domains_from_camoo([domain])
        domain.refresh_from_db()
        assert domain.domain == "example.cm"
        assert domain.status == RegisteredDomain.Status.SUSPENDED

    def test_sync_empty_domains_short_circuits(self, camoo_fake):
        assert services.sync_domains_from_camoo([]) is True
        assert not camoo_fake.calls

    def test_sync_failure_returns_false_or_raises(self, user, camoo_fake):
        domain = make_domain(user)
        camoo_fake.route("POST", "/mcp", error=camoo.CamooUnavailable("down"))
        assert services.sync_domains_from_camoo([domain]) is False
        with pytest.raises(services.DomainServiceError) as exc:
            services.sync_domains_from_camoo([domain], raise_on_unavailable=True)
        assert exc.value.status_code == 503

    def test_refresh_falls_back_to_details_endpoint(self, user, camoo_fake):
        domain = make_domain(user, registered_at=None)
        camoo_fake.route("POST", "/mcp", error=camoo.CamooUnavailable("down"))
        camoo_fake.route(
            "GET",
            "/domains/details",
            result={"id": 1001, "created_at": "2023-05-06T07:08:09+01:00"},
        )
        services.refresh_domain(domain, raise_on_unavailable=True)
        domain.refresh_from_db()
        assert domain.registered_at == datetime(
            2023, 5, 6, 6, 8, 9, tzinfo=dt_timezone.utc
        )
        assert domain.last_synced_at is not None
        assert camoo_fake.last_call("GET", "/domains/details")["params"] == {"id": "1001"}

    def test_refresh_without_camoo_id_just_marks_sync(self, user, camoo_fake):
        domain = make_domain(user, camoo_id="")
        camoo_fake.route("POST", "/mcp", error=camoo.CamooUnavailable("down"))
        services.refresh_domain(domain)
        domain.refresh_from_db()
        assert domain.last_synced_at is not None

    def test_refresh_raises_when_both_endpoints_fail(self, user, camoo_fake):
        domain = make_domain(user)
        camoo_fake.route("POST", "/mcp", error=camoo.CamooUnavailable("down"))
        camoo_fake.route(
            "GET", "/domains/details", error=camoo.CamooUnavailable("down")
        )
        with pytest.raises(services.DomainServiceError) as exc:
            services.refresh_domain(domain, raise_on_unavailable=True)
        assert exc.value.status_code == 503

    def test_parse_datetime_value_variants(self):
        aware = datetime(2025, 1, 1, tzinfo=dt_timezone.utc)
        assert services._parse_datetime_value(aware) == aware
        assert services._parse_datetime_value("2025-01-01T00:00:00Z") == aware
        assert services._parse_datetime_value("2025-01-01T00:00:00") == aware
        assert services._parse_datetime_value(int(aware.timestamp())) == aware
        assert services._parse_datetime_value("1700000000") == datetime.fromtimestamp(
            1700000000, tz=dt_timezone.utc
        )
        assert services._parse_datetime_value("not a date") is None
        assert services._parse_datetime_value(None) is None

    def test_normalise_status(self):
        assert services._normalise_status("LIVE") == "active"
        assert services._normalise_status("pending-transfer") == "transferring"
        assert services._normalise_status("canceled") == "cancelled"
        assert services._normalise_status("weird") is None
        assert services._normalise_status(None) is None


class TestDns:
    def test_activate_dns_saves_zone_id(self, user, camoo_fake):
        domain = make_domain(user)
        camoo_fake.route("POST", "/dns/activate", result={"zone_id": "zone-42"})
        assert services.activate_dns(domain) == "zone-42"
        domain.refresh_from_db()
        assert domain.dns_zone_id == "zone-42"
        assert domain.dns_activated is True

    def test_activate_dns_without_zone_id_is_registrar_error(self, user, camoo_fake):
        domain = make_domain(user)
        camoo_fake.route("POST", "/dns/activate", result={"message": "ok"})
        with pytest.raises(services.DomainServiceError) as exc:
            services.activate_dns(domain)
        assert exc.value.status_code == 502
        assert exc.value.code == "registrar_error"

    def test_add_dns_record_creates_local_row(self, user, camoo_fake):
        domain = make_domain(user, dns_activated=True, dns_zone_id="zone-1")
        camoo_fake.route("POST", "/dns/add-record", result={"record_id": "rec-9"})
        record = services.add_dns_record(
            domain, {"type": "a", "host": "www", "value": "1.2.3.4", "ttl": 300}
        )
        assert record.type == "A"
        assert record.host == "www"
        assert record.value == "1.2.3.4"
        assert record.ttl == 300
        assert record.camoo_record_id == "rec-9"
        assert record.zone_id == "zone-1"
        assert camoo_fake.last_call("POST", "/dns/add-record")["data"]["host"] == "www"

    def test_add_dns_record_auto_activates_zone(self, user, camoo_fake):
        domain = make_domain(user, dns_activated=False, dns_zone_id="")
        camoo_fake.route("POST", "/dns/activate", result={"zone_id": "zone-new"})
        camoo_fake.route("POST", "/dns/add-record", result={"record_id": "rec-1"})
        record = services.add_dns_record(domain, {"type": "A", "value": "1.2.3.4"})
        assert record.zone_id == "zone-new"
        assert record.host == "@"
        assert camoo_fake.last_call("POST", "/dns/add-record")["data"]["host"] == ""

    def test_add_dns_record_supports_underscore_hosts_and_wildcard(self, user, camoo_fake):
        domain = make_domain(user, dns_activated=True, dns_zone_id="zone-1")
        camoo_fake.route("POST", "/dns/add-record", result={"record_id": "rec-1"})
        record = services.add_dns_record(
            domain, {"type": "TXT", "host": "_dmarc", "value": "v=DMARC1; p=none"}
        )
        assert record.host == "_dmarc"
        wildcard = services.add_dns_record(
            domain, {"type": "CNAME", "host": "*.sub", "value": "Target.Example.COM."}
        )
        assert wildcard.host == "*.sub"
        assert wildcard.value == "target.example.com"

    def test_add_dns_record_mx_defaults_priority(self, user, camoo_fake):
        domain = make_domain(user, dns_activated=True, dns_zone_id="zone-1")
        camoo_fake.route("POST", "/dns/add-record", result={"record_id": "rec-1"})
        record = services.add_dns_record(
            domain, {"type": "MX", "host": "@", "value": "mail.example.com"}
        )
        assert record.priority == 10
        assert camoo_fake.last_call("POST", "/dns/add-record")["data"]["priority"] == 10

    def test_add_dns_record_srv_requires_fields_and_valid_host(self, user, camoo_fake):
        domain = make_domain(user, dns_activated=True, dns_zone_id="zone-1")
        with pytest.raises(services.DomainServiceError):
            services.add_dns_record(
                domain,
                {"type": "SRV", "host": "_https._tcp", "value": "10 20 443 target.example.com"},
            )
        with pytest.raises(services.DomainServiceError):
            services.add_dns_record(
                domain,
                {
                    "type": "SRV",
                    "host": "www",
                    "value": "10 20 443 target.example.com",
                    "priority": 10,
                    "port": 443,
                    "weight": 20,
                },
            )
        camoo_fake.route("POST", "/dns/add-record", result={"record_id": "rec-srv"})
        record = services.add_dns_record(
            domain,
            {
                "type": "SRV",
                "host": "_https._tcp",
                "value": "10 20 443 target.example.com",
                "priority": 10,
                "port": 443,
                "weight": 20,
            },
        )
        assert record.type == "SRV"
        assert record.port == 443

    @pytest.mark.parametrize(
        "payload",
        [
            {"type": "BAD", "value": "x"},
            {"type": "A", "value": ""},
            {"type": "A", "value": "999.1.1.1"},
            {"type": "AAAA", "value": "not-ipv6"},
            {"type": "A", "value": "1.2.3.4", "ttl": 10},
            {"type": "A", "value": "1.2.3.4", "priority": 70000},
            {"type": "A", "value": "1.2.3.4", "host": "bad host"},
        ],
    )
    def test_add_dns_record_validation(self, user, camoo_fake, payload):
        domain = make_domain(user, dns_activated=True, dns_zone_id="zone-1")
        with pytest.raises(services.DomainServiceError):
            services.add_dns_record(domain, payload)
        assert not camoo_fake.calls

    def test_add_dns_record_accepts_svr_alias(self, user, camoo_fake):
        domain = make_domain(user, dns_activated=True, dns_zone_id="zone-1")
        camoo_fake.route("POST", "/dns/add-record", result={"record_id": "rec-1"})
        record = services.add_dns_record(
            domain,
            {
                "type": "SVR",
                "host": "_sip._udp",
                "value": "1 2 5060 sip.example.com",
                "priority": 1,
                "port": 5060,
                "weight": 2,
            },
        )
        assert record.type == "SRV"

    def test_add_dns_record_camoo_failure_leaves_no_local_row(self, user, camoo_fake):
        domain = make_domain(user, dns_activated=True, dns_zone_id="zone-1")
        camoo_fake.reject("POST", "/dns/add-record", "Zone locked")
        with pytest.raises(services.DomainServiceError) as exc:
            services.add_dns_record(domain, {"type": "A", "value": "1.2.3.4"})
        assert exc.value.status_code == 400
        assert not DomainDnsRecord.objects.filter(domain=domain).exists()

    def test_delete_dns_record_success(self, user, camoo_fake):
        domain = make_domain(user, dns_activated=True, dns_zone_id="zone-1")
        record = DomainDnsRecord.objects.create(
            domain=domain,
            zone_id="zone-1",
            camoo_record_id="rec-1",
            type="A",
            host="@",
            value="1.2.3.4",
        )
        camoo_fake.route("POST", "/dns/delete-record", result={})
        services.delete_dns_record(domain, str(record.pk))
        assert not DomainDnsRecord.objects.filter(pk=record.pk).exists()
        assert camoo_fake.last_call("POST", "/dns/delete-record")["data"] == {
            "zone_id": "zone-1",
            "record_id": "rec-1",
        }
        assert DomainActivity.objects.filter(action="dns.delete_record").exists()

    def test_delete_dns_record_errors(self, user, camoo_fake):
        domain = make_domain(user, dns_activated=True, dns_zone_id="zone-1")
        with pytest.raises(services.DomainServiceError) as exc:
            services.delete_dns_record(domain, "not-a-uuid")
        assert exc.value.status_code == 404
        with pytest.raises(services.DomainServiceError) as exc:
            services.delete_dns_record(domain, "00000000-0000-0000-0000-000000000000")
        assert exc.value.status_code == 404

        no_remote = DomainDnsRecord.objects.create(
            domain=domain, zone_id="zone-1", type="A", value="1.2.3.4"
        )
        with pytest.raises(services.DomainServiceError) as exc:
            services.delete_dns_record(domain, str(no_remote.pk))
        assert exc.value.status_code == 400

        record = DomainDnsRecord.objects.create(
            domain=domain,
            zone_id="",
            camoo_record_id="rec-2",
            type="A",
            value="1.2.3.5",
        )
        domain.dns_zone_id = ""
        domain.save(update_fields=["dns_zone_id"])
        with pytest.raises(services.DomainServiceError) as exc:
            services.delete_dns_record(domain, str(record.pk))
        assert exc.value.status_code == 400

    def test_delete_dns_record_camoo_failure_keeps_row(self, user, camoo_fake):
        domain = make_domain(user, dns_activated=True, dns_zone_id="zone-1")
        record = DomainDnsRecord.objects.create(
            domain=domain,
            zone_id="zone-1",
            camoo_record_id="rec-1",
            type="A",
            value="1.2.3.4",
        )
        camoo_fake.route(
            "POST", "/dns/delete-record", error=camoo.CamooUnavailable("down")
        )
        with pytest.raises(services.DomainServiceError) as exc:
            services.delete_dns_record(domain, str(record.pk))
        assert exc.value.status_code == 503
        assert DomainDnsRecord.objects.filter(pk=record.pk).exists()


class TestDnssec:
    def test_list_and_status(self, user, camoo_fake):
        domain = make_domain(user)
        camoo_fake.route("GET", "/domains/dnssec/list", result={"records": [{"id": 1}]})
        camoo_fake.route("GET", "/domains/dnssec/status", result={"enabled": True})
        assert services.dnssec_list(domain) == {"records": [{"id": 1}]}
        assert services.dnssec_status(domain) == {"enabled": True}

    def test_list_maps_camoo_errors(self, user, camoo_fake):
        domain = make_domain(user)
        camoo_fake.route("GET", "/domains/dnssec/list", error=camoo.CamooUnavailable("down"))
        with pytest.raises(services.DomainServiceError) as exc:
            services.dnssec_list(domain)
        assert exc.value.status_code == 503

    def test_generate_and_apply(self, user, camoo_fake):
        domain = make_domain(user)
        camoo_fake.route("POST", "/domains/dnssec/generate", result={"state": "ready"})
        camoo_fake.route("POST", "/domains/dnssec/apply", result={"applied": True})
        assert services.dnssec_action(domain, "generate") == {"state": "ready"}
        assert services.dnssec_action(domain, "apply") == {"applied": True}

    def test_add_validates_and_calls_camoo(self, user, camoo_fake):
        domain = make_domain(user)
        digest = "AB" * 32
        camoo_fake.route("POST", "/domains/dnssec/add", result={"ds_id": 1})
        assert services.dnssec_action(
            domain,
            "add",
            {
                "key_tag": 12345,
                "algorithm": 13,
                "digest_type": 2,
                "digest": digest.lower(),
            },
        ) == {"ds_id": 1}
        payload = camoo_fake.last_call("POST", "/domains/dnssec/add")["data"]
        assert payload["digest"] == digest
        assert payload["key_tag"] == 12345

    @pytest.mark.parametrize(
        "payload",
        [
            {"key_tag": "x", "algorithm": 13, "digest_type": 2, "digest": "AB" * 32},
            {"key_tag": 0, "algorithm": 13, "digest_type": 2, "digest": "AB" * 32},
            {"key_tag": 1, "algorithm": 99, "digest_type": 2, "digest": "AB" * 32},
            {"key_tag": 1, "algorithm": 13, "digest_type": 5, "digest": "AB" * 32},
            {"key_tag": 1, "algorithm": 13, "digest_type": 2, "digest": "ZZ" * 32},
            {"key_tag": 1, "algorithm": 13, "digest_type": 2, "digest": "AB" * 16},
        ],
    )
    def test_add_rejects_invalid_ds(self, user, camoo_fake, payload):
        domain = make_domain(user)
        with pytest.raises(services.DomainServiceError):
            services.dnssec_action(domain, "add", payload)
        assert not camoo_fake.calls

    def test_delete_requires_ds_id_and_unknown_action(self, user, camoo_fake):
        domain = make_domain(user)
        with pytest.raises(services.DomainServiceError):
            services.dnssec_action(domain, "delete", {})
        with pytest.raises(services.DomainServiceError):
            services.dnssec_action(domain, "explode")
        camoo_fake.route("POST", "/domains/dnssec/delete", result={})
        assert services.dnssec_action(domain, "delete", {"ds_id": 7}) == {}
        assert camoo_fake.last_call("POST", "/domains/dnssec/delete")["data"]["ds_id"] == 7

    def test_action_failure_is_mapped(self, user, camoo_fake):
        domain = make_domain(user)
        camoo_fake.reject("POST", "/domains/dnssec/apply", "only .cm internal nameservers")
        with pytest.raises(services.DomainServiceError) as exc:
            services.dnssec_action(domain, "apply")
        assert exc.value.status_code == 400
        assert exc.value.code == "rejected"
        assert exc.value.message == (
            "The registrar rejected this request. Please check the details and try again."
        )
        assert "internal nameservers" not in exc.value.message
