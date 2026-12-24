"""Meta Graph API protocol, encoding and payload tests."""

from __future__ import annotations

import base64
import json
from datetime import timedelta
from decimal import Decimal
from types import SimpleNamespace

import pytest
import requests
from django.utils import timezone

from apps.ads import meta
from apps.ads.models import MetaIntegrationLog

pytestmark = pytest.mark.django_db


class FakeResponse:
    def __init__(self, status_code: int = 200, body=None, *, text: str | None = None):
        self.status_code = status_code
        self._body = body
        self.content = b"x" if body is not None else (text or "").encode()
        self.text = text if text is not None else (json.dumps(body) if body is not None else "")

    def json(self):
        if self._body is None:
            raise ValueError("not json")
        return self._body


def test_currency_offsets_and_minor_units():
    assert meta.currency_offset("XAF") == 100
    assert meta.currency_offset("xaf") == 100
    assert meta.currency_offset("USD") == 100
    assert meta.currency_offset("JPY") == 1
    for code in meta.ZERO_DECIMAL_CURRENCIES:
        assert meta.currency_offset(code) == 1

    assert meta.to_minor_units("5000", "XAF") == 500000
    assert meta.to_minor_units(Decimal("12.34"), "USD") == 1234
    assert meta.to_minor_units("5000", "JPY") == 5000
    assert meta.to_minor_units("10.5", "JPY") == 11
    with pytest.raises(ValueError):
        meta.to_minor_units("not-a-number", "XAF")


def test_insights_spend_is_decimal_currency_not_minor_units():
    assert meta.from_insights_spend("1234.50") == Decimal("1234.50")
    assert meta.from_insights_spend("5000") == Decimal("5000.00")
    assert meta.from_insights_spend(None) == Decimal("0.00")
    assert meta.from_insights_spend("-3") == Decimal("0.00")
    assert meta.from_insights_spend("garbage") == Decimal("0.00")


def test_encode_form_encodes_nested_json_and_lowercase_booleans():
    encoded = meta._encode_form(
        {
            "name": "Koraa ad",
            "status": "PAUSED",
            "special_ad_categories": [],
            "targeting": {"age_min": 18, "geo_locations": {"countries": ["CM"]}},
            "is_active": True,
            "is_archived": False,
            "lifetime_budget": 500000,
            "skipped": None,
        }
    )
    assert encoded == {
        "name": "Koraa ad",
        "status": "PAUSED",
        "special_ad_categories": "[]",
        "targeting": '{"age_min":18,"geo_locations":{"countries":["CM"]}}',
        "is_active": "true",
        "is_archived": "false",
        "lifetime_budget": "500000",
    }


def test_sanitize_message_removes_tokens_and_bearers():
    raw = (
        "Bad token EAAabcdefghijklmnopqrstuvwxyz access_token=secret123 "
        "Authorization: Bearer abc.def.ghi"
    )
    cleaned = meta._sanitize_message(raw)
    assert "EAAabcdefghijklmnopqrstuvwxyz" not in cleaned
    assert "secret123" not in cleaned
    assert "abc.def.ghi" not in cleaned
    assert "[redacted" in cleaned


def test_create_campaign_uses_form_encoding_and_bearer_header(meta_config, monkeypatch):
    config, _ = meta_config
    captured = {}

    def fake_request(method, url, **kwargs):
        captured.update({"method": method, "url": url, **kwargs})
        return FakeResponse(200, {"id": "meta_campaign_42"})

    monkeypatch.setattr(requests, "request", fake_request)
    client = meta.MetaGraphClient(config)
    result = client.create_campaign(
        "act_1150852111057702",
        meta.build_campaign_payload(SimpleNamespace(name="My Campaign")),
    )

    assert result == "meta_campaign_42"
    assert captured["method"] == "POST"
    assert captured["url"] == "https://graph.facebook.com/v27.0/act_1150852111057702/campaigns"
    assert "access_token" not in captured["url"]
    assert "EAAB_fake_token" not in captured["url"]
    assert captured["headers"]["Authorization"] == "Bearer EAAB_fake_token_for_tests_1234567890"
    assert "json" not in captured
    data = captured["data"]
    assert data["objective"] == "OUTCOME_TRAFFIC"
    assert data["status"] == "PAUSED"
    assert data["special_ad_categories"] == "[]"
    assert data["buying_type"] == "AUCTION"

    log = MetaIntegrationLog.objects.get(action="create_campaign")
    assert log.ok is True
    assert log.status_code == 200
    assert log.endpoint == "/v27.0/act_1150852111057702/campaigns"
    assert "EAAB_fake_token" not in log.error_message


@pytest.mark.parametrize(
    "status_code,error,expected_exc",
    [
        (400, {"code": 190, "error_subcode": 463, "message": "Session expired"}, meta.MetaAuthError),
        (403, {"code": 10, "message": "Permission denied"}, meta.MetaPermissionError),
        (400, {"code": 270, "message": "Need permission"}, meta.MetaPermissionError),
        (400, {"code": 272, "message": "Need permission"}, meta.MetaPermissionError),
        (429, {"code": 4, "message": "Rate limit"}, meta.MetaRateLimitError),
        (500, {"code": 1, "message": "Temporary failure"}, meta.MetaUnavailable),
        (400, {"code": 100, "message": "Invalid parameter"}, meta.MetaValidationError),
    ],
)
def test_meta_error_classification(meta_config, monkeypatch, status_code, error, expected_exc):
    config, _ = meta_config
    monkeypatch.setattr(
        requests,
        "request",
        lambda *args, **kwargs: FakeResponse(status_code, {"error": error}),
    )
    client = meta.MetaGraphClient(config)
    with pytest.raises(expected_exc) as exc_info:
        client.create_campaign("act_1", {"name": "x"})
    assert exc_info.value.code == str(error["code"])

    config.refresh_from_db()
    if isinstance(exc_info.value, meta.MetaAuthError):
        assert config.is_token_valid is False
        assert config.last_error
        assert "Session expired" not in config.last_error
    log = MetaIntegrationLog.objects.latest("created_at")
    assert log.ok is False
    assert log.status_code == status_code
    assert log.error_code == str(error["code"])


def test_auth_error_sanitizes_token_even_if_meta_echoes_it(meta_config, monkeypatch):
    config, _ = meta_config
    raw = "Error validating token EAA_very_secret_token_value_12345 expired"
    monkeypatch.setattr(
        requests,
        "request",
        lambda *args, **kwargs: FakeResponse(
            400, {"error": {"code": 190, "error_subcode": 463, "message": raw}}
        ),
    )
    with pytest.raises(meta.MetaAuthError) as exc_info:
        meta.MetaGraphClient(config).validate_token()
    assert "EAA_very_secret_token_value_12345" not in str(exc_info.value)
    log = MetaIntegrationLog.objects.latest("created_at")
    assert "EAA_very_secret_token_value_12345" not in log.error_message
    assert log.error_message == "[redacted-token] expired" or "[redacted" in log.error_message


def test_network_error_maps_to_unavailable_and_logs_sanitized(meta_config, monkeypatch):
    config, _ = meta_config

    def boom(*args, **kwargs):
        raise requests.ConnectionError(
            "failed for https://graph.facebook.com?access_token=leaked_secret"
        )

    monkeypatch.setattr(requests, "request", boom)
    with pytest.raises(meta.MetaUnavailable) as exc_info:
        meta.MetaGraphClient(config).list_ad_accounts()
    assert "leaked_secret" not in str(exc_info.value)
    log = MetaIntegrationLog.objects.latest("created_at")
    assert log.ok is False
    assert log.status_code is None
    assert "leaked_secret" not in log.error_message


def test_missing_token_raises_not_configured_without_http(meta_config, monkeypatch):
    config, _ = meta_config
    config.access_token = ""
    config.save()

    def must_not_call(*args, **kwargs):
        raise AssertionError("HTTP must not be called without a token")

    monkeypatch.setattr(requests, "request", must_not_call)
    with pytest.raises(meta.MetaNotConfigured):
        meta.MetaGraphClient(config).validate_token()


def test_validate_token_success_persists_health(meta_config, monkeypatch):
    config, _ = meta_config
    config.is_token_valid = False
    config.last_error = "old error"
    config.save()
    captured = {}

    def fake_request(method, url, **kwargs):
        captured.update({"method": method, "url": url, **kwargs})
        return FakeResponse(200, {"id": "app_123", "name": "Koraa Ads App"})

    monkeypatch.setattr(requests, "request", fake_request)
    body = meta.MetaGraphClient(config).validate_token()
    assert body["name"] == "Koraa Ads App"
    assert captured["url"].endswith("/v27.0/me")
    assert captured["params"] == {"fields": "id,name"}
    config.refresh_from_db()
    assert config.is_token_valid is True
    assert config.last_error == ""
    assert config.last_checked_at is not None


def test_upload_image_uses_base64_bytes_field_only(meta_config, monkeypatch):
    config, _ = meta_config
    captured = {}

    def fake_request(method, url, **kwargs):
        captured.update({"method": method, "url": url, **kwargs})
        return FakeResponse(200, {"images": {"600x600": {"hash": "img_hash_abc"}}})

    monkeypatch.setattr(requests, "request", fake_request)
    raw = b"\x89PNG fake bytes"
    result = meta.MetaGraphClient(config).upload_image("act_1", raw, "ad.png")
    assert result == "img_hash_abc"
    assert captured["url"].endswith("/v27.0/act_1/adimages")
    assert "name" not in captured["data"]
    assert captured["data"] == {"bytes": base64.b64encode(raw).decode("ascii")}
    assert captured["files"] is None


def test_upload_video_uses_multipart_source_and_title(meta_config, monkeypatch):
    config, _ = meta_config
    captured = {}

    def fake_request(method, url, **kwargs):
        captured.update({"method": method, "url": url, **kwargs})
        return FakeResponse(200, {"id": "video_99"})

    monkeypatch.setattr(requests, "request", fake_request)
    raw = b"\x00\x00\x00\x18ftypmp42"
    result = meta.MetaGraphClient(config).upload_video(
        "act_1", raw, "clip.mp4", title="Sneaker drop"
    )
    assert result == "video_99"
    assert captured["url"].endswith("/v27.0/act_1/advideos")
    assert captured["data"] == {"title": "Sneaker drop"}
    filename, payload, mime = captured["files"]["source"]
    assert filename == "clip.mp4"
    assert payload == raw
    assert mime == "video/mp4"


def test_upload_video_accepts_video_id_alias_and_validates_response(meta_config, monkeypatch):
    config, _ = meta_config
    monkeypatch.setattr(
        requests,
        "request",
        lambda *args, **kwargs: FakeResponse(200, {"video_id": "video_alias"}),
    )
    client = meta.MetaGraphClient(config)
    assert client.upload_video("act_1", b"abc", "clip.mp4") == "video_alias"

    monkeypatch.setattr(
        requests, "request", lambda *args, **kwargs: FakeResponse(200, {"nothing": True})
    )
    with pytest.raises(meta.MetaValidationError):
        client.upload_video("act_1", b"abc", "clip.mp4")


def test_video_status_is_normalized(meta_config, monkeypatch):
    config, _ = meta_config
    rows = iter(
        [
            FakeResponse(200, {"status": {"video_status": "READY"}}),
            FakeResponse(200, {"status": "processing"}),
        ]
    )
    monkeypatch.setattr(requests, "request", lambda *args, **kwargs: next(rows))
    client = meta.MetaGraphClient(config)
    assert client.get_video_status("video_1") == "ready"
    assert client.get_video_status("video_1") == "processing"


def test_get_campaign_insights_requests_daily_rows(meta_config, monkeypatch):
    config, _ = meta_config
    captured = {}

    def fake_request(method, url, **kwargs):
        captured.update({"method": method, "url": url, **kwargs})
        return FakeResponse(200, {"data": [{"spend": "100", "impressions": "10"}]})

    monkeypatch.setattr(requests, "request", fake_request)
    rows = meta.MetaGraphClient(config).get_campaign_insights(
        "mc_1", since="2026-12-01", until="2026-12-07"
    )
    assert rows == [{"spend": "100", "impressions": "10"}]
    assert captured["url"].endswith("/v27.0/mc_1/insights")
    params = captured["params"]
    assert params["level"] == "campaign"
    assert params["time_increment"] == 1
    assert params["time_range"] == '{"since":"2026-12-01","until":"2026-12-07"}'
    assert "spend" in params["fields"] and "actions" in params["fields"]
    assert params["limit"] == 500


def test_payload_builders_for_traffic_campaign():
    start = timezone.now().replace(second=0, microsecond=0)
    end = start + timedelta(days=7)
    campaign = SimpleNamespace(
        name="Sneaker traffic",
        start_time=start,
        end_time=end,
        budget_total=Decimal("5000.00"),
        meta_campaign_id="mc_123",
    )
    request_obj = SimpleNamespace(
        placements=["facebook_feed", "instagram_stories"],
        country_codes=["CM", "NG"],
        age_min=18,
        age_max=35,
        gender="women",
    )
    account = SimpleNamespace(
        currency="XAF",
        to_meta_minor=lambda amount: meta.to_minor_units(amount, "XAF"),
    )

    assert meta.build_campaign_payload(campaign) == {
        "name": "Sneaker traffic",
        "objective": "OUTCOME_TRAFFIC",
        "buying_type": "AUCTION",
        "status": "PAUSED",
        "special_ad_categories": [],
    }

    ad_set = meta.build_ad_set_payload(campaign, request_obj, account)
    assert ad_set["campaign_id"] == "mc_123"
    assert ad_set["billing_event"] == "IMPRESSIONS"
    assert ad_set["optimization_goal"] == "LINK_CLICKS"
    assert ad_set["destination_type"] == "WEBSITE"
    assert ad_set["lifetime_budget"] == "500000"
    assert ad_set["start_time"] == start.isoformat()
    assert ad_set["end_time"] == end.isoformat()
    assert ad_set["status"] == "PAUSED"
    assert ad_set["targeting"]["publisher_platforms"] == ["facebook", "instagram"]
    assert ad_set["targeting"]["facebook_positions"] == ["feed"]
    assert ad_set["targeting"]["instagram_positions"] == ["story"]
    assert "whatsapp_positions" not in ad_set["targeting"]
    assert ad_set["targeting"]["geo_locations"] == {"countries": ["CM", "NG"]}
    assert ad_set["targeting"]["age_min"] == 18
    assert ad_set["targeting"]["age_max"] == 35
    assert ad_set["targeting"]["genders"] == [2]


def test_build_ad_set_requires_times_and_maps_gender():
    campaign = SimpleNamespace(
        name="x", start_time=None, end_time=None, budget_total=Decimal("1000"),
        meta_campaign_id="mc",
    )
    request_obj = SimpleNamespace(
        placements=["facebook_feed"], country_codes=[], age_min=18, age_max=65, gender="men"
    )
    account = SimpleNamespace(to_meta_minor=lambda amount: 100000)
    with pytest.raises(meta.MetaValidationError):
        meta.build_ad_set_payload(campaign, request_obj, account)

    campaign.start_time = timezone.now()
    campaign.end_time = campaign.start_time + timedelta(days=1)
    payload = meta.build_ad_set_payload(campaign, request_obj, account)
    assert payload["targeting"]["genders"] == [1]
    assert payload["targeting"]["geo_locations"] == {"countries": ["CM"]}


def test_build_creative_payload_image_and_identities():
    campaign = SimpleNamespace(name="Campaign")
    creative = SimpleNamespace(
        kind="image",
        destination_url="https://example.com/offer",
        headline="Headline",
        description="Description",
        primary_text="Primary text",
        call_to_action="SHOP_NOW",
        image_hash="img_1",
        video_id="",
        page_id="1001",
        instagram_user_id="2002",
        whatsapp_identity_id="3003",
        whatsapp_phone_number="237600000000",
    )
    payload = meta.build_creative_payload(campaign, creative)
    assert payload["object_story_spec"]["page_id"] == "1001"
    assert payload["object_story_spec"]["instagram_user_id"] == "2002"
    link_data = payload["object_story_spec"]["link_data"]
    assert link_data["link"] == "https://example.com/offer"
    assert link_data["message"] == "Primary text"
    assert link_data["name"] == "Headline"
    assert link_data["description"] == "Description"
    assert link_data["call_to_action"] == {
        "type": "SHOP_NOW",
        "value": {"link": "https://example.com/offer"},
    }
    assert link_data["image_hash"] == "img_1"
    # Identity id takes precedence over phone number when both are present.
    assert payload["wamo_whatsapp_identity_spec"] == {
        "wamo_whatsapp_identity_id": "3003"
    }

    creative.whatsapp_identity_id = ""
    payload = meta.build_creative_payload(campaign, creative)
    assert payload["wamo_whatsapp_identity_spec"] == {
        "whatsapp_phone_number": "237600000000"
    }


def test_build_creative_payload_video_and_validation():
    campaign = SimpleNamespace(name="Campaign")
    base = dict(
        kind="video",
        destination_url="https://example.com/offer",
        headline="Headline",
        description="Description",
        primary_text="Primary text",
        call_to_action="LEARN_MORE",
        image_hash="",
        video_id="vid_1",
        page_id="",
        instagram_user_id="2002",
        whatsapp_identity_id="",
        whatsapp_phone_number="",
    )
    payload = meta.build_creative_payload(campaign, SimpleNamespace(**base))
    story = payload["object_story_spec"]
    assert "page_id" not in story
    assert story["instagram_user_id"] == "2002"
    video_data = story["video_data"]
    assert video_data["video_id"] == "vid_1"
    assert video_data["title"] == "Headline"
    assert video_data["link_description"] == "Description"
    assert video_data["call_to_action"] == {
        "type": "LEARN_MORE",
        "value": {"link": "https://example.com/offer"},
    }
    assert "wamo_whatsapp_identity_spec" not in payload

    with pytest.raises(meta.MetaValidationError):
        meta.build_creative_payload(
            campaign, SimpleNamespace(**{**base, "video_id": ""})
        )
    with pytest.raises(meta.MetaValidationError):
        meta.build_creative_payload(
            campaign, SimpleNamespace(**{**base, "instagram_user_id": ""})
        )

    # Image creative without an uploaded hash is rejected before calling Meta.
    with pytest.raises(meta.MetaValidationError):
        meta.build_creative_payload(
            campaign,
            SimpleNamespace(
                **{**base, "kind": "image", "image_hash": "", "page_id": "1001"}
            ),
        )


def test_build_ad_payload_uses_creative_and_ad_set_ids():
    campaign = SimpleNamespace(name="Campaign")
    ad = SimpleNamespace(
        ad_set=SimpleNamespace(meta_ad_set_id="adset_1"),
        creative=SimpleNamespace(meta_creative_id="creative_1"),
    )
    payload = meta.build_ad_payload(campaign, ad)
    assert payload == {
        "name": "Koraa Ads — Campaign",
        "adset_id": "adset_1",
        "creative": {"creative_id": "creative_1"},
        "status": "PAUSED",
    }


def test_friendly_errors_are_safe_and_actionable():
    assert "not connected" in meta.friendly_meta_error(meta.MetaNotConfigured("secret"))
    assert "authorization" in meta.friendly_meta_error(meta.MetaAuthError("secret"))
    assert "permission" in meta.friendly_meta_error(meta.MetaPermissionError("secret"))
    assert "rate-limiting" in meta.friendly_meta_error(meta.MetaRateLimitError("secret"))
    assert "rejected" in meta.friendly_meta_error(meta.MetaValidationError("secret"))
    assert "could not be reached" in meta.friendly_meta_error(meta.MetaUnavailable("secret"))
    assert "secret" not in meta.friendly_meta_error(meta.MetaUnavailable("secret"))
