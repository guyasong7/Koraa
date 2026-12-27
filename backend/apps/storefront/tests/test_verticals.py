"""Skincare, wigs and accessories storefront taxonomy, presets and contact data."""

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.merchants.models import Merchant
from apps.storefront import blueprint as bp
from apps.storefront.models import (
    StorefrontConfig,
    StorefrontSection,
    create_default_sections,
)
from apps.storefront.presets import get_base_config, get_base_sections
from apps.stores import site_settings
from apps.stores.models import Store
from apps.themes.models import Template, Theme

User = get_user_model()
PASSWORD = "Koraa@2024!"
NEW_TYPES = ("wigs", "skincare", "accessories", "home", "crafts", "digital", "perfume")


def make_store(business_type="retail", *, slug=None, **store_extra):
    user = User.objects.create_user(
        email=f"vertical_{business_type}@koraa.test",
        full_name="Vertical Tester",
        password=PASSWORD,
    )
    merchant = Merchant.objects.create(
        user=user,
        business_name=f"{business_type.title()} Shop",
        business_type=business_type,
        country="CM",
        whatsapp=store_extra.pop("merchant_whatsapp", ""),
    )
    store = Store.objects.create(
        merchant=merchant,
        name=f"{business_type.title()} Shop",
        slug=slug or f"vertical-{business_type}",
        currency="XAF",
        status=Store.Status.PUBLISHED,
        **store_extra,
    )
    from apps.storefront.views import get_or_create_config

    get_or_create_config(store)
    return store


# ── Taxonomy ──────────────────────────────────────────────────────────────────


class TestVerticalTaxonomy:
    @pytest.mark.parametrize("business_type", NEW_TYPES)
    def test_business_type_is_offered(self, business_type):
        assert business_type in Merchant.BusinessType.values

    @pytest.mark.parametrize("layout", NEW_TYPES)
    def test_layout_is_offered(self, layout):
        assert layout in StorefrontConfig.Layout.values

    @pytest.mark.parametrize("category", NEW_TYPES)
    def test_theme_and_template_categories_accept_new_verticals(self, category):
        assert category in Theme.Category.values
        template_choices = [
            value for value, _ in Template._meta.get_field("category").choices
        ]
        assert category in template_choices


# ── Presets & blueprint ───────────────────────────────────────────────────────


class TestVerticalPresets:
    @pytest.mark.parametrize(
        "business_type,layout,palette",
        [
            ("wigs", "wigs", "#6b3f2a"),
            ("skincare", "skincare", "#3f6654"),
            ("accessories", "accessories", "#6d2f4f"),
            ("home", "home", "#15803d"),
            ("crafts", "crafts", "#b45309"),
            ("digital", "digital", "#4f46e5"),
            ("perfume", "perfume", "#a40001"),
        ],
    )
    def test_base_config_matches_vertical(self, business_type, layout, palette):
        config = get_base_config(business_type)
        assert config["layout"] == layout
        assert config["primary_color"] == palette
        assert config["heading_font"] and config["font"]

    @pytest.mark.parametrize("business_type", NEW_TYPES)
    def test_base_sections_are_tailored_and_include_footer(self, business_type):
        sections = get_base_sections(business_type)
        types = [s["type"] for s in sections]
        assert StorefrontSection.SectionType.FOOTER in types
        assert StorefrontSection.SectionType.CATALOG in types
        assert sections[-1]["type"] == StorefrontSection.SectionType.FOOTER
        assert sections[0]["type"] == StorefrontSection.SectionType.ANNOUNCEMENT_BAR
        # Every section carries the title/text expected by its renderer.
        assert all(s["settings"] for s in sections)

    def test_verticals_have_distinct_presets(self):
        wigs = get_base_sections("wigs")
        skincare = get_base_sections("skincare")
        accessories = get_base_sections("accessories")
        assert {s["type"] for s in skincare} != {s["type"] for s in wigs}
        assert skincare[-2]["type"] == StorefrontSection.SectionType.NEWSLETTER
        assert accessories[-2]["type"] == StorefrontSection.SectionType.ABOUT
        assert wigs[1]["settings"]["title"] != accessories[1]["settings"]["title"]

    @pytest.mark.parametrize(
        "business_type,palette,pairing,kit,layout",
        [
            ("wigs", "espresso", "raleway_lato", "editorial", "wigs"),
            ("skincare", "sage", "outfit_inter", "soft", "skincare"),
            ("accessories", "plum", "raleway_lato", "boutique", "accessories"),
            ("home", "deep_forest", "outfit_nunito", "soft", "home"),
            ("crafts", "saffron", "poppins_inter", "soft", "crafts"),
            ("digital", "ocean", "outfit_inter", "soft", "digital"),
            ("perfume", "crimson", "raleway_lato", "editorial", "perfume"),
        ],
    )
    def test_blueprint_recommends_matching_vertical(
        self, business_type, palette, pairing, kit, layout
    ):
        rec = bp.recommended(business_type)
        assert rec == {"palette": palette, "pairing": pairing, "kit": kit}
        defaults = bp.catalogue(business_type)["defaults"]
        assert defaults["palette"] == palette
        assert defaults["pairing"] == pairing
        assert defaults["style_kit"] == kit
        assert bp.CATEGORIES[business_type]["recommends"]["palette"] == palette
        assert get_base_config(business_type)["layout"] == layout

    def test_blueprint_palettes_are_listed_with_new_palettes(self):
        palettes = {p["key"]: p for p in bp.catalogue()["palettes"]}
        assert palettes["espresso"]["primary_color"] == "#6b3f2a"
        assert palettes["sage"]["primary_color"] == "#3f6654"
        assert palettes["plum"]["primary_color"] == "#6d2f4f"
        assert palettes["crimson"]["primary_color"] == "#a40001"


@pytest.mark.django_db
class TestVerticalStoreCreation:
    @pytest.mark.parametrize("business_type", NEW_TYPES)
    def test_created_store_gets_vertical_layout_and_sections(self, business_type):
        store = make_store(business_type)
        config = StorefrontConfig.objects.get(store=store)
        assert config.layout == business_type
        assert store.storefront_sections.filter(
            type=StorefrontSection.SectionType.CATALOG, enabled=True
        ).exists()
        assert store.storefront_sections.filter(
            type=StorefrontSection.SectionType.FOOTER, enabled=True
        ).exists()

    @pytest.mark.parametrize("business_type", NEW_TYPES)
    def test_store_created_through_api_starts_with_vertical_theme(self, business_type):
        user = User.objects.create_user(
            email=f"api_{business_type}@koraa.test",
            full_name="API Vertical",
            password=PASSWORD,
        )
        merchant = Merchant.objects.create(
            user=user,
            business_name=f"API {business_type}",
            business_type=business_type,
            country="CM",
            is_verified=True,
        )
        client = APIClient()
        client.force_authenticate(user=user)
        response = client.post(
            "/api/v1/stores/",
            {"name": f"API {business_type}", "currency": "XAF", "country": "CM"},
            format="json",
        )
        assert response.status_code == 201, response.data
        store = Store.objects.get(pk=response.data["id"])
        config = StorefrontConfig.objects.get(store=store)
        assert config.layout == business_type
        assert config.primary_color == get_base_config(business_type)["primary_color"]
        assert store.storefront_sections.filter(
            type=StorefrontSection.SectionType.CATALOG, enabled=True
        ).exists()

    def test_store_creation_business_type_override_seeds_vertical(self):
        """Dashboard category selection seeds the chosen vertical, not the merchant's account type."""
        user = User.objects.create_user(
            email="override_vertical@koraa.test",
            full_name="Override Vertical",
            password=PASSWORD,
        )
        merchant = Merchant.objects.create(
            user=user,
            business_name="Retail Account",
            business_type="retail",
            country="CM",
            is_verified=True,
        )
        client = APIClient()
        client.force_authenticate(user=user)
        response = client.post(
            "/api/v1/stores/",
            {
                "name": "Wig Atelier",
                "currency": "XAF",
                "country": "CM",
                "business_type": "wigs",
            },
            format="json",
        )
        assert response.status_code == 201, response.data
        store = Store.objects.get(pk=response.data["id"])
        merchant.refresh_from_db()
        assert merchant.business_type == "retail"
        config = StorefrontConfig.objects.get(store=store)
        assert config.layout == "wigs"
        assert config.primary_color == get_base_config("wigs")["primary_color"]
        hero = store.storefront_sections.get(
            type=StorefrontSection.SectionType.HERO, enabled=True
        )
        assert hero.settings["title"] == "Luxury hair, made to feel like yours"

    def test_store_creation_rejects_unknown_business_type(self):
        user = User.objects.create_user(
            email="bad_vertical@koraa.test",
            full_name="Bad Vertical",
            password=PASSWORD,
        )
        Merchant.objects.create(
            user=user,
            business_name="Bad Vertical Account",
            business_type="retail",
            country="CM",
            is_verified=True,
        )
        client = APIClient()
        client.force_authenticate(user=user)
        response = client.post(
            "/api/v1/stores/",
            {
                "name": "Bad Type Store",
                "currency": "XAF",
                "country": "CM",
                "business_type": "not-a-real-type",
            },
            format="json",
        )
        assert response.status_code == 400

    @pytest.mark.parametrize("business_type", NEW_TYPES)
    def test_blueprint_apply_switches_layout_to_category(self, business_type):
        store = make_store("retail")
        answers = bp.catalogue(business_type)["defaults"]
        bp.apply(store, **answers)
        config = StorefrontConfig.objects.get(store=store)
        assert config.layout == business_type
        assert config.primary_color == bp.PALETTES[answers["palette"]]["colors"][
            "primary_color"
        ]


# ── Site settings & public storefront payload ────────────────────────────────


@pytest.mark.django_db
class TestContactAndSocialSettings:
    def _auth_client(self, store):
        client = APIClient()
        client.force_authenticate(user=store.merchant.user)
        return client

    def test_social_panel_exposes_contact_fields(self):
        panel = next(p for p in site_settings.catalogue() if p["key"] == "social_links")
        keys = [f["key"] for f in panel["fields"]]
        for key in ("email", "phone", "whatsapp", "instagram", "facebook"):
            assert key in keys
        for key in (
            "social_x",
            "social_tiktok",
            "social_youtube",
            "social_pinterest",
            "social_linkedin",
        ):
            assert key in keys

    def test_site_settings_payload_and_store_patch_round_trip(self):
        store = make_store("wigs", slug="contact-settings")
        client = self._auth_client(store)

        initial = client.get(f"/api/v1/stores/{store.id}/site-settings/")
        assert initial.status_code == 200, initial.data
        assert initial.data["store"]["email"] == ""
        assert initial.data["store"]["phone"] == ""
        assert initial.data["store"]["whatsapp"] == ""
        panels = {p["key"]: p for p in initial.data["panels"]}
        keys = [f["key"] for f in panels["social_links"]["fields"]]
        assert "email" in keys and "phone" in keys

        patched = client.patch(
            f"/api/v1/stores/{store.id}/",
            {
                "email": "hello@wigs.test",
                "phone": "+237 655 000 001",
                "whatsapp": "+237 655 000 002",
                "instagram": "https://instagram.com/wigs.test",
                "facebook": "https://facebook.com/wigs.test",
            },
            format="json",
        )
        assert patched.status_code == 200, patched.data
        assert patched.data["email"] == "hello@wigs.test"
        assert patched.data["phone"] == "+237 655 000 001"
        assert patched.data["whatsapp"] == "+237 655 000 002"

        settings_patch = client.patch(
            f"/api/v1/stores/{store.id}/site-settings/",
            {
                "settings": {
                    "social_x": "https://x.com/wigs_shop",
                    "social_tiktok": "https://tiktok.com/@wigs_shop",
                }
            },
            format="json",
        )
        assert settings_patch.status_code == 200, settings_patch.data
        assert settings_patch.data["store"]["email"] == "hello@wigs.test"
        assert settings_patch.data["store"]["phone"] == "+237 655 000 001"
        assert settings_patch.data["store"]["whatsapp"] == "+237 655 000 002"
        assert settings_patch.data["store"]["instagram"] == "https://instagram.com/wigs.test"
        assert settings_patch.data["store"]["facebook"] == "https://facebook.com/wigs.test"
        assert settings_patch.data["values"]["social_x"] == "https://x.com/wigs_shop"

    def test_public_payload_includes_contact_and_socials(self):
        store = make_store(
            "skincare",
            slug="public-contact",
            email="care@skin.test",
            phone="+237 655 000 010",
            whatsapp="+237 655 000 011",
            instagram="https://instagram.com/skin.test",
            facebook="https://facebook.com/skin.test",
        )
        site_settings.apply_patch(
            store,
            {
                "social_x": "https://x.com/skin_test",
                "social_tiktok": "https://tiktok.com/@skin_test",
                "social_youtube": "https://youtube.com/@skin_test",
                "social_pinterest": "https://pinterest.com/skin_test",
                "social_linkedin": "https://linkedin.com/company/skin-test",
            },
        )

        response = APIClient().get(
            "/api/v1/public/storefront/by-domain/",
            {"domain": f"{store.slug}.koraa.cm"},
        )
        assert response.status_code == 200, response.data
        public_store = response.data["store"]
        assert public_store["email"] == "care@skin.test"
        assert public_store["phone"] == "+237 655 000 010"
        assert public_store["whatsapp"] == "+237 655 000 011"
        assert public_store["instagram"] == "https://instagram.com/skin.test"
        assert public_store["facebook"] == "https://facebook.com/skin.test"
        public_settings = response.data["settings"]
        assert public_settings["social_x"] == "https://x.com/skin_test"
        assert public_settings["social_tiktok"] == "https://tiktok.com/@skin_test"
        assert public_settings["social_youtube"] == "https://youtube.com/@skin_test"
        assert public_settings["social_pinterest"] == "https://pinterest.com/skin_test"
        assert public_settings["social_linkedin"] == "https://linkedin.com/company/skin-test"

    def test_public_whatsapp_falls_back_to_merchant_account_number(self):
        store = make_store(
            "accessories",
            slug="merchant-whatsapp",
            merchant_whatsapp="+237 699 111 222",
        )
        assert store.whatsapp == ""

        response = APIClient().get(
            "/api/v1/public/storefront/by-domain/",
            {"domain": f"{store.slug}.koraa.cm"},
        )
        assert response.status_code == 200, response.data
        assert response.data["store"]["whatsapp"] == "+237 699 111 222"

    def test_store_whatsapp_overrides_merchant_account_number(self):
        store = make_store(
            "accessories",
            slug="store-whatsapp",
            merchant_whatsapp="+237 699 111 222",
            whatsapp="+237 677 333 444",
        )

        response = APIClient().get(
            "/api/v1/public/storefront/by-domain/",
            {"domain": f"{store.slug}.koraa.cm"},
        )
        assert response.status_code == 200, response.data
        assert response.data["store"]["whatsapp"] == "+237 677 333 444"
