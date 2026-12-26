"""Meta Graph / Marketing API client for Koraa Ads.

Only this module talks HTTP to Meta. It builds current-version Graph calls,
converts account-currency amounts to Meta minor units (offset 100 for XAF),
classifies errors into safe categories and writes a sanitized integration log.
Access tokens are sent in the Authorization header and are never placed in a
URL, logged, or returned to a seller.
"""

from __future__ import annotations

import base64
import json as json_module
import logging
import mimetypes
import re
import time
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

import requests
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.utils import timezone

logger = logging.getLogger(__name__)

#: Meta's ad-account currency offset is 1 for these currencies and 100 for all
#: others (including XAF). This is Meta's list, not ISO 4217 — TWD is offset 1
#: at Meta despite having cents in ISO.
ZERO_DECIMAL_CURRENCIES = frozenset(
    {"CLP", "COP", "CRC", "HUF", "IDR", "ISK", "JPY", "KRW", "PYG", "TWD", "VND"}
)

#: Meta Graph API error categories.
AUTH_CODES = frozenset({"190"})
RATE_LIMIT_CODES = frozenset({"4", "17", "32", "613", "80004"})
PERMISSION_CODES = frozenset({"10", "200", "270", "272", "294", "299"})


def currency_offset(currency: str | None) -> int:
    code = (currency or "XAF").upper()
    return 1 if code in ZERO_DECIMAL_CURRENCIES else 100


def to_minor_units(amount, currency: str | None = "XAF") -> int:
    """Convert an account-currency amount to Meta's integer minor units."""
    try:
        value = Decimal(str(amount))
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise ValueError("Invalid amount for Meta minor-unit conversion.") from exc
    offset = Decimal(currency_offset(currency))
    return int((value * offset).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def from_insights_spend(value) -> Decimal:
    """Parse Meta insights ``spend``.

    Insights spend is returned as a decimal string in the ad account's currency
    (for example ``"1234.50"`` or ``"1234"`` for zero-decimal XAF), *not* in
    offset minor units. Do not divide it by the currency offset.
    """
    try:
        return max(Decimal(str(value or "0")), Decimal("0")).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError, TypeError):
        return Decimal("0.00")


def _encode_form(payload: dict | None) -> dict:
    """Encode a Graph API payload as ``application/x-www-form-urlencoded``.

    Meta accepts nested objects/arrays as JSON strings in form fields and
    boolean values as lowercase ``true``/``false``. Form encoding is the
    documented format for Marketing API writes.
    """
    encoded: dict[str, str] = {}
    for key, value in (payload or {}).items():
        if value is None:
            continue
        if isinstance(value, (dict, list)):
            encoded[str(key)] = json_module.dumps(value, separators=(",", ":"))
        elif isinstance(value, bool):
            encoded[str(key)] = "true" if value else "false"
        else:
            encoded[str(key)] = str(value)
    return encoded


def _sanitize_message(text: str, limit: int = 500) -> str:
    """Remove anything that looks like a secret before storing/logging."""
    cleaned = str(text or "")
    cleaned = re.sub(r"(?i)access_token=[^&\s]+", "access_token=[redacted]", cleaned)
    cleaned = re.sub(r"\bEAA[A-Za-z0-9_-]{10,}\b", "[redacted-token]", cleaned)
    cleaned = re.sub(r"(?i)bearer\s+[A-Za-z0-9._~+/=-]+", "Bearer [redacted]", cleaned)
    return cleaned[:limit]


class MetaError(Exception):
    """Base error. ``str(exc)`` is sanitized and safe for server logs only."""

    code = ""
    subcode = ""
    http_status: int | None = None

    def __init__(
        self,
        message: str,
        *,
        code: str = "",
        subcode: str = "",
        http_status: int | None = None,
    ):
        super().__init__(_sanitize_message(message))
        self.code = str(code or "")
        self.subcode = str(subcode or "")
        self.http_status = http_status


class MetaNotConfigured(MetaError):
    pass


class MetaAuthError(MetaError):
    pass


class MetaPermissionError(MetaError):
    pass


class MetaUnavailable(MetaError):
    pass


class MetaRateLimitError(MetaUnavailable):
    pass


class MetaValidationError(MetaError):
    pass


def friendly_meta_error(exc: Exception) -> str:
    """Seller/operator-facing copy. Never includes raw provider diagnostics."""
    if isinstance(exc, MetaNotConfigured):
        return (
            "Koraa Ads is not connected to Meta yet. Please contact Koraa support."
        )
    if isinstance(exc, MetaAuthError):
        return (
            "Meta authorization needs attention. Koraa support must refresh the "
            "Meta connection before this campaign can continue."
        )
    if isinstance(exc, MetaPermissionError):
        return (
            "The Meta connection is missing a permission required for this action. "
            "Koraa support needs to review the app access."
        )
    if isinstance(exc, MetaRateLimitError):
        return (
            "Meta is temporarily rate-limiting requests. This will be retried "
            "automatically — no need to submit again."
        )
    if isinstance(exc, MetaValidationError):
        return (
            "Meta rejected the campaign setup. Koraa support needs to review the "
            "campaign configuration before it can be published."
        )
    if isinstance(exc, MetaUnavailable):
        return (
            "Meta could not be reached to confirm this action. No duplicate campaign "
            "will be created; it will be retried."
        )
    return "An unexpected Meta integration error occurred. Please contact support."


class MetaGraphClient:
    """Thin synchronous client around Meta Graph/Marketing API."""

    def __init__(self, configuration):
        self.configuration = configuration
        self.base_url = str(
            getattr(settings, "META_GRAPH_API_BASE_URL", "https://graph.facebook.com")
        ).rstrip("/")
        self.version = (
            getattr(configuration, "graph_api_version", "")
            or getattr(settings, "META_GRAPH_API_VERSION", "v27.0")
            or "v27.0"
        ).strip("/")
        self.timeout = int(getattr(settings, "META_GRAPH_TIMEOUT_SECONDS", 20) or 20)

    # ── Request chokepoint ──────────────────────────────────────────────
    def _record_log(
        self,
        *,
        action: str,
        method: str,
        endpoint: str,
        status_code: int | None,
        ok: bool,
        error_code: str = "",
        error_subcode: str = "",
        error_message: str = "",
        duration_ms: int = 0,
        ad_account=None,
        campaign=None,
    ) -> None:
        try:
            from .models import MetaIntegrationLog

            MetaIntegrationLog.objects.create(
                configuration=self.configuration if getattr(self.configuration, "pk", None) else None,
                ad_account=ad_account,
                campaign=campaign,
                action=action[:80],
                method=method[:10],
                endpoint=endpoint[:255],
                status_code=status_code,
                ok=ok,
                error_code=str(error_code or "")[:32],
                error_subcode=str(error_subcode or "")[:32],
                error_message=_sanitize_message(error_message, 1000),
                duration_ms=max(0, int(duration_ms)),
            )
        except Exception:  # noqa: BLE001 — logging must never break a Meta call
            logger.exception("Could not persist Meta integration log")

    def _mark_token_invalid(self, message: str) -> None:
        cfg = self.configuration
        cfg.is_token_valid = False
        cfg.last_checked_at = timezone.now()
        cfg.last_error = _sanitize_message(message, 300)
        if getattr(cfg, "pk", None):
            try:
                cfg.save(
                    update_fields=["is_token_valid", "last_checked_at", "last_error", "updated_at"]
                )
            except Exception:  # noqa: BLE001
                logger.exception("Could not persist Meta token health state")

    def _request(
        self,
        method: str,
        path: str,
        *,
        action: str,
        params: dict | None = None,
        json: dict | None = None,
        data: dict | None = None,
        files: dict | None = None,
        ad_account=None,
        campaign=None,
    ) -> dict:
        token = (self.configuration.access_token or "").strip()
        if not token:
            raise MetaNotConfigured("Meta access token is not configured.")

        endpoint = f"{self.base_url}/{self.version}/{path.lstrip('/')}"
        headers = {
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
        }
        if json is not None and data is None:
            data = _encode_form(json)
        started = time.monotonic()
        try:
            response = requests.request(
                method.upper(),
                endpoint,
                headers=headers,
                params=params,
                data=data,
                files=files,
                timeout=self.timeout,
            )
        except requests.RequestException as exc:
            duration_ms = int((time.monotonic() - started) * 1000)
            self._record_log(
                action=action,
                method=method,
                endpoint=f"/{self.version}/{path.lstrip('/')}",
                status_code=None,
                ok=False,
                error_message=_sanitize_message(str(exc)),
                duration_ms=duration_ms,
                ad_account=ad_account,
                campaign=campaign,
            )
            raise MetaUnavailable(f"Meta request failed: {exc}") from exc

        duration_ms = int((time.monotonic() - started) * 1000)
        try:
            body = response.json() if response.content else {}
        except ValueError:
            body = {}
        if not isinstance(body, dict):
            body = {"data": body} if isinstance(body, list) else {}

        error = body.get("error") if isinstance(body, dict) else None
        if response.status_code >= 400 or isinstance(error, dict):
            err = error if isinstance(error, dict) else {}
            code = str(err.get("code") or "")
            subcode = str(err.get("error_subcode") or "")
            raw_message = str(err.get("message") or response.text or "Meta request failed")
            self._record_log(
                action=action,
                method=method,
                endpoint=f"/{self.version}/{path.lstrip('/')}",
                status_code=response.status_code,
                ok=False,
                error_code=code,
                error_subcode=subcode,
                error_message=raw_message,
                duration_ms=duration_ms,
                ad_account=ad_account,
                campaign=campaign,
            )
            message = _sanitize_message(raw_message)
            if response.status_code == 401 or code in AUTH_CODES:
                self._mark_token_invalid("Meta access token is invalid or expired.")
                raise MetaAuthError(
                    message,
                    code=code,
                    subcode=subcode,
                    http_status=response.status_code,
                )
            if response.status_code == 429 or code in RATE_LIMIT_CODES:
                raise MetaRateLimitError(
                    message,
                    code=code,
                    subcode=subcode,
                    http_status=response.status_code,
                )
            if response.status_code >= 500:
                raise MetaUnavailable(
                    message,
                    code=code,
                    subcode=subcode,
                    http_status=response.status_code,
                )
            if response.status_code == 403 or code in PERMISSION_CODES:
                raise MetaPermissionError(
                    message,
                    code=code,
                    subcode=subcode,
                    http_status=response.status_code,
                )
            raise MetaValidationError(
                message,
                code=code,
                subcode=subcode,
                http_status=response.status_code,
            )

        self._record_log(
            action=action,
            method=method,
            endpoint=f"/{self.version}/{path.lstrip('/')}",
            status_code=response.status_code,
            ok=True,
            duration_ms=duration_ms,
            ad_account=ad_account,
            campaign=campaign,
        )
        return body

    # ── Account / identity ──────────────────────────────────────────────
    def validate_token(self) -> dict:
        try:
            body = self._request(
                "GET",
                "me",
                action="validate_token",
                params={"fields": "id,name"},
            )
        except MetaError as exc:
            self.configuration.is_token_valid = False
            self.configuration.last_checked_at = timezone.now()
            self.configuration.last_error = friendly_meta_error(exc)
            if getattr(self.configuration, "pk", None):
                self.configuration.save(
                    update_fields=[
                        "is_token_valid",
                        "last_checked_at",
                        "last_error",
                        "updated_at",
                    ]
                )
            raise
        self.configuration.is_token_valid = True
        self.configuration.last_checked_at = timezone.now()
        self.configuration.last_error = ""
        if getattr(self.configuration, "pk", None):
            self.configuration.save(
                update_fields=["is_token_valid", "last_checked_at", "last_error", "updated_at"]
            )
        return body

    def list_ad_accounts(self) -> list[dict]:
        body = self._request(
            "GET",
            "me/adaccounts",
            action="list_ad_accounts",
            params={
                "fields": "id,account_id,name,currency,timezone_name,account_status",
                "limit": 100,
            },
        )
        rows = body.get("data") or []
        return rows if isinstance(rows, list) else []

    # ── Media upload ────────────────────────────────────────────────────
    def upload_image(self, ad_account_id: str, raw: bytes, filename: str,
                     *, ad_account=None, campaign=None) -> str:
        encoded = base64.b64encode(raw).decode("ascii")
        body = self._request(
            "POST",
            f"{ad_account_id}/adimages",
            action="upload_image",
            # Meta documents `bytes` as the base64 form field for ad images.
            data={"bytes": encoded},
            ad_account=ad_account,
            campaign=campaign,
        )
        images = body.get("images")
        if isinstance(images, dict):
            for value in images.values():
                if isinstance(value, dict) and value.get("hash"):
                    return str(value["hash"])
        if body.get("hash"):
            return str(body["hash"])
        raise MetaValidationError("Meta upload did not return an image hash.")

    def upload_video(self, ad_account_id: str, raw: bytes, filename: str,
                     *, title: str = "", ad_account=None, campaign=None) -> str:
        mime = mimetypes.guess_type(filename)[0] or "video/mp4"
        body = self._request(
            "POST",
            f"{ad_account_id}/advideos",
            action="upload_video",
            files={"source": (filename, raw, mime)},
            data={"title": (title or filename)[:200]},
            ad_account=ad_account,
            campaign=campaign,
        )
        video_id = body.get("id") or body.get("video_id")
        if not video_id:
            raise MetaValidationError("Meta upload did not return a video id.")
        return str(video_id)

    def get_video_status(self, video_id: str) -> str:
        body = self._request(
            "GET",
            str(video_id),
            action="get_video_status",
            params={"fields": "status"},
        )
        status = body.get("status")
        if isinstance(status, dict):
            status = status.get("video_status") or status.get("status")
        return str(status or "").lower()

    # ── Campaign hierarchy ──────────────────────────────────────────────
    def create_campaign(self, ad_account_id: str, payload: dict,
                        *, ad_account=None, campaign=None) -> str:
        body = self._request(
            "POST",
            f"{ad_account_id}/campaigns",
            action="create_campaign",
            json=payload,
            ad_account=ad_account,
            campaign=campaign,
        )
        if not body.get("id"):
            raise MetaValidationError("Meta did not return a campaign id.")
        return str(body["id"])

    def create_ad_set(self, ad_account_id: str, payload: dict,
                      *, ad_account=None, campaign=None) -> str:
        body = self._request(
            "POST",
            f"{ad_account_id}/adsets",
            action="create_ad_set",
            json=payload,
            ad_account=ad_account,
            campaign=campaign,
        )
        if not body.get("id"):
            raise MetaValidationError("Meta did not return an ad set id.")
        return str(body["id"])

    def create_ad_creative(self, ad_account_id: str, payload: dict,
                           *, ad_account=None, campaign=None) -> str:
        body = self._request(
            "POST",
            f"{ad_account_id}/adcreatives",
            action="create_ad_creative",
            json=payload,
            ad_account=ad_account,
            campaign=campaign,
        )
        if not body.get("id"):
            raise MetaValidationError("Meta did not return a creative id.")
        return str(body["id"])

    def create_ad(self, ad_account_id: str, payload: dict,
                  *, ad_account=None, campaign=None) -> str:
        body = self._request(
            "POST",
            f"{ad_account_id}/ads",
            action="create_ad",
            json=payload,
            ad_account=ad_account,
            campaign=campaign,
        )
        if not body.get("id"):
            raise MetaValidationError("Meta did not return an ad id.")
        return str(body["id"])

    def update_status(self, object_id: str, status_value: str,
                      *, action: str = "update_status", ad_account=None,
                      campaign=None) -> dict:
        return self._request(
            "POST",
            str(object_id),
            action=action,
            json={"status": status_value},
            ad_account=ad_account,
            campaign=campaign,
        )

    def get_ad_review(self, meta_ad_id: str) -> dict:
        return self._request(
            "GET",
            str(meta_ad_id),
            action="get_ad_review",
            params={"fields": "effective_status,review_status,ad_review_feedback,issues_info"},
        )

    # ── Insights ────────────────────────────────────────────────────────
    def get_campaign_insights(
        self,
        meta_campaign_id: str,
        *,
        since: str,
        until: str,
        ad_account=None,
        campaign=None,
    ) -> list[dict]:
        body = self._request(
            "GET",
            f"{meta_campaign_id}/insights",
            action="get_campaign_insights",
            params={
                "level": "campaign",
                "time_increment": 1,
                "time_range": f'{{"since":"{since}","until":"{until}"}}',
                "fields": (
                    "campaign_id,campaign_name,date_start,date_stop,impressions,"
                    "reach,clicks,actions,spend"
                ),
                "limit": 500,
            },
            ad_account=ad_account,
            campaign=campaign,
        )
        rows = body.get("data") or []
        return rows if isinstance(rows, list) else []


def client_for(configuration) -> MetaGraphClient:
    if configuration is None:
        raise MetaNotConfigured("Meta configuration is missing.")
    return MetaGraphClient(configuration)


# ── Payload builders ────────────────────────────────────────────────────────


def build_campaign_payload(campaign) -> dict:
    """Meta Campaign payload. Created PAUSED until an operator confirms."""
    return {
        "name": campaign.name[:255],
        "objective": "OUTCOME_TRAFFIC",
        "buying_type": "AUCTION",
        "status": "PAUSED",
        "special_ad_categories": [],
    }


def build_targeting_payload(campaign, request_obj) -> dict:
    """Audience targeting combined with placement positions."""
    from .placements import build_meta_targeting

    countries = [str(c).upper() for c in (request_obj.country_codes or []) if str(c).strip()]
    if not countries:
        countries = [str(getattr(settings, "ADS_DEFAULT_COUNTRY", "CM")).upper()]
    target = build_meta_targeting(request_obj.placements or [])
    target["geo_locations"] = {"countries": countries}
    target["age_min"] = int(request_obj.age_min or 18)
    target["age_max"] = int(request_obj.age_max or 65)
    if request_obj.gender == "men":
        target["genders"] = [1]
    elif request_obj.gender == "women":
        target["genders"] = [2]
    return target


def build_ad_set_payload(campaign, request_obj, meta_account) -> dict:
    targeting = build_targeting_payload(campaign, request_obj)
    start = campaign.start_time
    end = campaign.end_time
    if start is None or end is None:
        raise MetaValidationError("Campaign start and end times must be set.")
    account_currency = str(getattr(meta_account, "currency", "") or "").upper()
    snapshot_currency = str(getattr(campaign, "meta_currency", "") or "").upper()
    if account_currency and snapshot_currency and account_currency != snapshot_currency:
        raise MetaValidationError(
            "The Meta ad account currency does not match the campaign launch snapshot."
        )
    # Prefer the frozen launch conversion; fall back for legacy campaigns and
    # lightweight test doubles that only provide a minor-unit converter.
    frozen_minor = int(getattr(campaign, "meta_budget_minor", 0) or 0)
    if frozen_minor > 0:
        lifetime_minor = frozen_minor
    else:
        campaign_currency = str(
            getattr(campaign, "currency", "") or account_currency or "XAF"
        ).upper()
        if account_currency and campaign_currency != account_currency:
            from . import fx

            try:
                quote = fx.quote_from_snapshot(campaign)
                _, lifetime_minor = fx.convert_budget_to_meta(
                    campaign.budget_total,
                    campaign_currency,
                    account_currency,
                    quote,
                )
            except fx.FxError as exc:
                raise MetaValidationError(str(exc)) from exc
        else:
            lifetime_minor = meta_account.to_meta_minor(campaign.budget_total)
    return {
        "name": f"{campaign.name[:220]} — traffic"[:255],
        "campaign_id": campaign.meta_campaign_id,
        "billing_event": "IMPRESSIONS",
        "optimization_goal": "LINK_CLICKS",
        "destination_type": "WEBSITE",
        "lifetime_budget": str(lifetime_minor),
        "start_time": start.isoformat(),
        "end_time": end.isoformat(),
        "targeting": targeting,
        "status": "PAUSED",
    }


def build_creative_payload(campaign, creative) -> dict:
    link_data = {
        "link": creative.destination_url,
        "message": creative.primary_text or creative.headline,
        "name": creative.headline,
        "description": creative.description,
        "call_to_action": {
            "type": creative.call_to_action,
            "value": {"link": creative.destination_url},
        },
    }
    if creative.kind == "image":
        if not creative.image_hash:
            raise MetaValidationError("Creative image has not been uploaded.")
        link_data["image_hash"] = creative.image_hash
        story_data_key = "link_data"
        story_data = link_data
    else:
        if not creative.video_id:
            raise MetaValidationError("Creative video has not been uploaded.")
        story_data = {
            "video_id": creative.video_id,
            "message": creative.primary_text or creative.headline,
            "title": creative.headline,
            "link_description": creative.description,
            "call_to_action": {
                "type": creative.call_to_action,
                "value": {"link": creative.destination_url},
            },
        }
        story_data_key = "video_data"

    if not creative.page_id and not creative.instagram_user_id:
        raise MetaValidationError("Creative requires a Page or Instagram identity.")
    object_story_spec = {}
    if creative.page_id:
        object_story_spec["page_id"] = creative.page_id
    if creative.instagram_user_id:
        object_story_spec["instagram_user_id"] = creative.instagram_user_id
    object_story_spec[story_data_key] = story_data

    payload = {
        "name": f"Koraa Ads — {campaign.name}"[:255],
        "object_story_spec": object_story_spec,
    }
    # Meta Graph API v26+ accepts either the WhatsApp identity id or the
    # WhatsApp phone number in wamo_whatsapp_identity_spec. If both are supplied
    # they must resolve to the same profile; sending one is unambiguous.
    if creative.whatsapp_identity_id:
        payload["wamo_whatsapp_identity_spec"] = {
            "wamo_whatsapp_identity_id": creative.whatsapp_identity_id
        }
    elif creative.whatsapp_phone_number:
        payload["wamo_whatsapp_identity_spec"] = {
            "whatsapp_phone_number": creative.whatsapp_phone_number
        }
    return payload


def build_ad_payload(campaign, ad) -> dict:
    return {
        "name": f"Koraa Ads — {campaign.name}"[:255],
        "adset_id": ad.ad_set.meta_ad_set_id,
        "creative": {"creative_id": ad.creative.meta_creative_id},
        "status": "PAUSED",
    }
