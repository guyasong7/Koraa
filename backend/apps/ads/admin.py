"""Django admin registration for Koraa Ads.

Encrypted token columns are excluded from every form and display; operators
manage credentials through the protected Ads console API instead.
"""

from django.contrib import admin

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
    AdvertisingTopUp,
    AdvertisingTransaction,
    AdvertisingWallet,
    MetaAdAccount,
    MetaBusinessConfiguration,
    MetaIntegrationLog,
)


@admin.register(MetaBusinessConfiguration)
class MetaBusinessConfigurationAdmin(admin.ModelAdmin):
    list_display = ["name", "business_id", "app_id", "is_active", "is_token_valid", "last_checked_at"]
    list_filter = ["is_active", "is_token_valid"]
    search_fields = ["name", "business_id", "app_id"]
    exclude = ["access_token_encrypted", "app_secret_encrypted"]
    readonly_fields = ["id", "created_at", "updated_at", "last_checked_at", "last_error"]


@admin.register(AdvertisingFxRate)
class AdvertisingFxRateAdmin(admin.ModelAdmin):
    list_display = [
        "base_currency", "quote_currency", "rate", "source", "fetched_at",
        "expires_at", "is_active",
    ]
    list_filter = ["base_currency", "quote_currency", "is_active"]
    readonly_fields = ["id", "created_at", "updated_at"]


@admin.register(MetaAdAccount)
class MetaAdAccountAdmin(admin.ModelAdmin):
    list_display = ["name", "ad_account_id", "currency", "is_active", "is_default", "configuration"]
    list_filter = ["is_active", "is_default", "currency"]
    search_fields = ["name", "ad_account_id"]
    readonly_fields = ["id", "created_at", "updated_at", "last_synced_at"]


@admin.register(AdvertisingWallet)
class AdvertisingWalletAdmin(admin.ModelAdmin):
    list_display = ["user", "currency", "balance", "reserved_balance", "created_at"]
    search_fields = ["user__email"]
    readonly_fields = ["id", "created_at", "updated_at"]


@admin.register(AdvertisingBudget)
class AdvertisingBudgetAdmin(admin.ModelAdmin):
    list_display = ["campaign", "allocated_amount", "spent_amount", "released_amount", "status"]
    list_filter = ["status"]
    readonly_fields = ["id", "created_at", "updated_at"]


@admin.register(AdMedia)
class AdMediaAdmin(admin.ModelAdmin):
    list_display = ["user", "kind", "original_name", "size_bytes", "created_at"]
    list_filter = ["kind"]
    search_fields = ["user__email", "original_name"]
    readonly_fields = ["id", "created_at", "updated_at"]


@admin.register(AdvertisingRequest)
class AdvertisingRequestAdmin(admin.ModelAdmin):
    list_display = ["id", "user", "status", "destination_type", "headline", "total_cost", "created_at"]
    list_filter = ["status", "destination_type"]
    search_fields = ["user__email", "headline", "destination_url"]
    readonly_fields = ["id", "created_at", "updated_at"]


@admin.register(AdvertisingApproval)
class AdvertisingApprovalAdmin(admin.ModelAdmin):
    list_display = ["request", "reviewer", "status", "created_at"]
    list_filter = ["status"]
    readonly_fields = ["id", "created_at"]


@admin.register(AdvertisingPlacement)
class AdvertisingPlacementAdmin(admin.ModelAdmin):
    list_display = ["request", "campaign", "key", "platform", "position"]
    list_filter = ["platform"]
    readonly_fields = ["id", "created_at"]


@admin.register(AdCampaign)
class AdCampaignAdmin(admin.ModelAdmin):
    list_display = [
        "id", "user", "status", "meta_status", "currency", "meta_currency",
        "meta_campaign_id", "created_at",
    ]
    list_filter = ["status", "meta_status", "currency", "meta_currency"]
    search_fields = ["user__email", "meta_campaign_id", "name"]
    readonly_fields = ["id", "created_at", "updated_at"]


@admin.register(AdSet)
class AdSetAdmin(admin.ModelAdmin):
    list_display = ["campaign", "status", "effective_status", "meta_ad_set_id"]
    list_filter = ["status"]
    readonly_fields = ["id", "created_at", "updated_at"]


@admin.register(AdCreative)
class AdCreativeAdmin(admin.ModelAdmin):
    list_display = ["campaign", "meta_creative_id", "created_at"]
    readonly_fields = ["id", "created_at", "updated_at"]


@admin.register(Advertisement)
class AdvertisementAdmin(admin.ModelAdmin):
    list_display = ["campaign", "status", "effective_status", "meta_ad_id"]
    list_filter = ["status"]
    readonly_fields = ["id", "created_at", "updated_at"]


@admin.register(AdvertisingReport)
class AdvertisingReportAdmin(admin.ModelAdmin):
    list_display = [
        "campaign", "date", "spend", "meta_spend", "meta_currency", "impressions",
        "clicks", "synced_at",
    ]
    list_filter = ["date", "meta_currency"]
    readonly_fields = ["id", "created_at", "updated_at"]


@admin.register(AdvertisingTransaction)
class AdvertisingTransactionAdmin(admin.ModelAdmin):
    list_display = ["wallet", "kind", "amount", "balance_after", "created_at"]
    list_filter = ["kind"]
    search_fields = ["wallet__user__email", "description"]
    readonly_fields = ["id", "created_at"]


@admin.register(AdvertisingTopUp)
class AdvertisingTopUpAdmin(admin.ModelAdmin):
    list_display = ["id", "user", "amount", "status", "fapshi_trans_id", "created_at"]
    list_filter = ["status"]
    search_fields = ["user__email", "fapshi_trans_id"]
    readonly_fields = ["id", "created_at", "updated_at"]


@admin.register(AdvertisingInvoice)
class AdvertisingInvoiceAdmin(admin.ModelAdmin):
    list_display = ["number", "user", "kind", "amount", "currency", "issued_at"]
    list_filter = ["kind", "currency"]
    search_fields = ["number", "user__email"]
    readonly_fields = ["id", "issued_at"]


@admin.register(MetaIntegrationLog)
class MetaIntegrationLogAdmin(admin.ModelAdmin):
    list_display = ["action", "method", "endpoint", "status_code", "ok", "created_at"]
    list_filter = ["ok", "method"]
    readonly_fields = ["id", "created_at"]


@admin.register(AdvertisingAuditLog)
class AdvertisingAuditLogAdmin(admin.ModelAdmin):
    list_display = ["action", "actor", "entity_type", "entity_id", "created_at"]
    list_filter = ["action"]
    readonly_fields = ["id", "created_at"]
