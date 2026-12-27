"""Storefront SEO payload and site-settings declarations."""

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.merchants.models import Merchant
from apps.storefront.models import StorefrontConfig
from apps.stores import site_settings
from apps.stores.models import Store

User = get_user_model()
PASSWORD = "Koraa@2024!"


def make_store(slug, **extra):
    user = User.objects.create_user(
        email=f"{slug}@koraa.test",
        full_name="SEO Tester",
        password=PASSWORD,
    )
    merchant = Merchant.objects.create(
        user=user,
        business_name="SEO Shop",
        business_type="retail",
        country="CM",
    )
    store = Store.objects.create(
        merchant=merchant,
        name="SEO Shop",
        slug=slug,
        currency="XAF",
        status=Store.Status.PUBLISHED,
        **extra,
    )
    StorefrontConfig.objects.create(store=store)
    return store


@pytest.mark.django_db
class TestStorefrontSeoPayload:
    def test_public_config_exposes_timestamps_for_sitemap_lastmod(self):
        store = make_store("seo-config")
        config = store.storefront_config
        config.published_at = timezone.now()
        config.save(update_fields=["published_at"])

        response = APIClient().get(
            f"/api/v1/public/storefront/{store.slug}/config/"
        )

        assert response.status_code == 200, response.data
        assert response.data["updated_at"]
        assert response.data["published_at"]

    def test_storefront_url_falls_back_to_slug_host(self):
        store = make_store("seo-url")
        response = APIClient().get(
            "/api/v1/public/storefront/by-domain/",
            {"domain": "seo-url.koraa.cm"},
        )

        assert response.status_code == 200, response.data
        assert response.data["store"]["storefront_url"] == store.storefront_url
        assert response.data["store"]["storefront_url"].endswith("/seo-url.localhost:3000")

    def test_storefront_url_prefers_verified_custom_domain(self):
        store = make_store(
            "seo-custom",
            custom_domain="shop.seo.test",
            domain_verified=True,
        )
        response = APIClient().get(
            "/api/v1/public/storefront/by-domain/",
            {"domain": "seo-custom.koraa.cm"},
        )

        assert response.status_code == 200, response.data
        assert response.data["store"]["storefront_url"] == "https://shop.seo.test"

    def test_unverified_custom_domain_does_not_change_storefront_url(self):
        store = make_store(
            "seo-unverified",
            custom_domain="pending.seo.test",
            domain_verified=False,
        )
        response = APIClient().get(
            "/api/v1/public/storefront/by-domain/",
            {"domain": "seo-unverified.koraa.cm"},
        )

        assert response.status_code == 200, response.data
        assert response.data["store"]["storefront_url"] == store.storefront_url
        assert "pending.seo.test" not in response.data["store"]["storefront_url"]


class TestSearchEngineVerificationSettings:
    def test_panel_exposes_google_and_bing_verification_fields(self):
        panel = next(
            p for p in site_settings.catalogue() if p["key"] == "search_engines"
        )
        assert [f["key"] for f in panel["fields"]] == [
            "google_site_verification",
            "bing_site_verification",
        ]

    def test_values_are_trimmed_and_public_defaults_are_blank(self):
        cleaned = site_settings.validate_patch(
            {
                "google_site_verification": "  google-token  ",
                "bing_site_verification": "bing-token",
            }
        )
        assert cleaned == {
            "google_site_verification": "google-token",
            "bing_site_verification": "bing-token",
        }

        store = Store(name="SEO Shop", slug="seo-defaults", site_settings={})
        public = site_settings.public(store)
        assert public["google_site_verification"] == ""
        assert public["bing_site_verification"] == ""
