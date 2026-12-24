"""Admin Ads workflow: review, edit, launch, Meta publishing, campaign controls."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.ads import meta, services
from apps.ads.models import (
    AdCampaign,
    AdCreative,
    AdSet,
    Advertisement,
    AdvertisingAuditLog,
    AdvertisingBudget,
    AdvertisingInvoice,
    AdvertisingPlacement,
    AdvertisingRequest,
    AdvertisingTransaction,
    AdvertisingWallet,
    MetaIntegrationLog,
)

from .conftest import (
    ADMIN_API,
    API,
    FakeMetaClient,
    fund_wallet,
    make_media,
    make_published_campaign,
    make_user,
    submit_request_via_service,
)

pytestmark = pytest.mark.django_db


def _req_for(seller, *, budget="5000", fund=True, **overrides):
    if fund:
        total = Decimal(str(budget)) * Decimal("1.10")
        wallet = services.get_wallet(seller)
        if wallet.balance < total:
            fund_wallet(seller, total - wallet.balance)
    return submit_request_via_service(seller, ad_budget=str(budget), **overrides)


def _approve(req, admin_user):
    return services.decide_request(
        request_id=req.id, actor=admin_user, decision="approve"
    )


def _launched(seller, admin_user, *, budget="5000", **overrides):
    req = _req_for(seller, budget=budget, **overrides)
    _approve(req, admin_user)
    campaign = services.launch_request(req.id, actor=admin_user, confirm=True)
    return campaign, req


# ── Admin permissions ────────────────────────────────────────────────────────


def test_admin_endpoints_require_active_platform_owner(seller_client, other_client, seller, meta_config):
    endpoints = [
        ("get", f"{ADMIN_API}/overview/"),
        ("get", f"{ADMIN_API}/requests/"),
        ("get", f"{ADMIN_API}/campaigns/"),
        ("get", f"{ADMIN_API}/meta/"),
        ("get", f"{ADMIN_API}/wallets/"),
        ("get", f"{ADMIN_API}/finance/"),
        ("get", f"{ADMIN_API}/transactions/"),
        ("get", f"{ADMIN_API}/invoices/"),
        ("get", f"{ADMIN_API}/topups/"),
        ("get", f"{ADMIN_API}/reports/"),
        ("get", f"{ADMIN_API}/audit-logs/"),
        ("patch", f"{ADMIN_API}/meta/config/"),
    ]
    for client in (seller_client, other_client):
        for method, url in endpoints:
            response = getattr(client, method)(url, {}, format="json")
            assert response.status_code == 403, (url, response.status_code)

    inactive = make_user("inactive-staff@koraa.test", is_staff=True, is_active=False)
    from rest_framework.test import APIClient

    client = APIClient()
    client.force_authenticate(user=inactive)
    assert client.get(f"{ADMIN_API}/overview/").status_code == 403


def test_staff_operator_can_access_admin_overview(api_client, staff_user, meta_config):
    api_client.force_authenticate(user=staff_user)
    response = api_client.get(f"{ADMIN_API}/overview/")
    assert response.status_code == 200
    data = response.data
    assert data["requests"]["total"] == 0
    assert data["campaigns"]["total"] == 0
    assert data["finance"]["wallet_balance"] == Decimal("0")
    assert data["meta"]["configuration"]["has_access_token"] is True
    assert "EAAB_fake_token" not in str(data)
    assert data["meta"]["configured_accounts"][0]["ad_account_id"] == "act_1150852111057702"


# ── Review queue ─────────────────────────────────────────────────────────────


def test_admin_request_list_search_detail_and_secret_safety(admin_client, seller, meta_config):
    req = _req_for(seller)
    listing = admin_client.get(f"{ADMIN_API}/requests/")
    assert listing.status_code == 200
    assert listing.data["count"] == 1
    row = listing.data["results"][0]
    assert row["user"]["email"] == "seller@koraa.test"
    assert row["wallet_summary"]["balance"] == "5500.00"
    assert row["can_launch"] is False
    assert row["seller_page_id"] == ""

    # Search by seller email / headline / name.
    assert admin_client.get(f"{ADMIN_API}/requests/?search=seller@koraa").data["count"] == 1
    assert admin_client.get(f"{ADMIN_API}/requests/?search=zzz").data["count"] == 0
    assert admin_client.get(f"{ADMIN_API}/requests/?status=approved").data["count"] == 0
    assert admin_client.get(f"{ADMIN_API}/requests/?status=pending_review").data["count"] == 1

    detail = admin_client.get(f"{ADMIN_API}/requests/{req.id}/")
    assert detail.status_code == 200
    assert detail.data["id"] == str(req.id)
    assert detail.data["campaign"] is None
    assert detail.data["wallet_summary"]["available_balance"] == "5500.00"
    assert detail.data["meta_status"]["configured"] is True
    assert "access_token" not in detail.data
    assert "EAAB_fake_token" not in str(detail.data)
    assert admin_client.get(f"{ADMIN_API}/requests/{req.id}/").status_code == 200
    import uuid

    assert admin_client.get(f"{ADMIN_API}/requests/{uuid.uuid4()}/").status_code == 404


def test_request_review_decisions_and_validation(admin_client, seller, admin_user, meta_config):
    req = _req_for(seller)
    url = f"{ADMIN_API}/requests/{req.id}/decision/"

    # Invalid decision and invalid status transitions.
    assert admin_client.post(url, {"decision": "maybe"}, format="json").status_code == 400
    no_reason = admin_client.post(url, {"decision": "reject", "reason": " "}, format="json")
    assert no_reason.status_code == 400
    assert no_reason.data["code"] == "reason_required"
    changes = admin_client.post(
        url, {"decision": "request_changes", "reason": "Fix the headline"}, format="json"
    )
    assert changes.status_code == 200
    assert changes.data["status"] == "changes_requested"
    assert changes.data["latest_approval"]["status"] == "changes_requested"
    assert changes.data["latest_approval"]["reviewer"]["full_name"] == "Koraa Admin"
    assert changes.data["can_cancel"] is True

    # Admin can edit then approve a changes_requested request.
    edited = admin_client.patch(
        f"{ADMIN_API}/requests/{req.id}/settings/",
        {"headline": "Corrected headline"},
        format="json",
    )
    assert edited.status_code == 200
    assert edited.data["headline"] == "Corrected headline"
    approved = admin_client.post(url, {"decision": "approve"}, format="json")
    assert approved.status_code == 200
    assert approved.data["status"] == "approved"
    assert approved.data["can_launch"] is True
    assert approved.data["latest_approval"]["policy_checks"]["rights_confirmed"] is True

    again = admin_client.post(url, {"decision": "approve"}, format="json")
    assert again.status_code == 409
    assert again.data["code"] == "invalid_status"

    # Rejection path.
    second = _req_for(seller)
    rejected = admin_client.post(
        f"{ADMIN_API}/requests/{second.id}/decision/",
        {"decision": "reject", "reason": "Misleading claims"},
        format="json",
    )
    assert rejected.status_code == 200
    assert rejected.data["status"] == "rejected"
    assert rejected.data["latest_approval"]["reason"] == "Misleading claims"
    audit_actions = set(
        AdvertisingAuditLog.objects.filter(entity_type="request").values_list("action", flat=True)
    )
    assert {"request.changes_requested", "request.approved", "request.rejected"} <= audit_actions

    # Unknown request 404.
    import uuid

    missing = admin_client.post(
        f"{ADMIN_API}/requests/{uuid.uuid4()}/decision/",
        {"decision": "approve"},
        format="json",
    )
    assert missing.status_code == 404


def test_admin_can_edit_request_settings_and_cost(admin_client, seller, meta_config):
    req = _req_for(seller, budget="5000")
    response = admin_client.patch(
        f"{ADMIN_API}/requests/{req.id}/settings/",
        {
            "headline": "Edited headline",
            "description": "Edited",
            "primary_text": "Primary",
            "call_to_action": "ORDER_NOW",
            "country_codes": ["cm", "NG", "cm"],
            "age_min": 21,
            "age_max": 40,
            "gender": "women",
            "placements": ["facebook_feed", "facebook_stories"],
            "duration_days": 10,
            "daily_limit": "1500",
            "ad_budget": "8000",
            "admin_note": "Approved by ops",
        },
        format="json",
    )
    assert response.status_code == 200, response.data
    data = response.data
    assert data["headline"] == "Edited headline"
    assert data["call_to_action"] == "ORDER_NOW"
    assert data["country_codes"] == ["CM", "NG"]
    assert data["age_min"] == 21 and data["age_max"] == 40
    assert data["gender"] == "women"
    assert data["placements"] == ["facebook_feed", "facebook_stories"]
    assert data["duration_days"] == 10
    assert data["daily_limit"] == "1500.00"
    assert data["ad_budget"] == "8000.00"
    assert data["service_fee_amount"] == "800.00"
    assert data["total_cost"] == "8800.00"
    assert data["admin_note"] == "Approved by ops"
    req.refresh_from_db()
    assert set(
        AdvertisingPlacement.objects.filter(request=req).values_list("key", flat=True)
    ) == {"facebook_feed", "facebook_stories"}

    # Edits can clear daily_limit and update external destination URL.
    cleared = admin_client.patch(
        f"{ADMIN_API}/requests/{req.id}/settings/",
        {"daily_limit": None, "destination_url": "https://example.org/new"},
        format="json",
    )
    assert cleared.status_code == 200
    assert cleared.data["daily_limit"] is None
    assert cleared.data["destination_url"] == "https://example.org/new"

    # Validation failures leave the request intact.
    bad_cases = [
        {"daily_limit": "9000"},  # exceeds budget
        {"age_min": 50, "age_max": 30},
        {"ad_budget": "500"},
        {"placements": []},
        {"placements": ["whatsapp_status"]},  # missing Instagram Stories companion
        {"destination_url": "http://localhost:8000/secret"},
        {"identity_mode": "seller_owned", "seller_page_id": ""},
    ]
    for changes in bad_cases:
        bad = admin_client.patch(
            f"{ADMIN_API}/requests/{req.id}/settings/", changes, format="json"
        )
        assert bad.status_code == 400, (changes, bad.status_code, bad.data)
    req.refresh_from_db()
    assert req.headline == "Edited headline"

    # Admin may stage placements while Meta config is incomplete, but launch
    # re-validates availability strictly.
    meta_config[0].default_page_id = ""
    meta_config[0].save(update_fields=["default_page_id"])
    staged = admin_client.patch(
        f"{ADMIN_API}/requests/{req.id}/settings/",
        {"placements": ["facebook_feed"], "ad_budget": "5000"},
        format="json",
    )
    assert staged.status_code == 200
    assert staged.data["placement_rows"][0]["is_available"] is False

    # Applying a decision to a launched request is rejected.
    meta_config[0].default_page_id = "100000000001"
    meta_config[0].save(update_fields=["default_page_id"])
    launched_req = _req_for(seller)
    _approve(launched_req, seller)
    services.launch_request(launched_req.id, actor=seller, confirm=True)
    locked = admin_client.patch(
        f"{ADMIN_API}/requests/{launched_req.id}/settings/",
        {"headline": "nope"},
        format="json",
    )
    assert locked.status_code == 400


# ── Launch & budget reservation ──────────────────────────────────────────────


def test_launch_requires_confirmation_approval_config_and_balance(
    admin_client, seller, admin_user, meta_config, monkeypatch
):
    req = _req_for(seller)
    url = f"{ADMIN_API}/requests/{req.id}/launch/"

    assert admin_client.post(url, {}, format="json").status_code == 400
    not_approved = admin_client.post(url, {"confirm": True}, format="json")
    assert not_approved.status_code == 400
    assert not_approved.data["code"] == "not_approved"

    _approve(req, admin_user)

    # Insufficient wallet balance.
    wallet = AdvertisingWallet.objects.get(user=seller)
    wallet.balance = Decimal("1000.00")
    wallet.save(update_fields=["balance"])
    poor = admin_client.post(url, {"confirm": True}, format="json")
    assert poor.status_code == 400
    assert poor.data["code"] == "insufficient_wallet"
    assert not AdCampaign.objects.exists()
    wallet.balance = Decimal("5500.00")
    wallet.save(update_fields=["balance"])

    # Placement becomes unavailable after approval (Page identity removed).
    config = meta_config[0]
    config.default_page_id = ""
    config.save(update_fields=["default_page_id"])
    unavailable = admin_client.post(url, {"confirm": True}, format="json")
    assert unavailable.status_code == 400
    assert unavailable.data["code"] == "placement_unavailable"
    assert not AdCampaign.objects.exists()
    config.default_page_id = "100000000001"
    config.save(update_fields=["default_page_id"])

    # Inactive Meta configuration / no default account.
    config.is_active = False
    config.save(update_fields=["is_active"])
    no_config = admin_client.post(url, {"confirm": True}, format="json")
    assert no_config.status_code == 400
    assert no_config.data["code"] == "meta_not_configured"
    config.is_active = True
    config.save(update_fields=["is_active"])

    account = meta_config[1]
    account.is_default = False
    account.is_active = False
    account.save(update_fields=["is_default", "is_active"])
    no_account = admin_client.post(url, {"confirm": True}, format="json")
    assert no_account.status_code == 400
    assert no_account.data["code"] == "meta_not_configured"
    account.is_default = True
    account.is_active = True
    account.save(update_fields=["is_default", "is_active"])

    # Successful launch via API.
    dispatched = []
    monkeypatch.setattr(services, "dispatch_publish", lambda cid: dispatched.append(str(cid)))
    launched = admin_client.post(url, {"confirm": True}, format="json")
    assert launched.status_code == 201, launched.data
    campaign = AdCampaign.objects.get(request=req)
    assert launched.data["id"] == str(campaign.id)
    assert launched.data["status"] == "publishing"
    assert dispatched == [str(campaign.id)]
    req.refresh_from_db()
    assert req.status == AdvertisingRequest.Status.LAUNCHED

    # Second launch is idempotent: same campaign, no double reservation.
    wallet.refresh_from_db()
    before = (wallet.balance, wallet.reserved_balance, wallet.total_fees)
    again = admin_client.post(url, {"confirm": True}, format="json")
    assert again.status_code == 201
    assert again.data["id"] == str(campaign.id)
    wallet.refresh_from_db()
    assert (wallet.balance, wallet.reserved_balance, wallet.total_fees) == before
    assert AdCampaign.objects.count() == 1
    assert AdvertisingBudget.objects.count() == 1
    assert AdvertisingInvoice.objects.filter(kind="campaign").count() == 1


def test_launch_reserves_money_and_creates_meta_ready_records(
    admin_client, seller, admin_user, meta_config
):
    wallet = fund_wallet(seller, "6000")
    req = _req_for(seller, budget="5000", fund=False, daily_limit="2000")
    _approve(req, admin_user)
    response = admin_client.post(
        f"{ADMIN_API}/requests/{req.id}/launch/", {"confirm": True}, format="json"
    )
    assert response.status_code == 201, response.data

    wallet.refresh_from_db()
    assert wallet.balance == Decimal("500.00")
    assert wallet.reserved_balance == Decimal("5000.00")
    assert wallet.total_deposited == Decimal("6000.00")
    assert wallet.total_fees == Decimal("500.00")
    assert wallet.total_spent == Decimal("0.00")
    assert wallet.available_balance == Decimal("500.00")
    assert wallet.total_assets == Decimal("5500.00")

    campaign = AdCampaign.objects.get(request=req)
    assert campaign.objective == "OUTCOME_TRAFFIC"
    assert campaign.currency == "XAF"
    assert campaign.budget_total == Decimal("5000.00")
    assert campaign.daily_limit == Decimal("2000.00")
    assert campaign.start_time is not None and campaign.end_time is not None
    assert campaign.end_time - campaign.start_time == timedelta(days=7)
    assert campaign.start_time >= timezone.now() + timedelta(minutes=2)
    assert campaign.meta_account_id == meta_config[1].id
    assert campaign.status == "publishing"

    budget = AdvertisingBudget.objects.get(campaign=campaign)
    assert budget.status == "reserved"
    assert budget.allocated_amount == Decimal("5000.00")
    assert budget.daily_limit == Decimal("2000.00")
    assert budget.remaining_amount == Decimal("5000.00")
    assert budget.period_start == campaign.start_time

    ad_set = AdSet.objects.get(campaign=campaign)
    assert ad_set.meta_ad_set_id == ""
    assert ad_set.optimization_goal == "LINK_CLICKS"
    assert ad_set.billing_event == "IMPRESSIONS"
    assert ad_set.destination_type == "WEBSITE"
    assert ad_set.lifetime_budget_amount == Decimal("5000.00")
    assert ad_set.lifetime_budget_minor == 500000
    assert ad_set.currency == "XAF"
    assert ad_set.targeting["publisher_platforms"] == ["facebook", "instagram"]
    assert ad_set.targeting["facebook_positions"] == ["feed"]
    assert ad_set.targeting["instagram_positions"] == ["stream", "story"]
    assert ad_set.targeting["geo_locations"] == {"countries": ["CM"]}
    assert ad_set.status == "PAUSED"

    creative = AdCreative.objects.get(campaign=campaign)
    assert creative.kind == "image"
    assert creative.destination_url == "https://example.com/offer"
    assert creative.page_id == "100000000001"
    assert creative.instagram_user_id == "200000000002"
    assert creative.whatsapp_identity_id == ""
    assert creative.whatsapp_phone_number == ""
    assert creative.status == "pending"

    ad = Advertisement.objects.get(campaign=campaign)
    assert ad.status == "PAUSED"
    assert ad.meta_ad_id == ""

    placements = AdvertisingPlacement.objects.filter(campaign=campaign)
    assert set(placements.values_list("key", flat=True)) == {
        "facebook_feed",
        "instagram_feed",
        "instagram_stories",
    }
    assert all(row.is_available for row in placements)

    txns = AdvertisingTransaction.objects.filter(campaign=campaign).order_by("created_at")
    assert [t.kind for t in txns] == ["allocation", "service_fee"]
    assert txns[0].amount == Decimal("-5000.00")
    assert txns[0].balance_after == Decimal("1000.00")
    assert txns[0].reserved_after == Decimal("5000.00")
    assert txns[1].amount == Decimal("-500.00")
    assert txns[1].balance_after == Decimal("500.00")
    assert txns[1].reserved_after == Decimal("5000.00")

    invoice = AdvertisingInvoice.objects.get(campaign=campaign)
    assert invoice.kind == "campaign"
    assert invoice.amount == Decimal("5500.00")
    assert invoice.status == "paid"
    assert len(invoice.line_items) == 2
    assert invoice.line_items[0]["description"].startswith("Meta ad budget")
    assert invoice.line_items[1]["amount"] == "500.00"

    assert AdvertisingAuditLog.objects.filter(
        action="request.launched", entity_id=str(campaign.id)
    ).exists()


def test_launch_seller_owned_identity_never_falls_back_to_koraa_assets(
    seller, admin_user, meta_config
):
    campaign, req = _launched(
        seller,
        admin_user,
        identity_mode="seller_owned",
        seller_page_id="9000000001",
        seller_instagram_user_id="9000000002",
        seller_whatsapp_identity_id="9000000003",
    )
    creative = AdCreative.objects.get(campaign=campaign)
    assert creative.page_id == "9000000001"
    assert creative.instagram_user_id == "9000000002"

    # Seller-owned requests cannot use Koraa's WhatsApp phone fallback.
    config = meta_config[0]
    config.default_whatsapp_identity_id = ""
    config.default_whatsapp_phone_number = "+237640613698"
    config.save()
    from django.test import override_settings

    with override_settings(ADS_WHATSAPP_STATUS_ENABLED=True):
        req2 = _req_for(
            seller,
            placements=["instagram_stories", "whatsapp_status"],
            identity_mode="seller_owned",
            seller_page_id="9000000001",
            seller_instagram_user_id="9000000002",
            seller_whatsapp_identity_id="",
        )
        _approve(req2, admin_user)
        with pytest.raises(services.AdsError) as exc:
            services.launch_request(req2.id, actor=admin_user, confirm=True)
        assert exc.value.code == "meta_not_configured"

        req3 = _req_for(
            seller,
            placements=["instagram_stories", "whatsapp_status"],
            identity_mode="seller_owned",
            seller_page_id="9000000001",
            seller_instagram_user_id="9000000002",
            seller_whatsapp_identity_id="9000000009",
        )
        _approve(req3, admin_user)
        campaign3 = services.launch_request(req3.id, actor=admin_user, confirm=True)
        creative3 = AdCreative.objects.get(campaign=campaign3)
        assert creative3.whatsapp_identity_id == "9000000009"
        assert creative3.whatsapp_phone_number == ""


def test_launch_koraa_managed_whatsapp_uses_identity_then_phone_fallback(
    seller, admin_user, meta_config
):
    from django.test import override_settings

    with override_settings(ADS_WHATSAPP_STATUS_ENABLED=True):
        campaign, _ = _launched(
            seller,
            admin_user,
            placements=["facebook_feed", "instagram_stories", "whatsapp_status"],
        )
        creative = AdCreative.objects.get(campaign=campaign)
        assert creative.whatsapp_identity_id == "300000000003"
        assert creative.whatsapp_phone_number == ""
        ad_set = AdSet.objects.get(campaign=campaign)
        assert ad_set.targeting["publisher_platforms"] == [
            "facebook",
            "instagram",
            "whatsapp",
        ]
        assert ad_set.targeting["whatsapp_positions"] == ["status"]
        assert ad_set.targeting["instagram_positions"] == ["story"]

        config = meta_config[0]
        config.default_whatsapp_identity_id = ""
        config.default_whatsapp_phone_number = "+237640613698"
        config.save()
        campaign2, _ = _launched(
            seller,
            admin_user,
            placements=["instagram_stories", "whatsapp_status"],
        )
        creative2 = AdCreative.objects.get(campaign=campaign2)
        assert creative2.whatsapp_identity_id == ""
        assert creative2.whatsapp_phone_number == "+237640613698"


# ── Meta publishing worker ───────────────────────────────────────────────────


def test_publish_image_creates_paused_hierarchy_and_persists_ids(
    seller, admin_user, meta_config, fake_meta
):
    campaign, req = _launched(seller, admin_user)
    outcome = services.publish_campaign_to_meta(campaign.id)
    assert outcome == {"ok": True, "status": "paused"}

    client = fake_meta.instances[-1]
    names = [call[0] for call in client.calls]
    assert names == [
        "create_campaign",
        "upload_image",
        "create_ad_set",
        "create_ad_creative",
        "create_ad",
    ]
    create_campaign = client.calls[0]
    assert create_campaign[1] == "act_1150852111057702"
    assert create_campaign[2]["objective"] == "OUTCOME_TRAFFIC"
    assert create_campaign[2]["status"] == "PAUSED"
    assert create_campaign[2]["special_ad_categories"] == []

    upload_image = client.calls[1]
    assert upload_image[1] == "act_1150852111057702"
    assert upload_image[2] > 0
    assert upload_image[3].endswith(".png")

    ad_set_payload = client.calls[2][2]
    assert ad_set_payload["campaign_id"] == "meta_campaign_1"
    assert ad_set_payload["status"] == "PAUSED"
    assert ad_set_payload["optimization_goal"] == "LINK_CLICKS"
    assert ad_set_payload["billing_event"] == "IMPRESSIONS"
    assert ad_set_payload["destination_type"] == "WEBSITE"
    assert ad_set_payload["lifetime_budget"] == "500000"
    assert ad_set_payload["targeting"]["publisher_platforms"] == ["facebook", "instagram"]

    creative_payload = client.calls[3][2]
    story = creative_payload["object_story_spec"]
    assert story["page_id"] == "100000000001"
    assert story["instagram_user_id"] == "200000000002"
    assert story["link_data"]["image_hash"] == "img_hash_1"
    assert story["link_data"]["link"] == "https://example.com/offer"
    assert story["link_data"]["message"] == "Order your pair today."
    assert story["link_data"]["name"] == "Fresh sneakers in Buea"
    assert story["link_data"]["call_to_action"]["type"] == "SHOP_NOW"
    assert "wamo_whatsapp_identity_spec" not in creative_payload

    ad_payload = client.calls[4][2]
    assert ad_payload["adset_id"] == "meta_adset_1"
    assert ad_payload["creative"] == {"creative_id": "meta_creative_1"}
    assert ad_payload["status"] == "PAUSED"

    campaign.refresh_from_db()
    assert campaign.status == "paused"
    assert campaign.meta_status == "PAUSED"
    assert campaign.meta_campaign_id == "meta_campaign_1"
    assert campaign.publish_attempts == 1
    assert campaign.published_at is not None
    assert campaign.last_error == ""
    budget = AdvertisingBudget.objects.get(campaign=campaign)
    assert budget.status == "active"
    ad_set = AdSet.objects.get(campaign=campaign)
    assert ad_set.meta_ad_set_id == "meta_adset_1"
    assert ad_set.status == "PAUSED"
    creative = AdCreative.objects.get(campaign=campaign)
    assert creative.meta_creative_id == "meta_creative_1"
    assert creative.image_hash == "img_hash_1"
    assert creative.status == "created"
    ad = Advertisement.objects.get(campaign=campaign)
    assert ad.meta_ad_id == "meta_ad_1"
    assert ad.status == "PAUSED"
    assert AdvertisingAuditLog.objects.filter(action="campaign.published_paused").exists()

    # Publishing again is a no-op and makes no further Meta calls.
    again = services.publish_campaign_to_meta(campaign.id)
    assert again == {"ok": True, "status": "already_created"}
    assert len(fake_meta.instances) == 1


def test_publish_video_uploads_and_waits_for_processing(
    seller, admin_user, meta_config, fake_meta, monkeypatch
):
    monkeypatch.setattr("apps.ads.services.time.sleep", lambda seconds: None)
    fake_meta.video_statuses = ["processing", "ready"]
    media = make_media(seller, kind="video")
    campaign, _ = _launched(seller, admin_user, media=media)
    outcome = services.publish_campaign_to_meta(campaign.id)
    assert outcome == {"ok": True, "status": "paused"}
    client = fake_meta.instances[-1]
    names = [call[0] for call in client.calls]
    assert names[:3] == ["create_campaign", "upload_video", "get_video_status"]
    assert names[3:] == ["get_video_status", "create_ad_set", "create_ad_creative", "create_ad"]
    upload = client.calls[1]
    assert upload[4] == "Fresh sneakers in Buea"
    story = [c for c in client.calls if c[0] == "create_ad_creative"][0][2][
        "object_story_spec"
    ]
    assert story["video_data"]["video_id"] == "video_1"
    creative = AdCreative.objects.get(campaign=campaign)
    assert creative.video_id == "video_1"


def test_publish_video_processing_failure_marks_campaign_failed(
    seller, admin_user, meta_config, fake_meta, monkeypatch
):
    monkeypatch.setattr("apps.ads.services.time.sleep", lambda seconds: None)
    fake_meta.video_statuses = ["error"]
    campaign, _ = _launched(seller, admin_user, media=make_media(seller, kind="video"))
    outcome = services.publish_campaign_to_meta(campaign.id)
    assert outcome["ok"] is False
    assert outcome["status"] == "failed"
    campaign.refresh_from_db()
    assert campaign.status == "failed"
    assert campaign.last_error
    assert "video" in campaign.last_error.lower()
    creative = AdCreative.objects.get(campaign=campaign)
    assert creative.status == "failed"
    assert not AdSet.objects.filter(campaign=campaign).first().meta_ad_set_id


def test_publish_partial_failure_resumes_without_duplicates(
    seller, admin_user, meta_config, fake_meta
):
    campaign, _ = _launched(seller, admin_user)
    fake_meta.fail_on = "create_ad_set"
    fake_meta.failure_exception = meta.MetaUnavailable("Meta is down")
    first = services.publish_campaign_to_meta(campaign.id)
    assert first["ok"] is False
    assert first["status"] == "failed"
    assert first["retryable"] is True
    campaign.refresh_from_db()
    assert campaign.status == "failed"
    assert campaign.meta_campaign_id == "meta_campaign_1"
    assert "could not be reached" in campaign.last_error
    creative = AdCreative.objects.get(campaign=campaign)
    assert creative.image_hash == "img_hash_1"
    assert creative.status == "failed"
    assert not AdSet.objects.get(campaign=campaign).meta_ad_set_id

    # Operator retry resumes at the missing Ad Set stage.
    fake_meta.fail_on = None
    AdCampaign.objects.filter(pk=campaign.id).update(
        status=AdCampaign.Status.PUBLISHING, last_error=""
    )
    second = services.publish_campaign_to_meta(campaign.id)
    assert second == {"ok": True, "status": "paused"}
    first_client, second_client = fake_meta.instances
    assert [c[0] for c in first_client.calls] == [
        "create_campaign",
        "upload_image",
        "create_ad_set",
    ]
    assert [c[0] for c in second_client.calls] == [
        "create_ad_set",
        "create_ad_creative",
        "create_ad",
    ]
    campaign.refresh_from_db()
    assert campaign.status == "paused"
    assert AdCampaign.objects.count() == 1
    assert AdSet.objects.count() == 1


@pytest.mark.parametrize(
    "failure,expected_retryable,expected_fragment",
    [
        (meta.MetaAuthError("Session expired"), False, "authorization"),
        (meta.MetaPermissionError("No permission"), False, "permission"),
        (RuntimeError("boom with secret-ish detail"), False, "unexpected error"),
    ],
)
def test_publish_error_handling_strings_are_safe(
    seller, admin_user, meta_config, fake_meta, failure, expected_retryable, expected_fragment
):
    campaign, _ = _launched(seller, admin_user)
    fake_meta.fail_on = "create_campaign"
    fake_meta.failure_exception = failure
    outcome = services.publish_campaign_to_meta(campaign.id)
    assert outcome["ok"] is False
    assert outcome["status"] == "failed"
    assert outcome["retryable"] is expected_retryable
    assert expected_fragment in outcome["error"]
    assert "secret-ish" not in outcome["error"]
    campaign.refresh_from_db()
    assert campaign.status == "failed"
    assert campaign.last_error == outcome["error"]
    assert AdvertisingAuditLog.objects.filter(action="campaign.publish_failed").exists()


def test_publish_rejects_currency_mismatch(seller, admin_user, meta_config, fake_meta):
    campaign, _ = _launched(seller, admin_user)
    account = meta_config[1]
    account.currency = "USD"
    account.save(update_fields=["currency"])
    outcome = services.publish_campaign_to_meta(campaign.id)
    assert outcome["ok"] is False
    assert "currency" in outcome["error"].lower()
    campaign.refresh_from_db()
    assert campaign.status == "failed"
    assert fake_meta.instances == []


def test_publish_does_nothing_after_admin_stop(seller, admin_user, meta_config, fake_meta):
    campaign, _ = _launched(seller, admin_user)
    services.stop_campaign(campaign.id, actor=admin_user)
    campaign.refresh_from_db()
    assert campaign.status == "stopped"
    outcome = services.publish_campaign_to_meta(campaign.id)
    assert outcome == {"ok": True, "status": "stopped"}
    assert fake_meta.instances == []
    assert campaign.meta_campaign_id == ""
    wallet = AdvertisingWallet.objects.get(user=seller)
    assert wallet.reserved_balance == Decimal("0.00")
    assert wallet.balance == Decimal("5000.00")


# ── Campaign operator controls ───────────────────────────────────────────────


def test_pause_and_resume_call_meta_in_safe_order(seller, admin_user, meta_config, fake_meta):
    campaign, _ = make_published_campaign(seller, budget="5000")
    services.resume_campaign(campaign.id, actor=admin_user)
    campaign.refresh_from_db()
    assert campaign.status == "active"

    paused = services.pause_campaign(campaign.id, actor=admin_user, reason="admin")
    assert paused.status == "paused"
    assert paused.pause_reason == "admin"
    assert paused.meta_status == "PAUSED"
    pause_client = fake_meta.instances[-1]
    assert [(c[1], c[2], c[3]) for c in pause_client.calls] == [
        ("meta_ad_1", "PAUSED", "pause_ad"),
        ("meta_adset_1", "PAUSED", "pause_ad_set"),
        ("meta_campaign_1", "PAUSED", "pause_campaign"),
    ]
    assert AdSet.objects.get(campaign=campaign).status == "PAUSED"
    assert Advertisement.objects.get(campaign=campaign).status == "PAUSED"

    resumed = services.resume_campaign(campaign.id, actor=admin_user)
    assert resumed.status == "active"
    assert resumed.pause_reason == ""
    resume_client = fake_meta.instances[-1]
    assert resume_client is not pause_client
    assert [(c[1], c[2], c[3]) for c in resume_client.calls] == [
        ("meta_campaign_1", "ACTIVE", "resume_campaign"),
        ("meta_adset_1", "ACTIVE", "resume_ad_set"),
        ("meta_ad_1", "ACTIVE", "resume_ad"),
    ]
    assert AdSet.objects.get(campaign=campaign).status == "ACTIVE"
    assert Advertisement.objects.get(campaign=campaign).status == "ACTIVE"


def test_pause_remote_failure_leaves_local_state_active(seller, admin_user, meta_config, fake_meta):
    campaign, _ = make_published_campaign(seller, budget="5000")
    services.resume_campaign(campaign.id, actor=admin_user)
    fake_meta.fail_on = "update_status:pause_ad"
    fake_meta.failure_exception = meta.MetaUnavailable("down")
    with pytest.raises(services.AdsError) as exc:
        services.pause_campaign(campaign.id, actor=admin_user)
    assert exc.value.status_code == 503
    assert exc.value.code == "meta_error"
    campaign.refresh_from_db()
    assert campaign.status == "active"


def test_resume_respects_daily_limit_and_override(
    seller, admin_user, meta_config, fake_meta
):
    campaign, _ = make_published_campaign(seller, budget="5000", daily_limit="1000")
    AdCampaign.objects.filter(pk=campaign.id).update(
        status=AdCampaign.Status.PAUSED_DAILY_LIMIT, pause_reason="daily_limit"
    )
    from apps.ads.models import AdvertisingReport

    AdvertisingReport.objects.create(
        campaign=campaign,
        date=timezone.localdate(),
        spend=Decimal("1000.00"),
        billable_spend=Decimal("1000.00"),
    )
    with pytest.raises(services.AdsError) as exc:
        services.resume_campaign(campaign.id, actor=admin_user)
    assert exc.value.code == "daily_limit_reached"

    resumed = services.resume_campaign(campaign.id, actor=admin_user, ignore_daily_limit=True)
    assert resumed.status == "active"
    assert resumed.daily_limit_override_date == timezone.localdate()

    # A manual pause clears the override marker.
    services.pause_campaign(campaign.id, actor=admin_user)
    campaign.refresh_from_db()
    assert campaign.daily_limit_override_date is None


def test_admin_settings_daily_limit_validation(admin_client, seller, admin_user, meta_config, fake_meta):
    campaign, _ = make_published_campaign(seller, budget="5000")
    url = f"{ADMIN_API}/campaigns/{campaign.id}/settings/"
    for value in ("0", "5000.50", "6000", "-5"):
        response = admin_client.patch(url, {"daily_limit": value}, format="json")
        assert response.status_code == 400, (value, response.status_code, response.data)
    response = admin_client.patch(url, {"daily_limit": "2000"}, format="json")
    assert response.status_code == 200, response.data
    assert response.data["daily_limit"] == "2000.00"
    assert response.data["budget"]["daily_limit"] == "2000.00"
    campaign.refresh_from_db()
    assert campaign.daily_limit == Decimal("2000.00")
    assert AdvertisingAuditLog.objects.filter(action="campaign.daily_limit_updated").exists()

    cleared = admin_client.patch(url, {"daily_limit": None}, format="json")
    assert cleared.status_code == 200
    assert cleared.data["daily_limit"] is None

    import uuid

    assert admin_client.patch(
        f"{ADMIN_API}/campaigns/{uuid.uuid4()}/settings/", {"daily_limit": "1000"}, format="json"
    ).status_code == 404


def test_stop_active_campaign_pauses_remote_and_releases_unused_budget(
    seller, admin_user, meta_config, fake_meta
):
    campaign, _ = make_published_campaign(seller, budget="5000")
    services.resume_campaign(campaign.id, actor=admin_user)
    services.apply_campaign_report(
        campaign.id,
        timezone.localdate(),
        {"spend": "1500", "impressions": 1000, "clicks": 20, "link_clicks": 10},
    )
    wallet = AdvertisingWallet.objects.get(user=seller)
    wallet.refresh_from_db()
    assert wallet.reserved_balance == Decimal("3500.00")
    assert wallet.total_spent == Decimal("1500.00")
    campaign = services.stop_campaign(campaign.id, actor=admin_user)
    assert campaign.status == "stopped"
    assert campaign.pause_reason == "stopped"
    assert campaign.completed_at is not None
    stop_client = fake_meta.instances[-1]
    assert [c[0] for c in stop_client.calls] == ["update_status"] * 3
    wallet.refresh_from_db()
    assert wallet.balance == Decimal("3500.00")
    assert wallet.reserved_balance == Decimal("0.00")
    assert wallet.total_assets == Decimal("3500.00")
    budget = AdvertisingBudget.objects.get(campaign=campaign)
    assert budget.status == "released"
    assert budget.released_amount == Decimal("3500.00")
    assert budget.spent_amount == Decimal("1500.00")
    assert budget.remaining_amount == Decimal("0.00")
    releases = AdvertisingTransaction.objects.filter(
        campaign=campaign, kind="release"
    )
    assert releases.count() == 1
    assert releases.get().amount == Decimal("3500.00")
    assert releases.get().balance_after == Decimal("3500.00")
    assert AdvertisingAuditLog.objects.filter(action="campaign.stopped").exists()

    # Stopping twice is idempotent and does not release twice.
    again = services.stop_campaign(campaign.id, actor=admin_user)
    assert again.status == "stopped"
    wallet.refresh_from_db()
    assert wallet.balance == Decimal("3500.00")

    # Completing a stopped campaign is a no-op and preserves terminal state.
    completed_stopped = services.complete_campaign(campaign.id, actor=admin_user)
    assert completed_stopped.status == "stopped"
    # Completed campaigns cannot be stopped.
    AdCampaign.objects.filter(pk=campaign.id).update(status=AdCampaign.Status.COMPLETED)
    with pytest.raises(services.AdsError) as exc:
        services.stop_campaign(campaign.id, actor=admin_user)
    assert exc.value.code == "already_completed"


def test_complete_campaign_pauses_remote_and_releases_funds(
    seller, admin_user, meta_config, fake_meta
):
    campaign, _ = make_published_campaign(seller, budget="5000")
    services.resume_campaign(campaign.id, actor=admin_user)
    services.apply_campaign_report(
        campaign.id,
        timezone.localdate(),
        {"spend": "2000", "impressions": 1000, "clicks": 10, "link_clicks": 5},
    )

    completed = services.complete_campaign(campaign.id, actor=admin_user, reason="admin_completed")
    assert completed.status == "completed"
    assert completed.pause_reason == "admin_completed"
    assert completed.meta_status == "PAUSED"
    assert completed.completed_at is not None
    complete_client = fake_meta.instances[-1]
    assert [c[0] for c in complete_client.calls] == ["update_status"] * 3
    wallet = AdvertisingWallet.objects.get(user=seller)
    assert wallet.balance == Decimal("3000.00")
    assert wallet.reserved_balance == Decimal("0.00")
    assert wallet.total_spent == Decimal("2000.00")
    assert AdvertisingAuditLog.objects.filter(action="campaign.completed").exists()

    # Completing a paused campaign does not call Meta again.
    second, _ = make_published_campaign(seller, budget="2000")
    instances_before = len(fake_meta.instances)
    done = services.complete_campaign(second.id, actor=admin_user, reason="schedule_ended")
    assert done.status == "completed"
    # make_published_campaign created at least one client; complete on a
    # paused campaign must not construct another one for remote calls.
    assert len(fake_meta.instances) == instances_before
    wallet.refresh_from_db()
    assert wallet.reserved_balance == Decimal("0.00")


def test_admin_campaign_actions_api_pause_resume_stop_complete_and_errors(
    admin_client, seller, admin_user, meta_config, fake_meta
):
    campaign, _ = make_published_campaign(seller, budget="5000")
    base = f"{ADMIN_API}/campaigns/{campaign.id}/actions"
    assert admin_client.post(f"{base}/bogus/").status_code == 404
    import uuid

    assert admin_client.post(f"{ADMIN_API}/campaigns/{uuid.uuid4()}/actions/pause/").status_code == 404

    resumed = admin_client.post(f"{base}/resume/", {}, format="json")
    assert resumed.status_code == 200
    assert resumed.data["status"] == "active"

    paused = admin_client.post(f"{base}/pause/", {}, format="json")
    assert paused.status_code == 200
    assert paused.data["status"] == "paused"
    assert paused.data["pause_reason"] == "admin"

    # Remote failure surfaces as safe 503, not a raw provider error.
    fake_meta.fail_on = "update_status:resume_ad"
    fake_meta.failure_exception = meta.MetaUnavailable("provider detail")
    failed = admin_client.post(f"{base}/resume/", {}, format="json")
    assert failed.status_code == 503
    assert failed.data["code"] == "meta_error"
    assert "provider detail" not in failed.data["error"]
    fake_meta.fail_on = None

    completed = admin_client.post(f"{base}/complete/", {}, format="json")
    assert completed.status_code == 200
    assert completed.data["status"] == "completed"

    stopped = admin_client.post(f"{base}/stop/", {}, format="json")
    assert stopped.status_code == 400
    assert stopped.data["code"] == "already_completed"


def test_admin_campaign_action_resume_with_daily_limit_override(
    admin_client, seller, admin_user, meta_config, fake_meta
):
    campaign, _ = make_published_campaign(seller, budget="5000", daily_limit="1000")
    from apps.ads.models import AdvertisingReport

    AdvertisingReport.objects.create(
        campaign=campaign,
        date=timezone.localdate(),
        spend=Decimal("1000.00"),
        billable_spend=Decimal("1000.00"),
    )
    AdCampaign.objects.filter(pk=campaign.id).update(
        status=AdCampaign.Status.PAUSED_DAILY_LIMIT, pause_reason="daily_limit"
    )
    url = f"{ADMIN_API}/campaigns/{campaign.id}/actions/resume/"
    blocked = admin_client.post(url, {}, format="json")
    assert blocked.status_code == 400
    assert blocked.data["code"] == "daily_limit_reached"
    allowed = admin_client.post(url, {"override_daily_limit": True}, format="json")
    assert allowed.status_code == 200, allowed.data
    assert allowed.data["status"] == "active"
    assert allowed.data["daily_limit_override_date"] == str(timezone.localdate())


def test_admin_retry_publish_sync_and_refresh_review_actions(
    admin_client, seller, admin_user, meta_config, fake_meta, monkeypatch
):
    campaign, _ = _launched(seller, admin_user)
    AdCampaign.objects.filter(pk=campaign.id).update(
        status=AdCampaign.Status.FAILED, last_error="old error"
    )
    dispatched = []
    monkeypatch.setattr(services, "dispatch_publish", lambda cid: dispatched.append(str(cid)))
    retried = admin_client.post(
        f"{ADMIN_API}/campaigns/{campaign.id}/actions/retry-publish/", {}, format="json"
    )
    assert retried.status_code == 200
    assert retried.data["status"] == "publishing"
    assert retried.data["last_error"] == ""
    assert dispatched == [str(campaign.id)]
    campaign.refresh_from_db()
    assert campaign.publish_attempts == 0

    # Retry is only allowed when failed/publishing.
    AdCampaign.objects.filter(pk=campaign.id).update(status=AdCampaign.Status.PAUSED)
    refused = admin_client.post(
        f"{ADMIN_API}/campaigns/{campaign.id}/actions/retry-publish/", {}, format="json"
    )
    assert refused.status_code == 400
    assert refused.data["code"] == "invalid_status"
    AdCampaign.objects.filter(pk=campaign.id).update(status=AdCampaign.Status.PUBLISHING)

    # Publish then exercise sync + refresh-review actions.
    AdCampaign.objects.filter(pk=campaign.id).update(status=AdCampaign.Status.PUBLISHING)
    services.publish_campaign_to_meta(campaign.id)
    services.resume_campaign(campaign.id, actor=admin_user)
    from .conftest import set_insight_rows

    today = timezone.localdate()
    set_insight_rows(
        [
            {
                "date_start": today.isoformat(),
                "date_stop": today.isoformat(),
                "impressions": "1200",
                "reach": "900",
                "clicks": "30",
                "spend": "450.5",
                "actions": [{"action_type": "link_click", "value": "21"}],
            }
        ]
    )
    synced = admin_client.post(
        f"{ADMIN_API}/campaigns/{campaign.id}/actions/sync/", {}, format="json"
    )
    assert synced.status_code == 200
    assert synced.data["outcome"]["ok"] is True
    assert synced.data["campaign"]["spent"] == "450.50"
    assert synced.data["campaign"]["impressions"] == 1200

    review = admin_client.post(
        f"{ADMIN_API}/campaigns/{campaign.id}/actions/refresh-review/", {}, format="json"
    )
    assert review.status_code == 200
    assert review.data["outcome"]["effective_status"] == "ACTIVE"
    assert review.data["campaign"]["delivery_status"] == "ACTIVE"
    ad = Advertisement.objects.get(campaign=campaign)
    assert ad.review_status == "APPROVED"
    assert ad.delivery_status == "ACTIVE"


def test_admin_campaign_detail_has_ops_context_without_secrets(
    admin_client, seller, admin_user, meta_config, fake_meta
):
    campaign, _ = make_published_campaign(seller, budget="5000")
    services.apply_campaign_report(
        campaign.id,
        timezone.localdate(),
        {"spend": "100", "impressions": 10, "clicks": 1},
    )
    MetaIntegrationLog.objects.create(
        configuration=meta_config[0],
        ad_account=meta_config[1],
        campaign=campaign,
        action="create_campaign",
        method="POST",
        endpoint="/v27.0/act_1/campaigns",
        status_code=200,
        ok=True,
    )
    response = admin_client.get(f"{ADMIN_API}/campaigns/{campaign.id}/")
    assert response.status_code == 200
    data = response.data
    assert data["user"]["email"] == "seller@koraa.test"
    assert data["request_id"] == str(campaign.request_id)
    assert data["meta_campaign_id"] == "meta_campaign_1"
    assert data["ad_set"]["meta_ad_set_id"] == "meta_adset_1"
    assert data["ad"]["meta_ad_id"] == "meta_ad_1"
    assert data["creative"]["meta_creative_id"] == "meta_creative_1"
    assert len(data["reports"]) == 1
    assert len(data["transactions"]) == 3
    assert {row["kind"] for row in data["transactions"]} == {
        "allocation", "service_fee", "spend"
    }
    assert len(data["integration_logs"]) == 1
    assert len(data["audit_logs"]) >= 1
    assert len(data["invoices"]) == 1
    assert "EAAB_fake_token" not in str(data)
    assert "access_token" not in str(data)

    listing = admin_client.get(f"{ADMIN_API}/campaigns/?search=seller@koraa")
    assert listing.status_code == 200
    assert listing.data["count"] == 1
    assert listing.data["results"][0]["report_count"] == 1
    assert listing.data["results"][0]["can_retry_publish"] is False
    assert admin_client.get(f"{ADMIN_API}/campaigns/?status=failed").data["count"] == 0


def test_admin_finance_wallets_refund_and_ledger_endpoints(
    admin_client, seller, admin_user, meta_config, monkeypatch
):
    wallet = fund_wallet(seller, "5000")
    wallet_url = f"{ADMIN_API}/wallets/{wallet.id}/refund/"

    # Refunds disabled by default.
    disabled = admin_client.post(
        wallet_url, {"amount": "1000", "phone": "670000001"}, format="json"
    )
    assert disabled.status_code == 503
    assert disabled.data["code"] == "refunds_disabled"

    wallets = admin_client.get(f"{ADMIN_API}/wallets/?search=seller@koraa")
    assert wallets.status_code == 200
    assert wallets.data["count"] == 1
    assert wallets.data["results"][0]["balance"] == "5000.00"

    # Enable and refund with idempotency key.
    from django.conf import settings as django_settings
    from apps.payments import fapshi

    monkeypatch.setattr(fapshi, "payout", lambda **kwargs: "payout_123")
    monkeypatch.setattr(django_settings, "ADS_ENABLE_REFUNDS", True)
    refunded = admin_client.post(
        wallet_url,
        {"amount": "1500", "phone": "670000001", "reason": "Seller request"},
        format="json",
        headers={"Idempotency-Key": "admin-refund-1"},
    )
    assert refunded.status_code == 200, refunded.data
    assert refunded.data["refund"]["status"] == "completed"
    assert refunded.data["wallet"]["balance"] == "3500.00"

    reused = admin_client.post(
        wallet_url,
        {"amount": "1500", "phone": "670000001"},
        format="json",
        headers={"Idempotency-Key": "admin-refund-1"},
    )
    assert reused.status_code == 200
    assert reused.data["refund"]["reused"] is True
    wallet.refresh_from_db()
    assert wallet.balance == Decimal("3500.00")

    # Finance aggregates and list endpoints.
    finance = admin_client.get(f"{ADMIN_API}/finance/")
    assert finance.status_code == 200
    assert finance.data["wallets"]["total_balance"] == Decimal("3500.00")
    assert finance.data["wallets"]["total_refunded"] == Decimal("1500.00")
    assert finance.data["wallets"]["total_deposited"] == Decimal("5000.00")
    assert finance.data["currency"] == "XAF"
    assert any(row["kind"] == "refund" for row in finance.data["transactions"])

    txns = admin_client.get(f"{ADMIN_API}/transactions/?kind=refund")
    assert txns.status_code == 200
    assert txns.data["count"] == 1
    assert txns.data["results"][0]["user"]["email"] == "seller@koraa.test"
    assert "amount" in txns.data["results"][0]

    invoices = admin_client.get(f"{ADMIN_API}/invoices/?search=KRA")
    assert invoices.status_code == 200
    assert invoices.data["count"] >= 1
    assert invoices.data["results"][0]["user"]["email"] == "seller@koraa.test"

    # Top-up list endpoint works (no top-up rows yet).
    topups = admin_client.get(f"{ADMIN_API}/topups/")
    assert topups.status_code == 200
    assert topups.data["count"] == 0

    # Missing wallet on refund.
    import uuid

    missing = admin_client.post(
        f"{ADMIN_API}/wallets/{uuid.uuid4()}/refund/",
        {"amount": "1000", "phone": "670000001"},
        format="json",
    )
    assert missing.status_code == 404
