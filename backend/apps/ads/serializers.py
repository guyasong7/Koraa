"""Explicit, secret-free serializers for Koraa Ads.

No serializer in this module exposes Meta access tokens, app secrets, encrypted
columns or raw provider errors. Admin-only fields are kept in separate
serializers so seller endpoints cannot accidentally include ownership or
internal Meta identifiers.
"""

from __future__ import annotations

from decimal import Decimal

from django.conf import settings
from django.utils import timezone
from rest_framework import serializers

from .models import (
    AdCampaign,
    AdCreative,
    AdMedia,
    AdSet,
    Advertisement,
    AdvertisingApproval,
    AdvertisingBudget,
    AdvertisingFxRate,
    AdvertisingInvoice,
    AdvertisingPlacement,
    AdvertisingReport,
    AdvertisingRequest,
    AdvertisingTopUp,
    AdvertisingTransaction,
    AdvertisingWallet,
    MetaAdAccount,
    MetaBusinessConfiguration,
)
from .placements import meta_configuration_status


# ── Shared summaries ────────────────────────────────────────────────────────


class UserBriefSerializer(serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    email = serializers.EmailField(read_only=True)
    full_name = serializers.CharField(read_only=True)
    phone = serializers.CharField(read_only=True)


class StoreSummarySerializer(serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    name = serializers.CharField(read_only=True)
    slug = serializers.SlugField(read_only=True)
    status = serializers.CharField(read_only=True)
    storefront_url = serializers.CharField(read_only=True)


class ProductSummarySerializer(serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    name = serializers.CharField(read_only=True)
    slug = serializers.SlugField(read_only=True)
    status = serializers.CharField(read_only=True)
    base_price = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)


class TenantStoreSerializer(serializers.Serializer):
    """Seller store option for the destination picker."""

    id = serializers.UUIDField(read_only=True)
    name = serializers.CharField(read_only=True)
    slug = serializers.SlugField(read_only=True)
    status = serializers.CharField(read_only=True)
    storefront_url = serializers.CharField(read_only=True)
    products = serializers.SerializerMethodField()

    def get_products(self, obj):
        products = getattr(obj, "ad_active_products", None)
        if products is None:
            products = obj.products.filter(status="active").order_by("name")
        return [
            {
                "id": str(product.id),
                "name": product.name,
                "slug": product.slug,
                "status": product.status,
                "base_price": str(product.base_price),
                "destination_url": f"{obj.storefront_url.rstrip('/')}/?product={product.slug}",
            }
            for product in products
        ]


class AdMediaSerializer(serializers.ModelSerializer):
    preview_url = serializers.SerializerMethodField()

    class Meta:
        model = AdMedia
        fields = [
            "id",
            "kind",
            "original_name",
            "content_type",
            "size_bytes",
            "width",
            "height",
            "preview_url",
            "created_at",
        ]
        read_only_fields = fields

    def get_preview_url(self, obj):
        path = f"/api/v1/ads/media/{obj.id}/file/"
        request = self.context.get("request")
        if request is not None:
            return request.build_absolute_uri(path)
        return path


class PlacementSnapshotSerializer(serializers.ModelSerializer):
    class Meta:
        model = AdvertisingPlacement
        fields = [
            "id",
            "key",
            "label",
            "platform",
            "position",
            "is_available",
            "unavailable_reason",
            "created_at",
        ]
        read_only_fields = fields


class ApprovalSerializer(serializers.ModelSerializer):
    reviewer = serializers.SerializerMethodField()

    class Meta:
        model = AdvertisingApproval
        fields = [
            "id",
            "status",
            "reason",
            "reviewer",
            "policy_checks",
            "created_at",
            "decided_at",
        ]
        read_only_fields = fields

    def get_reviewer(self, obj):
        show = self.context.get("show_reviewer", False)
        if not show or obj.reviewer is None:
            return None
        return {
            "id": str(obj.reviewer_id),
            "full_name": obj.reviewer.full_name,
        }


# ── Requests ────────────────────────────────────────────────────────────────


class SellerRequestSerializer(serializers.ModelSerializer):
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    store = StoreSummarySerializer(read_only=True)
    product = ProductSummarySerializer(read_only=True)
    media = AdMediaSerializer(read_only=True)
    placement_rows = PlacementSnapshotSerializer(many=True, read_only=True)
    latest_approval = serializers.SerializerMethodField()
    campaign_summary = serializers.SerializerMethodField()
    can_cancel = serializers.SerializerMethodField()

    class Meta:
        model = AdvertisingRequest
        fields = [
            "id",
            "name",
            "status",
            "status_display",
            "destination_type",
            "destination_url",
            "store",
            "product",
            "media",
            "headline",
            "description",
            "primary_text",
            "call_to_action",
            "country_codes",
            "age_min",
            "age_max",
            "gender",
            "placements",
            "placement_rows",
            "duration_days",
            "start_at",
            "daily_limit",
            "ad_budget",
            "service_fee_percent",
            "service_fee_amount",
            "total_cost",
            "currency",
            "rights_confirmed",
            "policy_confirmed",
            "identity_mode",
            "seller_note",
            "admin_note",
            "latest_approval",
            "campaign_summary",
            "can_cancel",
            "submitted_at",
            "reviewed_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def get_latest_approval(self, obj):
        approval = obj.approvals.order_by("-created_at").first()
        if approval is None:
            return None
        return ApprovalSerializer(approval, context=self.context).data

    def get_campaign_summary(self, obj):
        campaign = getattr(obj, "campaign", None)
        if campaign is None:
            return None
        return {
            "id": str(campaign.id),
            "status": campaign.status,
            "status_display": campaign.get_status_display(),
            "delivery_status": campaign.delivery_status,
            "created_at": campaign.created_at,
            "published_at": campaign.published_at,
        }

    def get_can_cancel(self, obj):
        return obj.status in (
            AdvertisingRequest.Status.PENDING_REVIEW,
            AdvertisingRequest.Status.CHANGES_REQUESTED,
            AdvertisingRequest.Status.APPROVED,
        )


class AdminRequestSerializer(SellerRequestSerializer):
    user = UserBriefSerializer(read_only=True)
    seller_page_id = serializers.CharField(read_only=True)
    seller_instagram_user_id = serializers.CharField(read_only=True)
    seller_whatsapp_identity_id = serializers.CharField(read_only=True)
    wallet_summary = serializers.SerializerMethodField()
    can_launch = serializers.SerializerMethodField()

    class Meta(SellerRequestSerializer.Meta):
        fields = SellerRequestSerializer.Meta.fields + [
            "user",
            "seller_page_id",
            "seller_instagram_user_id",
            "seller_whatsapp_identity_id",
            "wallet_summary",
            "can_launch",
        ]
        read_only_fields = fields

    def get_wallet_summary(self, obj):
        wallet = getattr(obj.user, "advertising_wallet", None)
        if wallet is None:
            return None
        return WalletSerializer(wallet).data

    def get_can_launch(self, obj):
        return (
            obj.status == AdvertisingRequest.Status.APPROVED
            and not hasattr(obj, "campaign")
        )

    def get_latest_approval(self, obj):
        approval = obj.approvals.order_by("-created_at").first()
        if approval is None:
            return None
        ctx = {**self.context, "show_reviewer": True}
        return ApprovalSerializer(approval, context=ctx).data


# ── Campaign hierarchy ──────────────────────────────────────────────────────


class AdvertisingBudgetSerializer(serializers.ModelSerializer):
    remaining_amount = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        model = AdvertisingBudget
        fields = [
            "id",
            "allocated_amount",
            "spent_amount",
            "released_amount",
            "remaining_amount",
            "daily_limit",
            "currency",
            "period_start",
            "period_end",
            "status",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class AdSetSellerSerializer(serializers.ModelSerializer):
    class Meta:
        model = AdSet
        fields = [
            "id",
            "name",
            "optimization_goal",
            "billing_event",
            "destination_type",
            "lifetime_budget_amount",
            "currency",
            "targeting",
            "status",
            "effective_status",
            "auto_paused_for_daily_limit",
            "delivery_status",
            "last_synced_at",
            "created_at",
        ]
        read_only_fields = fields


class AdSetAdminSerializer(AdSetSellerSerializer):
    class Meta(AdSetSellerSerializer.Meta):
        fields = AdSetSellerSerializer.Meta.fields + [
            "meta_ad_set_id",
            "lifetime_budget_minor",
        ]
        read_only_fields = fields


class AdCreativeSellerSerializer(serializers.ModelSerializer):
    class Meta:
        model = AdCreative
        fields = [
            "id",
            "kind",
            "headline",
            "description",
            "primary_text",
            "destination_url",
            "call_to_action",
            "status",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class AdCreativeAdminSerializer(AdCreativeSellerSerializer):
    class Meta(AdCreativeSellerSerializer.Meta):
        fields = AdCreativeSellerSerializer.Meta.fields + [
            "page_id",
            "instagram_user_id",
            "whatsapp_identity_id",
            "image_hash",
            "video_id",
            "meta_creative_id",
            "last_error",
        ]
        read_only_fields = fields


class AdvertisementSellerSerializer(serializers.ModelSerializer):
    class Meta:
        model = Advertisement
        fields = [
            "id",
            "name",
            "status",
            "effective_status",
            "review_status",
            "delivery_status",
            "last_synced_at",
            "created_at",
        ]
        read_only_fields = fields


class AdvertisementAdminSerializer(AdvertisementSellerSerializer):
    class Meta(AdvertisementSellerSerializer.Meta):
        fields = AdvertisementSellerSerializer.Meta.fields + ["meta_ad_id"]
        read_only_fields = fields


class AdvertisingReportSerializer(serializers.ModelSerializer):
    ctr = serializers.FloatField(read_only=True)
    cpc = serializers.FloatField(read_only=True)

    class Meta:
        model = AdvertisingReport
        fields = [
            "date",
            "impressions",
            "reach",
            "clicks",
            "link_clicks",
            "spend",
            "meta_spend",
            "meta_currency",
            "fx_rate",
            "fx_base_currency",
            "fx_quote_currency",
            "billable_spend",
            "overage_amount",
            "currency",
            "ctr",
            "cpc",
            "synced_at",
        ]
        read_only_fields = fields


class SellerCampaignSerializer(serializers.ModelSerializer):
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    budget = AdvertisingBudgetSerializer(read_only=True)
    ad_set = AdSetSellerSerializer(read_only=True)
    creative = AdCreativeSellerSerializer(read_only=True)
    ad = AdvertisementSellerSerializer(read_only=True)
    remaining_budget = serializers.SerializerMethodField()
    ctr = serializers.SerializerMethodField()
    cpc = serializers.SerializerMethodField()
    can_pause = serializers.SerializerMethodField()
    can_resume = serializers.SerializerMethodField()

    class Meta:
        model = AdCampaign
        fields = [
            "id",
            "name",
            "objective",
            "status",
            "status_display",
            "meta_status",
            "delivery_status",
            "pause_reason",
            "start_time",
            "end_time",
            "daily_limit",
            "currency",
            "meta_currency",
            "fx_base_currency",
            "fx_quote_currency",
            "fx_rate",
            "fx_source",
            "fx_fetched_at",
            "fx_expires_at",
            "meta_budget_amount",
            "meta_budget_minor",
            "budget_total",
            "spent",
            "remaining_budget",
            "impressions",
            "reach",
            "clicks",
            "link_clicks",
            "ctr",
            "cpc",
            "budget",
            "ad_set",
            "creative",
            "ad",
            "can_pause",
            "can_resume",
            "last_error",
            "published_at",
            "completed_at",
            "last_synced_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def get_remaining_budget(self, obj):
        budget = getattr(obj, "budget", None)
        if budget is None:
            return float(obj.budget_total)
        return float(budget.remaining_amount)

    def get_ctr(self, obj):
        if not obj.impressions:
            return 0.0
        return round(float(obj.clicks) / float(obj.impressions), 6)

    def get_cpc(self, obj):
        if not obj.clicks:
            return 0.0
        return round(float(obj.spent) / float(obj.clicks), 2)

    def get_can_pause(self, obj):
        return obj.status in (
            AdCampaign.Status.ACTIVE,
            AdCampaign.Status.PAUSED_DAILY_LIMIT,
        )

    def get_can_resume(self, obj):
        return (
            obj.status == AdCampaign.Status.PAUSED
            and obj.pause_reason == "seller"
        )

class AdminCampaignSerializer(serializers.ModelSerializer):
    user = UserBriefSerializer(read_only=True)
    request_id = serializers.UUIDField(read_only=True)
    store = StoreSummarySerializer(read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    budget = AdvertisingBudgetSerializer(read_only=True)
    ad_set = AdSetAdminSerializer(read_only=True)
    creative = AdCreativeAdminSerializer(read_only=True)
    ad = AdvertisementAdminSerializer(read_only=True)
    remaining_budget = serializers.SerializerMethodField()
    ctr = serializers.SerializerMethodField()
    cpc = serializers.SerializerMethodField()
    report_count = serializers.SerializerMethodField()
    can_retry_publish = serializers.SerializerMethodField()

    class Meta:
        model = AdCampaign
        fields = [
            "id",
            "name",
            "objective",
            "status",
            "status_display",
            "meta_status",
            "delivery_status",
            "pause_reason",
            "start_time",
            "end_time",
            "daily_limit",
            "daily_limit_override_date",
            "currency",
            "meta_currency",
            "fx_base_currency",
            "fx_quote_currency",
            "fx_rate",
            "fx_source",
            "fx_fetched_at",
            "fx_expires_at",
            "meta_budget_amount",
            "meta_budget_minor",
            "budget_total",
            "spent",
            "remaining_budget",
            "impressions",
            "reach",
            "clicks",
            "link_clicks",
            "ctr",
            "cpc",
            "publish_attempts",
            "last_error",
            "published_at",
            "completed_at",
            "last_synced_at",
            "created_at",
            "updated_at",
            "user",
            "request_id",
            "store",
            "meta_account",
            "meta_campaign_id",
            "budget",
            "ad_set",
            "creative",
            "ad",
            "report_count",
            "can_retry_publish",
        ]
        read_only_fields = fields

    def get_remaining_budget(self, obj):
        budget = getattr(obj, "budget", None)
        if budget is None:
            return float(obj.budget_total)
        return float(budget.remaining_amount)

    def get_ctr(self, obj):
        if not obj.impressions:
            return 0.0
        return round(float(obj.clicks) / float(obj.impressions), 6)

    def get_cpc(self, obj):
        if not obj.clicks:
            return 0.0
        return round(float(obj.spent) / float(obj.clicks), 2)

    def get_report_count(self, obj):
        return obj.reports.count()

    def get_can_retry_publish(self, obj):
        return obj.status in (
            AdCampaign.Status.FAILED,
            AdCampaign.Status.PUBLISHING,
        )


# ── Wallet / finance ────────────────────────────────────────────────────────


class WalletSerializer(serializers.ModelSerializer):
    available_balance = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    total_assets = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        model = AdvertisingWallet
        fields = [
            "id",
            "balance",
            "reserved_balance",
            "available_balance",
            "total_assets",
            "total_deposited",
            "total_spent",
            "total_fees",
            "total_refunded",
            "currency",
            "last_topup_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class AdminWalletSerializer(WalletSerializer):
    """Admin wallet row with seller ownership for the operator console."""

    user = UserBriefSerializer(read_only=True)

    class Meta(WalletSerializer.Meta):
        fields = WalletSerializer.Meta.fields + ["user"]
        read_only_fields = fields


class AdvertisingTransactionSerializer(serializers.ModelSerializer):
    kind_display = serializers.CharField(source="get_kind_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = AdvertisingTransaction
        fields = [
            "id",
            "kind",
            "kind_display",
            "amount",
            "balance_after",
            "reserved_after",
            "currency",
            "status",
            "status_display",
            "description",
            "reference",
            "request",
            "campaign",
            "created_at",
        ]
        read_only_fields = fields


class AdminAdvertisingTransactionSerializer(AdvertisingTransactionSerializer):
    user = UserBriefSerializer(read_only=True)
    wallet = serializers.UUIDField(read_only=True)

    class Meta(AdvertisingTransactionSerializer.Meta):
        fields = AdvertisingTransactionSerializer.Meta.fields + [
            "user",
            "wallet",
            "budget",
            "idempotency_key",
            "metadata",
        ]
        read_only_fields = fields


class AdvertisingInvoiceSerializer(serializers.ModelSerializer):
    kind_display = serializers.CharField(source="get_kind_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = AdvertisingInvoice
        fields = [
            "id",
            "number",
            "kind",
            "kind_display",
            "amount",
            "currency",
            "status",
            "status_display",
            "line_items",
            "request",
            "campaign",
            "issued_at",
        ]
        read_only_fields = fields


class AdminAdvertisingInvoiceSerializer(AdvertisingInvoiceSerializer):
    user = UserBriefSerializer(read_only=True)

    class Meta(AdvertisingInvoiceSerializer.Meta):
        fields = AdvertisingInvoiceSerializer.Meta.fields + [
            "user",
            "wallet",
            "transaction",
            "metadata",
        ]
        read_only_fields = fields


class AdvertisingTopUpSerializer(serializers.ModelSerializer):
    status_display = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = AdvertisingTopUp
        fields = [
            "id",
            "amount",
            "currency",
            "status",
            "status_display",
            "phone_masked",
            "error_message",
            "created_at",
            "settled_at",
        ]
        read_only_fields = fields


# ── Meta configuration ──────────────────────────────────────────────────────


class AdvertisingFxRateSerializer(serializers.ModelSerializer):
    is_expired = serializers.SerializerMethodField()
    is_valid = serializers.SerializerMethodField()

    class Meta:
        model = AdvertisingFxRate
        fields = [
            "id",
            "base_currency",
            "quote_currency",
            "rate",
            "source",
            "fetched_at",
            "expires_at",
            "is_active",
            "is_expired",
            "is_valid",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def get_is_expired(self, obj):
        return bool(obj.expires_at and obj.expires_at <= timezone.now())

    def get_is_valid(self, obj):
        return bool(obj.is_active and obj.expires_at and obj.expires_at > timezone.now())


class AdvertisingFxRateCreateSerializer(serializers.Serializer):
    base_currency = serializers.CharField(max_length=3, required=False, default="USD")
    quote_currency = serializers.CharField(max_length=3, required=False, default="XAF")
    rate = serializers.DecimalField(
        max_digits=18, decimal_places=8, min_value=Decimal("0.00000001")
    )
    source = serializers.CharField(
        max_length=100, required=False, allow_blank=True, default="manual"
    )
    expires_at = serializers.DateTimeField()
    fetched_at = serializers.DateTimeField(required=False)

    def _currency(self, value):
        code = str(value or "").strip().upper()
        if len(code) != 3 or not code.isalpha():
            raise serializers.ValidationError("Enter a valid 3-letter currency code.")
        return code

    def validate_base_currency(self, value):
        return self._currency(value)

    def validate_quote_currency(self, value):
        return self._currency(value)

    def validate(self, attrs):
        base = attrs.get("base_currency") or "USD"
        quote_currency = attrs.get("quote_currency") or "XAF"
        if base == quote_currency:
            raise serializers.ValidationError("Base and quote currencies must differ.")
        expires_at = attrs.get("expires_at")
        if expires_at is not None and expires_at <= timezone.now():
            raise serializers.ValidationError(
                {"expires_at": "The FX quote expiry must be in the future."}
            )
        return attrs


class MetaAdAccountSerializer(serializers.ModelSerializer):
    class Meta:
        model = MetaAdAccount
        fields = [
            "id",
            "configuration",
            "ad_account_id",
            "name",
            "currency",
            "timezone",
            "account_status",
            "is_active",
            "is_default",
            "last_synced_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class MetaBusinessConfigurationSerializer(serializers.ModelSerializer):
    has_access_token = serializers.BooleanField(read_only=True)
    has_app_secret = serializers.BooleanField(read_only=True)
    resolved_page_id = serializers.CharField(read_only=True)
    resolved_instagram_user_id = serializers.CharField(read_only=True)
    resolved_whatsapp_identity_id = serializers.CharField(read_only=True)
    resolved_whatsapp_phone_number = serializers.CharField(read_only=True)
    effective_status = serializers.SerializerMethodField()
    token_ready = serializers.BooleanField(read_only=True)

    class Meta:
        model = MetaBusinessConfiguration
        fields = [
            "id",
            "name",
            "business_id",
            "business_name",
            "app_id",
            "graph_api_version",
            "default_page_id",
            "default_page_name",
            "default_instagram_user_id",
            "default_instagram_username",
            "default_whatsapp_identity_id",
            "default_whatsapp_phone_number",
            "is_active",
            "is_token_valid",
            "has_access_token",
            "has_app_secret",
            "token_ready",
            "token_expires_at",
            "last_checked_at",
            "last_error",
            "resolved_page_id",
            "resolved_instagram_user_id",
            "resolved_whatsapp_identity_id",
            "resolved_whatsapp_phone_number",
            "effective_status",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def get_effective_status(self, obj):
        return meta_configuration_status(obj)


from .models import MetaIntegrationLog  # noqa: E402


class MetaIntegrationLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = MetaIntegrationLog
        fields = [
            "id",
            "configuration",
            "ad_account",
            "campaign",
            "action",
            "method",
            "endpoint",
            "status_code",
            "ok",
            "error_code",
            "error_subcode",
            "error_message",
            "duration_ms",
            "created_at",
        ]
        read_only_fields = fields


from .models import AdvertisingAuditLog  # noqa: E402


class AdvertisingAuditLogSerializer(serializers.ModelSerializer):
    actor_email = serializers.SerializerMethodField()

    class Meta:
        model = AdvertisingAuditLog
        fields = [
            "id",
            "actor",
            "actor_email",
            "action",
            "entity_type",
            "entity_id",
            "summary",
            "metadata",
            "created_at",
        ]
        read_only_fields = fields

    def get_actor_email(self, obj):
        return obj.actor.email if obj.actor_id and obj.actor else None


# ── Input serializers ───────────────────────────────────────────────────────


class AdMediaUploadSerializer(serializers.Serializer):
    file = serializers.FileField()

    def validate_file(self, value):
        limit_attr = getattr(settings, "ADS_MAX_VIDEO_MB", 100)
        if value.size > limit_attr * 1024 * 1024:
            raise serializers.ValidationError(
                f"File is too large. The maximum upload size is {limit_attr} MB."
            )
        if value.size == 0:
            raise serializers.ValidationError("The uploaded file is empty.")
        return value


class RequestCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=255, required=False, allow_blank=True)
    destination_type = serializers.ChoiceField(choices=AdvertisingRequest.DestinationType.choices)
    store_id = serializers.UUIDField(required=False, allow_null=True)
    product_id = serializers.UUIDField(required=False, allow_null=True)
    destination_url = serializers.CharField(max_length=1000, required=False, allow_blank=True)
    media_id = serializers.UUIDField()
    headline = serializers.CharField(max_length=150)
    description = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")
    primary_text = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")
    call_to_action = serializers.ChoiceField(
        choices=AdvertisingRequest.CallToAction.choices,
        required=False,
        default=AdvertisingRequest.CallToAction.LEARN_MORE,
    )
    country_codes = serializers.ListField(
        child=serializers.CharField(max_length=2), required=False, min_length=1, max_length=10
    )
    age_min = serializers.IntegerField(min_value=18, max_value=65, required=False, default=18)
    age_max = serializers.IntegerField(min_value=18, max_value=65, required=False, default=65)
    gender = serializers.ChoiceField(choices=["all", "men", "women"], required=False, default="all")
    placements = serializers.ListField(
        child=serializers.CharField(max_length=40), required=False, allow_empty=True
    )
    duration_days = serializers.IntegerField(min_value=1, max_value=90, required=False, default=7)
    start_at = serializers.DateTimeField(required=False, allow_null=True)
    daily_limit = serializers.DecimalField(
        max_digits=12, decimal_places=2, required=False, allow_null=True
    )
    ad_budget = serializers.DecimalField(max_digits=12, decimal_places=2)
    rights_confirmed = serializers.BooleanField()
    policy_confirmed = serializers.BooleanField()
    identity_mode = serializers.ChoiceField(
        choices=AdvertisingRequest.IdentityMode.choices,
        required=False,
        default=AdvertisingRequest.IdentityMode.KORAA_MANAGED,
    )
    seller_page_id = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")
    seller_instagram_user_id = serializers.CharField(
        max_length=64, required=False, allow_blank=True, default=""
    )
    seller_whatsapp_identity_id = serializers.CharField(
        max_length=64, required=False, allow_blank=True, default=""
    )
    seller_note = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True)

    def validate_headline(self, value):
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("Headline is required.")
        return cleaned

    def validate(self, attrs):
        if attrs.get("age_min", 18) > attrs.get("age_max", 65):
            raise serializers.ValidationError("Minimum age cannot exceed maximum age.")
        if not attrs.get("rights_confirmed"):
            raise serializers.ValidationError(
                "Confirm that you own or have permission to use the advertised product, brand, media and destination."
            )
        if not attrs.get("policy_confirmed"):
            raise serializers.ValidationError(
                "Confirm that the ad does not promote prohibited or misleading content."
            )
        return attrs


class RequestUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=255, required=False)
    headline = serializers.CharField(max_length=150, required=False)
    description = serializers.CharField(max_length=300, required=False, allow_blank=True)
    primary_text = serializers.CharField(max_length=1000, required=False, allow_blank=True)
    call_to_action = serializers.ChoiceField(
        choices=AdvertisingRequest.CallToAction.choices, required=False
    )
    country_codes = serializers.ListField(
        child=serializers.CharField(max_length=2), required=False, allow_empty=False
    )
    age_min = serializers.IntegerField(min_value=18, max_value=65, required=False)
    age_max = serializers.IntegerField(min_value=18, max_value=65, required=False)
    gender = serializers.ChoiceField(choices=["all", "men", "women"], required=False)
    placements = serializers.ListField(
        child=serializers.CharField(max_length=40), required=False, allow_empty=False
    )
    duration_days = serializers.IntegerField(min_value=1, max_value=90, required=False)
    start_at = serializers.DateTimeField(required=False, allow_null=True)
    daily_limit = serializers.DecimalField(
        max_digits=12, decimal_places=2, required=False, allow_null=True
    )
    ad_budget = serializers.DecimalField(max_digits=12, decimal_places=2, required=False)
    destination_url = serializers.CharField(max_length=1000, required=False)
    identity_mode = serializers.ChoiceField(
        choices=AdvertisingRequest.IdentityMode.choices, required=False
    )
    seller_page_id = serializers.CharField(max_length=64, required=False, allow_blank=True)
    seller_instagram_user_id = serializers.CharField(
        max_length=64, required=False, allow_blank=True
    )
    seller_whatsapp_identity_id = serializers.CharField(
        max_length=64, required=False, allow_blank=True
    )
    seller_note = serializers.CharField(max_length=1000, required=False, allow_blank=True)
    admin_note = serializers.CharField(max_length=2000, required=False, allow_blank=True)

    def validate_headline(self, value):
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("Headline cannot be blank.")
        return cleaned


class DecisionSerializer(serializers.Serializer):
    decision = serializers.ChoiceField(
        choices=["approve", "approved", "reject", "rejected", "request_changes", "changes_requested"]
    )
    reason = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")


class LaunchSerializer(serializers.Serializer):
    confirm = serializers.BooleanField(default=False)


class CampaignSettingsSerializer(serializers.Serializer):
    daily_limit = serializers.DecimalField(
        max_digits=12, decimal_places=2, required=False, allow_null=True
    )


class ResumeSerializer(serializers.Serializer):
    override_daily_limit = serializers.BooleanField(default=False)


class RefundSerializer(serializers.Serializer):
    amount = serializers.DecimalField(max_digits=12, decimal_places=2)
    phone = serializers.CharField(max_length=30)
    reason = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")


class TopUpSerializer(serializers.Serializer):
    amount = serializers.DecimalField(max_digits=12, decimal_places=2)
    phone = serializers.CharField(max_length=30, required=False, allow_blank=True)
    phone_number = serializers.CharField(max_length=30, required=False, allow_blank=True)

    def validate(self, attrs):
        phone = (attrs.get("phone") or attrs.get("phone_number") or "").strip()
        if not phone:
            raise serializers.ValidationError({"phone": "Mobile Money number is required."})
        attrs["phone"] = phone
        return attrs


class MetaConfigUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    business_id = serializers.CharField(max_length=64, required=False, allow_blank=True)
    business_name = serializers.CharField(max_length=255, required=False, allow_blank=True)
    app_id = serializers.CharField(max_length=64, required=False, allow_blank=True)
    access_token = serializers.CharField(
        max_length=2000, required=False, allow_blank=True, write_only=True
    )
    app_secret = serializers.CharField(
        max_length=500, required=False, allow_blank=True, write_only=True
    )
    token_expires_at = serializers.DateTimeField(required=False, allow_null=True)
    graph_api_version = serializers.CharField(max_length=16, required=False)
    default_page_id = serializers.CharField(max_length=64, required=False, allow_blank=True)
    default_page_name = serializers.CharField(max_length=255, required=False, allow_blank=True)
    default_instagram_user_id = serializers.CharField(
        max_length=64, required=False, allow_blank=True
    )
    default_instagram_username = serializers.CharField(
        max_length=150, required=False, allow_blank=True
    )
    default_whatsapp_identity_id = serializers.CharField(
        max_length=64, required=False, allow_blank=True
    )
    default_whatsapp_phone_number = serializers.CharField(
        max_length=40, required=False, allow_blank=True
    )
    is_active = serializers.BooleanField(required=False)

    def validate_graph_api_version(self, value):
        import re

        cleaned = (value or "").strip()
        if not re.match(r"^v\d+\.\d+$", cleaned):
            raise serializers.ValidationError(
                "Use a Graph API version such as v27.0."
            )
        return cleaned

    def validate_default_page_id(self, value):
        return _numeric_id(value, "Page ID")

    def validate_default_instagram_user_id(self, value):
        return _numeric_id(value, "Instagram user ID")

    def validate_default_whatsapp_identity_id(self, value):
        return _numeric_id(value, "WhatsApp identity ID")


def _numeric_id(value: str, label: str) -> str:
    cleaned = (value or "").strip()
    if cleaned and not cleaned.isdigit():
        raise serializers.ValidationError(f"{label} must contain digits only.")
    return cleaned
