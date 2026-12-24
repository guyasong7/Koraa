"""Meta placement catalogue and availability rules.

Placements are defined once here so seller validation, the UI catalogue, the
admin editor and the Meta ad-set payload cannot disagree. Availability is
computed from the live Meta configuration — WhatsApp Status is never promised
just because Meta documents the placement; it stays unavailable unless both
Koraa's Meta setup and the explicit operator flag allow it.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable

from django.conf import settings


@dataclass(frozen=True)
class PlacementDefinition:
    key: str
    label: str
    description: str
    platform: str
    position: str
    publisher: str
    family: str  # facebook | instagram | whatsapp
    requires_instagram_user: bool = False
    requires_whatsapp_identity: bool = False
    requires_instagram_story: bool = False
    recommended: bool = False

    def meta_dict(self) -> dict:
        return {
            "key": self.key,
            "label": self.label,
            "description": self.description,
            "platform": self.platform,
            "position": self.position,
            "publisher": self.publisher,
            "recommended": self.recommended,
            "requires_instagram_user": self.requires_instagram_user,
            "requires_whatsapp_identity": self.requires_whatsapp_identity,
            "requires_instagram_story": self.requires_instagram_story,
        }


PLACEMENTS: dict[str, PlacementDefinition] = {
    "facebook_feed": PlacementDefinition(
        key="facebook_feed",
        label="Facebook Feed",
        description="Appears in the main Facebook feed on mobile and desktop.",
        platform="facebook",
        position="feed",
        publisher="facebook",
        family="facebook",
        recommended=True,
    ),
    "facebook_stories": PlacementDefinition(
        key="facebook_stories",
        label="Facebook Stories",
        description="Full-screen vertical placement between Facebook stories.",
        platform="facebook",
        position="story",
        publisher="facebook",
        family="facebook",
    ),
    "facebook_reels": PlacementDefinition(
        key="facebook_reels",
        label="Facebook Reels",
        description="Short vertical video in the Facebook Reels tab and feed.",
        platform="facebook",
        position="facebook_reels",
        publisher="facebook",
        family="facebook",
    ),
    "instagram_feed": PlacementDefinition(
        key="instagram_feed",
        label="Instagram Feed",
        description="Appears in the Instagram home feed.",
        platform="instagram",
        position="stream",
        publisher="instagram",
        family="instagram",
        requires_instagram_user=True,
        recommended=True,
    ),
    "instagram_stories": PlacementDefinition(
        key="instagram_stories",
        label="Instagram Stories",
        description="Full-screen vertical placement between Instagram stories.",
        platform="instagram",
        position="story",
        publisher="instagram",
        family="instagram",
        requires_instagram_user=True,
        recommended=True,
    ),
    "instagram_reels": PlacementDefinition(
        key="instagram_reels",
        label="Instagram Reels",
        description="Short vertical video in the Instagram Reels tab.",
        platform="instagram",
        position="reels",
        publisher="instagram",
        family="instagram",
        requires_instagram_user=True,
    ),
    "whatsapp_status": PlacementDefinition(
        key="whatsapp_status",
        label="WhatsApp Status",
        description=(
            "Website-traffic ads between WhatsApp Status updates. Availability "
            "depends on Meta approval and a configured WhatsApp Business identity."
        ),
        platform="whatsapp",
        position="status",
        publisher="whatsapp",
        family="whatsapp",
        requires_instagram_user=True,
        requires_whatsapp_identity=True,
        requires_instagram_story=True,
    ),
}

DEFAULT_PLACEMENTS = ("facebook_feed", "instagram_feed", "instagram_stories")
ALL_PLACEMENT_KEYS = tuple(PLACEMENTS.keys())


def _config_value(config, field: str, env_name: str) -> str:
    """Read a config field, falling back to an env-backed setting."""
    if config is not None:
        value = getattr(config, field, "") or ""
        if value:
            return str(value).strip()
    return str(getattr(settings, env_name, "") or "").strip()


def meta_configuration_status(config) -> dict:
    """Which Meta pieces are configured, without exposing any secret."""
    page_id = _config_value(config, "default_page_id", "META_PAGE_ID")
    instagram_user_id = _config_value(
        config, "default_instagram_user_id", "META_INSTAGRAM_USER_ID"
    )
    whatsapp_identity_id = _config_value(
        config, "default_whatsapp_identity_id", "META_WHATSAPP_IDENTITY_ID"
    )
    whatsapp_phone = _config_value(
        config, "default_whatsapp_phone_number", "META_WHATSAPP_PHONE_NUMBER"
    )
    token_ready = bool(config is not None and getattr(config, "token_ready", False))
    return {
        "configured": bool(config is not None and config.is_active and token_ready),
        "token_ready": token_ready,
        "token_valid": bool(config.is_token_valid) if config is not None else False,
        "page_ready": bool(page_id),
        "instagram_ready": bool(instagram_user_id),
        "whatsapp_identity_ready": bool(whatsapp_identity_id or whatsapp_phone),
        "whatsapp_flag_enabled": bool(
            getattr(settings, "ADS_WHATSAPP_STATUS_ENABLED", False)
        ),
        "page_id": page_id,
        "instagram_user_id": instagram_user_id,
        "whatsapp_identity_id": whatsapp_identity_id,
    }


def availability_for(
    placement: PlacementDefinition,
    config,
    *,
    selected_keys: Iterable[str] = (),
) -> tuple[bool, str]:
    """Return ``(available, reason_if_unavailable)`` for one placement."""
    status = meta_configuration_status(config)
    if not status["configured"]:
        return False, "Meta Ads is not connected yet. Please contact Koraa Ads support."
    if not status["page_ready"]:
        return False, "Meta Page identity is not configured yet. Contact Koraa Ads support."

    if placement.family == "instagram" or placement.key == "whatsapp_status":
        if placement.requires_instagram_user and not status["instagram_ready"]:
            return (
                False,
                "Instagram placements need a linked Instagram Business account in Meta.",
            )

    if placement.key == "whatsapp_status":
        if not status["whatsapp_flag_enabled"]:
            return (
                False,
                "WhatsApp Status requires Meta eligibility and is not enabled for "
                "this Koraa Ads account. Choose Facebook or Instagram placements instead.",
            )
        if not status["whatsapp_identity_ready"]:
            return (
                False,
                "WhatsApp Status needs a configured WhatsApp Business identity in Meta.",
            )
        # Meta requires Instagram Stories alongside WhatsApp Status. Eligibility
        # is reported here; validate_selected_placements enforces the companion
        # placement once the seller chooses their placement set.
        return True, ""

    if placement.family == "facebook" and not status["page_ready"]:
        return False, "Meta Page identity is not configured yet."

    return True, ""


def catalogue(config, *, selected_keys: Iterable[str] = ()) -> list[dict]:
    """Serialize every placement with live availability and seller-safe copy."""
    selected = list(selected_keys or ())
    rows = []
    for placement in PLACEMENTS.values():
        available, reason = availability_for(placement, config, selected_keys=selected)
        row = placement.meta_dict()
        row.update(
            {
                "available": available,
                "unavailable_reason": reason,
                "selected": placement.key in selected,
            }
        )
        rows.append(row)
    return rows


def validate_selected_placements(
    keys: Iterable[str], config, *, allow_unconfigured: bool = False
) -> list[str]:
    """Validate a requested placement set, returning normalized keys.

    Raises ``ValueError`` with seller-readable copy. ``allow_unconfigured`` is
    used only in the admin editor for a request already under review.
    """
    normalized: list[str] = []
    for key in keys or []:
        key = str(key).strip()
        if not key:
            continue
        if key not in PLACEMENTS:
            raise ValueError(f"Unknown placement: {key}.")
        if key not in normalized:
            normalized.append(key)
    if not normalized:
        raise ValueError("Select at least one placement.")

    for key in normalized:
        placement = PLACEMENTS[key]
        available, reason = availability_for(
            placement, config, selected_keys=normalized
        )
        if not available and not allow_unconfigured:
            raise ValueError(reason or f"{placement.label} is not available.")

    # Meta also applies this rule when the flag is enabled, so enforce it even
    # in admin editing to avoid launching an invalid ad set.
    if "whatsapp_status" in normalized and "instagram_stories" not in normalized:
        raise ValueError(
            "WhatsApp Status also requires the Instagram Stories placement."
        )
    return normalized


def build_meta_targeting(placements: Iterable[str]) -> dict:
    """Build the targeting placement fields for an ad set."""
    keys = list(placements)
    platforms: list[str] = []
    positions: dict[str, list[str]] = {
        "facebook": [],
        "instagram": [],
        "whatsapp": [],
    }
    for key in keys:
        placement = PLACEMENTS.get(key)
        if placement is None:
            continue
        if placement.platform not in platforms:
            platforms.append(placement.platform)
        # WhatsApp Status needs publisher_platforms to include both whatsapp
        # and instagram, whatsapp_positions=["status"] and
        # instagram_positions=["story"]; the Instagram Stories key is
        # validated before this builder runs.
        if placement.position not in positions[placement.platform]:
            positions[placement.platform].append(placement.position)
    targeting: dict = {"publisher_platforms": platforms}
    if positions["facebook"]:
        targeting["facebook_positions"] = positions["facebook"]
    if positions["instagram"]:
        targeting["instagram_positions"] = positions["instagram"]
    if positions["whatsapp"]:
        targeting["whatsapp_positions"] = positions["whatsapp"]
    return targeting
