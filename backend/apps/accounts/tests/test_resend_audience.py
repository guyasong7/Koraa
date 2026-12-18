"""Resend audience sync — new signups and backfill.

Resend's audience contacts endpoint is idempotent per email, so duplicates are
fine. Every path here fails open: a network error must never block signup or
break an unrelated test.
"""

import pytest
from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework.test import APIClient

from apps.accounts import resend_audience

User = get_user_model()

AUDIENCE = "aud-123"
KEY = "re_test_key"


class FakeResponse:
    def __init__(self, status_code=201, text='{"id":"contact-1"}'):
        self.status_code = status_code
        self.text = text


@pytest.fixture
def resend_settings(settings):
    settings.RESEND_AUDIENCE_ID = AUDIENCE
    settings.RESEND_API_KEY = KEY
    return settings


@pytest.mark.django_db
class TestResendAudienceSync:
    def test_new_signup_is_added_to_audience(self, resend_settings, monkeypatch):
        calls = []

        def fake_post(url, **kwargs):
            calls.append((url, kwargs))
            return FakeResponse(201)

        monkeypatch.setattr(resend_audience.requests, "post", fake_post)

        response = APIClient().post(
            "/api/v1/auth/register/",
            {
                "email": "ada@koraa.test",
                "full_name": "Ada Lovelace",
                "phone": "+237600000000",
                "password": "Koraa@2024!",
                "password_confirm": "Koraa@2024!",
            },
            format="json",
        )

        assert response.status_code == 201
        assert len(calls) == 1
        url, kwargs = calls[0]
        assert url == f"https://api.resend.com/audiences/{AUDIENCE}/contacts"
        assert kwargs["headers"]["Authorization"] == f"Bearer {KEY}"
        assert kwargs["json"] == {
            "email": "ada@koraa.test",
            "first_name": "Ada",
            "last_name": "Lovelace",
            "unsubscribed": False,
        }

    def test_signal_only_fires_on_creation(self, resend_settings, monkeypatch):
        calls = []
        monkeypatch.setattr(
            resend_audience.requests,
            "post",
            lambda *a, **kw: calls.append((a, kw)) or FakeResponse(201),
        )

        user = User.objects.create_user(
            email="once@koraa.test", full_name="Once Only", password="Koraa@2024!"
        )
        user.full_name = "Updated Name"
        user.save(update_fields=["full_name"])

        assert len(calls) == 1

    def test_staff_accounts_are_not_synced(self, resend_settings, monkeypatch):
        calls = []
        monkeypatch.setattr(
            resend_audience.requests,
            "post",
            lambda *a, **kw: calls.append((a, kw)) or FakeResponse(201),
        )

        User.objects.create_user(
            email="admin@koraa.test",
            full_name="Admin",
            password="Koraa@2024!",
            is_staff=True,
        )

        assert calls == []

    def test_missing_audience_config_skips_request(self, settings, monkeypatch):
        settings.RESEND_AUDIENCE_ID = ""
        settings.RESEND_API_KEY = KEY
        calls = []
        monkeypatch.setattr(
            resend_audience.requests,
            "post",
            lambda *a, **kw: calls.append((a, kw)) or FakeResponse(201),
        )

        assert resend_audience.add_contact("ada@koraa.test", "Ada Lovelace") is False
        assert calls == []

    def test_api_key_falls_back_to_resend_smtp_password(self, settings, monkeypatch):
        settings.RESEND_AUDIENCE_ID = AUDIENCE
        settings.RESEND_API_KEY = ""
        settings.EMAIL_HOST = "smtp.resend.com"
        settings.EMAIL_HOST_PASSWORD = "re_smtp_key"
        calls = []
        monkeypatch.setattr(
            resend_audience.requests,
            "post",
            lambda url, **kw: calls.append(kw) or FakeResponse(201),
        )

        assert resend_audience.add_contact("ada@koraa.test", "Ada Lovelace") is True
        assert calls[0]["headers"]["Authorization"] == "Bearer re_smtp_key"

    def test_http_error_returns_false(self, resend_settings, monkeypatch):
        monkeypatch.setattr(
            resend_audience.requests,
            "post",
            lambda *a, **kw: FakeResponse(500, "oops"),
        )

        assert resend_audience.add_contact("ada@koraa.test") is False

    def test_network_error_does_not_raise(self, resend_settings, monkeypatch):
        def boom(*args, **kwargs):
            raise resend_audience.requests.ConnectionError("offline")

        monkeypatch.setattr(resend_audience.requests, "post", boom)

        assert resend_audience.add_contact("ada@koraa.test") is False
