"""Accounts admin — register the custom User model and the people overview.

The Users changelist and change form are the support desk's single view of a
person: who they are, what they sell, whether their identity was checked, and
which templates they authored, bought or applied. Everything is read from
prefetched relations so opening a long list does not fan out into hundreds of
queries, and KYC images are presigned on read through ``signed_media_url``.
"""

from __future__ import annotations

import json

from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.contrib.auth import get_user_model
from django.db.models import Prefetch, Q
from django.urls import reverse
from django.utils import timezone
from django.utils.html import format_html
from django.utils.safestring import mark_safe
from django.utils.translation import gettext_lazy as _

from apps.common.admin_images import (
    EMPTY,
    ImagePreviewAdminMixin,
    image_preview,
    thumbnail_html,
)
from apps.common.media_urls import signed_media_url
from apps.merchants.models import (
    Merchant,
    MerchantIdentity,
    MerchantPayoutAccount,
    MerchantStaff,
)
from apps.stores.models import Store
from apps.themes.models import Template, TemplatePurchase

from .models import EmailVerificationOTP, PasswordResetToken, User

UserModel = get_user_model()


# ── Formatting helpers ────────────────────────────────────────────────────────


def _fmt_dt(value) -> str:
    if not value:
        return "—"
    try:
        if timezone.is_aware(value):
            value = timezone.localtime(value)
        return value.strftime("%d %b %Y, %H:%M")
    except Exception:  # noqa: BLE001 — display must never break a page
        return str(value)


def _fmt_date(value) -> str:
    if not value:
        return "—"
    try:
        return value.strftime("%d %b %Y")
    except Exception:  # noqa: BLE001
        return str(value)


def _safe_join(parts) -> str:
    return mark_safe("".join(str(part) for part in parts))


def _badge(label, tone: str = "neutral"):
    return format_html(
        '<span class="koraa-badge koraa-badge-{}">{}</span>', tone, label
    )


def _muted(text):
    return format_html('<span class="koraa-muted">{}</span>', text)


def _value_or_dash(value):
    if value is None or value == "":
        return mark_safe('<span class="koraa-muted">—</span>')
    if hasattr(value, "__html__"):
        return value
    return format_html("{}", value)


def _bool_badge(value, yes="Yes", no="No"):
    return _badge(yes, "success") if value else _badge(no, "neutral")


def _kv_table(rows) -> str:
    cells = []
    for label, value in rows:
        cells.append(
            format_html(
                "<tr><th>{}</th><td>{}</td></tr>",
                label,
                _value_or_dash(value),
            )
        )
    return format_html(
        '<table class="koraa-kv">{}</table>', _safe_join(cells)
    )


def _section(title: str, body, *, empty: bool = False):
    if empty:
        return format_html(
            '<section class="koraa-panel-section"><h4>{}</h4>'
            '<p class="koraa-empty">{}</p></section>',
            title,
            body,
        )
    return format_html(
        '<section class="koraa-panel-section"><h4>{}</h4>{}</section>',
        title,
        body,
    )


def _user_admin_url(user) -> str:
    return reverse("admin:accounts_user_change", args=[user.pk])


def _merchant_for(user):
    try:
        return user.merchant
    except Merchant.DoesNotExist:
        return None


def _identity_for(user):
    merchant = _merchant_for(user)
    if merchant is None:
        return None
    try:
        return merchant.identity
    except MerchantIdentity.DoesNotExist:
        return None


def _owner_photo_url(user) -> str | None:
    """The best available picture of this person.

    Uploaded avatar wins, then the identity provider's picture, then a logo
    from one of their shops or their merchant profile — enough to recognise
    the person behind an account even when they never uploaded an avatar.
    """
    if user.avatar:
        url = signed_media_url(user.avatar)
        if url:
            return url
    if user.avatar_url:
        return user.avatar_url
    merchant = _merchant_for(user)
    if merchant is not None:
        for store in merchant.stores.all():
            if store.logo:
                url = signed_media_url(store.logo)
                if url:
                    return url
        if merchant.logo:
            url = signed_media_url(merchant.logo)
            if url:
                return url
    return None


def _owner_photo_html(user, *, size: int = 44, link: bool = False, lazy: bool = True):
    url = _owner_photo_url(user)
    if url:
        img = format_html(
            '<img src="{}" alt="" class="koraa-avatar-img" '
            'width="{}" height="{}" {}referrerpolicy="no-referrer">',
            url,
            size,
            size,
            mark_safe('loading="lazy" ' if lazy else ""),
        )
        if link:
            return format_html(
                '<a href="{}" target="_blank" rel="noreferrer noopener">{}</a>',
                _user_admin_url(user),
                img,
            )
        return img
    initials = (user.full_name or user.email or "?").strip()[:2].upper()
    return format_html(
        '<span class="koraa-avatar-fallback" style="width:{}px;height:{}px;'
        'font-size:{}px">{}</span>',
        size,
        size,
        max(11, size // 3),
        initials,
    )


def _doc_thumb(fieldfile, caption: str, *, max_side: int = 220):
    thumb = thumbnail_html(
        fieldfile,
        max_side=max_side,
        require_image_suffix=True,
        lazy=False,
    )
    if not thumb:
        return None
    return format_html(
        '<figure class="koraa-doc-card">{}'
        "<figcaption>{}</figcaption></figure>",
        thumb,
        caption,
    )


def _doc_strip(identity, *, size: int = 38):
    if identity is None:
        return _muted("—")
    thumbs = []
    for field_name, caption in (
        ("id_document", "Front"),
        ("id_document_back", "Back"),
        ("selfie_with_id", "Selfie"),
    ):
        thumb = thumbnail_html(
            getattr(identity, field_name, None),
            max_side=size,
            require_image_suffix=True,
        )
        if thumb:
            thumbs.append(
                format_html(
                    '<span class="koraa-mini-doc" title="{}">{}</span>',
                    caption,
                    thumb,
                )
            )
    if not thumbs:
        return _muted("No ID")
    return format_html(
        '<span class="koraa-mini-doc-strip">{}</span>', _safe_join(thumbs)
    )


# ── Admin inlines / registration ──────────────────────────────────────────────


class MerchantInline(admin.StackedInline):
    model = Merchant
    can_delete = False
    verbose_name_plural = _("Merchant Profile & Subscription")
    fk_name = "user"
    fields = (
        "business_name",
        "business_type",
        "tier",
        "tier_expires_at",
        "is_verified",
    )


class UserAdmin(ImagePreviewAdminMixin, BaseUserAdmin):
    """Users admin with a full 360° profile: identity, stores and templates."""

    avatar_preview = image_preview("avatar", label="", max_side=32)

    list_display = (
        "owner_photo",
        "user_cell",
        "merchant_cell",
        "stores_cell",
        "id_card",
        "templates_cell",
        "status_cell",
        "date_joined",
    )
    list_display_links = ("user_cell",)
    list_filter = (
        "role",
        "is_verified",
        "is_active",
        "is_staff",
        "merchant__tier",
        "merchant__is_verified",
        "merchant__identity__verification_status",
    )
    search_fields = (
        "email",
        "full_name",
        "phone",
        "id_card_number",
        "city",
        "referral_code",
        "merchant__business_name",
        "merchant__email",
        "merchant__phone",
        "merchant__whatsapp",
        "merchant__city",
        "merchant__referral_code",
        "merchant__identity__first_name",
        "merchant__identity__last_name",
        "merchant__identity__document_number",
        "merchant__identity__verification_status",
        "merchant__stores__name",
        "merchant__stores__slug",
        "merchant__stores__custom_domain",
        "merchant__stores__template_applied__name",
        "merchant__stores__template_applied__slug",
        "templates__name",
        "templates__slug",
        "template_purchases__template__name",
        "template_purchases__template__slug",
        "template_purchases__license_key",
        "merchant_employments__merchant__business_name",
    )
    ordering = ("-date_joined",)

    readonly_fields = (
        "id",
        "date_joined",
        "last_login",
        "last_login_ip",
        "referral_code",
        "profile_summary",
        "identity_documents",
        "merchant_panel",
        "identity_panel",
        "stores_panel",
        "templates_panel",
        "team_payouts_panel",
        "orders_panel",
    )
    inlines = [MerchantInline]

    fieldsets = (
        (_("Overview"), {
            "fields": ("profile_summary",),
        }),
        (_("Identity documents"), {
            "fields": ("identity_documents",),
        }),
        (None, {"fields": ("id", "email", "password")}),
        (_("Personal info"), {
            "fields": (
                "full_name",
                "phone",
                "avatar",
                "avatar_url",
                "date_of_birth",
                "gender",
                "id_card_number",
                "city",
            )
        }),
        (_("Permissions & status"), {
            "fields": (
                "role",
                "is_active",
                "is_staff",
                "is_superuser",
                "is_verified",
                "groups",
                "user_permissions",
            )
        }),
        (_("Merchant profile"), {
            "fields": ("merchant_panel",),
        }),
        (_("Identity verification record"), {
            "fields": ("identity_panel",),
        }),
        (_("Owned stores"), {
            "fields": ("stores_panel",),
        }),
        (_("Templates"), {
            "fields": ("templates_panel",),
        }),
        (_("Team, payouts & orders"), {
            "fields": ("team_payouts_panel", "orders_panel"),
        }),
        (_("Metadata"), {
            "fields": (
                "date_joined",
                "last_login",
                "last_login_ip",
                "referral_code",
            )
        }),
    )
    add_fieldsets = (
        (None, {
            "classes": ("wide",),
            "fields": ("email", "full_name", "password1", "password2", "role"),
        }),
    )

    class Media:
        css = {"all": ("accounts/admin_users.css",)}

    # ── Query optimisation ──────────────────────────────────────────────────

    def get_queryset(self, request):
        return (
            super()
            .get_queryset(request)
            .select_related("merchant", "merchant__identity")
            .prefetch_related(
                Prefetch(
                    "merchant__stores",
                    queryset=Store.objects.select_related(
                        "template_applied"
                    ).order_by("-created_at"),
                ),
                Prefetch(
                    "merchant__payout_accounts",
                    queryset=MerchantPayoutAccount.objects.order_by("-created_at"),
                ),
                Prefetch(
                    "merchant__staff_members",
                    queryset=MerchantStaff.objects.select_related(
                        "user", "store"
                    ).order_by("-created_at"),
                ),
                Prefetch(
                    "merchant_employments",
                    queryset=MerchantStaff.objects.select_related(
                        "merchant", "store"
                    ).order_by("-created_at"),
                ),
                Prefetch(
                    "templates",
                    queryset=Template.objects.order_by("-created_at"),
                ),
                Prefetch(
                    "template_purchases",
                    queryset=TemplatePurchase.objects.select_related(
                        "template", "store"
                    ).order_by("-purchased_at"),
                ),
            )
            .distinct()
        )

    # ── Changelist columns ──────────────────────────────────────────────────

    @admin.display(description="Photo")
    def owner_photo(self, obj):
        return _owner_photo_html(obj, size=44, lazy=True)

    @admin.display(description="User", ordering="email")
    def user_cell(self, obj):
        url = _user_admin_url(obj)
        name = obj.full_name or "—"
        lines = [
            format_html('<a href="{}" class="koraa-user-email">{}</a>', url, obj.email),
            format_html('<div class="koraa-subline">{}</div>', name),
        ]
        if obj.phone:
            lines.append(
                format_html('<div class="koraa-subline">{}</div>', obj.phone)
            )
        return _safe_join(lines)

    @admin.display(description="Business")
    def merchant_cell(self, obj):
        merchant = _merchant_for(obj)
        if merchant is None:
            return _muted("No merchant profile")
        url = reverse("admin:merchants_merchant_change", args=[merchant.pk])
        badges = [_badge(merchant.get_tier_display(), "violet")]
        badges.append(
            _badge("Verified", "success")
            if merchant.is_verified
            else _badge("Unverified", "warning")
        )
        return format_html(
            '<a href="{}" class="koraa-user-email">{}</a>'
            '<div class="koraa-subline">{}</div>'
            '<div class="koraa-badge-row">{}</div>',
            url,
            merchant.business_name,
            merchant.get_business_type_display(),
            _safe_join(badges),
        )

    @admin.display(description="Stores")
    def stores_cell(self, obj):
        merchant = _merchant_for(obj)
        if merchant is None:
            return _muted("—")
        stores = list(merchant.stores.all())
        if not stores:
            return _muted("No stores")
        links = []
        for store in stores[:3]:
            url = reverse("admin:stores_store_change", args=[store.pk])
            tone = "success" if store.status == Store.Status.PUBLISHED else "neutral"
            links.append(
                format_html(
                    '<div class="koraa-store-line"><a href="{}">{}</a> {}</div>',
                    url,
                    store.name,
                    _badge(store.get_status_display(), tone),
                )
            )
        if len(stores) > 3:
            links.append(
                format_html(
                    '<div class="koraa-subline">+{} more</div>',
                    len(stores) - 3,
                )
            )
        return _safe_join(links)

    @admin.display(description="ID card")
    def id_card(self, obj):
        return _doc_strip(_identity_for(obj), size=38)

    @admin.display(description="Templates")
    def templates_cell(self, obj):
        authored = list(obj.templates.all())
        purchases = list(obj.template_purchases.all())
        applied = [
            store
            for store in (
                _merchant_for(obj).stores.all()
                if _merchant_for(obj) is not None
                else []
            )
            if store.template_applied_id
        ]
        if not authored and not purchases and not applied:
            return _muted("—")
        bits = []
        if authored:
            bits.append(
                format_html(
                    '<div class="koraa-subline">Authored: <strong>{}</strong></div>',
                    len(authored),
                )
            )
        if purchases:
            completed = sum(
                1
                for p in purchases
                if p.status == TemplatePurchase.Status.COMPLETED
            )
            bits.append(
                format_html(
                    '<div class="koraa-subline">Bought: <strong>{}</strong> ({} completed)</div>',
                    len(purchases),
                    completed,
                )
            )
        if applied:
            bits.append(
                format_html(
                    '<div class="koraa-subline">Applied: <strong>{}</strong></div>',
                    len(applied),
                )
            )
        return _safe_join(bits)

    @admin.display(description="Status")
    def status_cell(self, obj):
        badges = [_badge(obj.get_role_display(), "violet")]
        badges.append(
            _badge("Email verified", "success")
            if obj.is_verified
            else _badge("Email unverified", "warning")
        )
        if not obj.is_active:
            badges.append(_badge("Inactive", "danger"))
        identity = _identity_for(obj)
        if identity is not None:
            status = identity.verification_status or "Not Started"
            tone = "success" if status in ("Approved", "Verified") else (
                "danger" if status in ("Declined", "Refused") else "warning"
            )
            badges.append(_badge(f"ID: {status}", tone))
        elif obj.role == User.Role.MERCHANT:
            badges.append(_badge("ID: none", "neutral"))
        return format_html(
            '<div class="koraa-badge-row">{}</div>', _safe_join(badges)
        )

    # ── Change form panels ──────────────────────────────────────────────────

    @admin.display(description="Overview")
    def profile_summary(self, obj):
        if not obj.pk:
            return EMPTY
        merchant = _merchant_for(obj)
        identity = _identity_for(obj)
        badges = [_badge(obj.get_role_display(), "violet")]
        badges.append(
            _badge("Email verified", "success")
            if obj.is_verified
            else _badge("Email unverified", "warning")
        )
        badges.append(
            _badge("Active", "success")
            if obj.is_active
            else _badge("Inactive", "danger")
        )
        if obj.is_staff:
            badges.append(_badge("Staff", "violet"))
        if obj.is_superuser:
            badges.append(_badge("Superuser", "danger"))
        if merchant is not None:
            badges.append(
                _badge(merchant.get_tier_display(), "violet")
            )
            badges.append(
                _badge("Business verified", "success")
                if merchant.is_verified
                else _badge("Business unverified", "warning")
            )
        if identity is not None:
            status = identity.verification_status or "Not Started"
            tone = "success" if status in ("Approved", "Verified") else (
                "danger" if status in ("Declined", "Refused") else "warning"
            )
            badges.append(_badge(f"Identity: {status}", tone))

        details = []
        if obj.phone:
            details.append(format_html("Phone: {}", obj.phone))
        if obj.city:
            details.append(format_html("City: {}", obj.city))
        if obj.id_card_number:
            details.append(format_html("ID number: {}", obj.id_card_number))
        if merchant is not None:
            details.append(
                format_html("Business: {}", merchant.business_name)
            )
        details.append(format_html("Joined: {}", _fmt_dt(obj.date_joined)))
        if obj.last_login:
            details.append(
                format_html("Last login: {}", _fmt_dt(obj.last_login))
            )

        links = []
        if merchant is not None:
            links.append(
                format_html(
                    '<a class="koraa-link-btn" href="{}">Merchant profile</a>',
                    reverse("admin:merchants_merchant_change", args=[merchant.pk]),
                )
            )
        if identity is not None:
            links.append(
                format_html(
                    '<a class="koraa-link-btn" href="{}">Identity record</a>',
                    reverse(
                        "admin:merchants_merchantidentity_change",
                        args=[identity.pk],
                    ),
                )
            )
        links.append(
            format_html(
                '<a class="koraa-link-btn" href="{}">Edit account</a>',
                _user_admin_url(obj),
            )
        )

        return format_html(
            '<div class="koraa-profile-card">'
            '<div class="koraa-profile-photo">{}</div>'
            '<div class="koraa-profile-main">'
            '<div class="koraa-profile-name">{}</div>'
            '<div class="koraa-profile-email">{}</div>'
            '<div class="koraa-badge-row">{}</div>'
            '<div class="koraa-profile-details">{}</div>'
            '<div class="koraa-link-row">{}</div>'
            "</div></div>",
            _owner_photo_html(obj, size=96, lazy=False),
            obj.full_name or obj.display_name,
            obj.email,
            _safe_join(badges),
            _safe_join(
                [
                    format_html("<span>{}</span>", detail)
                    for detail in details
                ]
            ),
            _safe_join(links),
        )

    @admin.display(description="Uploaded identity documents")
    def identity_documents(self, obj):
        if not obj.pk:
            return EMPTY
        identity = _identity_for(obj)
        if identity is None:
            return format_html(
                '<p class="koraa-empty">{}</p>',
                "No merchant identity record exists for this user.",
            )
        cards = []
        for field_name, caption in (
            ("id_document", "ID — front"),
            ("id_document_back", "ID — back"),
            ("selfie_with_id", "Selfie with ID"),
            ("business_document", "Business document"),
        ):
            card = _doc_thumb(
                getattr(identity, field_name, None), caption, max_side=260
            )
            if card is not None:
                cards.append(card)
        if not cards:
            return format_html(
                '<p class="koraa-empty">{}</p>',
                "No identity documents have been uploaded yet.",
            )
        return format_html(
            '<div class="koraa-doc-grid">{}</div>', _safe_join(cards)
        )

    @admin.display(description="Merchant profile")
    def merchant_panel(self, obj):
        if not obj.pk:
            return EMPTY
        merchant = _merchant_for(obj)
        if merchant is None:
            return format_html(
                '<p class="koraa-empty">{}</p>',
                "This account has no merchant profile.",
            )
        lines = []
        if merchant.logo:
            lines.append(("Logo", thumbnail_html(merchant.logo, max_side=90, lazy=False) or EMPTY))
        if merchant.banner:
            lines.append(("Banner", thumbnail_html(merchant.banner, max_side=180, lazy=False) or EMPTY))
        referred_by = merchant.referred_by
        referred_by_html = (
            format_html(
                '<a href="{}">{}</a>',
                reverse(
                    "admin:merchants_merchant_change", args=[referred_by.pk]
                ),
                referred_by.business_name,
            )
            if referred_by is not None
            else None
        )
        table = _kv_table(
            [
                *lines,
                ("Business name", format_html(
                    '<a href="{}">{}</a>',
                    reverse("admin:merchants_merchant_change", args=[merchant.pk]),
                    merchant.business_name,
                )),
                ("Business type", merchant.get_business_type_display()),
                ("Description", merchant.description),
                ("Tier", merchant.get_tier_display()),
                ("Effective tier", merchant.effective_tier),
                ("Tier expires", _fmt_dt(merchant.tier_expires_at)),
                ("Business verified", _bool_badge(merchant.is_verified)),
                ("Business email", merchant.email),
                ("Business phone", merchant.phone),
                ("WhatsApp", merchant.whatsapp),
                ("Country", merchant.country),
                ("City", merchant.city),
                ("Address", merchant.address),
                ("Referral code", merchant.referral_code),
                ("Referred by", referred_by_html),
                ("Merchant ID", str(merchant.pk)),
                ("Created", _fmt_dt(merchant.created_at)),
                ("Updated", _fmt_dt(merchant.updated_at)),
            ]
        )
        return format_html('<div class="koraa-panel">{}</div>', table)

    @admin.display(description="Identity verification record")
    def identity_panel(self, obj):
        if not obj.pk:
            return EMPTY
        identity = _identity_for(obj)
        if identity is None:
            return format_html(
                '<p class="koraa-empty">{}</p>',
                "No merchant identity record exists for this user.",
            )
        warnings = identity.warnings
        if warnings:
            warnings_html = format_html(
                '<pre class="koraa-pre">{}</pre>',
                json.dumps(warnings, indent=2, ensure_ascii=False, default=str),
            )
        else:
            warnings_html = None
        table = _kv_table(
            [
                (
                    "Verification status",
                    _badge(
                        identity.verification_status or "Not Started",
                        "success"
                        if identity.verification_status
                        in ("Approved", "Verified")
                        else (
                            "danger"
                            if identity.verification_status
                            in ("Declined", "Refused")
                            else "warning"
                        ),
                    ),
                ),
                ("ID document verified", _bool_badge(identity.id_document_verified)),
                (
                    "Business document verified",
                    _bool_badge(identity.business_document_verified),
                ),
                ("Location verified", _bool_badge(identity.location_verified)),
                ("Phone verified", _bool_badge(identity.phone_verified)),
                ("First name", identity.first_name),
                ("Last name", identity.last_name),
                ("Document type", identity.document_type),
                ("Document number", identity.document_number),
                ("Face match status", identity.face_match_status),
                (
                    "Face match score",
                    identity.face_match_score
                    if identity.face_match_score is not None
                    else None,
                ),
                ("Warnings", warnings_html),
                ("Didit request ID", identity.didit_request_id),
                ("Didit session ID", identity.didit_session_id),
                ("Idswyft verification ID", identity.idswyft_verification_id),
                (
                    "Review link",
                    format_html(
                        '<a href="{}">Open identity record</a>',
                        reverse(
                            "admin:merchants_merchantidentity_change",
                            args=[identity.pk],
                        ),
                    ),
                ),
                ("Identity ID", str(identity.pk)),
                ("Created", _fmt_dt(identity.created_at)),
                ("Updated", _fmt_dt(identity.updated_at)),
            ]
        )
        return format_html('<div class="koraa-panel">{}</div>', table)

    @admin.display(description="Owned stores")
    def stores_panel(self, obj):
        if not obj.pk:
            return EMPTY
        merchant = _merchant_for(obj)
        if merchant is None:
            return format_html(
                '<p class="koraa-empty">{}</p>',
                "This account has no merchant profile.",
            )
        stores = list(merchant.stores.all())
        if not stores:
            return format_html(
                '<p class="koraa-empty">{}</p>',
                "This merchant has not created any stores.",
            )
        rows = []
        for store in stores:
            logo = (
                thumbnail_html(store.logo, max_side=42, lazy=True)
                if store.logo
                else None
            )
            store_url = reverse("admin:stores_store_change", args=[store.pk])
            applied = store.template_applied if store.template_applied_id else None
            applied_html = (
                format_html(
                    '<a href="{}">{}</a>',
                    reverse("admin:themes_template_change", args=[applied.pk]),
                    applied.name,
                )
                if applied is not None
                else _muted("None")
            )
            tone = "success" if store.status == Store.Status.PUBLISHED else "neutral"
            rows.append(
                format_html(
                    "<tr>"
                    "<td>{}</td>"
                    '<td><a href="{}">{}</a><div class="koraa-subline">{}</div></td>'
                    "<td>{}</td>"
                    "<td>{}</td>"
                    "<td>{}</td>"
                    "<td>{}</td>"
                    "</tr>",
                    logo or _muted("—"),
                    store_url,
                    store.name,
                    store.slug,
                    _badge(store.get_status_display(), tone),
                    applied_html,
                    format_html(
                        '<a href="{}" target="_blank" rel="noreferrer noopener">Open shop</a>',
                        store.storefront_url,
                    ),
                    _fmt_dt(store.published_at or store.created_at),
                )
            )
        return format_html(
            '<div class="koraa-panel"><table class="koraa-table">'
            "<thead><tr><th>Logo</th><th>Store</th><th>Status</th>"
            "<th>Template applied</th><th>Storefront</th><th>Published / created</th></tr></thead>"
            "<tbody>{}</tbody></table></div>",
            _safe_join(rows),
        )

    @admin.display(description="Templates")
    def templates_panel(self, obj):
        if not obj.pk:
            return EMPTY
        merchant = _merchant_for(obj)
        authored = list(obj.templates.all())
        purchases = list(obj.template_purchases.all())
        stores = list(merchant.stores.all()) if merchant is not None else []

        sections = []

        if authored:
            rows = []
            for template in authored:
                thumb = (
                    thumbnail_html(template.thumbnail, max_side=44, lazy=True)
                    if template.thumbnail
                    else None
                )
                template_url = reverse(
                    "admin:themes_template_change", args=[template.pk]
                )
                price = (
                    "Free"
                    if template.is_free
                    else f"{template.price} {template.currency}"
                )
                rows.append(
                    format_html(
                        "<tr><td>{}</td>"
                        '<td><a href="{}">{}</a>'
                        '<div class="koraa-subline">{}</div></td>'
                        "<td>{}</td><td>{}</td><td>{}</td><td>{}</td></tr>",
                        thumb or _muted("—"),
                        template_url,
                        template.name,
                        template.slug,
                        _badge(template.get_status_display(), "violet"),
                        _badge(
                            template.scan_status,
                            "success"
                            if template.scan_status == Template.ScanStatus.CLEAN
                            else (
                                "danger"
                                if template.scan_status == Template.ScanStatus.REJECTED
                                else "warning"
                            ),
                        ),
                        price,
                        format_html(
                            "{} downloads · {} active",
                            template.downloads,
                            template.installations,
                        ),
                    )
                )
            sections.append(
                _section(
                    f"Authored templates ({len(authored)})",
                    format_html(
                        '<table class="koraa-table"><thead><tr><th>Preview</th>'
                        "<th>Template</th><th>Review</th><th>Scan</th>"
                        "<th>Price</th><th>Stats</th></tr></thead>"
                        "<tbody>{}</tbody></table>",
                        _safe_join(rows),
                    ),
                )
            )
        else:
            sections.append(_section("Authored templates", "None.", empty=True))

        applied_stores = [s for s in stores if s.template_applied_id]
        if applied_stores:
            rows = []
            for store in applied_stores:
                template = store.template_applied
                rows.append(
                    format_html(
                        "<tr>"
                        '<td><a href="{}">{}</a></td>'
                        '<td><a href="{}">{}</a><div class="koraa-subline">{}</div></td>'
                        "<td>{}</td><td>{}</td></tr>",
                        reverse("admin:stores_store_change", args=[store.pk]),
                        store.name,
                        reverse(
                            "admin:themes_template_change", args=[template.pk]
                        ),
                        template.name,
                        template.slug,
                        _badge(template.scan_status, "success"),
                        _fmt_dt(store.updated_at),
                    )
                )
            sections.append(
                _section(
                    f"Applied to owned stores ({len(applied_stores)})",
                    format_html(
                        '<table class="koraa-table"><thead><tr><th>Store</th>'
                        "<th>Template</th><th>Scan</th><th>Store updated</th>"
                        "</tr></thead><tbody>{}</tbody></table>",
                        _safe_join(rows),
                    ),
                )
            )
        else:
            sections.append(_section("Applied to owned stores", "None.", empty=True))

        if purchases:
            rows = []
            for purchase in purchases:
                template = purchase.template
                tone = {
                    TemplatePurchase.Status.COMPLETED: "success",
                    TemplatePurchase.Status.PENDING: "warning",
                    TemplatePurchase.Status.FAILED: "danger",
                }.get(purchase.status, "neutral")
                store_cell = (
                    format_html(
                        '<a href="{}">{}</a>',
                        reverse("admin:stores_store_change", args=[purchase.store_id]),
                        purchase.store.name,
                    )
                    if purchase.store_id and purchase.store is not None
                    else _muted("—")
                )
                rows.append(
                    format_html(
                        "<tr>"
                        '<td><a href="{}">{}</a></td>'
                        "<td>{}</td>"
                        "<td>{} {}</td>"
                        "<td><code>{}</code></td>"
                        "<td>{}</td><td>{}</td></tr>",
                        reverse(
                            "admin:themes_template_change", args=[template.pk]
                        ),
                        template.name,
                        _badge(purchase.get_status_display(), tone),
                        purchase.amount_paid,
                        purchase.currency,
                        purchase.license_key,
                        store_cell,
                        _fmt_dt(purchase.purchased_at),
                    )
                )
            sections.append(
                _section(
                    f"Purchased templates ({len(purchases)})",
                    format_html(
                        '<table class="koraa-table"><thead><tr><th>Template</th>'
                        "<th>Status</th><th>Amount</th><th>License</th>"
                        "<th>Store</th><th>Purchased</th></tr></thead>"
                        "<tbody>{}</tbody></table>",
                        _safe_join(rows),
                    ),
                )
            )
        else:
            sections.append(_section("Purchased templates", "None.", empty=True))

        return format_html(
            '<div class="koraa-panel koraa-panel-sections">{}</div>',
            _safe_join(sections),
        )

    @admin.display(description="Team, payouts & orders")
    def team_payouts_panel(self, obj):
        if not obj.pk:
            return EMPTY
        merchant = _merchant_for(obj)
        sections = []

        if merchant is not None:
            staff = list(merchant.staff_members.all())
            if staff:
                rows = []
                for member in staff:
                    status_tone = {
                        MerchantStaff.Status.ACCEPTED: "success",
                        MerchantStaff.Status.PENDING: "warning",
                        MerchantStaff.Status.REJECTED: "danger",
                    }.get(member.status, "neutral")
                    rows.append(
                        format_html(
                            "<tr>"
                            '<td><a href="{}">{}</a>'
                            '<div class="koraa-subline">{}</div></td>'
                            "<td>{}</td><td>{}</td><td>{}</td><td>{}</td></tr>",
                            _user_admin_url(member.user),
                            member.user.email,
                            member.user.full_name or "—",
                            member.store.name if member.store_id else "All stores",
                            member.get_role_display(),
                            _badge(member.get_status_display(), status_tone),
                            _fmt_dt(member.created_at),
                        )
                    )
                sections.append(
                    _section(
                        f"Team invited by this merchant ({len(staff)})",
                        format_html(
                            '<table class="koraa-table"><thead><tr><th>User</th>'
                            "<th>Store</th><th>Role</th><th>Status</th>"
                            "<th>Invited</th></tr></thead><tbody>{}</tbody></table>",
                            _safe_join(rows),
                        ),
                    )
                )
            else:
                sections.append(
                    _section("Team invited by this merchant", "None.", empty=True)
                )

            payouts = list(merchant.payout_accounts.all())
            if payouts:
                rows = []
                for account in payouts:
                    rows.append(
                        format_html(
                            "<tr><td>{}</td><td>{}</td><td>{}</td><td>{}</td>"
                            "<td>{}</td></tr>",
                            account.provider,
                            account.name,
                            account.phone,
                            _bool_badge(account.is_default, "Default", "—"),
                            _fmt_dt(account.created_at),
                        )
                    )
                sections.append(
                    _section(
                        f"Payout accounts ({len(payouts)})",
                        format_html(
                            '<table class="koraa-table"><thead><tr><th>Provider</th>'
                            "<th>Name</th><th>Phone</th><th>Default</th>"
                            "<th>Added</th></tr></thead><tbody>{}</tbody></table>",
                            _safe_join(rows),
                        ),
                    )
                )
            else:
                sections.append(
                    _section("Payout accounts", "None.", empty=True)
                )

        employments = list(obj.merchant_employments.all())
        if employments:
            rows = []
            for membership in employments:
                status_tone = {
                    MerchantStaff.Status.ACCEPTED: "success",
                    MerchantStaff.Status.PENDING: "warning",
                    MerchantStaff.Status.REJECTED: "danger",
                }.get(membership.status, "neutral")
                rows.append(
                    format_html(
                        "<tr>"
                        '<td><a href="{}">{}</a></td>'
                        "<td>{}</td><td>{}</td><td>{}</td><td>{}</td></tr>",
                        reverse(
                            "admin:merchants_merchant_change",
                            args=[membership.merchant_id],
                        ),
                        membership.merchant.business_name,
                        membership.store.name if membership.store_id else "All stores",
                        membership.get_role_display(),
                        _badge(membership.get_status_display(), status_tone),
                        _fmt_dt(membership.created_at),
                    )
                )
            sections.append(
                _section(
                    f"Team access on other merchants ({len(employments)})",
                    format_html(
                        '<table class="koraa-table"><thead><tr><th>Merchant</th>'
                        "<th>Store</th><th>Role</th><th>Status</th>"
                        "<th>Invited</th></tr></thead><tbody>{}</tbody></table>",
                        _safe_join(rows),
                    ),
                )
            )
        else:
            sections.append(
                _section("Team access on other merchants", "None.", empty=True)
            )

        return format_html(
            '<div class="koraa-panel koraa-panel-sections">{}</div>',
            _safe_join(sections),
        )

    @admin.display(description="Orders")
    def orders_panel(self, obj):
        if not obj.pk:
            return EMPTY
        from apps.orders.models import Order

        stores = list(Store.objects.filter(merchant__user=obj).only("id"))
        scope = Q(customer_email__iexact=obj.email)
        if stores:
            scope |= Q(store_id__in=[store.pk for store in stores])
        orders = Order.objects.filter(scope).select_related("store").order_by(
            "-created_at"
        )
        total = orders.count()
        if total == 0:
            return format_html(
                '<p class="koraa-empty">{}</p>',
                "No orders on this user's stores, and no orders placed with their email.",
            )
        rows = []
        for order in orders[:25]:
            payment_tone = {
                Order.PaymentStatus.PAID: "success",
                Order.PaymentStatus.PENDING: "warning",
                Order.PaymentStatus.FAILED: "danger",
            }.get(order.payment_status, "neutral")
            rows.append(
                format_html(
                    "<tr>"
                    '<td><a href="{}">{}</a></td>'
                    '<td><a href="{}">{}</a></td>'
                    "<td>{}</td><td>{} {}</td><td>{}</td><td>{}</td>"
                    "</tr>",
                    reverse("admin:orders_order_change", args=[order.pk]),
                    str(order.pk).split("-")[0],
                    reverse("admin:stores_store_change", args=[order.store_id]),
                    order.store.name,
                    order.customer_email,
                    order.total_amount,
                    order.currency
                    if hasattr(order, "currency")
                    else "",
                    _badge(order.get_payment_status_display(), payment_tone),
                    _fmt_dt(order.created_at),
                )
            )
        note = (
            f"Showing the {len(rows)} most recent of {total} orders."
            if total > len(rows)
            else f"{total} order{'s' if total != 1 else ''}."
        )
        return format_html(
            '<div class="koraa-panel"><p class="koraa-subline">{}</p>'
            '<table class="koraa-table"><thead><tr><th>Order</th><th>Store</th>'
            "<th>Customer</th><th>Total</th><th>Payment</th><th>Created</th>"
            "</tr></thead><tbody>{}</tbody></table></div>",
            note,
            _safe_join(rows),
        )


@admin.register(User)
class RegisteredUserAdmin(UserAdmin):
    """Kept under the historical class name so imports keep working."""


@admin.register(EmailVerificationOTP)
class EmailVerificationOTPAdmin(admin.ModelAdmin):
    list_display = ("user", "created_at", "expires_at", "is_used")
    list_filter = ("is_used",)
    readonly_fields = ("otp_hash", "created_at")


@admin.register(PasswordResetToken)
class PasswordResetTokenAdmin(admin.ModelAdmin):
    list_display = ("user", "created_at", "expires_at", "is_used")
    list_filter = ("is_used",)
    readonly_fields = ("token_hash", "created_at")
