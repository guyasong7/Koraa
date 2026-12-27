"""Customer routes: public shopper accounts and merchant customer book."""

from django.urls import path

from .views import (
    MerchantCustomerDetailView,
    MerchantCustomerListView,
    ShopperLoginView,
    ShopperMeView,
    ShopperOrderDetailView,
    ShopperOrderListView,
    ShopperRegisterView,
)

public_patterns = [
    path(
        "storefront/<str:domain>/account/register/",
        ShopperRegisterView.as_view(),
        name="storefront-account-register",
    ),
    path(
        "storefront/<str:domain>/account/login/",
        ShopperLoginView.as_view(),
        name="storefront-account-login",
    ),
    path(
        "storefront/<str:domain>/account/me/",
        ShopperMeView.as_view(),
        name="storefront-account-me",
    ),
    path(
        "storefront/<str:domain>/account/orders/",
        ShopperOrderListView.as_view(),
        name="storefront-account-orders",
    ),
    path(
        "storefront/<str:domain>/account/orders/<uuid:pk>/",
        ShopperOrderDetailView.as_view(),
        name="storefront-account-order-detail",
    ),
]

merchant_patterns = [
    path("", MerchantCustomerListView.as_view(), name="merchant-customers-list"),
    path("<uuid:pk>/", MerchantCustomerDetailView.as_view(), name="merchant-customers-detail"),
]

urlpatterns = public_patterns
