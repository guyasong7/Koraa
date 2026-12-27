"""
Public shopper accounts and the merchant's customer book.

Public endpoints live under
``/api/v1/public/storefront/{domain}/account/`` and are deliberately scoped by
hostname: a shopper account belongs to one shop. The same email may be a
customer at several shops, but a token issued at shop A only resolves the
customer row for shop A.

Merchant endpoints under ``/api/v1/customers/`` go through ``accessible_stores``
so an owner (or invited teammate) sees only customers of shops they can open.
"""

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from rest_framework import generics, permissions, status
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from apps.stores.access import accessible_stores
from apps.stores.models import Store

from . import services
from .models import Customer
from .serializers import (
    MerchantCustomerDetailSerializer,
    MerchantCustomerListSerializer,
    ShopperAccountSerializer,
    ShopperLoginSerializer,
    ShopperOrderSerializer,
    ShopperRegisterSerializer,
)

User = get_user_model()


def _resolve_store(domain: str) -> Store:
    """A verified custom domain or a published shop's subdomain, else 404."""
    domain = (domain or "").strip().lower()

    from apps.domains.models import StoreDomain

    store_domain = (
        StoreDomain.objects.filter(domain=domain, is_verified=True, status="active")
        .select_related("store")
        .first()
    )
    if store_domain:
        return store_domain.store

    slug = domain.split(":")[0].split(".")[0]
    store = Store.objects.filter(slug=slug, status=Store.Status.PUBLISHED).first()
    if store is None:
        raise NotFound("No store found for this domain.")
    return store


def _shop_customer(store: Store, user) -> Customer:
    """The shopper's customer row at ``store``, or a 404 for other accounts.

    A merchant token is a valid Koraa token but not a shopper account, so it
    gets 403 rather than an empty list that looks like "no orders".
    """
    if getattr(user, "role", None) != User.Role.SHOPPER:
        raise PermissionDenied("This endpoint is for shopper accounts.")
    customer = (
        Customer.objects.select_related("store")
        .filter(store=store, user=user)
        .first()
    )
    if customer is None:
        raise NotFound("No account found for this store.")
    return customer


def _issue_tokens(user) -> dict:
    refresh = RefreshToken.for_user(user)
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
    }


# ── Public shopper account endpoints ─────────────────────────────────────────


class ShopperRegisterView(APIView):
    """POST /public/storefront/{domain}/account/register/"""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request, domain):
        store = _resolve_store(domain)
        serializer = ShopperRegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            with transaction.atomic():
                user = User.objects.create_user(
                    email=data["email"],
                    password=data["password"],
                    full_name=data.get("full_name", ""),
                    phone=data.get("phone", ""),
                    city=data.get("city", ""),
                    role=User.Role.SHOPPER,
                )
                customer = services.get_or_create_shopper_customer(store, user)
        except IntegrityError:
            return Response(
                {"email": ["An account with this email already exists. Sign in instead."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(
            {
                "account": ShopperAccountSerializer(customer).data,
                **_issue_tokens(user),
            },
            status=status.HTTP_201_CREATED,
        )


class ShopperLoginView(APIView):
    """POST /public/storefront/{domain}/account/login/"""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request, domain):
        store = _resolve_store(domain)
        serializer = ShopperLoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        user = User.objects.filter(email__iexact=data["email"]).first()
        if (
            user is None
            or not user.is_active
            or not user.check_password(data["password"])
        ):
            # Explicit 401: with ``authentication_classes = []`` DRF downgrades
            # AuthenticationFailed to 403 because there is no auth header to
            # advertise. Invalid credentials are an authentication failure.
            return Response(
                {"detail": "Invalid email or password."},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        if user.role != User.Role.SHOPPER:
            raise PermissionDenied(
                "This is not a shopper account. Sign in to the merchant dashboard instead."
            )

        customer = services.get_or_create_shopper_customer(store, user)
        return Response(
            {
                "account": ShopperAccountSerializer(customer).data,
                **_issue_tokens(user),
            },
            status=status.HTTP_200_OK,
        )


class ShopperMeView(APIView):
    """GET /public/storefront/{domain}/account/me/"""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, domain):
        store = _resolve_store(domain)
        customer = _shop_customer(store, request.user)
        return Response(ShopperAccountSerializer(customer).data)


class ShopperOrderListView(generics.ListAPIView):
    """GET /public/storefront/{domain}/account/orders/"""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = ShopperOrderSerializer

    def get_queryset(self):
        store = _resolve_store(self.kwargs["domain"])
        customer = _shop_customer(store, self.request.user)
        return (
            customer.orders.filter(store=store)
            .select_related("store")
            .prefetch_related("items")
            .order_by("-created_at")
        )


class ShopperOrderDetailView(generics.RetrieveAPIView):
    """GET /public/storefront/{domain}/account/orders/{id}/"""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = ShopperOrderSerializer

    def get_queryset(self):
        store = _resolve_store(self.kwargs["domain"])
        customer = _shop_customer(store, self.request.user)
        return (
            customer.orders.filter(store=store)
            .select_related("store")
            .prefetch_related("items")
        )


# ── Merchant customer endpoints ──────────────────────────────────────────────


class MerchantCustomerQuerysetMixin:
    permission_classes = [permissions.IsAuthenticated]
    filterset_fields = {"store": ["exact"]}
    search_fields = ["email", "full_name", "phone", "city"]
    ordering_fields = [
        "created_at", "last_order_at", "order_count", "total_spent", "full_name",
    ]
    ordering = ["-last_order_at", "-created_at"]

    def get_queryset(self):
        qs = Customer.objects.filter(
            store__in=accessible_stores(self.request.user)
        ).select_related("store", "user")

        has_account = self.request.query_params.get("has_account")
        if has_account in ("true", "1"):
            qs = qs.filter(user__isnull=False)
        elif has_account in ("false", "0"):
            qs = qs.filter(user__isnull=True)
        return qs


class MerchantCustomerListView(MerchantCustomerQuerysetMixin, generics.ListAPIView):
    """GET /customers/ — buyers across every shop the caller can reach."""

    serializer_class = MerchantCustomerListSerializer


class MerchantCustomerDetailView(MerchantCustomerQuerysetMixin, generics.RetrieveAPIView):
    """GET /customers/{id}/ — one buyer with their running stats and orders."""

    serializer_class = MerchantCustomerDetailSerializer
