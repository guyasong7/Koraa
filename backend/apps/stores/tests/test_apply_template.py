"""Applying marketplace templates to a storefront.

``POST /stores/{pk}/apply-template/`` is where a template stops being a
catalogue card and becomes the shop: it writes a real ``StorefrontConfig`` and
a set of ``StorefrontSection`` rows. These tests pin the promises made to the
merchant — their own words survive, the catalogue is always there, publishing
snapshots move in step, paid/unsafe/unapproved templates are refused — and the
public storefront reflects the change immediately.
"""

from __future__ import annotations

from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.merchants.models import Merchant, MerchantStaff
from apps.storefront.models import (
    StorefrontConfig,
    StorefrontSection,
    create_default_sections,
)
from apps.storefront.presets import get_base_config
from apps.stores.models import Store
from apps.themes.models import Template, TemplatePurchase

User = get_user_model()
PASSWORD = "Koraa@2024!"

SectionType = StorefrontSection.SectionType


DEFAULT_CONFIG = {
    "primary_color": "#112233",
    "secondary_color": "#f8fafc",
    "accent_color": "#7f1d1d",
    "font": "Inter",
    "heading_font": "Raleway",
    "button_style": "square",
    "product_card_style": "large",
    "layout": "editorial",
}

DEFAULT_SECTIONS = [
    {
        "type": "hero",
        "order": 10,
        "enabled": True,
        "settings": {"title": "Template hero", "subtitle": "Template subtitle"},
    },
    {
        "type": "catalog",
        "order": 20,
        "enabled": True,
        "settings": {"title": "Shop the collection"},
    },
    {
        "type": "about",
        "order": 30,
        "enabled": True,
        "settings": {"title": "Template about"},
    },
]


def make_user(email, **extra):
    return User.objects.create_user(
        email=email, full_name=extra.pop("full_name", "Test User"),
        password=PASSWORD, **extra
    )


def make_store(
    user,
    *,
    slug="bella-shop",
    status=Store.Status.DRAFT,
    business_type="fashion",
    with_config=False,
    with_sections=False,
):
    merchant = Merchant.objects.create(
        user=user,
        business_name="Bella Boutique",
        country="CM",
        business_type=business_type,
    )
    store = Store.objects.create(
        merchant=merchant,
        name="Bella Boutique",
        slug=slug,
        currency="XAF",
        status=status,
    )
    if with_config:
        StorefrontConfig.objects.create(
            store=store,
            primary_color="#000000",
            secondary_color="#abcdef",
            layout="classic",
        )
    if with_sections:
        create_default_sections(store)
    return store


def make_template(
    author,
    *,
    slug="noir-editorial",
    name="Noir Editorial",
    status=Template.Status.APPROVED,
    scan_status=Template.ScanStatus.CLEAN,
    is_free=True,
    price=Decimal("0.00"),
    config=None,
    sections=None,
    installations=0,
):
    return Template.objects.create(
        slug=slug,
        name=name,
        description="A template.",
        author=author,
        is_free=is_free,
        price=price,
        currency="XAF",
        status=status,
        scan_status=scan_status,
        installations=installations,
        default_config=dict(DEFAULT_CONFIG) if config is None else config,
        section_presets=(
            list(DEFAULT_SECTIONS) if sections is None else sections
        ),
        scan_report={"status": "clean", "errors": [], "checks": {}},
    )


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def apply_url(store):
    return f"/api/v1/stores/{store.pk}/apply-template/"


def sections_by_type(store):
    return {row.type: row for row in StorefrontSection.objects.filter(store=store)}


def apply(store, template, *, user=None, data=None):
    client = client_for(user or store.merchant.user)
    payload = {"template_id": str(template.id)} if data is None else data
    return client.post(apply_url(store), payload, format="json")


@pytest.fixture
def author(db):
    return make_user("author@koraa.test", full_name="Template Author")


@pytest.fixture
def merchant(db):
    return make_user("merchant@koraa.test", full_name="Merchant Owner")


@pytest.fixture
def buyer(db):
    return make_user("buyer@koraa.test", full_name="Template Buyer")


@pytest.fixture
def staff(db):
    return make_user("staff@koraa.test", full_name="Koraa Staff", is_staff=True)


# ── Happy path ───────────────────────────────────────────────────────────────


@pytest.mark.django_db
class TestApplyFreeTemplate:
    def test_apply_writes_config_sections_and_returns_preview_links(self, author, merchant):
        store = make_store(merchant)
        template = make_template(author)
        response = apply(store, template)

        assert response.status_code == 200, response.data
        data = response.data
        assert data["status"] == "applied"
        assert data["template_id"] == str(template.id)
        assert data["template_name"] == template.name
        assert data["template_slug"] == template.slug
        assert data["template"]["slug"] == template.slug
        assert data["store_id"] == str(store.id)
        assert data["storefront_url"] == store.storefront_url
        assert data["preview_url"] == f"/store/preview/{store.id}"
        assert data["published"] is False
        assert data["message"] == f"Template '{template.name}' applied successfully!"

        config = StorefrontConfig.objects.get(store=store)
        assert config.primary_color == "#112233"
        assert config.layout == "editorial"
        assert config.font == "Inter"
        assert config.heading_font == "Raleway"
        assert data["config"]["primary_color"] == "#112233"
        assert data["config"]["layout"] == "editorial"

        rows = sections_by_type(store)
        assert set(rows) == {"hero", "catalog", "about", "footer"}
        assert rows["hero"].settings["title"] == "Template hero"
        assert rows["catalog"].enabled is True
        assert rows["footer"].enabled is True
        assert [s["type"] for s in data["sections"]] == [
            row.type for row in sorted(rows.values(), key=lambda r: r.order)
        ]
        assert {"id", "type", "order", "enabled", "settings"} <= set(
            data["sections"][0]
        )

        store.refresh_from_db()
        assert store.template_applied_id == template.id
        template.refresh_from_db()
        assert template.installations == 1

    def test_apply_records_a_completed_free_acquisition_once(self, author, merchant):
        store = make_store(merchant)
        template = make_template(author, is_free=True)
        apply(store, template)

        purchase = TemplatePurchase.objects.get(template=template, user=merchant)
        assert purchase.status == TemplatePurchase.Status.COMPLETED
        assert purchase.amount_paid == Decimal("0.00")
        assert purchase.store_id == store.id
        assert purchase.license_key.startswith("KORAA-")

        apply(store, template)
        assert TemplatePurchase.objects.filter(template=template, user=merchant).count() == 1

    def test_author_applying_own_free_template_creates_no_purchase(self, author, merchant):
        store = make_store(author)
        template = make_template(author, is_free=True)
        response = apply(store, template, user=author)
        assert response.status_code == 200
        assert not TemplatePurchase.objects.filter(template=template, user=author).exists()

    def test_sections_are_ordered_deterministically_and_announcement_comes_first(
        self, author, merchant
    ):
        store = make_store(merchant)
        template = make_template(
            author,
            sections=[
                {"type": "about", "order": 40, "settings": {}},
                {"type": "announcement_bar", "order": 5, "settings": {"text": "Sale"}},
                {"type": "hero", "order": 20, "settings": {}},
                {"type": "catalog", "order": 10, "settings": {}},
            ],
        )
        response = apply(store, template)
        assert response.status_code == 200
        rows = sections_by_type(store)
        assert rows["announcement_bar"].order == 1
        assert rows["catalog"].order == 2
        assert rows["hero"].order == 3
        assert rows["about"].order == 4


# ── Merging & preserving merchant content ────────────────────────────────────


@pytest.mark.django_db
class TestSectionMerge:
    def test_existing_copy_navbar_footer_and_contact_form_survive(self, author, merchant):
        store = make_store(merchant, with_sections=True)
        existing = sections_by_type(store)
        existing["hero"].settings = {"title": "Our own story"}
        existing["hero"].save(update_fields=["settings"])
        existing["footer"].settings = {"tagline": "Handmade in Douala"}
        existing["footer"].save(update_fields=["settings"])
        # The fashion preset now ships an about section; empty it so the
        # template has to seed its copy into an existing blank row.
        about = existing.get("about")
        if about is not None:
            about.settings = {}
            about.save(update_fields=["settings"])
        # Navbar and enquiry form are preserved rows the base presets may not
        # create; add them the way a configured shop would have them.
        navbar, _ = StorefrontSection.objects.get_or_create(
            store=store,
            type=SectionType.NAVBAR,
            defaults={
                "order": 0,
                "enabled": True,
                "settings": {"links": [{"label": "Our link", "url": "/x"}]},
            },
        )
        contact, _ = StorefrontSection.objects.get_or_create(
            store=store,
            type=SectionType.CONTACT_FORM,
            defaults={
                "order": 60,
                "enabled": True,
                "settings": {"title": "Ask us anything"},
            },
        )
        # A row the template leaves out starts enabled and must be disabled,
        # not deleted, so its copy can come back later.
        newsletter, _ = StorefrontSection.objects.get_or_create(
            store=store,
            type=SectionType.NEWSLETTER,
            defaults={"order": 50, "enabled": True, "settings": {"title": "Old"}},
        )
        # The fashion preset now ships a newsletter section; make its copy
        # distinct so the preservation assertion is meaningful.
        newsletter.settings = {"title": "Old"}
        newsletter.enabled = True
        newsletter.save(update_fields=["settings", "enabled"])

        template = make_template(author)
        with pytest.MonkeyPatch.context() as mp:
            calls = []
            from apps.stores import views_templates

            original = views_templates.sf_cache.invalidate

            def spy(store_id):
                calls.append(store_id)
                return original(store_id)

            mp.setattr(views_templates.sf_cache, "invalidate", spy)
            response = apply(store, template)
        assert calls and calls[-1] == store.id

        assert response.status_code == 200
        rows = sections_by_type(store)

        # Merchant words are kept on a populated hero row even when the
        # template shipped different copy.
        assert rows["hero"].enabled is True
        assert rows["hero"].settings == {"title": "Our own story"}

        # An empty/stock about row gets the template copy seeded.
        assert rows["about"].enabled is True
        assert rows["about"].settings["title"] == "Template about"

        # Always-on rows keep their settings and stay enabled.
        assert rows["navbar"].enabled is True
        assert rows["navbar"].settings == {"links": [{"label": "Our link", "url": "/x"}]}
        assert rows["footer"].enabled is True
        assert rows["footer"].settings == {"tagline": "Handmade in Douala"}
        assert rows["contact_form"].enabled is True
        assert rows["contact_form"].settings == {"title": "Ask us anything"}
        navbar.refresh_from_db()
        contact.refresh_from_db()
        assert navbar.enabled is True and contact.enabled is True

        # Omitted sections are disabled, preserved rows intact, never deleted.
        newsletter.refresh_from_db()
        assert newsletter.enabled is False
        assert newsletter.settings == {"title": "Old"}

        # The catalogue survived and is enabled.
        assert rows["catalog"].enabled is True

    def test_catalog_is_forced_on_when_template_omits_it(self, author, merchant):
        store = make_store(merchant)
        template = make_template(
            author,
            sections=[
                {"type": "hero", "order": 10, "settings": {"title": "Hi"}},
                {"type": "about", "order": 20, "settings": {}},
            ],
        )
        response = apply(store, template)
        assert response.status_code == 200
        rows = sections_by_type(store)
        assert rows["catalog"].enabled is True
        assert rows["catalog"].settings == {}

    def test_catalog_is_forced_on_when_template_disables_it(self, author, merchant):
        store = make_store(merchant, with_sections=True)
        existing_catalog = sections_by_type(store)["catalog"]
        existing_catalog.enabled = False
        existing_catalog.settings = {"title": "Merchant catalogue"}
        existing_catalog.save(update_fields=["enabled", "settings"])

        template = make_template(
            author,
            sections=[
                {"type": "hero", "order": 10, "settings": {}},
                {"type": "catalog", "order": 20, "enabled": False, "settings": {"title": "Tpl"}},
            ],
        )
        response = apply(store, template)
        assert response.status_code == 200
        rows = sections_by_type(store)
        assert rows["catalog"].enabled is True
        # Non-empty merchant settings still win over the template's copy.
        assert rows["catalog"].settings == {"title": "Merchant catalogue"}
        assert rows["catalog"].order == 3

    def test_template_can_seed_footer_when_store_never_had_one(self, author, merchant):
        store = make_store(merchant)
        template = make_template(
            author,
            sections=[
                {"type": "hero", "order": 10, "settings": {}},
                {"type": "catalog", "order": 20, "settings": {}},
                {
                    "type": "footer",
                    "order": 99,
                    "settings": {"tagline": "From the template"},
                },
            ],
        )
        response = apply(store, template)
        assert response.status_code == 200
        rows = sections_by_type(store)
        assert rows["footer"].settings == {"tagline": "From the template"}
        assert rows["footer"].enabled is True

    def test_template_footer_does_not_overwrite_merchant_footer(self, author, merchant):
        store = make_store(merchant, with_sections=True)
        footer = sections_by_type(store)["footer"]
        footer.settings = {"tagline": "Ours"}
        footer.save(update_fields=["settings"])

        template = make_template(
            author,
            sections=[
                {"type": "hero", "order": 10, "settings": {}},
                {"type": "catalog", "order": 20, "settings": {}},
                {"type": "footer", "order": 99, "settings": {"tagline": "Theirs"}},
            ],
        )
        response = apply(store, template)
        assert response.status_code == 200
        footer.refresh_from_db()
        assert footer.settings == {"tagline": "Ours"}
        assert footer.enabled is True

    def test_empty_existing_footer_receives_template_footer_copy(self, author, merchant):
        store = make_store(merchant, with_sections=True)
        footer = sections_by_type(store)["footer"]
        footer.settings = {}
        footer.save(update_fields=["settings"])

        template = make_template(
            author,
            sections=[
                {"type": "catalog", "order": 10, "settings": {}},
                {"type": "footer", "order": 99, "settings": {"tagline": "Seeded"}},
            ],
        )
        response = apply(store, template)
        assert response.status_code == 200
        footer.refresh_from_db()
        assert footer.settings == {"tagline": "Seeded"}


# ── Config handling ──────────────────────────────────────────────────────────


@pytest.mark.django_db
class TestConfig:
    def test_seeds_category_base_config_only_when_store_has_none(self, author, merchant):
        store = make_store(merchant, business_type="fashion")
        base = get_base_config("fashion")
        # Template overrides a subset; everything else comes from the category.
        template = make_template(author, config={"primary_color": "#112233"})
        response = apply(store, template)
        assert response.status_code == 200
        config = StorefrontConfig.objects.get(store=store)
        assert config.primary_color == "#112233"
        assert config.secondary_color == base["secondary_color"]
        assert config.font == base["font"]
        assert config.heading_font == base["heading_font"]
        assert config.layout == base["layout"]

    def test_existing_config_keeps_fields_the_template_does_not_set(self, author, merchant):
        store = make_store(merchant, with_config=True)
        template = make_template(
            author,
            config={"primary_color": "#112233", "button_style": "pill"},
        )
        response = apply(store, template)
        assert response.status_code == 200
        config = StorefrontConfig.objects.get(store=store)
        assert config.primary_color == "#112233"
        assert config.button_style == "pill"
        # Untouched merchant fields survive.
        assert config.secondary_color == "#abcdef"
        assert config.layout == "classic"

    def test_invalid_config_values_are_ignored_not_written(self, author, merchant):
        store = make_store(merchant, with_config=True)
        template = make_template(
            author,
            config={
                "primary_color": "not-a-colour",
                "layout": "popup",
                "font": "Comic Sans",
                "navigation": "oops",
                "secondary_color": "#00ff00",
                "heading_font": "Poppins",
            },
        )
        response = apply(store, template)
        assert response.status_code == 200, response.data
        config = StorefrontConfig.objects.get(store=store)
        assert config.primary_color == "#000000"
        assert config.layout == "classic"
        assert config.font == "Inter"
        assert config.secondary_color == "#00ff00"
        assert config.heading_font == "Poppins"

    def test_config_json_fields_are_copied_as_dicts(self, author, merchant):
        store = make_store(merchant)
        template = make_template(
            author,
            config={
                "announcement_bar": {"text": "Free delivery", "enabled": True},
            },
        )
        response = apply(store, template)
        assert response.status_code == 200
        config = StorefrontConfig.objects.get(store=store)
        assert config.announcement_bar == {"text": "Free delivery", "enabled": True}


# ── Publishing snapshot & public storefront ──────────────────────────────────


@pytest.mark.django_db
class TestPublishAndPublicReflection:
    def test_published_store_snapshot_moves_with_the_template(self, author, merchant):
        store = make_store(
            merchant, status=Store.Status.PUBLISHED, with_config=True, with_sections=True
        )
        config = StorefrontConfig.objects.get(store=store)
        config.published_config = config.to_dict()
        config.save(update_fields=["published_config"])
        for section in StorefrontSection.objects.filter(store=store):
            section.published_settings = section.settings
        StorefrontSection.objects.bulk_update(
            StorefrontSection.objects.filter(store=store), ["published_settings"]
        )

        # A section the template omits starts enabled; its published snapshot
        # must reflect the disable as well as the new hero copy. Empty the
        # stock hero so the template's copy is the change being snapshotted.
        hero = StorefrontSection.objects.get(store=store, type=SectionType.HERO)
        hero.settings = {}
        hero.save(update_fields=["settings"])
        newsletter, _ = StorefrontSection.objects.get_or_create(
            store=store,
            type=SectionType.NEWSLETTER,
            defaults={"order": 60, "enabled": True, "settings": {"title": "Old"}},
        )
        # Ensure the omitted section carries distinct copy to snapshot, even
        # when the preset already supplied the row.
        newsletter.settings = {"title": "Old"}
        newsletter.enabled = True
        newsletter.save(update_fields=["settings", "enabled"])

        template = make_template(author)
        response = apply(store, template)
        assert response.status_code == 200
        assert response.data["published"] is True

        config.refresh_from_db()
        assert config.published_config["primary_color"] == "#112233"
        assert config.published_config["layout"] == "editorial"
        assert config.published_at is not None

        rows = sections_by_type(store)
        assert rows["hero"].published_settings == rows["hero"].settings
        assert rows["hero"].published_settings["title"] == "Template hero"
        newsletter.refresh_from_db()
        assert newsletter.enabled is False
        assert newsletter.published_settings == {"title": "Old"}

    def test_draft_store_does_not_write_published_snapshots(self, author, merchant):
        store = make_store(merchant, status=Store.Status.DRAFT, with_config=True)
        template = make_template(author)
        response = apply(store, template)
        assert response.status_code == 200
        assert response.data["published"] is False
        config = StorefrontConfig.objects.get(store=store)
        assert config.published_config is None
        assert config.published_at is None
        assert all(
            row.published_settings is None
            for row in StorefrontSection.objects.filter(store=store)
        )

    def test_public_storefront_shows_the_applied_template_after_cache_warm(
        self, author, merchant
    ):
        store = make_store(
            merchant, status=Store.Status.PUBLISHED, with_config=True, with_sections=True
        )
        template = make_template(author)
        anon = APIClient()
        domain = f"{store.slug}.koraa.cm"

        # Warm the cached payload with the old look.
        before = anon.get("/api/v1/public/storefront/by-domain/", {"domain": domain})
        assert before.status_code == 200, before.data
        assert before.data["config"]["primary_color"] == "#000000"
        assert before.data["config"]["layout"] == "classic"

        response = apply(store, template)
        assert response.status_code == 200

        after = anon.get("/api/v1/public/storefront/by-domain/", {"domain": domain})
        assert after.status_code == 200
        assert after.data["config"]["primary_color"] == "#112233"
        assert after.data["config"]["layout"] == "editorial"
        section_types = [s["type"] for s in after.data["sections"]]
        assert "hero" in section_types and "catalog" in section_types
        hero = next(s for s in after.data["sections"] if s["type"] == "hero")
        # The store's stock hero existed with copy from create_default_sections,
        # so the merchant's original copy is preserved on the live shop.
        assert hero["settings"]["title"]

        public_config = anon.get(f"/api/v1/public/storefront/{store.slug}/config/")
        assert public_config.status_code == 200
        assert public_config.data["primary_color"] == "#112233"
        assert public_config.data["layout"] == "editorial"

        public_sections = anon.get(f"/api/v1/public/storefront/{store.slug}/sections/")
        assert public_sections.status_code == 200
        assert "catalog" in [s["type"] for s in public_sections.data]

    def test_public_storefront_uses_template_copy_on_fresh_store(self, author, merchant):
        store = make_store(merchant, status=Store.Status.PUBLISHED)
        template = make_template(author)
        anon = APIClient()
        domain = f"{store.slug}.koraa.cm"

        response = apply(store, template)
        assert response.status_code == 200

        payload = anon.get("/api/v1/public/storefront/by-domain/", {"domain": domain})
        assert payload.status_code == 200
        hero = next(s for s in payload.data["sections"] if s["type"] == "hero")
        assert hero["settings"]["title"] == "Template hero"
        assert payload.data["config"]["primary_color"] == "#112233"

    def test_preview_endpoint_returns_applied_draft_for_owner_only(self, author, merchant):
        store = make_store(merchant)
        template = make_template(author)
        response = apply(store, template)
        assert response.status_code == 200
        preview_url = f"/api/v1/public/storefront/preview/{store.id}/"

        anon = APIClient().get(preview_url)
        assert anon.status_code == 401

        owner = client_for(merchant).get(preview_url)
        assert owner.status_code == 200
        assert owner.data["config"]["primary_color"] == "#112233"
        hero = next(s for s in owner.data["sections"] if s["type"] == "hero")
        assert hero["settings"]["title"] == "Template hero"
        # Storefront URL in the apply response points at the public subdomain.
        assert response.data["storefront_url"] == store.storefront_url


# ── Installations bookkeeping ────────────────────────────────────────────────


@pytest.mark.django_db
class TestInstallations:
    def test_switching_templates_moves_the_installation_counter(self, author, merchant):
        store = make_store(merchant)
        first = make_template(author, slug="first", name="First", installations=3)
        second = make_template(author, slug="second", name="Second", installations=0)

        assert apply(store, first).status_code == 200
        first.refresh_from_db()
        second.refresh_from_db()
        store.refresh_from_db()
        assert first.installations == 4
        assert second.installations == 0
        assert store.template_applied_id == first.id

        assert apply(store, second).status_code == 200
        first.refresh_from_db()
        second.refresh_from_db()
        assert first.installations == 3
        assert second.installations == 1
        store.refresh_from_db()
        assert store.template_applied_id == second.id

        # Re-applying the same template is not a new installation.
        assert apply(store, second).status_code == 200
        first.refresh_from_db()
        second.refresh_from_db()
        assert first.installations == 3
        assert second.installations == 1

    def test_old_template_installations_never_go_negative(self, author, merchant):
        store = make_store(merchant)
        stale = make_template(author, slug="stale", name="Stale", installations=0)
        store.template_applied = stale
        store.save(update_fields=["template_applied"])
        fresh = make_template(author, slug="fresh", name="Fresh", installations=0)

        assert apply(store, fresh).status_code == 200
        stale.refresh_from_db()
        fresh.refresh_from_db()
        assert stale.installations == 0
        assert fresh.installations == 1


# ── Purchase gating ──────────────────────────────────────────────────────────


@pytest.mark.django_db
class TestPaidTemplateGate:
    def test_paid_template_requires_a_purchase(self, author, buyer):
        store = make_store(buyer)
        template = make_template(
            author,
            slug="premium",
            name="Premium",
            is_free=False,
            price=Decimal("5000.00"),
        )
        response = apply(store, template)
        assert response.status_code == 402
        assert response.data["price"] == "5000.00"
        assert response.data["currency"] == "XAF"
        assert response.data["template_id"] == str(template.id)
        assert response.data["template_name"] == "Premium"
        assert response.data["template_slug"] == "premium"
        assert "purchase" in response.data["detail"].lower()

        assert not StorefrontConfig.objects.filter(store=store).exists()
        assert not StorefrontSection.objects.filter(store=store).exists()
        store.refresh_from_db()
        assert store.template_applied_id is None
        assert not TemplatePurchase.objects.filter(template=template, user=buyer).exists()

    def test_pending_purchase_reports_purchase_id_and_status(self, author, buyer):
        store = make_store(buyer)
        template = make_template(
            author, slug="premium", name="Premium",
            is_free=False, price=Decimal("5000.00"),
        )
        purchase = TemplatePurchase.objects.create(
            template=template,
            user=buyer,
            amount_paid=5000,
            currency="XAF",
            status=TemplatePurchase.Status.PENDING,
        )
        response = apply(store, template)
        assert response.status_code == 402
        assert response.data["purchase_id"] == str(purchase.id)
        assert response.data["purchase_status"] == "pending"
        assert "pending" in response.data["detail"].lower()

    def test_failed_purchase_does_not_report_a_pending_id(self, author, buyer):
        store = make_store(buyer)
        template = make_template(
            author, slug="premium", name="Premium",
            is_free=False, price=Decimal("5000.00"),
        )
        TemplatePurchase.objects.create(
            template=template,
            user=buyer,
            amount_paid=5000,
            currency="XAF",
            status=TemplatePurchase.Status.FAILED,
        )
        response = apply(store, template)
        assert response.status_code == 402
        assert "purchase_id" not in response.data

    def test_completed_purchase_allows_apply(self, author, buyer):
        store = make_store(buyer)
        template = make_template(
            author, slug="premium", name="Premium",
            is_free=False, price=Decimal("5000.00"),
        )
        TemplatePurchase.objects.create(
            template=template,
            user=buyer,
            store=store,
            amount_paid=5000,
            currency="XAF",
            status=TemplatePurchase.Status.COMPLETED,
        )
        response = apply(store, template)
        assert response.status_code == 200, response.data
        assert StorefrontConfig.objects.get(store=store).primary_color == "#112233"
        template.refresh_from_db()
        assert template.installations == 1

    def test_author_can_apply_own_paid_template_without_purchase(self, author):
        store = make_store(author)
        template = make_template(
            author, slug="premium", name="Premium",
            is_free=False, price=Decimal("5000.00"),
        )
        response = apply(store, template, user=author)
        assert response.status_code == 200
        assert not TemplatePurchase.objects.filter(template=template, user=author).exists()

    def test_staff_can_apply_paid_template_without_purchase(self, author, buyer, staff):
        store = make_store(buyer)
        template = make_template(
            author, slug="premium", name="Premium",
            is_free=False, price=Decimal("5000.00"),
        )
        response = apply(store, template, user=staff)
        assert response.status_code == 200
        assert not TemplatePurchase.objects.filter(template=template, user=staff).exists()


# ── Safety & approval gates ──────────────────────────────────────────────────


@pytest.mark.django_db
class TestScanAndApprovalGates:
    @pytest.mark.parametrize(
        "scan_status",
        [Template.ScanStatus.REJECTED, Template.ScanStatus.PENDING],
    )
    def test_non_clean_template_cannot_be_applied_even_by_author(
        self, author, merchant, scan_status
    ):
        store = make_store(author)
        template = make_template(
            author,
            scan_status=scan_status,
            status=Template.Status.APPROVED,
        )
        response = apply(store, template, user=author)
        assert response.status_code == 400
        assert response.data["scan_status"] == scan_status
        assert "scan" in response.data["detail"].lower()
        assert not StorefrontConfig.objects.filter(store=store).exists()
        store.refresh_from_db()
        assert store.template_applied_id is None

    def test_staff_cannot_apply_rejected_template(self, author, merchant, staff):
        store = make_store(merchant)
        template = make_template(
            author, scan_status=Template.ScanStatus.REJECTED
        )
        response = apply(store, template, user=staff)
        assert response.status_code == 400
        assert response.data["scan_status"] == "rejected"

    @pytest.mark.parametrize(
        "template_status",
        [Template.Status.PENDING_REVIEW, Template.Status.DRAFT],
    )
    def test_unapproved_template_is_hidden_from_non_authors(
        self, author, buyer, template_status
    ):
        store = make_store(buyer)
        template = make_template(author, status=template_status)
        response = apply(store, template)
        assert response.status_code == 404

    def test_author_can_apply_their_own_unapproved_clean_template(self, author):
        store = make_store(author)
        template = make_template(
            author, status=Template.Status.PENDING_REVIEW
        )
        response = apply(store, template, user=author)
        assert response.status_code == 200, response.data
        store.refresh_from_db()
        assert store.template_applied_id == template.id

    def test_staff_can_apply_unapproved_clean_template_to_any_store(
        self, author, buyer, staff
    ):
        store = make_store(buyer)
        template = make_template(
            author, status=Template.Status.PENDING_REVIEW
        )
        response = apply(store, template, user=staff)
        assert response.status_code == 200, response.data


# ── Access & validation ──────────────────────────────────────────────────────


@pytest.mark.django_db
class TestAccessAndValidation:
    def test_stranger_cannot_apply_to_someone_elses_store(self, author, buyer):
        store = make_store(buyer)
        template = make_template(author)
        stranger = make_user("stranger@koraa.test")
        response = apply(store, template, user=stranger)
        assert response.status_code == 404
        assert not StorefrontConfig.objects.filter(store=store).exists()

    def test_accepted_teammate_can_apply_to_shared_store(self, author, merchant):
        store = make_store(merchant)
        teammate = make_user("teammate@koraa.test")
        MerchantStaff.objects.create(
            merchant=store.merchant,
            store=store,
            user=teammate,
            role=MerchantStaff.Role.MANAGER,
            status=MerchantStaff.Status.ACCEPTED,
        )
        template = make_template(author)
        response = apply(store, template, user=teammate)
        assert response.status_code == 200, response.data
        assert StorefrontConfig.objects.get(store=store).primary_color == "#112233"

    def test_pending_teammate_invite_grants_no_access(self, author, merchant):
        store = make_store(merchant)
        invitee = make_user("invitee@koraa.test")
        MerchantStaff.objects.create(
            merchant=store.merchant,
            store=store,
            user=invitee,
            role=MerchantStaff.Role.MANAGER,
            status=MerchantStaff.Status.PENDING,
        )
        template = make_template(author)
        response = apply(store, template, user=invitee)
        assert response.status_code == 404

    def test_requires_authentication(self, author, merchant):
        store = make_store(merchant)
        template = make_template(author)
        response = APIClient().post(
            apply_url(store), {"template_id": str(template.id)}, format="json"
        )
        assert response.status_code == 401

    def test_missing_template_id_is_a_400(self, merchant):
        store = make_store(merchant)
        response = apply(store, None, data={})
        assert response.status_code == 400
        assert "template_id" in response.data["detail"]

    def test_malformed_template_id_is_a_400(self, merchant):
        store = make_store(merchant)
        response = apply(store, None, data={"template_id": "not-a-uuid"})
        assert response.status_code == 400
        assert "invalid template id" in response.data["detail"].lower()

    def test_unknown_template_id_is_a_404(self, merchant):
        store = make_store(merchant)
        response = apply(
            store, None,
            data={"template_id": "00000000-0000-0000-0000-000000000000"},
        )
        assert response.status_code == 404

    def test_unknown_store_is_a_404(self, author, merchant):
        template = make_template(author)
        client = client_for(merchant)
        response = client.post(
            "/api/v1/stores/00000000-0000-0000-0000-000000000000/apply-template/",
            {"template_id": str(template.id)},
            format="json",
        )
        assert response.status_code == 404
