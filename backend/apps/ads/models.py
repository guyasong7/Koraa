"""Data model for Koraa Ads.

Money is stored in XAF with two decimal places for consistency with the
existing payments app, while every Ads amount is validated to be a whole franc
because Fapshi and XAF are zero-decimal. Wallet balances are ledger-backed:
``AdvertisingTransaction`` rows record every movement, and ``AdvertisingBudget``
tracks funds reserved for a campaign separately from unallocated wallet cash.

Meta credentials are stored only in encrypted columns on
``MetaBusinessConfiguration``; no API serializer exposes ciphertext or plaintext.
"""

from __future__ import annotations

import uuid
from decimal import Decimal

from django.conf import settings
from django.db import models
from django.utils import timezone

from . import crypto


class TimeStampedModel(models.Model):
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class MetaBusinessConfiguration(TimeStampedModel):
    """Koraa's Meta Business Portfolio / app / token configuration.

    Usually there is one active row, managed by the platform owner. Multiple
    rows are allowed so credentials can be rotated without downtime: activate a
    new row and deactivate the old one.

    Secrets (access token and app secret) are encrypted at rest and are never
    serialized. Environment variables may supply the token/page identities when
    a row leaves those fields blank (see ``resolved_*`` properties).
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=150, default="Koraa Meta Business")
    business_id = models.CharField(max_length=64, blank=True)
    business_name = models.CharField(max_length=255, blank=True)
    app_id = models.CharField(max_length=64, blank=True)
    app_secret_encrypted = models.TextField(blank=True)
    access_token_encrypted = models.TextField(blank=True)
    token_expires_at = models.DateTimeField(null=True, blank=True)

    graph_api_version = models.CharField(max_length=16, default="v27.0")

    default_page_id = models.CharField(max_length=64, blank=True)
    default_page_name = models.CharField(max_length=255, blank=True)
    default_instagram_user_id = models.CharField(max_length=64, blank=True)
    default_instagram_username = models.CharField(max_length=150, blank=True)
    default_whatsapp_identity_id = models.CharField(max_length=64, blank=True)
    default_whatsapp_phone_number = models.CharField(max_length=40, blank=True)

    is_active = models.BooleanField(default=True)
    is_token_valid = models.BooleanField(default=False)
    last_checked_at = models.DateTimeField(null=True, blank=True)
    last_error = models.TextField(blank=True)

    class Meta:
        ordering = ["-is_active", "-updated_at"]
        verbose_name = "Meta Business Configuration"
        verbose_name_plural = "Meta Business Configurations"

    def __str__(self):
        state = "active" if self.is_active else "inactive"
        return f"{self.name} ({state})"

    # ── secret accessors ────────────────────────────────────────────────
    @property
    def access_token(self) -> str:
        stored = crypto.decrypt_secret(self.access_token_encrypted) if self.access_token_encrypted else ""
        if stored:
            return stored
        # Operator convenience: an env token can back a DB row without
        # rewriting it. It is still never returned by an API.
        return str(getattr(settings, "META_ACCESS_TOKEN", "") or "").strip()

    @access_token.setter
    def access_token(self, value: str | None) -> None:
        self.access_token_encrypted = crypto.encrypt_secret(value)

    @property
    def app_secret(self) -> str:
        stored = crypto.decrypt_secret(self.app_secret_encrypted) if self.app_secret_encrypted else ""
        if stored:
            return stored
        return str(getattr(settings, "META_APP_SECRET", "") or "").strip()

    @app_secret.setter
    def app_secret(self, value: str | None) -> None:
        self.app_secret_encrypted = crypto.encrypt_secret(value)

    @property
    def has_access_token(self) -> bool:
        return bool(self.access_token)

    @property
    def token_ready(self) -> bool:
        """True when there is a token and its configured expiry has not passed."""
        if not self.has_access_token:
            return False
        if self.token_expires_at and self.token_expires_at <= timezone.now():
            return False
        return True

    @property
    def has_app_secret(self) -> bool:
        return bool(self.app_secret)

    @property
    def resolved_page_id(self) -> str:
        return self.default_page_id or str(getattr(settings, "META_PAGE_ID", "") or "").strip()

    @property
    def resolved_instagram_user_id(self) -> str:
        return self.default_instagram_user_id or str(
            getattr(settings, "META_INSTAGRAM_USER_ID", "") or ""
        ).strip()

    @property
    def resolved_whatsapp_identity_id(self) -> str:
        return self.default_whatsapp_identity_id or str(
            getattr(settings, "META_WHATSAPP_IDENTITY_ID", "") or ""
        ).strip()

    @property
    def resolved_whatsapp_phone_number(self) -> str:
        return self.default_whatsapp_phone_number or str(
            getattr(settings, "META_WHATSAPP_PHONE_NUMBER", "") or ""
        ).strip()

    def mask_for_audit(self) -> dict:
        return {
            "configuration_id": str(self.id),
            "name": self.name,
            "is_active": self.is_active,
            "is_token_valid": self.is_token_valid,
            "has_access_token": self.has_access_token,
            "has_app_secret": self.has_app_secret,
        }


class AdvertisingFxRate(TimeStampedModel):
    """Explicit FX quote used to bridge the XAF wallet and Meta ad accounts.

    ``rate`` is expressed as units of ``quote_currency`` per one unit of
    ``base_currency`` (for example 1 USD = 600 XAF). Quotes carry an expiry so
    launches never silently use a stale rate; once a campaign launches, its
    quote snapshot is frozen on the campaign and used for every spend
    reconciliation for that campaign.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    base_currency = models.CharField(max_length=3, default="USD")
    quote_currency = models.CharField(max_length=3, default="XAF")
    rate = models.DecimalField(max_digits=18, decimal_places=8)
    source = models.CharField(max_length=100, default="manual")
    fetched_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["-fetched_at", "-created_at"]
        constraints = [
            models.CheckConstraint(
                check=models.Q(rate__gt=0),
                name="ads_fx_rate_positive",
            ),
            models.CheckConstraint(
                check=~models.Q(base_currency=models.F("quote_currency")),
                name="ads_fx_rate_distinct_currencies",
            ),
        ]
        indexes = [
            models.Index(fields=["base_currency", "quote_currency", "-fetched_at"]),
        ]

    def __str__(self):
        return f"1 {self.base_currency} = {self.rate} {self.quote_currency}"


class MetaAdAccount(TimeStampedModel):
    """A Meta ad account Koraa is allowed to operate."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    configuration = models.ForeignKey(
        MetaBusinessConfiguration,
        on_delete=models.CASCADE,
        related_name="ad_accounts",
    )
    ad_account_id = models.CharField(max_length=64, unique=True)
    name = models.CharField(max_length=255, blank=True)
    currency = models.CharField(max_length=3, default="XAF")
    timezone = models.CharField(max_length=64, blank=True)
    account_status = models.CharField(max_length=64, blank=True)
    is_active = models.BooleanField(default=True)
    is_default = models.BooleanField(default=False)
    last_synced_at = models.DateTimeField(null=True, blank=True)
    metadata = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-is_default", "name", "ad_account_id"]
        constraints = [
            models.UniqueConstraint(
                fields=["is_default"],
                condition=models.Q(is_default=True),
                name="ads_single_default_meta_ad_account",
            )
        ]

    def __str__(self):
        return self.name or self.ad_account_id

    def save(self, *args, **kwargs):
        raw = (self.ad_account_id or "").strip()
        digits = raw[4:] if raw.startswith("act_") else raw
        if digits.isdigit():
            self.ad_account_id = f"act_{digits}"
        super().save(*args, **kwargs)

    @property
    def currency_offset(self) -> int:
        from .meta import currency_offset

        return currency_offset(self.currency)

    def to_meta_minor(self, amount) -> int:
        from .meta import to_minor_units

        return to_minor_units(amount, self.currency)


class AdvertisingWallet(TimeStampedModel):
    """Per-seller Ads cash wallet.

    Invariants under row locks:
    * ``balance`` is unallocated money the seller can put toward a campaign.
    * ``reserved_balance`` is the unspent part of active campaign budgets.
    * ``total_deposited``, ``total_spent``, ``total_fees`` and ``total_refunded``
      are cumulative ledger totals; a deposit is never treated as spend.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="advertising_wallet",
    )
    balance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    reserved_balance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    total_deposited = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    total_spent = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    total_fees = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    total_refunded = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    currency = models.CharField(max_length=3, default="XAF")
    last_topup_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-updated_at"]

    def __str__(self):
        return f"Ads wallet {self.user_id} — {self.balance} {self.currency}"

    @property
    def available_balance(self):
        """Unallocated funds (alias kept explicit for serializers)."""
        return self.balance

    @property
    def total_assets(self):
        return self.balance + self.reserved_balance


class AdvertisingBudget(TimeStampedModel):
    """Funds reserved for one campaign, with a hard allocation ceiling."""

    class Status(models.TextChoices):
        RESERVED = "reserved", "Reserved"
        ACTIVE = "active", "Active"
        EXHAUSTED = "exhausted", "Exhausted"
        RELEASED = "released", "Released"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    wallet = models.ForeignKey(
        AdvertisingWallet, on_delete=models.PROTECT, related_name="budgets"
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="advertising_budgets"
    )
    campaign = models.OneToOneField(
        "AdCampaign",
        on_delete=models.CASCADE,
        related_name="budget",
        null=True,
        blank=True,
    )
    allocated_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    spent_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    released_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    currency = models.CharField(max_length=3, default="XAF")
    daily_limit = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True
    )
    period_start = models.DateTimeField(null=True, blank=True)
    period_end = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.RESERVED)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Budget {self.id} — {self.allocated_amount} {self.currency}"

    @property
    def remaining_amount(self) -> Decimal:
        remaining = self.allocated_amount - self.spent_amount - self.released_amount
        return max(remaining, Decimal("0"))


class AdMedia(TimeStampedModel):
    """A seller-uploaded image or video kept for one advertising request."""

    class Kind(models.TextChoices):
        IMAGE = "image", "Image"
        VIDEO = "video", "Video"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="ad_media"
    )
    file = models.FileField(upload_to="ads/media/%Y/%m/")
    kind = models.CharField(max_length=10, choices=Kind.choices)
    original_name = models.CharField(max_length=255, blank=True)
    content_type = models.CharField(max_length=100, blank=True)
    size_bytes = models.PositiveBigIntegerField(default=0)
    width = models.PositiveIntegerField(null=True, blank=True)
    height = models.PositiveIntegerField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.kind} upload {self.original_name or self.id}"


class AdvertisingRequest(TimeStampedModel):
    """Seller's campaign brief, reviewed and launched by a Koraa operator."""

    class Status(models.TextChoices):
        PENDING_REVIEW = "pending_review", "Pending review"
        CHANGES_REQUESTED = "changes_requested", "Changes requested"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        LAUNCHED = "launched", "Launched"
        CANCELLED = "cancelled", "Cancelled"

    class DestinationType(models.TextChoices):
        PRODUCT = "product", "Product"
        STOREFRONT = "storefront", "Storefront"
        EXTERNAL_URL = "external_url", "External website"

    class IdentityMode(models.TextChoices):
        KORAA_MANAGED = "koraa_managed", "Koraa-managed advertising identity"
        SELLER_OWNED = "seller_owned", "Seller-owned Meta assets"

    class CallToAction(models.TextChoices):
        LEARN_MORE = "LEARN_MORE", "Learn more"
        SHOP_NOW = "SHOP_NOW", "Shop now"
        SIGN_UP = "SIGN_UP", "Sign up"
        CONTACT_US = "CONTACT_US", "Contact us"
        GET_OFFER = "GET_OFFER", "Get offer"
        ORDER_NOW = "ORDER_NOW", "Order now"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="advertising_requests"
    )
    status = models.CharField(
        max_length=24, choices=Status.choices, default=Status.PENDING_REVIEW, db_index=True
    )
    name = models.CharField(max_length=255)

    store = models.ForeignKey(
        "stores.Store", on_delete=models.SET_NULL, null=True, blank=True,
        related_name="advertising_requests",
    )
    product = models.ForeignKey(
        "products.Product", on_delete=models.SET_NULL, null=True, blank=True,
        related_name="advertising_requests",
    )
    destination_type = models.CharField(max_length=20, choices=DestinationType.choices)
    destination_url = models.URLField(max_length=1000)

    media = models.ForeignKey(
        AdMedia, on_delete=models.PROTECT, null=True, blank=True,
        related_name="requests",
    )
    headline = models.CharField(max_length=150)
    description = models.CharField(max_length=300, blank=True)
    primary_text = models.TextField(blank=True, max_length=1000)
    call_to_action = models.CharField(
        max_length=24, choices=CallToAction.choices, default=CallToAction.LEARN_MORE
    )

    # Audience defaults chosen for non-experts; admin can refine before launch.
    country_codes = models.JSONField(default=list, blank=True)
    age_min = models.PositiveSmallIntegerField(default=18)
    age_max = models.PositiveSmallIntegerField(default=65)
    gender = models.CharField(
        max_length=10,
        choices=[("all", "All"), ("men", "Men"), ("women", "Women")],
        default="all",
    )
    placements = models.JSONField(default=list, blank=True)

    duration_days = models.PositiveSmallIntegerField(default=7)
    start_at = models.DateTimeField(null=True, blank=True)
    daily_limit = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    ad_budget = models.DecimalField(max_digits=12, decimal_places=2)
    service_fee_percent = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("10"))
    service_fee_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    total_cost = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    currency = models.CharField(max_length=3, default="XAF")

    rights_confirmed = models.BooleanField(default=False)
    policy_confirmed = models.BooleanField(default=False)
    identity_mode = models.CharField(
        max_length=20, choices=IdentityMode.choices, default=IdentityMode.KORAA_MANAGED
    )
    seller_page_id = models.CharField(max_length=64, blank=True)
    seller_instagram_user_id = models.CharField(max_length=64, blank=True)
    seller_whatsapp_identity_id = models.CharField(max_length=64, blank=True)

    seller_note = models.TextField(blank=True, max_length=1000)
    admin_note = models.TextField(blank=True)
    idempotency_key = models.CharField(max_length=128, null=True, blank=True)
    submitted_at = models.DateTimeField(null=True, blank=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "status"]),
            models.Index(fields=["status", "-created_at"]),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "idempotency_key"],
                condition=models.Q(idempotency_key__isnull=False),
                name="ads_unique_user_request_idempotency_key",
            )
        ]

    def __str__(self):
        return f"Ad request {self.name} ({self.status})"

    @property
    def latest_approval(self):
        return self.approvals.order_by("-created_at").first()

    def resolved_page_id(self, config) -> str:
        if self.identity_mode == self.IdentityMode.SELLER_OWNED:
            return self.seller_page_id
        return config.resolved_page_id if config else ""

    def resolved_instagram_user_id(self, config) -> str:
        if self.identity_mode == self.IdentityMode.SELLER_OWNED:
            return self.seller_instagram_user_id
        return config.resolved_instagram_user_id if config else ""

    def resolved_whatsapp_identity_id(self, config) -> str:
        if self.identity_mode == self.IdentityMode.SELLER_OWNED:
            return self.seller_whatsapp_identity_id
        return config.resolved_whatsapp_identity_id if config else ""

    def resolved_whatsapp_phone_number(self, config) -> str:
        # Phone-number-only WhatsApp identities use Koraa's configured business
        # phone. A seller-owned identity must supply its own identity id so the
        # ad is never attributed to Koraa's WhatsApp profile by accident.
        if self.identity_mode == self.IdentityMode.SELLER_OWNED:
            return ""
        return config.resolved_whatsapp_phone_number if config else ""


class AdvertisingApproval(models.Model):
    """Review decision history for an advertising request."""

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        CHANGES_REQUESTED = "changes_requested", "Changes requested"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    request = models.ForeignKey(
        AdvertisingRequest, on_delete=models.CASCADE, related_name="approvals"
    )
    reviewer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="advertising_reviews",
    )
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.PENDING)
    reason = models.TextField(blank=True)
    policy_checks = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Approval {self.request_id}: {self.status}"


class AdvertisingPlacement(models.Model):
    """Selected placement snapshot for a request/campaign."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    request = models.ForeignKey(
        AdvertisingRequest, on_delete=models.CASCADE, null=True, blank=True,
        related_name="placement_rows",
    )
    campaign = models.ForeignKey(
        "AdCampaign", on_delete=models.CASCADE, null=True, blank=True,
        related_name="placement_rows",
    )
    key = models.CharField(max_length=40)
    label = models.CharField(max_length=100)
    platform = models.CharField(max_length=24)
    position = models.CharField(max_length=40)
    is_available = models.BooleanField(default=True)
    unavailable_reason = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]

    def __str__(self):
        return f"{self.key} ({self.request_id or self.campaign_id})"


class AdCampaign(TimeStampedModel):
    """Koraa wrapper around Meta Campaign / Ad Set / Creative / Ad."""

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PUBLISHING = "publishing", "Publishing"
        PAUSED = "paused", "Paused"
        ACTIVE = "active", "Active"
        PAUSED_DAILY_LIMIT = "paused_daily_limit", "Paused — daily limit"
        COMPLETED = "completed", "Completed"
        STOPPED = "stopped", "Stopped"
        FAILED = "failed", "Needs attention"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="ad_campaigns"
    )
    request = models.OneToOneField(
        AdvertisingRequest, on_delete=models.PROTECT, related_name="campaign"
    )
    store = models.ForeignKey(
        "stores.Store", on_delete=models.SET_NULL, null=True, blank=True,
        related_name="ad_campaigns",
    )
    meta_account = models.ForeignKey(
        MetaAdAccount, on_delete=models.PROTECT, null=True, blank=True,
        related_name="campaigns",
    )
    name = models.CharField(max_length=255)
    objective = models.CharField(max_length=40, default="OUTCOME_TRAFFIC")
    status = models.CharField(
        max_length=24, choices=Status.choices, default=Status.DRAFT, db_index=True
    )
    meta_campaign_id = models.CharField(max_length=64, blank=True, db_index=True)
    meta_status = models.CharField(max_length=64, blank=True)
    delivery_status = models.CharField(max_length=64, blank=True)
    pause_reason = models.CharField(max_length=64, blank=True)

    start_time = models.DateTimeField(null=True, blank=True)
    end_time = models.DateTimeField(null=True, blank=True)
    daily_limit = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    #: Date on which an operator deliberately resumed a campaign despite its
    #: daily cap having been reached, so the next report sync does not
    #: immediately auto-pause it again that same day.
    daily_limit_override_date = models.DateField(null=True, blank=True)
    currency = models.CharField(max_length=3, default="XAF")
    #: Meta ad-account currency and the immutable launch FX snapshot. Wallet
    #: accounting (currency/budget_total/spent) stays in the wallet currency;
    #: Meta budgets and insights use ``meta_currency`` and are converted with
    #: the frozen quote below.
    meta_currency = models.CharField(max_length=3, blank=True, default="")
    fx_base_currency = models.CharField(max_length=3, blank=True, default="")
    fx_quote_currency = models.CharField(max_length=3, blank=True, default="")
    fx_rate = models.DecimalField(max_digits=18, decimal_places=8, null=True, blank=True)
    fx_source = models.CharField(max_length=100, blank=True, default="")
    fx_fetched_at = models.DateTimeField(null=True, blank=True)
    fx_expires_at = models.DateTimeField(null=True, blank=True)
    meta_budget_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    meta_budget_minor = models.BigIntegerField(default=0)
    budget_total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    spent = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    impressions = models.PositiveBigIntegerField(default=0)
    reach = models.PositiveBigIntegerField(default=0)
    clicks = models.PositiveBigIntegerField(default=0)
    link_clicks = models.PositiveBigIntegerField(default=0)

    publish_attempts = models.PositiveSmallIntegerField(default=0)
    last_error = models.TextField(blank=True)
    last_synced_at = models.DateTimeField(null=True, blank=True)
    published_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "status"]),
            models.Index(fields=["status", "-created_at"]),
            models.Index(fields=["last_synced_at"]),
        ]

    def __str__(self):
        return f"{self.name} ({self.status})"

    @property
    def can_deliver(self) -> bool:
        return self.status in (
            self.Status.ACTIVE,
            self.Status.PAUSED,
            self.Status.PAUSED_DAILY_LIMIT,
        )


class AdSet(TimeStampedModel):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    campaign = models.OneToOneField(
        AdCampaign, on_delete=models.CASCADE, related_name="ad_set"
    )
    meta_ad_set_id = models.CharField(max_length=64, blank=True, db_index=True)
    name = models.CharField(max_length=255)
    optimization_goal = models.CharField(max_length=40, default="LINK_CLICKS")
    billing_event = models.CharField(max_length=40, default="IMPRESSIONS")
    destination_type = models.CharField(max_length=40, default="WEBSITE")
    lifetime_budget_minor = models.BigIntegerField(default=0)
    lifetime_budget_amount = models.DecimalField(
        max_digits=12, decimal_places=2, default=Decimal("0")
    )
    currency = models.CharField(max_length=3, default="XAF")
    targeting = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=32, default="PAUSED")
    effective_status = models.CharField(max_length=64, blank=True)
    auto_paused_for_daily_limit = models.BooleanField(default=False)
    delivery_status = models.CharField(max_length=64, blank=True)
    last_synced_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.name


class AdCreative(TimeStampedModel):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        READY = "ready", "Ready"
        CREATED = "created", "Created"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    campaign = models.OneToOneField(
        AdCampaign, on_delete=models.CASCADE, related_name="creative"
    )
    kind = models.CharField(max_length=10, choices=AdMedia.Kind.choices)
    headline = models.CharField(max_length=150)
    description = models.CharField(max_length=300, blank=True)
    primary_text = models.TextField(blank=True)
    destination_url = models.URLField(max_length=1000)
    call_to_action = models.CharField(max_length=24, default="LEARN_MORE")
    page_id = models.CharField(max_length=64, blank=True)
    instagram_user_id = models.CharField(max_length=64, blank=True)
    whatsapp_identity_id = models.CharField(max_length=64, blank=True)
    whatsapp_phone_number = models.CharField(max_length=40, blank=True)
    image_hash = models.CharField(max_length=128, blank=True)
    video_id = models.CharField(max_length=64, blank=True)
    meta_creative_id = models.CharField(max_length=64, blank=True, db_index=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    last_error = models.TextField(blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Creative for {self.campaign_id}"


class Advertisement(TimeStampedModel):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    campaign = models.OneToOneField(
        AdCampaign, on_delete=models.CASCADE, related_name="ad"
    )
    ad_set = models.ForeignKey(AdSet, on_delete=models.CASCADE, related_name="ads")
    creative = models.ForeignKey(AdCreative, on_delete=models.CASCADE, related_name="ads")
    meta_ad_id = models.CharField(max_length=64, blank=True, db_index=True)
    name = models.CharField(max_length=255)
    status = models.CharField(max_length=32, default="PAUSED")
    effective_status = models.CharField(max_length=64, blank=True)
    review_status = models.CharField(max_length=64, blank=True)
    delivery_status = models.CharField(max_length=64, blank=True)
    last_synced_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.name


class AdvertisingReport(models.Model):
    """Daily Meta insights reconciled against campaign spend."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    campaign = models.ForeignKey(
        AdCampaign, on_delete=models.CASCADE, related_name="reports"
    )
    date = models.DateField()
    impressions = models.PositiveBigIntegerField(default=0)
    reach = models.PositiveBigIntegerField(default=0)
    clicks = models.PositiveBigIntegerField(default=0)
    link_clicks = models.PositiveBigIntegerField(default=0)
    spend = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    #: Raw Meta insights spend in the ad account currency, plus the FX
    #: snapshot used to convert it into the wallet currency (``spend``).
    meta_spend = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    meta_currency = models.CharField(max_length=3, blank=True, default="")
    fx_rate = models.DecimalField(max_digits=18, decimal_places=8, null=True, blank=True)
    fx_base_currency = models.CharField(max_length=3, blank=True, default="")
    fx_quote_currency = models.CharField(max_length=3, blank=True, default="")
    #: Amount actually charged against the campaign budget (never above the
    #: reserved allocation) and any excess Meta reported above that cap.
    billable_spend = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    overage_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    currency = models.CharField(max_length=3, default="XAF")
    actions = models.JSONField(default=dict, blank=True)
    synced_at = models.DateTimeField(default=timezone.now)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-date"]
        constraints = [
            models.UniqueConstraint(
                fields=["campaign", "date"], name="ads_unique_campaign_report_date"
            )
        ]
        indexes = [models.Index(fields=["campaign", "-date"])]

    def __str__(self):
        return f"{self.campaign_id} {self.date} — {self.spend}"

    @property
    def ctr(self):
        return (self.clicks / self.impressions) if self.impressions else Decimal("0")

    @property
    def cpc(self):
        return (self.spend / self.clicks) if self.clicks else Decimal("0")


class AdvertisingTransaction(models.Model):
    """Immutable ledger entries for wallet movements and campaign charges."""

    class Kind(models.TextChoices):
        TOPUP = "topup", "Wallet top-up"
        ALLOCATION = "allocation", "Campaign budget allocation"
        SERVICE_FEE = "service_fee", "Koraa service fee"
        SPEND = "spend", "Meta ad spend"
        RELEASE = "release", "Unused budget released"
        REFUND = "refund", "Wallet refund"
        ADJUSTMENT = "adjustment", "Manual adjustment"

    class Status(models.TextChoices):
        COMPLETED = "completed", "Completed"
        PENDING = "pending", "Pending"
        FAILED = "failed", "Failed"
        UNRESOLVED = "unresolved", "Unresolved"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    wallet = models.ForeignKey(
        AdvertisingWallet, on_delete=models.PROTECT, related_name="transactions"
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="advertising_transactions"
    )
    kind = models.CharField(max_length=20, choices=Kind.choices, db_index=True)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    balance_after = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    reserved_after = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    currency = models.CharField(max_length=3, default="XAF")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.COMPLETED)
    description = models.CharField(max_length=255, blank=True)
    reference = models.CharField(max_length=120, blank=True)
    idempotency_key = models.CharField(max_length=160, unique=True, null=True, blank=True)
    request = models.ForeignKey(
        AdvertisingRequest, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="transactions",
    )
    campaign = models.ForeignKey(
        AdCampaign, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="transactions",
    )
    budget = models.ForeignKey(
        AdvertisingBudget, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="transactions",
    )
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["wallet", "-created_at"]),
            models.Index(fields=["user", "-created_at"]),
            models.Index(fields=["kind", "-created_at"]),
        ]

    def __str__(self):
        return f"{self.kind} {self.amount} {self.currency} — {self.wallet_id}"


class AdvertisingTopUp(TimeStampedModel):
    """Pending wallet top-up charged through Fapshi direct-pay."""

    class Status(models.TextChoices):
        INITIATED = "initiated", "Initiated"
        PENDING = "pending", "Pending"
        SUCCESSFUL = "successful", "Successful"
        FAILED = "failed", "Failed"
        EXPIRED = "expired", "Expired"
        UNRESOLVED = "unresolved", "Unresolved"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    wallet = models.ForeignKey(
        AdvertisingWallet, on_delete=models.PROTECT, related_name="topups"
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="advertising_topups"
    )
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, default="XAF")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.INITIATED)
    phone_masked = models.CharField(max_length=32, blank=True)
    fapshi_trans_id = models.CharField(max_length=100, blank=True, db_index=True)
    error_message = models.CharField(max_length=255, blank=True)
    idempotency_key = models.CharField(max_length=160, unique=True, null=True, blank=True)
    settled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Top-up {self.id} — {self.amount} {self.currency} ({self.status})"


class AdvertisingInvoice(models.Model):
    class Kind(models.TextChoices):
        TOPUP = "topup", "Wallet top-up receipt"
        CAMPAIGN = "campaign", "Campaign launch invoice"
        REFUND = "refund", "Wallet refund"

    class Status(models.TextChoices):
        ISSUED = "issued", "Issued"
        PAID = "paid", "Paid"
        VOID = "void", "Void"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    number = models.CharField(max_length=40, unique=True)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="advertising_invoices"
    )
    wallet = models.ForeignKey(
        AdvertisingWallet, on_delete=models.PROTECT, related_name="invoices"
    )
    kind = models.CharField(max_length=16, choices=Kind.choices)
    request = models.ForeignKey(
        AdvertisingRequest, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="invoices",
    )
    campaign = models.ForeignKey(
        AdCampaign, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="invoices",
    )
    transaction = models.ForeignKey(
        AdvertisingTransaction, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="invoices",
    )
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, default="XAF")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PAID)
    line_items = models.JSONField(default=list, blank=True)
    issued_at = models.DateTimeField(default=timezone.now)
    metadata = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-issued_at"]
        indexes = [models.Index(fields=["user", "-issued_at"])]

    def __str__(self):
        return f"{self.number} — {self.amount} {self.currency}"


class MetaIntegrationLog(models.Model):
    """Sanitized record of outbound Meta Graph API calls (no tokens/payloads)."""

    id = models.BigAutoField(primary_key=True)
    configuration = models.ForeignKey(
        MetaBusinessConfiguration, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="integration_logs",
    )
    ad_account = models.ForeignKey(
        MetaAdAccount, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="integration_logs",
    )
    campaign = models.ForeignKey(
        AdCampaign, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="integration_logs",
    )
    action = models.CharField(max_length=80)
    method = models.CharField(max_length=10)
    endpoint = models.CharField(max_length=255)
    status_code = models.PositiveSmallIntegerField(null=True, blank=True)
    ok = models.BooleanField(default=True)
    error_code = models.CharField(max_length=32, blank=True)
    error_subcode = models.CharField(max_length=32, blank=True)
    error_message = models.TextField(blank=True)
    duration_ms = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["-created_at"]), models.Index(fields=["action", "ok"])]

    def __str__(self):
        return f"{self.method} {self.endpoint} -> {self.status_code or 'ERR'}"


class AdvertisingAuditLog(models.Model):
    """Operator/seller audit trail for Ads actions."""

    id = models.BigAutoField(primary_key=True)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="advertising_audit_logs",
    )
    action = models.CharField(max_length=100, db_index=True)
    entity_type = models.CharField(max_length=50)
    entity_id = models.CharField(max_length=64)
    summary = models.CharField(max_length=255, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    ip_hash = models.CharField(max_length=64, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["-created_at"]), models.Index(fields=["entity_type", "entity_id"])]

    def __str__(self):
        return f"{self.action} {self.entity_type}:{self.entity_id}"
