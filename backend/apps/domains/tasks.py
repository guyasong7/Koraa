"""Celery tasks for domain reselling.

Thin wrappers around ``payments.reconcile_domain_payments``,
``provisioning.reconcile_provisioning`` and ``pricing.sync_prices`` so the same
logic can run from beat, the admin or a shell without a broker.
"""

from __future__ import annotations

import logging

from celery import shared_task

from . import payments, pricing, provisioning

logger = logging.getLogger(__name__)


@shared_task(name="domains.reconcile_payments")
def reconcile_payments(older_than_minutes: int = 15, limit: int = 200) -> dict:
    report = payments.reconcile_domain_payments(
        older_than_minutes=older_than_minutes, limit=limit
    )
    if report.examined:
        logger.info("domains.reconcile_payments: %s", report.summary())
    if report.unreachable:
        logger.warning(
            "domains.reconcile_payments: Fapshi unreachable for %s order(s); "
            "retrying next pass",
            report.unreachable,
        )
    return {
        "examined": report.examined,
        "paid": report.paid,
        "failed": report.failed,
        "still_pending": report.still_pending,
        "unreachable": report.unreachable,
        "unfollowable": report.unfollowable,
    }


@shared_task(name="domains.reconcile_provisioning")
def reconcile_provisioning(limit: int = provisioning.DEFAULT_RECONCILE_LIMIT) -> dict:
    report = provisioning.reconcile_provisioning(limit=limit)
    if report.examined:
        logger.info("domains.reconcile_provisioning: %s", report.summary())
    return {
        "examined": report.examined,
        "completed": report.completed,
        "failed": report.failed,
        "skipped": report.skipped,
    }


@shared_task(name="domains.sync_prices")
def sync_prices() -> dict:
    try:
        rows = pricing.sync_prices(force=True)
    except Exception as exc:  # noqa: BLE001 — beat logs the failure and retries tomorrow
        logger.warning("domains.sync_prices failed: %s", exc)
        return {
            "synced": 0,
            "error": "Domain price sync failed. Please check the server logs.",
        }
    return {"synced": len(rows)}
