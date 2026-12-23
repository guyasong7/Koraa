"""Domain pricing, search and availability normalisation.

Camoo is the source of truth for what a TLD costs Koraa. ``TLDPrice`` is a
local cache of that reseller cost so the storefront can render a price list
without hitting Camoo on every page load, and so a brief Camoo outage does not
blank the pricing table. Public prices are always derived from the cached cost
with ``CAMOO_HOSTING_MARKUP_PERCENT`` at read time.

Nothing here performs HTTP directly — every network call goes through
``apps.domains.camoo``.
"""

from __future__ import annotations

import logging
import re
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.db import transaction
from django.utils import timezone

from . import camoo
from .camoo import CamooError, CamooRejected, CamooUnavailable
from .models import TLDPrice

logger = logging.getLogger(__name__)

#: How long a cached Camoo price list is trusted before a read refreshes it.
PRICE_CACHE_SECONDS = 12 * 60 * 60

DEFAULT_MARKUP_PERCENT = Decimal("20")

_LABEL_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
_TLD_RE = re.compile(r"^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$")

#: Price keys Camoo uses for each kind of order, in the availability payload
#: and (sometimes) in the prices payload.
_KIND_PRICE_KEYS = {
    "register": ("addnewdomain", "register", "registration", "price", "addnew"),
    "transfer": ("addtransferdomain", "transfer", "transferdomain"),
    "renew": ("renewdomain", "renew", "renewal"),
}


class DomainPricingError(Exception):
    """Pricing could not be determined or the input was invalid."""


class DomainPricingUnavailable(DomainPricingError):
    """Camoo is unreachable and there is no cached price to fall back on."""


class InvalidDomainName(DomainPricingError):
    """The supplied domain name or TLD is not syntactically usable."""


# ── Markup helpers ───────────────────────────────────────────────────────────


def markup_percent() -> Decimal:
    raw = getattr(settings, "CAMOO_HOSTING_MARKUP_PERCENT", None)
    if raw in (None, ""):
        return DEFAULT_MARKUP_PERCENT
    try:
        value = Decimal(str(raw))
    except (InvalidOperation, TypeError, ValueError):
        return DEFAULT_MARKUP_PERCENT
    if value < 0:
        return Decimal("0")
    if value > Decimal("1000"):
        return Decimal("1000")
    return value


def apply_markup(cost) -> Decimal:
    """Public price for a Camoo cost, rounded to a whole franc.

    XAF has no minor unit, and a domain price ending in .50 cannot be charged
    through mobile money. ``ROUND_HALF_UP`` is the same rounding Fapshi charges
    with, so the amount shown on the storefront is the amount requested.
    """
    try:
        base = Decimal(str(cost))
    except (InvalidOperation, TypeError, ValueError) as exc:
        logger.warning("Invalid domain cost price: %r", cost)
        raise DomainPricingError(
            "A domain price could not be calculated. Please try again shortly."
        ) from exc
    if base < 0:
        logger.warning("Negative domain cost price: %r", cost)
        raise DomainPricingError(
            "A domain price could not be calculated. Please try again shortly."
        )
    public = base * (Decimal("1") + markup_percent() / Decimal("100"))
    return public.quantize(Decimal("1"), rounding=ROUND_HALF_UP)


def _to_decimal(value) -> Decimal | None:
    if value in (None, ""):
        return None
    if isinstance(value, dict):
        for key in ("price", "amount", "cost", "value"):
            if value.get(key) not in (None, ""):
                return _to_decimal(value[key])
        return None
    try:
        return Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        return None


def _as_bool(value) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    return str(value or "").strip().lower() in ("1", "true", "yes", "y", "on")


def _costs_from_raw(raw: dict, fallback: Decimal) -> dict[str, Decimal]:
    """Extract per-kind cost prices from one Camoo price/availability item."""
    raw = raw if isinstance(raw, dict) else {}
    price = raw.get("price") if isinstance(raw.get("price"), dict) else raw
    out = {}
    for kind, keys in _KIND_PRICE_KEYS.items():
        cost = None
        for key in keys:
            if isinstance(price, dict) and key in price:
                cost = _to_decimal(price.get(key))
                if cost is not None:
                    break
        if cost is None:
            for key in keys:
                if key in raw:
                    cost = _to_decimal(raw.get(key))
                    if cost is not None:
                        break
        out[kind] = cost if cost is not None else fallback
    return out


# ── Domain parsing / validation ──────────────────────────────────────────────


def normalize_domain(raw: str) -> str:
    """A lower-case, IDNA-encoded, trailing-dot-free domain name.

    Accepts what people paste (a full URL, uppercase, a trailing dot) and
    rejects anything that cannot be a hostname rather than passing it on to
    Camoo.
    """
    text = str(raw or "").strip()
    if not text:
        raise InvalidDomainName("Enter a domain name.")
    # People paste URLs from browser bars surprisingly often.
    text = re.sub(r"^[a-z][a-z0-9+.-]*://", "", text, flags=re.IGNORECASE)
    text = text.split("/", 1)[0].split("?", 1)[0].split("#", 1)[0]
    text = text.strip().rstrip(".").lower()
    if not text:
        raise InvalidDomainName("Enter a domain name.")
    try:
        text = text.encode("idna").decode("ascii")
    except UnicodeError as exc:
        raise InvalidDomainName("That is not a valid domain name.") from exc
    if len(text) > 253 or "." not in text:
        raise InvalidDomainName("Enter a full domain name including its extension.")
    labels = text.split(".")
    for label in labels:
        if not label or len(label) > 63 or not _LABEL_RE.match(label):
            raise InvalidDomainName(
                "Enter a valid domain name using letters, numbers and hyphens, "
                "such as mybrand.com."
            )
    if len(labels[-1]) < 2:
        raise InvalidDomainName("The domain extension is too short.")
    return text


def normalize_tld(raw: str) -> str:
    tld = str(raw or "").strip().lower().lstrip(".")
    if not tld or len(tld) > 50 or "." not in tld and not _TLD_RE.match(tld):
        raise InvalidDomainName(
            "Enter a valid domain extension, such as .cm or .com."
        )
    if "." in tld:
        for part in tld.split("."):
            if not part or not _TLD_RE.match(part):
                raise InvalidDomainName(
                    "Enter a valid domain extension, such as .cm or .com."
                )
    return tld


def known_tlds() -> list[str]:
    """TLDs we know about, longest first so ``net.cm`` wins over ``cm``."""
    tlds = set(camoo.default_tlds())
    tlds.update(TLDPrice.objects.values_list("tld", flat=True))
    return sorted((normalize_tld(t) for t in tlds if t), key=len, reverse=True)


def split_domain(domain: str) -> tuple[str, str]:
    """Split a full domain into ``(label, tld)``, including multi-part TLDs."""
    normalized = normalize_domain(domain)
    for tld in known_tlds():
        suffix = "." + tld
        if normalized.endswith(suffix) and len(normalized) > len(suffix):
            label = normalized[: -len(suffix)]
            if "." not in label:
                return label, tld
    label, _, tld = normalized.partition(".")
    return label, tld


def parse_tlds_param(raw) -> list[str]:
    if raw in (None, ""):
        return []
    if isinstance(raw, (list, tuple, set)):
        parts = [str(p) for p in raw]
    else:
        parts = str(raw).split(",")
    out: list[str] = []
    for part in parts:
        part = part.strip()
        if not part:
            continue
        if part.lower() == "all":
            return []
        tld = normalize_tld(part)
        if tld not in out:
            out.append(tld)
    return out


def parse_search(raw: str, tlds_param=None) -> tuple[str, list[str]]:
    """Turn a storefront search box value into ``(label, tlds)``.

    ``example`` + no extension searches the default list; ``example.com``
    searches that exact extension unless the caller explicitly asked for a
    different set.
    """
    text = str(raw or "").strip().lower()
    text = re.sub(r"^[a-z][a-z0-9+.-]*://", "", text, flags=re.IGNORECASE)
    text = text.split("/", 1)[0].split("?", 1)[0].split("#", 1)[0]
    text = text.strip().rstrip(".")
    if not text:
        raise InvalidDomainName("Enter a name to search for.")

    requested = parse_tlds_param(tlds_param)
    if "." in text:
        try:
            normalized = normalize_domain(text)
            label, tld = split_domain(normalized)
        except InvalidDomainName:
            # Allow a label with a typo'd extension to fall through to the
            # normal label validation below rather than echoing a confusing
            # full-domain error.
            raise
        if requested:
            return label, requested
        return label, [tld]

    label = text
    try:
        label = label.encode("idna").decode("ascii")
    except UnicodeError as exc:
        raise InvalidDomainName("That is not a valid domain label.") from exc
    if not _LABEL_RE.match(label):
        raise InvalidDomainName(
            "Use letters, numbers and hyphens only; the name cannot start or end with a hyphen."
        )
    tlds = requested or [normalize_tld(t) for t in camoo.default_tlds()]
    return label, tlds


# ── Price cache ──────────────────────────────────────────────────────────────


def _parse_price_payload(result) -> list[dict]:
    """Normalise ``GET /domains/prices`` into a list of price rows.

    The documented shape is ``{"cm": {"tld": "cm", "price": 6500, ...}}`` but
    older gateways have returned a list or a ``prices`` wrapper, so accept all
    three.
    """
    if isinstance(result, dict) and isinstance(result.get("prices"), (dict, list)):
        result = result["prices"]

    rows: list[dict] = []
    if isinstance(result, list):
        for item in result:
            if isinstance(item, dict):
                rows.append(item)
            elif isinstance(item, str) and "." in item:
                rows.append({"tld": item})
        return rows

    if not isinstance(result, dict):
        return rows

    for key, value in result.items():
        if not isinstance(value, (dict, int, float, str)):
            continue
        if isinstance(value, dict):
            row = dict(value)
            row.setdefault("tld", key)
        else:
            row = {"tld": key, "price": value}
        rows.append(row)
    return rows


def sync_prices(*, force: bool = False) -> list[TLDPrice]:
    """Fetch Camoo's reseller prices and upsert ``TLDPrice`` rows.

    Raises ``CamooUnavailable`` / ``CamooRejected`` / ``ImproperlyConfigured``
    when the fetch fails; callers decide whether stale cache is acceptable.
    """
    result = camoo.get_prices()
    rows = _parse_price_payload(result)
    parsed = []
    for row in rows:
        raw_tld = row.get("tld") or row.get("domain") or row.get("extension")
        if not raw_tld:
            continue
        try:
            tld = normalize_tld(str(raw_tld))
        except InvalidDomainName:
            continue
        price_raw = row.get("price")
        if isinstance(price_raw, dict):
            cost = _to_decimal(price_raw.get("addnewdomain") or price_raw.get("price"))
        else:
            cost = _to_decimal(price_raw)
        if cost is None:
            cost = _to_decimal(row.get("cost_price") or row.get("addnewdomain"))
        if cost is None:
            continue
        parsed.append(
            {
                "tld": tld,
                "cost_price": cost,
                "currency": str(row.get("currency") or "XAF").upper()[:3],
                "hidden": _as_bool(row.get("hidden")),
                "raw": row,
            }
        )

    if not parsed:
        raise CamooUnavailable("Camoo returned no usable domain prices.")

    seen = set()
    with transaction.atomic():
        for item in parsed:
            seen.add(item["tld"])
            TLDPrice.objects.update_or_create(
                tld=item["tld"],
                defaults={
                    "cost_price": item["cost_price"],
                    "currency": item["currency"],
                    "hidden": item["hidden"],
                    "raw": item["raw"],
                },
            )
        # Drop extensions Camoo no longer sells. Keeping a deleted TLD would
        # let a customer order a domain the reseller cannot buy any more.
        TLDPrice.objects.exclude(tld__in=seen).delete()
    return list(TLDPrice.objects.all())


def prices_stale() -> bool:
    latest = TLDPrice.objects.order_by("-updated_at").values_list("updated_at", flat=True).first()
    if latest is None:
        return True
    return (timezone.now() - latest).total_seconds() > PRICE_CACHE_SECONDS


def ensure_prices(*, force: bool = False) -> tuple[list[TLDPrice], bool]:
    """Return cached prices, refreshing if stale.

    Returns ``(rows, stale)`` where ``stale`` is True when Camoo could not be
    reached and an older cache is being served.
    """
    rows = list(TLDPrice.objects.all())
    need_refresh = force or not rows or prices_stale()
    if not need_refresh:
        return rows, False
    try:
        rows = sync_prices(force=force)
        return rows, False
    except (CamooUnavailable, CamooRejected, CamooError, ImproperlyConfigured) as exc:
        logger.warning("Could not refresh Camoo domain prices: %s", exc)
        if not rows:
            raise DomainPricingUnavailable(
                "Domain pricing is temporarily unavailable."
            ) from exc
        return rows, True


def public_price_row(row: TLDPrice) -> dict:
    costs = _costs_from_raw(row.raw if isinstance(row.raw, dict) else {}, row.cost_price)
    # A price row may carry a richer raw payload; the stored cost is the
    # authoritative fallback for registration.
    costs["register"] = row.cost_price
    register = apply_markup(costs["register"])
    renew = apply_markup(costs["renew"])
    transfer = apply_markup(costs["transfer"])
    return {
        "tld": row.tld,
        "domain_suffix": f".{row.tld}",
        "price": int(register),
        "register_price": int(register),
        "renew_price": int(renew),
        "transfer_price": int(transfer),
        "currency": row.currency,
        "hidden": row.hidden,
    }


def public_prices(*, force: bool = False) -> dict:
    rows, stale = ensure_prices(force=force)
    visible = [public_price_row(row) for row in rows if not row.hidden]
    return {
        "currency": visible[0]["currency"] if visible else "XAF",
        "markup_percent": str(markup_percent()),
        "stale": stale,
        "tlds": visible,
    }


# ── Availability ─────────────────────────────────────────────────────────────


def _extract_availability_map(result) -> dict:
    if isinstance(result, dict):
        for key in ("results", "domains", "data"):
            value = result.get(key)
            if isinstance(value, dict):
                return value
            if isinstance(value, list):
                mapped = {}
                for item in value:
                    if isinstance(item, dict):
                        name = item.get("domain") or item.get("domain_name") or item.get("name")
                        if name:
                            mapped[str(name)] = item
                if mapped:
                    return mapped
        return result
    return {}


def _find_availability_item(mapping: dict, full: str, tld: str, label: str):
    lowered = {str(k).strip().lower().rstrip("."): v for k, v in mapping.items()}
    for candidate in (full.lower(), f"{label}.{tld}".lower()):
        if candidate in lowered:
            return lowered[candidate]
    # Some responses key by TLD alone.
    if tld.lower() in lowered:
        return lowered[tld.lower()]
    return None


def _availability_price(item: dict) -> tuple[dict[str, Decimal | None], str | None]:
    price = item.get("price") if isinstance(item, dict) else None
    source = price if isinstance(price, dict) else (item if isinstance(item, dict) else {})
    out: dict[str, Decimal | None] = {}
    for kind, keys in _KIND_PRICE_KEYS.items():
        value = None
        for key in keys:
            if key in source:
                value = _to_decimal(source.get(key))
                if value is not None:
                    break
        out[kind] = value
    currency = None
    if isinstance(item, dict):
        currency = item.get("currency") or (
            price.get("currency") if isinstance(price, dict) else None
        )
    return out, (str(currency).upper()[:3] if currency else None)


def _cached_cost(tld: str, kind: str) -> tuple[Decimal | None, str | None]:
    row = TLDPrice.objects.filter(tld=tld).first()
    if row is None:
        return None, None
    costs = _costs_from_raw(row.raw if isinstance(row.raw, dict) else {}, row.cost_price)
    costs["register"] = row.cost_price
    return costs.get(kind), row.currency


def check_availability(raw_domain: str, tlds_param=None) -> dict:
    """Check availability and price for one label across extensions."""
    label, tlds = parse_search(raw_domain, tlds_param)
    if not tlds:
        tlds = [normalize_tld(t) for t in camoo.default_tlds()]

    try:
        result = camoo.check_availability(label, tlds)
    except (CamooUnavailable, CamooRejected):
        raise
    except ImproperlyConfigured as exc:
        raise DomainPricingUnavailable(
            "Domain search is not configured on this server."
        ) from exc

    mapping = _extract_availability_map(result)
    results = []
    for tld in tlds:
        full = f"{label}.{tld}"
        item = _find_availability_item(mapping, full, tld, label)
        item = item if isinstance(item, dict) else {}
        status_raw = item.get("status")
        if isinstance(status_raw, bool):
            available = status_raw
        else:
            available = str(status_raw or "").strip().upper() in (
                "Y", "YES", "TRUE", "1", "AVAILABLE",
            )
        raw_prices, currency = _availability_price(item)
        register_cost = raw_prices.get("register")
        if register_cost is None:
            register_cost, cached_currency = _cached_cost(tld, "register")
            currency = currency or cached_currency
        if currency is None:
            row = TLDPrice.objects.filter(tld=tld).first()
            currency = row.currency if row else "XAF"

        def _public(kind: str) -> int | None:
            cost = raw_prices.get(kind)
            if cost is None:
                cost, _ = _cached_cost(tld, kind)
            if cost is None:
                cost = register_cost
            return int(apply_markup(cost)) if cost is not None else None

        results.append(
            {
                "domain": full,
                "label": label,
                "tld": tld,
                "available": available,
                "status": "available" if available else "taken",
                "antic": _as_bool(item.get("antic")) if item else False,
                "promo": item.get("promo") or [],
                "price": _public("register"),
                "register_price": _public("register"),
                "renew_price": _public("renew"),
                "transfer_price": _public("transfer"),
                "currency": currency,
            }
        )

    return {
        "query": label,
        "tlds": tlds,
        "currency": results[0]["currency"] if results else "XAF",
        "results": results,
    }


# ── Order quotes ─────────────────────────────────────────────────────────────


def _quote_years(years) -> int:
    try:
        value = int(years)
    except (TypeError, ValueError) as exc:
        raise DomainPricingError("Years must be a whole number.") from exc
    if value < 1 or value > 10:
        raise DomainPricingError("Years must be between 1 and 10.")
    return value


def get_quote(
    domain: str,
    kind: str,
    *,
    tld: str | None = None,
    check_available: bool = False,
    years: int = 1,
) -> dict:
    """Public price for an order, using Camoo's live price when possible.

    For a registration the availability response is also the only reliable
    place to see the current promotion price. If Camoo is unreachable we fall
    back to the cached TLD price unless ``check_available`` is True, in which
    case the caller is asking us to verify availability too and cannot proceed.

    Prices from Camoo are per year. A multi-year registration or transfer is
    priced as the first year at the requested action's price plus each extra
    year at the renewal price; a renewal is the renewal price for every year.
    """
    normalized = normalize_domain(domain)
    label, parsed_tld = split_domain(normalized)
    tld = normalize_tld(tld) if tld else parsed_tld
    full = f"{label}.{tld}"
    years = _quote_years(years)

    live_prices = None
    currency = None
    available = None
    try:
        result = camoo.check_availability(label, [tld])
        mapping = _extract_availability_map(result)
        item = _find_availability_item(mapping, full, tld, label)
        if isinstance(item, dict) and item:
            live_prices, currency = _availability_price(item)
            status_raw = item.get("status")
            if isinstance(status_raw, bool):
                available = status_raw
            else:
                available = str(status_raw or "").strip().upper() in (
                    "Y", "YES", "TRUE", "1", "AVAILABLE",
                )
    except (CamooUnavailable, CamooRejected, ImproperlyConfigured) as exc:
        if check_available and isinstance(exc, (CamooUnavailable, CamooRejected)):
            raise
        if check_available and isinstance(exc, ImproperlyConfigured):
            raise DomainPricingUnavailable(
                "Domain registration is not configured on this server."
            ) from exc
        logger.info("Live domain quote unavailable for %s: %s", full, exc)

    if check_available and available is not True:
        raise DomainPricingError(f"{full} is not available for registration.")

    kind_cost = live_prices.get(kind) if live_prices else None
    renew_cost = live_prices.get("renew") if live_prices else None
    if kind_cost is None or renew_cost is None:
        row = TLDPrice.objects.filter(tld=tld).first()
        if row is None:
            try:
                ensure_prices()
            except DomainPricingUnavailable:
                row = None
            else:
                row = TLDPrice.objects.filter(tld=tld).first()
        if row is not None:
            costs = _costs_from_raw(row.raw if isinstance(row.raw, dict) else {}, row.cost_price)
            costs["register"] = row.cost_price
            if kind_cost is None:
                kind_cost = costs.get(kind, row.cost_price)
            if renew_cost is None:
                renew_cost = costs.get("renew", row.cost_price)
            currency = currency or row.currency

    if kind_cost is None:
        raise DomainPricingUnavailable(
            f"We do not have a price for .{tld} right now. Please try again shortly."
        )
    if renew_cost is None:
        renew_cost = kind_cost

    if kind == "renew":
        unit_cost = renew_cost
        total_cost = renew_cost * years
    else:
        unit_cost = kind_cost
        total_cost = kind_cost + renew_cost * (years - 1)
    amount = apply_markup(total_cost)
    return {
        "domain": full,
        "label": label,
        "tld": tld,
        "kind": kind,
        "years": years,
        "cost_price": total_cost,
        "unit_cost": unit_cost,
        "unit_amount": apply_markup(unit_cost),
        "amount": amount,
        "currency": (currency or "XAF").upper()[:3],
    }
