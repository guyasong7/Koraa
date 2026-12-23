"""Didit identity verification — v3 session-based flow.

Creates a hosted verification session, returns the URL for the merchant
to complete ID + liveness + face-match in Didit's UI, then receives the
result via webhook (or polling fallback).
"""
import hashlib
import hmac
import logging
import time

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

DIDIT_API_KEY = getattr(settings, "DIDIT_API_KEY", "")
DIDIT_WORKFLOW_ID = getattr(settings, "DIDIT_WORKFLOW_ID", "")
DIDIT_WEBHOOK_SECRET = getattr(settings, "DIDIT_WEBHOOK_SECRET", "")
DIDIT_BASE_URL = "https://verification.didit.me/v3"


def _headers():
    if not DIDIT_API_KEY:
        raise ValueError("DIDIT_API_KEY is not configured.")
    return {
        "x-api-key": DIDIT_API_KEY,
        "Content-Type": "application/json",
    }


def create_session(*, vendor_data, redirect_url=None, metadata=None):
    """Create a Didit verification session.

    Returns the full response dict including `session_id`, `url`,
    `session_token`, and `status`.

    The `callback` field in Didit's API is the URL the user is redirected
    to after completing verification (not the webhook). Webhooks are
    configured separately in the Didit dashboard.
    """
    if not DIDIT_WORKFLOW_ID:
        raise ValueError("DIDIT_WORKFLOW_ID is not configured.")

    payload = {
        "workflow_id": DIDIT_WORKFLOW_ID,
        "vendor_data": str(vendor_data),
    }
    if redirect_url:
        payload["callback"] = redirect_url
    if metadata:
        payload["metadata"] = metadata

    resp = requests.post(
        f"{DIDIT_BASE_URL}/session/",
        headers=_headers(),
        json=payload,
        timeout=15,
    )
    resp.raise_for_status()
    return resp.json()


def get_decision(session_id):
    """Poll a session's decision (fallback when webhook is missed)."""
    resp = requests.get(
        f"{DIDIT_BASE_URL}/session/{session_id}/decision/",
        headers={"x-api-key": DIDIT_API_KEY},
        timeout=15,
    )
    if resp.status_code == 404:
        return None
    resp.raise_for_status()
    return resp.json()


def verify_webhook_signature(payload_bytes, signature, timestamp, max_age=300):
    """Verify X-Signature-V2 from Didit.

    Returns True if valid, False otherwise.
    """
    if not DIDIT_WEBHOOK_SECRET:
        logger.warning("DIDIT_WEBHOOK_SECRET not set — skipping signature check")
        return True

    if timestamp:
        try:
            ts = int(timestamp)
            if abs(time.time() - ts) > max_age:
                logger.warning("Didit webhook timestamp too old: %s", timestamp)
                return False
        except (ValueError, TypeError):
            pass

    expected = hmac.new(
        DIDIT_WEBHOOK_SECRET.encode(),
        payload_bytes,
        hashlib.sha256,
    ).hexdigest()

    return hmac.compare_digest(expected, signature or "")


def _safe_verification_status(raw) -> str:
    """Map a Didit status onto a controlled MerchantIdentity status."""
    text = str(raw or "").strip()
    normalized = text.lower().replace("-", "_").replace(" ", "_")
    mapping = {
        "not_started": "Not Started",
        "in_progress": "In Progress",
        "pending": "Pending",
        "approved": "Approved",
        "declined": "Declined",
        "in_review": "In Review",
        "abandoned": "Abandoned",
        "expired": "Expired",
        "verified": "Verified",
        "refused": "Refused",
    }
    if normalized in mapping:
        return mapping[normalized]
    logger.warning("Unknown Didit verification status %r; holding for manual review", text)
    return "In Review"


def _safe_face_match_status(raw):
    """Map a Didit face-match status to controlled copy, or None if unknown."""
    if raw in (None, ""):
        return None
    text = str(raw).strip()
    normalized = text.lower().replace("-", "_").replace(" ", "_")
    mapping = {
        "match": "Match",
        "matched": "Match",
        "passed": "Match",
        "approved": "Match",
        "success": "Match",
        "successful": "Match",
        "no_match": "No Match",
        "mismatch": "No Match",
        "failed": "No Match",
        "declined": "No Match",
        "rejected": "No Match",
        "skipped": "Skipped",
        "pending": "Pending",
        "processing": "Pending",
        "in_progress": "Pending",
        "error": "Error",
    }
    if normalized in mapping:
        return mapping[normalized]
    logger.warning("Unknown Didit face match status %r; leaving stored status unchanged", text)
    return None


_DIDIT_CHECK_WARNINGS = {
    "id_verifications": (
        "Document check",
        "We could not fully verify your document. Please make sure it is clear, valid and unexpired.",
    ),
    "liveness_checks": (
        "Liveness check",
        "We could not confirm the live capture. Please retry in good lighting.",
    ),
    "face_matches": (
        "Face match",
        "The selfie did not match the photo on your document. Please retry in good lighting.",
    ),
}


def _apply_decision(identity, status, decision):
    """Write Didit decision data onto a MerchantIdentity and save.

    Shared by both the webhook handler and the polling fallback. Provider
    statuses, face-match labels and warning texts are mapped to controlled
    customer-facing copy; raw provider detail is logged server-side only.
    """
    identity.verification_status = _safe_verification_status(status)

    # Extract data from the decision object
    id_verifications = decision.get("id_verifications") or []
    if id_verifications:
        iv = id_verifications[0]
        doc_data = iv.get("data") or {}
        identity.first_name = doc_data.get("first_name") or identity.first_name
        identity.last_name = doc_data.get("last_name") or identity.last_name
        identity.document_type = doc_data.get("document_type") or identity.document_type
        identity.document_number = doc_data.get("document_number") or identity.document_number

    face_matches = decision.get("face_matches") or []
    if face_matches:
        fm = face_matches[0]
        safe_face = _safe_face_match_status(fm.get("status"))
        if safe_face:
            identity.face_match_status = safe_face
        if fm.get("score") is not None:
            try:
                identity.face_match_score = float(fm["score"])
            except (TypeError, ValueError):
                logger.warning("Didit returned a non-numeric face match score")

    # Collect controlled warnings from all checks. Provider warning payloads
    # can carry raw error codes and internal text, so only fixed copy is stored.
    warnings = []
    seen_checks = set()
    for check_type in ("id_verifications", "liveness_checks", "face_matches"):
        for check in (decision.get(check_type) or []):
            for w in (check.get("warnings") or []):
                logger.warning(
                    "Didit %s provider warning: %s",
                    check_type,
                    str(w)[:500],
                )
                if check_type in seen_checks:
                    continue
                seen_checks.add(check_type)
                title, detail = _DIDIT_CHECK_WARNINGS.get(
                    check_type,
                    (
                        "Verification notice",
                        "Your verification needs an additional check. We'll notify you once it's complete.",
                    ),
                )
                warnings.append(
                    {
                        "short_description": title,
                        "long_description": detail,
                        "message": detail,
                        "log_type": "warning",
                    }
                )
    if warnings:
        identity.warnings = warnings

    identity.save()


def process_webhook(data):
    """Process a Didit status.updated webhook payload.

    Updates the MerchantIdentity row and returns (identity, changed).
    Returns (None, False) if the session doesn't match any merchant.
    """
    from .models import MerchantIdentity

    session_id = data.get("session_id")
    status = data.get("status", "")
    decision = data.get("decision") or {}

    try:
        identity = MerchantIdentity.objects.select_related("merchant").get(
            didit_session_id=session_id
        )
    except MerchantIdentity.DoesNotExist:
        logger.warning("Didit webhook for unknown session %s", session_id)
        return None, False

    _apply_decision(identity, status, decision)

    logger.info(
        "Didit session %s updated to %s for merchant %s",
        session_id, status, identity.merchant_id,
    )
    return identity, True


def poll_and_save(identity):
    """Poll the Didit decision for *identity* and save any data returned.

    The decision endpoint returns the decision object directly (not wrapped
    in a webhook envelope), so we normalise the shape before applying.
    Returns True if the identity was updated, False otherwise.
    """
    if not identity.didit_session_id:
        return False

    resp = get_decision(str(identity.didit_session_id))
    if not resp:
        return False

    logger.info(
        "Didit poll response for session %s: %s",
        identity.didit_session_id,
        {k: v for k, v in resp.items() if k != "decision"},
    )

    # The polled response may carry the decision inline or nested.
    # Webhook: {session_id, status, decision: {...}}
    # Poll:    {session_id, status, ...checks at top level...}
    status = resp.get("status", "")
    decision = resp.get("decision") or resp

    _apply_decision(identity, status, decision)

    logger.info(
        "Didit poll updated session %s to %s for merchant %s",
        identity.didit_session_id, status, identity.merchant_id,
    )
    return True
