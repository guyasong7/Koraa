"""Domain pricing, parsing, availability normalisation and quotes."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.domains import camoo, pricing
from apps.domains.models import TLDPrice


def make_price(tld="cm", cost="5000", **overrides):
    defaults = {
        "tld": tld,
        "cost_price": Decimal(cost),
        "currency": "XAF",
        "raw": {},
    }
    defaults.update(overrides)
    return TLDPrice.objects.create(**defaults)


class TestParsing:
    @pytest.mark.parametrize(
        "raw,expected",
        [
            ("Example.COM", "example.com"),
            ("https://www.Example.com/path?q=1#x", "www.example.com"),
            ("example.com.", "example.com"),
            ("  café.cm ", "xn--caf-dma.cm"),
        ],
    )
    def test_normalize_domain_accepts_user_input(self, raw, expected):
        assert pricing.normalize_domain(raw) == expected

    @pytest.mark.parametrize(
        "raw",
        ["", "localhost", "bad domain.com", "-bad.com", "bad-.com", "a..com", "x.c"],
    )
    def test_normalize_domain_rejects_invalid(self, raw):
        with pytest.raises(pricing.InvalidDomainName):
            pricing.normalize_domain(raw)

    def test_normalize_domain_rejects_oversized_label(self):
        with pytest.raises(pricing.InvalidDomainName):
            pricing.normalize_domain(f"{'a' * 64}.com")

    def test_normalize_tld(self):
        assert pricing.normalize_tld(".CM") == "cm"
        assert pricing.normalize_tld("net.cm") == "net.cm"
        for bad in ("", ".", "bad tld", "a..b"):
            with pytest.raises(pricing.InvalidDomainName):
                pricing.normalize_tld(bad)

    def test_parse_tlds_param(self):
        assert pricing.parse_tlds_param(None) == []
        assert pricing.parse_tlds_param("cm, .com ,cm") == ["cm", "com"]
        assert pricing.parse_tlds_param(["cm", "net"]) == ["cm", "net"]
        assert pricing.parse_tlds_param("cm,all") == []

    def test_split_domain_prefers_longest_known_suffix(self, db):
        assert pricing.split_domain("example.com") == ("example", "com")
        make_price("net.cm", "7000")
        assert pricing.split_domain("example.net.cm") == ("example", "net.cm")

    def test_parse_search(self, db, settings):
        settings.CAMOO_HOSTING_DEFAULT_TLDS = "cm,com"
        assert pricing.parse_search("Example") == ("example", ["cm", "com"])
        assert pricing.parse_search("example.cm") == ("example", ["cm"])
        assert pricing.parse_search("https://example.com/x") == ("example", ["com"])
        assert pricing.parse_search("example.cm", "com,net") == ("example", ["com", "net"])
        with pytest.raises(pricing.InvalidDomainName):
            pricing.parse_search("")
        with pytest.raises(pricing.InvalidDomainName):
            pricing.parse_search("-bad")

    def test_known_tlds_includes_cache(self, db, settings):
        settings.CAMOO_HOSTING_DEFAULT_TLDS = "cm"
        make_price("africa", "12000")
        assert pricing.known_tlds() == ["africa", "cm"]


class TestMarkup:
    def test_apply_markup_rounds_half_up(self, settings):
        settings.CAMOO_HOSTING_MARKUP_PERCENT = 20
        assert pricing.apply_markup("5000") == Decimal("6000")
        assert pricing.apply_markup("5000.5") == Decimal("6001")
        assert pricing.apply_markup("0") == Decimal("0")

    def test_markup_settings_clamped_and_fallback(self, settings):
        settings.CAMOO_HOSTING_MARKUP_PERCENT = -5
        assert pricing.markup_percent() == Decimal("0")
        settings.CAMOO_HOSTING_MARKUP_PERCENT = 5000
        assert pricing.markup_percent() == Decimal("1000")
        settings.CAMOO_HOSTING_MARKUP_PERCENT = "oops"
        assert pricing.markup_percent() == pricing.DEFAULT_MARKUP_PERCENT
        settings.CAMOO_HOSTING_MARKUP_PERCENT = None
        assert pricing.markup_percent() == pricing.DEFAULT_MARKUP_PERCENT

    def test_apply_markup_rejects_bad_cost(self):
        with pytest.raises(pricing.DomainPricingError):
            pricing.apply_markup("not-a-number")
        with pytest.raises(pricing.DomainPricingError):
            pricing.apply_markup("-1")


class TestPriceSync:
    def test_sync_prices_upserts_and_prunes_stale(self, db, camoo_fake):
        make_price("old", "100")
        camoo_fake.route(
            "GET",
            "/domains/prices",
            result={
                "cm": {"tld": "cm", "price": 6500, "currency": "XAF", "hidden": False},
                "com": {"price": "7500", "currency": "XAF"},
                "bogus": {"price": "not-a-number"},
            },
        )
        rows = pricing.sync_prices()
        assert {row.tld for row in rows} == {"cm", "com"}
        assert TLDPrice.objects.get(tld="cm").cost_price == Decimal("6500")
        assert TLDPrice.objects.get(tld="com").cost_price == Decimal("7500")
        assert not TLDPrice.objects.filter(tld="old").exists()

    def test_sync_prices_accepts_list_and_wrapper(self, db, camoo_fake):
        camoo_fake.route(
            "GET",
            "/domains/prices",
            result={"prices": [{"extension": ".net", "cost_price": 9000}]},
        )
        pricing.sync_prices()
        assert TLDPrice.objects.get(tld="net").cost_price == Decimal("9000")

    def test_sync_prices_accepts_nested_price_dict(self, db, camoo_fake):
        camoo_fake.route(
            "GET",
            "/domains/prices",
            result={"org": {"price": {"addnewdomain": 8000}, "currency": "XAF"}},
        )
        pricing.sync_prices()
        assert TLDPrice.objects.get(tld="org").cost_price == Decimal("8000")

    def test_sync_prices_empty_payload_is_unavailable(self, db, camoo_fake):
        camoo_fake.route("GET", "/domains/prices", result={})
        with pytest.raises(camoo.CamooUnavailable):
            pricing.sync_prices()

    def test_sync_prices_propagates_rejection(self, db, camoo_fake):
        camoo_fake.reject("GET", "/domains/prices", "Not a reseller")
        with pytest.raises(camoo.CamooRejected):
            pricing.sync_prices()

    def test_ensure_prices_uses_fresh_cache(self, db, camoo_fake):
        row = make_price("cm", "5000")
        rows, stale = pricing.ensure_prices()
        assert rows == [row]
        assert stale is False
        assert not camoo_fake.calls

    def test_ensure_prices_refreshes_stale_cache(self, db, camoo_fake):
        row = make_price("cm", "5000")
        TLDPrice.objects.filter(pk=row.pk).update(
            updated_at=timezone.now() - timedelta(hours=24)
        )
        camoo_fake.route(
            "GET",
            "/domains/prices",
            result={"cm": {"price": 6000, "currency": "XAF"}},
        )
        rows, stale = pricing.ensure_prices()
        assert stale is False
        assert rows[0].cost_price == Decimal("6000")

    def test_ensure_prices_serves_stale_on_outage(self, db, camoo_fake):
        row = make_price("cm", "5000")
        TLDPrice.objects.filter(pk=row.pk).update(
            updated_at=timezone.now() - timedelta(hours=24)
        )
        camoo_fake.route(
            "GET", "/domains/prices", error=camoo.CamooUnavailable("down")
        )
        rows, stale = pricing.ensure_prices()
        assert stale is True
        assert rows[0].cost_price == Decimal("5000")

    def test_ensure_prices_raises_without_cache(self, db, camoo_fake):
        camoo_fake.route(
            "GET", "/domains/prices", error=camoo.CamooUnavailable("down")
        )
        with pytest.raises(pricing.DomainPricingUnavailable):
            pricing.ensure_prices()

    def test_public_price_row_derives_all_kinds(self, db, settings):
        settings.CAMOO_HOSTING_MARKUP_PERCENT = 20
        row = make_price(
            "cm",
            "5000",
            raw={
                "price": {
                    "addnewdomain": "5000",
                    "renewdomain": "6000",
                    "addtransferdomain": "5500",
                }
            },
        )
        public = pricing.public_price_row(row)
        assert public["register_price"] == 6000
        assert public["renew_price"] == 7200
        assert public["transfer_price"] == 6600
        assert public["domain_suffix"] == ".cm"

    def test_public_prices_hides_hidden_rows(self, db):
        make_price("cm", "5000")
        make_price("secret", "100", hidden=True)
        payload = pricing.public_prices()
        assert [row["tld"] for row in payload["tlds"]] == ["cm"]
        assert payload["currency"] == "XAF"
        assert payload["stale"] is False
        assert payload["markup_percent"] == "20"


class TestAvailability:
    def test_check_availability_normalises_response(self, db, camoo_fake):
        make_price("cm", "5000")
        make_price("com", "5000")
        camoo_fake.route(
            "POST",
            "/domains/availability",
            result={
                "example.cm": {
                    "status": "Y",
                    "antic": True,
                    "promo": ["promo"],
                    "price": {
                        "addnewdomain": "6500",
                        "renewdomain": "7000",
                        "addtransferdomain": "7500",
                    },
                    "currency": "XAF",
                },
                "example.com": {"status": "N"},
                "example.net": {"status": True},
            },
        )
        payload = pricing.check_availability("Example", "cm,com,net")
        assert payload["query"] == "example"
        assert payload["tlds"] == ["cm", "com", "net"]
        by_tld = {row["tld"]: row for row in payload["results"]}

        cm = by_tld["cm"]
        assert cm["available"] is True
        assert cm["status"] == "available"
        assert cm["antic"] is True
        assert cm["promo"] == ["promo"]
        assert cm["register_price"] == 7800  # 6500 * 1.2
        assert cm["renew_price"] == 8400
        assert cm["transfer_price"] == 9000
        assert cm["currency"] == "XAF"

        assert by_tld["com"]["available"] is False
        assert by_tld["com"]["status"] == "taken"
        # Falls back to cached price for missing live pricing.
        assert by_tld["com"]["register_price"] == 6000
        assert by_tld["net"]["available"] is True

        call = camoo_fake.last_call("POST", "/domains/availability")
        assert call["data"] == {"domain": "example", "tlds": "cm,com,net"}

    def test_check_availability_missing_item_is_taken(self, db, camoo_fake):
        make_price("cm", "5000")
        camoo_fake.route("POST", "/domains/availability", result={})
        payload = pricing.check_availability("example.cm")
        assert payload["results"][0]["available"] is False
        assert payload["results"][0]["status"] == "taken"

    def test_check_availability_propagates_errors(self, db, camoo_fake):
        camoo_fake.route(
            "POST", "/domains/availability", error=camoo.CamooUnavailable("down")
        )
        with pytest.raises(camoo.CamooUnavailable):
            pricing.check_availability("example.cm")
        camoo_fake.reject("POST", "/domains/availability", "bad tld")
        with pytest.raises(camoo.CamooRejected):
            pricing.check_availability("example.cm")

    def test_check_availability_unconfigured(self, db, settings):
        settings.CAMOO_HOSTING_EMAIL = ""
        settings.CAMOO_HOSTING_PASSWORD = ""
        with pytest.raises(pricing.DomainPricingUnavailable):
            pricing.check_availability("example.cm")

    def test_check_availability_accepts_boolean_status_and_missing_currency(self, db, camoo_fake):
        make_price("cm", "5000", currency="XAF")
        camoo_fake.route(
            "POST",
            "/domains/availability",
            result={"example.cm": {"status": False}},
        )
        row = pricing.check_availability("example.cm")["results"][0]
        assert row["available"] is False
        assert row["currency"] == "XAF"


class TestGetQuote:
    def test_quote_prefers_live_availability_price(self, db, camoo_fake):
        make_price("cm", "5000")
        camoo_fake.route(
            "POST",
            "/domains/availability",
            result={
                "example.cm": {
                    "status": "Y",
                    "price": {"addnewdomain": "6500", "renewdomain": "6000"},
                    "currency": "XAF",
                }
            },
        )
        quote = pricing.get_quote("example.cm", "register", check_available=True)
        assert quote["cost_price"] == Decimal("6500")
        assert quote["amount"] == Decimal("7800")
        assert quote["currency"] == "XAF"
        assert quote["domain"] == "example.cm"

    def test_quote_falls_back_to_cache_when_unavailable(self, db, camoo_fake):
        make_price("cm", "5000")
        camoo_fake.route(
            "POST", "/domains/availability", error=camoo.CamooUnavailable("down")
        )
        quote = pricing.get_quote("example.cm", "register")
        assert quote["cost_price"] == Decimal("5000")
        assert quote["amount"] == Decimal("6000")

    def test_quote_check_available_reraises_unavailable_and_rejected(self, db, camoo_fake):
        make_price("cm", "5000")
        camoo_fake.route(
            "POST", "/domains/availability", error=camoo.CamooUnavailable("down")
        )
        with pytest.raises(camoo.CamooUnavailable):
            pricing.get_quote("example.cm", "register", check_available=True)

        camoo_fake.reject("POST", "/domains/availability", "Bad domain")
        with pytest.raises(camoo.CamooRejected):
            pricing.get_quote("example.cm", "register", check_available=True)

    def test_quote_check_available_unconfigured(self, db, settings):
        settings.CAMOO_HOSTING_EMAIL = ""
        settings.CAMOO_HOSTING_PASSWORD = ""
        with pytest.raises(pricing.DomainPricingUnavailable):
            pricing.get_quote("example.cm", "register", check_available=True)

    def test_quote_rejects_unavailable_domain(self, db, camoo_fake):
        camoo_fake.route(
            "POST",
            "/domains/availability",
            result={"example.cm": {"status": "N"}},
        )
        with pytest.raises(pricing.DomainPricingError, match="not available"):
            pricing.get_quote("example.cm", "register", check_available=True)

    def test_quote_refreshes_prices_when_no_cache(self, db, camoo_fake):
        camoo_fake.route(
            "POST",
            "/domains/availability",
            result={"example.cm": {"status": "N"}},
        )
        camoo_fake.route(
            "GET",
            "/domains/prices",
            result={"cm": {"price": 4000, "currency": "XAF"}},
        )
        quote = pricing.get_quote("example.cm", "register")
        assert quote["amount"] == Decimal("4800")

    def test_quote_without_any_price_is_unavailable(self, db, camoo_fake):
        camoo_fake.route(
            "POST",
            "/domains/availability",
            error=camoo.CamooUnavailable("down"),
        )
        camoo_fake.route(
            "GET",
            "/domains/prices",
            result={"com": {"price": 4000, "currency": "XAF"}},
        )
        with pytest.raises(pricing.DomainPricingUnavailable):
            pricing.get_quote("example.cm", "register")

    def test_quote_renew_uses_cached_renew_price(self, db, camoo_fake):
        make_price(
            "cm",
            "5000",
            raw={"price": {"renewdomain": "7000"}},
        )
        camoo_fake.route(
            "POST",
            "/domains/availability",
            result={"example.cm": {"status": "Y", "price": {}}},
        )
        quote = pricing.get_quote("example.cm", "renew")
        assert quote["cost_price"] == Decimal("7000")
        assert quote["amount"] == Decimal("8400")


class TestMultiYearQuotes:
    def test_renew_quote_multiplies_by_years(self, db, camoo_fake):
        make_price("cm", "5000", raw={"price": {"renewdomain": "7000"}})
        camoo_fake.route(
            "POST",
            "/domains/availability",
            result={"example.cm": {"status": "Y", "price": {"renewdomain": "7000"}}},
        )
        quote = pricing.get_quote("example.cm", "renew", years=2)
        assert quote["unit_cost"] == Decimal("7000")
        assert quote["cost_price"] == Decimal("14000")
        assert quote["amount"] == Decimal("16800")
        assert quote["years"] == 2

    def test_register_quote_uses_first_year_plus_renewals(self, db, camoo_fake):
        make_price("cm", "5000", raw={"price": {"renewdomain": "7000"}})
        camoo_fake.route(
            "POST",
            "/domains/availability",
            result={
                "example.cm": {
                    "status": "Y",
                    "price": {"addnewdomain": "6500", "renewdomain": "7000"},
                }
            },
        )
        quote = pricing.get_quote("example.cm", "register", years=3, check_available=True)
        assert quote["unit_cost"] == Decimal("6500")
        assert quote["cost_price"] == Decimal("20500")  # 6500 + 2 * 7000
        assert quote["amount"] == Decimal("24600")

    def test_transfer_quote_uses_first_year_plus_renewals(self, db, camoo_fake):
        make_price("cm", "5000", raw={"price": {"renewdomain": "7000"}})
        camoo_fake.route(
            "POST",
            "/domains/availability",
            result={
                "example.cm": {
                    "status": "Y",
                    "price": {"addtransferdomain": "7500", "renewdomain": "7000"},
                }
            },
        )
        quote = pricing.get_quote("example.cm", "transfer", years=2)
        assert quote["cost_price"] == Decimal("14500")
        assert quote["amount"] == Decimal("17400")

    @pytest.mark.parametrize("years", [0, 11, "x", None])
    def test_quote_rejects_bad_years(self, db, camoo_fake, years):
        make_price("cm", "5000")
        with pytest.raises(pricing.DomainPricingError):
            pricing.get_quote("example.cm", "register", years=years)
