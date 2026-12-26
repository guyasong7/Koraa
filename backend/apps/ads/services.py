"""Core Koraa Ads business logic: money, approvals, publishing, reporting.

This module is deliberately separate from HTTP views so Celery tasks, the
management commands and tests all exercise the same state machine. Every
wallet/budget movement takes database row locks and writes an immutable
``AdvertisingTransaction`` ledger row. Meta API calls are made outside long
row locks; each remote id is persisted immediately so a retry resumes rather
than creating a duplicate campaign/ad set/creative/ad.
"""

from __future__ import annotations

import hashlib
import logging
import secrets
import time
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from urllib.parse import urlparse

from django.conf import settings
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.utils import timezone

from . import fx, meta
from .models import (
    AdCampaign,
    AdCreative,
    AdMedia,
    AdSet,
    Advertisement,
    AdvertisingApproval,
    AdvertisingAuditLog,
    AdvertisingBudget,
    AdvertisingFxRate,
    AdvertisingInvoice,
    AdvertisingPlacement,
    AdvertisingReport,
    AdvertisingRequest,
    AdvertisingTransaction,
    AdvertisingWallet,
    MetaAdAccount,
    MetaBusinessConfiguration,
)
from .placements import PLACEMENTS, catalogue, validate_selected_placements

logger = logging.getLogger(__name__)

ZERO = Decimal("0.00")
ONE = Decimal("1")
MAX_DAILY_SYNC_ERROR = 255


# ── Errors ──────────────────────────────────────────────────────────────────


class AdsError(Exception):
    """A seller/admin-actionable Ads error with safe display copy."""

    def __init__(self, message: str, *, status_code: int = 400, code: str = "error"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


# ── Money helpers ───────────────────────────────────────────────────────────


def money(value) -> Decimal:
    try:
        return Decimal(str(value or "0")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise AdsError("Invalid monetary amount.") from exc


def setup_fee_percent() -> Decimal:
    return Decimal(str(getattr(settings, "ADS_SERVICE_FEE_PERCENT", 10))).quantize(
        Decimal("0.01")
    )


def compute_service_fee(ad_budget, percent=None) -> Decimal:
    rate = money(percent if percent is not None else setup_fee_percent())
    # XAF has no minor unit, so the fee is rounded to a whole franc.
    return (money(ad_budget) * rate / Decimal("100")).quantize(ONE, rounding=ROUND_HALF_UP) * ONE


def compute_cost(ad_budget, percent=None) -> tuple[Decimal, Decimal, Decimal]:
    budget = money(ad_budget)
    fee = compute_service_fee(budget, percent)
    return budget, fee, money(budget + fee)


# ── Configuration helpers ───────────────────────────────────────────────────


def get_active_configuration() -> MetaBusinessConfiguration | None:
    return (
        MetaBusinessConfiguration.objects.filter(is_active=True)
        .order_by("-updated_at")
        .first()
    )


def get_effective_configuration() -> MetaBusinessConfiguration:
    """DB configuration or an unsaved env-backed shell for availability UI."""
    config = get_active_configuration()
    if config is not None:
        return config
    return MetaBusinessConfiguration(
        name="Environment Meta configuration",
        default_page_id=str(getattr(settings, "META_PAGE_ID", "") or "").strip(),
        default_instagram_user_id=str(getattr(settings, "META_INSTAGRAM_USER_ID", "") or "").strip(),
        default_whatsapp_identity_id=str(getattr(settings, "META_WHATSAPP_IDENTITY_ID", "") or "").strip(),
        default_whatsapp_phone_number=str(getattr(settings, "META_WHATSAPP_PHONE_NUMBER", "") or "").strip(),
        graph_api_version=str(getattr(settings, "META_GRAPH_API_VERSION", "v27.0") or "v27.0"),
        is_active=False,
    )


def get_active_config_for_launch() -> MetaBusinessConfiguration:
    config = get_active_configuration()
    if config is None:
        raise AdsError(
            "Meta Ads integration is not configured yet. Koraa support must connect "
            "the Meta Business configuration before publishing.",
            status_code=400,
            code="meta_not_configured",
        )
    if not config.has_access_token:
        raise AdsError(
            "Meta Ads access token is not configured. Koraa support must add it before publishing.",
            status_code=400,
            code="meta_not_configured",
        )
    return config


def get_default_ad_account() -> MetaAdAccount:
    """Return the active Meta ad account campaigns should launch on.

    Meta settles ad spend in the ad account's own currency, which may differ
    from the seller wallet (production accounts are USD while the wallet is
    XAF). Any currency is allowed here; ``launch_request`` resolves and freezes
    an unexpired FX quote between the wallet and the account currency.
    """
    accounts = MetaAdAccount.objects.filter(is_active=True).select_related("configuration")
    account = accounts.filter(is_default=True).first()
    if account is not None:
        return account
    preferred_id = str(getattr(settings, "META_AD_ACCOUNT_ID", "") or "").strip()
    if preferred_id and not preferred_id.startswith("act_"):
        preferred_id = f"act_{preferred_id}"
    if preferred_id:
        account = accounts.filter(ad_account_id=preferred_id).first()
        if account is not None:
            return account
    currency = str(getattr(settings, "ADS_CURRENCY", "XAF")).upper()
    account = accounts.filter(currency=currency).order_by("-updated_at").first()
    if account is None:
        account = accounts.order_by("-updated_at").first()
    if account is None:
        raise AdsError(
            "No Meta ad account is configured for Koraa Ads. Koraa support must connect "
            "an ad account before publishing.",
            status_code=400,
            code="meta_not_configured",
        )
    return account


def get_wallet(user) -> AdvertisingWallet:
    wallet, _ = AdvertisingWallet.objects.get_or_create(
        user=user,
        defaults={"currency": str(getattr(settings, "ADS_CURRENCY", "XAF")).upper()},
    )
    return wallet


def audit(
    actor,
    action: str,
    entity_type: str,
    entity_id,
    *,
    summary: str = "",
    metadata: dict | None = None,
    request=None,
) -> AdvertisingAuditLog:
    ip_hash = ""
    if request is not None:
        ip = request.META.get("REMOTE_ADDR", "") if hasattr(request, "META") else ""
        if ip:
            secret = str(getattr(settings, "SECRET_KEY", ""))
            ip_hash = hashlib.sha256(f"{secret}:{ip}".encode("utf-8")).hexdigest()[:32]
    return AdvertisingAuditLog.objects.create(
        actor=actor if getattr(actor, "is_authenticated", False) else None,
        action=action[:100],
        entity_type=entity_type[:50],
        entity_id=str(entity_id)[:64],
        summary=summary[:255],
        metadata=metadata or {},
        ip_hash=ip_hash,
    )


def _invoice_number() -> str:
    for _ in range(10):
        value = f"KRA-ADS-{timezone.now():%Y%m%d}-{secrets.token_hex(3).upper()}"
        if not AdvertisingInvoice.objects.filter(number=value).exists():
            return value
    return f"KRA-ADS-{timezone.now():%Y%m%d}-{secrets.token_hex(6).upper()}"


def create_invoice(
    *,
    wallet: AdvertisingWallet,
    kind: str,
    amount,
    line_items: list,
    request_obj=None,
    campaign=None,
    transaction_obj=None,
    metadata: dict | None = None,
) -> AdvertisingInvoice:
    return AdvertisingInvoice.objects.create(
        number=_invoice_number(),
        user=wallet.user,
        wallet=wallet,
        kind=kind,
        request=request_obj,
        campaign=campaign,
        transaction=transaction_obj,
        amount=money(amount),
        currency=wallet.currency,
        status=AdvertisingInvoice.Status.PAID,
        line_items=line_items,
        metadata=metadata or {},
    )


def _ledger(
    wallet: AdvertisingWallet,
    *,
    kind: str,
    amount,
    balance_after,
    reserved_after,
    description: str = "",
    reference: str = "",
    idempotency_key: str | None = None,
    request_obj=None,
    campaign=None,
    budget=None,
    metadata: dict | None = None,
    status: str = AdvertisingTransaction.Status.COMPLETED,
) -> tuple[AdvertisingTransaction, bool]:
    if idempotency_key:
        existing = AdvertisingTransaction.objects.filter(idempotency_key=idempotency_key).first()
        if existing is not None:
            return existing, False
    txn = AdvertisingTransaction.objects.create(
        wallet=wallet,
        user=wallet.user,
        kind=kind,
        amount=money(amount),
        balance_after=money(balance_after),
        reserved_after=money(reserved_after),
        currency=wallet.currency,
        status=status,
        description=description[:255],
        reference=str(reference or "")[:120],
        idempotency_key=idempotency_key,
        request=request_obj,
        campaign=campaign,
        budget=budget,
        metadata=metadata or {},
    )
    return txn, True


# ── Wallet top-up settlement (called from payments/webhooks/reconcile) ──────


def credit_wallet_topup(
    *,
    wallet_id,
    amount,
    currency: str,
    reference: str,
    idempotency_key: str,
    topup=None,
    metadata: dict | None = None,
) -> tuple[AdvertisingWallet, AdvertisingTransaction | None, bool]:
    """Credit a settled top-up exactly once under wallet row lock."""
    with transaction.atomic():
        wallet = AdvertisingWallet.objects.select_for_update().select_related("user").get(pk=wallet_id)
        existing = AdvertisingTransaction.objects.filter(idempotency_key=idempotency_key).first()
        if existing is not None:
            return wallet, existing, False

        topup_amount = money(amount)
        wallet.balance = money(wallet.balance + topup_amount)
        wallet.total_deposited = money(wallet.total_deposited + topup_amount)
        wallet.last_topup_at = timezone.now()
        if not wallet.currency:
            wallet.currency = currency
        wallet.save(
            update_fields=[
                "balance",
                "total_deposited",
                "last_topup_at",
                "updated_at",
            ]
        )
        txn, created = _ledger(
            wallet,
            kind=AdvertisingTransaction.Kind.TOPUP,
            amount=topup_amount,
            balance_after=wallet.balance,
            reserved_after=wallet.reserved_balance,
            description="Mobile Money wallet top-up",
            reference=reference,
            idempotency_key=idempotency_key,
            metadata={**(metadata or {}), "topup_id": str(topup.id) if topup else None},
        )
        if created:
            create_invoice(
                wallet=wallet,
                kind=AdvertisingInvoice.Kind.TOPUP,
                amount=topup_amount,
                line_items=[
                    {
                        "description": "Koraa Ads wallet top-up",
                        "quantity": 1,
                        "unit_amount": str(topup_amount),
                        "amount": str(topup_amount),
                    }
                ],
                transaction_obj=txn,
                metadata={"topup_id": str(topup.id) if topup else None, "provider": "fapshi"},
            )
        return wallet, txn, created


# ── Seller request helpers ──────────────────────────────────────────────────


def validate_destination_url(url: str) -> str:
    """Reject non-http(s), localhost/private destinations for external URLs."""
    from urllib.parse import urlsplit
    import ipaddress
    import socket

    cleaned = (url or "").strip()
    parsed = urlsplit(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise AdsError(
            "Enter a full website URL starting with https:// (for example https://example.com/offer).",
            code="invalid_destination_url",
        )
    host = (parsed.hostname or "").lower().strip(".")
    if not host or ("." not in host and host != "localhost"):
        raise AdsError("Enter a valid public website domain.", code="invalid_destination_url")
    if host == "localhost" or host.endswith(".local") or host.endswith(".internal"):
        raise AdsError("Use a public website URL, not a local address.", code="invalid_destination_url")
    try:
        literal = ipaddress.ip_address(host)
    except ValueError:
        literal = None
    if literal is not None and (
        literal.is_private or literal.is_loopback or literal.is_link_local
        or literal.is_reserved or literal.is_unspecified or literal.is_multicast
    ):
        raise AdsError(
            "Use a public website URL, not a private network address.",
            code="invalid_destination_url",
        )
    if literal is None:
        try:
            infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
        except (socket.gaierror, OSError):
            infos = []
        for info in infos[:4]:
            try:
                ip = ipaddress.ip_address(info[4][0])
            except ValueError:
                continue
            if (
                ip.is_private or ip.is_loopback or ip.is_link_local
                or ip.is_reserved or ip.is_unspecified or ip.is_multicast
            ):
                raise AdsError(
                    "Use a public website URL, not a private network address.",
                    code="invalid_destination_url",
                )
    return cleaned


def build_product_destination(store, product) -> str:
    base = store.storefront_url.rstrip("/")
    return f"{base}/?product={product.slug}"


def submit_request(*, user, validated_data: dict, media: AdMedia, idempotency_key: str | None = None):
    """Validate and create a pending advertising request.

    Balance is checked now as a helpful guard but not deducted until an admin
    approves and publishes the request. A pending request therefore never
    turns a wallet deposit into spend.
    """
    from apps.stores.access import accessible_stores

    if media is None or media.user_id != user.id:
        raise AdsError(
            "The uploaded creative was not found. Upload it again.",
            code="media_not_found",
        )

    key = (idempotency_key or "").strip() or None
    if key and len(key) > 128:
        raise AdsError("Idempotency key is too long.", code="invalid_idempotency_key")
    if key:
        existing = AdvertisingRequest.objects.filter(user=user, idempotency_key=key).first()
        if existing is not None:
            return existing

    config = get_effective_configuration()
    store = validated_data.get("store")
    product = validated_data.get("product")
    destination_type = validated_data.get("destination_type")

    if destination_type in ("product", "storefront"):
        if store is None:
            raise AdsError("Choose one of your stores as the destination.", code="invalid_destination")
        if store not in accessible_stores(user).all():
            raise AdsError("You can only advertise a store you have access to.", code="store_forbidden")
        if store.status != "published":
            raise AdsError(
                "Publish your storefront before advertising its products or storefront.",
                code="store_not_published",
            )
        if destination_type == "product":
            if product is None or product.store_id != store.id:
                raise AdsError("Choose a product that belongs to the selected store.", code="invalid_product")
            if product.status != "active":
                raise AdsError("Only active products can be advertised.", code="product_inactive")
            destination_url = build_product_destination(store, product)
        else:
            destination_url = store.storefront_url
    else:
        destination_url = validate_destination_url(validated_data.get("destination_url", ""))

    if not validated_data.get("rights_confirmed"):
        raise AdsError(
            "Confirm that you own or have permission to use the advertised product, brand, "
            "media and destination.",
            code="rights_confirmation_required",
        )
    if not validated_data.get("policy_confirmed"):
        raise AdsError(
            "Confirm that the ad does not promote prohibited or misleading content.",
            code="policy_confirmation_required",
        )

    try:
        placements = validate_selected_placements(
            validated_data.get("placements") or [], config
        )
    except ValueError as exc:
        raise AdsError(str(exc), code="placement_unavailable") from exc

    budget = money(validated_data.get("ad_budget"))
    min_budget = Decimal(getattr(settings, "ADS_MIN_BUDGET_XAF", 1000))
    max_budget = Decimal(getattr(settings, "ADS_MAX_BUDGET_XAF", 50_000_000))
    if budget < min_budget:
        raise AdsError(f"The minimum ad budget is {int(min_budget):,} XAF.", code="budget_too_low")
    if budget > max_budget:
        raise AdsError(f"The maximum ad budget is {int(max_budget):,} XAF.", code="budget_too_high")
    if budget != budget.to_integral_value():
        raise AdsError("Budget must be a whole number of XAF.", code="budget_invalid")

    duration = int(validated_data.get("duration_days") or 7)
    min_days = int(getattr(settings, "ADS_MIN_DURATION_DAYS", 1))
    max_days = int(getattr(settings, "ADS_MAX_DURATION_DAYS", 90))
    if duration < min_days or duration > max_days:
        raise AdsError(f"Duration must be between {min_days} and {max_days} days.", code="duration_invalid")

    daily_limit = validated_data.get("daily_limit")
    if daily_limit is not None:
        daily_limit = money(daily_limit)
        if daily_limit != daily_limit.to_integral_value():
            raise AdsError("Daily limit must be a whole number of XAF.", code="daily_limit_invalid")
        if daily_limit <= 0:
            raise AdsError("Daily limit must be greater than zero.", code="daily_limit_invalid")
        if daily_limit > budget:
            raise AdsError("Daily limit cannot exceed the total ad budget.", code="daily_limit_invalid")

    age_min = int(validated_data.get("age_min") or 18)
    age_max = int(validated_data.get("age_max") or 65)
    if age_min < 18 or age_max > 65 or age_min > age_max:
        raise AdsError("Audience age must be between 18 and 65 with a valid range.", code="age_invalid")

    countries = validated_data.get("country_codes") or [str(getattr(settings, "ADS_DEFAULT_COUNTRY", "CM")).upper()]
    countries = list(dict.fromkeys(str(c).strip().upper() for c in countries if str(c).strip()))
    if not countries or len(countries) > 10 or any(len(c) != 2 or not c.isalpha() for c in countries if c.isascii()):
        raise AdsError("Choose one or more valid 2-letter country codes (maximum 10).", code="audience_invalid")

    identity_mode = validated_data.get("identity_mode") or AdvertisingRequest.IdentityMode.KORAA_MANAGED
    seller_page_id = (validated_data.get("seller_page_id") or "").strip()
    if identity_mode == AdvertisingRequest.IdentityMode.SELLER_OWNED:
        if not seller_page_id:
            raise AdsError(
                "A seller-owned Meta identity requires a Facebook Page ID and confirmed rights.",
                code="identity_incomplete",
            )

    if validated_data.get("start_at") is not None:
        start_at = validated_data["start_at"]
        if start_at <= timezone.now() - timedelta(minutes=1):
            raise AdsError("Start date must be in the future.", code="start_invalid")
    else:
        start_at = None

    fee_percent = setup_fee_percent()
    _, fee, total = compute_cost(budget, fee_percent)

    wallet = get_wallet(user)
    if wallet.balance < total:
        shortfall = money(total - wallet.balance)
        raise AdsError(
            f"Your Ads wallet needs {int(shortfall):,} XAF more to cover this request "
            f"({int(total):,} XAF total). Top up your wallet first.",
            status_code=400,
            code="insufficient_wallet",
        )

    try:
        with transaction.atomic():
            request_obj = AdvertisingRequest.objects.create(
                user=user,
                status=AdvertisingRequest.Status.PENDING_REVIEW,
                name=validated_data.get("name") or _default_request_name(destination_type, product, store),
                store=store,
                product=product,
                destination_type=destination_type,
                destination_url=destination_url,
                media=media,
                headline=validated_data.get("headline", "").strip(),
                description=(validated_data.get("description") or "").strip(),
                primary_text=(validated_data.get("primary_text") or "").strip(),
                call_to_action=validated_data.get("call_to_action") or AdvertisingRequest.CallToAction.LEARN_MORE,
                country_codes=countries,
                age_min=age_min,
                age_max=age_max,
                gender=validated_data.get("gender") or "all",
                placements=placements,
                duration_days=duration,
                start_at=start_at,
                daily_limit=daily_limit,
                ad_budget=budget,
                service_fee_percent=fee_percent,
                service_fee_amount=fee,
                total_cost=total,
                currency=str(getattr(settings, "ADS_CURRENCY", "XAF")).upper(),
                rights_confirmed=True,
                policy_confirmed=True,
                identity_mode=identity_mode,
                seller_page_id=seller_page_id,
                seller_instagram_user_id=(validated_data.get("seller_instagram_user_id") or "").strip(),
                seller_whatsapp_identity_id=(validated_data.get("seller_whatsapp_identity_id") or "").strip(),
                seller_note=(validated_data.get("seller_note") or "").strip(),
                idempotency_key=key,
                submitted_at=timezone.now(),
            )
            AdvertisingApproval.objects.create(
                request=request_obj,
                status=AdvertisingApproval.Status.PENDING,
                policy_checks={
                    "rights_confirmed": True,
                    "policy_confirmed": True,
                },
            )
            _snapshot_request_placements(request_obj, config)
            audit(
                user,
                "request.submitted",
                "request",
                request_obj.id,
                summary=f"Submitted ad request for {request_obj.headline[:80]}",
                metadata={
                    "ad_budget": str(budget),
                    "service_fee": str(fee),
                    "placements": placements,
                },
            )
            return request_obj
    except IntegrityError as exc:
        if key:
            existing = AdvertisingRequest.objects.filter(user=user, idempotency_key=key).first()
            if existing is not None:
                return existing
        raise AdsError(
            "This request was already submitted.",
            status_code=409,
            code="duplicate_request",
        ) from exc


def _default_request_name(destination_type, product, store) -> str:
    if destination_type == "product" and product is not None:
        return f"{product.name} — {store.name}" if store else product.name
    if destination_type == "storefront" and store is not None:
        return f"{store.name} storefront"
    return "Website traffic campaign"


def _snapshot_request_placements(request_obj: AdvertisingRequest, config) -> None:
    AdvertisingPlacement.objects.filter(request=request_obj).delete()
    selected = set(request_obj.placements or [])
    for key in request_obj.placements or []:
        definition = PLACEMENTS.get(key)
        if definition is None:
            continue
        rows = catalogue(config, selected_keys=selected)
        row = next((r for r in rows if r["key"] == key), None)
        AdvertisingPlacement.objects.create(
            request=request_obj,
            key=key,
            label=definition.label,
            platform=definition.platform,
            position=definition.position,
            is_available=bool(row and row["available"]),
            unavailable_reason=(row or {}).get("unavailable_reason", "")[:255],
        )


def update_request_settings(request_obj: AdvertisingRequest, changes: dict, *, actor, http_request=None):
    """Admin editing before launch. Revalidates all dependent values."""
    if request_obj.status in (
        AdvertisingRequest.Status.LAUNCHED,
        AdvertisingRequest.Status.REJECTED,
        AdvertisingRequest.Status.CANCELLED,
    ):
        raise AdsError("This request can no longer be edited.", status_code=400)
    if hasattr(request_obj, "campaign"):
        raise AdsError("This request has already been launched and cannot be edited.", status_code=400)

    config = get_effective_configuration()
    updated_fields = []

    for field in ("headline", "description", "primary_text", "call_to_action", "name",
                  "seller_note", "admin_note", "seller_page_id", "seller_instagram_user_id",
                  "seller_whatsapp_identity_id", "identity_mode"):
        if field in changes:
            value = changes[field]
            setattr(request_obj, field, (value or "").strip() if isinstance(value, str) else value)
            updated_fields.append(field)

    for field in ("age_min", "age_max", "duration_days", "gender"):
        if field in changes and changes[field] is not None:
            setattr(request_obj, field, changes[field])
            updated_fields.append(field)

    if "country_codes" in changes and changes["country_codes"] is not None:
        countries = list(dict.fromkeys(str(c).strip().upper() for c in changes["country_codes"] if str(c).strip()))
        if not countries or len(countries) > 10 or any(len(c) != 2 or not c.isalpha() for c in countries):
            raise AdsError("Choose one or more valid 2-letter country codes (maximum 10).", code="audience_invalid")
        request_obj.country_codes = countries
        updated_fields.append("country_codes")

    if "placements" in changes and changes["placements"] is not None:
        try:
            # Operators may stage a placement while Meta configuration is being
            # completed; launch_request revalidates availability strictly.
            placements = validate_selected_placements(
                changes["placements"], config, allow_unconfigured=True
            )
        except ValueError as exc:
            raise AdsError(str(exc), code="placement_unavailable") from exc
        request_obj.placements = placements
        updated_fields.append("placements")

    if "ad_budget" in changes and changes["ad_budget"] is not None:
        budget = money(changes["ad_budget"])
        if budget < Decimal(getattr(settings, "ADS_MIN_BUDGET_XAF", 1000)) or budget > Decimal(
            getattr(settings, "ADS_MAX_BUDGET_XAF", 50_000_000)
        ) or budget != budget.to_integral_value():
            raise AdsError("Ad budget is outside the allowed range.", code="budget_invalid")
        request_obj.ad_budget = budget
        updated_fields.append("ad_budget")

    if "daily_limit" in changes:
        if changes["daily_limit"] in (None, "", 0):
            request_obj.daily_limit = None
        else:
            limit = money(changes["daily_limit"])
            if limit <= 0 or limit > request_obj.ad_budget or limit != limit.to_integral_value():
                raise AdsError("Daily limit must be a whole XAF amount no greater than the ad budget.", code="daily_limit_invalid")
            request_obj.daily_limit = limit
        updated_fields.append("daily_limit")

    if request_obj.daily_limit is not None and request_obj.daily_limit > request_obj.ad_budget:
        raise AdsError(
            "Daily limit cannot exceed the ad budget.",
            code="daily_limit_invalid",
        )

    if "start_at" in changes:
        start_at = changes["start_at"]
        if start_at is not None and start_at <= timezone.now() - timedelta(minutes=1):
            raise AdsError("Start date must be in the future.", code="start_invalid")
        request_obj.start_at = start_at
        updated_fields.append("start_at")

    if "destination_url" in changes and request_obj.destination_type == AdvertisingRequest.DestinationType.EXTERNAL_URL:
        request_obj.destination_url = validate_destination_url(changes["destination_url"])
        updated_fields.append("destination_url")

    # Recompute cost after budget changes.
    _, fee, total = compute_cost(request_obj.ad_budget, request_obj.service_fee_percent)
    request_obj.service_fee_amount = fee
    request_obj.total_cost = total
    updated_fields.extend(["service_fee_amount", "total_cost"])

    if request_obj.identity_mode == AdvertisingRequest.IdentityMode.SELLER_OWNED and not request_obj.seller_page_id:
        raise AdsError("Seller-owned identity requires a Facebook Page ID.", code="identity_incomplete")

    # Validate audience range after edits.
    if request_obj.age_min < 18 or request_obj.age_max > 65 or request_obj.age_min > request_obj.age_max:
        raise AdsError("Audience age must be between 18 and 65 with a valid range.", code="age_invalid")
    if request_obj.duration_days < int(getattr(settings, "ADS_MIN_DURATION_DAYS", 1)) or request_obj.duration_days > int(
        getattr(settings, "ADS_MAX_DURATION_DAYS", 90)
    ):
        raise AdsError("Duration is outside the allowed range.", code="duration_invalid")

    request_obj.save(update_fields=list(dict.fromkeys(updated_fields)) + ["updated_at"])
    _snapshot_request_placements(request_obj, config)
    audit(
        actor,
        "request.edited",
        "request",
        request_obj.id,
        summary="Updated ad request settings before launch",
        metadata={"fields": sorted(set(updated_fields))},
        request=http_request,
    )
    return request_obj


def decide_request(
    *,
    request_id,
    actor,
    decision: str,
    reason: str = "",
    http_request=None,
) -> AdvertisingRequest:
    decision = (decision or "").lower()
    mapping = {
        "approve": AdvertisingApproval.Status.APPROVED,
        "approved": AdvertisingApproval.Status.APPROVED,
        "reject": AdvertisingApproval.Status.REJECTED,
        "rejected": AdvertisingApproval.Status.REJECTED,
        "request_changes": AdvertisingApproval.Status.CHANGES_REQUESTED,
        "changes_requested": AdvertisingApproval.Status.CHANGES_REQUESTED,
    }
    status_value = mapping.get(decision)
    if status_value is None:
        raise AdsError("Decision must be approve, reject or request_changes.", code="invalid_decision")
    if status_value in (
        AdvertisingApproval.Status.REJECTED,
        AdvertisingApproval.Status.CHANGES_REQUESTED,
    ) and not (reason or "").strip():
        raise AdsError("A reason is required for this decision.", code="reason_required")

    with transaction.atomic():
        req = AdvertisingRequest.objects.select_for_update().get(pk=request_id)
        if req.status not in (
            AdvertisingRequest.Status.PENDING_REVIEW,
            AdvertisingRequest.Status.CHANGES_REQUESTED,
        ):
            raise AdsError(
                f"This request is already {req.get_status_display().lower()} and cannot be decided again.",
                status_code=409,
                code="invalid_status",
            )
        if hasattr(req, "campaign"):
            raise AdsError("This request already has a campaign.", status_code=409)

        approval = req.approvals.order_by("-created_at").first()
        now = timezone.now()
        if approval is None or approval.status != AdvertisingApproval.Status.PENDING:
            approval = AdvertisingApproval(request=req)
        approval.reviewer = actor
        approval.status = status_value
        approval.reason = (reason or "").strip()
        approval.decided_at = now
        approval.policy_checks = {
            **(approval.policy_checks or {}),
            "rights_confirmed": req.rights_confirmed,
            "policy_confirmed": req.policy_confirmed,
            "checked_by": getattr(actor, "email", ""),
        }
        approval.save()

        if status_value == AdvertisingApproval.Status.APPROVED:
            req.status = AdvertisingRequest.Status.APPROVED
        elif status_value == AdvertisingApproval.Status.REJECTED:
            req.status = AdvertisingRequest.Status.REJECTED
        else:
            req.status = AdvertisingRequest.Status.CHANGES_REQUESTED
        req.reviewed_at = now
        req.save(update_fields=["status", "reviewed_at", "updated_at"])

        audit(
            actor,
            f"request.{status_value}",
            "request",
            req.id,
            summary=(reason or f"Request {status_value}")[:255],
            metadata={"decision": status_value, "approval_id": str(approval.id)},
            request=http_request,
        )
        return req


def cancel_request(request_obj: AdvertisingRequest, *, actor, http_request=None) -> AdvertisingRequest:
    with transaction.atomic():
        req = AdvertisingRequest.objects.select_for_update().select_related("user").get(pk=request_obj.pk)
        if req.status == AdvertisingRequest.Status.CANCELLED:
            return req
        if req.status == AdvertisingRequest.Status.LAUNCHED or hasattr(req, "campaign"):
            raise AdsError(
                "This request has already been launched. Contact Koraa Ads support to stop the campaign.",
                status_code=400,
                code="already_launched",
            )
        if req.status == AdvertisingRequest.Status.REJECTED:
            raise AdsError("Rejected requests cannot be cancelled.", status_code=400)
        req.status = AdvertisingRequest.Status.CANCELLED
        req.save(update_fields=["status", "updated_at"])
        audit(
            actor,
            "request.cancelled",
            "request",
            req.id,
            summary="Seller cancelled the ad request",
            request=http_request,
        )
        return req


# ── Launch / budget reservation ─────────────────────────────────────────────


def _fx_launch_metadata(quote: fx.FxQuote, *, meta_currency, meta_budget_amount, meta_budget_minor) -> dict:
    """JSON-safe frozen FX snapshot attached to ledger/invoice/audit rows."""
    return {
        "meta_currency": meta_currency,
        "meta_budget_amount": str(meta_budget_amount),
        "meta_budget_minor": int(meta_budget_minor),
        "fx_base_currency": quote.base_currency,
        "fx_quote_currency": quote.quote_currency,
        "fx_rate": str(quote.rate),
        "fx_source": quote.source,
        "fx_fetched_at": quote.fetched_at.isoformat() if quote.fetched_at else None,
        "fx_expires_at": quote.expires_at.isoformat() if quote.expires_at else None,
    }


def launch_request(
    request_id,
    *,
    actor,
    http_request=None,
    confirm: bool = False,
) -> AdCampaign:
    """Approve-to-publish handoff: reserve funds, create local records, queue Meta publish.

    Idempotent: calling it again for an already-launched request returns the
    existing campaign without reserving a second budget.
    """
    if not confirm:
        raise AdsError("Confirm publishing to reserve the budget and launch this campaign.", code="confirm_required")

    dispatch_after = False
    with transaction.atomic():
        req = (
            AdvertisingRequest.objects.select_for_update()
            .select_related("user", "store", "product", "media")
            .get(pk=request_id)
        )
        existing = AdCampaign.objects.filter(request=req).first()
        if existing is not None:
            return existing
        if req.status != AdvertisingRequest.Status.APPROVED:
            raise AdsError(
                "Only approved requests can be published. Approve the request first.",
                status_code=400,
                code="not_approved",
            )
        if req.media is None:
            raise AdsError("This request has no creative media attached.", code="media_missing")
        if hasattr(req, "campaign"):
            return req.campaign

        config = get_active_config_for_launch()
        account = get_default_ad_account()
        if account.configuration_id != config.id:
            raise AdsError(
                "The default Meta ad account is not linked to the active Meta configuration.",
                status_code=400,
                code="meta_not_configured",
            )

        # Re-validate placement availability at launch; Meta/config may have
        # changed since the seller submitted.
        try:
            placements = validate_selected_placements(req.placements or [], config)
        except ValueError as exc:
            raise AdsError(str(exc), status_code=400, code="placement_unavailable") from exc

        page_id = req.resolved_page_id(config)
        instagram_user_id = req.resolved_instagram_user_id(config)
        whatsapp_identity_id = req.resolved_whatsapp_identity_id(config)
        whatsapp_phone_number = req.resolved_whatsapp_phone_number(config)
        if not page_id:
            raise AdsError("Meta Page identity is not configured for this request.", code="meta_not_configured")
        if any(k in ("instagram_feed", "instagram_stories", "instagram_reels", "whatsapp_status") for k in placements) and not instagram_user_id:
            raise AdsError("Instagram placements require a linked Instagram Business account in Meta.", code="meta_not_configured")
        if "whatsapp_status" in placements and not (whatsapp_identity_id or whatsapp_phone_number):
            raise AdsError(
                "WhatsApp Status requires a configured WhatsApp Business identity or phone number.",
                code="meta_not_configured",
            )

        wallet = (
            AdvertisingWallet.objects.select_for_update()
            .select_related("user")
            .get(pk=get_wallet(req.user).pk)
        )
        ad_budget = money(req.ad_budget)
        fee = money(req.service_fee_amount)
        total = money(req.total_cost)
        if ad_budget <= 0:
            raise AdsError("Campaign budget must be greater than zero.", code="budget_invalid")
        if total != money(ad_budget + fee):
            total = money(ad_budget + fee)
        if wallet.balance < total:
            shortfall = money(total - wallet.balance)
            raise AdsError(
                f"Insufficient Ads wallet balance. Top up at least {int(shortfall):,} XAF before publishing.",
                status_code=400,
                code="insufficient_wallet",
            )

        # Meta settles in the ad account's currency. Freeze an explicit,
        # unexpired FX quote at launch so every later report reconciles with
        # the exact same rate and rounding.
        try:
            wallet_currency = fx.normalize_currency(
                wallet.currency or req.currency or getattr(settings, "ADS_CURRENCY", "XAF")
            )
            account_currency = fx.normalize_currency(account.currency)
            quote = fx.get_fx_quote(wallet_currency, account_currency)
            meta_budget_amount, meta_budget_minor = fx.convert_budget_to_meta(
                ad_budget, wallet_currency, account_currency, quote
            )
        except fx.FxError as exc:
            raise AdsError(str(exc), status_code=400, code="fx_unavailable") from exc

        now = timezone.now()
        start_at = req.start_at or (now + timedelta(minutes=5))
        if start_at < now + timedelta(minutes=2):
            start_at = now + timedelta(minutes=5)
        # Align to a whole minute; Meta rejects start_time too close to now.
        start_at = start_at.replace(second=0, microsecond=0)
        end_at = start_at + timedelta(days=req.duration_days)

        balance_before = wallet.balance
        reserved_before = wallet.reserved_balance

        # Allocation moves ad budget from unallocated cash to reserved budget;
        # the Koraa service fee leaves the wallet immediately.
        wallet.balance = money(balance_before - ad_budget - fee)
        wallet.reserved_balance = money(reserved_before + ad_budget)
        wallet.total_fees = money(wallet.total_fees + fee)
        wallet.save(update_fields=["balance", "reserved_balance", "total_fees", "updated_at"])

        budget = AdvertisingBudget.objects.create(
            wallet=wallet,
            user=req.user,
            allocated_amount=ad_budget,
            currency=wallet_currency,
            daily_limit=req.daily_limit,
            period_start=start_at,
            period_end=end_at,
            status=AdvertisingBudget.Status.RESERVED,
        )

        campaign = AdCampaign.objects.create(
            user=req.user,
            request=req,
            store=req.store,
            meta_account=account,
            name=req.name,
            objective="OUTCOME_TRAFFIC",
            status=AdCampaign.Status.PUBLISHING,
            start_time=start_at,
            end_time=end_at,
            daily_limit=req.daily_limit,
            currency=wallet_currency,
            meta_currency=account_currency,
            fx_base_currency=quote.base_currency,
            fx_quote_currency=quote.quote_currency,
            fx_rate=quote.rate,
            fx_source=quote.source,
            fx_fetched_at=quote.fetched_at,
            fx_expires_at=quote.expires_at,
            meta_budget_amount=meta_budget_amount,
            meta_budget_minor=meta_budget_minor,
            budget_total=ad_budget,
            meta_status="PAUSED",
            delivery_status="Publishing",
            publish_attempts=0,
        )
        budget.campaign = campaign
        budget.save(update_fields=["campaign", "updated_at"])

        fx_meta = _fx_launch_metadata(
            quote,
            meta_currency=account_currency,
            meta_budget_amount=meta_budget_amount,
            meta_budget_minor=meta_budget_minor,
        )

        # Two ledger rows so allocation and Koraa's service fee are separately
        # visible in revenue reports. After both rows, wallet.balance equals
        # balance_before - total and reserved equals reserved_before + ad_budget.
        allocation_txn, _ = _ledger(
            wallet,
            kind=AdvertisingTransaction.Kind.ALLOCATION,
            amount=-ad_budget,
            balance_after=money(balance_before - ad_budget),
            reserved_after=money(reserved_before + ad_budget),
            description=f"Budget reserved for “{campaign.name}”",
            reference=str(campaign.id),
            idempotency_key=f"allocation:{campaign.id}",
            request_obj=req,
            campaign=campaign,
            budget=budget,
            metadata={**fx_meta},
        )
        fee_txn = None
        if fee > 0:
            fee_txn, _ = _ledger(
                wallet,
                kind=AdvertisingTransaction.Kind.SERVICE_FEE,
                amount=-fee,
                balance_after=money(wallet.balance),
                reserved_after=money(wallet.reserved_balance),
                description=f"Koraa Ads service fee ({req.service_fee_percent}%)",
                reference=str(campaign.id),
                idempotency_key=f"service_fee:{campaign.id}",
                request_obj=req,
                campaign=campaign,
                budget=budget,
                metadata={"fee_percent": str(req.service_fee_percent), **fx_meta},
            )
        if fee <= 0:
            # Ensure the final balance reflects no fee; allocation row already
            # used balance_before - ad_budget which equals wallet.balance.
            pass

        # Placement snapshots for the campaign.
        selected = set(placements)
        rows = catalogue(config, selected_keys=selected)
        by_key = {row["key"]: row for row in rows}
        for key in placements:
            definition = PLACEMENTS[key]
            row = by_key.get(key, {})
            AdvertisingPlacement.objects.create(
                campaign=campaign,
                key=key,
                label=definition.label,
                platform=definition.platform,
                position=definition.position,
                is_available=bool(row.get("available", True)),
                unavailable_reason=(row.get("unavailable_reason") or "")[:255],
            )

        AdSet.objects.create(
            campaign=campaign,
            name=f"{campaign.name} — traffic",
            optimization_goal="LINK_CLICKS",
            billing_event="IMPRESSIONS",
            destination_type="WEBSITE",
            lifetime_budget_minor=meta_budget_minor,
            lifetime_budget_amount=meta_budget_amount,
            currency=account_currency,
            targeting=meta.build_targeting_payload(campaign, req),
            status="PAUSED",
        )
        creative = AdCreative.objects.create(
            campaign=campaign,
            kind=req.media.kind,
            headline=req.headline,
            description=req.description,
            primary_text=req.primary_text,
            destination_url=req.destination_url,
            call_to_action=req.call_to_action,
            page_id=page_id,
            instagram_user_id=instagram_user_id,
            whatsapp_identity_id=whatsapp_identity_id if "whatsapp_status" in placements else "",
            whatsapp_phone_number=(
                whatsapp_phone_number
                if "whatsapp_status" in placements and not whatsapp_identity_id
                else ""
            ),
            status=AdCreative.Status.PENDING,
        )
        Advertisement.objects.create(
            campaign=campaign,
            ad_set=campaign.ad_set,
            creative=creative,
            name=f"{campaign.name} — ad",
            status="PAUSED",
        )

        invoice = create_invoice(
            wallet=wallet,
            kind=AdvertisingInvoice.Kind.CAMPAIGN,
            amount=total,
            line_items=[
                {
                    "description": (
                        f"Meta ad budget (reserved in {wallet_currency}; "
                        f"{meta_budget_amount} {account_currency} at 1 {quote.base_currency} "
                        f"= {quote.rate} {quote.quote_currency})"
                        if wallet_currency != account_currency
                        else "Meta ad budget (reserved for campaign)"
                    ),
                    "quantity": 1,
                    "unit_amount": str(ad_budget),
                    "amount": str(ad_budget),
                },
                {
                    "description": f"Koraa Ads service fee ({req.service_fee_percent}%)",
                    "quantity": 1,
                    "unit_amount": str(fee),
                    "amount": str(fee),
                },
            ],
            request_obj=req,
            campaign=campaign,
            transaction_obj=allocation_txn,
            metadata={
                "fee_transaction_id": str(fee_txn.id) if fee_txn else None,
                **fx_meta,
            },
        )

        req.status = AdvertisingRequest.Status.LAUNCHED
        req.save(update_fields=["status", "updated_at"])

        audit(
            actor,
            "request.launched",
            "campaign",
            campaign.id,
            summary=(
                f"Reserved {ad_budget} {wallet_currency} budget and launched publishing "
                f"for “{campaign.name}”"
            ),
            metadata={
                "request_id": str(req.id),
                "ad_budget": str(ad_budget),
                "wallet_currency": wallet_currency,
                "service_fee": str(fee),
                "total_cost": str(total),
                "invoice_id": str(invoice.id),
                **fx_meta,
            },
            request=http_request,
        )
        dispatch_after = True

    # Dispatch only after the transaction commits so the worker sees the row.
    if dispatch_after:
        dispatch_publish(campaign.id)
    return campaign


def dispatch_publish(campaign_id) -> None:
    """Queue (or run synchronously in dev/tests) the Meta publish worker."""
    if getattr(settings, "ADS_PUBLISH_SYNCHRONOUS", False):
        try:
            publish_campaign_to_meta(campaign_id)
        except Exception:  # noqa: BLE001
            logger.exception("Synchronous publish failed for campaign %s", campaign_id)
        return
    try:
        from . import tasks

        tasks.publish_campaign.delay(str(campaign_id))
    except Exception as exc:  # noqa: BLE001
        logger.exception("Could not enqueue publish for campaign %s", campaign_id)
        AdCampaign.objects.filter(pk=campaign_id, status=AdCampaign.Status.PUBLISHING).update(
            status=AdCampaign.Status.FAILED,
            last_error=(
                "The publishing worker is unavailable. No Meta campaign was created; "
                "Koraa support can retry publishing."
            ),
            delivery_status="Needs attention",
        )
        # The broker failure is operational, not provider data; keep it out of
        # user-facing copy (already fixed above) and log server-side.
        logger.error("Ads publish queue failure for %s: %s", campaign_id, exc)


# ── Meta publishing worker ──────────────────────────────────────────────────


def _read_media(campaign: AdCampaign, media: AdMedia) -> tuple[bytes, str]:
    try:
        file_obj = media.file
        file_obj.open("rb")
        try:
            raw = file_obj.read()
        finally:
            file_obj.close()
    except Exception as exc:  # noqa: BLE001
        logger.exception("Could not read creative media for campaign %s", campaign.id)
        raise AdsError(
            "The uploaded creative file could not be read. Please upload it again.",
            code="media_unreadable",
        ) from exc
    if not raw:
        raise AdsError("The uploaded creative file is empty. Please upload it again.", code="media_empty")
    name = media.original_name or f"koraa-{campaign.id}"
    return raw, name


def _wait_for_video(client: meta.MetaGraphClient, video_id: str) -> None:
    timeout = int(getattr(settings, "ADS_VIDEO_READY_TIMEOUT_SECONDS", 30) or 30)
    deadline = time.monotonic() + max(timeout, 0)
    while True:
        status = client.get_video_status(video_id)
        if status in ("ready", "2", "upload_complete", "complete", "completed"):
            return
        if status in ("error", "failed", "3", "5"):
            raise AdsError(
                "Meta could not process the uploaded video. Upload a different video or try again.",
                code="video_processing_failed",
            )
        if time.monotonic() >= deadline:
            raise meta.MetaUnavailable("Meta is still processing the uploaded video.")
        time.sleep(min(1.0, max(0.0, deadline - time.monotonic())))


def _campaign_was_stopped(campaign_id) -> bool:
    status = (
        AdCampaign.objects.filter(pk=campaign_id)
        .values_list("status", flat=True)
        .first()
    )
    return status not in (AdCampaign.Status.PUBLISHING, AdCampaign.Status.FAILED)


def publish_campaign_to_meta(campaign_id) -> dict:
    """Create the Meta Campaign → Ad Set → Creative → Ad hierarchy.

    Every remote id is saved immediately. If a later stage fails, a retry
    resumes at the missing stage and never recreates objects that already have
    a Meta id. Everything is created PAUSED until an operator explicitly
    resumes it.
    """
    lock_key = f"ads:publish:{campaign_id}"
    lock_acquired = False
    try:
        lock_acquired = bool(cache.add(lock_key, 1, timeout=300))
    except Exception:  # noqa: BLE001 — cache outage should not stall publishing
        lock_acquired = True
    if not lock_acquired:
        return {"ok": False, "status": "already_running"}

    try:
        campaign = (
            AdCampaign.objects.select_related(
                "request", "request__media", "meta_account", "meta_account__configuration",
                "ad_set", "creative", "ad", "budget", "user",
            )
            .filter(pk=campaign_id)
            .first()
        )
        if campaign is None:
            return {"ok": False, "status": "not_found"}
        if campaign.status in (
            AdCampaign.Status.STOPPED,
            AdCampaign.Status.COMPLETED,
            AdCampaign.Status.ACTIVE,
        ):
            return {"ok": True, "status": campaign.status}
        if (
            campaign.status == AdCampaign.Status.PAUSED
            and campaign.meta_campaign_id
            and campaign.ad_set
            and campaign.ad_set.meta_ad_set_id
            and campaign.creative
            and campaign.creative.meta_creative_id
            and campaign.ad
            and campaign.ad.meta_ad_id
        ):
            return {"ok": True, "status": "already_created"}

        updated = AdCampaign.objects.filter(
            pk=campaign_id,
            status__in=[AdCampaign.Status.PUBLISHING, AdCampaign.Status.FAILED],
        ).update(
            status=AdCampaign.Status.PUBLISHING,
            last_error="",
            delivery_status="Publishing",
            publish_attempts=campaign.publish_attempts + 1,
        )
        if not updated:
            current = AdCampaign.objects.filter(pk=campaign_id).values_list("status", flat=True).first()
            return {"ok": False, "status": current or "skipped"}

        campaign.refresh_from_db()
        req = campaign.request
        ad_set = AdSet.objects.filter(campaign_id=campaign.id).first()
        creative = AdCreative.objects.filter(campaign_id=campaign.id).first()
        ad = Advertisement.objects.filter(campaign_id=campaign.id).first()
        account = campaign.meta_account
        account_ref = account

        try:
            if account is None:
                raise AdsError(
                    "The campaign has no Meta ad account configured.",
                    code="meta_not_configured",
                )
            config = account.configuration
            if not config or not config.is_active:
                raise AdsError(
                    "The Meta Business configuration is inactive.",
                    code="meta_not_configured",
                )
            _validate_campaign_account_currency(campaign, account)
            if not (account.ad_account_id or "").strip():
                raise AdsError(
                    "The Meta ad account id is missing.",
                    code="meta_not_configured",
                )
            if ad_set is None or creative is None or ad is None:
                raise AdsError(
                    "Campaign records are incomplete. Contact Koraa support.",
                    code="campaign_incomplete",
                )
            client = meta.MetaGraphClient(config)

            # 1. Campaign
            if not campaign.meta_campaign_id:
                if _campaign_was_stopped(campaign.id):
                    return {"ok": False, "status": "stopped"}
                payload = meta.build_campaign_payload(campaign)
                meta_campaign_id = client.create_campaign(
                    account.ad_account_id, payload, ad_account=account_ref, campaign=campaign
                )
                AdCampaign.objects.filter(pk=campaign.id).update(meta_campaign_id=meta_campaign_id)
                campaign.meta_campaign_id = meta_campaign_id

            # 2. Creative media upload
            if creative.kind == AdMedia.Kind.IMAGE:
                if not creative.image_hash:
                    raw, filename = _read_media(campaign, req.media)
                    image_hash = client.upload_image(
                        account.ad_account_id,
                        raw,
                        filename,
                        ad_account=account_ref,
                        campaign=campaign,
                    )
                    AdCreative.objects.filter(pk=creative.id).update(image_hash=image_hash)
                    creative.image_hash = image_hash
            else:
                if not creative.video_id:
                    raw, filename = _read_media(campaign, req.media)
                    video_id = client.upload_video(
                        account.ad_account_id,
                        raw,
                        filename,
                        title=creative.headline,
                        ad_account=account_ref,
                        campaign=campaign,
                    )
                    AdCreative.objects.filter(pk=creative.id).update(video_id=video_id)
                    creative.video_id = video_id
                if creative.video_id:
                    _wait_for_video(client, creative.video_id)

            # 3. Ad Set
            if not ad_set.meta_ad_set_id:
                if _campaign_was_stopped(campaign.id):
                    return {"ok": False, "status": "stopped"}
                payload = meta.build_ad_set_payload(campaign, req, account)
                meta_ad_set_id = client.create_ad_set(
                    account.ad_account_id, payload, ad_account=account_ref, campaign=campaign
                )
                AdSet.objects.filter(pk=ad_set.id).update(meta_ad_set_id=meta_ad_set_id)
                ad_set.meta_ad_set_id = meta_ad_set_id

            # 4. Creative
            if not creative.meta_creative_id:
                if _campaign_was_stopped(campaign.id):
                    return {"ok": False, "status": "stopped"}
                creative_payload = meta.build_creative_payload(campaign, creative)
                meta_creative_id = client.create_ad_creative(
                    account.ad_account_id,
                    creative_payload,
                    ad_account=account_ref,
                    campaign=campaign,
                )
                AdCreative.objects.filter(pk=creative.id).update(
                    meta_creative_id=meta_creative_id,
                    status=AdCreative.Status.CREATED,
                    last_error="",
                )
                creative.meta_creative_id = meta_creative_id

            # 5. Ad
            if not ad.meta_ad_id:
                if _campaign_was_stopped(campaign.id):
                    return {"ok": False, "status": "stopped"}
                ad_payload = meta.build_ad_payload(campaign, ad)
                meta_ad_id = client.create_ad(
                    account.ad_account_id, ad_payload, ad_account=account_ref, campaign=campaign
                )
                Advertisement.objects.filter(pk=ad.id).update(
                    meta_ad_id=meta_ad_id, status="PAUSED", effective_status="PAUSED"
                )
                ad.meta_ad_id = meta_ad_id
        except (meta.MetaError, AdsError) as exc:
            safe = exc.message if isinstance(exc, AdsError) else meta.friendly_meta_error(exc)
            error_code = getattr(exc, "code", "") if isinstance(exc, meta.MetaError) else exc.code
            # Do not overwrite a terminal status set by an admin stop.
            AdCampaign.objects.filter(
                pk=campaign.id,
                status__in=[AdCampaign.Status.PUBLISHING, AdCampaign.Status.FAILED],
            ).update(
                status=AdCampaign.Status.FAILED,
                last_error=safe,
                delivery_status="Needs attention",
            )
            if creative is not None:
                AdCreative.objects.filter(pk=creative.id).update(
                    status=AdCreative.Status.FAILED, last_error=safe
                )
            audit(
                None,
                "campaign.publish_failed",
                "campaign",
                campaign.id,
                summary=safe,
                metadata={"error_code": error_code, "attempt": campaign.publish_attempts + 1},
            )
            logger.warning("Publish failed for campaign %s: %s", campaign.id, safe)
            return {
                "ok": False,
                "status": "failed",
                "error": safe,
                "retryable": isinstance(exc, (meta.MetaUnavailable, meta.MetaRateLimitError)),
            }
        except Exception:  # noqa: BLE001 — never leave a campaign stuck in PUBLISHING
            logger.exception("Unexpected publish failure for campaign %s", campaign.id)
            safe = (
                "An unexpected error occurred while publishing. Koraa support can "
                "retry publishing."
            )
            AdCampaign.objects.filter(
                pk=campaign.id,
                status__in=[AdCampaign.Status.PUBLISHING, AdCampaign.Status.FAILED],
            ).update(
                status=AdCampaign.Status.FAILED,
                last_error=safe,
                delivery_status="Needs attention",
            )
            if creative is not None:
                AdCreative.objects.filter(pk=creative.id).update(
                    status=AdCreative.Status.FAILED, last_error=safe
                )
            audit(
                None,
                "campaign.publish_failed",
                "campaign",
                campaign.id,
                summary=safe,
                metadata={"error_code": "unexpected", "attempt": campaign.publish_attempts + 1},
            )
            return {"ok": False, "status": "failed", "error": safe, "retryable": False}

        # Finish only if an admin has not stopped/completed the campaign while
        # the network calls were in flight.
        with transaction.atomic():
            locked = (
                AdCampaign.objects.select_for_update()
                .select_related("budget")
                .filter(pk=campaign.id)
                .first()
            )
            if locked is None or locked.status != AdCampaign.Status.PUBLISHING:
                return {"ok": False, "status": "status_changed"}
            now = timezone.now()
            locked.status = AdCampaign.Status.PAUSED
            locked.meta_status = "PAUSED"
            locked.delivery_status = "Paused"
            locked.last_error = ""
            locked.published_at = now
            locked.save(
                update_fields=[
                    "status", "meta_status", "delivery_status", "last_error",
                    "published_at", "updated_at",
                ]
            )
            locked_budget = getattr(locked, "budget", None)
            if locked_budget is not None:
                AdvertisingBudget.objects.filter(pk=locked_budget.pk).exclude(
                    status=AdvertisingBudget.Status.RELEASED
                ).update(status=AdvertisingBudget.Status.ACTIVE, updated_at=now)
            AdSet.objects.filter(campaign=locked).update(
                status="PAUSED", effective_status="PAUSED", delivery_status="Paused",
            )
            AdCreative.objects.filter(pk=creative.id).update(
                meta_creative_id=creative.meta_creative_id,
                status=AdCreative.Status.CREATED,
                last_error="",
            )
            Advertisement.objects.filter(pk=ad.id).update(
                meta_ad_id=ad.meta_ad_id,
                status="PAUSED",
                effective_status="PAUSED",
            )
            audit(
                None,
                "campaign.published_paused",
                "campaign",
                locked.id,
                summary="Created Meta campaign hierarchy; awaiting operator confirmation to activate",
                metadata={
                    "meta_campaign_id": locked.meta_campaign_id,
                    "meta_ad_set_id": ad_set.meta_ad_set_id if ad_set else "",
                    "meta_creative_id": creative.meta_creative_id if creative else "",
                    "meta_ad_id": ad.meta_ad_id if ad else "",
                },
            )
        return {"ok": True, "status": "paused"}
    finally:
        if lock_acquired:
            try:
                cache.delete(lock_key)
            except Exception:  # noqa: BLE001
                pass


# ── Campaign controls (pause / resume / stop / complete) ───────────────────


def _validate_campaign_account_currency(campaign: AdCampaign, account: MetaAdAccount) -> None:
    """Ensure the campaign's frozen launch snapshot still matches its ad account.

    Currency changes after launch are rejected instead of silently converting
    with the wrong rate. Legacy same-currency campaigns (created before FX
    snapshots existed) remain valid; legacy cross-currency campaigns need
    operator review.
    """
    if account is None:
        raise AdsError(
            "The campaign has no Meta ad account configured.",
            status_code=400,
            code="meta_not_configured",
        )
    wallet_currency = str(campaign.currency or "").upper()
    account_currency = str(account.currency or "").upper()
    snapshot_currency = str(campaign.meta_currency or "").upper()
    if snapshot_currency:
        if account_currency != snapshot_currency:
            raise AdsError(
                "The Meta ad account currency no longer matches the campaign launch snapshot.",
                status_code=400,
                code="meta_currency_mismatch",
            )
    elif account_currency != wallet_currency:
        raise AdsError(
            "The Meta ad account currency does not match the campaign currency and no "
            "FX launch snapshot is available.",
            status_code=400,
            code="meta_currency_mismatch",
        )
    try:
        fx.quote_from_snapshot(campaign)
    except fx.FxError as exc:
        raise AdsError(str(exc), status_code=400, code="fx_unavailable") from exc


def _require_campaign_account_client(campaign: AdCampaign) -> tuple[MetaAdAccount, meta.MetaGraphClient]:
    account = campaign.meta_account
    if account is None or account.configuration is None:
        raise AdsError(
            "Campaign has no active Meta integration configuration.",
            status_code=503,
            code="meta_not_configured",
        )
    _validate_campaign_account_currency(campaign, account)
    client = meta.MetaGraphClient(account.configuration)
    return account, client


def _set_remote_status(campaign: AdCampaign, status_value: str, action: str) -> None:
    """Set status on ad, ad set and campaign; idempotent on retry."""
    account, client = _require_campaign_account_client(campaign)
    ad = Advertisement.objects.filter(campaign_id=campaign.pk).first()
    ad_set = AdSet.objects.filter(campaign_id=campaign.pk).first()
    targets: list[tuple[str, str]] = []
    if status_value == "PAUSED":
        # Pause delivery bottom-up so no new impressions start mid-update.
        if ad is not None and ad.meta_ad_id:
            targets.append((ad.meta_ad_id, "ad"))
        if ad_set is not None and ad_set.meta_ad_set_id:
            targets.append((ad_set.meta_ad_set_id, "ad_set"))
        if campaign.meta_campaign_id:
            targets.append((campaign.meta_campaign_id, "campaign"))
    else:
        if campaign.meta_campaign_id:
            targets.append((campaign.meta_campaign_id, "campaign"))
        if ad_set is not None and ad_set.meta_ad_set_id:
            targets.append((ad_set.meta_ad_set_id, "ad_set"))
        if ad is not None and ad.meta_ad_id:
            targets.append((ad.meta_ad_id, "ad"))
    for remote_id, level in targets:
        try:
            client.update_status(
                remote_id,
                status_value,
                action=f"{action}_{level}",
                ad_account=account,
                campaign=campaign,
            )
        except meta.MetaError as exc:
            logger.warning("Meta %s %s failed for campaign %s: %s", action, level, campaign.id, exc)
            raise AdsError(meta.friendly_meta_error(exc), status_code=503, code="meta_error") from exc


def pause_campaign(campaign_id, *, actor, reason: str = "admin", http_request=None) -> AdCampaign:
    campaign = (
        AdCampaign.objects.select_related("ad_set", "ad", "meta_account__configuration")
        .filter(pk=campaign_id)
        .first()
    )
    if campaign is None:
        raise AdsError("Campaign not found.", status_code=404, code="not_found")
    if campaign.status == AdCampaign.Status.PAUSED:
        return campaign
    if campaign.status not in (AdCampaign.Status.ACTIVE, AdCampaign.Status.PAUSED_DAILY_LIMIT):
        raise AdsError("Only active campaigns can be paused.", status_code=400, code="invalid_status")
    _set_remote_status(campaign, "PAUSED", "pause")
    campaign.refresh_from_db()
    with transaction.atomic():
        locked = AdCampaign.objects.select_for_update().select_related("ad_set", "ad").get(pk=campaign.id)
        if locked.status in (AdCampaign.Status.ACTIVE, AdCampaign.Status.PAUSED_DAILY_LIMIT):
            locked.status = AdCampaign.Status.PAUSED
            locked.pause_reason = reason
            locked.meta_status = "PAUSED"
            locked.delivery_status = "Paused"
            locked.last_error = ""
            locked.daily_limit_override_date = None
            locked.save(update_fields=[
                "status", "pause_reason", "meta_status", "delivery_status",
                "last_error", "daily_limit_override_date", "updated_at",
            ])
            AdSet.objects.filter(campaign_id=locked.id).update(
                status="PAUSED", effective_status="PAUSED", auto_paused_for_daily_limit=False
            )
            Advertisement.objects.filter(campaign_id=locked.id).update(
                status="PAUSED", effective_status="PAUSED"
            )
            audit(actor, "campaign.paused", "campaign", locked.id, summary=f"Paused ({reason})", request=http_request)
    campaign.refresh_from_db()
    return campaign


def _today_spend(campaign: AdCampaign) -> Decimal:
    return (
        campaign.reports.filter(date=timezone.localdate()).aggregate(total=Sum("spend"))["total"]
        or ZERO
    )


def resume_campaign(
    campaign_id,
    *,
    actor,
    http_request=None,
    seller_only: bool = False,
    ignore_daily_limit: bool = False,
) -> AdCampaign:
    campaign = (
        AdCampaign.objects.select_related(
            "ad_set", "ad", "meta_account__configuration", "budget"
        ).filter(pk=campaign_id).first()
    )
    if campaign is None:
        raise AdsError("Campaign not found.", status_code=404, code="not_found")
    if campaign.status not in (AdCampaign.Status.PAUSED, AdCampaign.Status.PAUSED_DAILY_LIMIT):
        raise AdsError("Only paused campaigns can be resumed.", status_code=400, code="invalid_status")
    if seller_only and (campaign.status != AdCampaign.Status.PAUSED or campaign.pause_reason != "seller"):
        raise AdsError(
            "This campaign was paused by Koraa Ads. Contact support if you want it resumed.",
            status_code=403,
            code="pause_owned_by_admin",
        )
    ad_set = AdSet.objects.filter(campaign_id=campaign.pk).first()
    ad = Advertisement.objects.filter(campaign_id=campaign.pk).first()
    if not (
        campaign.meta_campaign_id
        and ad_set is not None
        and ad_set.meta_ad_set_id
        and ad is not None
        and ad.meta_ad_id
    ):
        raise AdsError(
            "Campaign publishing has not finished yet. Retry publishing from the admin panel.",
            status_code=400,
            code="not_ready",
        )
    budget = getattr(campaign, "budget", None)
    if budget is None or budget.remaining_amount <= 0:
        raise AdsError("This campaign has no remaining budget.", status_code=400, code="budget_exhausted")
    if campaign.end_time and campaign.end_time <= timezone.now():
        raise AdsError("This campaign's end date has passed.", status_code=400, code="ended")
    if (
        not ignore_daily_limit
        and campaign.daily_limit
        and _today_spend(campaign) >= campaign.daily_limit
    ):
        raise AdsError(
            "Today's daily spending limit has been reached. The campaign can resume tomorrow.",
            status_code=400,
            code="daily_limit_reached",
        )

    _set_remote_status(campaign, "ACTIVE", "resume")
    with transaction.atomic():
        locked = AdCampaign.objects.select_for_update().select_related("ad_set", "ad").get(pk=campaign.id)
        if locked.status in (AdCampaign.Status.PAUSED, AdCampaign.Status.PAUSED_DAILY_LIMIT):
            locked.status = AdCampaign.Status.ACTIVE
            locked.pause_reason = ""
            locked.meta_status = "ACTIVE"
            locked.delivery_status = "Active"
            locked.last_error = ""
            locked.daily_limit_override_date = (
                timezone.localdate() if ignore_daily_limit else None
            )
            locked.save(update_fields=[
                "status", "pause_reason", "meta_status", "delivery_status",
                "last_error", "daily_limit_override_date", "updated_at",
            ])
            AdSet.objects.filter(campaign_id=locked.id).update(
                status="ACTIVE", effective_status="ACTIVE", auto_paused_for_daily_limit=False
            )
            Advertisement.objects.filter(campaign_id=locked.id).update(
                status="ACTIVE", effective_status="ACTIVE"
            )
            audit(actor, "campaign.resumed", "campaign", locked.id, summary="Resumed campaign", request=http_request)
    campaign.refresh_from_db()
    return campaign


def _release_budget_locked(
    campaign: AdCampaign,
    budget: AdvertisingBudget,
    wallet: AdvertisingWallet,
    *,
    release_amount: Decimal,
    final_budget_status: str,
    reason: str,
) -> AdvertisingTransaction | None:
    """Release reserved cash back to unallocated wallet balance (caller holds locks)."""
    release_amount = money(release_amount)
    if release_amount <= 0:
        budget.status = final_budget_status
        budget.save(update_fields=["status", "updated_at"])
        return None
    wallet.balance = money(wallet.balance + release_amount)
    wallet.reserved_balance = money(max(wallet.reserved_balance - release_amount, ZERO))
    wallet.save(update_fields=["balance", "reserved_balance", "updated_at"])
    budget.released_amount = money(budget.released_amount + release_amount)
    budget.status = final_budget_status
    budget.save(update_fields=["released_amount", "status", "updated_at"])
    txn, _ = _ledger(
        wallet,
        kind=AdvertisingTransaction.Kind.RELEASE,
        amount=release_amount,
        balance_after=wallet.balance,
        reserved_after=wallet.reserved_balance,
        description=f"Unused campaign budget released ({reason})",
        reference=str(campaign.id),
        idempotency_key=f"release:{campaign.id}",
        request_obj=campaign.request,
        campaign=campaign,
        budget=budget,
    )
    return txn


def stop_campaign(campaign_id, *, actor, http_request=None) -> AdCampaign:
    campaign = (
        AdCampaign.objects.select_related(
            "ad_set", "ad", "meta_account__configuration", "budget", "request"
        ).filter(pk=campaign_id).first()
    )
    if campaign is None:
        raise AdsError("Campaign not found.", status_code=404, code="not_found")
    if campaign.status == AdCampaign.Status.STOPPED:
        return campaign
    if campaign.status == AdCampaign.Status.COMPLETED:
        raise AdsError("Completed campaigns cannot be stopped.", status_code=400, code="already_completed")

    # If the campaign may be live remotely, pause it before releasing funds.
    if campaign.status in (AdCampaign.Status.ACTIVE, AdCampaign.Status.PAUSED_DAILY_LIMIT):
        _set_remote_status(campaign, "PAUSED", "stop")

    with transaction.atomic():
        locked = (
            AdCampaign.objects.select_for_update()
            .select_related("budget", "budget__wallet", "request", "ad_set", "ad")
            .get(pk=campaign.id)
        )
        if locked.status in (AdCampaign.Status.STOPPED, AdCampaign.Status.COMPLETED):
            return locked
        released = ZERO
        locked_budget = getattr(locked, "budget", None)
        if locked_budget is not None:
            budget = AdvertisingBudget.objects.select_for_update().get(pk=locked_budget.pk)
            wallet = AdvertisingWallet.objects.select_for_update().get(pk=budget.wallet_id)
            remaining = budget.remaining_amount
            final_status = (
                AdvertisingBudget.Status.EXHAUSTED
                if remaining <= 0 and budget.spent_amount > 0
                else AdvertisingBudget.Status.RELEASED
            )
            txn = _release_budget_locked(
                locked, budget, wallet, release_amount=remaining,
                final_budget_status=final_status, reason="campaign stopped",
            )
            released = remaining if txn is not None else ZERO
        locked.status = AdCampaign.Status.STOPPED
        locked.pause_reason = "stopped"
        locked.meta_status = "PAUSED"
        locked.delivery_status = "Stopped"
        locked.completed_at = timezone.now()
        locked.save(update_fields=["status", "pause_reason", "meta_status", "delivery_status", "completed_at", "updated_at"])
        AdSet.objects.filter(campaign_id=locked.id).update(status="PAUSED", effective_status="PAUSED")
        Advertisement.objects.filter(campaign_id=locked.id).update(status="PAUSED", effective_status="PAUSED")
        audit(
            actor,
            "campaign.stopped",
            "campaign",
            locked.id,
            summary=f"Stopped campaign; released {released} XAF unused budget",
            metadata={"released": str(released)},
            request=http_request,
        )
    campaign.refresh_from_db()
    return campaign


def complete_campaign(
    campaign_id,
    *,
    actor=None,
    reason: str = "completed",
    remote_client: meta.MetaGraphClient | None = None,
    http_request=None,
) -> AdCampaign:
    """Complete a campaign, pause remote delivery if needed, release unused funds."""
    campaign = (
        AdCampaign.objects.select_related(
            "ad_set", "ad", "meta_account__configuration", "budget__wallet", "request"
        ).filter(pk=campaign_id).first()
    )
    if campaign is None:
        raise AdsError("Campaign not found.", status_code=404, code="not_found")
    if campaign.status in (AdCampaign.Status.COMPLETED, AdCampaign.Status.STOPPED):
        return campaign
    if campaign.status == AdCampaign.Status.ACTIVE:
        _set_remote_status(campaign, "PAUSED", f"complete_{reason}")

    with transaction.atomic():
        locked = (
            AdCampaign.objects.select_for_update()
            .select_related("budget__wallet", "request", "ad_set", "ad")
            .get(pk=campaign.id)
        )
        if locked.status in (AdCampaign.Status.COMPLETED, AdCampaign.Status.STOPPED):
            return locked
        released = ZERO
        locked_budget = getattr(locked, "budget", None)
        if locked_budget is not None:
            budget = AdvertisingBudget.objects.select_for_update().get(pk=locked_budget.pk)
            wallet = AdvertisingWallet.objects.select_for_update().get(pk=budget.wallet_id)
            remaining = budget.remaining_amount
            final_status = (
                AdvertisingBudget.Status.EXHAUSTED
                if remaining <= 0
                else AdvertisingBudget.Status.RELEASED
            )
            txn = _release_budget_locked(
                locked, budget, wallet, release_amount=remaining,
                final_budget_status=final_status, reason=reason,
            )
            released = remaining if txn is not None else ZERO
        if locked.status == AdCampaign.Status.ACTIVE or (
            locked.status == AdCampaign.Status.PAUSED_DAILY_LIMIT
        ):
            locked.meta_status = "PAUSED"
        locked.status = AdCampaign.Status.COMPLETED
        locked.pause_reason = reason
        locked.delivery_status = "Completed"
        locked.completed_at = timezone.now()
        locked.save(update_fields=["status", "pause_reason", "meta_status", "delivery_status", "completed_at", "updated_at"])
        AdSet.objects.filter(campaign_id=locked.id).update(
            status="PAUSED", effective_status="PAUSED", auto_paused_for_daily_limit=False
        )
        Advertisement.objects.filter(campaign_id=locked.id).update(status="PAUSED", effective_status="PAUSED")
        audit(
            actor,
            "campaign.completed",
            "campaign",
            locked.id,
            summary=f"Completed campaign ({reason}); released {released} XAF unused budget",
            metadata={"reason": reason, "released": str(released)},
            request=http_request,
        )
    campaign.refresh_from_db()
    return campaign


# ── Reporting / spend reconciliation ────────────────────────────────────────


def _action_counts(actions) -> dict[str, int]:
    counts: dict[str, int] = {}
    if isinstance(actions, list):
        for item in actions:
            if not isinstance(item, dict):
                continue
            action_type = str(item.get("action_type") or "")
            try:
                value = int(Decimal(str(item.get("value") or "0")))
            except (InvalidOperation, ValueError, TypeError):
                value = 0
            if action_type:
                counts[action_type] = counts.get(action_type, 0) + value
    elif isinstance(actions, dict):
        for action_type, value in actions.items():
            try:
                counts[str(action_type)] = int(Decimal(str(value or "0")))
            except (InvalidOperation, ValueError, TypeError):
                counts[str(action_type)] = 0
    return counts


def _refresh_campaign_totals(campaign: AdCampaign, *, last_error: str | None = None) -> None:
    """Recompute campaign aggregate metrics from its daily reports."""
    agg = campaign.reports.aggregate(
        impressions=Sum("impressions"),
        reach=Sum("reach"),
        clicks=Sum("clicks"),
        link_clicks=Sum("link_clicks"),
        spend=Sum("billable_spend"),
    )
    campaign.impressions = agg["impressions"] or 0
    campaign.reach = agg["reach"] or 0
    campaign.clicks = agg["clicks"] or 0
    campaign.link_clicks = agg["link_clicks"] or 0
    campaign.spent = money(agg["spend"] or ZERO)
    fields = ["impressions", "reach", "clicks", "link_clicks", "spent", "updated_at"]
    if last_error is not None:
        campaign.last_error = last_error
        fields.append("last_error")
    campaign.save(update_fields=fields)


def apply_campaign_report(campaign_id, date, metrics: dict) -> AdvertisingReport:
    """Upsert one day's Meta report and charge only the increase in spend.

    Meta insights report spend in the ad account currency. It is converted
    with the campaign's frozen launch FX snapshot (rounding down to wallet
    units) before charging. The charge is capped at the campaign's remaining
    reserved budget. Any Meta-reported excess is recorded as
    ``overage_amount`` and never deducted from the seller's unallocated wallet
    balance.
    """
    with transaction.atomic():
        campaign = (
            AdCampaign.objects.select_for_update()
            .select_related("budget", "request")
            .get(pk=campaign_id)
        )
        wallet_currency = str(campaign.currency or "XAF").upper()
        meta_currency = str(campaign.meta_currency or campaign.currency or wallet_currency).upper()
        try:
            quote = fx.quote_from_snapshot(campaign)
        except fx.FxError as exc:
            raise AdsError(str(exc), status_code=400, code="fx_unavailable") from exc

        report, _ = AdvertisingReport.objects.select_for_update().get_or_create(
            campaign=campaign,
            date=date,
            defaults={
                "currency": wallet_currency,
                "meta_currency": meta_currency,
                "fx_rate": quote.rate,
                "fx_base_currency": quote.base_currency,
                "fx_quote_currency": quote.quote_currency,
            },
        )
        raw_meta_spend = max(
            meta.from_insights_spend(metrics.get("spend")),
            report.meta_spend,
        )
        converted_spend = fx.convert_spend_to_wallet(
            raw_meta_spend, wallet_currency, meta_currency, quote
        )
        new_spend = money(max(converted_spend, report.spend))
        delta = money(new_spend - report.spend)

        report.impressions = max(int(metrics.get("impressions") or 0), report.impressions)
        report.reach = max(int(metrics.get("reach") or 0), report.reach)
        report.clicks = max(int(metrics.get("clicks") or 0), report.clicks)
        report.link_clicks = max(int(metrics.get("link_clicks") or 0), report.link_clicks)
        actions = metrics.get("actions") or {}
        report.actions = actions if isinstance(actions, (dict, list)) else {}
        report.synced_at = timezone.now()
        report.spend = new_spend
        report.meta_spend = raw_meta_spend
        report.meta_currency = meta_currency
        report.fx_rate = quote.rate
        report.fx_base_currency = quote.base_currency
        report.fx_quote_currency = quote.quote_currency
        report.currency = wallet_currency
        if delta <= 0:
            report.save()
            # Metrics may still have grown even when spend did not (e.g. a
            # zero-cost impression update); keep campaign totals in sync.
            _refresh_campaign_totals(campaign)
            return report

        budget = None
        wallet = None
        charge = ZERO
        overage = ZERO
        campaign_budget = getattr(campaign, "budget", None)
        if campaign_budget is not None:
            budget = AdvertisingBudget.objects.select_for_update().get(pk=campaign_budget.pk)
            wallet = AdvertisingWallet.objects.select_for_update().get(pk=budget.wallet_id)
            remaining = budget.remaining_amount
            charge = min(delta, remaining)
            overage = money(delta - charge)
            if charge > 0:
                budget.spent_amount = money(budget.spent_amount + charge)
                budget.status = (
                    AdvertisingBudget.Status.EXHAUSTED
                    if budget.remaining_amount <= 0
                    else AdvertisingBudget.Status.ACTIVE
                )
                budget.save(update_fields=["spent_amount", "status", "updated_at"])
                wallet.reserved_balance = money(max(wallet.reserved_balance - charge, ZERO))
                wallet.total_spent = money(wallet.total_spent + charge)
                wallet.save(update_fields=["reserved_balance", "total_spent", "updated_at"])
                _ledger(
                    wallet,
                    kind=AdvertisingTransaction.Kind.SPEND,
                    amount=-charge,
                    balance_after=wallet.balance,
                    reserved_after=wallet.reserved_balance,
                    description=f"Meta ad spend for {date}",
                    reference=campaign.meta_campaign_id,
                    idempotency_key=f"spend:{campaign.id}:{date}:{new_spend}",
                    request_obj=campaign.request,
                    campaign=campaign,
                    budget=budget,
                    metadata={
                        "date": str(date),
                        "meta_spend": str(raw_meta_spend),
                        "meta_currency": meta_currency,
                        "wallet_spend": str(new_spend),
                        "wallet_currency": wallet_currency,
                        "fx_base_currency": quote.base_currency,
                        "fx_quote_currency": quote.quote_currency,
                        "fx_rate": str(quote.rate),
                        "fx_source": quote.source,
                        "charged": str(charge),
                        "overage": str(overage),
                    },
                )
        else:
            overage = delta

        report.billable_spend = money(report.billable_spend + charge)
        report.overage_amount = money(report.overage_amount + overage)
        report.currency = wallet_currency
        report.save()

        overage_message = None
        if overage > 0:
            overage_message = (
                "Meta reported spend above the reserved campaign budget. The campaign "
                "will be paused; Koraa support will review the overage."
            )
        _refresh_campaign_totals(campaign, last_error=overage_message)
        return report

def sync_campaign(campaign_id) -> dict:
    """Fetch insights, reconcile spend, enforce daily caps and completion."""
    campaign = (
        AdCampaign.objects.select_related(
            "meta_account__configuration", "budget", "ad_set", "ad", "request"
        ).filter(pk=campaign_id).first()
    )
    if campaign is None:
        return {"ok": False, "status": "not_found"}
    if campaign.status not in (
        AdCampaign.Status.ACTIVE,
        AdCampaign.Status.PAUSED,
        AdCampaign.Status.PAUSED_DAILY_LIMIT,
    ):
        return {"ok": False, "status": "not_syncable"}
    if not campaign.meta_campaign_id or campaign.meta_account is None:
        return {"ok": False, "status": "not_published"}

    now = timezone.now()
    start = campaign.start_time or now
    end = campaign.end_time or now
    since = start.date().isoformat()
    until = min(now, end).date().isoformat()
    if until < since:
        until = since
    try:
        account, client = _require_campaign_account_client(campaign)
    except AdsError as exc:
        AdCampaign.objects.filter(pk=campaign.id).update(last_error=exc.message)
        return {"ok": False, "status": "error", "error": exc.message}

    try:
        rows = client.get_campaign_insights(
            campaign.meta_campaign_id,
            since=since,
            until=until,
            ad_account=account,
            campaign=campaign,
        )
    except meta.MetaError as exc:
        safe = meta.friendly_meta_error(exc)
        AdCampaign.objects.filter(pk=campaign.id).update(last_error=safe)
        return {"ok": False, "status": "meta_error", "error": safe}

    rows_by_date = {}
    start_date = start.date()
    end_date = end.date()
    for row in rows:
        date_raw = str(row.get("date_start") or row.get("date_stop") or "")
        try:
            from datetime import date as date_cls

            report_date = date_cls.fromisoformat(date_raw[:10])
        except ValueError:
            continue
        if report_date < start_date or report_date > end_date:
            continue
        actions = _action_counts(row.get("actions"))
        rows_by_date[report_date] = {
            "impressions": row.get("impressions") or 0,
            "reach": row.get("reach") or 0,
            "clicks": row.get("clicks") or 0,
            "link_clicks": actions.get("link_click", 0),
            "spend": row.get("spend") or "0",
            "actions": actions,
        }

    for report_date, metrics in rows_by_date.items():
        apply_campaign_report(campaign.id, report_date, metrics)

    campaign = (
        AdCampaign.objects.select_related(
            "meta_account__configuration", "budget", "ad_set", "ad", "request"
        ).get(pk=campaign.id)
    )
    budget = getattr(campaign, "budget", None)
    today_spend = _today_spend(campaign)
    now = timezone.now()

    # 1. Budget exhausted → complete (pause remote if still live).
    if budget is not None and budget.remaining_amount <= 0 and campaign.status in (
        AdCampaign.Status.ACTIVE, AdCampaign.Status.PAUSED_DAILY_LIMIT, AdCampaign.Status.PAUSED
    ):
        try:
            complete_campaign(campaign.id, reason="budget_exhausted", remote_client=client)
            return {"ok": True, "status": "completed", "reason": "budget_exhausted"}
        except AdsError as exc:
            AdCampaign.objects.filter(pk=campaign.id).update(last_error=exc.message)
            return {"ok": False, "status": "pause_failed", "error": exc.message}

    # 2. End date reached → complete and release unused balance.
    if campaign.end_time and now >= campaign.end_time and campaign.status in (
        AdCampaign.Status.ACTIVE, AdCampaign.Status.PAUSED_DAILY_LIMIT, AdCampaign.Status.PAUSED
    ):
        try:
            complete_campaign(campaign.id, reason="schedule_ended", remote_client=client)
            return {"ok": True, "status": "completed", "reason": "schedule_ended"}
        except AdsError as exc:
            AdCampaign.objects.filter(pk=campaign.id).update(last_error=exc.message)
            return {"ok": False, "status": "pause_failed", "error": exc.message}

    # 3. Daily limit reached → auto pause. An operator override marks today so
    # the campaign is not immediately paused again by the next sync.
    override_active = campaign.daily_limit_override_date == timezone.localdate()
    if (
        campaign.daily_limit
        and campaign.status == AdCampaign.Status.ACTIVE
        and today_spend >= campaign.daily_limit
        and not override_active
    ):
        try:
            _set_remote_status(campaign, "PAUSED", "daily_limit")
        except AdsError as exc:
            AdCampaign.objects.filter(pk=campaign.id).update(last_error=exc.message)
            return {"ok": False, "status": "pause_failed", "error": exc.message}
        with transaction.atomic():
            locked = AdCampaign.objects.select_for_update().select_related("ad_set", "ad").get(pk=campaign.id)
            if locked.status == AdCampaign.Status.ACTIVE:
                locked.status = AdCampaign.Status.PAUSED_DAILY_LIMIT
                locked.pause_reason = "daily_limit"
                locked.delivery_status = "Paused — daily limit"
                locked.meta_status = "PAUSED"
                locked.last_error = ""
                locked.save(update_fields=["status", "pause_reason", "delivery_status", "meta_status", "last_error", "updated_at"])
                AdSet.objects.filter(campaign_id=locked.id).update(
                    status="PAUSED", effective_status="PAUSED", auto_paused_for_daily_limit=True
                )
                Advertisement.objects.filter(campaign_id=locked.id).update(
                    status="PAUSED", effective_status="PAUSED"
                )
                audit(
                    None, "campaign.auto_paused_daily_limit", "campaign", locked.id,
                    summary=f"Daily limit {campaign.daily_limit} XAF reached",
                    metadata={"today_spend": str(today_spend)},
                )
        return {"ok": True, "status": "paused_daily_limit"}

    # 4. New day / cap restored → auto-resume a daily-limit pause.
    if (
        campaign.status == AdCampaign.Status.PAUSED_DAILY_LIMIT
        and campaign.pause_reason == "daily_limit"
        and budget is not None
        and budget.remaining_amount > 0
        and (not campaign.end_time or now < campaign.end_time)
        and (not campaign.daily_limit or today_spend < campaign.daily_limit)
    ):
        try:
            _set_remote_status(campaign, "ACTIVE", "daily_limit_resume")
        except AdsError as exc:
            AdCampaign.objects.filter(pk=campaign.id).update(last_error=exc.message)
            return {"ok": False, "status": "resume_failed", "error": exc.message}
        with transaction.atomic():
            locked = AdCampaign.objects.select_for_update().select_related("ad_set", "ad").get(pk=campaign.id)
            if locked.status == AdCampaign.Status.PAUSED_DAILY_LIMIT:
                locked.status = AdCampaign.Status.ACTIVE
                locked.pause_reason = ""
                locked.delivery_status = "Active"
                locked.meta_status = "ACTIVE"
                locked.last_error = ""
                locked.daily_limit_override_date = None
                locked.save(update_fields=[
                    "status", "pause_reason", "delivery_status", "meta_status",
                    "last_error", "daily_limit_override_date", "updated_at",
                ])
                AdSet.objects.filter(campaign_id=locked.id).update(
                    status="ACTIVE", effective_status="ACTIVE", auto_paused_for_daily_limit=False
                )
                Advertisement.objects.filter(campaign_id=locked.id).update(
                    status="ACTIVE", effective_status="ACTIVE"
                )
                audit(None, "campaign.auto_resumed_daily_limit", "campaign", locked.id, summary="Daily cap window reset")
        return {"ok": True, "status": "active"}

    AdCampaign.objects.filter(pk=campaign.id).update(
        last_synced_at=now,
        last_error="" if (budget is None or budget.remaining_amount > 0) else campaign.last_error,
    )
    AdSet.objects.filter(campaign_id=campaign.id).update(last_synced_at=now)
    Advertisement.objects.filter(campaign_id=campaign.id).update(last_synced_at=now)
    return {"ok": True, "status": campaign.status, "reports": len(rows_by_date)}


def sync_all_campaigns(*, limit: int | None = None) -> dict:
    limit = limit or int(getattr(settings, "ADS_REPORT_SYNC_LIMIT", 100) or 100)
    campaign_ids = list(
        AdCampaign.objects.filter(
            status__in=[
                AdCampaign.Status.ACTIVE,
                AdCampaign.Status.PAUSED,
                AdCampaign.Status.PAUSED_DAILY_LIMIT,
            ]
        )
        .exclude(meta_campaign_id="")
        .order_by("last_synced_at", "created_at")
        .values_list("id", flat=True)[:limit]
    )
    result = {"examined": 0, "synced": 0, "completed": 0, "errors": 0, "campaigns": []}
    for campaign_id in campaign_ids:
        result["examined"] += 1
        try:
            outcome = sync_campaign(campaign_id)
        except Exception as exc:  # noqa: BLE001 — one bad campaign must not stop the sweep
            safe = "Campaign sync failed unexpectedly. Check server logs."
            if isinstance(exc, AdsError):
                safe = exc.message
            AdCampaign.objects.filter(pk=campaign_id).update(last_error=safe[:MAX_DAILY_SYNC_ERROR * 2])
            logger.exception("Ads sync failed for campaign %s", campaign_id)
            outcome = {"ok": False, "status": "error", "error": safe}
        if outcome.get("ok"):
            result["synced"] += 1
        else:
            result["errors"] += 1
        if outcome.get("status") == "completed":
            result["completed"] += 1
        result["campaigns"].append({"id": str(campaign_id), **outcome})
    return result


def refresh_campaign_delivery_status(campaign_id) -> dict:
    """Fetch ad review/effective status from Meta for operator visibility."""
    campaign = (
        AdCampaign.objects.select_related("meta_account__configuration")
        .filter(pk=campaign_id)
        .first()
    )
    ad = Advertisement.objects.filter(campaign_id=campaign_id).first() if campaign else None
    if campaign is None or ad is None or not ad.meta_ad_id:
        raise AdsError("Campaign is not published to Meta yet.", status_code=400, code="not_published")
    account, client = _require_campaign_account_client(campaign)
    try:
        data = client.get_ad_review(ad.meta_ad_id)
    except meta.MetaError as exc:
        raise AdsError(meta.friendly_meta_error(exc), status_code=503, code="meta_error") from exc
    effective = str(data.get("effective_status") or "")[:64]
    review = str(data.get("review_status") or "")
    issues = data.get("issues_info")
    review_status = review or ("issues" if issues else "")
    Advertisement.objects.filter(pk=ad.pk).update(
        effective_status=effective,
        review_status=review_status[:64],
        delivery_status=effective[:64],
        last_synced_at=timezone.now(),
    )
    AdCampaign.objects.filter(pk=campaign.id).update(
        delivery_status=(effective or review)[:64],
    )
    return {"effective_status": effective, "review_status": review_status, "issues": issues or []}


# ── Admin config / Meta account sync helpers ────────────────────────────────


def save_meta_configuration(*, data: dict, actor=None, http_request=None):
    config = get_active_configuration()
    if config is None:
        config = MetaBusinessConfiguration()
    token_changed = False
    for field in (
        "name", "business_id", "business_name", "app_id", "graph_api_version",
        "default_page_id", "default_page_name", "default_instagram_user_id",
        "default_instagram_username", "default_whatsapp_identity_id",
        "default_whatsapp_phone_number", "is_active",
    ):
        if field in data and data[field] is not None:
            value = data[field]
            if isinstance(value, str):
                value = value.strip()
            setattr(config, field, value)
    if "access_token" in data and data["access_token"]:
        config.access_token = str(data["access_token"]).strip()
        config.is_token_valid = False
        token_changed = True
    if "app_secret" in data and data["app_secret"]:
        config.app_secret = str(data["app_secret"]).strip()
    if "token_expires_at" in data:
        config.token_expires_at = data["token_expires_at"]
    if not config.graph_api_version:
        config.graph_api_version = str(getattr(settings, "META_GRAPH_API_VERSION", "v27.0"))
    config.save()
    audit(
        actor,
        "meta.config_updated",
        "meta_configuration",
        config.id,
        summary="Updated Meta configuration" + (" (token replaced)" if token_changed else ""),
        metadata={
            "fields": sorted(k for k in data.keys() if k not in ("access_token", "app_secret")),
            "token_changed": token_changed,
        },
        request=http_request,
    )
    return config


def sync_meta_accounts(*, actor=None, http_request=None) -> dict:
    config = get_active_config_for_launch()
    client = meta.MetaGraphClient(config)
    try:
        rows = client.list_ad_accounts()
    except meta.MetaError as exc:
        raise AdsError(meta.friendly_meta_error(exc), status_code=503, code="meta_error") from exc
    created = 0
    updated = 0
    accounts = []
    for row in rows:
        raw_id = str(row.get("id") or row.get("account_id") or "").strip()
        if not raw_id:
            continue
        if not raw_id.startswith("act_"):
            raw_id = f"act_{raw_id}"
        currency = str(row.get("currency") or "XAF").upper()
        defaults = {
            "configuration": config,
            "name": str(row.get("name") or raw_id)[:255],
            "currency": currency,
            "timezone": str(row.get("timezone_name") or "")[:64],
            "account_status": str(row.get("account_status") or "")[:64],
            "is_active": True,
            "last_synced_at": timezone.now(),
        }
        account, was_created = MetaAdAccount.objects.update_or_create(
            ad_account_id=raw_id, defaults=defaults
        )
        created += int(was_created)
        updated += int(not was_created)
        accounts.append(account)

    active_ids = {a.pk for a in accounts if a.is_active}
    current_default = MetaAdAccount.objects.filter(is_default=True).first()
    # Keep an existing active default (including a USD account bridged by FX).
    # Only select a default when none exists or the previous one is inactive.
    if accounts and (current_default is None or current_default.pk not in active_ids):
        currency = str(getattr(settings, "ADS_CURRENCY", "XAF")).upper()
        preferred_id = str(getattr(settings, "META_AD_ACCOUNT_ID", "") or "").strip()
        if preferred_id and not preferred_id.startswith("act_"):
            preferred_id = f"act_{preferred_id}"
        matching = [a for a in accounts if a.currency == currency and a.is_active]
        preferred = (
            next((a for a in accounts if a.ad_account_id == preferred_id and a.is_active), None)
            if preferred_id
            else None
        )
        new_default = (
            preferred
            or (matching[0] if matching else None)
            or next((a for a in accounts if a.is_active), None)
        )
        if new_default is not None:
            with transaction.atomic():
                MetaAdAccount.objects.filter(is_default=True).exclude(
                    pk=new_default.pk
                ).update(is_default=False)
                MetaAdAccount.objects.filter(pk=new_default.pk).update(
                    is_default=True, updated_at=timezone.now()
                )
        elif current_default is not None:
            # No active account remains; do not leave a stale default behind.
            MetaAdAccount.objects.filter(is_default=True).update(
                is_default=False, updated_at=timezone.now()
            )
    audit(
        actor,
        "meta.accounts_synced",
        "meta_configuration",
        config.id,
        summary=f"Synced {len(accounts)} Meta ad account(s)",
        metadata={"created": created, "updated": updated},
        request=http_request,
    )
    return {"created": created, "updated": updated, "total": len(accounts)}


def set_default_meta_account(account_id, *, actor=None, http_request=None) -> MetaAdAccount:
    with transaction.atomic():
        account = MetaAdAccount.objects.select_for_update().filter(pk=account_id).first()
        if account is None:
            raise AdsError("Meta ad account not found.", status_code=404, code="not_found")
        if not account.is_active:
            raise AdsError("Inactive accounts cannot be set as default.", status_code=400)
        # Any currency is allowed: launches on a different ad-account currency
        # require an unexpired wallet/meta FX quote and freeze it on the campaign.
        MetaAdAccount.objects.exclude(pk=account.pk).filter(is_default=True).update(is_default=False)
        account.is_default = True
        account.save(update_fields=["is_default", "updated_at"])
        audit(
            actor, "meta.default_account_set", "meta_ad_account", account.id,
            summary=f"Default ad account set to {account.ad_account_id}",
            metadata={"currency": account.currency},
            request=http_request,
        )
        return account


def create_fx_rate(*, data: dict, actor=None, http_request=None) -> AdvertisingFxRate:
    """Create an operator-configured FX quote with a mandatory expiry."""
    try:
        base = fx.normalize_currency(data.get("base_currency") or "USD")
        quote_currency = fx.normalize_currency(data.get("quote_currency") or "XAF")
    except fx.FxError as exc:
        raise AdsError(str(exc), status_code=400, code="fx_invalid") from exc
    if base == quote_currency:
        raise AdsError(
            "Base and quote currencies must differ.", status_code=400, code="fx_invalid"
        )
    try:
        rate = Decimal(str(data.get("rate")))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise AdsError("Enter a valid positive FX rate.", status_code=400, code="fx_invalid") from exc
    if not rate.is_finite() or rate <= 0:
        raise AdsError("FX rate must be greater than zero.", status_code=400, code="fx_invalid")
    rate = rate.quantize(Decimal("0.00000001"), rounding=ROUND_HALF_UP)
    if rate <= 0:
        raise AdsError("FX rate must be greater than zero.", status_code=400, code="fx_invalid")
    now = timezone.now()
    fetched_at = data.get("fetched_at") or now
    expires_at = data.get("expires_at")
    if expires_at is None:
        raise AdsError(
            "An expiry time is required for an FX quote.", status_code=400, code="fx_invalid"
        )
    if expires_at <= now:
        raise AdsError(
            "FX quote expiry must be in the future.", status_code=400, code="fx_invalid"
        )
    source = str(data.get("source") or "manual").strip()[:100] or "manual"
    with transaction.atomic():
        row = AdvertisingFxRate.objects.create(
            base_currency=base,
            quote_currency=quote_currency,
            rate=rate,
            source=source,
            fetched_at=fetched_at,
            expires_at=expires_at,
            is_active=True,
        )
        audit(
            actor,
            "meta.fx_rate_created",
            "fx_rate",
            row.id,
            summary=f"1 {base} = {rate} {quote_currency}",
            metadata={
                "base_currency": base,
                "quote_currency": quote_currency,
                "rate": str(rate),
                "source": source,
                "expires_at": expires_at.isoformat(),
            },
            request=http_request,
        )
    return row


def set_fx_rate_active(rate_id, is_active: bool, *, actor=None, http_request=None) -> AdvertisingFxRate:
    with transaction.atomic():
        row = AdvertisingFxRate.objects.select_for_update().filter(pk=rate_id).first()
        if row is None:
            raise AdsError("FX rate not found.", status_code=404, code="not_found")
        row.is_active = bool(is_active)
        row.save(update_fields=["is_active", "updated_at"])
        audit(
            actor,
            "meta.fx_rate_updated",
            "fx_rate",
            row.id,
            summary=f"FX rate {'activated' if row.is_active else 'deactivated'}",
            metadata={"is_active": row.is_active},
            request=http_request,
        )
        return row



def meta_overview(config=None) -> dict:
    from .placements import meta_configuration_status

    config = config or get_active_configuration()
    accounts = MetaAdAccount.objects.filter(is_active=True).order_by("-is_default", "name")
    return {
        "status": meta_configuration_status(config),
        "accounts": [
            {
                "id": str(a.id),
                "ad_account_id": a.ad_account_id,
                "name": a.name,
                "currency": a.currency,
                "timezone": a.timezone,
                "account_status": a.account_status,
                "is_default": a.is_default,
                "is_active": a.is_active,
                "last_synced_at": a.last_synced_at,
            }
            for a in accounts
        ],
    }
