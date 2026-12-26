"""Explicit FX quotes between the Koraa Ads wallet and Meta ad accounts.

Meta ad accounts settle in their own currency (production accounts are USD)
while sellers fund their Koraa Ads wallet in XAF through Fapshi. Every launch
therefore looks up an unexpired, operator-configured quote, freezes it on the
campaign, and uses that same snapshot for the campaign's full lifetime.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal, InvalidOperation, ROUND_DOWN

from django.utils import timezone


class FxError(Exception):
    """No usable FX quote exists for the requested currency pair."""


@dataclass(frozen=True)
class FxQuote:
    base_currency: str
    quote_currency: str
    rate: Decimal
    source: str
    fetched_at: datetime | None
    expires_at: datetime | None
    is_identity: bool = False

    def convert(self, amount, from_currency: str, to_currency: str) -> Decimal:
        """Convert between the quote's two currencies without rounding."""
        from_c = (from_currency or "").upper()
        to_c = (to_currency or "").upper()
        try:
            value = Decimal(str(amount))
        except (InvalidOperation, TypeError, ValueError) as exc:
            raise FxError("Invalid monetary amount for FX conversion.") from exc
        if from_c == to_c:
            return value
        if self.is_identity:
            raise FxError("An identity FX quote cannot convert between currencies.")
        if from_c == self.base_currency and to_c == self.quote_currency:
            return value * self.rate
        if from_c == self.quote_currency and to_c == self.base_currency:
            return value / self.rate
        raise FxError(
            f"The FX quote for {self.base_currency}/{self.quote_currency} cannot convert "
            f"{from_c} to {to_c}."
        )


def normalize_currency(code: str | None) -> str:
    value = str(code or "").strip().upper()
    if len(value) != 3 or not value.isalpha():
        raise FxError("A valid 3-letter currency code is required.")
    return value


def meta_amount_quantum(currency: str) -> Decimal:
    from .meta import currency_offset

    # Meta's offset 1 currencies are whole units; offset 100 currencies have
    # two decimal places (e.g. USD cents).
    return Decimal("1") if currency_offset(currency) == 1 else Decimal("0.01")


def wallet_amount_quantum(currency: str) -> Decimal:
    # XAF is a zero-decimal currency for Fapshi and the Koraa wallet.
    if normalize_currency(currency) in {"XAF", "XOF", "JPY", "KRW", "CLP", "VND"}:
        return Decimal("1")
    return Decimal("0.01")


def identity_quote(currency: str) -> FxQuote:
    code = normalize_currency(currency)
    return FxQuote(
        base_currency=code,
        quote_currency=code,
        rate=Decimal("1"),
        source="identity",
        fetched_at=timezone.now(),
        expires_at=None,
        is_identity=True,
    )


def get_fx_quote(from_currency: str, to_currency: str, *, at=None) -> FxQuote:
    """Return the latest unexpired configured quote covering the pair."""
    from .models import AdvertisingFxRate

    from_c = normalize_currency(from_currency)
    to_c = normalize_currency(to_currency)
    if from_c == to_c:
        return identity_quote(from_c)

    now = at or timezone.now()
    queryset = AdvertisingFxRate.objects.filter(
        is_active=True,
        expires_at__gt=now,
    ).filter(
        models_q_pair(from_c, to_c)
    ).order_by("-fetched_at", "-created_at")
    row = queryset.first()
    if row is None:
        raise FxError(
            f"No valid FX rate is configured for {from_c}/{to_c}. "
            "Koraa support must set an unexpired exchange rate before publishing."
        )
    return FxQuote(
        base_currency=row.base_currency,
        quote_currency=row.quote_currency,
        rate=row.rate,
        source=row.source,
        fetched_at=row.fetched_at,
        expires_at=row.expires_at,
    )


def models_q_pair(first: str, second: str):
    from django.db.models import Q

    return (
        Q(base_currency=first, quote_currency=second)
        | Q(base_currency=second, quote_currency=first)
    )


def quote_from_snapshot(campaign) -> FxQuote:
    """Reconstruct the immutable launch quote stored on a campaign."""
    wallet_currency = normalize_currency(campaign.currency)
    meta_currency = normalize_currency(campaign.meta_currency or campaign.currency)
    if wallet_currency == meta_currency:
        return FxQuote(
            base_currency=wallet_currency,
            quote_currency=wallet_currency,
            rate=Decimal("1"),
            source=campaign.fx_source or "identity",
            fetched_at=campaign.fx_fetched_at,
            expires_at=None,
            is_identity=True,
        )
    if not campaign.fx_rate or not campaign.fx_base_currency or not campaign.fx_quote_currency:
        raise FxError(
            "This campaign is missing its launch FX snapshot. Contact Koraa support."
        )
    return FxQuote(
        base_currency=normalize_currency(campaign.fx_base_currency),
        quote_currency=normalize_currency(campaign.fx_quote_currency),
        rate=Decimal(campaign.fx_rate),
        source=campaign.fx_source or "snapshot",
        fetched_at=campaign.fx_fetched_at,
        expires_at=campaign.fx_expires_at,
    )


def convert_budget_to_meta(amount, wallet_currency: str, meta_currency: str, quote: FxQuote) -> tuple[Decimal, int]:
    """Convert a wallet budget into Meta currency, rounding DOWN to minor units."""
    wallet_c = normalize_currency(wallet_currency)
    meta_c = normalize_currency(meta_currency)
    raw = quote.convert(amount, wallet_c, meta_c)
    quantum = meta_amount_quantum(meta_c)
    amount_meta = raw.quantize(quantum, rounding=ROUND_DOWN)
    if amount_meta <= 0:
        raise FxError("The ad budget is too small to convert into the Meta account currency.")
    from .meta import to_minor_units

    minor = to_minor_units(amount_meta, meta_c)
    if minor <= 0:
        raise FxError("The ad budget is too small to convert into the Meta account currency.")
    return amount_meta, minor


def convert_spend_to_wallet(amount_meta, wallet_currency: str, meta_currency: str, quote: FxQuote) -> Decimal:
    """Convert Meta insights spend back to wallet currency.

    Rounding DOWN ensures a seller is never charged more wallet cash than the
    converted Meta spend actually reported. The budget cap remains the final
    hard bound.
    """
    meta_c = normalize_currency(meta_currency)
    wallet_c = normalize_currency(wallet_currency)
    raw = quote.convert(amount_meta, meta_c, wallet_c)
    if raw <= 0:
        return Decimal("0")
    if meta_c == wallet_c:
        # Preserve same-currency Meta precision (for example partial XAF
        # insights from test fixtures or currency changes) without applying
        # cross-currency floor rounding.
        return raw.quantize(Decimal("0.01"), rounding=ROUND_DOWN)
    return raw.quantize(wallet_amount_quantum(wallet_c), rounding=ROUND_DOWN)
