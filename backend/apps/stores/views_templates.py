"""Apply marketplace templates to a storefront.

A template is a design payload, not code: a validated config fragment
(palette, type pairing, layout) plus an ordered list of homepage sections.
Applying one writes real ``StorefrontConfig`` and ``StorefrontSection`` rows so
the change is immediately visible in the editor, the preview and the live shop.

The rules mirror ``apps.storefront.blueprint.apply``:

* the store's catalogue is always present — without it there is nothing to buy;
* sections the merchant already filled in keep their words (only empty rows are
  seeded with template copy);
* the navbar, footer and enquiry form are preserved: they belong to other parts
  of the product and a template must not switch them off;
* sections the template leaves out are disabled rather than deleted, so
  switching back later does not lose anything;
* a published store's snapshot is refreshed so its public payload stays in step.
"""

from __future__ import annotations

import copy
import re
from decimal import Decimal

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.storefront import cache as sf_cache
from apps.storefront.blueprint import PRESERVED_ON_APPLY
from apps.storefront.models import StorefrontConfig, StorefrontSection
from apps.storefront.presets import get_base_config, get_base_sections
from apps.storefront.serializers import (
    StorefrontConfigSerializer,
    StorefrontSectionSerializer,
)
from apps.stores.access import accessible_stores
from apps.stores.models import Store
from apps.themes.models import Template, TemplatePurchase
from apps.themes.serializers import TemplateListSerializer

HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

CONFIG_HEX_FIELDS = {
    "primary_color",
    "secondary_color",
    "accent_color",
    "background_color",
    "text_color",
}
CONFIG_FONT_FIELDS = {"font", "heading_font"}
CONFIG_CHOICE_FIELDS = {
    "button_style": StorefrontConfig.ButtonStyle.values,
    "product_card_style": StorefrontConfig.ProductCardStyle.values,
    "layout": StorefrontConfig.Layout.values,
}
CONFIG_JSON_FIELDS = {"navigation", "footer", "announcement_bar"}


def _clean_config_patch(raw_config) -> dict:
    """Keep only schema-valid config fields from a template's payload.

    The scanner already validates manifests on upload, but admin data or rows
    from before the scanner existed could still hold something unrenderable.
    Applying is the last line of defence before those values hit every page of
    a merchant's shop.
    """
    if not isinstance(raw_config, dict):
        return {}
    clean: dict = {}
    for field, value in raw_config.items():
        if field in CONFIG_HEX_FIELDS:
            if isinstance(value, str) and HEX_RE.match(value):
                clean[field] = value.lower()
        elif field in CONFIG_FONT_FIELDS:
            if value in StorefrontConfig.Font.values:
                clean[field] = value
        elif field in CONFIG_CHOICE_FIELDS:
            if value in CONFIG_CHOICE_FIELDS[field]:
                clean[field] = value
        elif field in CONFIG_JSON_FIELDS:
            if isinstance(value, dict):
                clean[field] = copy.deepcopy(value)
    return clean


def _template_sections(raw_sections) -> list[dict]:
    """Normalise a template's section presets into validated entries."""
    if not isinstance(raw_sections, list):
        return []
    valid_types = set(StorefrontSection.SectionType.values)
    entries: list[dict] = []
    seen: set[str] = set()
    for index, item in enumerate(raw_sections):
        if not isinstance(item, dict):
            continue
        section_type = item.get("type")
        if section_type not in valid_types or section_type in seen:
            continue
        seen.add(section_type)
        order = item.get("order", (index + 1) * 10)
        if isinstance(order, bool) or not isinstance(order, int):
            order = (index + 1) * 10
        enabled = item.get("enabled", True)
        if not isinstance(enabled, bool):
            enabled = True
        settings = item.get("settings")
        if not isinstance(settings, dict):
            settings = {}
        entries.append(
            {
                "type": section_type,
                "order": order,
                "enabled": enabled,
                "settings": copy.deepcopy(settings),
            }
        )
    entries.sort(key=lambda entry: (entry["order"], entry["type"]))
    return entries


def _get_or_create_config(store) -> tuple[StorefrontConfig, bool]:
    """Return the store's draft config, seeding category defaults if absent."""
    config = StorefrontConfig.objects.filter(store=store).first()
    if config is not None:
        return config, False
    config = StorefrontConfig(store=store)
    merchant = store.merchant if store.merchant_id else None
    business_type = merchant.business_type if merchant is not None else "other"
    for field, value in get_base_config(business_type).items():
        setattr(config, field, value)
    config.save()
    return config, True


def _apply_sections(store, entries: list[dict]) -> None:
    """Merge template sections into the store's rows."""
    preserved_template = {
        entry["type"]: entry
        for entry in entries
        if entry["type"] in PRESERVED_ON_APPLY
    }
    wanted = [
        entry
        for entry in entries
        if entry["type"] not in PRESERVED_ON_APPLY and entry["enabled"]
    ]

    # A shop with nothing to buy is not a shop. If the template forgot the
    # catalogue (or switched it off) it is put back, keeping any copy the
    # template provided for it.
    if not any(entry["type"] == StorefrontSection.SectionType.CATALOG for entry in wanted):
        catalog_entry = next(
            (
                entry
                for entry in entries
                if entry["type"] == StorefrontSection.SectionType.CATALOG
            ),
            None,
        )
        if catalog_entry is None:
            highest = max((entry["order"] for entry in entries), default=0)
            catalog_entry = {
                "type": StorefrontSection.SectionType.CATALOG,
                "order": highest + 10,
                "enabled": True,
                "settings": {},
            }
        wanted.append(catalog_entry)
        wanted.sort(key=lambda entry: (entry["order"], entry["type"]))

    existing = {
        row.type: row
        for row in StorefrontSection.objects.filter(store=store)
    }
    to_create: list[StorefrontSection] = []
    to_update: list[StorefrontSection] = []
    handled: set[str] = set()

    order = 2
    for entry in wanted:
        section_type = entry["type"]
        if section_type == StorefrontSection.SectionType.ANNOUNCEMENT_BAR:
            position = 1
        else:
            position = order
            order += 1
        row = existing.get(section_type)
        if row is None:
            to_create.append(
                StorefrontSection(
                    store=store,
                    type=section_type,
                    order=position,
                    enabled=True,
                    settings=copy.deepcopy(entry["settings"]),
                )
            )
        else:
            row.order = position
            row.enabled = True
            # Only seed copy that was never written. A populated settings dict
            # is the merchant's own content and survives every template.
            if not row.settings and entry["settings"]:
                row.settings = copy.deepcopy(entry["settings"])
            to_update.append(row)
        handled.add(section_type)

    # Preserved rows are never disabled or reordered. Empty ones may receive
    # copy from the template once; existing content is left untouched.
    for section_type, entry in preserved_template.items():
        row = existing.get(section_type)
        if row is not None:
            if not row.settings and entry["settings"]:
                row.settings = copy.deepcopy(entry["settings"])
                if row not in to_update:
                    to_update.append(row)
            handled.add(section_type)
        elif entry["enabled"]:
            to_create.append(
                StorefrontSection(
                    store=store,
                    type=section_type,
                    order=entry["order"],
                    enabled=True,
                    settings=copy.deepcopy(entry["settings"]),
                )
            )
            handled.add(section_type)

    # A footer row is drawn unconditionally, so a store that never had one
    # needs it before the renderer looks for it.
    if StorefrontSection.SectionType.FOOTER not in handled and (
        StorefrontSection.SectionType.FOOTER not in existing
    ):
        footer_settings = {}
        template_footer = preserved_template.get(
            StorefrontSection.SectionType.FOOTER
        )
        if template_footer is not None and template_footer["settings"]:
            footer_settings = template_footer["settings"]
        else:
            merchant = store.merchant if store.merchant_id else None
            business_type = merchant.business_type if merchant is not None else "other"
            for base_section in get_base_sections(business_type):
                if base_section["type"] == StorefrontSection.SectionType.FOOTER:
                    footer_settings = copy.deepcopy(base_section["settings"])
                    break
        to_create.append(
            StorefrontSection(
                store=store,
                type=StorefrontSection.SectionType.FOOTER,
                order=99,
                enabled=True,
                settings=footer_settings,
            )
        )
        handled.add(StorefrontSection.SectionType.FOOTER)

    # Anything else the template left out is switched off rather than deleted.
    for section_type, row in existing.items():
        if section_type in handled or section_type in PRESERVED_ON_APPLY:
            continue
        if row.enabled:
            row.enabled = False
            if row not in to_update:
                to_update.append(row)

    if to_create:
        StorefrontSection.objects.bulk_create(to_create)
    if to_update:
        StorefrontSection.objects.bulk_update(
            to_update, ["order", "enabled", "settings"]
        )


@extend_schema(
    tags=["stores"],
    request={
        "application/json": {
            "type": "object",
            "properties": {
                "template_id": {"type": "string", "format": "uuid"},
            },
            "required": ["template_id"],
        }
    },
)
class ApplyTemplateView(APIView):
    """POST /stores/{pk}/apply-template/ — Apply a template to a store."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        store_qs = (
            Store.objects.select_related("merchant")
            if request.user.is_staff
            else accessible_stores(request.user)
        )
        store = store_qs.filter(pk=pk).first()
        if store is None:
            raise NotFound("Store not found.")

        template_id = request.data.get("template_id")
        if not template_id:
            return Response(
                {"detail": "template_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            template = Template.objects.select_related("author").filter(
                pk=template_id
            ).first()
        except (DjangoValidationError, ValueError, TypeError):
            return Response(
                {"detail": "Invalid template id."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if template is None:
            raise NotFound("Template not found.")

        is_author = template.author_id == request.user.id
        if template.status != Template.Status.APPROVED and not (
            is_author or request.user.is_staff
        ):
            raise NotFound("Template not found or not approved.")

        if template.scan_status != Template.ScanStatus.CLEAN:
            return Response(
                {
                    "detail": (
                        "This template did not pass the security scan and cannot "
                        "be applied."
                    ),
                    "scan_status": template.scan_status,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        requires_payment = (not template.is_free) and template.price > Decimal("0")
        if requires_payment and not (is_author or request.user.is_staff):
            purchase = (
                TemplatePurchase.objects.filter(
                    user=request.user, template=template
                )
                .order_by("-purchased_at")
                .first()
            )
            if purchase is None or purchase.status != TemplatePurchase.Status.COMPLETED:
                payload = {
                    "detail": "You must purchase this template before applying it.",
                    "price": str(template.price),
                    "currency": template.currency,
                    "template_id": str(template.id),
                    "template_name": template.name,
                    "template_slug": template.slug,
                }
                if purchase is not None and purchase.status == TemplatePurchase.Status.PENDING:
                    payload["detail"] = (
                        "Your payment for this template is still pending. "
                        "Approve it on your phone and try again."
                    )
                    payload["purchase_id"] = str(purchase.id)
                    payload["purchase_status"] = purchase.status
                return Response(payload, status=status.HTTP_402_PAYMENT_REQUIRED)

        with transaction.atomic():
            if not requires_payment and not is_author:
                # Obtaining a free template and applying it are one gesture in
                # the marketplace; record the completed acquisition so it shows
                # up under "My templates" too.
                purchase, _created = TemplatePurchase.objects.get_or_create(
                    template=template,
                    user=request.user,
                    defaults={
                        "amount_paid": Decimal("0.00"),
                        "currency": template.currency,
                        "status": TemplatePurchase.Status.COMPLETED,
                        "store": store,
                    },
                )
                changed: list[str] = []
                if purchase.status != TemplatePurchase.Status.COMPLETED:
                    purchase.status = TemplatePurchase.Status.COMPLETED
                    changed.append("status")
                if purchase.store_id != store.id:
                    purchase.store = store
                    changed.append("store")
                if changed:
                    purchase.save(update_fields=changed)

            config, _config_created = _get_or_create_config(store)
            config_patch = _clean_config_patch(template.default_config)
            config_changed = False
            for field, value in config_patch.items():
                if getattr(config, field) != value:
                    setattr(config, field, value)
                    config_changed = True
            if config_changed:
                config.save()

            _apply_sections(store, _template_sections(template.section_presets))

            old_template_id = store.template_applied_id
            if old_template_id != template.id:
                if old_template_id:
                    Template.objects.filter(
                        pk=old_template_id, installations__gt=0
                    ).update(installations=F("installations") - 1)
                Template.objects.filter(pk=template.pk).update(
                    installations=F("installations") + 1
                )
                store.template_applied = template
                store.save(update_fields=["template_applied"])

            published = store.status == Store.Status.PUBLISHED
            if published:
                config.published_config = config.to_dict()
                config.published_at = timezone.now()
                config.save(
                    update_fields=["published_config", "published_at"]
                )
                all_sections = list(
                    StorefrontSection.objects.filter(store=store)
                )
                for section in all_sections:
                    section.published_settings = section.settings
                StorefrontSection.objects.bulk_update(
                    all_sections, ["published_settings"]
                )

            sf_cache.invalidate(store.id)

        config.refresh_from_db()
        sections = list(
            StorefrontSection.objects.filter(store=store).order_by("order")
        )
        template.refresh_from_db(fields=["installations", "downloads"])
        return Response(
            {
                "message": f"Template '{template.name}' applied successfully!",
                "status": "applied",
                "template": TemplateListSerializer(
                    template, context={"request": request}
                ).data,
                "template_id": str(template.id),
                "template_name": template.name,
                "template_slug": template.slug,
                "store_id": str(store.id),
                "storefront_url": store.storefront_url,
                "preview_url": f"/store/preview/{store.id}",
                "config": StorefrontConfigSerializer(config).data,
                "sections": StorefrontSectionSerializer(
                    sections, many=True
                ).data,
                "published": published,
            }
        )
