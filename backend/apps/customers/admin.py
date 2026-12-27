"""Django admin for storefront customers."""

from django.contrib import admin

from .models import Customer


@admin.register(Customer)
class CustomerAdmin(admin.ModelAdmin):
    list_display = (
        "email", "full_name", "store", "has_account",
        "order_count", "total_spent", "last_order_at",
    )
    list_filter = ("store",)
    search_fields = ("email", "full_name", "phone", "city")
    readonly_fields = (
        "id", "order_count", "total_spent", "last_order_at",
        "created_at", "updated_at",
    )
    list_select_related = ("store", "user")
