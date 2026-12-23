"""Domain reselling business logic.

Views stay thin: every rule about what can be ordered, what may be changed on
an owned domain, and how a local record is kept in step with Camoo lives here.
Camoo failures are translated into ``DomainServiceError`` with a sensible HTTP
status so views do not need to know the registrar's error taxonomy.
"""

from __future__ import annotations

import logging
import re
from datetime import datetime, timezone as dt_timezone

from django.core.exceptions import ImproperlyConfigured, ValidationError as DjangoValidationError
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.stores.access import accessible_stores
from apps.stores.models import Store

from . import camoo, pricing
from .camoo import CamooRateLimited, CamooRejected, CamooUnavailable
from .models import (
    DomainActivity,
    DomainContact,
    DomainDnsRecord,
    DomainOrder,
    RegisteredDomain,
    StoreDomain,
)

logger = logging.getLogger(__name__)

MAX_YEARS = 10
MIN_YEARS = 1

_HOSTNAME_RE = re.compile(
    r"^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$"
)
_DNS_TYPES = {"A", "AAAA", "CNAME", "NS", "MX", "TXT", "SRV"}
_DNS_TYPE_ALIASES = {"SVR": "SRV"}
_DNSSEC_ALGORITHMS = {2, 3, 7, 8, 13, 14, 15, 16}
_DNSSEC_DIGEST_TYPES = {2, 4}


class DomainServiceError(Exception):
    """A domain operation failed for a reason the caller can act on."""

    def __init__(self, message: str, *, status_code: int = 400, code: str = "invalid"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


def _validation(message: str) -> DomainServiceError:
    return DomainServiceError(message, status_code=400, code="validation")


def _not_found(message: str = "Domain not found.") -> DomainServiceError:
    return DomainServiceError(message, status_code=404, code="not_found")


def _conflict(message: str) -> DomainServiceError:
    return DomainServiceError(message, status_code=409, code="conflict")


def _camoo_error(exc: Exception, action: str, *, domain=None, order=None, user=None) -> DomainServiceError:
    if isinstance(exc, CamooRateLimited):
        message = "The registrar is busy right now. Please try again in a moment."
        status_code = 429
        code = "rate_limited"
    elif isinstance(exc, CamooUnavailable):
        message = (
            "The registrar did not respond. Your request was not confirmed; "
            "please try again shortly."
        )
        status_code = 503
        code = "unavailable"
    elif isinstance(exc, CamooRejected):
        message = "The registrar rejected this request. Please check the details and try again."
        status_code = 400
        code = "rejected"
    elif isinstance(exc, ImproperlyConfigured):
        message = "Domain reselling is not configured on this server."
        status_code = 503
        code = "not_configured"
    else:  # pragma: no cover - defensive; callers only pass Camoo errors
        message = "The registrar request failed."
        status_code = 502
        code = "error"
    logger.warning(
        "Camoo %s failed (%s): %s",
        action,
        type(exc).__name__,
        exc,
    )
    log_activity(
        user,
        f"{action}.failed",
        domain=domain,
        order=order,
        success=False,
        message=message,
        detail={"error_type": type(exc).__name__},
    )
    return DomainServiceError(message, status_code=status_code, code=code)


# ── Activity ─────────────────────────────────────────────────────────────────


def log_activity(
    user,
    action: str,
    *,
    domain: RegisteredDomain | None = None,
    order: DomainOrder | None = None,
    success: bool = True,
    message: str = "",
    detail: dict | None = None,
) -> DomainActivity:
    return DomainActivity.objects.create(
        user=user if getattr(user, "is_authenticated", False) else None,
        domain=domain,
        order=order,
        action=action,
        success=success,
        message=message[:2000] if message else "",
        detail=detail or {},
    )


# ── Validation helpers ───────────────────────────────────────────────────────


def normalize_domain(raw: str) -> str:
    try:
        return pricing.normalize_domain(raw)
    except pricing.InvalidDomainName as exc:
        raise _validation(str(exc)) from exc


def validate_years(value) -> int:
    try:
        years = int(value)
    except (TypeError, ValueError) as exc:
        raise _validation("Years must be a whole number between 1 and 10.") from exc
    if years < MIN_YEARS or years > MAX_YEARS:
        raise _validation(f"Years must be between {MIN_YEARS} and {MAX_YEARS}.")
    return years


def validate_nameservers(raw) -> list[str]:
    if raw in (None, ""):
        items = list(camoo.default_nameservers())
    elif isinstance(raw, str):
        items = [part.strip() for part in raw.split(",")]
    elif isinstance(raw, (list, tuple)):
        items = [str(part).strip() for part in raw]
    else:
        raise _validation(
            "Nameservers must be a list of hostnames, such as ns1.example.com."
        )

    cleaned: list[str] = []
    for item in items:
        if not item:
            continue
        host = item.lower().rstrip(".")
        if not _HOSTNAME_RE.match(host):
            raise _validation(
                f'Nameservers: "{item}" is not a valid hostname. Use names such '
                "as ns1.example.com."
            )
        if host not in cleaned:
            cleaned.append(host)
    if len(cleaned) < 2:
        raise _validation(
            "Nameservers: enter at least two hostnames, such as ns1.example.com "
            "and ns2.example.com."
        )
    if len(cleaned) > 5:
        raise _validation("Nameservers: enter no more than five hostnames.")
    return cleaned


def _as_bool(value, *, field: str = "value") -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)) and value in (0, 1):
        return bool(value)
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered in ("1", "true", "yes", "on"):
            return True
        if lowered in ("0", "false", "no", "off"):
            return False
    raise _validation(f"{field} must be true or false.")


def _resolve_contact(user, contact_id=None, *, fallback=None) -> DomainContact | None:
    if contact_id not in (None, ""):
        try:
            contact = DomainContact.objects.filter(pk=contact_id, user=user).first()
        except (ValueError, TypeError, DjangoValidationError):
            contact = None
        if contact is None:
            raise _validation("Choose a valid registrant contact.")
        return contact
    if fallback is not None:
        return fallback
    return (
        DomainContact.objects.filter(user=user)
        .order_by("-is_default", "-updated_at")
        .first()
    )


def _resolve_store(user, store_id):
    if store_id in (None, ""):
        return None
    store = accessible_stores(user).filter(pk=store_id).first()
    if store is None:
        raise _validation("Choose a store you can manage.")
    return store


def get_owned_domain(user, domain_id, *, allow_staff: bool = False) -> RegisteredDomain:
    qs = RegisteredDomain.objects.select_related("store", "contact")
    if not (allow_staff and getattr(user, "is_staff", False)):
        qs = qs.filter(user=user)
    domain = qs.filter(pk=domain_id).first()
    if domain is None:
        raise _not_found("Domain not found.")
    return domain


def _require_camoo_id(domain: RegisteredDomain) -> str:
    if not domain.camoo_id:
        raise _validation("This domain is not linked to the registrar yet.")
    return domain.camoo_id


# ── Contacts & Camoo customers ───────────────────────────────────────────────


def create_contact(user, validated_data: dict) -> DomainContact:
    data = dict(validated_data)
    with transaction.atomic():
        if data.get("is_default", True):
            DomainContact.objects.filter(user=user).update(is_default=False)
        return DomainContact.objects.create(user=user, **data)


def update_contact(contact: DomainContact, validated_data: dict, *, sync: bool = False) -> DomainContact:
    data = dict(validated_data)
    with transaction.atomic():
        if data.get("is_default"):
            DomainContact.objects.filter(user=contact.user).exclude(pk=contact.pk).update(
                is_default=False
            )
        for field, value in data.items():
            setattr(contact, field, value)
        contact.save()
    if sync and contact.camoo_contact_id:
        try:
            edit_camoo_contact(contact)
        except (CamooUnavailable, CamooRejected, ImproperlyConfigured) as exc:
            logger.warning("Could not sync contact %s to Camoo: %s", contact.pk, exc)
    return contact


def _parse_camoo_id(result) -> str:
    if isinstance(result, dict):
        for key in (
            "id", "zone_id", "record_id", "customer_id", "contact_id",
            "domain_id", "value",
        ):
            value = result.get(key)
            if value not in (None, ""):
                return str(value)
        identities = result.get("identities")
        if isinstance(identities, list) and identities:
            first = identities[0]
            if isinstance(first, dict) and first.get("id") not in (None, ""):
                return str(first["id"])
    elif result not in (None, ""):
        return str(result)
    return ""


def _ensure_camoo_customer(contact: DomainContact) -> str:
    if contact.camoo_customer_id:
        return contact.camoo_customer_id
    customer_id = ""
    try:
        found = camoo.customer_get_by_email(contact.email)
        customer_id = _parse_camoo_id(found)
    except CamooRejected:
        # Not found (or lookup refused). Try to create one; if that is also
        # refused the contact can still be created without a customer link.
        payload = contact.as_camoo_payload()
        payload.update({"terms": "true", "lang-pref": "en_GB"})
        try:
            created = camoo.customer_add(payload)
            customer_id = _parse_camoo_id(created)
        except CamooRejected as exc:
            logger.info("Camoo customer create refused for %s: %s", contact.email, exc)
            try:
                found = camoo.customer_get_by_email(contact.email)
                customer_id = _parse_camoo_id(found)
            except CamooRejected:
                customer_id = ""
    if customer_id:
        contact.camoo_customer_id = customer_id
        contact.save(update_fields=["camoo_customer_id", "updated_at"])
    return customer_id


def sync_contact_to_camoo(contact: DomainContact, *, force_new: bool = False) -> str:
    """Ensure the contact exists in Camoo and return its Camoo contact id.

    Raises CamooUnavailable when the registrar cannot be reached — provisioning
    treats that as an unknown outcome and retries later. CamooRejected
    propagates for the same reason.
    """
    if contact.camoo_contact_id and not force_new:
        return contact.camoo_contact_id

    payload = contact.as_camoo_payload()
    customer_id = _ensure_camoo_customer(contact)
    if customer_id:
        payload["customer-id"] = customer_id

    result = camoo.contact_add(payload)
    contact_id = _parse_camoo_id(result)
    if not contact_id:
        raise CamooRejected("Camoo did not return a contact id.")
    contact.camoo_contact_id = contact_id
    contact.save(update_fields=["camoo_contact_id", "updated_at"])
    return contact_id


def edit_camoo_contact(contact: DomainContact) -> dict:
    """Push edited contact details to Camoo if the contact has been created there."""
    if not contact.camoo_contact_id:
        sync_contact_to_camoo(contact)
        return {"id": contact.camoo_contact_id}
    payload = contact.as_camoo_payload()
    payload["id"] = contact.camoo_contact_id
    return camoo.contact_edit(payload)


# ── Store custom-domain connection ───────────────────────────────────────────


def connect_domain_to_store(store, domain_name: str, user, *, domain_obj: RegisteredDomain | None = None) -> StoreDomain:
    """Point a domain at a storefront and mark it verified.

    This is the single path used both by the settings "connect domain" form
    (which accepts any domain the merchant already owns elsewhere) and by the
    dashboard's purchased-domain "connect to store" action.
    """
    domain = normalize_domain(domain_name)

    if domain_obj is not None and domain_obj.user_id != user.id and not getattr(user, "is_staff", False):
        raise _not_found("Domain not found.")

    existing_store_domain = StoreDomain.objects.filter(domain=domain).select_related("store").first()
    if existing_store_domain is not None and existing_store_domain.store_id != store.id:
        raise _conflict("This domain is already connected to another store.")

    other_store = (
        Store.objects.filter(custom_domain=domain)
        .exclude(pk=store.pk)
        .first()
    )
    if other_store is not None:
        raise _conflict("This domain is already connected to another store.")

    if domain_obj is None:
        domain_obj = (
            RegisteredDomain.objects.filter(domain=domain)
            .exclude(status=RegisteredDomain.Status.CANCELLED)
            .first()
        )
        if domain_obj is not None and domain_obj.user_id != user.id and not getattr(user, "is_staff", False):
            raise _conflict("This domain belongs to another Koraa account.")

    expires_at = domain_obj.expires_at if domain_obj is not None else None
    if expires_at is None and store.custom_domain == domain:
        expires_at = store.domain_expires_at

    previous_domain = (store.custom_domain or "").strip().lower()
    if previous_domain and previous_domain != domain:
        disconnect_domain_from_store(store, user=user)

    with transaction.atomic():
        store_domain, _ = StoreDomain.objects.update_or_create(
            domain=domain,
            defaults={
                "store": store,
                "type": StoreDomain.DomainType.CUSTOM,
                "is_verified": True,
                "status": StoreDomain.Status.ACTIVE,
                "is_primary": not StoreDomain.objects.filter(
                    store=store, type=StoreDomain.DomainType.CUSTOM
                ).exclude(domain=domain).exists(),
            },
        )
        store.custom_domain = domain
        store.domain_verified = True
        store.domain_expires_at = expires_at
        store.save(
            update_fields=["custom_domain", "domain_verified", "domain_expires_at", "updated_at"]
        )
        if domain_obj is not None:
            if domain_obj.store_id != store.id:
                domain_obj.store = store
                domain_obj.save(update_fields=["store", "updated_at"])
            log_activity(
                user,
                "store.connected",
                domain=domain_obj,
                message=f"Connected {domain} to {store.name}.",
                detail={"store_id": str(store.id)},
            )
    return store_domain


def disconnect_domain_from_store(store, user=None) -> None:
    domain = (store.custom_domain or "").strip().lower()
    with transaction.atomic():
        qs = StoreDomain.objects.filter(store=store, type=StoreDomain.DomainType.CUSTOM)
        if domain:
            qs = qs.filter(domain=domain)
            RegisteredDomain.objects.filter(
                store=store, domain=domain, user__isnull=False
            ).update(store=None)
        qs.delete()
        if store.custom_domain or store.domain_verified or store.domain_expires_at:
            store.custom_domain = None
            store.domain_verified = False
            store.domain_expires_at = None
            store.save(
                update_fields=["custom_domain", "domain_verified", "domain_expires_at", "updated_at"]
            )
    if user is not None and domain:
        log_activity(user, "store.disconnected", message=f"Disconnected {domain} from {store.name}.")


# ── Orders ───────────────────────────────────────────────────────────────────


def _duplicate_order_exists(domain: str, kind: str) -> bool:
    active_statuses = [
        DomainOrder.Status.PENDING,
        DomainOrder.Status.AWAITING_PAYMENT,
        DomainOrder.Status.PAID,
        DomainOrder.Status.PROVISIONING,
        DomainOrder.Status.PROVISIONING_FAILED,
    ]
    return DomainOrder.objects.filter(
        domain=domain, kind=kind, status__in=active_statuses
    ).exists()


def create_order(
    user,
    *,
    kind: str,
    domain: str,
    years=1,
    contact_id=None,
    nameservers=None,
    auto_renew: bool = False,
    auth_code: str = "",
    store_id=None,
    connect_to_store: bool = False,
    registered_domain: RegisteredDomain | None = None,
) -> DomainOrder:
    if kind not in DomainOrder.Kind.values:
        raise _validation("Unknown order type.")
    years = validate_years(years)
    normalized = normalize_domain(domain)
    try:
        label, tld = pricing.split_domain(normalized)
    except pricing.InvalidDomainName as exc:
        raise _validation(str(exc)) from exc
    normalized = f"{label}.{tld}"

    store = _resolve_store(user, store_id)
    if connect_to_store and store is None:
        raise _validation("Choose a store to connect this domain to.")
    if connect_to_store and kind not in (DomainOrder.Kind.REGISTER, DomainOrder.Kind.TRANSFER):
        raise _validation("Only new registrations and transfers can be connected to a store.")

    if _duplicate_order_exists(normalized, kind):
        raise _conflict(
            f"You already have an open {kind} order for {normalized}. "
            "Finish or cancel that order before starting another."
        )

    contact_snapshot: dict = {}
    nameserver_list: list[str] = []

    if kind == DomainOrder.Kind.REGISTER:
        if RegisteredDomain.objects.filter(domain=normalized).exclude(
            status=RegisteredDomain.Status.CANCELLED
        ).exists():
            raise _conflict(f"{normalized} is already registered on Koraa.")
        contact = _resolve_contact(user, contact_id)
        if contact is None:
            raise _validation("Add a registrant contact before ordering a domain.")
        nameserver_list = validate_nameservers(nameservers)
        try:
            quote = pricing.get_quote(
                normalized, "register", check_available=True, years=years
            )
        except (CamooUnavailable, CamooRejected, ImproperlyConfigured) as exc:
            raise _camoo_error(exc, "order.create", user=user) from exc
        except pricing.DomainPricingUnavailable as exc:
            raise DomainServiceError(
                str(exc), status_code=503, code="pricing"
            ) from exc
        except pricing.DomainPricingError as exc:
            raise _validation(str(exc)) from exc
        contact_snapshot = contact.snapshot()

    elif kind == DomainOrder.Kind.TRANSFER:
        if not str(auth_code or "").strip():
            raise _validation("Enter the domain's authorization (EPP) code.")
        if RegisteredDomain.objects.filter(domain=normalized).exclude(
            status=RegisteredDomain.Status.CANCELLED
        ).exists():
            raise _conflict(f"{normalized} is already on Koraa.")
        contact = _resolve_contact(user, contact_id)
        if contact is None:
            raise _validation("Add a registrant contact before transferring a domain.")
        nameserver_list = validate_nameservers(nameservers)
        try:
            transfer_check = camoo.validate_transfer(normalized)
        except (CamooUnavailable, CamooRejected, ImproperlyConfigured) as exc:
            raise _camoo_error(exc, "order.create", user=user) from exc
        transferable = transfer_check.get("status") if isinstance(transfer_check, dict) else transfer_check
        if transferable in (0, "0", False, "N", "no", None, ""):
            raise _validation(
                "This domain cannot be transferred right now. Check that it is unlocked, "
                "past its 60-day transfer lock, and that the auth code is available."
            )
        try:
            quote = pricing.get_quote(normalized, "transfer", years=years)
        except (CamooUnavailable, CamooRejected, ImproperlyConfigured) as exc:
            raise _camoo_error(exc, "order.create", user=user) from exc
        except pricing.DomainPricingUnavailable as exc:
            raise DomainServiceError(
                str(exc), status_code=503, code="pricing"
            ) from exc
        except pricing.DomainPricingError as exc:
            raise _validation(str(exc)) from exc
        contact_snapshot = contact.snapshot()

    else:  # renew
        domain_obj = registered_domain
        if domain_obj is None:
            domain_obj = RegisteredDomain.objects.filter(user=user, domain=normalized).first()
        if domain_obj is None:
            raise _not_found(f"You do not have {normalized} in your domains.")
        if domain_obj.user_id != user.id and not getattr(user, "is_staff", False):
            raise _not_found(f"You do not have {normalized} in your domains.")
        if not domain_obj.camoo_id:
            raise _validation("This domain is not linked to the registrar yet.")
        contact = _resolve_contact(user, contact_id, fallback=domain_obj.contact)
        if contact is not None:
            contact_snapshot = contact.snapshot()
        try:
            quote = pricing.get_quote(domain_obj.domain, "renew", years=years)
        except (CamooUnavailable, CamooRejected, ImproperlyConfigured) as exc:
            raise _camoo_error(exc, "order.create", user=user, domain=domain_obj) from exc
        except pricing.DomainPricingUnavailable as exc:
            raise DomainServiceError(
                str(exc), status_code=503, code="pricing"
            ) from exc
        except pricing.DomainPricingError as exc:
            raise _validation(str(exc)) from exc

    order = DomainOrder.objects.create(
        user=user,
        store=store,
        registered_domain=registered_domain if kind == DomainOrder.Kind.RENEW else None,
        kind=kind,
        domain=normalized,
        tld=tld,
        years=years,
        status=DomainOrder.Status.PENDING,
        amount=quote["amount"],
        cost_amount=quote["cost_price"],
        currency=quote["currency"],
        contact=contact,
        contact_snapshot=contact_snapshot,
        nameservers=nameserver_list,
        auto_renew=bool(auto_renew),
        auth_code=str(auth_code or "").strip() if kind == DomainOrder.Kind.TRANSFER else "",
        metadata={"connect_to_store": bool(connect_to_store)},
    )
    if kind == DomainOrder.Kind.RENEW and registered_domain is None:
        order.registered_domain = RegisteredDomain.objects.filter(
            user=user, domain=normalized
        ).first()
        order.save(update_fields=["registered_domain"])
    log_activity(
        user,
        "order.created",
        order=order,
        domain=order.registered_domain,
        message=f"{kind.title()} order created for {normalized} ({years} year(s)).",
        detail={"amount": str(order.amount), "currency": order.currency},
    )
    return order


def create_renewal_order(user, domain_obj: RegisteredDomain, years=1, contact_id=None) -> DomainOrder:
    return create_order(
        user,
        kind=DomainOrder.Kind.RENEW,
        domain=domain_obj.domain,
        years=years,
        contact_id=contact_id,
        registered_domain=domain_obj,
    )


# ── Owned domain management ──────────────────────────────────────────────────


def _run_management(domain, action, fn, success_message, *, detail=None):
    try:
        result = fn()
    except (CamooUnavailable, CamooRejected, ImproperlyConfigured) as exc:
        raise _camoo_error(exc, action, domain=domain, user=domain.user) from exc
    log_activity(domain.user, action, domain=domain, message=success_message, detail=detail or {})
    return result


def update_nameservers(domain: RegisteredDomain, nameservers) -> RegisteredDomain:
    ns = validate_nameservers(nameservers)
    camoo_id = _require_camoo_id(domain)
    _run_management(
        domain,
        "nameservers.update",
        lambda: camoo.modify_nameservers(camoo_id, ns),
        "Nameservers updated.",
        detail={"nameservers": ns},
    )
    domain.nameservers = ns
    domain.save(update_fields=["nameservers", "updated_at"])
    return domain


def set_auto_renew(domain: RegisteredDomain, enabled) -> RegisteredDomain:
    value = _as_bool(enabled, field="enabled")
    camoo_id = _require_camoo_id(domain)
    _run_management(
        domain,
        "auto_renew.update",
        lambda: camoo.set_auto_renew(camoo_id, value),
        f"Automatic renewal {'enabled' if value else 'disabled'}.",
        detail={"enabled": value},
    )
    domain.auto_renew = value
    domain.save(update_fields=["auto_renew", "updated_at"])
    return domain


def set_theft_protection(domain: RegisteredDomain, enabled) -> RegisteredDomain:
    value = _as_bool(enabled, field="enabled")
    camoo_id = _require_camoo_id(domain)
    _run_management(
        domain,
        "theft_protection.update",
        lambda: camoo.set_theft_protection(camoo_id, value),
        f"Transfer lock {'enabled' if value else 'disabled'}.",
        detail={"enabled": value},
    )
    domain.theft_protection = value
    domain.save(update_fields=["theft_protection", "updated_at"])
    return domain


def set_whois_privacy(domain: RegisteredDomain, enabled) -> RegisteredDomain:
    value = _as_bool(enabled, field="enabled")
    camoo_id = _require_camoo_id(domain)
    _run_management(
        domain,
        "whois_privacy.update",
        lambda: camoo.set_whois_privacy(camoo_id, value),
        f"WHOIS privacy {'enabled' if value else 'disabled'}.",
        detail={"enabled": value},
    )
    domain.whois_privacy = value
    domain.save(update_fields=["whois_privacy", "updated_at"])
    return domain


def suspend_domain(domain: RegisteredDomain) -> RegisteredDomain:
    camoo_id = _require_camoo_id(domain)
    _run_management(
        domain,
        "domain.suspend",
        lambda: camoo.suspend(camoo_id),
        "Domain suspended.",
    )
    domain.status = RegisteredDomain.Status.SUSPENDED
    domain.save(update_fields=["status", "updated_at"])
    return domain


def unsuspend_domain(domain: RegisteredDomain) -> RegisteredDomain:
    camoo_id = _require_camoo_id(domain)
    _run_management(
        domain,
        "domain.unsuspend",
        lambda: camoo.unsuspend(camoo_id),
        "Domain unsuspended.",
    )
    domain.status = RegisteredDomain.Status.ACTIVE
    domain.save(update_fields=["status", "updated_at"])
    return domain


def resend_verification(domain: RegisteredDomain) -> dict:
    camoo_id = _require_camoo_id(domain)
    return _run_management(
        domain,
        "verification.resend",
        lambda: camoo.resend_verification(camoo_id),
        "Verification email requested.",
    )


# ── Refresh / MCP sync ───────────────────────────────────────────────────────


def _parse_datetime_value(value):
    if value in (None, ""):
        return None
    if isinstance(value, datetime):
        return value if timezone.is_aware(value) else timezone.make_aware(value, dt_timezone.utc)
    if isinstance(value, (int, float)) or (isinstance(value, str) and value.strip().isdigit()):
        try:
            return datetime.fromtimestamp(int(float(value)), tz=dt_timezone.utc)
        except (OverflowError, OSError, ValueError):
            return None
    if isinstance(value, str):
        parsed = parse_datetime(value.strip())
        if parsed is None:
            return None
        if timezone.is_naive(parsed):
            parsed = timezone.make_aware(parsed, dt_timezone.utc)
        return parsed
    return None


def _normalise_status(raw) -> str | None:
    if raw in (None, ""):
        return None
    text = str(raw).strip().lower().replace("-", "_").replace(" ", "_")
    aliases = {
        "ok": "active",
        "live": "active",
        "registered": "active",
        "active": "active",
        "pending": "pending",
        "pending_transfer": "transferring",
        "transfer": "transferring",
        "transferring": "transferring",
        "suspended": "suspended",
        "expired": "expired",
        "cancelled": "cancelled",
        "canceled": "cancelled",
        "deleted": "cancelled",
    }
    return aliases.get(text)


def _apply_mcp_record(domain: RegisteredDomain, record: dict) -> bool:
    changed = False
    expires = None
    for key in (
        "expires_at", "expires", "expiry", "expiry_date", "expire_date",
        "expiration_date", "endtime", "end_time", "renewal_date", "valid_until",
    ):
        if record.get(key) not in (None, ""):
            expires = _parse_datetime_value(record.get(key))
            if expires:
                break
    if expires and expires != domain.expires_at:
        domain.expires_at = expires
        changed = True

    created = None
    for key in ("created_at", "registered_at", "registration_date", "created"):
        if record.get(key) not in (None, ""):
            created = _parse_datetime_value(record.get(key))
            if created:
                break
    if created and created != domain.registered_at:
        domain.registered_at = created
        changed = True

    new_status = _normalise_status(record.get("status"))
    if new_status and new_status != domain.status:
        domain.status = new_status
        changed = True

    camoo_id = record.get("id") or record.get("domain_id") or record.get("order_id")
    if camoo_id not in (None, "") and str(camoo_id) != domain.camoo_id:
        domain.camoo_id = str(camoo_id)
        changed = True

    for field in ("auto_renew", "theft_protection", "whois_privacy"):
        if field in record and record[field] is not None:
            value = str(record[field]).strip().lower() in ("1", "true", "yes", "on") if not isinstance(record[field], bool) else record[field]
            if getattr(domain, field) != value:
                setattr(domain, field, value)
                changed = True

    ns = record.get("nameservers") or record.get("name_servers") or record.get("ns")
    if isinstance(ns, str):
        ns = [part.strip() for part in ns.split(",") if part.strip()]
    if isinstance(ns, list):
        cleaned = [str(item).strip().lower().rstrip(".") for item in ns if str(item).strip()]
        if cleaned and cleaned != (domain.nameservers or []):
            domain.nameservers = cleaned
            changed = True

    tld = record.get("tld")
    if isinstance(tld, str) and tld.strip() and tld.strip().lower() != domain.tld:
        domain.tld = tld.strip().lower()
        changed = True
    return changed


def _match_record(domain: RegisteredDomain, records: list[dict]) -> dict | None:
    target = domain.domain.lower()
    for record in records:
        if not isinstance(record, dict):
            continue
        rec_domain = str(record.get("domain") or "").strip().lower().rstrip(".")
        rec_id = str(record.get("id") or "").strip()
        if rec_domain == target:
            return record
        if domain.camoo_id and rec_id and rec_id == domain.camoo_id:
            return record
    return None


def sync_domains_from_camoo(domains, *, raise_on_unavailable: bool = False) -> bool:
    """Refresh local domain rows from Camoo's MCP ``list_domains`` tool.

    Camoo has no REST endpoint that lists owned domains. When the MCP tool is
    unreachable or returns an unexpected shape the local rows are left alone —
    they are still the source of truth for what Koraa sold.
    """
    domains = list(domains)
    if not domains:
        return True
    try:
        records = camoo.list_domains()
    except (CamooUnavailable, CamooRejected, ImproperlyConfigured) as exc:
        if raise_on_unavailable:
            raise _camoo_error(exc, "domains.refresh", user=domains[0].user) from exc
        logger.info("Camoo list_domains unavailable: %s", exc)
        return False

    now = timezone.now()
    for domain in domains:
        record = _match_record(domain, records)
        if record is not None:
            _apply_mcp_record(domain, record)
        domain.last_synced_at = now
        domain.save()
    return True


def refresh_domain(domain: RegisteredDomain, *, raise_on_unavailable: bool = False) -> RegisteredDomain:
    if not domain.camoo_id:
        # A local-only record has no registrar link to query; the local row is
        # the source of truth, so mark it as current and succeed.
        domain.last_synced_at = timezone.now()
        domain.save(update_fields=["last_synced_at", "updated_at"])
        return domain

    # MCP list_domains is the richer source, but it is not always available.
    # Try it quietly first, then fall back to the REST details endpoint.
    ok = sync_domains_from_camoo([domain])
    if not ok:
        try:
            details = camoo.domain_details(domain.camoo_id)
        except (CamooUnavailable, CamooRejected, ImproperlyConfigured) as exc:
            if raise_on_unavailable:
                raise _camoo_error(exc, "domains.refresh", domain=domain, user=domain.user) from exc
            return domain
        created = _parse_datetime_value(details.get("created_at") if isinstance(details, dict) else None)
        if created and not domain.registered_at:
            domain.registered_at = created
        domain.last_synced_at = timezone.now()
        domain.save(update_fields=["registered_at", "last_synced_at", "updated_at"])
    return domain


# ── DNSSEC ───────────────────────────────────────────────────────────────────


def dnssec_list(domain: RegisteredDomain) -> dict:
    camoo_id = _require_camoo_id(domain)
    try:
        return camoo.dnssec_list(camoo_id)
    except (CamooUnavailable, CamooRejected, ImproperlyConfigured) as exc:
        raise _camoo_error(exc, "dnssec.list", domain=domain, user=domain.user) from exc


def dnssec_status(domain: RegisteredDomain) -> dict:
    camoo_id = _require_camoo_id(domain)
    try:
        return camoo.dnssec_status(camoo_id)
    except (CamooUnavailable, CamooRejected, ImproperlyConfigured) as exc:
        raise _camoo_error(exc, "dnssec.status", domain=domain, user=domain.user) from exc


def dnssec_action(domain: RegisteredDomain, action: str, payload: dict | None = None) -> dict:
    camoo_id = _require_camoo_id(domain)
    payload = payload or {}
    action = str(action or "").strip().lower()

    if action == "generate":
        fn = lambda: camoo.dnssec_generate(camoo_id)
    elif action == "apply":
        fn = lambda: camoo.dnssec_apply(camoo_id)
    elif action == "add":
        try:
            key_tag = int(payload.get("key_tag"))
            algorithm = int(payload.get("algorithm"))
            digest_type = int(payload.get("digest_type"))
        except (TypeError, ValueError) as exc:
            raise _validation(
                "Enter the key tag, algorithm and digest type as whole numbers."
            ) from exc
        digest = str(payload.get("digest") or "").strip().upper()
        if not (1 <= key_tag <= 65535):
            raise _validation("Key tag must be between 1 and 65535.")
        if algorithm not in _DNSSEC_ALGORITHMS:
            raise _validation(
                "Algorithm must be one of 2, 3, 7, 8, 13, 14, 15 or 16."
            )
        if digest_type not in _DNSSEC_DIGEST_TYPES:
            raise _validation(
                "Digest type must be 2 (SHA-256) or 4 (SHA-384)."
            )
        expected = 64 if digest_type == 2 else 96
        if not re.fullmatch(r"[0-9A-F]+", digest) or len(digest) != expected:
            raise _validation(
                f"Digest must be {expected} hexadecimal characters for this digest type."
            )
        fn = lambda: camoo.dnssec_add(
            camoo_id,
            key_tag=key_tag,
            algorithm=algorithm,
            digest_type=digest_type,
            digest=digest,
        )
    elif action == "delete":
        ds_id = payload.get("ds_id")
        if ds_id in (None, ""):
            raise _validation("Choose the DS record to delete.")
        fn = lambda: camoo.dnssec_delete(camoo_id, ds_id)
    else:
        raise _validation(
            "Choose a DNSSEC action: generate, apply, add or delete."
        )

    result = _run_management(
        domain,
        f"dnssec.{action}",
        fn,
        f"DNSSEC {action} completed.",
    )
    return result if isinstance(result, dict) else {"result": result}


# ── DNS records ──────────────────────────────────────────────────────────────


def activate_dns(domain: RegisteredDomain) -> str:
    camoo_id = _require_camoo_id(domain)
    result = _run_management(
        domain,
        "dns.activate",
        lambda: camoo.dns_activate(camoo_id),
        "DNS zone activated.",
    )
    zone_id = _parse_camoo_id(result)
    if not zone_id:
        raise DomainServiceError(
            "The registrar did not return a DNS zone id.", status_code=502, code="registrar_error"
        )
    domain.dns_zone_id = zone_id
    domain.dns_activated = True
    domain.save(update_fields=["dns_zone_id", "dns_activated", "updated_at"])
    return zone_id


def _clean_dns_host(raw) -> str:
    host = str(raw or "").strip().lower().rstrip(".")
    if not host or host == "@":
        return "@"
    if any(ch.isspace() for ch in host):
        raise _validation("Enter a DNS host without spaces, such as @ or www.")
    if len(host) > 253:
        raise _validation("DNS host must be 253 characters or fewer.")
    labels = host.split(".")
    for index, label in enumerate(labels):
        if not label or len(label) > 63:
            raise _validation(
                "Enter a valid DNS host, such as @, www or _service._tcp."
            )
        if label == "*":
            if index != 0:
                raise _validation(
                    "A wildcard (*) can only be the leftmost part of a DNS host."
                )
            continue
        # Underscores are valid in service records (SRV, TXT, DKIM, DMARC).
        if not re.fullmatch(r"[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?", label):
            raise _validation(
                "Enter a valid DNS host, such as @, www or _service._tcp."
            )
    return host


_DNS_FIELD_LABELS = {
    "ttl": "TTL",
    "priority": "Priority",
    "port": "Port",
    "weight": "Weight",
}


def _int_in_range(value, *, field: str, minimum: int, maximum: int) -> int:
    label = _DNS_FIELD_LABELS.get(field, field.replace("_", " ").capitalize())
    try:
        number = int(value)
    except (TypeError, ValueError) as exc:
        raise _validation(f"{label} must be a whole number.") from exc
    if number < minimum or number > maximum:
        raise _validation(
            f"{label} must be between {minimum} and {maximum}."
        )
    return number


def add_dns_record(domain: RegisteredDomain, data: dict) -> DomainDnsRecord:
    record_type = str(data.get("type") or "").strip().upper()
    record_type = _DNS_TYPE_ALIASES.get(record_type, record_type)
    if record_type not in _DNS_TYPES:
        raise _validation(
            "Record type must be one of A, AAAA, CNAME, NS, MX, TXT or SRV."
        )
    host = _clean_dns_host(data.get("host"))
    value = str(data.get("value") or "").strip()
    if not value:
        raise _validation("Enter the record value.")
    if record_type == "A":
        if not re.fullmatch(r"(?:\d{1,3}\.){3}\d{1,3}", value) or any(
            int(part) > 255 for part in value.split(".")
        ):
            raise _validation(
                "Enter the A record value as an IPv4 address, such as 203.0.113.10."
            )
    elif record_type == "AAAA":
        if ":" not in value:
            raise _validation(
                "Enter the AAAA record value as an IPv6 address, such as 2001:db8::1."
            )
    elif record_type == "CNAME":
        value = value.lower().rstrip(".")
    ttl = _int_in_range(data.get("ttl", 14400), field="ttl", minimum=60, maximum=86400)

    priority = data.get("priority")
    port = data.get("port")
    weight = data.get("weight")
    if priority not in (None, ""):
        priority = _int_in_range(priority, field="priority", minimum=0, maximum=65535)
    else:
        priority = None
    if port not in (None, ""):
        port = _int_in_range(port, field="port", minimum=0, maximum=65535)
    else:
        port = None
    if weight not in (None, ""):
        weight = _int_in_range(weight, field="weight", minimum=0, maximum=65535)
    else:
        weight = None

    if record_type == "MX" and priority is None:
        priority = 10
    if record_type == "SRV":
        if priority is None or port is None or weight is None:
            raise _validation("SRV records need a priority, weight and port.")
        if not re.fullmatch(r"_[a-z0-9-]+\._(?:tcp|udp)", host):
            raise _validation("SRV host must look like _service._tcp or _service._udp.")

    if not domain.dns_activated or not domain.dns_zone_id:
        activate_dns(domain)

    zone_id = domain.dns_zone_id
    try:
        result = camoo.dns_add_record(
            zone_id=zone_id,
            value=value,
            record_type=record_type,
            host=host,
            ttl=ttl,
            priority=priority,
            port=port,
            weight=weight,
        )
    except (CamooUnavailable, CamooRejected, ImproperlyConfigured) as exc:
        raise _camoo_error(exc, "dns.add_record", domain=domain, user=domain.user) from exc

    record_id = _parse_camoo_id(result)
    record = DomainDnsRecord.objects.create(
        domain=domain,
        zone_id=zone_id,
        camoo_record_id=record_id,
        type=record_type,
        host=host,
        value=value,
        ttl=ttl,
        priority=priority,
        port=port,
        weight=weight,
    )
    log_activity(
        domain.user,
        "dns.add_record",
        domain=domain,
        message=f"Added {record_type} record for {host}.",
        detail={"record_id": str(record.id), "camoo_record_id": record_id},
    )
    return record


def delete_dns_record(domain: RegisteredDomain, record_id) -> None:
    try:
        record = DomainDnsRecord.objects.filter(pk=record_id, domain=domain).first()
    except (ValueError, TypeError, DjangoValidationError):
        record = None
    if record is None:
        raise _not_found("DNS record not found.")
    if not record.camoo_record_id:
        raise _validation(
            "This DNS record is not linked to the registrar yet. Refresh the DNS records and try again."
        )
    zone_id = record.zone_id or domain.dns_zone_id
    if not zone_id:
        raise _validation(
            "This domain has no active DNS zone yet. Save a DNS record to activate it first."
        )
    try:
        camoo.dns_delete_record(zone_id=zone_id, record_id=record.camoo_record_id)
    except (CamooUnavailable, CamooRejected, ImproperlyConfigured) as exc:
        raise _camoo_error(exc, "dns.delete_record", domain=domain, user=domain.user) from exc
    log_activity(
        domain.user,
        "dns.delete_record",
        domain=domain,
        message=f"Deleted {record.type} record for {record.host}.",
        detail={"record_id": str(record.id)},
    )
    record.delete()


# ── Domain contact ───────────────────────────────────────────────────────────


def update_domain_contact(
    domain: RegisteredDomain,
    *,
    contact_id=None,
    fields: dict | None = None,
) -> RegisteredDomain:
    contact = domain.contact
    if contact_id not in (None, ""):
        try:
            contact = DomainContact.objects.filter(pk=contact_id, user=domain.user).first()
        except (ValueError, TypeError, DjangoValidationError):
            contact = None
        if contact is None:
            raise _validation("Choose a valid contact from your contacts.")
    if contact is None:
        contact = (
            DomainContact.objects.filter(user=domain.user)
            .order_by("-is_default", "-updated_at")
            .first()
        )
    if contact is None and not fields:
        raise _validation("Choose or create a contact first.")

    if fields:
        if contact is None:
            contact = DomainContact(
                user=domain.user,
                is_default=not DomainContact.objects.filter(user=domain.user).exists(),
                company="N/A",
                ccode="CM",
                zipcode="0000",
                phone_cc="237",
            )
        for key in (
            "name", "company", "email", "address_1", "address_2", "address_3",
            "city", "state", "ccode", "zipcode", "phone_cc", "phone", "fax_cc", "fax",
        ):
            if key in fields and fields[key] is not None:
                setattr(contact, key, fields[key])
        if not contact.company:
            contact.company = "N/A"
        missing = [
            label
            for field, label in (
                ("name", "name"),
                ("email", "email"),
                ("address_1", "street address"),
                ("city", "city"),
                ("state", "state or region"),
                ("ccode", "country code"),
                ("zipcode", "postal code"),
                ("phone_cc", "phone country code"),
                ("phone", "phone number"),
            )
            if not str(getattr(contact, field) or "").strip()
        ]
        if missing:
            raise _validation(
                "Contact details are incomplete: " + ", ".join(missing) + "."
            )
        contact.save()

    if contact.camoo_contact_id:
        try:
            edit_camoo_contact(contact)
        except (CamooUnavailable, CamooRejected, ImproperlyConfigured) as exc:
            raise _camoo_error(exc, "contact.update", domain=domain, user=domain.user) from exc
    domain.contact = contact
    domain.save(update_fields=["contact", "updated_at"])
    log_activity(
        domain.user,
        "domain.contact.update",
        domain=domain,
        message="Registrant contact updated.",
    )
    return domain
