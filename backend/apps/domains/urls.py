"""Domain reselling API URL configuration.

Mounted under ``/api/v1/domains/``. The owned-domain list is the namespace root
(``/api/v1/domains/``) while public search/pricing/order/contact endpoints live
at explicit prefixes; the ``<uuid:pk>/`` detail routes come last so they cannot
capture those prefixes.
"""

from django.urls import path

from . import views

urlpatterns = [
    # Public
    path("prices/", views.DomainPriceListView.as_view(), name="domain-prices"),
    path("availability/", views.DomainAvailabilityView.as_view(), name="domain-availability"),
    path(
        "transfer/validate/",
        views.DomainTransferValidateView.as_view(),
        name="domain-transfer-validate",
    ),
    path("whois/", views.DomainWhoisView.as_view(), name="domain-whois"),

    # Fapshi webhook (payload is only a hint; outcome is re-fetched from Fapshi)
    path(
        "webhook/fapshi/",
        views.DomainFapshiWebhookView.as_view(),
        name="domain-fapshi-webhook",
    ),

    # Registrant contacts
    path("contact/", views.DomainContactListCreateView.as_view(), name="domain-contact-list"),
    path(
        "contact/<int:pk>/",
        views.DomainContactDetailView.as_view(),
        name="domain-contact-detail",
    ),

    # Orders
    path("orders/", views.DomainOrderListCreateView.as_view(), name="domain-order-list"),
    path(
        "orders/<uuid:pk>/",
        views.DomainOrderDetailView.as_view(),
        name="domain-order-detail",
    ),
    path(
        "orders/<uuid:pk>/pay/",
        views.DomainOrderPayView.as_view(),
        name="domain-order-pay",
    ),
    path(
        "orders/<uuid:pk>/verify/",
        views.DomainOrderVerifyView.as_view(),
        name="domain-order-verify",
    ),
    path(
        "orders/<uuid:pk>/retry/",
        views.DomainOrderRetryView.as_view(),
        name="domain-order-retry",
    ),

    # Account activity
    path("activity/", views.DomainAccountActivityView.as_view(), name="domain-account-activity"),

    # Owned domains
    path("", views.RegisteredDomainListView.as_view(), name="domain-list"),
    path("<uuid:pk>/", views.RegisteredDomainDetailView.as_view(), name="domain-detail"),
    path(
        "<uuid:pk>/refresh/",
        views.RegisteredDomainRefreshView.as_view(),
        name="domain-refresh",
    ),
    path(
        "<uuid:pk>/renew/",
        views.RegisteredDomainRenewView.as_view(),
        name="domain-renew",
    ),
    path(
        "<uuid:pk>/auto-renew/",
        views.RegisteredDomainAutoRenewView.as_view(),
        name="domain-auto-renew",
    ),
    path(
        "<uuid:pk>/nameservers/",
        views.RegisteredDomainNameserversView.as_view(),
        name="domain-nameservers",
    ),
    path(
        "<uuid:pk>/theft-protection/",
        views.RegisteredDomainTheftProtectionView.as_view(),
        name="domain-theft-protection",
    ),
    path(
        "<uuid:pk>/whois-privacy/",
        views.RegisteredDomainWhoisPrivacyView.as_view(),
        name="domain-whois-privacy",
    ),
    path(
        "<uuid:pk>/suspend/",
        views.RegisteredDomainSuspendView.as_view(),
        name="domain-suspend",
    ),
    path(
        "<uuid:pk>/unsuspend/",
        views.RegisteredDomainUnsuspendView.as_view(),
        name="domain-unsuspend",
    ),
    path(
        "<uuid:pk>/resend-verification/",
        views.RegisteredDomainResendVerificationView.as_view(),
        name="domain-resend-verification",
    ),
    path(
        "<uuid:pk>/contact/",
        views.RegisteredDomainContactView.as_view(),
        name="domain-contact",
    ),
    path(
        "<uuid:pk>/dnssec/",
        views.RegisteredDomainDNSSECView.as_view(),
        name="domain-dnssec",
    ),
    path(
        "<uuid:pk>/dns/",
        views.RegisteredDomainDNSView.as_view(),
        name="domain-dns",
    ),
    path(
        "<uuid:pk>/dns/<uuid:record_id>/",
        views.RegisteredDomainDNSRecordDeleteView.as_view(),
        name="domain-dns-record-delete",
    ),
    path(
        "<uuid:pk>/connect-to-store/",
        views.RegisteredDomainConnectToStoreView.as_view(),
        name="domain-connect-to-store",
    ),
    path(
        "<uuid:pk>/activity/",
        views.RegisteredDomainActivityView.as_view(),
        name="domain-activity",
    ),
]
