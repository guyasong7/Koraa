"""Koraa Ads REST API — seller dashboard and operator console.

Seller views are always scoped to ``request.user`` ownership. Admin views require
``IsAdsAdmin`` (an active platform owner/staff account) and never expose Meta
tokens or raw provider diagnostics. Every mutating endpoint funnels through the
service layer so wallet locks, ledger entries, audit logs and Meta state changes
stay in one place.
"""

from __future__ import annotations

import io
import logging
from decimal import Decimal
from urllib.parse import urlparse

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.db import IntegrityError, transaction
from django.db.models import Count, Q, Sum
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from PIL import Image, UnidentifiedImageError
from rest_framework import status
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.access import is_platform_owner
from apps.products.models import Product
from apps.stores.access import accessible_stores

from . import meta, payments, services, tasks
from .models import (
    AdCampaign,
    AdMedia,
    AdvertisingAuditLog,
    AdvertisingFxRate,
    AdvertisingInvoice,
    AdvertisingReport,
    AdvertisingRequest,
    AdvertisingTopUp,
    AdvertisingTransaction,
    AdvertisingWallet,
    MetaAdAccount,
    MetaBusinessConfiguration,
    MetaIntegrationLog,
)
from .permissions import IsAdsAdmin
from .placements import (
    DEFAULT_PLACEMENTS,
    catalogue,
    meta_configuration_status,
    validate_selected_placements,
)
from .serializers import (
    AdMediaSerializer,
    AdMediaUploadSerializer,
    AdminAdvertisingInvoiceSerializer,
    AdminAdvertisingTransactionSerializer,
    AdminCampaignSerializer,
    AdminRequestSerializer,
    AdminWalletSerializer,
    AdvertisingAuditLogSerializer,
    AdvertisingFxRateCreateSerializer,
    AdvertisingFxRateSerializer,
    AdvertisingInvoiceSerializer,
    AdvertisingReportSerializer,
    AdvertisingTopUpSerializer,
    AdvertisingTransactionSerializer,
    CampaignSettingsSerializer,
    DecisionSerializer,
    LaunchSerializer,
    MetaAdAccountSerializer,
    MetaBusinessConfigurationSerializer,
    MetaConfigUpdateSerializer,
    MetaIntegrationLogSerializer,
    RefundSerializer,
    RequestCreateSerializer,
    RequestUpdateSerializer,
    ResumeSerializer,
    SellerCampaignSerializer,
    SellerRequestSerializer,
    TenantStoreSerializer,
    TopUpSerializer,
    WalletSerializer,
)

logger = logging.getLogger(__name__)


# ── Helpers ──────────────────────────────────────────────────────────────────


class AdsPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


def _paginate(request, queryset, serializer_class, *, context=None):
    paginator = AdsPagination()
    page = paginator.paginate_queryset(queryset, request)
    serializer = serializer_class(page, many=True, context=context or {"request": request})
    return Response(
        {
            "count": paginator.page.paginator.count,
            "next": paginator.get_next_link(),
            "previous": paginator.get_previous_link(),
            "results": serializer.data,
        }
    )


def _error(exc):
    if isinstance(exc, services.AdsError):
        return Response(
            {"error": exc.message, "code": exc.code},
            status=exc.status_code,
        )
    if isinstance(exc, payments.TopUpError):
        return Response(
            {"error": exc.message, "code": exc.code},
            status=exc.status_code,
        )
    if isinstance(exc, ImproperlyConfigured):
        logger.error("Ads configuration error: %s", exc)
        return Response(
            {
                "error": "Ads configuration is incomplete. Please contact Koraa support.",
                "code": "configuration_error",
            },
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    logger.exception("Unexpected Ads API error")
    return Response(
        {"error": "Something went wrong. Please try again.", "code": "server_error"},
        status=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


def _validation_error(serializer):
    errors = serializer.errors
    # Pick a first readable message while preserving field keys for the form.
    message = "Please check the highlighted fields."
    for field, messages in errors.items():
        if isinstance(messages, (list, tuple)) and messages:
            message = str(messages[0])
            break
        if isinstance(messages, dict):
            message = str(messages)
            break
    return Response(
        {"error": message, "code": "validation_error", "fields": errors},
        status=status.HTTP_400_BAD_REQUEST,
    )


def _seller_meta_status(config) -> dict:
    status = meta_configuration_status(config)
    # Never disclose Koraa's Page/Instagram/WhatsApp identifiers to sellers.
    return {
        "configured": status["configured"],
        "token_valid": status["token_valid"],
        "whatsapp_status_enabled": status["whatsapp_flag_enabled"],
    }


def _pricing_payload() -> dict:
    return {
        "currency": str(getattr(settings, "ADS_CURRENCY", "XAF")).upper(),
        "service_fee_percent": float(services.setup_fee_percent()),
        "min_budget": int(getattr(settings, "ADS_MIN_BUDGET_XAF", 1000)),
        "max_budget": int(getattr(settings, "ADS_MAX_BUDGET_XAF", 50_000_000)),
        "min_topup": int(getattr(settings, "ADS_MIN_TOPUP_XAF", 500)),
        "min_duration_days": int(getattr(settings, "ADS_MIN_DURATION_DAYS", 1)),
        "max_duration_days": int(getattr(settings, "ADS_MAX_DURATION_DAYS", 90)),
        "default_country": str(getattr(settings, "ADS_DEFAULT_COUNTRY", "CM")).upper(),
        "refunds_enabled": bool(getattr(settings, "ADS_ENABLE_REFUNDS", False)),
    }


def _default_placement_keys(config) -> list[str]:
    rows = catalogue(config)
    recommended = [r["key"] for r in rows if r["available"] and r["recommended"]]
    if recommended:
        return recommended
    return [r["key"] for r in rows if r["available"]]


def _seller_overview(request) -> dict:
    config = services.get_effective_configuration()
    wallet = services.get_wallet(request.user)
    rows = catalogue(config)
    defaults = _default_placement_keys(config)
    return {
        **_pricing_payload(),
        "placements": rows,
        "default_placements": defaults,
        "meta": _seller_meta_status(config),
        "wallet": WalletSerializer(wallet).data,
    }


def _load_own_request(request, request_id):
    return get_object_or_404(
        AdvertisingRequest.objects.filter(pk=request_id, user=request.user).select_related(
            "store", "product", "media", "user"
        ),
        pk=request_id,
    )


def _load_own_campaign(request, campaign_id):
    return get_object_or_404(
        AdCampaign.objects.filter(pk=campaign_id, user=request.user).select_related(
            "budget", "ad_set", "creative", "ad", "request", "store"
        ),
        pk=campaign_id,
    )


def _seller_campaign_payload(campaign, *, reports=None) -> dict:
    data = SellerCampaignSerializer(campaign, context={"request": None}).data
    data["request"] = {
        "id": str(campaign.request_id),
        "name": campaign.request.name,
        "headline": campaign.request.headline,
        "destination_url": campaign.request.destination_url,
    }
    if reports is not None:
        data["reports"] = AdvertisingReportSerializer(reports, many=True).data
    return data


# ── Seller: overview / placements / destinations ─────────────────────────────


class AdsOverviewView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(_seller_overview(request))


class AdsPlacementsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        config = services.get_effective_configuration()
        rows = catalogue(config)
        return Response(
            {
                "placements": rows,
                "default_placements": _default_placement_keys(config),
                "meta": _seller_meta_status(config),
            }
        )


class AdsDestinationsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from django.db.models import Prefetch

        stores = (
            accessible_stores(request.user)
            .prefetch_related(
                Prefetch(
                    "products",
                    queryset=Product.objects.filter(status=Product.Status.ACTIVE).order_by("name"),
                    to_attr="ad_active_products",
                )
            )
            .order_by("name")
        )
        data = TenantStoreSerializer(stores, many=True).data
        return Response({"stores": data})


# ── Seller: media ────────────────────────────────────────────────────────────


class AdMediaUploadView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "ads-submit"

    def post(self, request):
        serializer = AdMediaUploadSerializer(data=request.data)
        if not serializer.is_valid():
            return _validation_error(serializer)
        uploaded = serializer.validated_data["file"]
        content_type = (getattr(uploaded, "content_type", "") or "").lower().split(";")[0].strip()
        filename = str(getattr(uploaded, "name", "") or "upload")
        ext = ("." + filename.rsplit(".", 1)[-1].lower()) if "." in filename else ""
        max_image = int(getattr(settings, "ADS_MAX_IMAGE_MB", 10)) * 1024 * 1024
        max_video = int(getattr(settings, "ADS_MAX_VIDEO_MB", 100)) * 1024 * 1024

        if content_type in ("image/jpeg", "image/jpg", "image/png") or ext in (
            ".jpg",
            ".jpeg",
            ".png",
        ):
            if uploaded.size > max_image:
                return _error(
                    services.AdsError(
                        f"Image is too large. The maximum image size is {max_image // (1024 * 1024)} MB.",
                        code="media_too_large",
                    )
                )
            try:
                uploaded.seek(0)
                image = Image.open(uploaded)
                image.verify()
                uploaded.seek(0)
                image = Image.open(uploaded)
                fmt = (image.format or "").upper()
                width, height = image.size
                if fmt not in ("JPEG", "PNG") or content_type not in (
                    "image/jpeg",
                    "image/jpg",
                    "image/png",
                    "",
                ):
                    raise ValueError("unsupported image format")
                if width < 100 or height < 100:
                    raise ValueError("image too small")
                if width > 12000 or height > 12000:
                    raise ValueError("image too large in dimensions")
            except (UnidentifiedImageError, ValueError, OSError, Exception):
                return _error(
                    services.AdsError(
                        "Upload a valid JPG or PNG image at least 100×100 pixels for the ad creative.",
                        code="invalid_media",
                    )
                )
            uploaded.seek(0)
            media = AdMedia.objects.create(
                user=request.user,
                file=uploaded,
                kind=AdMedia.Kind.IMAGE,
                original_name=filename.split("/")[-1][:255],
                content_type="image/jpeg" if fmt == "JPEG" else "image/png",
                size_bytes=uploaded.size,
                width=width,
                height=height,
            )
        elif content_type in ("video/mp4", "video/quicktime") or ext in (".mp4", ".mov"):
            if uploaded.size > max_video:
                return _error(
                    services.AdsError(
                        f"Video is too large. The maximum video size is {max_video // (1024 * 1024)} MB.",
                        code="media_too_large",
                    )
                )
            try:
                uploaded.seek(0)
                header = uploaded.read(16)
                uploaded.seek(0)
            except OSError as exc:
                logger.warning("Could not read uploaded video header: %s", exc)
                header = b""
            if len(header) < 12 or header[4:8] != b"ftyp":
                return _error(
                    services.AdsError(
                        "Upload an MP4 or MOV video file.", code="invalid_media"
                    )
                )
            uploaded.seek(0)
            media = AdMedia.objects.create(
                user=request.user,
                file=uploaded,
                kind=AdMedia.Kind.VIDEO,
                original_name=filename.split("/")[-1][:255],
                content_type="video/mp4" if ext not in (".mov",) else "video/quicktime",
                size_bytes=uploaded.size,
            )
        else:
            return _error(
                services.AdsError(
                    "Upload a JPG/PNG image or an MP4/MOV video for your ad.",
                    code="invalid_media",
                )
            )
        return Response(
            AdMediaSerializer(media, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class AdMediaFileView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, media_id):
        media = AdMedia.objects.filter(pk=media_id).first()
        if media is None:
            raise Http404
        if media.user_id != request.user.id and not is_platform_owner(request.user):
            raise Http404
        try:
            file_obj = media.file.open("rb")
        except Exception as exc:  # noqa: BLE001
            logger.warning("Could not open Ad media %s: %s", media.id, exc)
            raise Http404 from exc
        response = FileResponse(
            file_obj,
            content_type=media.content_type or "application/octet-stream",
            as_attachment=False,
            filename=media.original_name or None,
        )
        response["Cache-Control"] = "private, no-store"
        return response


# ── Seller: requests ─────────────────────────────────────────────────────────


class AdsRequestListCreateView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "ads-submit"

    def get_throttles(self):
        # Only submissions are rate-limited; loading the requests list is a
        # normal dashboard read and must not burn the submission quota.
        if self.request.method == "POST":
            return super().get_throttles()
        return []

    def get(self, request):
        qs = (
            AdvertisingRequest.objects.filter(user=request.user)
            .select_related("store", "product", "media")
            .prefetch_related("placement_rows", "approvals")
            .order_by("-created_at")
        )
        status_filter = request.query_params.get("status")
        if status_filter:
            qs = qs.filter(status=status_filter)
        return _paginate(
            request,
            qs,
            SellerRequestSerializer,
            context={"request": request},
        )

    def post(self, request):
        serializer = RequestCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return _validation_error(serializer)
        data = dict(serializer.validated_data)
        idem = (
            request.headers.get("Idempotency-Key")
            or data.pop("idempotency_key", "")
            or ""
        ).strip()
        if idem:
            existing = AdvertisingRequest.objects.filter(
                user=request.user, idempotency_key=idem
            ).first()
            if existing is not None:
                return Response(
                    SellerRequestSerializer(existing, context={"request": request}).data,
                    status=status.HTTP_200_OK,
                )
        idem = idem or None

        media = AdMedia.objects.filter(pk=data.pop("media_id"), user=request.user).first()
        if media is None:
            return _error(
                services.AdsError(
                    "The uploaded creative was not found. Upload it again.", code="media_not_found"
                )
            )

        store = None
        store_id = data.pop("store_id", None)
        if store_id:
            store = accessible_stores(request.user).filter(pk=store_id).first()
            if store is None:
                return _error(
                    services.AdsError(
                        "You do not have access to that store.", status_code=403, code="store_forbidden"
                    )
                )
        product = None
        product_id = data.pop("product_id", None)
        if product_id:
            product = Product.objects.filter(pk=product_id).first()
            if product is None:
                return _error(
                    services.AdsError(
                        "Choose a product that belongs to the selected store.",
                        code="invalid_product",
                    )
                )
        data["store"] = store
        data["product"] = product

        config = services.get_effective_configuration()
        if not data.get("placements"):
            defaults = _default_placement_keys(config)
            if not defaults:
                return _error(
                    services.AdsError(
                        "Meta Ads is not connected yet, so placements cannot be selected. "
                        "Please contact Koraa Ads support.",
                        code="meta_not_configured",
                    )
                )
            data["placements"] = defaults
        if not data.get("country_codes"):
            data["country_codes"] = [str(getattr(settings, "ADS_DEFAULT_COUNTRY", "CM")).upper()]

        try:
            req_obj = services.submit_request(
                user=request.user,
                validated_data=data,
                media=media,
                idempotency_key=idem,
            )
        except IntegrityError:
            if idem:
                existing = AdvertisingRequest.objects.filter(
                    user=request.user, idempotency_key=idem
                ).first()
                if existing is not None:
                    return Response(
                        SellerRequestSerializer(existing, context={"request": request}).data,
                        status=status.HTTP_200_OK,
                    )
            return Response(
                {"error": "This request was already submitted.", "code": "duplicate_request"},
                status=status.HTTP_409_CONFLICT,
            )
        except (services.AdsError, ImproperlyConfigured) as exc:
            return _error(exc)
        req_obj = _load_own_request(request, req_obj.id)
        return Response(
            SellerRequestSerializer(req_obj, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class AdsRequestDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, request_id):
        obj = _load_own_request(request, request_id)
        return Response(SellerRequestSerializer(obj, context={"request": request}).data)


class AdsRequestCancelView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, request_id):
        obj = _load_own_request(request, request_id)
        try:
            obj = services.cancel_request(obj, actor=request.user, http_request=request)
        except services.AdsError as exc:
            return _error(exc)
        obj = _load_own_request(request, request_id)
        return Response(SellerRequestSerializer(obj, context={"request": request}).data)


# ── Seller: quote ────────────────────────────────────────────────────────────


class AdsQuoteView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        try:
            budget = services.money(request.data.get("ad_budget"))
            if budget <= 0:
                raise services.AdsError("Enter an ad budget greater than zero.", code="budget_invalid")
            ad_budget, fee, total = services.compute_cost(budget)
        except services.AdsError as exc:
            if exc.code == "error":
                return _error(
                    services.AdsError(
                        "Enter a valid ad budget greater than zero.",
                        code="budget_invalid",
                    )
                )
            return _error(exc)
        return Response(
            {
                "ad_budget": float(ad_budget),
                "service_fee_percent": float(services.setup_fee_percent()),
                "service_fee_amount": float(fee),
                "total_cost": float(total),
                "currency": str(getattr(settings, "ADS_CURRENCY", "XAF")).upper(),
            }
        )


# ── Seller: campaigns ────────────────────────────────────────────────────────


class AdsCampaignListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        qs = (
            AdCampaign.objects.filter(user=request.user)
            .select_related("budget", "ad_set", "creative", "ad", "request", "store")
            .order_by("-created_at")
        )
        status_filter = request.query_params.get("status")
        if status_filter:
            qs = qs.filter(status=status_filter)
        return _paginate(
            request, qs, SellerCampaignSerializer, context={"request": request}
        )


class AdsCampaignDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, campaign_id):
        campaign = _load_own_campaign(request, campaign_id)
        reports = campaign.reports.order_by("-date")[:120]
        return Response(_seller_campaign_payload(campaign, reports=reports))


class AdsCampaignPauseView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, campaign_id):
        campaign = _load_own_campaign(request, campaign_id)
        try:
            services.pause_campaign(
                campaign.id, actor=request.user, reason="seller", http_request=request
            )
        except services.AdsError as exc:
            return _error(exc)
        campaign = _load_own_campaign(request, campaign_id)
        return Response(_seller_campaign_payload(campaign))


class AdsCampaignResumeView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, campaign_id):
        campaign = _load_own_campaign(request, campaign_id)
        try:
            services.resume_campaign(
                campaign.id,
                actor=request.user,
                http_request=request,
                seller_only=True,
            )
        except services.AdsError as exc:
            return _error(exc)
        campaign = _load_own_campaign(request, campaign_id)
        return Response(_seller_campaign_payload(campaign))


# ── Seller: wallet ───────────────────────────────────────────────────────────


class AdsWalletView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        wallet = services.get_wallet(request.user)
        recent_txns = wallet.transactions.select_related("campaign", "request").order_by("-created_at")[:20]
        topups = wallet.topups.order_by("-created_at")[:10]
        return Response(
            {
                "wallet": WalletSerializer(wallet).data,
                "recent_transactions": AdvertisingTransactionSerializer(recent_txns, many=True).data,
                "recent_topups": AdvertisingTopUpSerializer(topups, many=True).data,
                **_pricing_payload(),
            }
        )


class AdsWalletTransactionsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        wallet = services.get_wallet(request.user)
        qs = wallet.transactions.select_related("campaign", "request").order_by("-created_at")
        kind = request.query_params.get("kind")
        if kind:
            qs = qs.filter(kind=kind)
        return _paginate(
            request, qs, AdvertisingTransactionSerializer, context={"request": request}
        )


class AdsWalletInvoicesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        wallet = services.get_wallet(request.user)
        qs = wallet.invoices.order_by("-issued_at")
        return _paginate(
            request, qs, AdvertisingInvoiceSerializer, context={"request": request}
        )


class AdsWalletTopUpView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "ads-topup"

    def post(self, request):
        serializer = TopUpSerializer(data=request.data)
        if not serializer.is_valid():
            return _validation_error(serializer)
        try:
            summary = payments.initiate_wallet_topup(
                request.user,
                amount=serializer.validated_data["amount"],
                phone=serializer.validated_data["phone"],
            )
        except payments.TopUpError as exc:
            return _error(exc)
        if summary.get("unavailable"):
            code = status.HTTP_202_ACCEPTED
        elif summary.get("reused"):
            code = status.HTTP_200_OK
        else:
            code = status.HTTP_201_CREATED
        return Response(summary, status=code)


class AdsWalletTopUpDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, topup_id):
        topup = get_object_or_404(
            AdvertisingTopUp.objects.filter(pk=topup_id, user=request.user),
            pk=topup_id,
        )
        return Response(payments.poll_topup(topup))


# ── Admin: overview / requests ───────────────────────────────────────────────


class AdminOverviewView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def get(self, request):
        request_counts = dict(
            AdvertisingRequest.objects.values_list("status").annotate(total=Count("id"))
        )
        campaign_counts = dict(
            AdCampaign.objects.values_list("status").annotate(total=Count("id"))
        )
        wallets = AdvertisingWallet.objects.aggregate(
            balance=Sum("balance"),
            reserved=Sum("reserved_balance"),
            deposited=Sum("total_deposited"),
            spent=Sum("total_spent"),
            fees=Sum("total_fees"),
            refunded=Sum("total_refunded"),
        )
        topup_counts = {
            row["status"]: {"count": row["count"], "amount": row["amount"] or Decimal("0")}
            for row in AdvertisingTopUp.objects.values("status").annotate(
                count=Count("id"), amount=Sum("amount")
            )
        }
        config = services.get_active_configuration() or services.get_effective_configuration()
        accounts = MetaAdAccount.objects.filter(is_active=True).select_related("configuration")
        logs = MetaIntegrationLog.objects.order_by("-created_at")[:15]
        return Response(
            {
                "requests": {
                    "pending_review": request_counts.get("pending_review", 0),
                    "changes_requested": request_counts.get("changes_requested", 0),
                    "approved": request_counts.get("approved", 0),
                    "launched": request_counts.get("launched", 0),
                    "rejected": request_counts.get("rejected", 0),
                    "cancelled": request_counts.get("cancelled", 0),
                    "total": sum(request_counts.values()),
                },
                "campaigns": {
                    "live": campaign_counts.get("active", 0),
                    "paused": campaign_counts.get("paused", 0) + campaign_counts.get("paused_daily_limit", 0),
                    "publishing": campaign_counts.get("publishing", 0),
                    "failed": campaign_counts.get("failed", 0),
                    "completed": campaign_counts.get("completed", 0),
                    "stopped": campaign_counts.get("stopped", 0),
                    "total": sum(campaign_counts.values()),
                },
                "finance": {
                    "wallet_balance": wallets["balance"] or Decimal("0"),
                    "reserved": wallets["reserved"] or Decimal("0"),
                    "total_deposited": wallets["deposited"] or Decimal("0"),
                    "total_spent": wallets["spent"] or Decimal("0"),
                    "service_fee_revenue": wallets["fees"] or Decimal("0"),
                    "total_refunded": wallets["refunded"] or Decimal("0"),
                },
                "topups": topup_counts,
                "meta": {
                    "configuration": (
                        MetaBusinessConfigurationSerializer(config).data if config else None
                    ),
                    "status": meta_configuration_status(config) if config else None,
                    "configured_accounts": [
                        MetaAdAccountSerializer(a).data for a in accounts
                    ],
                    "recent_logs": MetaIntegrationLogSerializer(logs, many=True).data,
                },
            }
        )


class AdminRequestListView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def get(self, request):
        qs = (
            AdvertisingRequest.objects.select_related("user", "store", "product", "media")
            .prefetch_related("placement_rows", "approvals")
            .order_by("-created_at")
        )
        status_filter = request.query_params.get("status")
        if status_filter:
            qs = qs.filter(status=status_filter)
        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(headline__icontains=search)
                | Q(user__email__icontains=search)
                | Q(user__full_name__icontains=search)
            )
        return _paginate(
            request,
            qs,
            AdminRequestSerializer,
            context={"request": request, "show_reviewer": True},
        )


class AdminRequestDetailView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def get(self, request, request_id):
        obj = get_object_or_404(
            AdvertisingRequest.objects.select_related(
                "user", "store", "product", "media", "user__advertising_wallet"
            ).prefetch_related("placement_rows", "approvals"),
            pk=request_id,
        )
        data = AdminRequestSerializer(
            obj, context={"request": request, "show_reviewer": True}
        ).data
        campaign = getattr(obj, "campaign", None)
        data["campaign"] = (
            AdminCampaignSerializer(campaign, context={"request": request}).data
            if campaign is not None
            else None
        )
        data["meta_status"] = meta_configuration_status(services.get_effective_configuration())
        return Response(data)


class AdminRequestDecisionView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def post(self, request, request_id):
        serializer = DecisionSerializer(data=request.data)
        if not serializer.is_valid():
            return _validation_error(serializer)
        try:
            services.decide_request(
                request_id=request_id,
                actor=request.user,
                decision=serializer.validated_data["decision"],
                reason=serializer.validated_data.get("reason", ""),
                http_request=request,
            )
        except AdvertisingRequest.DoesNotExist:
            return Response(
                {"error": "Request not found.", "code": "not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )
        except services.AdsError as exc:
            return _error(exc)
        obj = get_object_or_404(
            AdvertisingRequest.objects.select_related(
                "user", "store", "product", "media", "user__advertising_wallet"
            ).prefetch_related("placement_rows", "approvals"),
            pk=request_id,
        )
        return Response(
            AdminRequestSerializer(
                obj, context={"request": request, "show_reviewer": True}
            ).data
        )


class AdminRequestSettingsView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def patch(self, request, request_id):
        obj = AdvertisingRequest.objects.filter(pk=request_id).first()
        if obj is None:
            return Response(
                {"error": "Request not found.", "code": "not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )
        serializer = RequestUpdateSerializer(data=request.data, partial=True)
        if not serializer.is_valid():
            return _validation_error(serializer)
        try:
            obj = services.update_request_settings(
                obj, dict(serializer.validated_data), actor=request.user, http_request=request
            )
        except services.AdsError as exc:
            return _error(exc)
        obj = get_object_or_404(
            AdvertisingRequest.objects.select_related(
                "user", "store", "product", "media", "user__advertising_wallet"
            ).prefetch_related("placement_rows", "approvals"),
            pk=obj.pk,
        )
        return Response(
            AdminRequestSerializer(
                obj, context={"request": request, "show_reviewer": True}
            ).data
        )

    def post(self, request, request_id):
        return self.patch(request, request_id)


class AdminRequestLaunchView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def post(self, request, request_id):
        serializer = LaunchSerializer(data=request.data)
        if not serializer.is_valid():
            return _validation_error(serializer)
        try:
            campaign = services.launch_request(
                request_id,
                actor=request.user,
                http_request=request,
                confirm=bool(serializer.validated_data.get("confirm")),
            )
        except AdvertisingRequest.DoesNotExist:
            return Response(
                {"error": "Request not found.", "code": "not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )
        except services.AdsError as exc:
            return _error(exc)
        campaign = (
            AdCampaign.objects.select_related(
                "budget", "ad_set", "creative", "ad", "request", "store", "user"
            )
            .filter(pk=campaign.pk)
            .first()
        )
        return Response(
            AdminCampaignSerializer(campaign, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


# ── Admin: campaigns ─────────────────────────────────────────────────────────


class AdminCampaignListView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def get(self, request):
        qs = (
            AdCampaign.objects.select_related(
                "user", "store", "budget", "ad_set", "creative", "ad", "request", "meta_account"
            )
            .prefetch_related("reports")
            .order_by("-created_at")
        )
        status_filter = request.query_params.get("status")
        if status_filter:
            qs = qs.filter(status=status_filter)
        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(user__email__icontains=search)
                | Q(meta_campaign_id__icontains=search)
            )
        return _paginate(
            request, qs, AdminCampaignSerializer, context={"request": request}
        )


class AdminCampaignDetailView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def get(self, request, campaign_id):
        campaign = get_object_or_404(
            AdCampaign.objects.select_related(
                "user", "store", "budget", "budget__wallet", "ad_set", "creative", "ad",
                "request", "meta_account",
            ).prefetch_related("reports"),
            pk=campaign_id,
        )
        data = AdminCampaignSerializer(campaign, context={"request": request}).data
        data["reports"] = AdvertisingReportSerializer(
            campaign.reports.order_by("-date")[:180], many=True
        ).data
        data["transactions"] = AdminAdvertisingTransactionSerializer(
            AdvertisingTransaction.objects.filter(campaign=campaign)
            .select_related("user", "wallet")
            .order_by("-created_at")[:100],
            many=True,
        ).data
        data["integration_logs"] = MetaIntegrationLogSerializer(
            MetaIntegrationLog.objects.filter(campaign=campaign).order_by("-created_at")[:100],
            many=True,
        ).data
        data["audit_logs"] = AdvertisingAuditLogSerializer(
            AdvertisingAuditLog.objects.filter(
                entity_type="campaign", entity_id=str(campaign.id)
            ).order_by("-created_at")[:100],
            many=True,
        ).data
        data["invoices"] = AdminAdvertisingInvoiceSerializer(
            AdvertisingInvoice.objects.filter(campaign=campaign)
            .select_related("user", "wallet")
            .order_by("-issued_at"),
            many=True,
        ).data
        return Response(data)


class AdminCampaignActionView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    ACTIONS = {
        "pause",
        "resume",
        "stop",
        "complete",
        "retry-publish",
        "sync",
        "refresh-review",
    }

    def post(self, request, campaign_id, action):
        if action not in self.ACTIONS:
            return Response(
                {"error": "Unknown campaign action.", "code": "invalid_action"},
                status=status.HTTP_404_NOT_FOUND,
            )
        campaign = AdCampaign.objects.filter(pk=campaign_id).first()
        if campaign is None:
            return Response(
                {"error": "Campaign not found.", "code": "not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )
        try:
            if action == "pause":
                services.pause_campaign(
                    campaign.id, actor=request.user, reason="admin", http_request=request
                )
            elif action == "resume":
                serializer = ResumeSerializer(data=request.data)
                if not serializer.is_valid():
                    return _validation_error(serializer)
                override = bool(serializer.validated_data.get("override_daily_limit"))
                services.resume_campaign(
                    campaign.id,
                    actor=request.user,
                    http_request=request,
                    ignore_daily_limit=override,
                )
            elif action == "stop":
                services.stop_campaign(campaign.id, actor=request.user, http_request=request)
            elif action == "complete":
                services.complete_campaign(
                    campaign.id, actor=request.user, reason="admin_completed", http_request=request
                )
            elif action == "retry-publish":
                fresh = AdCampaign.objects.get(pk=campaign.id)
                if fresh.status not in (
                    AdCampaign.Status.FAILED,
                    AdCampaign.Status.PUBLISHING,
                ):
                    raise services.AdsError(
                        "Only campaigns whose Meta publishing failed can be retried.",
                        status_code=400,
                        code="invalid_status",
                    )
                AdCampaign.objects.filter(pk=fresh.id).update(
                    status=AdCampaign.Status.PUBLISHING,
                    last_error="",
                    delivery_status="Publishing",
                )
                services.dispatch_publish(fresh.id)
            elif action == "sync":
                outcome = services.sync_campaign(campaign.id)
                campaign = AdCampaign.objects.select_related(
                    "user", "store", "budget", "ad_set", "creative", "ad", "request", "meta_account"
                ).get(pk=campaign.id)
                data = AdminCampaignSerializer(campaign, context={"request": request}).data
                return Response({"outcome": outcome, "campaign": data})
            elif action == "refresh-review":
                outcome = services.refresh_campaign_delivery_status(campaign.id)
                campaign = AdCampaign.objects.select_related(
                    "user", "store", "budget", "ad_set", "creative", "ad", "request", "meta_account"
                ).get(pk=campaign.id)
                data = AdminCampaignSerializer(campaign, context={"request": request}).data
                return Response({"outcome": outcome, "campaign": data})
        except services.AdsError as exc:
            return _error(exc)
        except (meta.MetaError, ImproperlyConfigured) as exc:
            if isinstance(exc, meta.MetaError):
                return _error(
                    services.AdsError(
                        meta.friendly_meta_error(exc), status_code=503, code="meta_error"
                    )
                )
            return _error(exc)
        campaign = AdCampaign.objects.select_related(
            "user", "store", "budget", "ad_set", "creative", "ad", "request", "meta_account"
        ).get(pk=campaign.id)
        return Response(AdminCampaignSerializer(campaign, context={"request": request}).data)


class AdminCampaignSettingsView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def patch(self, request, campaign_id):
        campaign = AdCampaign.objects.select_related("budget").filter(pk=campaign_id).first()
        if campaign is None:
            return Response(
                {"error": "Campaign not found.", "code": "not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )
        serializer = CampaignSettingsSerializer(data=request.data, partial=True)
        if not serializer.is_valid():
            return _validation_error(serializer)
        if "daily_limit" in serializer.validated_data:
            raw = serializer.validated_data["daily_limit"]
            if raw is None:
                limit = None
            else:
                try:
                    limit = services.money(raw)
                except services.AdsError as exc:
                    return _error(exc)
                if limit <= 0 or limit != limit.to_integral_value():
                    return Response(
                        {
                            "error": "Daily limit must be a whole XAF amount greater than zero.",
                            "code": "daily_limit_invalid",
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if limit > campaign.budget_total:
                    return Response(
                        {
                            "error": "Daily limit cannot exceed the campaign's total ad budget.",
                            "code": "daily_limit_invalid",
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
            with transaction.atomic():
                campaign.daily_limit = limit
                campaign.save(update_fields=["daily_limit", "updated_at"])
                budget = getattr(campaign, "budget", None)
                if budget is not None:
                    budget.daily_limit = limit
                    budget.save(update_fields=["daily_limit", "updated_at"])
            services.audit(
                request.user,
                "campaign.daily_limit_updated",
                "campaign",
                campaign.id,
                summary=f"Daily limit set to {limit if limit is not None else 'none'} XAF",
                request=request,
            )
        campaign = AdCampaign.objects.select_related(
            "user", "store", "budget", "ad_set", "creative", "ad", "request", "meta_account"
        ).get(pk=campaign.id)
        return Response(AdminCampaignSerializer(campaign, context={"request": request}).data)


# ── Admin: Meta configuration ────────────────────────────────────────────────


class AdminMetaView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def get(self, request):
        config = services.get_active_configuration() or services.get_effective_configuration()
        logs = MetaIntegrationLog.objects.order_by("-created_at")[:50]
        accounts = MetaAdAccount.objects.select_related("configuration").order_by(
            "-is_default", "name"
        )
        return Response(
            {
                "configuration": MetaBusinessConfigurationSerializer(config).data if config else None,
                "configuration_exists": services.get_active_configuration() is not None,
                "environment": {
                    "has_access_token": bool(getattr(settings, "META_ACCESS_TOKEN", "")),
                    "has_app_secret": bool(getattr(settings, "META_APP_SECRET", "")),
                    "page_id_set": bool(getattr(settings, "META_PAGE_ID", "")),
                    "instagram_user_id_set": bool(getattr(settings, "META_INSTAGRAM_USER_ID", "")),
                    "whatsapp_identity_set": bool(
                        getattr(settings, "META_WHATSAPP_IDENTITY_ID", "")
                        or getattr(settings, "META_WHATSAPP_PHONE_NUMBER", "")
                    ),
                    "graph_api_version": str(getattr(settings, "META_GRAPH_API_VERSION", "v27.0")),
                },
                "meta": services.meta_overview(services.get_active_configuration()),
                "status": meta_configuration_status(config) if config else None,
                "wallet_currency": str(getattr(settings, "ADS_CURRENCY", "XAF")).upper(),
                "accounts": MetaAdAccountSerializer(accounts, many=True).data,
                "fx_rates": AdvertisingFxRateSerializer(
                    AdvertisingFxRate.objects.order_by("-fetched_at", "-created_at")[:50],
                    many=True,
                ).data,
                "placements": catalogue(config),
                "integration_logs": MetaIntegrationLogSerializer(logs, many=True).data,
            }
        )


class AdminMetaConfigView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def patch(self, request):
        serializer = MetaConfigUpdateSerializer(data=request.data, partial=True)
        if not serializer.is_valid():
            return _validation_error(serializer)
        try:
            config = services.save_meta_configuration(
                data=dict(serializer.validated_data),
                actor=request.user,
                http_request=request,
            )
        except (ImproperlyConfigured, services.AdsError) as exc:
            return _error(
                exc
                if isinstance(exc, services.AdsError)
                else services.AdsError(
                    "Ads encryption is not configured correctly. Contact Koraa support.",
                    status_code=503,
                    code="configuration_error",
                )
            )
        return Response(
            MetaBusinessConfigurationSerializer(config).data,
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        return self.patch(request)


class AdminMetaValidateView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def post(self, request):
        result = tasks.check_meta_health()
        config = services.get_active_configuration()
        return Response(
            {
                "result": result,
                "configuration": (
                    MetaBusinessConfigurationSerializer(config).data if config else None
                ),
            },
            status=status.HTTP_200_OK if result.get("ok") else status.HTTP_400_BAD_REQUEST,
        )


class AdminMetaSyncAccountsView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def post(self, request):
        try:
            result = services.sync_meta_accounts(actor=request.user, http_request=request)
        except services.AdsError as exc:
            return _error(exc)
        accounts = MetaAdAccount.objects.select_related("configuration").order_by(
            "-is_default", "name"
        )
        return Response(
            {
                "result": result,
                "accounts": MetaAdAccountSerializer(accounts, many=True).data,
            }
        )


class AdminMetaAccountDefaultView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def post(self, request, account_id):
        try:
            account = services.set_default_meta_account(
                account_id, actor=request.user, http_request=request
            )
        except services.AdsError as exc:
            return _error(exc)
        return Response(MetaAdAccountSerializer(account).data)


class AdminMetaFxRatesView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def get(self, request):
        rates = AdvertisingFxRate.objects.order_by("-fetched_at", "-created_at")[:100]
        return Response(
            {
                "rates": AdvertisingFxRateSerializer(rates, many=True).data,
                "wallet_currency": str(getattr(settings, "ADS_CURRENCY", "XAF")).upper(),
            }
        )

    def post(self, request):
        serializer = AdvertisingFxRateCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return _validation_error(serializer)
        try:
            rate = services.create_fx_rate(
                data=dict(serializer.validated_data),
                actor=request.user,
                http_request=request,
            )
        except services.AdsError as exc:
            return _error(exc)
        return Response(
            AdvertisingFxRateSerializer(rate).data,
            status=status.HTTP_201_CREATED,
        )


class AdminMetaFxRateDetailView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def patch(self, request, rate_id):
        obj = AdvertisingFxRate.objects.filter(pk=rate_id).first()
        if obj is None:
            return Response(
                {"error": "FX rate not found.", "code": "not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )
        if "is_active" not in request.data:
            return Response(
                {"error": "is_active is required.", "code": "validation_error"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            obj = services.set_fx_rate_active(
                rate_id,
                bool(request.data.get("is_active")),
                actor=request.user,
                http_request=request,
            )
        except services.AdsError as exc:
            return _error(exc)
        return Response(AdvertisingFxRateSerializer(obj).data)


class AdminMetaLogsView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def get(self, request):
        qs = MetaIntegrationLog.objects.select_related(
            "configuration", "ad_account", "campaign"
        ).order_by("-created_at")
        action_filter = request.query_params.get("action")
        if action_filter:
            qs = qs.filter(action=action_filter)
        ok_filter = request.query_params.get("ok")
        if ok_filter in ("true", "1"):
            qs = qs.filter(ok=True)
        elif ok_filter in ("false", "0"):
            qs = qs.filter(ok=False)
        return _paginate(
            request, qs, MetaIntegrationLogSerializer, context={"request": request}
        )


# ── Admin: finance / reports / audit ─────────────────────────────────────────


class AdminWalletListView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def get(self, request):
        qs = AdvertisingWallet.objects.select_related("user").order_by("-balance", "-updated_at")
        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(user__email__icontains=search) | Q(user__full_name__icontains=search)
            )
        return _paginate(request, qs, AdminWalletSerializer, context={"request": request})


class AdminWalletRefundView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def post(self, request, wallet_id):
        serializer = RefundSerializer(data=request.data)
        if not serializer.is_valid():
            return _validation_error(serializer)
        wallet = AdvertisingWallet.objects.filter(pk=wallet_id).first()
        if wallet is None:
            return Response(
                {"error": "Wallet not found.", "code": "not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )
        idem = (request.headers.get("Idempotency-Key") or "").strip() or None
        try:
            result = payments.refund_wallet(
                wallet_id=wallet.id,
                amount=serializer.validated_data["amount"],
                phone=serializer.validated_data["phone"],
                actor=request.user,
                reason=serializer.validated_data.get("reason", ""),
                idempotency_key=idem,
            )
        except payments.TopUpError as exc:
            return _error(exc)
        wallet.refresh_from_db()
        return Response(
            {"refund": result, "wallet": WalletSerializer(wallet).data},
            status=(
                status.HTTP_202_ACCEPTED
                if result.get("unresolved")
                else status.HTTP_200_OK
            ),
        )


class AdminFinanceView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def get(self, request):
        wallets = AdvertisingWallet.objects.aggregate(
            total_balance=Sum("balance"),
            total_reserved=Sum("reserved_balance"),
            total_deposited=Sum("total_deposited"),
            total_spent=Sum("total_spent"),
            total_fees=Sum("total_fees"),
            total_refunded=Sum("total_refunded"),
        )
        topups = [
            {
                "status": row["status"],
                "count": row["count"],
                "amount": row["amount"] or Decimal("0"),
            }
            for row in AdvertisingTopUp.objects.values("status").annotate(
                count=Count("id"), amount=Sum("amount")
            )
        ]
        budgets = [
            {
                "status": row["status"],
                "count": row["count"],
                "allocated": row["allocated"] or Decimal("0"),
                "spent": row["spent"] or Decimal("0"),
                "released": row["released"] or Decimal("0"),
            }
            for row in services.AdvertisingBudget.objects.values("status").annotate(
                count=Count("id"),
                allocated=Sum("allocated_amount"),
                spent=Sum("spent_amount"),
                released=Sum("released_amount"),
            )
        ]
        transactions = [
            {
                "kind": row["kind"],
                "count": row["count"],
                "amount": row["amount"] or Decimal("0"),
            }
            for row in AdvertisingTransaction.objects.filter(
                status=AdvertisingTransaction.Status.COMPLETED
            )
            .values("kind")
            .annotate(count=Count("id"), amount=Sum("amount"))
        ]
        pending_topups = AdvertisingTopUp.objects.filter(
            status__in=[
                AdvertisingTopUp.Status.INITIATED,
                AdvertisingTopUp.Status.PENDING,
                AdvertisingTopUp.Status.UNRESOLVED,
            ]
        )
        return Response(
            {
                "wallets": {
                    "total_balance": wallets["total_balance"] or Decimal("0"),
                    "total_reserved": wallets["total_reserved"] or Decimal("0"),
                    "total_deposited": wallets["total_deposited"] or Decimal("0"),
                    "total_spent": wallets["total_spent"] or Decimal("0"),
                    "total_fees": wallets["total_fees"] or Decimal("0"),
                    "total_refunded": wallets["total_refunded"] or Decimal("0"),
                },
                "topups": topups,
                "pending_topups": {
                    "count": pending_topups.count(),
                    "amount": pending_topups.aggregate(total=Sum("amount"))["total"] or Decimal("0"),
                },
                "budgets": budgets,
                "transactions": transactions,
                "currency": str(getattr(settings, "ADS_CURRENCY", "XAF")).upper(),
                "refunds_enabled": bool(getattr(settings, "ADS_ENABLE_REFUNDS", False)),
            }
        )


class AdminTransactionListView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def get(self, request):
        qs = AdvertisingTransaction.objects.select_related(
            "user", "wallet", "campaign", "request", "budget"
        ).order_by("-created_at")
        for field in ("kind", "status"):
            value = request.query_params.get(field)
            if value:
                qs = qs.filter(**{field: value})
        campaign = request.query_params.get("campaign")
        if campaign:
            qs = qs.filter(campaign_id=campaign)
        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(user__email__icontains=search)
        return _paginate(
            request,
            qs,
            AdminAdvertisingTransactionSerializer,
            context={"request": request},
        )


class AdminInvoiceListView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def get(self, request):
        qs = AdvertisingInvoice.objects.select_related(
            "user", "wallet", "request", "campaign", "transaction"
        ).order_by("-issued_at")
        kind = request.query_params.get("kind")
        if kind:
            qs = qs.filter(kind=kind)
        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(number__icontains=search) | Q(user__email__icontains=search)
            )
        return _paginate(
            request,
            qs,
            AdminAdvertisingInvoiceSerializer,
            context={"request": request},
        )


class AdminTopUpListView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def get(self, request):
        qs = AdvertisingTopUp.objects.select_related("user", "wallet").order_by("-created_at")
        status_filter = request.query_params.get("status")
        if status_filter:
            qs = qs.filter(status=status_filter)
        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(user__email__icontains=search)
        context = {"request": request}
        paginator = AdsPagination()
        page = paginator.paginate_queryset(qs, request)
        results = [
            {
                **AdvertisingTopUpSerializer(t).data,
                "user": {
                    "id": str(t.user_id),
                    "email": t.user.email,
                    "full_name": t.user.full_name,
                },
                "wallet_id": str(t.wallet_id),
            }
            for t in page
        ]
        return Response(
            {
                "count": paginator.page.paginator.count,
                "next": paginator.get_next_link(),
                "previous": paginator.get_previous_link(),
                "results": results,
            }
        )


class AdminReportView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def get(self, request):
        qs = AdvertisingReport.objects.select_related("campaign", "campaign__user")
        start = request.query_params.get("start")
        end = request.query_params.get("end")
        campaign_id = request.query_params.get("campaign")
        if start:
            qs = qs.filter(date__gte=start)
        if end:
            qs = qs.filter(date__lte=end)
        if campaign_id:
            qs = qs.filter(campaign_id=campaign_id)
        totals = qs.aggregate(
            impressions=Sum("impressions"),
            reach=Sum("reach"),
            clicks=Sum("clicks"),
            link_clicks=Sum("link_clicks"),
            spend=Sum("spend"),
            billable_spend=Sum("billable_spend"),
            overage_amount=Sum("overage_amount"),
        )
        impressions = totals["impressions"] or 0
        clicks = totals["clicks"] or 0
        spend = totals["spend"] or Decimal("0")
        summary = {
            "impressions": impressions,
            "reach_sum": totals["reach"] or 0,
            "clicks": clicks,
            "link_clicks": totals["link_clicks"] or 0,
            "spend": spend,
            "billable_spend": totals["billable_spend"] or Decimal("0"),
            "overage_amount": totals["overage_amount"] or Decimal("0"),
            "ctr": round(clicks / impressions, 6) if impressions else 0.0,
            "cpc": round(float(spend) / clicks, 2) if clicks else 0.0,
        }
        daily = [
            {
                "date": row["date"],
                "impressions": row["impressions"] or 0,
                "clicks": row["clicks"] or 0,
                "spend": row["spend"] or Decimal("0"),
                "billable_spend": row["billable_spend"] or Decimal("0"),
            }
            for row in qs.values("date")
            .annotate(
                impressions=Sum("impressions"),
                clicks=Sum("clicks"),
                spend=Sum("spend"),
                billable_spend=Sum("billable_spend"),
            )
            .order_by("date")
        ]
        campaigns = [
            {
                "campaign_id": str(row["campaign__id"]),
                "campaign_name": row["campaign__name"],
                "user_email": row["campaign__user__email"],
                "impressions": row["impressions"] or 0,
                "clicks": row["clicks"] or 0,
                "spend": row["spend"] or Decimal("0"),
                "billable_spend": row["billable_spend"] or Decimal("0"),
                "overage_amount": row["overage_amount"] or Decimal("0"),
            }
            for row in qs.values(
                "campaign__id", "campaign__name", "campaign__user__email"
            )
            .annotate(
                impressions=Sum("impressions"),
                clicks=Sum("clicks"),
                spend=Sum("spend"),
                billable_spend=Sum("billable_spend"),
                overage_amount=Sum("overage_amount"),
            )
            .order_by("-spend")
        ]
        return Response({"summary": summary, "daily": daily, "campaigns": campaigns})


class AdminAuditLogView(APIView):
    permission_classes = [IsAuthenticated, IsAdsAdmin]

    def get(self, request):
        qs = AdvertisingAuditLog.objects.select_related("actor").order_by("-created_at")
        action = request.query_params.get("action")
        entity_type = request.query_params.get("entity_type")
        entity_id = request.query_params.get("entity_id")
        if action:
            qs = qs.filter(action__icontains=action)
        if entity_type:
            qs = qs.filter(entity_type=entity_type)
        if entity_id:
            qs = qs.filter(entity_id=entity_id)
        return _paginate(
            request, qs, AdvertisingAuditLogSerializer, context={"request": request}
        )
