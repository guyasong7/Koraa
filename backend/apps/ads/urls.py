"""Koraa Ads URL patterns (mounted under /api/v1/ads/)."""

from django.urls import include, path

from . import views

seller_patterns = [
    path("overview/", views.AdsOverviewView.as_view(), name="ads-overview"),
    path("placements/", views.AdsPlacementsView.as_view(), name="ads-placements"),
    path("destinations/", views.AdsDestinationsView.as_view(), name="ads-destinations"),
    path("media/", views.AdMediaUploadView.as_view(), name="ads-media-upload"),
    path(
        "media/<uuid:media_id>/file/",
        views.AdMediaFileView.as_view(),
        name="ads-media-file",
    ),
    path("quote/", views.AdsQuoteView.as_view(), name="ads-quote"),
    path("requests/", views.AdsRequestListCreateView.as_view(), name="ads-requests"),
    path("requests/<uuid:request_id>/", views.AdsRequestDetailView.as_view(), name="ads-request-detail"),
    path(
        "requests/<uuid:request_id>/cancel/",
        views.AdsRequestCancelView.as_view(),
        name="ads-request-cancel",
    ),
    path("campaigns/", views.AdsCampaignListView.as_view(), name="ads-campaigns"),
    path(
        "campaigns/<uuid:campaign_id>/",
        views.AdsCampaignDetailView.as_view(),
        name="ads-campaign-detail",
    ),
    path(
        "campaigns/<uuid:campaign_id>/pause/",
        views.AdsCampaignPauseView.as_view(),
        name="ads-campaign-pause",
    ),
    path(
        "campaigns/<uuid:campaign_id>/resume/",
        views.AdsCampaignResumeView.as_view(),
        name="ads-campaign-resume",
    ),
    path("wallet/", views.AdsWalletView.as_view(), name="ads-wallet"),
    path(
        "wallet/transactions/",
        views.AdsWalletTransactionsView.as_view(),
        name="ads-wallet-transactions",
    ),
    path("wallet/invoices/", views.AdsWalletInvoicesView.as_view(), name="ads-wallet-invoices"),
    path("wallet/topups/", views.AdsWalletTopUpView.as_view(), name="ads-wallet-topup"),
    path(
        "wallet/topups/<uuid:topup_id>/",
        views.AdsWalletTopUpDetailView.as_view(),
        name="ads-wallet-topup-detail",
    ),
]

admin_patterns = [
    path("overview/", views.AdminOverviewView.as_view(), name="ads-admin-overview"),
    path("requests/", views.AdminRequestListView.as_view(), name="ads-admin-requests"),
    path(
        "requests/<uuid:request_id>/",
        views.AdminRequestDetailView.as_view(),
        name="ads-admin-request-detail",
    ),
    path(
        "requests/<uuid:request_id>/decision/",
        views.AdminRequestDecisionView.as_view(),
        name="ads-admin-request-decision",
    ),
    path(
        "requests/<uuid:request_id>/settings/",
        views.AdminRequestSettingsView.as_view(),
        name="ads-admin-request-settings",
    ),
    path(
        "requests/<uuid:request_id>/launch/",
        views.AdminRequestLaunchView.as_view(),
        name="ads-admin-request-launch",
    ),
    path("campaigns/", views.AdminCampaignListView.as_view(), name="ads-admin-campaigns"),
    path(
        "campaigns/<uuid:campaign_id>/",
        views.AdminCampaignDetailView.as_view(),
        name="ads-admin-campaign-detail",
    ),
    path(
        "campaigns/<uuid:campaign_id>/actions/<str:action>/",
        views.AdminCampaignActionView.as_view(),
        name="ads-admin-campaign-action",
    ),
    path(
        "campaigns/<uuid:campaign_id>/settings/",
        views.AdminCampaignSettingsView.as_view(),
        name="ads-admin-campaign-settings",
    ),
    path("meta/", views.AdminMetaView.as_view(), name="ads-admin-meta"),
    path("meta/config/", views.AdminMetaConfigView.as_view(), name="ads-admin-meta-config"),
    path("meta/validate/", views.AdminMetaValidateView.as_view(), name="ads-admin-meta-validate"),
    path(
        "meta/sync-accounts/",
        views.AdminMetaSyncAccountsView.as_view(),
        name="ads-admin-meta-sync-accounts",
    ),
    path(
        "meta/accounts/<uuid:account_id>/default/",
        views.AdminMetaAccountDefaultView.as_view(),
        name="ads-admin-meta-account-default",
    ),
    path("meta/fx-rates/", views.AdminMetaFxRatesView.as_view(), name="ads-admin-meta-fx-rates"),
    path(
        "meta/fx-rates/<uuid:rate_id>/",
        views.AdminMetaFxRateDetailView.as_view(),
        name="ads-admin-meta-fx-rate-detail",
    ),
    path("meta/logs/", views.AdminMetaLogsView.as_view(), name="ads-admin-meta-logs"),
    path("wallets/", views.AdminWalletListView.as_view(), name="ads-admin-wallets"),
    path(
        "wallets/<uuid:wallet_id>/refund/",
        views.AdminWalletRefundView.as_view(),
        name="ads-admin-wallet-refund",
    ),
    path("finance/", views.AdminFinanceView.as_view(), name="ads-admin-finance"),
    path("transactions/", views.AdminTransactionListView.as_view(), name="ads-admin-transactions"),
    path("invoices/", views.AdminInvoiceListView.as_view(), name="ads-admin-invoices"),
    path("topups/", views.AdminTopUpListView.as_view(), name="ads-admin-topups"),
    path("reports/", views.AdminReportView.as_view(), name="ads-admin-reports"),
    path("audit-logs/", views.AdminAuditLogView.as_view(), name="ads-admin-audit-logs"),
]

urlpatterns = seller_patterns + [path("admin/", include(admin_patterns))]
