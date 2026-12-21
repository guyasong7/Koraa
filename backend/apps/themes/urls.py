"""
Themes & Templates URL Configuration.
"""

from django.urls import path, include
from rest_framework.routers import DefaultRouter

from apps.themes import views
from apps.themes.views_payment import verify_purchase, template_purchase_webhook

router = DefaultRouter()
router.register(r"themes", views.ThemeViewSet, basename="theme")
router.register(r"templates", views.TemplateViewSet, basename="template")

urlpatterns = [
    # Explicit template routes come before the router: the router's detail
    # pattern (`templates/<slug>/`) would otherwise capture `templates/webhook/`.
    path(
        "templates/packages/<uuid:template_id>/file/",
        views.template_package_download,
        name="template-package-download",
    ),
    path(
        "templates/purchases/<uuid:purchase_id>/verify/",
        verify_purchase,
        name="verify-template-purchase",
    ),
    path(
        "templates/webhook/",
        template_purchase_webhook,
        name="template-purchase-webhook",
    ),
    path("", include(router.urls)),
]
