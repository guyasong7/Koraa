"""Seller Ads REST API: auth, ownership, media, destinations, requests, wallet."""

from __future__ import annotations

import uuid
from decimal import Decimal

import pytest
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.throttling import ScopedRateThrottle

from apps.ads import payments, services
from apps.ads.models import (
    AdCampaign,
    AdMedia,
    AdvertisingPlacement,
    AdvertisingRequest,
    AdvertisingTopUp,
    MetaIntegrationLog,
)
from apps.payments import fapshi

from .conftest import (
    ADMIN_API,
    API,
    PASSWORD,
    fund_wallet,
    make_media,
    make_product,
    make_published_campaign,
    make_store,
    make_user,
    png_upload,
    request_payload,
)

pytestmark = pytest.mark.django_db


def _post_request(client, media, **overrides):
    payload = request_payload(media.id)
    payload.update(overrides)
    return client.post(f"{API}/requests/", payload, format="json")


# ── Auth & overview ──────────────────────────────────────────────────────────


def test_seller_endpoints_require_authentication(anon_client, seller):
    media = make_media(seller)
    request_obj = AdvertisingRequest.objects.create(
        user=seller,
        name="x",
        destination_type="external_url",
        destination_url="https://example.com",
        headline="H",
        ad_budget=Decimal("1000"),
    )
    endpoints = [
        ("get", f"{API}/overview/", None),
        ("get", f"{API}/placements/", None),
        ("get", f"{API}/destinations/", None),
        ("post", f"{API}/media/", {}),
        ("get", f"{API}/media/{media.id}/file/", None),
        ("post", f"{API}/quote/", {"ad_budget": "1000"}),
        ("get", f"{API}/requests/", None),
        ("post", f"{API}/requests/", request_payload(media.id)),
        ("get", f"{API}/requests/{request_obj.id}/", None),
        ("post", f"{API}/requests/{request_obj.id}/cancel/", {}),
        ("get", f"{API}/campaigns/", None),
        ("get", f"{API}/wallet/", None),
        ("get", f"{API}/wallet/transactions/", None),
        ("get", f"{API}/wallet/invoices/", None),
        ("post", f"{API}/wallet/topups/", {"amount": "1000", "phone": "670000001"}),
        ("get", f"{ADMIN_API}/overview/", None),
        ("get", f"{ADMIN_API}/requests/", None),
        ("get", f"{ADMIN_API}/meta/", None),
        ("get", f"{ADMIN_API}/finance/", None),
        ("get", f"{ADMIN_API}/reports/", None),
    ]
    for method, url, payload in endpoints:
        response = getattr(anon_client, method)(url, payload, format="json")
        assert response.status_code in (401, 403), (method, url, response.status_code)


def test_seller_overview_returns_pricing_wallet_and_safe_meta_status(
    seller_client, meta_config
):
    response = seller_client.get(f"{API}/overview/")
    assert response.status_code == 200
    data = response.data
    assert data["currency"] == "XAF"
    assert data["service_fee_percent"] == 10.0
    assert data["min_budget"] == 1000
    assert data["wallet"]["balance"] == "0.00"
    assert data["meta"] == {
        "configured": True,
        "token_valid": True,
        "whatsapp_status_enabled": False,
    }
    # Never disclose Koraa's Page / Instagram / WhatsApp identifiers to sellers.
    assert "default_page_id" not in response.data["meta"]
    assert "100000000001" not in str(data)
    assert "200000000002" not in str(data)
    assert data["default_placements"] == [
        "facebook_feed",
        "instagram_feed",
        "instagram_stories",
    ]
    placements = {row["key"]: row for row in data["placements"]}
    assert placements["whatsapp_status"]["available"] is False


def test_seller_without_meta_config_sees_no_available_placements_and_no_defaults(
    seller_client,
):
    overview = seller_client.get(f"{API}/overview/")
    assert overview.status_code == 200
    assert overview.data["meta"]["configured"] is False
    assert overview.data["default_placements"] == []
    assert all(not p["available"] for p in overview.data["placements"])

    placements = seller_client.get(f"{API}/placements/")
    assert placements.status_code == 200
    assert placements.data["default_placements"] == []
    assert all(not p["available"] for p in placements.data["placements"])


def test_destinations_lists_only_accessible_stores_and_active_products(
    seller_client, seller, other_seller
):
    store = make_store(seller, name="Buea Shop", slug="buea-shop")
    active = make_product(store, name="Sneakers", slug="sneakers")
    make_product(store, name="Hidden", slug="hidden", status="draft")
    other_store = make_store(other_seller, name="Other Shop", slug="other-shop")
    make_product(other_store, name="Other Item", slug="other-item")

    response = seller_client.get(f"{API}/destinations/")
    assert response.status_code == 200
    stores = response.data["stores"]
    assert [s["slug"] for s in stores] == ["buea-shop"]
    products = stores[0]["products"]
    assert [p["slug"] for p in products] == ["sneakers"]
    assert products[0]["id"] == str(active.id)
    assert products[0]["destination_url"] == (
        f"{store.storefront_url.rstrip('/')}/?product=sneakers"
    )


# ── Quote ────────────────────────────────────────────────────────────────────


def test_quote_computes_fee_and_rejects_bad_budgets(seller_client):
    response = seller_client.post(f"{API}/quote/", {"ad_budget": "5000"}, format="json")
    assert response.status_code == 200
    assert response.data == {
        "ad_budget": 5000.0,
        "service_fee_percent": 10.0,
        "service_fee_amount": 500.0,
        "total_cost": 5500.0,
        "currency": "XAF",
    }
    for value in ("0", "-100", "abc", None):
        bad = seller_client.post(f"{API}/quote/", {"ad_budget": value}, format="json")
        assert bad.status_code == 400
        assert bad.data["code"] == "budget_invalid"


# ── Media upload / preview ───────────────────────────────────────────────────


def test_media_upload_accepts_png_and_video_and_sets_auth_preview_url(seller_client, seller):
    image = png_upload("shoe.png", 600, 600)
    response = seller_client.post(f"{API}/media/", {"file": image}, format="multipart")
    assert response.status_code == 201
    data = response.data
    assert data["kind"] == "image"
    assert data["content_type"] == "image/png"
    assert data["width"] == 600 and data["height"] == 600
    assert data["original_name"] == "shoe.png"
    assert data["preview_url"].endswith(f"/api/v1/ads/media/{data['id']}/file/")
    media = AdMedia.objects.get(pk=data["id"])
    assert media.user_id == seller.id

    video = SimpleUploadedFile(
        "clip.mp4",
        b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom",
        content_type="video/mp4",
    )
    response = seller_client.post(f"{API}/media/", {"file": video}, format="multipart")
    assert response.status_code == 201
    assert response.data["kind"] == "video"
    assert response.data["content_type"] == "video/mp4"


def test_media_upload_rejects_bad_files_and_oversized_images(seller_client, settings):
    text = SimpleUploadedFile("notes.txt", b"hello", content_type="text/plain")
    response = seller_client.post(f"{API}/media/", {"file": text}, format="multipart")
    assert response.status_code == 400
    assert response.data["code"] == "invalid_media"

    tiny = png_upload("tiny.png", 50, 50)
    response = seller_client.post(f"{API}/media/", {"file": tiny}, format="multipart")
    assert response.status_code == 400
    assert response.data["code"] == "invalid_media"

    fake_video = SimpleUploadedFile("fake.mp4", b"not a video", content_type="video/mp4")
    response = seller_client.post(f"{API}/media/", {"file": fake_video}, format="multipart")
    assert response.status_code == 400
    assert response.data["code"] == "invalid_media"

    bad_image = SimpleUploadedFile(
        "broken.png", b"\x89PNG\r\n\x1a\nnotreally", content_type="image/png"
    )
    response = seller_client.post(f"{API}/media/", {"file": bad_image}, format="multipart")
    assert response.status_code == 400

    settings.ADS_MAX_IMAGE_MB = 0
    response = seller_client.post(
        f"{API}/media/", {"file": png_upload("big.png")}, format="multipart"
    )
    assert response.status_code == 400
    assert response.data["code"] == "media_too_large"
    assert not AdMedia.objects.exists()


def test_media_file_is_owner_or_operator_only(seller_client, other_client, seller, admin_user):
    media = make_media(seller)
    url = f"{API}/media/{media.id}/file/"

    owner = seller_client.get(url)
    assert owner.status_code == 200
    assert owner["Content-Type"] == "image/png"
    assert owner["Cache-Control"] == "private, no-store"
    assert b"".join(owner.streaming_content).startswith(b"\x89PNG")

    stranger = other_client.get(url)
    assert stranger.status_code == 404

    from rest_framework.test import APIClient

    admin = APIClient()
    admin.force_authenticate(user=admin_user)
    assert admin.get(url).status_code == 200

    missing = seller_client.get(f"{API}/media/{uuid.uuid4()}/file/")
    assert missing.status_code == 404


# ── Requests ─────────────────────────────────────────────────────────────────


def test_create_request_full_flow_does_not_deduct_wallet(seller_client, seller, meta_config):
    wallet = fund_wallet(seller, "6000")
    media = make_media(seller)
    response = _post_request(
        seller_client,
        media,
        destination_url="https://example.com/offer",
        daily_limit="2000",
    )
    assert response.status_code == 201, response.data
    data = response.data
    assert data["status"] == "pending_review"
    assert data["ad_budget"] == "5000.00"
    assert data["service_fee_amount"] == "500.00"
    assert data["total_cost"] == "5500.00"
    assert data["destination_url"] == "https://example.com/offer"
    assert data["placements"] == [
        "facebook_feed",
        "instagram_feed",
        "instagram_stories",
    ]
    assert data["daily_limit"] == "2000.00"
    assert data["rights_confirmed"] is True
    assert data["policy_confirmed"] is True
    assert data["media"]["id"] == str(media.id)
    assert data["latest_approval"]["status"] == "pending"
    assert data["latest_approval"]["reviewer"] is None
    assert data["can_cancel"] is True
    assert AdMedia.objects.get(pk=media.id).user_id == seller.id

    req = AdvertisingRequest.objects.get(pk=data["id"])
    assert req.user_id == seller.id
    assert req.placements == ["facebook_feed", "instagram_feed", "instagram_stories"]
    rows = AdvertisingPlacement.objects.filter(request=req)
    assert set(rows.values_list("key", flat=True)) == set(req.placements)
    assert all(row.is_available for row in rows)
    # Deposit is untouched until an admin approves and launches.
    wallet.refresh_from_db()
    assert wallet.balance == Decimal("6000.00")
    assert wallet.reserved_balance == Decimal("0.00")
    assert wallet.total_spent == Decimal("0.00")


def test_create_request_uses_defaults_when_placements_and_country_omitted(
    seller_client, seller, meta_config
):
    fund_wallet(seller, "5500")
    media = make_media(seller)
    payload = request_payload(media.id)
    payload.pop("placements")
    payload.pop("country_codes")
    response = seller_client.post(f"{API}/requests/", payload, format="json")
    assert response.status_code == 201, response.data
    assert response.data["placements"] == [
        "facebook_feed",
        "instagram_feed",
        "instagram_stories",
    ]
    assert response.data["country_codes"] == ["CM"]


def test_create_request_product_destination(seller_client, seller, meta_config):
    fund_wallet(seller, "5500")
    store = make_store(seller, slug="buea-shop")
    product = make_product(store, name="Sneakers", slug="sneakers")
    media = make_media(seller)
    response = _post_request(
        seller_client,
        media,
        destination_type="product",
        destination_url="",
        store_id=str(store.id),
        product_id=str(product.id),
    )
    assert response.status_code == 201, response.data
    assert response.data["destination_url"] == (
        f"{store.storefront_url.rstrip('/')}/?product=sneakers"
    )
    assert response.data["store"]["slug"] == "buea-shop"
    assert response.data["product"]["slug"] == "sneakers"
    assert response.data["name"] == "Sneakers — Seller Store"


def test_create_request_storefront_destination(seller_client, seller, meta_config):
    fund_wallet(seller, "5500")
    store = make_store(seller, slug="buea-shop")
    media = make_media(seller)
    response = _post_request(
        seller_client,
        media,
        destination_type="storefront",
        destination_url="",
        store_id=str(store.id),
    )
    assert response.status_code == 201, response.data
    assert response.data["destination_url"] == store.storefront_url


def test_create_request_validation_failures(seller_client, seller, other_seller, meta_config):
    fund_wallet(seller, "5500")
    media = make_media(seller)
    other_media = make_media(other_seller)
    other_store = make_store(other_seller, slug="other-shop")
    draft_store = make_store(seller, slug="draft-shop", status="draft")

    cases = [
        ({"rights_confirmed": False}, 400),
        ({"policy_confirmed": False}, 400),
        ({"headline": "   "}, 400),
        ({"age_min": 40, "age_max": 30}, 400),
        ({"placements": ["tiktok_feed"]}, 400),
        ({"placements": ["whatsapp_status"]}, 400),
        ({"ad_budget": "500"}, 400),
        ({"ad_budget": "5000.50"}, 400),
        ({"daily_limit": "6000"}, 400),
        ({"duration_days": 0}, 400),
        ({"destination_url": "http://127.0.0.1/admin"}, 400),
        ({"destination_url": "javascript:alert(1)"}, 400),
        ({"identity_mode": "seller_owned", "seller_page_id": ""}, 400),
        ({"media_id": str(other_media.id)}, 400),
        ({"media_id": str(uuid.uuid4())}, 400),
        (
            {
                "destination_type": "product",
                "destination_url": "",
                "store_id": str(other_store.id),
            },
            403,
        ),
        (
            {
                "destination_type": "storefront",
                "destination_url": "",
                "store_id": str(draft_store.id),
            },
            400,
        ),
    ]
    for overrides, expected in cases:
        response = _post_request(seller_client, media, **overrides)
        assert response.status_code == expected, (overrides, response.status_code, response.data)
    assert AdvertisingRequest.objects.count() == 0


def test_create_request_requires_wallet_balance(seller_client, seller, meta_config):
    media = make_media(seller)
    response = _post_request(seller_client, media, ad_budget="5000")
    assert response.status_code == 400
    assert response.data["code"] == "insufficient_wallet"
    assert "5,500" in response.data["error"]
    assert AdvertisingRequest.objects.count() == 0


def test_create_request_idempotency_is_per_user(seller_client, other_client, seller, other_seller, meta_config):
    fund_wallet(seller, "11000")
    fund_wallet(other_seller, "5500")
    media = make_media(seller)
    payload = request_payload(media.id)
    payload["idempotency_key"] = "same-key-123"
    first = seller_client.post(f"{API}/requests/", payload, format="json")
    assert first.status_code == 201
    second = seller_client.post(
        f"{API}/requests/", payload, headers={"Idempotency-Key": "same-key-123"}, format="json"
    )
    assert second.status_code == 200
    assert second.data["id"] == first.data["id"]
    assert AdvertisingRequest.objects.filter(user=seller).count() == 1

    # Header form is equivalent and remains idempotent.
    third = seller_client.post(
        f"{API}/requests/",
        request_payload(media.id),
        headers={"Idempotency-Key": "header-key-1"},
        format="json",
    )
    assert third.status_code == 201
    fourth = seller_client.post(
        f"{API}/requests/",
        request_payload(media.id),
        headers={"Idempotency-Key": "header-key-1"},
        format="json",
    )
    assert fourth.status_code == 200
    assert fourth.data["id"] == third.data["id"]
    assert AdvertisingRequest.objects.filter(user=seller).count() == 2

    # Another seller may reuse the same idempotency key for their own request.
    other_media = make_media(other_seller)
    other_payload = request_payload(other_media.id)
    other_payload["idempotency_key"] = "same-key-123"
    other = other_client.post(f"{API}/requests/", other_payload, format="json")
    assert other.status_code == 201
    assert other.data["id"] != first.data["id"]
    assert AdvertisingRequest.objects.filter(idempotency_key="same-key-123").count() == 2


def test_request_submission_is_rate_limited(seller_client, seller, monkeypatch):
    cache.clear()
    monkeypatch.setattr(
        ScopedRateThrottle,
        "THROTTLE_RATES",
        {"ads-submit": "2/minute", "ads-topup": "2/minute"},
    )
    media = make_media(seller)
    # Invalid payloads still consume the submission quota.
    for _ in range(2):
        response = seller_client.post(f"{API}/requests/", {}, format="json")
        assert response.status_code == 400
    blocked = seller_client.post(f"{API}/requests/", {}, format="json")
    assert blocked.status_code == 429
    # Reads never burn the submission quota.
    for _ in range(3):
        assert seller_client.get(f"{API}/requests/").status_code == 200


def test_request_list_detail_cancel_and_ownership_isolation(
    seller_client, other_client, seller, other_seller, meta_config
):
    fund_wallet(seller, "5500")
    media = make_media(seller)
    created = _post_request(seller_client, media)
    req_id = created.data["id"]

    listing = seller_client.get(f"{API}/requests/")
    assert listing.status_code == 200
    assert listing.data["count"] == 1
    assert listing.data["results"][0]["id"] == req_id

    # Filtering by status works.
    assert seller_client.get(f"{API}/requests/?status=rejected").data["count"] == 0

    detail = seller_client.get(f"{API}/requests/{req_id}/")
    assert detail.status_code == 200
    assert detail.data["headline"] == "Fresh sneakers in Buea"

    # Another seller cannot see or cancel it.
    assert other_client.get(f"{API}/requests/{req_id}/").status_code == 404
    assert other_client.post(f"{API}/requests/{req_id}/cancel/").status_code == 404
    assert other_client.get(f"{API}/requests/").data["count"] == 0

    cancelled = seller_client.post(f"{API}/requests/{req_id}/cancel/")
    assert cancelled.status_code == 200
    assert cancelled.data["status"] == "cancelled"
    assert cancelled.data["can_cancel"] is False
    # Cancelling twice is idempotent.
    again = seller_client.post(f"{API}/requests/{req_id}/cancel/")
    assert again.status_code == 200
    assert again.data["status"] == "cancelled"

    # Rejected requests cannot be cancelled by the seller.
    rejected = AdvertisingRequest.objects.create(
        user=seller,
        name="Rejected",
        status=AdvertisingRequest.Status.REJECTED,
        destination_type="external_url",
        destination_url="https://example.com",
        headline="H",
        ad_budget=Decimal("1000"),
    )
    response = seller_client.post(f"{API}/requests/{rejected.id}/cancel/")
    assert response.status_code == 400


# ── Seller campaigns ─────────────────────────────────────────────────────────


def test_seller_campaign_list_detail_and_ownership(
    seller_client, other_client, seller, meta_config, fake_meta
):
    campaign, req = make_published_campaign(seller, budget="5000")
    listing = seller_client.get(f"{API}/campaigns/")
    assert listing.status_code == 200
    assert listing.data["count"] == 1
    row = listing.data["results"][0]
    assert row["id"] == str(campaign.id)
    assert row["status"] == "paused"
    assert "meta_campaign_id" not in row
    assert row["budget"]["allocated_amount"] == "5000.00"
    assert "meta_ad_set_id" not in row["ad_set"]

    detail = seller_client.get(f"{API}/campaigns/{campaign.id}/")
    assert detail.status_code == 200
    assert detail.data["request"]["id"] == str(req.id)
    assert detail.data["reports"] == []
    assert "meta_ad_id" not in detail.data["ad"]
    assert "meta_creative_id" not in detail.data["creative"]

    assert other_client.get(f"{API}/campaigns/").data["count"] == 0
    assert other_client.get(f"{API}/campaigns/{campaign.id}/").status_code == 404
    assert other_client.post(f"{API}/campaigns/{campaign.id}/pause/").status_code == 404


def test_seller_can_pause_and_resume_own_seller_pause_only(
    seller_client, seller, admin_user, meta_config, fake_meta
):
    from apps.ads import services

    campaign, _ = make_published_campaign(seller, budget="5000")
    services.resume_campaign(campaign.id, actor=admin_user)
    campaign.refresh_from_db()
    assert campaign.status == "active"

    paused = seller_client.post(f"{API}/campaigns/{campaign.id}/pause/")
    assert paused.status_code == 200, paused.data
    assert paused.data["status"] == "paused"
    assert paused.data["pause_reason"] == "seller"
    assert paused.data["can_resume"] is True

    resumed = seller_client.post(f"{API}/campaigns/{campaign.id}/resume/")
    assert resumed.status_code == 200, resumed.data
    assert resumed.data["status"] == "active"
    assert resumed.data["can_pause"] is True

    # Admin-paused campaigns cannot be resumed by the seller.
    services.pause_campaign(campaign.id, actor=admin_user, reason="admin")
    blocked = seller_client.post(f"{API}/campaigns/{campaign.id}/resume/")
    assert blocked.status_code == 403
    assert blocked.data["code"] == "pause_owned_by_admin"


def test_seller_cannot_pause_unpublished_or_paused_campaign(
    seller_client, seller, meta_config, fake_meta
):
    campaign, _ = make_published_campaign(seller, budget="5000")
    # A campaign paused awaiting operator confirmation stays paused; pausing is
    # idempotent and does not hand ownership of the pause reason to the seller.
    response = seller_client.post(f"{API}/campaigns/{campaign.id}/pause/")
    assert response.status_code == 200
    assert response.data["status"] == "paused"
    assert response.data["pause_reason"] != "seller"
    # Seller cannot resume an admin/unconfirmed pause.
    response = seller_client.post(f"{API}/campaigns/{campaign.id}/resume/")
    assert response.status_code == 403

    # Terminal campaigns cannot be paused at all.
    AdCampaign.objects.filter(pk=campaign.id).update(status=AdCampaign.Status.COMPLETED)
    response = seller_client.post(f"{API}/campaigns/{campaign.id}/pause/")
    assert response.status_code == 400
    assert response.data["code"] == "invalid_status"


# ── Seller wallet ────────────────────────────────────────────────────────────


def test_seller_wallet_transactions_invoices_and_topup(
    seller_client, other_client, other_seller, seller, monkeypatch
):
    fund_wallet(seller, "5000")
    response = seller_client.get(f"{API}/wallet/")
    assert response.status_code == 200
    assert response.data["wallet"]["balance"] == "5000.00"
    assert response.data["wallet"]["total_deposited"] == "5000.00"
    assert len(response.data["recent_transactions"]) == 1
    assert response.data["min_topup"] == 500
    assert response.data["refunds_enabled"] is False

    txns = seller_client.get(f"{API}/wallet/transactions/?kind=topup")
    assert txns.status_code == 200
    assert txns.data["count"] == 1
    assert txns.data["results"][0]["kind"] == "topup"

    invoices = seller_client.get(f"{API}/wallet/invoices/")
    assert invoices.status_code == 200
    assert invoices.data["count"] == 1
    assert invoices.data["results"][0]["kind"] == "topup"

    # Another seller cannot see this wallet's data (they get their own empty one).
    other_wallet = other_client.get(f"{API}/wallet/")
    assert other_wallet.data["wallet"]["balance"] == "0.00"
    assert other_wallet.data["recent_transactions"] == []

    monkeypatch.setattr(fapshi, "direct_pay", lambda **kwargs: "tx_api_topup")
    topup = seller_client.post(
        f"{API}/wallet/topups/",
        {"amount": "2000", "phone": "670000001"},
        format="json",
    )
    assert topup.status_code == 201, topup.data
    assert topup.data["status"] == "pending"
    assert topup.data["successful"] is False
    assert topup.data["transaction_id"] == "tx_api_topup"

    # Polling the top-up is owner-only.
    topup_id = AdvertisingTopUp.objects.get(user=seller).id
    assert other_client.get(f"{API}/wallet/topups/{topup_id}/").status_code == 404
    monkeypatch.setattr(
        fapshi,
        "payment_details",
        lambda trans_id: {"status": "PENDING", "amount": 2000},
    )
    polled = seller_client.get(f"{API}/wallet/topups/{topup_id}/")
    assert polled.status_code == 200
    assert polled.data["status"] == "pending"


def test_topup_requires_phone_and_valid_amount(seller_client):
    response = seller_client.post(
        f"{API}/wallet/topups/", {"amount": "1000", "phone": ""}, format="json"
    )
    assert response.status_code == 400
    assert response.data["code"] == "validation_error"
    response = seller_client.post(
        f"{API}/wallet/topups/", {"amount": "499", "phone": "670000001"}, format="json"
    )
    assert response.status_code == 400
    assert response.data["code"] == "amount_too_low"


def test_seller_can_use_phone_number_alias_for_topup(seller_client, seller, monkeypatch):
    monkeypatch.setattr(fapshi, "direct_pay", lambda **kwargs: "tx_alias")
    response = seller_client.post(
        f"{API}/wallet/topups/",
        {"amount": "1000", "phone_number": "670000001"},
        format="json",
    )
    assert response.status_code == 201, response.data
    assert response.data["transaction_id"] == "tx_alias"
