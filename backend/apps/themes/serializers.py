"""
Themes serializers.
"""

from __future__ import annotations

import json
import re
import uuid
from decimal import Decimal, InvalidOperation

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import models as django_models
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from apps.common.media_urls import signed_media_url
from apps.themes.models import (
    Theme,
    Template,
    TemplateVersion,
    TemplatePurchase,
    TemplateReview,
)
from apps.themes.scanner import (
    TemplatePackageRejected,
    sanitize_image_bytes,
    scan_template_package,
    scan_text_for_unsafe,
    slugify_name,
)

User = get_user_model()

_VERSION_RE = re.compile(r"^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$")
_ALLOWED_CONFIG_FIELDS = {
    "primary_color",
    "secondary_color",
    "accent_color",
    "background_color",
    "text_color",
    "font",
    "heading_font",
    "button_style",
    "product_card_style",
    "layout",
    "navigation",
    "footer",
    "announcement_bar",
}


def _absolute_url(url: str | None, request) -> str | None:
    if not url:
        return None
    if url.startswith(("http://", "https://")):
        return url
    if request is not None and url.startswith("/"):
        return request.build_absolute_uri(url)
    return url


def _signed_stored_name(name: str) -> str | None:
    """Sign a stored filename the same way a FieldFile would be signed."""
    if not name:
        return None
    field = Template._meta.get_field("thumbnail")
    fieldfile = django_models.fields.files.FieldFile(None, field, name)
    return signed_media_url(fieldfile)


class ThemeSerializer(serializers.ModelSerializer):
    """Serializer for Theme (existing)."""

    class Meta:
        model = Theme
        fields = [
            "id",
            "name",
            "slug",
            "description",
            "category",
            "preview_image",
            "preview_url",
            "config_schema",
            "default_config",
            "is_free",
            "is_active",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]


class TemplateAuthorSerializer(serializers.ModelSerializer):
    """Minimal user info for template author."""

    first_name = serializers.SerializerMethodField()
    last_name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "email", "full_name", "first_name", "last_name"]
        read_only_fields = fields

    @staticmethod
    def _name_parts(obj):
        return (obj.full_name or "").strip().split(None, 1)

    def get_first_name(self, obj):
        parts = self._name_parts(obj)
        return parts[0] if parts else ""

    def get_last_name(self, obj):
        parts = self._name_parts(obj)
        return parts[1] if len(parts) > 1 else ""


class TemplateOwnershipMixin:
    """Shared ownership / purchase lookups for template serializers."""

    def _request_user(self):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        return user if user is not None and user.is_authenticated else None

    def _purchased_ids(self) -> set:
        if not hasattr(self, "_purchased_ids_cache"):
            user = self._request_user()
            if user is None:
                self._purchased_ids_cache = set()
            else:
                self._purchased_ids_cache = set(
                    TemplatePurchase.objects.filter(
                        user=user, status=TemplatePurchase.Status.COMPLETED
                    ).values_list("template_id", flat=True)
                )
        return self._purchased_ids_cache

    def get_is_purchased(self, obj) -> bool:
        user = self._request_user()
        if user is None:
            return False
        return obj.id in self._purchased_ids()

    def get_is_author(self, obj) -> bool:
        user = self._request_user()
        return bool(user is not None and obj.author_id == user.id)

    def _thumbnail_url(self, obj):
        request = self.context.get("request")
        return _absolute_url(signed_media_url(obj.thumbnail), request)


class TemplateListSerializer(TemplateOwnershipMixin, serializers.ModelSerializer):
    """Template list view (gallery)."""

    author = TemplateAuthorSerializer(read_only=True)
    thumbnail = serializers.SerializerMethodField()
    is_purchased = serializers.SerializerMethodField()
    is_author = serializers.SerializerMethodField()

    class Meta:
        model = Template
        fields = [
            "id",
            "slug",
            "name",
            "description",
            "author",
            "template_type",
            "category",
            "tags",
            "thumbnail",
            "demo_url",
            "version",
            "is_free",
            "price",
            "currency",
            "status",
            "scan_status",
            "is_featured",
            "is_verified",
            "downloads",
            "installations",
            "rating_average",
            "rating_count",
            "features",
            "is_purchased",
            "is_author",
            "created_at",
            "published_at",
        ]
        read_only_fields = fields

    def get_thumbnail(self, obj):
        return self._thumbnail_url(obj)


class TemplateDetailSerializer(TemplateOwnershipMixin, serializers.ModelSerializer):
    """Template detail view."""

    author = TemplateAuthorSerializer(read_only=True)
    thumbnail = serializers.SerializerMethodField()
    screenshots = serializers.SerializerMethodField()
    is_purchased = serializers.SerializerMethodField()
    is_author = serializers.SerializerMethodField()
    scan_report = serializers.SerializerMethodField()
    latest_version = serializers.SerializerMethodField()
    review_summary = serializers.SerializerMethodField()

    class Meta:
        model = Template
        fields = [
            "id",
            "slug",
            "name",
            "description",
            "author",
            "template_type",
            "category",
            "tags",
            "thumbnail",
            "screenshots",
            "demo_url",
            "version",
            "repository_url",
            "homepage_url",
            "documentation_url",
            "is_free",
            "price",
            "currency",
            "status",
            "scan_status",
            "scan_report",
            "scanned_at",
            "is_featured",
            "is_verified",
            "config_schema",
            "default_config",
            "section_presets",
            "features",
            "requirements",
            "downloads",
            "installations",
            "rating_average",
            "rating_count",
            "is_purchased",
            "is_author",
            "latest_version",
            "review_summary",
            "created_at",
            "updated_at",
            "published_at",
        ]
        # Everything the marketplace exposes is set by the scanner or staff.
        # The author-facing edit controls write a narrow subset via the upload
        # form; `package_file` is never returned in serialized data.
        read_only_fields = fields

    def get_thumbnail(self, obj):
        return self._thumbnail_url(obj)

    def get_screenshots(self, obj):
        request = self.context.get("request")
        result = []
        for value in obj.screenshots or []:
            if not isinstance(value, str) or not value:
                continue
            if value.startswith(("http://", "https://", "/")):
                result.append(_absolute_url(value, request))
            else:
                result.append(
                    _absolute_url(_signed_stored_name(value), request)
                )
        return [url for url in result if url]

    def get_scan_report(self, obj):
        user = self._request_user()
        if user is not None and (user.is_staff or obj.author_id == user.id):
            return obj.scan_report or {}
        return None

    def get_latest_version(self, obj):
        latest = obj.versions.first()
        if latest:
            return {
                "version": latest.version,
                "changelog": latest.changelog,
                "created_at": latest.created_at,
            }
        return None

    def get_review_summary(self, obj):
        reviews = obj.reviews.filter(is_visible=True)
        breakdown = {
            f"rating_{rating}": reviews.filter(rating=rating).count()
            for rating in range(1, 6)
        }
        return {
            "total": obj.rating_count,
            "average": obj.rating_average,
            "breakdown": breakdown,
        }


class TemplateCreateSerializer(serializers.Serializer):
    """Upload a template package.

    The manifest inside the ZIP is the source of truth for the design
    (config, colours, fonts, layout, sections) and is validated by the
    security scanner before anything is saved. Form fields may override
    display metadata (name, description, price, category, tags…) but never
    the design payload.
    """

    name = serializers.CharField(required=False, allow_blank=True, max_length=100)
    description = serializers.CharField(required=False, allow_blank=True)
    template_type = serializers.ChoiceField(
        choices=Template.TemplateType.choices, required=False
    )
    category = serializers.ChoiceField(choices=Theme.Category.choices, required=False)
    tags = serializers.JSONField(required=False)
    features = serializers.JSONField(required=False)
    price = serializers.DecimalField(
        max_digits=10, decimal_places=2, required=False, min_value=Decimal("0")
    )
    currency = serializers.CharField(required=False, max_length=3)
    is_free = serializers.BooleanField(required=False)
    version = serializers.CharField(required=False, max_length=20)
    demo_url = serializers.URLField(required=False, allow_blank=True, max_length=200)
    homepage_url = serializers.URLField(required=False, allow_blank=True, max_length=200)
    documentation_url = serializers.URLField(required=False, allow_blank=True, max_length=200)
    repository_url = serializers.URLField(required=False, allow_blank=True, max_length=200)
    thumbnail = serializers.FileField(required=False, write_only=True)
    preview_images = serializers.ListField(
        child=serializers.FileField(), required=False, write_only=True
    )
    screenshots = serializers.JSONField(required=False)
    source_files = serializers.FileField(required=False, write_only=True)
    package_file = serializers.FileField(required=False, write_only=True)

    # ── multipart helpers ────────────────────────────────────────────────
    def to_internal_value(self, data):
        mutable = {}
        for key in data.keys():
            values = data.getlist(key) if hasattr(data, "getlist") else [data.get(key)]
            if key in ("tags", "features", "screenshots"):
                raw = values[-1] if values else None
                if isinstance(raw, str):
                    stripped = raw.strip()
                    if not stripped:
                        parsed = []
                    else:
                        try:
                            parsed = json.loads(stripped)
                        except json.JSONDecodeError:
                            if key in ("tags", "features"):
                                parsed = [
                                    item.strip()
                                    for item in stripped.split(",")
                                    if item.strip()
                                ]
                            else:
                                raise serializers.ValidationError(
                                    {key: "Must be a JSON list."}
                                )
                    if not isinstance(parsed, list):
                        raise serializers.ValidationError({key: "Must be a list."})
                    mutable[key] = parsed
                else:
                    mutable[key] = raw
            elif key == "preview_images":
                mutable[key] = data.getlist(key)
            else:
                mutable[key] = values[-1] if values else None
        return super().to_internal_value(mutable)

    def validate_tags(self, value):
        if not isinstance(value, list):
            raise serializers.ValidationError("Must be a list of strings.")
        return [str(v).strip()[:30] for v in value if str(v).strip()][:10]

    def validate_features(self, value):
        if not isinstance(value, list):
            raise serializers.ValidationError("Must be a list of strings.")
        return [str(v).strip()[:120] for v in value if str(v).strip()][:20]

    def validate_screenshots(self, value):
        if not isinstance(value, list):
            raise serializers.ValidationError("Must be a list of URLs.")
        return [str(v).strip() for v in value if str(v).strip()][:8]

    def validate(self, attrs):
        package = attrs.get("source_files") or attrs.get("package_file")
        if package is None:
            raise serializers.ValidationError(
                {"source_files": "A template ZIP package is required."}
            )
        if package.size > 20 * 1024 * 1024:
            raise serializers.ValidationError(
                {"source_files": "The package exceeds the 20 MB limit."}
            )
        if attrs.get("price") is not None and attrs.get("price") > 0:
            if attrs.get("price") < Decimal("1000.00"):
                raise serializers.ValidationError(
                    {"price": "Paid templates must cost at least 1,000 XAF."}
                )
        attrs["_package_upload"] = package
        return attrs

    # ── helpers ──────────────────────────────────────────────────────────
    @staticmethod
    def _unique_slug(name: str) -> str:
        base = slugify_name(name)
        candidate = base
        index = 2
        while Template.objects.filter(slug=candidate).exists():
            suffix = f"-{index}"
            candidate = f"{base[:100 - len(suffix)]}{suffix}"
            index += 1
        return candidate

    @staticmethod
    def _save_image(name: str, data: bytes, ext: str, folder: str) -> str:
        storage_name = f"{folder}/{uuid.uuid4().hex}{ext}"
        return default_storage.save(storage_name, ContentFile(data))

    def _store_uploaded_image(self, uploaded, folder: str) -> tuple[str, str]:
        data = uploaded.read()
        clean_bytes, ext = sanitize_image_bytes(data, uploaded.name or "image")
        stored_name = self._save_image(uploaded.name, clean_bytes, ext, folder)
        return stored_name, ext

    @staticmethod
    def _ext_for_image(image_name: str) -> str:
        suffix = image_name.rsplit(".", 1)[-1].lower()
        if suffix in ("jpg", "jpeg"):
            return ".jpg"
        return ".png"

    @transaction.atomic
    def create(self, validated_data):
        request = self.context["request"]
        package_upload = validated_data.pop("_package_upload")
        validated_data.pop("source_files", None)
        validated_data.pop("package_file", None)
        thumbnail_upload = validated_data.pop("thumbnail", None)
        preview_upload = validated_data.pop("preview_images", None) or []
        form_screenshots = validated_data.pop("screenshots", None)

        raw_bytes = package_upload.read()
        scan = scan_template_package(raw_bytes, package_upload.name or "package.zip")
        manifest = scan.manifest

        def pick(key, manifest_key=None, default=None):
            if key in validated_data and validated_data[key] not in (None, ""):
                return validated_data[key]
            value = manifest.get(manifest_key or key, default)
            return default if value in (None, "") else value

        name = pick("name") or manifest["name"]
        name = name.strip()[:100]
        description = pick("description", default="") or ""
        template_type = pick("template_type", default=Template.TemplateType.FULL_SITE)
        category = pick("category", default=Theme.Category.GENERAL)
        tags = pick("tags", default=[])
        features = pick("features", default=[])
        version = pick("version", default="1.0.0")
        if not isinstance(version, str) or not _VERSION_RE.match(version) or len(version) > 20:
            raise serializers.ValidationError(
                {"version": "Version must look like 1.0.0."}
            )
        currency = str(pick("currency", default="XAF") or "XAF").upper()[:3]
        price = validated_data.get("price")
        is_free_value = validated_data.get("is_free")
        if price is None:
            price = Decimal("0.00")
        price = Decimal(price)
        if is_free_value is None:
            is_free = price <= 0
        else:
            is_free = bool(is_free_value)
        if is_free:
            price = Decimal("0.00")
        elif price < Decimal("1000.00"):
            raise serializers.ValidationError(
                {"price": "Paid templates must cost at least 1,000 XAF."}
            )

        # Form-supplied metadata is displayed alongside manifest text, so it
        # gets the same injection-pattern check as the scanned files.
        for label, value in (
            ("name", name),
            ("description", description),
            ("version", version),
        ):
            unsafe = scan_text_for_unsafe(value, field_name=label)
            if unsafe:
                raise serializers.ValidationError({"detail": unsafe})
        for label, values in (("tags", tags), ("features", features)):
            for item in values:
                unsafe = scan_text_for_unsafe(str(item), field_name=label)
                if unsafe:
                    raise serializers.ValidationError({"detail": unsafe})

        # ── preview images from the package ─────────────────────────────
        images_by_name = {img["name"]: img for img in scan.images}
        stored_screenshots: list[str] = []

        manifest_shot_values = manifest.get("screenshots") or []
        package_shot_images = []
        for value in manifest_shot_values:
            if value in images_by_name:
                package_shot_images.append(images_by_name[value])
            elif value.startswith(("http://", "https://", "/")):
                stored_screenshots.append(value)
        chosen_preview_images = (package_shot_images or list(scan.images))[:8]
        for chosen in chosen_preview_images:
            if len(stored_screenshots) >= 8:
                break
            ext = self._ext_for_image(chosen["name"])
            stored_name = self._save_image(
                chosen["name"], chosen["data"], ext, "templates/screenshots"
            )
            stored_screenshots.append(stored_name)

        # Uploads made through the form are also sanitised and kept.
        if preview_upload:
            for uploaded in preview_upload[:8]:
                if len(stored_screenshots) >= 8:
                    break
                stored_name, _ = self._store_uploaded_image(
                    uploaded, "templates/screenshots"
                )
                stored_screenshots.append(stored_name)
        if form_screenshots:
            for value in form_screenshots:
                if value not in stored_screenshots:
                    stored_screenshots.append(value)

        # ── thumbnail ────────────────────────────────────────────────────
        thumbnail_name = ""
        if thumbnail_upload is not None:
            data = thumbnail_upload.read()
            clean_bytes, ext = sanitize_image_bytes(
                data, thumbnail_upload.name or "thumbnail"
            )
            thumbnail_name = self._save_image(
                thumbnail_upload.name, clean_bytes, ext, "templates/thumbnails"
            )
        else:
            # First bundled preview image doubles as the card thumbnail so a
            # package never appears blank in the marketplace.
            fallback_image = (
                package_shot_images[0]
                if package_shot_images
                else (scan.images[0] if scan.images else None)
            )
            if fallback_image is not None:
                ext = self._ext_for_image(fallback_image["name"])
                thumbnail_name = self._save_image(
                    fallback_image["name"],
                    fallback_image["data"],
                    ext,
                    "templates/thumbnails",
                )

        config = {
            key: value
            for key, value in (scan.config or {}).items()
            if key in _ALLOWED_CONFIG_FIELDS
        }

        slug = self._unique_slug(name)
        template = Template(
            slug=slug,
            name=name,
            description=description,
            author=request.user,
            template_type=template_type,
            category=category,
            tags=tags,
            screenshots=stored_screenshots,
            demo_url=pick("demo_url", default=""),
            homepage_url=pick("homepage_url", default=""),
            documentation_url=pick("documentation_url", default=""),
            repository_url=pick("repository_url", default=""),
            version=version,
            is_free=is_free,
            price=price,
            currency=currency,
            status=Template.Status.PENDING_REVIEW,
            config_schema={},
            default_config=config,
            section_presets=scan.section_presets,
            scan_status=Template.ScanStatus.CLEAN,
            scan_report=scan.report,
            scanned_at=timezone.now(),
            features=features,
            requirements=manifest.get("requirements") or {},
            package_hash=scan.sha256,
            package_url="",
        )
        if thumbnail_name:
            template.thumbnail.name = thumbnail_name
        template.package_file.save(
            f"{slug}.zip", ContentFile(scan.archive_bytes), save=False
        )
        template.save()
        return template


class TemplateVersionSerializer(serializers.ModelSerializer):
    """Template version."""

    class Meta:
        model = TemplateVersion
        fields = [
            "id",
            "version",
            "changelog",
            "migration_guide",
            "is_breaking_change",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]


class TemplatePurchaseSerializer(serializers.ModelSerializer):
    """Template purchase."""

    template = TemplateListSerializer(read_only=True)

    class Meta:
        model = TemplatePurchase
        fields = [
            "id",
            "template",
            "store",
            "amount_paid",
            "currency",
            "status",
            "license_key",
            "purchased_at",
        ]
        read_only_fields = fields


class TemplateReviewSerializer(serializers.ModelSerializer):
    """Template review."""

    user = TemplateAuthorSerializer(read_only=True)

    class Meta:
        model = TemplateReview
        fields = [
            "id",
            "user",
            "rating",
            "title",
            "comment",
            "is_verified_purchase",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "user", "is_verified_purchase", "created_at", "updated_at"]

    def create(self, validated_data):
        validated_data["user"] = self.context["request"].user
        validated_data["template"] = self.context["template"]
        validated_data["is_verified_purchase"] = TemplatePurchase.objects.filter(
            template=validated_data["template"],
            user=validated_data["user"],
            status=TemplatePurchase.Status.COMPLETED,
        ).exists()
        return super().create(validated_data)


class TemplateReviewCreateSerializer(serializers.ModelSerializer):
    """Create template review."""

    class Meta:
        model = TemplateReview
        fields = ["rating", "title", "comment", "store"]

    def validate_rating(self, value):
        if value < 1 or value > 5:
            raise serializers.ValidationError("Rating must be between 1 and 5")
        return value
