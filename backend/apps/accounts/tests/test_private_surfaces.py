"""Private operator surfaces: API schema/docs and launch stats.

The docs/schema routes must look like unknown URLs (404) to anyone but the
owner — anonymous visitors, merchants, non-owner staff, inactive accounts and
callers presenting a bad token. The stats API must refuse everyone except an
authenticated active owner/admin and must never leak another merchant's data.
"""

from __future__ import annotations

import pytest
from django.contrib.auth import get_user_model
from django.test import Client, override_settings
from rest_framework.test import APIClient

User = get_user_model()
PASSWORD = "Koraa@2024!"


def _user(email: str, **extra):
    return User.objects.create_user(
        email=email,
        full_name=email.split("@")[0].title(),
        password=PASSWORD,
        **extra,
    )


@pytest.fixture
def owner(db):
    return _user("owner@koraa.test", is_staff=True)


@pytest.fixture
def admin_role(db):
    return _user("admin-role@koraa.test", role=User.Role.ADMIN)


@pytest.fixture
def merchant(db):
    return _user("merchant@koraa.test")


@pytest.fixture
def staff(db):
    return _user("staff@koraa.test", is_staff=True)


def _client(user=None):
    client = APIClient()
    if user is not None:
        client.force_authenticate(user=user)
    return client


DOCS_URLS = ("/api/schema/", "/api/docs/", "/api/redoc/")
STATS_URLS = ("/api/v1/stats/live/", "/api/v1/stats/storefronts/")


@pytest.mark.django_db
class TestDocsAndSchemaAreOwnerOnly:
    @pytest.mark.parametrize("url", DOCS_URLS)
    def test_anonymous_gets_404(self, url):
        assert _client().get(url).status_code == 404

    @pytest.mark.parametrize("url", DOCS_URLS)
    def test_merchant_gets_404(self, merchant, url):
        assert _client(merchant).get(url).status_code == 404

    @pytest.mark.parametrize("url", DOCS_URLS)
    def test_invalid_bearer_token_gets_404(self, url):
        client = APIClient()
        response = client.get(url, HTTP_AUTHORIZATION="Bearer not-a-real-token")
        assert response.status_code == 404

    @pytest.mark.parametrize("url", DOCS_URLS)
    def test_owner_gets_200(self, owner, url):
        assert _client(owner).get(url).status_code == 200

    @pytest.mark.parametrize("url", DOCS_URLS)
    def test_admin_role_gets_200(self, admin_role, url):
        assert _client(admin_role).get(url).status_code == 200

    def test_django_admin_session_owner_can_open_docs(self, owner):
        web = Client()
        web.force_login(owner)
        assert web.get("/api/docs/").status_code == 200

    def test_inactive_owner_is_refused(self, owner):
        owner.is_active = False
        owner.save(update_fields=["is_active"])
        assert _client(owner).get("/api/schema/").status_code == 404

    @override_settings(API_DOCS_ALLOWED_EMAILS=["owner@koraa.test"])
    def test_allowlist_narrows_access(self, owner, staff, merchant):
        assert _client(owner).get("/api/schema/").status_code == 200
        assert _client(staff).get("/api/schema/").status_code == 404
        assert _client(merchant).get("/api/schema/").status_code == 404

    def test_schema_includes_private_routes_for_owner(self, owner):
        response = _client(owner).get("/api/schema/", HTTP_ACCEPT="application/json")
        assert response.status_code == 200
        schema = response.json()
        assert "/api/v1/domains/" in schema.get("paths", {})

    def test_anonymous_docs_response_does_not_leak_schema(self):
        response = _client().get("/api/schema/", HTTP_ACCEPT="application/json")
        assert response.status_code == 404
        assert b"/api/v1/" not in response.content


@pytest.mark.django_db
class TestStatsAreOwnerOnly:
    @pytest.mark.parametrize("url", STATS_URLS)
    def test_anonymous_is_refused(self, url):
        response = _client().get(url)
        assert response.status_code in (401, 403)

    @pytest.mark.parametrize("url", STATS_URLS)
    def test_merchant_is_refused(self, merchant, url):
        response = _client(merchant).get(url)
        assert response.status_code == 403

    @pytest.mark.parametrize("url", STATS_URLS)
    def test_owner_gets_200(self, owner, url):
        response = _client(owner).get(url)
        assert response.status_code == 200

    @pytest.mark.parametrize("url", STATS_URLS)
    def test_admin_role_gets_200(self, admin_role, url):
        response = _client(admin_role).get(url)
        assert response.status_code == 200

    def test_live_stats_shape(self, owner):
        response = _client(owner).get("/api/v1/stats/live/")
        assert response.status_code == 200
        body = response.json()
        assert set(body) >= {"timestamp", "users", "storefronts", "paid_users"}

    def test_storefront_limit_is_clamped(self, owner):
        response = _client(owner).get("/api/v1/stats/storefronts/?limit=999999")
        assert response.status_code == 200
        assert response.json() == {"storefronts": []}

    def test_storefront_bad_limit_falls_back(self, owner):
        response = _client(owner).get("/api/v1/stats/storefronts/?limit=abc")
        assert response.status_code == 200
        assert response.json() == {"storefronts": []}

    def test_storefront_rows_expose_slug_and_url(self, owner):
        from apps.merchants.models import Merchant
        from apps.stores.models import Store

        merchant_user = _user("stats-shop@koraa.test")
        merchant = Merchant.objects.create(
            user=merchant_user, business_name="Stats Biz", country="CM"
        )
        store = Store.objects.create(
            merchant=merchant, name="Stats Shop", slug="stats-shop", currency="XAF"
        )
        response = _client(owner).get("/api/v1/stats/storefronts/")
        assert response.status_code == 200
        rows = response.json()["storefronts"]
        assert len(rows) == 1
        assert rows[0]["name"] == "Stats Shop"
        assert rows[0]["subdomain"] == "stats-shop"
        assert rows[0]["url"] == store.storefront_url
        assert rows[0]["merchant"] == "Stats Biz"
