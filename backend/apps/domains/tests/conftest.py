"""Shared pytest fixtures for the domain reselling tests.

Camoo is faked at ``camoo._request`` — the single HTTP seam the client
documents — so tests exercise real payload encoding, auth caching, error
classification and business logic without touching the network. Fapshi is
patched at its module functions the same way the existing payment tests do.
"""

from __future__ import annotations

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.domains import camoo

from .helpers import FakeCamoo, make_user


@pytest.fixture(autouse=True)
def domain_settings(settings):
    """Deterministic reseller configuration and a clean token/status cache."""
    settings.CAMOO_HOSTING_EMAIL = "reseller@koraa.test"
    settings.CAMOO_HOSTING_PASSWORD = "test-password"
    settings.CAMOO_HOSTING_API_SECRET = ""
    settings.CAMOO_HOSTING_API_URL = "https://api.camoo.test/v1"
    settings.CAMOO_HOSTING_TIMEOUT = 5
    settings.CAMOO_HOSTING_DEFAULT_NAMESERVERS = "ns1.camoogroup.com,ns2.camoogroup.com"
    settings.CAMOO_HOSTING_DEFAULT_TLDS = "cm,com,net"
    settings.CAMOO_HOSTING_MARKUP_PERCENT = 20
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def camoo_fake(monkeypatch):
    fake = FakeCamoo()
    monkeypatch.setattr(camoo, "_request", fake._request)
    return fake


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def user(db):
    return make_user()


@pytest.fixture
def other_user(db):
    return make_user("other@koraa.test", full_name="Other User")


@pytest.fixture
def staff_user(db):
    return make_user("staff@koraa.test", full_name="Staff User", is_staff=True)


@pytest.fixture
def auth_client(api_client, user):
    api_client.force_authenticate(user=user)
    return api_client
