"""Keep Koraa signups in sync with a Resend audience.

New users are added to the configured Resend audience so product updates and
broadcasts can reach them. Resend failures are logged and swallowed: a signup
must still succeed when Resend is slow or unreachable.
"""

from __future__ import annotations

import logging

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

RESEND_API_BASE = "https://api.resend.com"
DEFAULT_TIMEOUT = 3.0


def _api_key() -> str:
    key = (getattr(settings, "RESEND_API_KEY", "") or "").strip()
    if key:
        return key
    host = (getattr(settings, "EMAIL_HOST", "") or "").lower()
    if "resend.com" in host:
        return (getattr(settings, "EMAIL_HOST_PASSWORD", "") or "").strip()
    return ""


def _split_name(full_name: str) -> tuple[str, str]:
    parts = (full_name or "").strip().split(None, 1)
    if not parts:
        return "", ""
    return parts[0], parts[1] if len(parts) > 1 else ""


def add_contact(
    email: str,
    full_name: str = "",
    *,
    timeout: float = DEFAULT_TIMEOUT,
) -> bool:
    """Create (or refresh) one contact in the configured Resend audience.

    Resend's audience-contacts endpoint is idempotent for an existing address
    (it returns 201 with the existing contact), so repeated signups or backfill
    runs are safe.
    """
    email = (email or "").strip().lower()
    audience_id = (getattr(settings, "RESEND_AUDIENCE_ID", "") or "").strip()
    api_key = _api_key()
    if not email or not audience_id or not api_key:
        logger.debug("Resend audience sync skipped (missing email, audience or key).")
        return False

    first_name, last_name = _split_name(full_name)
    payload: dict[str, object] = {"email": email, "unsubscribed": False}
    if first_name:
        payload["first_name"] = first_name
    if last_name:
        payload["last_name"] = last_name

    try:
        response = requests.post(
            f"{RESEND_API_BASE}/audiences/{audience_id}/contacts",
            json=payload,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Accept": "application/json",
            },
            timeout=timeout,
        )
        if response.status_code in (200, 201):
            return True
        logger.warning(
            "Resend audience sync failed for %s: HTTP %s %s",
            email,
            response.status_code,
            (response.text or "")[:200],
        )
    except Exception as exc:
        logger.warning("Resend audience sync error for %s: %s", email, exc)
    return False


def sync_user(user) -> bool:
    """Add a user model instance to the Resend audience."""
    email = (getattr(user, "email", "") or "").strip()
    if not email:
        return False
    return add_contact(email, getattr(user, "full_name", "") or "")
