"""FX bridging between the XAF Ads wallet and USD Meta ad accounts.

Production Meta ad accounts settle in USD while sellers fund an XAF wallet.
These tests cover quote lookup, downward rounding, frozen launch snapshots,
reporting reconciliation and the operator FX-rate API.
"""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.ads import fx, meta, services
from apps.ads.models import (
    AdCampaign,
    AdSet,
    AdvertisingAuditLog,
    AdvertisingBudget,
    AdvertisingFxRate,
    AdvertisingInvoice,
    AdvertisingReport,
    AdvertisingTransaction,
    AdvertisingWallet,
    MetaAdAccount,
)

from .conftest import (
    ADMIN_API,
    FakeMetaClient,
    fund_wallet,
    make_published_campaign,
    make_user,
    set_insight_rows,
    submit_request_via_service,
)

pytestmark = pytest.mark.django_db


def _use_usd_account(meta_config, *, default=True):
    config, xaf = meta_config
    if default:
        MetaAdAccount.objects.filter(pk=xaf.pk).update(is_default=False)
    usd = MetaAdAccount.objects.create(
        configuration=config,
        ad_account_id="act_1196401189790535",
        name="Koraa Ads USD",
        currency="USD",
        timezone="Africa/Douala",
        is_active=True,
        is_default=default,
    )
    return usd


def _make_rate(rate="600", *, base="USD", quote="XAF", hours=24, active=True):
    now = timezone.now()
    return AdvertisingFxRate.objects.create(
        base_currency=base,
        quote_currency=quote,
        rate=Decimal(str(rate)),
        source="manual",
        fetched_at=now,
        expires_at=now + timedelta(hours=hours),
        is_active=active,
    )


def _req(seller, *, budget="5000"):
    total = Decimal(str(budget)) * Decimal("1.10")
    fund_wallet(seller, total)
    return submit_request_via_service(seller, ad_budget=str(budget))


def _approve(req, admin_user):
    return services.decide_request(request_id=req.id, actor=admin_user, decision="approve")


# ── FX helpers ───────────────────────────────────────────────────────────────


def test_fx_quote_lookup_identity_expiry_and_rounding():
    identity = fx.get_fx_quote("XAF", "XAF")
    assert identity.is_identity is True
    assert identity.rate == Decimal("1")
    assert identity.convert(Decimal("12.50"), "XAF", "XAF") == Decimal("12.50")

    with pytest.raises(fx.FxError):
        fx.get_fx_quote("XAF", "USD")

    now = timezone.now()
    expired = AdvertisingFxRate.objects.create(
        base_currency="USD",
        quote_currency="XAF",
        rate=Decimal("500"),
        source="manual",
        fetched_at=now - timedelta(days=2),
        expires_at=now - timedelta(hours=1),
        is_active=True,
    )
    inactive = _make_rate("550", active=False)
    with pytest.raises(fx.FxError):
        fx.get_fx_quote("XAF", "USD")
    assert expired.pk != inactive.pk

    live = _make_rate("601")
    quote = fx.get_fx_quote("XAF", "USD")
    assert quote.rate == Decimal("601.00000000")
    assert (quote.base_currency, quote.quote_currency) == ("USD", "XAF")
    # Pair lookup works in both directions.
    assert fx.get_fx_quote("USD", "XAF").rate == quote.rate

    # Budget conversion rounds DOWN to Meta minor units: 5000 / 601 = 8.319...
    amount, minor = fx.convert_budget_to_meta("5000", "XAF", "USD", quote)
    assert amount == Decimal("8.31")
    assert minor == 831

    # Spend conversion rounds DOWN to wallet whole units: 1.01 * 601 = 607.01.
    assert fx.convert_spend_to_wallet("1.01", "XAF", "USD", quote) == Decimal("607")

    # Same-currency reports keep 0.01 precision for legacy partial XAF spends.
    assert fx.convert_spend_to_wallet(
        Decimal("150.75"), "XAF", "XAF", fx.identity_quote("XAF")
    ) == Decimal("150.75")

    # Invalid amount/currency combinations are rejected.
    with pytest.raises(fx.FxError):
        quote.convert("10", "EUR", "XAF")
    with pytest.raises(fx.FxError):
        fx.normalize_currency("US")


# ── Launch with cross-currency FX snapshot ───────────────────────────────────


def test_launch_usd_account_freeze_fx_snapshot_and_records(
    seller, admin_user, meta_config, fake_meta
):
    usd = _use_usd_account(meta_config)
    rate = services.create_fx_rate(
        data={
            "base_currency": "USD",
            "quote_currency": "XAF",
            "rate": "600",
            "source": "manual",
            "expires_at": timezone.now() + timedelta(hours=12),
        },
        actor=admin_user,
    )
    req = _req(seller, budget="5000")
    _approve(req, admin_user)
    campaign = services.launch_request(req.id, actor=admin_user, confirm=True)

    assert campaign.meta_account_id == usd.pk
    assert campaign.currency == "XAF"
    assert campaign.meta_currency == "USD"
    assert campaign.fx_base_currency == "USD"
    assert campaign.fx_quote_currency == "XAF"
    assert campaign.fx_rate == Decimal("600.00000000")
    assert campaign.fx_source == "manual"
    assert campaign.fx_fetched_at is not None
    assert campaign.fx_expires_at == rate.expires_at
    # 5000 / 600 = 8.333... -> 8.33 USD = 833 minor units.
    assert campaign.meta_budget_amount == Decimal("8.33")
    assert campaign.meta_budget_minor == 833
    assert campaign.budget_total == Decimal("5000.00")

    wallet = AdvertisingWallet.objects.get(user=seller)
    assert wallet.balance == Decimal("0.00")
    assert wallet.reserved_balance == Decimal("5000.00")
    assert wallet.total_fees == Decimal("500.00")

    ad_set = AdSet.objects.get(campaign=campaign)
    assert ad_set.currency == "USD"
    assert ad_set.lifetime_budget_amount == Decimal("8.33")
    assert ad_set.lifetime_budget_minor == 833

    txns = AdvertisingTransaction.objects.filter(campaign=campaign).order_by("created_at")
    allocation, fee = list(txns)
    for txn in (allocation, fee):
        assert txn.metadata["meta_currency"] == "USD"
        assert txn.metadata["meta_budget_amount"] == "8.33"
        assert txn.metadata["meta_budget_minor"] == 833
        assert txn.metadata["fx_base_currency"] == "USD"
        assert txn.metadata["fx_quote_currency"] == "XAF"
        assert txn.metadata["fx_rate"] == "600.00000000"
        assert txn.metadata["fx_source"] == "manual"
    assert fee.metadata["fee_percent"] == "10.00"

    invoice = AdvertisingInvoice.objects.get(campaign=campaign)
    assert invoice.amount == Decimal("5500.00")
    assert "8.33 USD" in invoice.line_items[0]["description"]
    assert invoice.metadata["meta_budget_minor"] == 833
    assert invoice.metadata["fx_rate"] == "600.00000000"

    audit = AdvertisingAuditLog.objects.get(action="request.launched", entity_id=str(campaign.id))
    assert audit.metadata["wallet_currency"] == "XAF"
    assert audit.metadata["meta_currency"] == "USD"
    assert audit.metadata["meta_budget_minor"] == 833
    assert audit.metadata["fx_quote_currency"] == "XAF"

    # Publish uses the frozen Meta minor budget even after the quote table
    # changes or expires. Meta objects are created PAUSED.
    AdvertisingFxRate.objects.update(is_active=False)
    outcome = services.publish_campaign_to_meta(campaign.id)
    assert outcome == {"ok": True, "status": "paused"}
    client = fake_meta.instances[-1]
    ad_set_calls = [c for c in client.calls if c[0] == "create_ad_set"]
    assert len(ad_set_calls) == 1
    assert ad_set_calls[0][1] == "act_1196401189790535"
    assert ad_set_calls[0][2]["lifetime_budget"] == "833"
    assert ad_set_calls[0][2]["status"] == "PAUSED"

    # Idempotent relaunch never reserves a second budget or creates a new invoice.
    again = services.launch_request(req.id, actor=admin_user, confirm=True)
    assert again.pk == campaign.pk
    wallet.refresh_from_db()
    assert wallet.balance == Decimal("0.00")
    assert wallet.reserved_balance == Decimal("5000.00")
    assert AdvertisingInvoice.objects.filter(campaign=campaign).count() == 1


def test_launch_rejects_missing_expired_or_inactive_fx_quote(
    seller, admin_user, meta_config, settings
):
    _use_usd_account(meta_config)
    req = _req(seller, budget="5000")
    _approve(req, admin_user)
    wallet = AdvertisingWallet.objects.get(user=seller)

    # No rate at all.
    with pytest.raises(services.AdsError) as exc:
        services.launch_request(req.id, actor=admin_user, confirm=True)
    assert exc.value.code == "fx_unavailable"
    assert not AdCampaign.objects.exists()

    # Expired rate (inserted directly since the service rejects past expiry).
    now = timezone.now()
    expired = AdvertisingFxRate.objects.create(
        base_currency="USD",
        quote_currency="XAF",
        rate=Decimal("600"),
        source="manual",
        fetched_at=now - timedelta(days=1),
        expires_at=now - timedelta(minutes=1),
        is_active=True,
    )
    with pytest.raises(services.AdsError) as exc:
        services.launch_request(req.id, actor=admin_user, confirm=True)
    assert exc.value.code == "fx_unavailable"
    assert "FX rate" in exc.value.message

    # Inactive unexpired rate.
    expired.is_active = False
    expired.expires_at = now + timedelta(hours=1)
    expired.save(update_fields=["is_active", "expires_at"])
    with pytest.raises(services.AdsError) as exc:
        services.launch_request(req.id, actor=admin_user, confirm=True)
    assert exc.value.code == "fx_unavailable"

    # Failed launches never reserve or charge the wallet.
    wallet.refresh_from_db()
    assert wallet.balance == Decimal("5500.00")
    assert wallet.reserved_balance == Decimal("0.00")
    assert wallet.total_fees == Decimal("0.00")
    assert not AdvertisingBudget.objects.exists()
    assert not AdvertisingTransaction.objects.filter(campaign__isnull=False).exists()
    assert not AdvertisingInvoice.objects.filter(kind="campaign").exists()
    req.refresh_from_db()
    assert req.status == "approved"

    # A same-currency XAF account still launches without any FX quote.
    MetaAdAccount.objects.update(is_default=False)
    MetaAdAccount.objects.filter(pk=meta_config[1].pk).update(is_default=True)
    campaign = services.launch_request(req.id, actor=admin_user, confirm=True)
    assert campaign.meta_currency == "XAF"
    assert campaign.fx_source == "identity"
    assert campaign.meta_budget_minor == 500000


# ── Reporting conversion, idempotency, frozen rate and overage ───────────────


def test_reporting_uses_frozen_fx_rate_caps_overage_and_is_idempotent(
    seller, admin_user, meta_config, fake_meta
):
    _use_usd_account(meta_config)
    rate = services.create_fx_rate(
        data={
            "base_currency": "USD",
            "quote_currency": "XAF",
            "rate": "600",
            "source": "manual",
            "expires_at": timezone.now() + timedelta(hours=12),
        },
        actor=admin_user,
    )
    req = _req(seller, budget="5000")
    _approve(req, admin_user)
    campaign = services.launch_request(req.id, actor=admin_user, confirm=True)
    wallet = AdvertisingWallet.objects.get(user=seller)
    budget = AdvertisingBudget.objects.get(campaign=campaign)
    day = timezone.localdate()

    report = services.apply_campaign_report(
        campaign.id,
        day,
        {
            "spend": "4.00",
            "impressions": 1000,
            "reach": 800,
            "clicks": 20,
            "link_clicks": 10,
            "actions": {"link_click": 10},
        },
    )
    # 4.00 USD * 600 = 2400 XAF.
    assert report.spend == Decimal("2400.00")
    assert report.meta_spend == Decimal("4.00")
    assert report.meta_currency == "USD"
    assert report.fx_rate == Decimal("600.00000000")
    assert report.fx_base_currency == "USD"
    assert report.fx_quote_currency == "XAF"
    assert report.currency == "XAF"
    assert report.billable_spend == Decimal("2400.00")
    assert report.overage_amount == Decimal("0.00")

    budget.refresh_from_db()
    wallet.refresh_from_db()
    campaign.refresh_from_db()
    assert budget.spent_amount == Decimal("2400.00")
    assert budget.remaining_amount == Decimal("2600.00")
    assert wallet.reserved_balance == Decimal("2600.00")
    assert wallet.total_spent == Decimal("2400.00")
    assert campaign.spent == Decimal("2400.00")

    spend_txns = AdvertisingTransaction.objects.filter(campaign=campaign, kind="spend")
    assert spend_txns.count() == 1
    meta_txn = spend_txns.get()
    assert meta_txn.amount == Decimal("-2400.00")
    assert meta_txn.metadata["meta_spend"] == "4.00"
    assert meta_txn.metadata["meta_currency"] == "USD"
    assert meta_txn.metadata["wallet_spend"] == "2400.00"
    assert meta_txn.metadata["wallet_currency"] == "XAF"
    assert meta_txn.metadata["fx_rate"] == "600.00000000"
    assert meta_txn.metadata["charged"] == "2400.00"
    assert meta_txn.metadata["overage"] == "0.00"

    # Re-applying does not charge twice even when impressions grow.
    same = services.apply_campaign_report(
        campaign.id,
        day,
        {"spend": "4.00", "impressions": 1500, "reach": 900, "clicks": 30, "link_clicks": 12},
    )
    assert same.pk == report.pk
    assert same.impressions == 1500
    assert same.spend == Decimal("2400.00")
    assert AdvertisingTransaction.objects.filter(campaign=campaign, kind="spend").count() == 1

    # Deactivate the original quote and publish a different rate. The campaign
    # must keep using its frozen launch snapshot (600, not 900).
    AdvertisingFxRate.objects.filter(pk=rate.pk).update(is_active=False)
    _make_rate("900")
    day2 = day + timedelta(days=1)
    report2 = services.apply_campaign_report(
        campaign.id,
        day2,
        {"spend": "1.01", "impressions": 500, "clicks": 5, "link_clicks": 2},
    )
    # 1.01 * 600 = 606 XAF (not 909 from the newer quote).
    assert report2.fx_rate == Decimal("600.00000000")
    assert report2.spend == Decimal("606.00")
    assert report2.meta_spend == Decimal("1.01")
    assert report2.billable_spend == Decimal("606.00")

    # A third day exceeds the remaining reserved budget (2600 - 606 = 1994).
    day3 = day + timedelta(days=2)
    report3 = services.apply_campaign_report(
        campaign.id, day3, {"spend": "10.00", "impressions": 2000, "clicks": 40}
    )
    # 10.00 * 600 = 6000 XAF; only 1994 can be charged, 4006 is overage.
    assert report3.spend == Decimal("6000.00")
    assert report3.meta_spend == Decimal("10.00")
    assert report3.billable_spend == Decimal("1994.00")
    assert report3.overage_amount == Decimal("4006.00")

    budget.refresh_from_db()
    wallet.refresh_from_db()
    campaign.refresh_from_db()
    assert budget.spent_amount == Decimal("5000.00")
    assert budget.remaining_amount == Decimal("0.00")
    assert budget.status == AdvertisingBudget.Status.EXHAUSTED
    assert wallet.reserved_balance == Decimal("0.00")
    assert wallet.total_spent == Decimal("5000.00")
    assert wallet.balance == Decimal("0.00")
    assert campaign.spent == Decimal("5000.00")
    assert "overage" in campaign.last_error.lower()
    last_txn = (
        AdvertisingTransaction.objects.filter(campaign=campaign, kind="spend")
        .order_by("created_at")
        .last()
    )
    assert last_txn.amount == Decimal("-1994.00")
    assert last_txn.metadata["charged"] == "1994.00"
    assert last_txn.metadata["overage"] == "4006.00"

    # Serialized campaign exposes the snapshot; reports expose both currencies.
    from rest_framework.test import APIClient

    seller_client = APIClient()
    seller_client.force_authenticate(user=seller)
    detail = seller_client.get(f"/api/v1/ads/campaigns/{campaign.id}/")
    assert detail.status_code == 200
    assert detail.data["meta_currency"] == "USD"
    assert detail.data["fx_rate"] == "600.00000000"
    assert detail.data["meta_budget_minor"] == 833
    reports = detail.data["reports"]
    assert len(reports) == 3
    latest = reports[0]
    assert latest["meta_currency"] == "USD"
    assert latest["meta_spend"] == "10.00"
    assert latest["fx_rate"] == "600.00000000"
    assert latest["spend"] == "6000.00"
    assert latest["billable_spend"] == "1994.00"
    assert latest["overage_amount"] == "4006.00"

    admin_client = APIClient()
    admin = make_user("fx-admin@koraa.test", is_staff=True)
    admin_client.force_authenticate(user=admin)
    admin_detail = admin_client.get(f"{ADMIN_API}/campaigns/{campaign.id}/")
    assert admin_detail.status_code == 200
    assert len(admin_detail.data["reports"]) == 3
    assert admin_detail.data["reports"][0]["meta_spend"] == "10.00"


def test_publish_and_sync_reject_post_launch_account_currency_change(
    seller, admin_user, meta_config, fake_meta
):
    usd = _use_usd_account(meta_config)
    _make_rate("600")
    req = _req(seller, budget="5000")
    _approve(req, admin_user)
    campaign = services.launch_request(req.id, actor=admin_user, confirm=True)

    usd.currency = "EUR"
    usd.save(update_fields=["currency"])
    outcome = services.publish_campaign_to_meta(campaign.id)
    assert outcome["ok"] is False
    assert outcome["status"] == "failed"
    assert "snapshot" in outcome["error"].lower()
    campaign.refresh_from_db()
    assert campaign.status == AdCampaign.Status.FAILED
    assert campaign.meta_campaign_id == ""
    assert not fake_meta.instances

    # Restore the account currency and publish so sync can be exercised.
    usd.currency = "USD"
    usd.save(update_fields=["currency"])
    published = services.publish_campaign_to_meta(campaign.id)
    assert published == {"ok": True, "status": "paused"}

    usd.currency = "EUR"
    usd.save(update_fields=["currency"])
    synced = services.sync_campaign(campaign.id)
    assert synced["ok"] is False
    assert synced["status"] == "error"
    assert "snapshot" in synced["error"].lower()
    campaign.refresh_from_db()
    assert "snapshot" in campaign.last_error.lower()


# ── Operator FX-rate API and USD default account ─────────────────────────────


def test_admin_fx_rate_endpoints_validation_permissions_and_meta_overview(
    admin_client, seller_client, seller, admin_user, meta_config
):
    assert seller_client.get(f"{ADMIN_API}/meta/fx-rates/").status_code == 403
    assert (
        seller_client.post(
            f"{ADMIN_API}/meta/fx-rates/",
            {
                "base_currency": "USD",
                "quote_currency": "XAF",
                "rate": "600",
                "expires_at": (timezone.now() + timedelta(hours=1)).isoformat(),
            },
            format="json",
        ).status_code
        == 403
    )

    url = f"{ADMIN_API}/meta/fx-rates/"
    expired = admin_client.post(
        url,
        {
            "base_currency": "USD",
            "quote_currency": "XAF",
            "rate": "600",
            "expires_at": (timezone.now() - timedelta(minutes=1)).isoformat(),
        },
        format="json",
    )
    assert expired.status_code == 400
    same = admin_client.post(
        url,
        {
            "base_currency": "XAF",
            "quote_currency": "XAF",
            "rate": "1",
            "expires_at": (timezone.now() + timedelta(hours=1)).isoformat(),
        },
        format="json",
    )
    assert same.status_code == 400
    zero = admin_client.post(
        url,
        {
            "base_currency": "USD",
            "quote_currency": "XAF",
            "rate": "0",
            "expires_at": (timezone.now() + timedelta(hours=1)).isoformat(),
        },
        format="json",
    )
    assert zero.status_code == 400
    missing_expiry = admin_client.post(
        url, {"base_currency": "USD", "quote_currency": "XAF", "rate": "600"}, format="json"
    )
    assert missing_expiry.status_code == 400

    created = admin_client.post(
        url,
        {
            "base_currency": "usd",
            "quote_currency": "xaf",
            "rate": "612.345",
            "source": "manual desk",
            "expires_at": (timezone.now() + timedelta(hours=6)).isoformat(),
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    data = created.data
    assert data["base_currency"] == "USD"
    assert data["quote_currency"] == "XAF"
    assert data["rate"] == "612.34500000"
    assert data["source"] == "manual desk"
    assert data["is_active"] is True
    assert data["is_expired"] is False
    assert data["is_valid"] is True
    rate_id = data["id"]

    listing = admin_client.get(url)
    assert listing.status_code == 200
    assert listing.data["wallet_currency"] == "XAF"
    assert [r["id"] for r in listing.data["rates"]] == [rate_id]

    overview = admin_client.get(f"{ADMIN_API}/meta/")
    assert overview.status_code == 200
    assert len(overview.data["fx_rates"]) == 1
    assert overview.data["fx_rates"][0]["rate"] == "612.34500000"

    deactivated = admin_client.patch(
        f"{ADMIN_API}/meta/fx-rates/{rate_id}/", {"is_active": False}, format="json"
    )
    assert deactivated.status_code == 200
    assert deactivated.data["is_active"] is False
    assert deactivated.data["is_valid"] is False

    missing = admin_client.patch(
        f"{ADMIN_API}/meta/fx-rates/00000000-0000-0000-0000-000000000000/",
        {"is_active": True},
        format="json",
    )
    assert missing.status_code == 404

    audit_actions = set(AdvertisingAuditLog.objects.values_list("action", flat=True))
    assert {"meta.fx_rate_created", "meta.fx_rate_updated"} <= audit_actions

    # Setting a USD account as default is allowed and launch then requires FX.
    usd = _use_usd_account(meta_config, default=False)
    default_resp = admin_client.post(
        f"{ADMIN_API}/meta/accounts/{usd.id}/default/", {}, format="json"
    )
    assert default_resp.status_code == 200
    assert default_resp.data["is_default"] is True
    assert services.get_default_ad_account().pk == usd.pk

    req = _req(seller, budget="5000")
    _approve(req, admin_user)
    launch = admin_client.post(
        f"{ADMIN_API}/requests/{req.id}/launch/", {"confirm": True}, format="json"
    )
    assert launch.status_code == 400
    assert launch.data["code"] == "fx_unavailable"

    # Creating a fresh quote through the API unblocks the same launch.
    fresh = admin_client.post(
        url,
        {
            "base_currency": "USD",
            "quote_currency": "XAF",
            "rate": "600",
            "expires_at": (timezone.now() + timedelta(hours=6)).isoformat(),
        },
        format="json",
    )
    assert fresh.status_code == 201
    launched = admin_client.post(
        f"{ADMIN_API}/requests/{req.id}/launch/", {"confirm": True}, format="json"
    )
    assert launched.status_code == 201, launched.data
    campaign = AdCampaign.objects.get(request=req)
    assert campaign.meta_currency == "USD"
    assert campaign.meta_budget_minor == 833


def test_usd_campaign_end_to_end_reporting_via_sync(
    seller, meta_config, fake_meta
):
    _use_usd_account(meta_config)
    _make_rate("600")
    campaign, _ = make_published_campaign(seller, budget="5000")
    now = timezone.now()
    AdCampaign.objects.filter(pk=campaign.id).update(
        start_time=now - timedelta(days=2), end_time=now + timedelta(days=3)
    )
    today = timezone.localdate()
    set_insight_rows(
        [
            {
                "date_start": today.isoformat(),
                "date_stop": today.isoformat(),
                "impressions": 400,
                "reach": 300,
                "clicks": 8,
                "spend": "2.50",
                "actions": [{"action_type": "link_click", "value": "4"}],
            }
        ]
    )
    result = services.sync_campaign(campaign.id)
    assert result["ok"] is True
    assert result["status"] == "paused"
    report = AdvertisingReport.objects.get(campaign=campaign, date=today)
    assert report.meta_spend == Decimal("2.50")
    assert report.meta_currency == "USD"
    assert report.spend == Decimal("1500.00")
    assert report.billable_spend == Decimal("1500.00")
    assert report.fx_rate == Decimal("600.00000000")
    campaign.refresh_from_db()
    assert campaign.spent == Decimal("1500.00")
    assert campaign.impressions == 400
