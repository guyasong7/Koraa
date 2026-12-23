"""Idswyft identity verification — hosted verification flow.

Initializes a verification session through Idswyft's v2 API, returns the
hosted verification page URL for the merchant to complete document capture,
liveness and face match, then syncs the result back onto ``MerchantIdentity``
when the app polls ``GET /merchants/identity/``.

Idswyft owns document/selfie capture and storage — Koraa only stores the
verification UUID, extracted OCR fields, face match summary and user-facing
warnings. The API key stays server-side.
"""
import logging
import uuid
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

VERIFICATION_MODES = ("full", "document_only", "identity", "age_only")

# MerchantIdentity.VerificationStatus values (kept as strings so this module
# has no import-time dependency on the models module).
APPROVED = "Approved"
DECLINED = "Declined"
IN_REVIEW = "In Review"
IN_PROGRESS = "In Progress"
PENDING = "Pending"

ACTIVE_STATUSES = (IN_PROGRESS, PENDING, IN_REVIEW)
TERMINAL_STATUSES = (APPROVED, DECLINED, IN_REVIEW)

REJECTION_REASON_TITLES = {
    "FRONT_OCR_FAILED": "Document could not be read",
    "FRONT_LOW_CONFIDENCE": "Document photo unclear",
    "BACK_BARCODE_NOT_FOUND": "Back of document not readable",
    "BACK_MRZ_CHECKSUM_FAILED": "Document security check failed",
    "BACK_MRZ_BARCODE_MISMATCH": "Document details did not match",
    "CROSS_VALIDATION_FAILED": "Document details did not match",
    "DOCUMENT_EXPIRED": "Document expired",
    "LIVENESS_FAILED": "Liveness check failed",
    "FACE_NOT_DETECTED": "Face not detected",
    "FACE_MATCH_FAILED": "Face match failed",
    "AML_MATCH_FOUND": "Additional screening required",
    "AML_POTENTIAL_MATCH": "Additional screening required",
    "DOCUMENT_TAMPERED": "Document could not be verified",
    "DEEPFAKE_DETECTED": "Liveness check failed",
    "VOICE_MATCH_FAILED": "Voice verification failed",
    "VOICE_CHALLENGE_FAILED": "Voice verification failed",
}

REJECTION_REASON_DETAILS = {
    "FRONT_OCR_FAILED": "We could not read the front of your document. Please retake the photo in good lighting.",
    "FRONT_LOW_CONFIDENCE": "The photo of your document was unclear. Please retake it in good lighting.",
    "BACK_BARCODE_NOT_FOUND": "We could not read the back of your document. Please retake the photo.",
    "BACK_MRZ_CHECKSUM_FAILED": "The document security check did not pass. Please retake both sides clearly.",
    "BACK_MRZ_BARCODE_MISMATCH": "The details on the front and back of your document did not match.",
    "CROSS_VALIDATION_FAILED": "The details on your document could not be validated. Please retake both sides clearly.",
    "DOCUMENT_EXPIRED": "Your document has expired. Please use a valid, unexpired document.",
    "LIVENESS_FAILED": "We could not confirm that you are a real person. Please retry the live capture in good lighting.",
    "FACE_NOT_DETECTED": "No face was detected. Please retake your selfie in good lighting.",
    "FACE_MATCH_FAILED": "The selfie did not match the photo on your document. Please retry in good lighting.",
    "AML_MATCH_FOUND": "Your verification requires additional screening. We will contact you if we need anything else.",
    "AML_POTENTIAL_MATCH": "Your verification requires additional screening. We will contact you if we need anything else.",
    "DOCUMENT_TAMPERED": "We could not verify the authenticity of your document.",
    "DEEPFAKE_DETECTED": "We could not confirm that you are a real person. Please retry the live capture in good lighting.",
    "VOICE_MATCH_FAILED": "Voice verification failed. Please try again.",
    "VOICE_CHALLENGE_FAILED": "Voice verification failed. Please try again.",
}

DOCUMENT_TYPE_LABELS = {
    "passport": "Passport",
    "id_card": "National ID",
    "id": "National ID",
    "national_id": "National ID",
    "national id": "National ID",
    "drivers_license": "Driver's License",
    "driver_license": "Driver's License",
    "driving_license": "Driver's License",
    "drivers license": "Driver's License",
    "other": "ID Document",
}


class IdswyftError(Exception):
    """Base error for Idswyft verification failures."""


class IdswyftConfigurationError(IdswyftError):
    """Idswyft is not configured on this deployment."""


class IdswyftAPIError(IdswyftError):
    """Idswyft could not be reached or returned an error."""


def _api_base():
    base = getattr(settings, "IDSWYFT_API_URL", "") or "https://verify.koraa.cm/api"
    return base.rstrip("/")


def _timeout():
    return getattr(settings, "IDSWYFT_TIMEOUT", 20)


def _headers():
    api_key = getattr(settings, "IDSWYFT_API_KEY", "")
    if not api_key:
        raise IdswyftConfigurationError("Identity verification is not configured.")
    return {
        "X-API-Key": api_key,
        "Content-Type": "application/json",
    }


def _request(method, path, **kwargs):
    """Call the Idswyft API and return decoded JSON, normalising failures."""
    url = f"{_api_base()}{path}"
    try:
        response = requests.request(
            method,
            url,
            headers=_headers(),
            timeout=_timeout(),
            **kwargs,
        )
    except IdswyftConfigurationError:
        raise
    except requests.RequestException as exc:
        logger.error("Idswyft %s %s request failed: %s", method, path, exc)
        raise IdswyftAPIError(
            "Could not reach the identity verification service. Please try again."
        ) from exc

    if response.status_code >= 400:
        detail = ""
        try:
            payload = response.json()
            if isinstance(payload, dict):
                detail = payload.get("message") or payload.get("error") or ""
        except ValueError:
            detail = (response.text or "")[:200]
        logger.error(
            "Idswyft %s %s failed (%s): %s",
            method,
            path,
            response.status_code,
            detail,
        )
        raise IdswyftAPIError(
            "The identity verification service returned an error. Please try again."
        )

    try:
        return response.json()
    except ValueError as exc:
        logger.error("Idswyft %s %s returned non-JSON body", method, path)
        raise IdswyftAPIError(
            "The identity verification service returned an unexpected response."
        ) from exc


def _with_query_params(url, **params):
    """Return *url* with extra query parameters merged in."""
    parsed = urlparse(url)
    query = dict(parse_qsl(parsed.query, keep_blank_values=True))
    for key, value in params.items():
        if value is not None:
            query[key] = str(value)
    return urlunparse(parsed._replace(query=urlencode(query)))


def initialize_verification(user_id, verification_mode=None, redirect_url=None, theme="light"):
    """Create a hosted Idswyft verification session.

    Returns a dict with ``verification_id``, ``verification_url``, raw
    ``status``, ``current_step`` and ``total_steps``.
    """
    mode = verification_mode or getattr(settings, "IDSWYFT_VERIFICATION_MODE", "full") or "full"
    if mode not in VERIFICATION_MODES:
        raise IdswyftConfigurationError(f"Unsupported verification mode: {mode}")

    payload = {
        "user_id": str(user_id),
        "verification_mode": mode,
    }
    data = _request("POST", "/v2/verify/initialize", json=payload)

    verification_id = data.get("verification_id")
    verification_url = data.get("verification_url")
    if not verification_id or not verification_url:
        logger.error("Idswyft initialize response missing required fields: %s", sorted(data.keys()))
        raise IdswyftAPIError(
            "The identity verification service returned an incomplete response."
        )

    try:
        uuid.UUID(str(verification_id))
    except (ValueError, TypeError, AttributeError) as exc:
        raise IdswyftAPIError(
            "The identity verification service returned an invalid verification id."
        ) from exc

    hosted_url = _with_query_params(
        verification_url,
        redirect_url=redirect_url,
        theme=theme,
    )

    return {
        "success": True,
        "verification_id": str(verification_id),
        "verification_url": hosted_url,
        "status": data.get("status"),
        "current_step": data.get("current_step"),
        "total_steps": data.get("total_steps"),
    }


def get_verification_status(verification_id):
    """Fetch the current status record for an Idswyft verification."""
    return _request("GET", f"/v2/verify/{verification_id}/status")


def _split_name(ocr):
    """Extract (first_name, last_name) from Idswyft OCR fields."""
    first = ocr.get("first_name") or ocr.get("given_names") or ocr.get("given_name")
    last = ocr.get("last_name") or ocr.get("surname") or ocr.get("family_name")
    full = ocr.get("full_name") or ocr.get("name")

    if full:
        parts = str(full).strip().split()
        if parts:
            if not first:
                first = parts[0]
            if not last and len(parts) > 1:
                last = " ".join(parts[1:])

    def _clean(value):
        if value is None:
            return None
        value = str(value).strip()
        return value or None

    return _clean(first), _clean(last)


def _document_type_label(value):
    if not value:
        return None
    raw = str(value).strip()
    return DOCUMENT_TYPE_LABELS.get(raw.lower(), raw[:100])


def _face_match_fields(status_data):
    """Return (status_label, score_0_100) from face_match_results, if present."""
    face = status_data.get("face_match_results")
    if not isinstance(face, dict) or not face:
        return None, None

    passed = face.get("passed")
    skipped = face.get("skipped_reason")
    if passed is True:
        status_label = "Match"
    elif passed is False:
        status_label = "Skipped" if skipped else "No Match"
    else:
        status_label = "Pending"

    score = None
    raw_score = face.get("similarity_score")
    if raw_score is not None:
        try:
            numeric = float(raw_score)
            # Idswyft reports 0..1 similarity; Koraa stores percentages 0..100.
            if numeric <= 1.0:
                numeric *= 100.0
            score = max(0.0, min(100.0, round(numeric, 1)))
        except (TypeError, ValueError):
            score = None

    return status_label, score


def _build_warnings(status_data, final_result):
    """Build user-facing warnings in the shape the settings UI renders."""
    warnings = []
    seen = set()

    def add(title, detail="", code=None, log_type="warning"):
        title = (title or "").strip()
        detail = (detail or "").strip()
        key = (title, detail)
        if key in seen:
            return
        seen.add(key)
        warning = {
            "short_description": title or "Notice",
            "long_description": detail or title or "Notice",
            "message": detail or title or "Notice",
            "log_type": log_type,
        }
        if code:
            warning["code"] = code
        if title:
            warning["risk"] = title
        warnings.append(warning)

    rejection_reason = status_data.get("rejection_reason")
    rejection_detail = status_data.get("rejection_detail") or status_data.get("failure_reason")
    manual_review_reason = status_data.get("manual_review_reason")

    if rejection_detail or manual_review_reason:
        logger.info(
            "Idswyft provider detail for manual review: rejection_detail=%r manual_review_reason=%r",
            str(rejection_detail or "")[:500],
            str(manual_review_reason or "")[:500],
        )

    if final_result == "failed" or rejection_reason or rejection_detail:
        reason_key = str(rejection_reason or "").upper()
        if reason_key in REJECTION_REASON_TITLES:
            title = REJECTION_REASON_TITLES[reason_key]
            detail = REJECTION_REASON_DETAILS.get(
                reason_key,
                "Please try again with a clear, unexpired document in good lighting.",
            )
            safe_code = f"rejection_{reason_key.lower()}"
        elif final_result == "failed" and not rejection_reason:
            title = "Verification failed"
            detail = (
                "We could not verify your identity. Please try again with a "
                "clear, valid document."
            )
            safe_code = "verification_failed"
        else:
            title = "Verification issue"
            detail = (
                "We could not verify your documents automatically. Please try "
                "again with a clear, valid document."
            )
            safe_code = "verification_issue"
        add(title, detail, code=safe_code)

    if final_result == "manual_review" or manual_review_reason:
        add(
            "Manual review",
            "Your verification needs a quick manual check. We'll notify you once it's complete.",
            code="manual_review",
            log_type="information",
        )

    face = status_data.get("face_match_results")
    if isinstance(face, dict) and face:
        if face.get("passed") is False and not face.get("skipped_reason"):
            add(
                "Face match failed",
                "The selfie did not match the photo on your document. Please try again in good lighting.",
                code="face_mismatch",
            )
        if face.get("skipped_reason"):
            logger.info(
                "Idswyft face match skipped reason: %s",
                str(face.get("skipped_reason"))[:500],
            )
            add(
                "Face match skipped",
                "The face match step was skipped. We'll review your verification manually.",
                code="face_match_skipped",
                log_type="information",
            )

    liveness = status_data.get("liveness_results")
    if isinstance(liveness, dict) and liveness:
        liveness_passed = liveness.get(
            "liveness_passed", liveness.get("passed")
        )
        if liveness_passed is False:
            add(
                "Liveness check failed",
                "We could not confirm that you are a real person. Please retry the live capture in good lighting.",
                code="liveness_failed",
            )

    cross = status_data.get("cross_validation_results")
    if isinstance(cross, dict) and cross:
        verdict = str(cross.get("verdict") or "").upper()
        if verdict == "REVIEW":
            add(
                "Document review",
                "Some document details could not be automatically cross-validated.",
                code="cross_validation_review",
                log_type="information",
            )
        elif verdict == "REJECT":
            add(
                "Document check failed",
                "The front and back of your document could not be validated together.",
                code="cross_validation_failed",
            )

    if final_result == "failed" and not warnings:
        add(
            "Verification failed",
            "We could not verify your identity. Please try again with a clear, valid document.",
        )

    return warnings


def apply_status(identity, status_data):
    """Apply an Idswyft status response to *identity* and save if changed.

    Returns True when any stored field changed.
    """
    raw_status = str(status_data.get("status") or "").upper()
    final_result = str(status_data.get("final_result") or "").lower()

    if final_result == "verified":
        new_status = APPROVED
    elif (
        final_result == "failed"
        or final_result == "manual_review"
        or raw_status == "HARD_REJECTED"
    ):
        # Koraa reviews identity documents manually. An automated rejection is
        # accepted into the manual review queue instead of declining the user.
        new_status = IN_REVIEW
    else:
        new_status = IN_PROGRESS

    updates = {
        "verification_status": new_status,
        "warnings": [] if new_status == APPROVED else _build_warnings(status_data, final_result),
    }

    ocr = status_data.get("ocr_data")
    if isinstance(ocr, dict) and ocr:
        first_name, last_name = _split_name(ocr)
        if first_name:
            updates["first_name"] = first_name
        if last_name:
            updates["last_name"] = last_name
        document_number = ocr.get("document_number") or ocr.get("id_number")
        if document_number:
            updates["document_number"] = str(document_number)[:100]
        document_type = _document_type_label(
            ocr.get("detected_document_type") or ocr.get("document_type")
        )
        if document_type:
            updates["document_type"] = document_type

    face_status, face_score = _face_match_fields(status_data)
    if face_status is not None:
        updates["face_match_status"] = face_status
    if face_score is not None:
        updates["face_match_score"] = face_score

    changed = False
    for field, value in updates.items():
        if getattr(identity, field) != value:
            setattr(identity, field, value)
            changed = True

    if changed:
        identity.save()
        logger.info(
            "Idswyft verification %s updated merchant %s: status=%s final_result=%s",
            identity.idswyft_verification_id,
            identity.merchant_id,
            new_status,
            final_result or raw_status,
        )

    return changed


def start_verification(identity, redirect_url=None, verification_mode=None):
    """Initialize an Idswyft session for *identity* and persist its UUID."""
    data = initialize_verification(
        user_id=identity.merchant.user_id,
        verification_mode=verification_mode,
        redirect_url=redirect_url,
    )

    identity.idswyft_verification_id = data["verification_id"]
    identity.verification_status = IN_PROGRESS
    identity.warnings = []
    identity.face_match_status = None
    identity.face_match_score = None
    identity.save()

    return data


def sync_identity(identity):
    """Poll Idswyft for the identity's active verification and apply changes."""
    if not identity.idswyft_verification_id:
        return False
    status_data = get_verification_status(str(identity.idswyft_verification_id))
    return apply_status(identity, status_data)
