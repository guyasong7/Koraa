"""
Template purchase verification and Fapshi webhook endpoints.
"""

import logging

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.payments import fapshi
from apps.themes.models import TemplatePurchase
from apps.themes.payments import (
    TemplatePurchaseError,
    handle_template_purchase_webhook,
    verify_template_purchase,
)

logger = logging.getLogger(__name__)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def verify_purchase(request, purchase_id):
    """Ask Fapshi whether the caller's template purchase settled.

    GET /api/v1/templates/purchases/{purchase_id}/verify/

    Only the buyer or staff may verify a purchase. A stranger gets the same
    404 as an unknown purchase so the endpoint cannot be used to enumerate
    other people's orders.
    """
    purchase = (
        TemplatePurchase.objects.select_related("user")
        .filter(pk=purchase_id)
        .first()
    )
    if purchase is None or not (
        purchase.user_id == request.user.id or request.user.is_staff
    ):
        return Response(
            {"detail": "Purchase not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    try:
        result = verify_template_purchase(str(purchase.id))
        return Response(result)
    except TemplatePurchaseError as exc:
        return Response(
            {"detail": str(exc)},
            status=status.HTTP_400_BAD_REQUEST,
        )
    except Exception:  # noqa: BLE001 — never leak gateway details
        logger.exception("Template purchase verification failed")
        return Response(
            {"detail": "Payment verification failed. Please try again."},
            status=status.HTTP_502_BAD_GATEWAY,
        )


@api_view(["POST"])
@permission_classes([AllowAny])
def template_purchase_webhook(request):
    """Handle Fapshi webhook for template purchases.

    POST /api/v1/templates/webhook/

    Fapshi sends a static shared secret in ``x-wh-secret``. A valid secret is
    not proof the payload is truthful, so the handler ignores the status in
    the payload and re-fetches it from Fapshi before settling anything.
    """
    supplied = request.headers.get("x-wh-secret") or request.META.get(
        "HTTP_X_WH_SECRET"
    )
    if not fapshi.webhook_secret_ok(supplied):
        return Response(
            {"detail": "Invalid webhook secret."},
            status=status.HTTP_403_FORBIDDEN,
        )

    try:
        result = handle_template_purchase_webhook(request.data)
    except Exception:  # noqa: BLE001 — acknowledge? no; let Fapshi/ops see 502
        logger.exception("Template purchase webhook processing failed")
        return Response(
            {"detail": "Webhook processing failed."},
            status=status.HTTP_502_BAD_GATEWAY,
        )
    return Response(result, status=status.HTTP_200_OK)
