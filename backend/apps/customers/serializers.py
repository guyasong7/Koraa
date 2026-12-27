"""Serializers for storefront shopper accounts and merchant customer views."""

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from apps.orders import invoices
from apps.orders.models import Order
from apps.orders.serializers import OrderItemSerializer

from .models import Customer
from .services import normalize_email

User = get_user_model()


# ── Shopper account ───────────────────────────────────────────────────────────


class ShopperAccountSerializer(serializers.ModelSerializer):
    """The shopper's own profile plus their running totals at this shop."""

    store_name = serializers.CharField(source="store.name", read_only=True)
    currency = serializers.SerializerMethodField()
    has_account = serializers.BooleanField(read_only=True)

    class Meta:
        model = Customer
        fields = [
            "id", "store", "store_name", "currency",
            "email", "full_name", "phone", "city",
            "has_account", "order_count", "total_spent", "last_order_at",
            "created_at",
        ]
        read_only_fields = fields

    def get_currency(self, obj) -> str:
        return obj.store.currency or "XAF"


class ShopperRegisterSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=255)
    email = serializers.EmailField()
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True, default="")
    city = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    password = serializers.CharField(write_only=True, validators=[validate_password])
    password_confirm = serializers.CharField(write_only=True)

    def validate_email(self, value: str) -> str:
        email = normalize_email(value)
        if User.objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError(
                "An account with this email already exists. Sign in instead."
            )
        return email

    def validate(self, attrs):
        if attrs["password"] != attrs.pop("password_confirm"):
            raise serializers.ValidationError(
                {"password_confirm": "Passwords do not match."}
            )
        return attrs


class ShopperLoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)

    def validate_email(self, value: str) -> str:
        return normalize_email(value)


class ShopperOrderSerializer(serializers.ModelSerializer):
    """One order as the shopper who placed it sees it.

    Includes the line items, delivery address and payment state so the account
    page is a real order tracker rather than a list of receipts that all say
    "see your email". Provider transaction ids and payout fields stay private.
    """

    items = OrderItemSerializer(many=True, read_only=True)
    reference = serializers.SerializerMethodField()
    currency = serializers.SerializerMethodField()
    settled = serializers.SerializerMethodField()
    payment_status_display = serializers.CharField(
        source="get_payment_status_display", read_only=True
    )

    class Meta:
        model = Order
        fields = [
            "id", "reference", "store", "currency",
            "customer_name", "customer_email", "customer_phone",
            "shipping_address", "city", "postal_code", "notes",
            "total_amount", "delivery_fee", "discount_code", "discount_amount",
            "payment_status", "payment_status_display", "payment_link",
            "settled", "paid_at", "items", "created_at", "updated_at",
        ]
        read_only_fields = fields

    def get_reference(self, obj) -> str:
        return invoices.reference(obj)

    def get_currency(self, obj) -> str:
        return obj.store.currency or "XAF"

    def get_settled(self, obj) -> bool:
        return obj.settled_at is not None


# ── Merchant customers ────────────────────────────────────────────────────────


class MerchantCustomerListSerializer(serializers.ModelSerializer):
    store_name = serializers.CharField(source="store.name", read_only=True)
    store_slug = serializers.CharField(source="store.slug", read_only=True)
    currency = serializers.SerializerMethodField()
    has_account = serializers.BooleanField(read_only=True)

    class Meta:
        model = Customer
        fields = [
            "id", "store", "store_name", "store_slug", "currency",
            "email", "full_name", "phone", "city", "has_account",
            "order_count", "total_spent", "last_order_at",
            "created_at", "updated_at",
        ]
        read_only_fields = fields

    def get_currency(self, obj) -> str:
        return obj.store.currency or "XAF"


class MerchantCustomerDetailSerializer(MerchantCustomerListSerializer):
    recent_orders = serializers.SerializerMethodField()

    class Meta(MerchantCustomerListSerializer.Meta):
        fields = MerchantCustomerListSerializer.Meta.fields + ["recent_orders"]

    def get_recent_orders(self, obj):
        orders = (
            obj.orders.select_related("store")
            .prefetch_related("items")
            .order_by("-created_at")[:20]
        )
        out = []
        for order in orders:
            items = list(order.items.all())
            out.append(
                {
                    "id": str(order.id),
                    "reference": invoices.reference(order),
                    "total_amount": str(order.total_amount),
                    "currency": order.store.currency or "XAF",
                    "payment_status": order.payment_status,
                    "item_count": sum(i.quantity for i in items),
                    "created_at": order.created_at,
                }
            )
        return out
