"""Runway fashion layout, preset, blueprint recommendations and size labels."""

from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.merchants.models import Merchant
from apps.products.models import Product, ProductOption, ProductOptionValue
from apps.storefront import blueprint as bp
from apps.storefront.models import StorefrontConfig, StorefrontSection
from apps.storefront.presets import get_base_config, get_base_sections
from apps.storefront.views import get_or_create_config
from apps.stores.models import Store

User = get_user_model()
PASSWORD = "Koraa@2024!"
SectionType = StorefrontSection.SectionType


def make_store(slug, business_type="fashion", *, seed=True):
    user = User.objects.create_user(
        email=f"{slug}@koraa.test",
        full_name="Runway Tester",
        password=PASSWORD,
    )
    merchant = Merchant.objects.create(
        user=user,
        business_name=f"{slug.title()} House",
        business_type=business_type,
        country="CM",
    )
    store = Store.objects.create(
        merchant=merchant,
        name=f"{slug.title()} House",
        slug=slug,
        currency="XAF",
        country="CM",
        status=Store.Status.PUBLISHED,
    )
    if seed:
        get_or_create_config(store)
    return store


def make_product(store, name, **extra):
    return Product.objects.create(
        store=store,
        name=name,
        slug=name.lower().replace(" ", "-"),
        base_price=Decimal("12000.00"),
        status=Product.Status.ACTIVE,
        **extra,
    )


class TestRunwayPreset:
    def test_layout_is_offered(self):
        assert "runway" in StorefrontConfig.Layout.values

    def test_fashion_base_config_is_oxblood_cream_runway(self):
        config = get_base_config("fashion")
        assert config == {
            "primary_color": "#5b2333",
            "secondary_color": "#ece2d9",
            "accent_color": "#49192f",
            "background_color": "#f7f2ec",
            "text_color": "#1c1517",
            "font": "Red Hat Text",
            "heading_font": "Newsreader",
            "button_style": "square",
            "product_card_style": "large",
            "layout": "runway",
        }

    def test_fashion_sections_follow_the_editorial_sequence(self):
        sections = get_base_sections("fashion")
        assert [s["type"] for s in sections] == [
            SectionType.ANNOUNCEMENT_BAR,
            SectionType.HERO,
            SectionType.FEATURED_PRODUCTS,
            SectionType.CATEGORIES,
            SectionType.ABOUT,
            SectionType.PROMO_BANNER,
            SectionType.CATALOG,
            SectionType.NEWSLETTER,
            SectionType.FOOTER,
        ]
        assert [s["order"] for s in sections] == list(range(1, 10))
        assert all(s["enabled"] for s in sections)
        assert all(s["settings"] for s in sections)

        by_type = {s["type"]: s["settings"] for s in sections}
        assert by_type[SectionType.ANNOUNCEMENT_BAR]["bg_color"] == "#5b2333"
        assert by_type[SectionType.HERO]["title"] == "It begins with a line."
        assert by_type[SectionType.HERO]["button_text"] == "SHOP THE NEW ARRIVALS"
        assert by_type[SectionType.FEATURED_PRODUCTS]["title"] == "Shop the new arrivals"
        assert by_type[SectionType.CATEGORIES]["title"] == "Find the perfect piece"
        assert by_type[SectionType.ABOUT]["title"] == "Our philosophy"
        assert by_type[SectionType.PROMO_BANNER]["title"] == "The Lovers Edit"
        assert by_type[SectionType.NEWSLETTER]["title"] == "Sign up for our newsletter"
        footer_labels = [l["label"] for l in by_type[SectionType.FOOTER]["links"]]
        assert footer_labels == [
            "Contact Us",
            "Shipping",
            "Terms of Service",
            "Refund and Return policy",
            "About Us",
            "Size Chart",
        ]


class TestRunwayBlueprint:
    def test_catalogue_offers_oxblood_cream_and_newsreader_pairing(self):
        catalogue = bp.catalogue("fashion")
        palette = next(p for p in catalogue["palettes"] if p["key"] == "oxblood_cream")
        assert palette["primary_color"] == "#5b2333"
        assert palette["secondary_color"] == "#ece2d9"
        assert palette["accent_color"] == "#49192f"
        assert palette["background_color"] == "#f7f2ec"
        assert palette["text_color"] == "#1c1517"

        pairing = next(
            p for p in catalogue["pairings"] if p["key"] == "newsreader_redhat"
        )
        assert pairing["heading_font"] == "Newsreader"
        assert pairing["font"] == "Red Hat Text"

    def test_fashion_recommends_the_runway_look(self):
        assert bp.recommended("fashion") == {
            "palette": "oxblood_cream",
            "pairing": "newsreader_redhat",
            "kit": "editorial",
        }
        defaults = bp.catalogue("fashion")["defaults"]
        assert defaults["palette"] == "oxblood_cream"
        assert defaults["pairing"] == "newsreader_redhat"
        assert defaults["style_kit"] == "editorial"

    @pytest.mark.django_db
    def test_blueprint_apply_switches_a_store_to_runway(self):
        store = make_store("runway-apply", business_type="retail", seed=False)
        answers = bp.catalogue("fashion")["defaults"]
        bp.apply(store, **answers)

        config = StorefrontConfig.objects.get(store=store)
        assert config.layout == "runway"
        assert config.primary_color == "#5b2333"
        assert config.secondary_color == "#ece2d9"
        assert config.accent_color == "#49192f"
        assert config.background_color == "#f7f2ec"
        assert config.text_color == "#1c1517"
        assert config.heading_font == "Newsreader"
        assert config.font == "Red Hat Text"
        assert config.button_style == "square"
        assert config.product_card_style == "large"
        store.merchant.refresh_from_db()
        assert store.merchant.business_type == "fashion"

        hero = store.storefront_sections.get(
            type=SectionType.HERO, enabled=True
        )
        assert hero.settings["title"] == "It begins with a line."
        footer = store.storefront_sections.get(type=SectionType.FOOTER)
        assert footer.enabled is True
        assert footer.settings["tagline"] == (
            "Sculptural silhouettes and heritage cloth, cut with intention."
        )

    @pytest.mark.django_db
    def test_new_fashion_store_is_created_on_runway(self):
        store = make_store("runway-create")
        config = StorefrontConfig.objects.get(store=store)
        assert config.layout == "runway"
        assert config.heading_font == "Newsreader"
        assert config.font == "Red Hat Text"
        assert store.storefront_sections.filter(
            type=SectionType.CATALOG, enabled=True
        ).exists()


@pytest.mark.django_db
class TestRunwaySizePayload:
    def _public_products(self, store):
        response = APIClient().get(
            "/api/v1/public/storefront/by-domain/",
            {"domain": f"{store.slug}.koraa.cm"},
        )
        assert response.status_code == 200, response.data
        return {p["name"]: p for p in response.data["products"]}

    def test_public_payload_exposes_sizes_in_merchant_order(self):
        store = make_store("runway-sizes")

        # Values are stored out of lexicographic order, with whitespace and a
        # blank row; the payload should trim, drop the blank and keep the
        # merchant's sort order.
        ordered = make_product(store, "Ordered Dress")
        size = ProductOption.objects.create(product=ordered, name="Size", sort_order=2)
        ProductOptionValue.objects.create(option=size, value="M ", sort_order=20)
        ProductOptionValue.objects.create(option=size, value="S", sort_order=10)
        ProductOptionValue.objects.create(option=size, value="   ", sort_order=15)
        ProductOptionValue.objects.create(option=size, value="XL", sort_order=30)
        # A colour option at an earlier sort_order must not be mistaken for size.
        ProductOption.objects.create(product=ordered, name="Colour", sort_order=1)

        flexible = make_product(store, "Flexible Kaftan")
        sizes = ProductOption.objects.create(product=flexible, name="  SIZES  ", sort_order=0)
        ProductOptionValue.objects.create(option=sizes, value="One Size", sort_order=0)

        no_size = make_product(store, "Colour Only")
        colour = ProductOption.objects.create(product=no_size, name="Color", sort_order=0)
        ProductOptionValue.objects.create(option=colour, value="Oxblood", sort_order=0)

        plain = make_product(store, "Plain Top")

        products = self._public_products(store)
        assert products["Ordered Dress"]["sizes"] == ["S", "M", "XL"]
        assert products["Flexible Kaftan"]["sizes"] == ["One Size"]
        assert products["Colour Only"]["sizes"] == []
        assert products["Plain Top"]["sizes"] == []

    def test_first_size_option_wins_when_multiple_exist(self):
        store = make_store("runway-multi-size")
        product = make_product(store, "Layered Look")
        first = ProductOption.objects.create(product=product, name="Size", sort_order=1)
        ProductOptionValue.objects.create(option=first, value="S", sort_order=0)
        second = ProductOption.objects.create(product=product, name="Sizes", sort_order=2)
        ProductOptionValue.objects.create(option=second, value="L", sort_order=0)

        products = self._public_products(store)
        assert products["Layered Look"]["sizes"] == ["S"]
