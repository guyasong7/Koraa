"""
Themes & Templates API views.
"""

from __future__ import annotations

import logging

from django.core import signing
from django.db.models import F, Q, Sum
from django.http import FileResponse
from django.urls import reverse
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response

from apps.themes.models import (
    Template,
    TemplatePurchase,
    TemplateReview,
    Theme,
)
from apps.themes.scanner import TemplatePackageRejected
from apps.themes.serializers import (
    TemplateAuthorSerializer,
    TemplateCreateSerializer,
    TemplateDetailSerializer,
    TemplateListSerializer,
    TemplatePurchaseSerializer,
    TemplateReviewCreateSerializer,
    TemplateReviewSerializer,
    TemplateVersionSerializer,
    ThemeSerializer,
)

logger = logging.getLogger(__name__)

PACKAGE_DOWNLOAD_SALT = "koraa.template.package.v1"
PACKAGE_DOWNLOAD_TTL = 600


class TemplatePagination(PageNumberPagination):
    page_size = 12
    page_size_query_param = "page_size"
    max_page_size = 48


class IsAuthorOrStaff(permissions.BasePermission):
    """Only template author or staff can modify."""

    def has_object_permission(self, request, view, obj):
        if request.method in permissions.SAFE_METHODS:
            return True
        return obj.author_id == request.user.id or request.user.is_staff


class ThemeViewSet(viewsets.ReadOnlyModelViewSet):
    """Platform-managed themes (read-only for merchants)."""

    queryset = Theme.objects.filter(is_active=True)
    serializer_class = ThemeSerializer
    permission_classes = [permissions.AllowAny]
    lookup_field = "slug"
    filter_backends = [DjangoFilterBackend, SearchFilter]
    filterset_fields = ["category", "is_free"]
    search_fields = ["name", "description"]


def _make_package_token(template: Template, user) -> str:
    return signing.dumps(
        {
            "t": str(template.pk),
            "u": str(user.pk),
            "h": template.package_hash or "",
        },
        salt=PACKAGE_DOWNLOAD_SALT,
        compress=True,
    )


class TemplateViewSet(viewsets.ModelViewSet):
    """Storefront template marketplace API."""

    queryset = Template.objects.select_related("author")
    permission_classes = [permissions.AllowAny]
    pagination_class = TemplatePagination
    lookup_field = "slug"
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = [
        "template_type",
        "category",
        "is_free",
        "is_featured",
        "is_verified",
    ]
    search_fields = ["name", "description", "tags"]
    ordering_fields = [
        "downloads",
        "rating_average",
        "created_at",
        "price",
        "installations",
    ]
    ordering = ["-is_featured", "-rating_average", "-downloads", "-created_at"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Template.objects.none()
        user = self.request.user
        base = Template.objects.select_related("author")
        if self.action == "list":
            return base.filter(
                status=Template.Status.APPROVED,
                scan_status=Template.ScanStatus.CLEAN,
            )
        if self.action in ("update", "partial_update", "destroy"):
            if user.is_authenticated and user.is_staff:
                return base
            if user.is_authenticated:
                return base.filter(author=user)
            return base.none()
        if self.action in ("retrieve", "purchase", "download", "reviews", "versions"):
            if user.is_authenticated:
                if user.is_staff:
                    return base
                return base.filter(
                    Q(status=Template.Status.APPROVED,
                      scan_status=Template.ScanStatus.CLEAN)
                    | Q(author=user)
                )
            return base.filter(
                status=Template.Status.APPROVED,
                scan_status=Template.ScanStatus.CLEAN,
            )
        return base

    def get_serializer_class(self):
        if self.action in ("list", "my_uploads"):
            return TemplateListSerializer
        if self.action == "create":
            return TemplateCreateSerializer
        return TemplateDetailSerializer

    def get_permissions(self):
        if self.action in (
            "create",
            "purchase",
            "download",
            "my_templates",
            "my_uploads",
            "stats",
        ):
            return [permissions.IsAuthenticated()]
        if self.action in ("update", "partial_update", "destroy"):
            return [permissions.IsAuthenticated(), IsAuthorOrStaff()]
        if self.action == "reviews" and self.request.method == "POST":
            return [permissions.IsAuthenticated()]
        return [permissions.AllowAny()]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(
            data=request.data, context=self.get_serializer_context()
        )
        serializer.is_valid(raise_exception=True)
        try:
            template = serializer.save()
        except TemplatePackageRejected as exc:
            return Response(
                {"detail": exc.detail, "scan_report": exc.report},
                status=status.HTTP_400_BAD_REQUEST,
            )
        output = TemplateDetailSerializer(
            template, context=self.get_serializer_context()
        ).data
        return Response(output, status=status.HTTP_201_CREATED)

    def perform_destroy(self, instance):
        # Best-effort cleanup of the private stored files.
        for field_name in ("package_file", "thumbnail"):
            fieldfile = getattr(instance, field_name, None)
            if fieldfile and fieldfile.name:
                try:
                    fieldfile.storage.delete(fieldfile.name)
                except Exception:  # noqa: BLE001 — DB delete must still succeed
                    logger.warning(
                        "Could not delete template %s file %s",
                        instance.pk,
                        fieldfile.name,
                    )
        instance.delete()

    @action(detail=True, methods=["get"])
    def versions(self, request, slug=None):
        template = self.get_object()
        serializer = TemplateVersionSerializer(template.versions.all(), many=True)
        return Response(serializer.data)

    @action(
        detail=True,
        methods=["post"],
        permission_classes=[permissions.IsAuthenticated],
    )
    def purchase(self, request, slug=None):
        """Obtain a free template or initiate a paid Fapshi purchase."""
        template = self.get_object()

        if template.scan_status != Template.ScanStatus.CLEAN:
            return Response(
                {"detail": "This template has not passed the security scan."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if (
            template.status != Template.Status.APPROVED
            and template.author_id != request.user.id
        ):
            raise NotFound("Template not found or not approved.")

        if template.author_id == request.user.id:
            return Response(
                {
                    "detail": "You authored this template and already have full access.",
                    "status": "owned",
                },
                status=status.HTTP_200_OK,
            )

        store = None
        store_id = request.data.get("store_id")
        if store_id:
            from apps.stores.access import accessible_stores

            try:
                store = accessible_stores(request.user).filter(pk=store_id).first()
            except (ValueError, TypeError):
                return Response(
                    {"detail": "Invalid store id."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if store is None:
                return Response(
                    {"detail": "Store not found."},
                    status=status.HTTP_404_NOT_FOUND,
                )

        if template.is_free:
            purchase, created = TemplatePurchase.objects.get_or_create(
                template=template,
                user=request.user,
                defaults={
                    "amount_paid": 0,
                    "currency": template.currency,
                    "status": TemplatePurchase.Status.COMPLETED,
                    "store": store,
                },
            )
            changed = []
            if purchase.status != TemplatePurchase.Status.COMPLETED:
                purchase.status = TemplatePurchase.Status.COMPLETED
                changed.append("status")
            if store is not None and purchase.store_id != store.id:
                purchase.store = store
                changed.append("store")
            if changed:
                purchase.save(update_fields=changed)
            purchase = TemplatePurchase.objects.select_related(
                "template", "template__author", "store"
            ).get(pk=purchase.pk)
            return Response(
                {
                    "detail": "Template obtained (free).",
                    "status": "completed",
                    "purchase_id": str(purchase.id),
                    "purchase": TemplatePurchaseSerializer(
                        purchase, context=self.get_serializer_context()
                    ).data,
                },
                status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
            )

        phone_number = request.data.get("phone") or request.data.get("phone_number")
        if not phone_number:
            return Response(
                {"detail": "Phone number is required for payment."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from apps.themes.payments import (
            TemplatePurchaseError,
            initiate_template_purchase,
        )

        try:
            result = initiate_template_purchase(
                template=template,
                user=request.user,
                phone_number=str(phone_number),
                store=store,
            )
        except TemplatePurchaseError as exc:
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except Exception:  # noqa: BLE001 — never leak gateway details
            logger.exception("Template purchase initiation failed")
            return Response(
                {"detail": "Payment could not be initiated. Please try again."},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        purchase = (
            TemplatePurchase.objects.select_related(
                "template", "template__author", "store"
            )
            .filter(pk=result.get("purchase_id"))
            .first()
        )
        if purchase is not None:
            result["status"] = purchase.status
            result["license_key"] = purchase.license_key
            result["purchase"] = TemplatePurchaseSerializer(
                purchase, context=self.get_serializer_context()
            ).data

        http_status = (
            status.HTTP_202_ACCEPTED
            if result.get("unavailable")
            else status.HTTP_200_OK
        )
        return Response(result, status=http_status)

    @action(
        detail=True,
        methods=["get"],
        permission_classes=[permissions.IsAuthenticated],
    )
    def download(self, request, slug=None):
        """Issue a short-lived signed download URL for a clean package."""
        template = self.get_object()

        if (
            template.scan_status != Template.ScanStatus.CLEAN
            or not template.package_file
        ):
            return Response(
                {"detail": "Template package is not available for download."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        has_access = (
            request.user.is_staff
            or template.author_id == request.user.id
            or template.is_free
            or TemplatePurchase.objects.filter(
                template=template,
                user=request.user,
                status=TemplatePurchase.Status.COMPLETED,
            ).exists()
        )
        if not has_access:
            return Response(
                {"detail": "Purchase required to download this template."},
                status=status.HTTP_403_FORBIDDEN,
            )

        Template.objects.filter(pk=template.pk).update(downloads=F("downloads") + 1)

        token = _make_package_token(template, request.user)
        path = reverse(
            "template-package-download", kwargs={"template_id": template.pk}
        )
        try:
            size = template.package_file.size
        except Exception:  # noqa: BLE001 — storage may not report size
            size = None
        return Response(
            {
                "download_url": request.build_absolute_uri(path)
                + f"?token={token}",
                "expires_in": PACKAGE_DOWNLOAD_TTL,
                "version": template.version,
                "package_hash": template.package_hash,
                "size": size,
                "filename": f"{template.slug}-{template.version}.zip",
            }
        )

    @action(detail=True, methods=["get", "post"])
    def reviews(self, request, slug=None):
        template = self.get_object()
        if request.method == "GET":
            reviews = template.reviews.filter(is_visible=True).select_related("user")
            serializer = TemplateReviewSerializer(reviews, many=True)
            return Response(serializer.data)

        if not request.user.is_authenticated:
            return Response(
                {"detail": "Authentication required."},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        serializer = TemplateReviewCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if TemplateReview.objects.filter(
            template=template, user=request.user
        ).exists():
            return Response(
                {"detail": "You have already reviewed this template."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        review = TemplateReview.objects.create(
            template=template,
            user=request.user,
            is_verified_purchase=TemplatePurchase.objects.filter(
                template=template,
                user=request.user,
                status=TemplatePurchase.Status.COMPLETED,
            ).exists(),
            **serializer.validated_data,
        )
        return Response(
            TemplateReviewSerializer(review).data,
            status=status.HTTP_201_CREATED,
        )

    @action(
        detail=False,
        methods=["get"],
        permission_classes=[permissions.IsAuthenticated],
    )
    def my_templates(self, request):
        """List templates the current user owns (completed purchases)."""
        purchases = (
            TemplatePurchase.objects.filter(
                user=request.user,
                status=TemplatePurchase.Status.COMPLETED,
            )
            .select_related("template", "template__author", "store")
            .order_by("-purchased_at")
        )
        serializer = TemplatePurchaseSerializer(
            purchases, many=True, context=self.get_serializer_context()
        )
        return Response(serializer.data)

    @action(
        detail=False,
        methods=["get"],
        permission_classes=[permissions.IsAuthenticated],
    )
    def my_uploads(self, request):
        """List templates authored by the current user, including scan state."""
        templates = (
            Template.objects.filter(author=request.user)
            .select_related("author")
            .order_by("-created_at")
        )
        page = self.paginate_queryset(templates)
        if page is not None:
            serializer = TemplateListSerializer(
                page, many=True, context=self.get_serializer_context()
            )
            return self.get_paginated_response(serializer.data)
        serializer = TemplateListSerializer(
            templates, many=True, context=self.get_serializer_context()
        )
        return Response(serializer.data)

    @action(
        detail=False,
        methods=["get"],
        permission_classes=[permissions.IsAuthenticated],
    )
    def stats(self, request):
        """Author stats for current user."""
        templates = Template.objects.filter(author=request.user)
        purchases = TemplatePurchase.objects.filter(
            template__author=request.user,
            status=TemplatePurchase.Status.COMPLETED,
        )
        totals = purchases.aggregate(revenue=Sum("amount_paid"))
        return Response(
            {
                "total_templates": templates.count(),
                "total_downloads": templates.aggregate(total=Sum("downloads"))[
                    "total"
                ]
                or 0,
                "total_sales": purchases.count(),
                "total_revenue": float(totals["revenue"] or 0),
            }
        )


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def template_package_download(request, template_id):
    """Stream the sanitised template ZIP behind a short-lived signed token."""
    token = request.query_params.get("token", "")
    if not token:
        return Response(
            {"detail": "A download token is required."},
            status=status.HTTP_403_FORBIDDEN,
        )
    try:
        payload = signing.loads(
            token, salt=PACKAGE_DOWNLOAD_SALT, max_age=PACKAGE_DOWNLOAD_TTL
        )
    except signing.SignatureExpired:
        return Response(
            {"detail": "This download link has expired. Request a new one."},
            status=status.HTTP_403_FORBIDDEN,
        )
    except signing.BadSignature:
        return Response(
            {"detail": "This download link is invalid."},
            status=status.HTTP_403_FORBIDDEN,
        )

    if str(payload.get("t")) != str(template_id):
        return Response(
            {"detail": "This download link is invalid."},
            status=status.HTTP_403_FORBIDDEN,
        )

    template = Template.objects.filter(pk=template_id).first()
    if (
        template is None
        or template.scan_status != Template.ScanStatus.CLEAN
        or not template.package_file
    ):
        return Response(
            {"detail": "Template package not found."},
            status=status.HTTP_404_NOT_FOUND,
        )
    if payload.get("h") and payload["h"] != template.package_hash:
        return Response(
            {"detail": "The template package has changed. Request a new link."},
            status=status.HTTP_403_FORBIDDEN,
        )

    from apps.accounts.models import User

    user = User.objects.filter(pk=payload.get("u")).first()
    if user is None:
        return Response(
            {"detail": "This download link is invalid."},
            status=status.HTTP_403_FORBIDDEN,
        )
    has_access = (
        user.is_staff
        or template.author_id == user.id
        or template.is_free
        or TemplatePurchase.objects.filter(
            template=template,
            user=user,
            status=TemplatePurchase.Status.COMPLETED,
        ).exists()
    )
    if not has_access:
        return Response(
            {"detail": "Purchase required to download this template."},
            status=status.HTTP_403_FORBIDDEN,
        )

    try:
        handle = template.package_file.open("rb")
    except Exception:  # noqa: BLE001
        logger.exception("Could not open template package %s", template.pk)
        return Response(
            {"detail": "Template package is temporarily unavailable."},
            status=status.HTTP_404_NOT_FOUND,
        )

    response = FileResponse(
        handle,
        as_attachment=True,
        filename=f"{template.slug}-{template.version}.zip",
        content_type="application/zip",
    )
    response["X-Content-Type-Options"] = "nosniff"
    response["Cache-Control"] = "private, no-store"
    return response
