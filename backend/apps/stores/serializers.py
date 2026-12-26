"""Stores serializers."""
from rest_framework import serializers

from apps.merchants.models import Merchant, MerchantStaff
from apps.merchants.utils_helpers import require_own_merchant

from .models import Store
from . import site_settings


class StoreAccessMixin:
    """Resolves the caller's relationship to each store.

    The stores list mixes shops the caller owns with shops shared with them,
    and the two are not interchangeable — only the owner can take a store
    down or invite more people. Without these fields the dashboard has no way
    to tell them apart, so it would either hide owner-only buttons from
    owners or offer them to teammates who get a 403 on click.

    Only the ``get_*`` methods live here. The matching SerializerMethodFields
    are declared on each serializer: DRF collects fields through its
    metaclass, which reads ``_declared_fields`` off the bases, and a plain
    mixin has none — fields declared here would be silently dropped.
    """

    def _caller(self):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        return user if user is not None and user.is_authenticated else None

    def _roles(self):
        """The caller's accepted memberships, as ``(by store, by merchant)``.

        Fetched once and cached on the serializer rather than per store:
        ``many=True`` reuses a single child instance, so this stays one query
        for a list of any length.
        """
        if not hasattr(self, "_role_cache"):
            by_store, by_merchant = {}, {}
            user = self._caller()
            if user is not None:
                rows = MerchantStaff.objects.filter(
                    user=user, status=MerchantStaff.Status.ACCEPTED
                )
                for row in rows:
                    if row.store_id:
                        by_store[row.store_id] = row.role
                    else:  # legacy account-wide invite
                        by_merchant[row.merchant_id] = row.role
            self._role_cache = (by_store, by_merchant)
        return self._role_cache

    def get_is_owner(self, obj) -> bool:
        user = self._caller()
        own = getattr(user, "merchant", None) if user is not None else None
        return own is not None and obj.merchant_id == own.id

    def get_access_role(self, obj) -> str:
        """"owner", or the role label the owner gave this teammate."""
        if self.get_is_owner(obj):
            return "owner"
        by_store, by_merchant = self._roles()
        return by_store.get(obj.id) or by_merchant.get(obj.merchant_id) or ""

    def get_shared_by(self, obj) -> str:
        """The owner's business name, on stores the caller does not own."""
        if self.get_is_owner(obj):
            return ""
        return obj.merchant.business_name if obj.merchant_id else ""


class AppliedTemplateMixin:
    """The marketplace template currently applied to a store, if any."""

    def get_template_applied(self, obj) -> str | None:
        return str(obj.template_applied_id) if obj.template_applied_id else None

    def get_template_applied_name(self, obj) -> str | None:
        applied = obj.template_applied if obj.template_applied_id else None
        return applied.name if applied is not None else None

    def get_template_applied_slug(self, obj) -> str | None:
        applied = obj.template_applied if obj.template_applied_id else None
        return applied.slug if applied is not None else None


class StoreListSerializer(
    AppliedTemplateMixin, StoreAccessMixin, serializers.ModelSerializer
):
    """Lightweight representation for lists."""
    storefront_url = serializers.CharField(read_only=True)
    is_owner = serializers.SerializerMethodField()
    access_role = serializers.SerializerMethodField()
    shared_by = serializers.SerializerMethodField()
    template_applied = serializers.SerializerMethodField()
    template_applied_name = serializers.SerializerMethodField()
    template_applied_slug = serializers.SerializerMethodField()

    class Meta:
        model = Store
        fields = [
            "id", "name", "slug", "tagline", "logo", "status",
            "currency", "country", "storefront_url", "created_at",
            "is_owner", "access_role", "shared_by",
            "template_applied", "template_applied_name", "template_applied_slug",
        ]
        read_only_fields = fields


class StoreDetailSerializer(
    AppliedTemplateMixin, StoreAccessMixin, serializers.ModelSerializer
):
    """Full representation for detail views."""
    storefront_url = serializers.CharField(read_only=True)
    is_live = serializers.BooleanField(read_only=True)
    is_owner = serializers.SerializerMethodField()
    access_role = serializers.SerializerMethodField()
    shared_by = serializers.SerializerMethodField()
    template_applied = serializers.SerializerMethodField()
    template_applied_name = serializers.SerializerMethodField()
    template_applied_slug = serializers.SerializerMethodField()

    class Meta:
        model = Store
        fields = [
            "id", "name", "slug", "tagline", "description",
            "logo", "favicon", "banner", "social_image",
            "theme", "theme_config",
            "currency", "country", "language",
            "email", "phone", "whatsapp", "instagram", "facebook",
            "custom_domain", "domain_verified", "domain_expires_at",
            "status", "is_live", "published_at",
            "seo_title", "seo_description",
            "storefront_url", "created_at", "updated_at",
            "is_owner", "access_role", "shared_by",
            "template_applied", "template_applied_name", "template_applied_slug",
        ]
        read_only_fields = [
            "id", "slug", "domain_verified", "domain_expires_at",
            "published_at", "created_at", "updated_at",
        ]


class StoreCreateSerializer(serializers.ModelSerializer):
    # Optional vertical override so the dashboard's "what type of store?"
    # choice can seed the matching storefront preset without mutating the
    # merchant's account-level business type.
    business_type = serializers.ChoiceField(
        choices=Merchant.BusinessType.choices,
        required=False,
        allow_blank=True,
        write_only=True,
    )

    class Meta:
        model = Store
        fields = [
            "name", "tagline", "description",
            "currency", "country", "language",
            "email", "phone", "whatsapp",
            "business_type",
        ]

    def validate_name(self, value):
        if len(value.strip()) < 2:
            raise serializers.ValidationError("Store name must be at least 2 characters.")
        return value.strip()

    def create(self, validated_data):
        # The caller's own account, never an employer's — see
        # StoreListCreateView.create.
        merchant = require_own_merchant(self.context["request"].user)
        if not merchant.can_create_store:
            raise serializers.ValidationError(
                "You've reached the store limit for your plan. Upgrade to create more stores."
            )
        requested_type = validated_data.pop("business_type", "")
        store = Store.objects.create(merchant=merchant, **validated_data)

        # Auto-create storefront config + default sections
        from apps.storefront.models import StorefrontConfig, create_default_sections
        from apps.storefront.presets import get_base_config

        business_type = requested_type or (merchant.business_type if merchant else "other")
        StorefrontConfig.objects.get_or_create(
            store=store,
            defaults=get_base_config(business_type),
        )
        create_default_sections(store, business_type=business_type)

        self._notify_store_created(store, merchant)

        return store

    @staticmethod
    def _notify_store_created(store, merchant):
        import logging
        from django.conf import settings
        from django.core.mail import send_mail
        from django.template.loader import render_to_string
        from apps.notifications.models import Notification

        logger = logging.getLogger(__name__)

        try:
            Notification.objects.create(
                recipient=merchant.user,
                type=Notification.Type.STORE_CREATED,
                title="Store Created!",
                body=f"Your store \"{store.name}\" is now live on Koraa.",
                data={"store_id": str(store.id)},
            )
        except Exception:
            logger.exception("Store %s: could not create notification", store.id)

        dashboard_url = settings.KORAA_DASHBOARD_URL.rstrip("/")
        try:
            html = render_to_string("emails/new_store_merchant.html", {
                "merchant_name": merchant.user.full_name or merchant.user.email,
                "store_name": store.name,
                "dashboard_url": dashboard_url,
            })
            send_mail(
                subject=f"Your store \"{store.name}\" is live on Koraa!",
                message=(
                    f"Congratulations! Your store \"{store.name}\" has been created "
                    f"on Koraa and is ready for business."
                ),
                from_email=settings.NOTIFICATION_FROM_EMAIL,
                recipient_list=[merchant.user.email],
                fail_silently=False,
                html_message=html,
            )
        except Exception:
            logger.exception("Store %s: could not send creation email", store.id)


class StoreUpdateSerializer(serializers.ModelSerializer):
    """Editable store columns.

    ``site_settings`` is deliberately absent: it is a JSON blob with a schema,
    and a plain ModelSerializer field would let a client replace the whole thing
    with anything at all. It has its own endpoint, which validates key by key
    against ``apps.stores.site_settings``.

    ``custom_domain`` goes through ``apps.domains.services`` rather than being
    assigned directly: connecting creates the verified ``StoreDomain`` mapping
    (which is what storefront resolution actually reads) and carries over the
    expiry date of a domain purchased on Koraa. Sending an empty string or null
    disconnects the current custom domain.
    """

    custom_domain = serializers.CharField(
        required=False, allow_blank=True, allow_null=True, max_length=255
    )

    class Meta:
        model = Store
        fields = [
            "name", "tagline", "description",
            "logo", "favicon", "banner", "social_image",
            "theme", "theme_config",
            "currency", "country", "language",
            "email", "phone", "whatsapp", "instagram", "facebook",
            "custom_domain",
            "seo_title", "seo_description",
        ]

    def validate_custom_domain(self, value):
        if value in (None, ""):
            return ""
        from apps.domains import services as domain_services

        try:
            return domain_services.normalize_domain(value)
        except domain_services.DomainServiceError as exc:
            raise serializers.ValidationError(exc.message) from exc

    def update(self, instance, validated_data):
        custom_domain = validated_data.pop("custom_domain", serializers.empty)
        user = getattr(self.context.get("request"), "user", None)

        if custom_domain is serializers.empty:
            return super().update(instance, validated_data)

        from apps.domains import services as domain_services

        try:
            if custom_domain in (None, ""):
                if instance.custom_domain:
                    domain_services.disconnect_domain_from_store(instance, user=user)
                instance = super().update(instance, validated_data)
            else:
                if (
                    instance.custom_domain
                    and instance.custom_domain.lower() != custom_domain
                ):
                    domain_services.disconnect_domain_from_store(instance, user=user)
                instance = super().update(instance, validated_data)
                domain_services.connect_domain_to_store(
                    instance, custom_domain, user
                )
        except domain_services.DomainServiceError as exc:
            raise serializers.ValidationError(
                {"custom_domain": exc.message}
            ) from exc
        return instance


class StoreSiteSettingsSerializer(serializers.Serializer):
    """A partial update to a store's site settings.

    Free-form on the way in and validated by the schema module rather than by
    declared DRF fields, because the schema is the thing the dashboard also
    renders from — declaring forty fields here would be the same list a second
    time, and the two would drift.
    """

    settings = serializers.DictField(required=True)

    def validate_settings(self, value):
        return site_settings.validate_patch(value)


class StoreSlugCheckSerializer(serializers.Serializer):
    slug = serializers.SlugField()

    def validate_slug(self, value):
        if Store.objects.filter(slug=value).exists():
            raise serializers.ValidationError("This slug is already taken.")
        return value


# ── Discount codes ───────────────────────────────────────────────────────────

from .discounts import DiscountCode


class DiscountCodeSerializer(serializers.ModelSerializer):
    class Meta:
        model = DiscountCode
        fields = [
            "id", "code", "discount_type", "discount_value",
            "min_order_amount", "max_uses", "used_count",
            "is_active", "valid_from", "valid_until",
            "created_at", "updated_at",
        ]
        read_only_fields = ["id", "used_count", "created_at", "updated_at"]


class DiscountCodeCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = DiscountCode
        fields = [
            "code", "discount_type", "discount_value",
            "min_order_amount", "max_uses",
            "is_active", "valid_from", "valid_until",
        ]

    def validate_code(self, value):
        return value.strip().upper()

    def validate_discount_value(self, value):
        if value <= 0:
            raise serializers.ValidationError("Discount value must be positive.")
        return value

    def validate(self, attrs):
        if attrs.get("discount_type") == DiscountCode.DiscountType.PERCENTAGE:
            if attrs.get("discount_value", 0) > 100:
                raise serializers.ValidationError(
                    {"discount_value": "Percentage cannot exceed 100."}
                )
        return attrs
