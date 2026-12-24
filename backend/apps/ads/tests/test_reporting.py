"""Reporting, spend reconciliation, daily caps and admin report endpoints."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.conf import settings as django_settings
from django.utils import timezone

from apps.ads import meta, payments, services
from apps.ads.models import (
    AdCampaign,
    AdSet,
    Advertisement,
    AdvertisingAuditLog,
    AdvertisingBudget,
    AdvertisingReport,
    AdvertisingTransaction,
    AdvertisingWallet,
    MetaIntegrationLog,
)
from apps.payments import fapshi

from .conftest import (
    ADMIN_API,
    fund_wallet,
    make_published_campaign,
    set_insight_rows,
    submit_request_via_service,
)

pytestmark = pytest.mark.django_db


def _approve_and_launch(req, actor):
    services.decide_request(request_id=req.id, actor=actor, decision="approve")
    return services.launch_request(req.id, actor=actor, confirm=True)


def _activate(campaign, actor):
    return services.resume_campaign(campaign.id, actor=actor)


def _clients_with(fake_meta, call_name):
    return [
        client
        for client in fake_meta.instances
        if any(call[0] == call_name for call in client.calls)
    ]


# ── apply_campaign_report ────────────────────────────────────────────────────


def test_apply_campaign_report_charges_incrementally_and_is_idempotent(
    seller, meta_config, fake_meta
):
    campaign, _ = make_published_campaign(seller, budget="5000")
    wallet = AdvertisingWallet.objects.get(user=seller)
    budget = AdvertisingBudget.objects.get(campaign=campaign)
    day = timezone.localdate()

    report = services.apply_campaign_report(
        campaign.id,
        day,
        {
            "spend": "1500",
            "impressions": 1000,
            "reach": 700,
            "clicks": 25,
            "link_clicks": 15,
            "actions": {"link_click": 15},
        },
    )
    assert report.spend == Decimal("1500.00")
    assert report.billable_spend == Decimal("1500.00")
    assert report.overage_amount == Decimal("0.00")
    assert report.impressions == 1000
    assert report.link_clicks == 15
    assert report.currency == "XAF"

    budget.refresh_from_db()
    wallet.refresh_from_db()
    campaign.refresh_from_db()
    assert budget.spent_amount == Decimal("1500.00")
    assert budget.remaining_amount == Decimal("3500.00")
    assert budget.status == AdvertisingBudget.Status.ACTIVE
    assert wallet.reserved_balance == Decimal("3500.00")
    assert wallet.total_spent == Decimal("1500.00")
    assert wallet.balance == Decimal("0.00")
    assert campaign.spent == Decimal("1500.00")
    assert campaign.impressions == 1000
    assert campaign.clicks == 25
    assert campaign.link_clicks == 15
    ledger_rows = AdvertisingTransaction.objects.filter(campaign=campaign, kind="spend")
    assert ledger_rows.count() == 1
    first = ledger_rows.get()
    assert first.amount == Decimal("-1500.00")
    assert first.balance_after == Decimal("0.00")
    assert first.reserved_after == Decimal("3500.00")
    assert first.metadata["charged"] == "1500.00"
    assert first.metadata["overage"] == "0.00"

    # Re-applying the same spend must not charge again, even with new metrics.
    same = services.apply_campaign_report(
        campaign.id,
        day,
        {
            "spend": "1500.00",
            "impressions": 1200,
            "reach": 800,
            "clicks": 30,
            "link_clicks": 20,
            "actions": {"link_click": 20},
        },
    )
    assert same.pk == report.pk
    assert same.impressions == 1200
    assert same.clicks == 30
    assert same.billable_spend == Decimal("1500.00")
    assert AdvertisingTransaction.objects.filter(campaign=campaign, kind="spend").count() == 1
    budget.refresh_from_db()
    wallet.refresh_from_db()
    assert budget.spent_amount == Decimal("1500.00")
    assert wallet.reserved_balance == Decimal("3500.00")

    # A revision reporting lower spend/metrics never refunds or shrinks totals.
    revised = services.apply_campaign_report(
        campaign.id,
        day,
        {"spend": "1000", "impressions": 500, "reach": 300, "clicks": 5, "link_clicks": 2},
    )
    assert revised.spend == Decimal("1500.00")
    assert revised.billable_spend == Decimal("1500.00")
    assert revised.impressions == 1200
    assert revised.clicks == 30
    campaign.refresh_from_db()
    assert campaign.spent == Decimal("1500.00")
    assert campaign.impressions == 1200


def test_apply_campaign_report_caps_charge_at_reserved_budget_and_tracks_overage(
    seller, meta_config, fake_meta
):
    campaign, _ = make_published_campaign(seller, budget="5000")
    wallet = AdvertisingWallet.objects.get(user=seller)
    budget = AdvertisingBudget.objects.get(campaign=campaign)
    day = timezone.localdate()

    services.apply_campaign_report(campaign.id, day, {"spend": "1500", "impressions": 100})
    report = services.apply_campaign_report(
        campaign.id,
        day,
        {
            "spend": "4000.50",
            "impressions": 300,
            "reach": 250,
            "clicks": 12,
            "link_clicks": 8,
        },
    )
    # Delta is 2500.50; only the remaining 3500 can be charged, so no overage yet.
    assert report.spend == Decimal("4000.50")
    assert report.billable_spend == Decimal("4000.50")
    assert report.overage_amount == Decimal("0.00")

    next_day = day + timedelta(days=1)
    report2 = services.apply_campaign_report(
        campaign.id,
        next_day,
        {"spend": "1200.75", "impressions": 900, "clicks": 9, "link_clicks": 4},
    )
    # Remaining was 999.50; 201.25 is overage and is never charged to cash.
    assert report2.spend == Decimal("1200.75")
    assert report2.billable_spend == Decimal("999.50")
    assert report2.overage_amount == Decimal("201.25")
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
    assert "overage" in campaign.last_error.lower() or "above the reserved" in campaign.last_error.lower()
    spend_txns = AdvertisingTransaction.objects.filter(campaign=campaign, kind="spend").order_by("created_at")
    assert spend_txns.count() == 3
    assert [t.amount for t in spend_txns] == [
        Decimal("-1500.00"),
        Decimal("-2500.50"),
        Decimal("-999.50"),
    ]
    assert spend_txns.last().metadata["overage"] == "201.25"
    assert spend_txns.last().reserved_after == Decimal("0.00")


# ── sync_campaign ────────────────────────────────────────────────────────────


def test_sync_campaign_maps_insights_filters_dates_and_updates_totals(
    seller, meta_config, fake_meta
):
    campaign, _ = make_published_campaign(seller, budget="5000")
    now = timezone.now()
    start = now - timedelta(days=3)
    AdCampaign.objects.filter(pk=campaign.id).update(start_time=start, end_time=now + timedelta(days=4))
    today = timezone.localdate()
    yesterday = today - timedelta(days=1)
    too_old = start.date() - timedelta(days=2)
    too_new = (now + timedelta(days=5)).date()

    set_insight_rows(
        [
            {
                "date_start": yesterday.isoformat(),
                "date_stop": yesterday.isoformat(),
                "impressions": "1000",
                "reach": "700",
                "clicks": "20",
                "spend": "350.5",
                "actions": [
                    {"action_type": "link_click", "value": "14"},
                    {"action_type": "landing_page_view", "value": "9"},
                ],
            },
            {
                "date_start": today.isoformat(),
                "date_stop": today.isoformat(),
                "impressions": 250,
                "reach": 200,
                "clicks": 4,
                "spend": "100",
                "actions": {"link_click": "3"},
            },
            {
                "date_start": too_old.isoformat(),
                "date_stop": too_old.isoformat(),
                "impressions": 999,
                "spend": "999",
            },
            {
                "date_start": too_new.isoformat(),
                "date_stop": too_new.isoformat(),
                "impressions": 888,
                "spend": "888",
            },
            {
                "date_start": "not-a-date",
                "spend": "777",
            },
        ]
    )
    outcome = services.sync_campaign(campaign.id)
    assert outcome == {"ok": True, "status": "paused", "reports": 2}

    report_client = _clients_with(fake_meta, "get_campaign_insights")[-1]
    call = report_client.calls[0]
    assert call[1] == campaign.meta_campaign_id
    assert call[2]["since"] == start.date().isoformat()
    assert call[2]["until"] == min(now, now + timedelta(days=4)).date().isoformat()

    reports = {r.date: r for r in AdvertisingReport.objects.filter(campaign=campaign)}
    assert set(reports) == {yesterday, today}
    y = reports[yesterday]
    assert y.impressions == 1000
    assert y.reach == 700
    assert y.clicks == 20
    assert y.link_clicks == 14
    assert y.spend == Decimal("350.50")
    assert y.billable_spend == Decimal("350.50")
    assert y.actions == {"link_click": 14, "landing_page_view": 9}
    t = reports[today]
    assert t.link_clicks == 3
    assert t.spend == Decimal("100.00")

    campaign.refresh_from_db()
    assert campaign.impressions == 1250
    assert campaign.reach == 900
    assert campaign.clicks == 24
    assert campaign.link_clicks == 17
    assert campaign.spent == Decimal("450.50")
    assert campaign.last_synced_at is not None
    assert campaign.last_error == ""
    wallet = AdvertisingWallet.objects.get(user=seller)
    assert wallet.reserved_balance == Decimal("4549.50")
    assert wallet.total_spent == Decimal("450.50")

    # Re-syncing identical rows is idempotent and creates no extra ledger rows.
    again = services.sync_campaign(campaign.id)
    assert again["ok"] is True
    assert AdvertisingTransaction.objects.filter(campaign=campaign, kind="spend").count() == 2
    campaign.refresh_from_db()
    assert campaign.spent == Decimal("450.50")


def test_sync_campaign_guards_and_meta_errors(seller, meta_config, fake_meta, monkeypatch):
    campaign, _ = make_published_campaign(seller, budget="5000")
    assert services.sync_campaign("00000000-0000-0000-0000-000000000000") == {
        "ok": False,
        "status": "not_found",
    }

    AdCampaign.objects.filter(pk=campaign.id).update(status=AdCampaign.Status.DRAFT)
    assert services.sync_campaign(campaign.id) == {"ok": False, "status": "not_syncable"}
    AdCampaign.objects.filter(pk=campaign.id).update(status=AdCampaign.Status.PAUSED)
    AdCampaign.objects.filter(pk=campaign.id).update(meta_campaign_id="")
    assert services.sync_campaign(campaign.id) == {"ok": False, "status": "not_published"}

    AdCampaign.objects.filter(pk=campaign.id).update(meta_campaign_id="meta_campaign_1")
    fake_meta.fail_on = "get_campaign_insights"
    fake_meta.failure_exception = meta.MetaAuthError("Token expired for EAAB_secret_token_1234567890")
    outcome = services.sync_campaign(campaign.id)
    assert outcome["ok"] is False
    assert outcome["status"] == "meta_error"
    assert "authorization" in outcome["error"].lower()
    assert "EAAB_secret_token" not in outcome["error"]
    campaign.refresh_from_db()
    assert campaign.last_error == outcome["error"]
    assert "EAAB_secret_token" not in campaign.last_error


def test_sync_campaign_daily_limit_pauses_and_override_persists(
    seller, admin_user, meta_config, fake_meta
):
    campaign, _ = make_published_campaign(seller, budget="5000", daily_limit="1000")
    now = timezone.now()
    AdCampaign.objects.filter(pk=campaign.id).update(
        start_time=now - timedelta(days=1), end_time=now + timedelta(days=5)
    )
    _activate(campaign, admin_user)
    today = timezone.localdate()
    set_insight_rows(
        [
            {
                "date_start": today.isoformat(),
                "date_stop": today.isoformat(),
                "impressions": 1000,
                "reach": 800,
                "clicks": 15,
                "spend": "1000",
                "actions": [{"action_type": "link_click", "value": "10"}],
            }
        ]
    )

    outcome = services.sync_campaign(campaign.id)
    assert outcome == {"ok": True, "status": "paused_daily_limit"}
    campaign.refresh_from_db()
    assert campaign.status == AdCampaign.Status.PAUSED_DAILY_LIMIT
    assert campaign.pause_reason == "daily_limit"
    assert campaign.meta_status == "PAUSED"
    assert campaign.delivery_status == "Paused — daily limit"
    ad_set = AdSet.objects.get(campaign=campaign)
    ad = Advertisement.objects.get(campaign=campaign)
    assert ad_set.status == "PAUSED"
    assert ad_set.auto_paused_for_daily_limit is True
    assert ad.status == "PAUSED"
    pause_client = _clients_with(fake_meta, "update_status")[-1]
    assert [(c[1], c[2], c[3]) for c in pause_client.calls] == [
        ("meta_ad_1", "PAUSED", "daily_limit_ad"),
        ("meta_adset_1", "PAUSED", "daily_limit_ad_set"),
        ("meta_campaign_1", "PAUSED", "daily_limit_campaign"),
    ]
    assert AdvertisingAuditLog.objects.filter(
        action="campaign.auto_paused_daily_limit", entity_id=str(campaign.id)
    ).exists()
    wallet = AdvertisingWallet.objects.get(user=seller)
    assert wallet.reserved_balance == Decimal("4000.00")
    assert wallet.total_spent == Decimal("1000.00")

    # Another sync while still over today's cap does not resume the campaign.
    set_insight_rows([])
    still_paused = services.sync_campaign(campaign.id)
    assert still_paused["ok"] is True
    assert still_paused["status"] == "paused_daily_limit"
    campaign.refresh_from_db()
    assert campaign.status == AdCampaign.Status.PAUSED_DAILY_LIMIT

    # Operator resume blocks on the cap unless explicitly overriding.
    with pytest.raises(services.AdsError) as exc:
        services.resume_campaign(campaign.id, actor=admin_user)
    assert exc.value.code == "daily_limit_reached"
    resumed = services.resume_campaign(campaign.id, actor=admin_user, ignore_daily_limit=True)
    assert resumed.status == AdCampaign.Status.ACTIVE
    assert resumed.daily_limit_override_date == today
    resumed.refresh_from_db()
    assert resumed.daily_limit_override_date == today

    # Sync on the same day honours the override and does not re-pause.
    still_active = services.sync_campaign(campaign.id)
    assert still_active["ok"] is True
    assert still_active["status"] == AdCampaign.Status.ACTIVE
    campaign.refresh_from_db()
    assert campaign.status == AdCampaign.Status.ACTIVE
    assert campaign.daily_limit_override_date == today


def test_sync_campaign_auto_resumes_after_daily_cap_window_resets(
    seller, admin_user, meta_config, fake_meta
):
    campaign, _ = make_published_campaign(seller, budget="5000", daily_limit="1000")
    now = timezone.now()
    AdCampaign.objects.filter(pk=campaign.id).update(
        start_time=now - timedelta(days=2), end_time=now + timedelta(days=5)
    )
    _activate(campaign, admin_user)
    today = timezone.localdate()
    yesterday = today - timedelta(days=1)
    services.apply_campaign_report(campaign.id, yesterday, {"spend": "1000", "impressions": 100})
    AdCampaign.objects.filter(pk=campaign.id).update(
        status=AdCampaign.Status.PAUSED_DAILY_LIMIT, pause_reason="daily_limit"
    )
    set_insight_rows(
        [
            {
                "date_start": yesterday.isoformat(),
                "date_stop": yesterday.isoformat(),
                "impressions": "100",
                "spend": "1000",
            }
        ]
    )
    outcome = services.sync_campaign(campaign.id)
    assert outcome == {"ok": True, "status": "active"}
    campaign.refresh_from_db()
    assert campaign.status == AdCampaign.Status.ACTIVE
    assert campaign.pause_reason == ""
    assert campaign.meta_status == "ACTIVE"
    ad_set = AdSet.objects.get(campaign=campaign)
    ad = Advertisement.objects.get(campaign=campaign)
    assert ad_set.status == "ACTIVE"
    assert ad_set.auto_paused_for_daily_limit is False
    assert ad.status == "ACTIVE"
    resume_client = _clients_with(fake_meta, "update_status")[-1]
    assert [(c[1], c[2], c[3]) for c in resume_client.calls] == [
        ("meta_campaign_1", "ACTIVE", "daily_limit_resume_campaign"),
        ("meta_adset_1", "ACTIVE", "daily_limit_resume_ad_set"),
        ("meta_ad_1", "ACTIVE", "daily_limit_resume_ad"),
    ]
    assert AdvertisingAuditLog.objects.filter(
        action="campaign.auto_resumed_daily_limit", entity_id=str(campaign.id)
    ).exists()


def test_sync_campaign_completes_when_budget_exhausted_and_releases_nothing_extra(
    seller, admin_user, meta_config, fake_meta
):
    campaign, _ = make_published_campaign(seller, budget="5000")
    now = timezone.now()
    AdCampaign.objects.filter(pk=campaign.id).update(
        start_time=now - timedelta(days=1), end_time=now + timedelta(days=5)
    )
    _activate(campaign, admin_user)
    today = timezone.localdate()
    set_insight_rows(
        [
            {
                "date_start": today.isoformat(),
                "date_stop": today.isoformat(),
                "impressions": 5000,
                "reach": 4000,
                "clicks": 100,
                "spend": "5000",
                "actions": [{"action_type": "link_click", "value": "80"}],
            }
        ]
    )
    outcome = services.sync_campaign(campaign.id)
    assert outcome == {"ok": True, "status": "completed", "reason": "budget_exhausted"}
    campaign.refresh_from_db()
    assert campaign.status == AdCampaign.Status.COMPLETED
    assert campaign.pause_reason == "budget_exhausted"
    assert campaign.completed_at is not None
    budget = AdvertisingBudget.objects.get(campaign=campaign)
    assert budget.status == AdvertisingBudget.Status.EXHAUSTED
    assert budget.spent_amount == Decimal("5000.00")
    assert budget.released_amount == Decimal("0.00")
    wallet = AdvertisingWallet.objects.get(user=seller)
    assert wallet.reserved_balance == Decimal("0.00")
    assert wallet.total_spent == Decimal("5000.00")
    assert wallet.balance == Decimal("0.00")
    assert AdvertisingTransaction.objects.filter(campaign=campaign, kind="release").count() == 0


def test_sync_campaign_completes_at_end_date_and_releases_unused_budget(
    seller, admin_user, meta_config, fake_meta
):
    campaign, _ = make_published_campaign(seller, budget="5000")
    now = timezone.now()
    AdCampaign.objects.filter(pk=campaign.id).update(
        start_time=now - timedelta(days=8), end_time=now + timedelta(days=2)
    )
    _activate(campaign, admin_user)
    services.apply_campaign_report(
        campaign.id, timezone.localdate(), {"spend": "1200", "impressions": 200, "clicks": 4}
    )
    AdCampaign.objects.filter(pk=campaign.id).update(end_time=now - timedelta(minutes=1))
    set_insight_rows([])
    outcome = services.sync_campaign(campaign.id)
    assert outcome == {"ok": True, "status": "completed", "reason": "schedule_ended"}
    campaign.refresh_from_db()
    assert campaign.status == AdCampaign.Status.COMPLETED
    assert campaign.pause_reason == "schedule_ended"
    budget = AdvertisingBudget.objects.get(campaign=campaign)
    assert budget.status == AdvertisingBudget.Status.RELEASED
    assert budget.spent_amount == Decimal("1200.00")
    assert budget.released_amount == Decimal("3800.00")
    wallet = AdvertisingWallet.objects.get(user=seller)
    assert wallet.reserved_balance == Decimal("0.00")
    assert wallet.balance == Decimal("3800.00")
    assert wallet.total_spent == Decimal("1200.00")
    release = AdvertisingTransaction.objects.get(campaign=campaign, kind="release")
    assert release.amount == Decimal("3800.00")
    assert release.balance_after == Decimal("3800.00")
    assert AdvertisingAuditLog.objects.filter(
        action="campaign.completed", entity_id=str(campaign.id)
    ).exists()


def test_sync_all_campaigns_respects_limit_and_isolates_failures(
    seller, meta_config, fake_meta, monkeypatch
):
    c1, _ = make_published_campaign(seller, budget="2000")
    c2, _ = make_published_campaign(seller, budget="2000")
    c3, _ = make_published_campaign(seller, budget="2000")

    limited = services.sync_all_campaigns(limit=2)
    assert limited["examined"] == 2
    assert len(limited["campaigns"]) == 2
    assert limited["errors"] == 0

    real_sync = services.sync_campaign

    def flaky(campaign_id):
        if str(campaign_id) == str(c2.id):
            raise RuntimeError("boom with secret EAAB_hidden_token_1234567890")
        return real_sync(campaign_id)

    monkeypatch.setattr(services, "sync_campaign", flaky)
    outcome = services.sync_all_campaigns()
    assert outcome["examined"] == 3
    assert outcome["errors"] == 1
    assert outcome["synced"] == 2
    bad = AdCampaign.objects.get(pk=c2.id)
    assert "unexpectedly" in bad.last_error.lower()
    assert "EAAB_hidden_token" not in bad.last_error
    ids = {row["id"] for row in outcome["campaigns"]}
    assert ids == {str(c1.id), str(c2.id), str(c3.id)}


# ── Review / delivery status refresh ────────────────────────────────────────


def test_refresh_campaign_delivery_status_and_errors(
    seller, meta_config, fake_meta, monkeypatch
):
    campaign, _ = make_published_campaign(seller, budget="2000")
    fake_meta.fail_on = "get_ad_review"
    fake_meta.failure_exception = meta.MetaUnavailable("provider said secret-ish")
    with pytest.raises(services.AdsError) as exc:
        services.refresh_campaign_delivery_status(campaign.id)
    assert exc.value.status_code == 503
    assert exc.value.code == "meta_error"
    assert "secret-ish" not in exc.value.message

    fake_meta.fail_on = None
    outcome = services.refresh_campaign_delivery_status(campaign.id)
    assert outcome == {
        "effective_status": "ACTIVE",
        "review_status": "APPROVED",
        "issues": [],
    }
    ad = Advertisement.objects.get(campaign=campaign)
    assert ad.effective_status == "ACTIVE"
    assert ad.review_status == "APPROVED"
    assert ad.delivery_status == "ACTIVE"
    campaign.refresh_from_db()
    assert campaign.delivery_status == "ACTIVE"

    # Unpublished campaigns are rejected cleanly.
    draft, _ = make_published_campaign(seller, budget="2000")
    Advertisement.objects.filter(campaign=draft).update(meta_ad_id="")
    with pytest.raises(services.AdsError) as missing:
        services.refresh_campaign_delivery_status(draft.id)
    assert missing.value.code == "not_published"

    # Issues with no explicit review status surface as ``issues``.
    fake_meta.instances.clear()
    monkeypatch.setattr(
        fake_meta,
        "get_ad_review",
        lambda self, meta_ad_id: {
            "effective_status": "DISAPPROVED",
            "review_status": "",
            "issues_info": [{"error_code": "x"}],
        },
    )
    flagged = services.refresh_campaign_delivery_status(campaign.id)
    assert flagged["effective_status"] == "DISAPPROVED"
    assert flagged["review_status"] == "issues"
    ad.refresh_from_db()
    assert ad.review_status == "issues"
    assert ad.effective_status == "DISAPPROVED"


# ── Ledger conservation over a full lifecycle ───────────────────────────────


def test_full_lifecycle_ledger_conservation_and_no_duplicate_charges(
    seller, admin_user, meta_config, fake_meta, monkeypatch
):
    wallet = fund_wallet(seller, "6000")
    req = submit_request_via_service(seller, ad_budget="5000", daily_limit="3000")
    campaign = _approve_and_launch(req, admin_user)
    services.publish_campaign_to_meta(campaign.id)
    _activate(campaign, admin_user)

    wallet.refresh_from_db()
    assert wallet.balance == Decimal("500.00")
    assert wallet.reserved_balance == Decimal("5000.00")
    assert wallet.total_deposited == Decimal("6000.00")
    assert wallet.total_fees == Decimal("500.00")
    assert wallet.total_spent == Decimal("0.00")

    today = timezone.localdate()
    services.apply_campaign_report(
        campaign.id, today, {"spend": "1500", "impressions": 1000, "clicks": 20}
    )
    services.apply_campaign_report(
        campaign.id, today, {"spend": "1500", "impressions": 1000, "clicks": 20}
    )
    stopped = services.stop_campaign(campaign.id, actor=admin_user)
    assert stopped.status == "stopped"
    services.stop_campaign(campaign.id, actor=admin_user)

    monkeypatch.setattr(fapshi, "payout", lambda **kwargs: "payout_lifecycle_1")
    monkeypatch.setattr(django_settings, "ADS_ENABLE_REFUNDS", True)
    refund = payments.refund_wallet(
        wallet_id=wallet.id,
        amount="1000",
        phone="670000001",
        actor=admin_user,
        reason="Seller request",
        idempotency_key="lifecycle-refund-1",
    )
    assert refund["status"] == "completed"

    wallet.refresh_from_db()
    assert wallet.balance == Decimal("3000.00")
    assert wallet.reserved_balance == Decimal("0.00")
    assert wallet.total_spent == Decimal("1500.00")
    assert wallet.total_fees == Decimal("500.00")
    assert wallet.total_refunded == Decimal("1000.00")
    assert wallet.total_deposited == Decimal("6000.00")
    assert (
        wallet.balance
        + wallet.reserved_balance
        + wallet.total_spent
        + wallet.total_fees
        + wallet.total_refunded
    ) == wallet.total_deposited

    counts = {
        kind: AdvertisingTransaction.objects.filter(wallet=wallet, kind=kind).count()
        for kind in ("topup", "allocation", "service_fee", "spend", "release", "refund")
    }
    assert counts == {
        "topup": 1,
        "allocation": 1,
        "service_fee": 1,
        "spend": 1,
        "release": 1,
        "refund": 1,
    }
    spend_row = AdvertisingTransaction.objects.get(wallet=wallet, kind="spend")
    assert spend_row.amount == Decimal("-1500.00")
    release_row = AdvertisingTransaction.objects.get(wallet=wallet, kind="release")
    assert release_row.amount == Decimal("3500.00")
    refund_row = AdvertisingTransaction.objects.get(wallet=wallet, kind="refund")
    assert refund_row.amount == Decimal("-1000.00")
    assert refund_row.balance_after == Decimal("3000.00")


# ── Admin reports / audit logs ──────────────────────────────────────────────


def test_admin_reports_summary_daily_campaign_and_filters(
    admin_client, seller, meta_config, fake_meta
):
    c1, _ = make_published_campaign(seller, budget="5000")
    c2, _ = make_published_campaign(seller, budget="5000")
    d1 = date(2026, 1, 1)
    d2 = date(2026, 1, 2)
    services.apply_campaign_report(
        c1.id,
        d1,
        {"spend": "1000", "impressions": 1000, "reach": 800, "clicks": 10, "link_clicks": 6},
    )
    services.apply_campaign_report(
        c1.id,
        d2,
        {"spend": "500", "impressions": 500, "reach": 400, "clicks": 5, "link_clicks": 4},
    )
    services.apply_campaign_report(
        c2.id,
        d1,
        {"spend": "250", "impressions": 250, "reach": 200, "clicks": 5, "link_clicks": 2},
    )

    response = admin_client.get(f"{ADMIN_API}/reports/")
    assert response.status_code == 200
    data = response.data
    summary = data["summary"]
    assert summary["impressions"] == 1750
    assert summary["reach_sum"] == 1400
    assert summary["clicks"] == 20
    assert summary["link_clicks"] == 12
    assert Decimal(str(summary["spend"])) == Decimal("1750.00")
    assert Decimal(str(summary["billable_spend"])) == Decimal("1750.00")
    assert Decimal(str(summary["overage_amount"])) == Decimal("0.00")
    assert summary["ctr"] == round(20 / 1750, 6)
    assert summary["cpc"] == round(float(1750) / 20, 2)

    assert [(row["date"], row["impressions"]) for row in data["daily"]] == [
        (d1, 1250),
        (d2, 500),
    ]
    assert [row["campaign_id"] for row in data["campaigns"]] == [str(c1.id), str(c2.id)]
    first = data["campaigns"][0]
    assert first["campaign_name"] == c1.name
    assert first["user_email"] == "seller@koraa.test"
    assert Decimal(str(first["spend"])) == Decimal("1500.00")
    assert Decimal(str(data["campaigns"][1]["spend"])) == Decimal("250.00")

    by_date = admin_client.get(f"{ADMIN_API}/reports/?start=2026-01-02&end=2026-01-02")
    assert by_date.status_code == 200
    assert by_date.data["summary"]["impressions"] == 500
    assert len(by_date.data["daily"]) == 1
    assert len(by_date.data["campaigns"]) == 1

    by_campaign = admin_client.get(f"{ADMIN_API}/reports/?campaign={c2.id}")
    assert by_campaign.status_code == 200
    assert by_campaign.data["summary"]["impressions"] == 250
    assert by_campaign.data["daily"][0]["date"] == d1
    assert len(by_campaign.data["campaigns"]) == 1
    assert by_campaign.data["campaigns"][0]["campaign_id"] == str(c2.id)

    empty = admin_client.get(f"{ADMIN_API}/reports/?start=2030-01-01")
    assert empty.status_code == 200
    assert empty.data["summary"]["impressions"] == 0
    assert empty.data["summary"]["ctr"] == 0.0
    assert empty.data["summary"]["cpc"] == 0.0
    assert empty.data["daily"] == []
    assert empty.data["campaigns"] == []


def test_admin_audit_logs_and_meta_logs_endpoints(
    admin_client, seller, admin_user, meta_config, fake_meta
):
    campaign, _ = make_published_campaign(seller, budget="2000")
    services.apply_campaign_report(
        campaign.id, timezone.localdate(), {"spend": "100", "impressions": 10}
    )
    logs = admin_client.get(f"{ADMIN_API}/audit-logs/")
    assert logs.status_code == 200
    assert logs.data["count"] >= 1
    actions = {row["action"] for row in logs.data["results"]}
    assert "campaign.published_paused" in actions
    assert "request.submitted" in actions

    filtered = admin_client.get(f"{ADMIN_API}/audit-logs/?action=campaign.published")
    assert filtered.status_code == 200
    assert filtered.data["count"] >= 1
    assert all("campaign.published" in r["action"] for r in filtered.data["results"])
    assert filtered.data["results"][0]["actor_email"] is None  # background publish

    by_entity = admin_client.get(
        f"{ADMIN_API}/audit-logs/?entity_type=campaign&entity_id={campaign.id}"
    )
    assert by_entity.status_code == 200
    assert by_entity.data["count"] >= 1
    assert all(r["entity_id"] == str(campaign.id) for r in by_entity.data["results"])
    assert admin_client.get(f"{ADMIN_API}/audit-logs/?action=zzzz").data["count"] == 0

    MetaIntegrationLog.objects.create(
        configuration=meta_config[0],
        ad_account=meta_config[1],
        campaign=campaign,
        action="create_campaign",
        method="POST",
        endpoint="/v27.0/act_1150852111057702/campaigns",
        status_code=200,
        ok=True,
        duration_ms=42,
    )
    MetaIntegrationLog.objects.create(
        configuration=meta_config[0],
        action="validate_token",
        method="GET",
        endpoint="/v27.0/me",
        status_code=400,
        ok=False,
        error_code="190",
        error_message="Error validating access token",
    )
    meta_logs = admin_client.get(f"{ADMIN_API}/meta/logs/")
    assert meta_logs.status_code == 200
    assert meta_logs.data["count"] == 2
    assert "access_token" not in str(meta_logs.data)
    ok_logs = admin_client.get(f"{ADMIN_API}/meta/logs/?ok=true")
    assert ok_logs.data["count"] == 1
    assert ok_logs.data["results"][0]["action"] == "create_campaign"
    failed_logs = admin_client.get(f"{ADMIN_API}/meta/logs/?ok=false&action=validate_token")
    assert failed_logs.data["count"] == 1
    assert failed_logs.data["results"][0]["error_code"] == "190"
    assert admin_client.get(f"{ADMIN_API}/meta/logs/?ok=maybe").data["count"] == 2
