"""Celery tasks for Koraa Ads.

Thin wrappers around ``services`` and ``payments`` so the same code can be run
from Celery beat, the Django admin or the management commands used in local
development/tests (where no Redis broker is guaranteed).
"""

from __future__ import annotations

import logging

from celery import shared_task
from django.utils import timezone

from . import meta, payments, services
from .models import MetaBusinessConfiguration

logger = logging.getLogger(__name__)


@shared_task(bind=True, name="ads.publish_campaign", max_retries=3)
def publish_campaign(self, campaign_id: str) -> dict:
    """Create Meta Campaign → Ad Set → Creative → Ad (all PAUSED)."""
    result = services.publish_campaign_to_meta(campaign_id)
    if not result.get("ok") and result.get("retryable") and self.request.retries < self.max_retries:
        countdown = min(60 * (2 ** self.request.retries), 300)
        raise self.retry(countdown=countdown)
    return result


@shared_task(name="ads.sync_reports")
def sync_reports(limit: int | None = None) -> dict:
    return services.sync_all_campaigns(limit=limit)


@shared_task(name="ads.reconcile_wallet_topups")
def reconcile_wallet_topups(older_than_minutes: int = 10, limit: int = 100) -> dict:
    return payments.reconcile_wallet_topups(
        older_than_minutes=older_than_minutes, limit=limit
    )


@shared_task(name="ads.check_meta_health")
def check_meta_health() -> dict:
    """Verify the configured Meta token and persist health without exposing it."""
    config = services.get_active_configuration()
    if config is None:
        return {"ok": False, "status": "not_configured"}
    if not config.has_access_token:
        config.is_token_valid = False
        config.last_checked_at = timezone.now()
        config.last_error = (
            "Meta access token is not configured. Add it in the Ads admin settings."
        )
        config.save(
            update_fields=["is_token_valid", "last_checked_at", "last_error", "updated_at"]
        )
        return {"ok": False, "status": "token_missing"}
    if config.token_expires_at and config.token_expires_at <= timezone.now():
        config.is_token_valid = False
        config.last_checked_at = timezone.now()
        config.last_error = (
            "The Meta access token has expired. Generate a new token and save it in Ads admin."
        )
        config.save(
            update_fields=["is_token_valid", "last_checked_at", "last_error", "updated_at"]
        )
        return {"ok": False, "status": "token_expired"}
    client = meta.MetaGraphClient(config)
    try:
        client.validate_token()
    except meta.MetaError as exc:
        safe = meta.friendly_meta_error(exc)
        config.refresh_from_db()
        config.is_token_valid = False
        config.last_checked_at = timezone.now()
        config.last_error = safe
        config.save(
            update_fields=["is_token_valid", "last_checked_at", "last_error", "updated_at"]
        )
        return {
            "ok": False,
            "status": "invalid",
            "error": safe,
            "code": getattr(exc, "code", ""),
        }
    return {"ok": True, "status": "valid"}


@shared_task(name="ads.sync_campaign")
def sync_campaign(campaign_id: str) -> dict:
    return services.sync_campaign(campaign_id)
