"""Camoo Hosting client: wire format, auth, classification, MCP parsing."""

from __future__ import annotations

import json

import pytest
from django.core.exceptions import ImproperlyConfigured

from apps.domains import camoo


class TestConfiguration:
    def test_credentials_read_from_settings(self, settings):
        settings.CAMOO_HOSTING_EMAIL = "a@b.test"
        settings.CAMOO_HOSTING_PASSWORD = "secret"
        assert camoo.credentials() == ("a@b.test", "secret")

    def test_password_falls_back_to_api_secret(self, settings):
        settings.CAMOO_HOSTING_EMAIL = "a@b.test"
        settings.CAMOO_HOSTING_PASSWORD = ""
        settings.CAMOO_HOSTING_API_SECRET = "cmk_fallback"
        assert camoo.credentials() == ("a@b.test", "cmk_fallback")

    def test_missing_credentials_raise_improperly_configured(self, settings):
        settings.CAMOO_HOSTING_EMAIL = ""
        settings.CAMOO_HOSTING_PASSWORD = ""
        settings.CAMOO_HOSTING_API_SECRET = ""
        with pytest.raises(ImproperlyConfigured):
            camoo.credentials()

    def test_api_base_strips_trailing_slash(self, settings):
        settings.CAMOO_HOSTING_API_URL = "https://api.example.test/v1/"
        assert camoo.api_base() == "https://api.example.test/v1"

    def test_timeout_floor(self, settings):
        settings.CAMOO_HOSTING_TIMEOUT = 0.1
        assert camoo.timeout_seconds() == 1.0
        settings.CAMOO_HOSTING_TIMEOUT = "nonsense"
        assert camoo.timeout_seconds() == 20.0

    def test_default_nameservers_parse_string_and_list(self, settings):
        settings.CAMOO_HOSTING_DEFAULT_NAMESERVERS = "ns1.test, ns2.test"
        assert camoo.default_nameservers() == ["ns1.test", "ns2.test"]
        settings.CAMOO_HOSTING_DEFAULT_NAMESERVERS = ["a.test", "b.test"]
        assert camoo.default_nameservers() == ["a.test", "b.test"]
        settings.CAMOO_HOSTING_DEFAULT_NAMESERVERS = ""
        assert camoo.default_nameservers() == camoo.DEFAULT_NAMESERVERS

    def test_default_tlds_parse_string_and_list(self, settings):
        settings.CAMOO_HOSTING_DEFAULT_TLDS = ".cm, com"
        assert camoo.default_tlds() == ["cm", "com"]
        settings.CAMOO_HOSTING_DEFAULT_TLDS = ["CM", ".net"]
        assert camoo.default_tlds() == ["cm", "net"]
        settings.CAMOO_HOSTING_DEFAULT_TLDS = None
        assert camoo.default_tlds() == camoo.DEFAULT_TLDS


class TestFormEncoding:
    def test_form_files_skips_none_and_stringifies(self):
        encoded = camoo._form_files(
            {"a": 1, "b": True, "c": False, "d": None, "e": "x"}
        )
        assert encoded == {
            "a": (None, "1"),
            "b": (None, "1"),
            "c": (None, "0"),
            "e": (None, "x"),
        }


class TestClassification:
    def test_ok_dict_returned(self):
        body = {"status": "OK", "result": {"x": 1}}
        assert camoo._classify(200, body, "", "/x") == body

    def test_ko_body_is_rejection(self):
        body = {"status": "KO", "result": {"message": "Domain not available"}}
        with pytest.raises(camoo.CamooRejected) as exc:
            camoo._classify(200, body, "", "/domains/register")
        assert "Domain not available" in str(exc.value)
        assert exc.value.payload == body

    def test_429_is_rate_limited_unavailable(self):
        with pytest.raises(camoo.CamooRateLimited) as exc:
            camoo._classify(429, {"message": "slow down"}, "", "/x")
        assert isinstance(exc.value, camoo.CamooUnavailable)

    def test_5xx_is_unavailable(self):
        with pytest.raises(camoo.CamooUnavailable):
            camoo._classify(502, None, "<html>bad gateway</html>", "/x")

    def test_4xx_is_rejection(self):
        with pytest.raises(camoo.CamooRejected) as exc:
            camoo._classify(400, {"message": "bad params"}, "", "/x")
        assert "bad params" in str(exc.value)

    def test_200_non_json_is_unavailable(self):
        with pytest.raises(camoo.CamooUnavailable):
            camoo._classify(200, None, "<html>login</html>", "/x")

    def test_list_body_wrapped(self):
        assert camoo._classify(200, [1, 2], "", "/x") == {"result": [1, 2]}

    def test_extract_message_handles_nested_shapes(self):
        assert camoo._extract_message({"result": {"message": "nope"}}) == "nope"
        assert camoo._extract_message({"error": {"message": "boom"}}) == "boom"
        assert camoo._extract_message(None, "  raw\ntext  ") == "raw text"


class TestAuth:
    def test_auth_token_cached_and_sent_as_bearer(self, camoo_fake):
        camoo_fake.route("GET", "/domains/prices", result={"cm": {"price": 6500}})
        first = camoo.get_prices()
        second = camoo.get_prices()
        assert first == second == {"cm": {"price": 6500}}
        assert camoo_fake.auth_calls == 1
        call = camoo_fake.last_call("GET", "/domains/prices")
        assert call["headers"]["Authorization"] == "Bearer token-1"
        auth_call = camoo_fake.last_call("POST", "auth")
        assert auth_call["data"] == {
            "email": "reseller@koraa.test",
            "password": "test-password",
        }

    def test_top_level_access_token_and_missing_expiry_tolerated(self, camoo_fake):
        camoo_fake.route(
            "POST",
            "/auth",
            body={"status": "OK", "access_token": "top-level-token"},
        )
        camoo_fake.route("GET", "/domains/prices", result={})
        assert camoo.get_prices() == {}
        call = camoo_fake.last_call("GET", "/domains/prices")
        assert call["headers"]["Authorization"] == "Bearer top-level-token"

    def test_missing_token_is_rejected(self, camoo_fake):
        camoo_fake.route("POST", "/auth", body={"status": "OK", "result": {}})
        with pytest.raises(camoo.CamooRejected):
            camoo.get_prices()

    def test_auth_ko_is_rejected(self, camoo_fake):
        camoo_fake.reject("POST", "/auth", "Bad credentials")
        with pytest.raises(camoo.CamooRejected) as exc:
            camoo.get_prices()
        assert "Bad credentials" in str(exc.value)

    def test_401_forces_token_refresh_and_retries_once(self, camoo_fake):
        attempts = {"n": 0}

        def prices(call):
            attempts["n"] += 1
            if attempts["n"] == 1:
                return 401, {"status": "KO", "result": {"message": "expired"}}, ""
            payload = {"status": "OK", "result": {"cm": {"price": 1}}}
            return 200, payload, json.dumps(payload)

        camoo_fake.route("GET", "/domains/prices", handler=prices)
        assert camoo.get_prices() == {"cm": {"price": 1}}
        assert camoo_fake.auth_calls == 2
        auth_headers = [
            c["headers"]["Authorization"]
            for c in camoo_fake.calls_for("GET", "/domains/prices")
        ]
        assert auth_headers == ["Bearer token-1", "Bearer token-2"]

    def test_persistent_401_is_rejected(self, camoo_fake):
        camoo_fake.route("GET", "/domains/prices", status=401, body={"message": "no"})
        with pytest.raises(camoo.CamooRejected):
            camoo.get_prices()
        assert camoo_fake.auth_calls == 2

    def test_network_error_propagates_as_unavailable(self, camoo_fake):
        camoo_fake.route(
            "GET", "/domains/prices", error=camoo.CamooUnavailable("timed out")
        )
        with pytest.raises(camoo.CamooUnavailable):
            camoo.get_prices()


class TestEndpointWrappers:
    def test_availability_joins_tlds(self, camoo_fake):
        camoo_fake.route(
            "POST",
            "/domains/availability",
            result={"example.cm": {"status": "Y"}},
        )
        result = camoo.check_availability("example", ["cm", "net.cm"])
        assert result == {"example.cm": {"status": "Y"}}
        call = camoo_fake.last_call("POST", "/domains/availability")
        assert call["data"] == {"domain": "example", "tlds": "cm,net.cm"}

    def test_register_and_transfer_payloads(self, camoo_fake):
        camoo_fake.route("POST", "/domains/register", result={"id": "1"})
        camoo_fake.route("POST", "/domains/transfer", result={"id": "2"})
        camoo.register(
            domain_name="example.cm",
            years=2,
            nameservers=["ns1.test", "ns2.test"],
            contact_id="55",
        )
        register_call = camoo_fake.last_call("POST", "/domains/register")
        assert register_call["data"] == {
            "domain-name": "example.cm",
            "years": 2,
            "ns": "ns1.test,ns2.test",
            "reg-contact-id": "55",
            "admin-contact-id": "55",
            "tech-contact-id": "55",
            "billing-contact-id": "55",
        }

        camoo.transfer(
            domain_name="moved.com",
            auth_code="EPP-123",
            years=1,
            nameservers=["ns1.test", "ns2.test"],
            contact_id="55",
        )
        transfer_call = camoo_fake.last_call("POST", "/domains/transfer")
        assert transfer_call["data"]["auth-code"] == "EPP-123"
        assert transfer_call["data"]["domain-name"] == "moved.com"

    def test_renew_includes_endtime_when_given(self, camoo_fake):
        camoo_fake.route("POST", "/domains/renew", result={})
        camoo.renew(domain_id="77", years=3, endtime=1700000000)
        assert camoo_fake.last_call("POST", "/domains/renew")["data"] == {
            "id": "77",
            "years": 3,
            "endtime": 1700000000,
        }
        camoo.renew(domain_id="77", years=1)
        assert "endtime" not in camoo_fake.last_call("POST", "/domains/renew")["data"]

    def test_domain_lifecycle_payloads(self, camoo_fake):
        camoo_fake.route("POST", "/domains/auto-renew", result={})
        camoo_fake.route("POST", "/domains/suspend", result={})
        camoo_fake.route("POST", "/domains/unsuspend", result={})
        camoo_fake.route("GET", "/domains/details", result={"id": 1})
        camoo_fake.route("POST", "/domains/modify-nameservers", result={})
        camoo_fake.route("POST", "/domains/theft-protection/enable", result={})
        camoo_fake.route("POST", "/domains/theft-protection/disable", result={})
        camoo_fake.route("POST", "/domains/whois-privacy/enable", result={})
        camoo_fake.route("POST", "/domains/whois-privacy/disable", result={})
        camoo_fake.route("POST", "/domains/resend-verification-mail", result={})

        camoo.set_auto_renew("9", True)
        assert camoo_fake.last_call("POST", "/domains/auto-renew")["data"] == {
            "id": "9",
            "enabled": 1,
        }
        camoo.set_auto_renew("9", False)
        assert camoo_fake.last_call("POST", "/domains/auto-renew")["data"]["enabled"] == 0

        camoo.suspend("9")
        assert camoo_fake.last_call("POST", "/domains/suspend")["data"] == {"id": "9"}
        camoo.unsuspend("9")
        assert camoo_fake.last_call("POST", "/domains/unsuspend")["data"] == {"id": "9"}

        assert camoo.domain_details("9") == {"id": 1}
        assert camoo_fake.last_call("GET", "/domains/details")["params"] == {"id": "9"}

        camoo.modify_nameservers("9", ["ns1.test", "ns2.test"])
        assert camoo_fake.last_call("POST", "/domains/modify-nameservers")["data"] == {
            "id": "9",
            "ns": "ns1.test,ns2.test",
        }

        camoo.set_theft_protection("9", True)
        camoo_fake.last_call("POST", "/domains/theft-protection/enable")
        camoo.set_theft_protection("9", False)
        camoo_fake.last_call("POST", "/domains/theft-protection/disable")

        camoo.set_whois_privacy("9", True)
        camoo_fake.last_call("POST", "/domains/whois-privacy/enable")
        camoo.set_whois_privacy("9", False)
        camoo_fake.last_call("POST", "/domains/whois-privacy/disable")

        camoo.resend_verification("9")
        assert camoo_fake.last_call("POST", "/domains/resend-verification-mail")["data"] == {
            "id": "9"
        }

    def test_transfer_validation_and_whois(self, camoo_fake):
        camoo_fake.route("POST", "/domains/validate-transfer", result={"status": "Y"})
        camoo_fake.route("POST", "/domains/cm-whois", result={"domain": "example.cm"})
        assert camoo.validate_transfer("example.cm") == {"status": "Y"}
        assert camoo_fake.last_call("POST", "/domains/validate-transfer")["data"] == {
            "domain-name": "example.cm"
        }
        assert camoo.cm_whois("example.cm") == {"domain": "example.cm"}

    def test_dnssec_endpoints(self, camoo_fake):
        camoo_fake.route("GET", "/domains/dnssec/list", result={"records": []})
        camoo_fake.route("GET", "/domains/dnssec/status", result={"enabled": False})
        camoo_fake.route("POST", "/domains/dnssec/generate", result={})
        camoo_fake.route("POST", "/domains/dnssec/apply", result={})
        camoo_fake.route("POST", "/domains/dnssec/add", result={})
        camoo_fake.route("POST", "/domains/dnssec/delete", result={})

        camoo.dnssec_list("9")
        assert camoo_fake.last_call("GET", "/domains/dnssec/list")["params"] == {"id": "9"}
        camoo.dnssec_status("9")
        camoo.dnssec_generate("9")
        camoo.dnssec_apply("9")
        camoo.dnssec_add(
            "9", key_tag=1234, algorithm=13, digest_type=2, digest="AB" * 32
        )
        assert camoo_fake.last_call("POST", "/domains/dnssec/add")["data"] == {
            "id": "9",
            "key_tag": 1234,
            "algorithm": 13,
            "digest_type": 2,
            "digest": "AB" * 32,
        }
        camoo.dnssec_delete("9", 44)
        assert camoo_fake.last_call("POST", "/domains/dnssec/delete")["data"] == {
            "id": "9",
            "ds_id": 44,
        }

    def test_contact_and_customer_endpoints(self, camoo_fake):
        camoo_fake.route("POST", "/contacts/add", result={"id": 11})
        camoo_fake.route("POST", "/contacts/edit", result={"id": 11})
        camoo_fake.route("GET", "/customers/get-by-email", result={"id": 22})
        camoo_fake.route("GET", "/customers/get-by-id", result={"id": 22})
        camoo_fake.route("POST", "/customers/add", result={"id": 22})

        assert camoo.contact_add({"name": "Jane"}) == {"id": 11}
        assert camoo.contact_edit({"id": 11, "name": "Jane"}) == {"id": 11}
        assert camoo.customer_get_by_email("a@b.test") == {"id": 22}
        assert camoo_fake.last_call("GET", "/customers/get-by-email")["params"] == {
            "email": "a@b.test"
        }
        assert camoo.customer_get_by_id(22) == {"id": 22}
        assert camoo.customer_add({"name": "Jane"}) == {"id": 22}

    def test_dns_activate_add_and_delete(self, camoo_fake):
        camoo_fake.route("POST", "/dns/activate", result={"zone_id": "zone-1"})
        camoo_fake.route("POST", "/dns/add-record", result={"record_id": "rec-1"})
        camoo_fake.route("POST", "/dns/delete-record", result={})

        assert camoo.dns_activate("9") == {"zone_id": "zone-1"}
        assert camoo_fake.last_call("POST", "/dns/activate")["data"] == {"id": "9"}

        # Apex host is sent as an empty string, not "@".
        camoo.dns_add_record(
            zone_id="zone-1",
            value="1.2.3.4",
            record_type="A",
            host="@",
            ttl=300,
        )
        assert camoo_fake.last_call("POST", "/dns/add-record")["data"] == {
            "zone_id": "zone-1",
            "value": "1.2.3.4",
            "type": "A",
            "host": "",
            "ttl": 300,
        }

        camoo.dns_add_record(
            zone_id="zone-1",
            value="10 mail.example.com",
            record_type="MX",
            host="www",
            priority=10,
        )
        assert camoo_fake.last_call("POST", "/dns/add-record")["data"] == {
            "zone_id": "zone-1",
            "value": "10 mail.example.com",
            "type": "MX",
            "host": "www",
            "ttl": 14400,
            "priority": 10,
        }

        camoo.dns_add_record(
            zone_id="zone-1",
            value="10 20 443 target.example.com",
            record_type="SRV",
            host="_https._tcp",
            priority=10,
            port=443,
            weight=20,
        )
        srv = camoo_fake.last_call("POST", "/dns/add-record")["data"]
        assert srv["host"] == "_https._tcp"
        assert srv["priority"] == 10 and srv["port"] == 443 and srv["weight"] == 20

        camoo.dns_delete_record(zone_id="zone-1", record_id="rec-1")
        assert camoo_fake.last_call("POST", "/dns/delete-record")["data"] == {
            "zone_id": "zone-1",
            "record_id": "rec-1",
        }


class TestMcp:
    def test_mcp_call_sends_json_rpc_with_json_headers(self, camoo_fake):
        camoo_fake.route(
            "POST",
            "/mcp",
            body={
                "jsonrpc": "2.0",
                "id": 1,
                "result": {"structuredContent": {"domains": []}},
            },
        )
        assert camoo.mcp_call("list_domains", {"page": 1}) == {"domains": []}
        call = camoo_fake.last_call("POST", "/mcp")
        assert call["json"] == {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {"name": "list_domains", "arguments": {"page": 1}},
        }
        assert call["headers"]["Content-Type"] == "application/json"
        assert "text/event-stream" in call["headers"]["Accept"]
        assert call["headers"]["Authorization"].startswith("Bearer ")

    def test_mcp_json_rpc_error_is_rejected(self, camoo_fake):
        camoo_fake.route(
            "POST",
            "/mcp",
            body={"jsonrpc": "2.0", "id": 1, "error": {"message": "No such tool"}},
        )
        with pytest.raises(camoo.CamooRejected, match="No such tool"):
            camoo.mcp_call("bogus")

    def test_extract_mcp_payload_structured_content(self):
        assert camoo._extract_mcp_payload(
            {"structuredContent": {"domains": [{"domain": "a.cm"}]}}
        ) == {"domains": [{"domain": "a.cm"}]}

    def test_extract_mcp_payload_content_json_text(self):
        result = {
            "content": [
                {"type": "text", "text": json.dumps({"domains": [{"domain": "a.cm"}]})}
            ]
        }
        assert camoo._extract_mcp_payload(result) == {"domains": [{"domain": "a.cm"}]}

    def test_extract_mcp_payload_content_plain_text(self):
        result = {"content": [{"type": "text", "text": "hello"}]}
        assert camoo._extract_mcp_payload(result) == "hello"

    def test_extract_mcp_payload_is_error_raises(self):
        result = {
            "isError": True,
            "content": [{"type": "text", "text": "permission denied"}],
        }
        with pytest.raises(camoo.CamooRejected, match="permission denied"):
            camoo._extract_mcp_payload(result)

    def test_list_domains_accepts_list(self, camoo_fake):
        camoo_fake.route(
            "POST",
            "/mcp",
            body={
                "jsonrpc": "2.0",
                "id": 1,
                "result": {
                    "structuredContent": {
                        "domains": [
                            {"domain_name": "Example.CM.", "domain_id": 7, "status": "active"}
                        ]
                    }
                },
            },
        )
        records = camoo.list_domains()
        assert records == [
            {"domain_name": "Example.CM.", "domain_id": 7, "status": "active", "domain": "example.cm", "id": 7}
        ]

    def test_list_domains_accepts_wrapped_content_and_mapping(self):
        assert camoo._records_from_payload(
            {"content": [{"type": "text", "text": json.dumps({"items": [{"domain": "a.cm"}]})}]}
        ) == [{"domain": "a.cm"}]
        assert camoo._records_from_payload(
            {"data": {"a.cm": {"status": "active"}, "b.com": "expired"}}
        ) == [
            {"status": "active", "domain": "a.cm"},
            {"domain": "b.com", "status": "expired"},
        ]
        assert camoo._records_from_payload(["a.cm", "not-a-domain"]) == [{"domain": "a.cm"}]
        assert camoo._records_from_payload({"domain": "single.cm"}) == [
            {"domain": "single.cm"}
        ]
        assert camoo._records_from_payload(None) == []

    def test_list_domains_accepts_hyphenated_keys(self):
        record = camoo._normalise_mcp_record(
            {"Domain-Name": "Shop.CM", "Domain-Id": "99"}
        )
        assert record == {"domain_name": "Shop.CM", "domain_id": "99", "domain": "shop.cm", "id": "99"}
