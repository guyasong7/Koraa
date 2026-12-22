"""Domain reselling admin."""

from django.contrib import admin

from .models import (
    DomainActivity,
    DomainContact,
    DomainDnsRecord,
    DomainOrder,
    RegisteredDomain,
    StoreDomain,
    TLDPrice,
)


@admin.register(StoreDomain)
class StoreDomainAdmin(admin.ModelAdmin):
    list_display = ["domain", "store", "type", "is_verified", "status", "is_primary", "created_at"]
    list_filter = ["type", "status", "is_verified"]
    search_fields = ["domain", "store__name"]
    readonly_fields = ["id", "created_at", "updated_at"]


@admin.register(TLDPrice)
class TLDPriceAdmin(admin.ModelAdmin):
    list_display = ["tld", "cost_price", "currency", "hidden", "updated_at"]
    list_filter = ["hidden", "currency"]
    search_fields = ["tld"]
    readonly_fields = ["created_at", "updated_at"]


@admin.register(DomainContact)
class DomainContactAdmin(admin.ModelAdmin):
    list_display = [
        "name", "email", "user", "ccode", "is_default",
        "camoo_contact_id", "camoo_customer_id", "updated_at",
    ]
    list_filter = ["is_default", "ccode"]
    search_fields = ["name", "email", "user__email", "camoo_contact_id"]
    readonly_fields = ["camoo_contact_id", "camoo_customer_id", "created_at", "updated_at"]


@admin.register(RegisteredDomain)
class RegisteredDomainAdmin(admin.ModelAdmin):
    list_display = [
        "domain", "user", "status", "expires_at", "auto_renew",
        "theft_protection", "whois_privacy", "store", "camoo_id",
    ]
    list_filter = ["status", "auto_renew", "theft_protection", "whois_privacy", "dns_activated"]
    search_fields = ["domain", "user__email", "camoo_id"]
    readonly_fields = ["id", "last_synced_at", "created_at", "updated_at"]
    autocomplete_fields = ["user", "contact"]
    raw_id_fields = ["store"]


@admin.register(DomainOrder)
class DomainOrderAdmin(admin.ModelAdmin):
    list_display = [
        "domain", "kind", "status", "years", "amount", "currency",
        "user", "provisioning_attempts", "created_at",
    ]
    list_filter = ["kind", "status", "currency"]
    search_fields = ["domain", "user__email", "camoo_order_id"]
    readonly_fields = [
        "id", "contact_snapshot", "metadata", "provisioning_started_at",
        "provisioned_at", "completed_at", "failed_at", "created_at", "updated_at",
    ]
    autocomplete_fields = ["user"]
    raw_id_fields = ["registered_domain", "payment_transaction", "store"]


@admin.register(DomainDnsRecord)
class DomainDnsRecordAdmin(admin.ModelAdmin):
    list_display = ["domain", "type", "host", "value", "ttl", "camoo_record_id", "created_at"]
    list_filter = ["type"]
    search_fields = ["domain__domain", "host", "value", "camoo_record_id"]
    readonly_fields = ["created_at", "updated_at"]


@admin.register(DomainActivity)
class DomainActivityAdmin(admin.ModelAdmin):
    list_display = ["action", "success", "domain", "order", "user", "created_at"]
    list_filter = ["success", "action"]
    search_fields = ["action", "message", "domain__domain", "user__email"]
    readonly_fields = ["created_at"]
