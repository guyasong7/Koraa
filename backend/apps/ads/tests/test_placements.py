"""Placement catalogue, availability rules and Meta targeting mapping."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from apps.ads import placements

pytestmark = pytest.mark.django_db


def keys_by_key(rows):
    return {row["key"]: row for row in rows}


def test_catalogue_with_full_active_configuration(meta_config):
    config, _ = meta_config
    rows = placements.catalogue(config)
    by_key = keys_by_key(rows)
    assert set(by_key) == set(placements.PLACEMENTS)
    for key in (
        "facebook_feed",
        "facebook_stories",
        "facebook_reels",
        "instagram_feed",
        "instagram_stories",
        "instagram_reels",
    ):
        assert by_key[key]["available"] is True, key
        assert by_key[key]["unavailable_reason"] == ""
    # WhatsApp Status remains gated by the explicit operator flag even when
    # identities are configured (Meta eligibility is not assumed).
    assert by_key["whatsapp_status"]["available"] is False
    assert "not enabled" in by_key["whatsapp_status"]["unavailable_reason"]
    assert by_key["facebook_feed"]["recommended"] is True
    assert by_key["instagram_feed"]["recommended"] is True
    assert by_key["instagram_stories"]["recommended"] is True
    assert by_key["whatsapp_status"]["requires_whatsapp_identity"] is True


def test_whatsapp_status_available_only_with_flag_and_identity(meta_config, settings):
    config, _ = meta_config
    settings.ADS_WHATSAPP_STATUS_ENABLED = True
    rows = keys_by_key(placements.catalogue(config))
    assert rows["whatsapp_status"]["available"] is True

    config.default_whatsapp_identity_id = ""
    config.default_whatsapp_phone_number = ""
    config.save()
    settings.META_WHATSAPP_IDENTITY_ID = ""
    settings.META_WHATSAPP_PHONE_NUMBER = ""
    rows = keys_by_key(placements.catalogue(config))
    assert rows["whatsapp_status"]["available"] is False
    assert "WhatsApp Business identity" in rows["whatsapp_status"]["unavailable_reason"]

    # A configured phone number alone satisfies the identity readiness check,
    # while a concrete identity id always takes precedence downstream.
    config.default_whatsapp_phone_number = "+237640613698"
    config.save()
    rows = keys_by_key(placements.catalogue(config))
    assert rows["whatsapp_status"]["available"] is True


def test_missing_instagram_blocks_instagram_and_whatsapp(meta_config, settings):
    config, _ = meta_config
    settings.ADS_WHATSAPP_STATUS_ENABLED = True
    config.default_instagram_user_id = ""
    config.save()
    settings.META_INSTAGRAM_USER_ID = ""
    rows = keys_by_key(placements.catalogue(config))
    for key in ("instagram_feed", "instagram_stories", "instagram_reels", "whatsapp_status"):
        assert rows[key]["available"] is False
        assert "Instagram" in rows[key]["unavailable_reason"]
    assert rows["facebook_feed"]["available"] is True


def test_unconfigured_config_marks_everything_unavailable():
    unsaved = SimpleNamespace(
        is_active=False,
        is_token_valid=False,
        token_ready=False,
        default_page_id="",
        default_instagram_user_id="",
        default_whatsapp_identity_id="",
        default_whatsapp_phone_number="",
        resolved_page_id="",
        resolved_instagram_user_id="",
        resolved_whatsapp_identity_id="",
        resolved_whatsapp_phone_number="",
    )
    rows = keys_by_key(placements.catalogue(unsaved))
    assert all(not row["available"] for row in rows.values())
    assert "not connected" in rows["facebook_feed"]["unavailable_reason"]
    status = placements.meta_configuration_status(unsaved)
    assert status["configured"] is False
    assert status["token_ready"] is False


def test_missing_page_blocks_all_placements(meta_config, settings):
    config, _ = meta_config
    config.default_page_id = ""
    config.save()
    settings.META_PAGE_ID = ""
    rows = keys_by_key(placements.catalogue(config))
    assert all(not row["available"] for row in rows.values())
    assert "Page identity" in rows["facebook_feed"]["unavailable_reason"]


def test_environment_identity_fallback_with_db_config(meta_config, settings):
    config, _ = meta_config
    config.default_page_id = ""
    config.default_instagram_user_id = ""
    config.save()
    settings.META_PAGE_ID = "999"
    settings.META_INSTAGRAM_USER_ID = "888"
    status = placements.meta_configuration_status(config)
    assert status["page_id"] == "999"
    assert status["instagram_user_id"] == "888"
    assert status["page_ready"] is True
    assert status["instagram_ready"] is True


def test_validate_selected_placements_normalizes_and_deduplicates(meta_config):
    config, _ = meta_config
    result = placements.validate_selected_placements(
        ["facebook_feed", "facebook_feed", " instagram_feed "], config
    )
    assert result == ["facebook_feed", "instagram_feed"]


def test_validate_selected_placements_rejects_unknown_empty_and_unavailable(meta_config):
    config, _ = meta_config
    with pytest.raises(ValueError, match="Unknown placement"):
        placements.validate_selected_placements(["tiktok_feed"], config)
    with pytest.raises(ValueError, match="at least one"):
        placements.validate_selected_placements([], config)
    with pytest.raises(ValueError, match="not enabled"):
        placements.validate_selected_placements(["whatsapp_status"], config)


def test_allow_unconfigured_allows_staging_but_still_enforces_whatsapp_companion(meta_config, settings):
    config, _ = meta_config
    config.default_page_id = ""
    config.save()
    settings.META_PAGE_ID = ""
    # Admin staging of unavailable placements is permitted.
    staged = placements.validate_selected_placements(
        ["facebook_feed"], config, allow_unconfigured=True
    )
    assert staged == ["facebook_feed"]
    # Companion rule remains enforced regardless of staging.
    with pytest.raises(ValueError, match="Instagram Stories"):
        placements.validate_selected_placements(
            ["whatsapp_status"], config, allow_unconfigured=True
        )


def test_whatsapp_companion_required_even_when_available(meta_config, settings):
    config, _ = meta_config
    settings.ADS_WHATSAPP_STATUS_ENABLED = True
    with pytest.raises(ValueError, match="Instagram Stories"):
        placements.validate_selected_placements(["whatsapp_status"], config)
    result = placements.validate_selected_placements(
        ["whatsapp_status", "instagram_stories"], config
    )
    assert result == ["whatsapp_status", "instagram_stories"]


def test_build_meta_targeting_facebook_and_instagram():
    targeting = placements.build_meta_targeting(
        ["facebook_feed", "facebook_stories", "facebook_reels", "instagram_feed", "instagram_reels"]
    )
    assert targeting["publisher_platforms"] == ["facebook", "instagram"]
    assert targeting["facebook_positions"] == ["feed", "story", "facebook_reels"]
    assert targeting["instagram_positions"] == ["stream", "reels"]
    assert "whatsapp_positions" not in targeting


def test_build_meta_targeting_whatsapp_status_includes_companion_platforms():
    targeting = placements.build_meta_targeting(
        ["facebook_feed", "instagram_stories", "whatsapp_status"]
    )
    assert targeting["publisher_platforms"] == ["facebook", "instagram", "whatsapp"]
    assert targeting["facebook_positions"] == ["feed"]
    assert targeting["instagram_positions"] == ["story"]
    assert targeting["whatsapp_positions"] == ["status"]
    # Deduplication inside a position list
    targeting2 = placements.build_meta_targeting(["instagram_feed", "instagram_stories"])
    assert targeting2["instagram_positions"] == ["stream", "story"]


def test_build_meta_targeting_ignores_unknown_keys():
    assert placements.build_meta_targeting(["unknown"]) == {"publisher_platforms": []}
