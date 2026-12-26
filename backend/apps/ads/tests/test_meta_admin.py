"""Meta credential security, operator configuration, tasks and commands."""

from __future__ import annotations

import io
import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from cryptography.fernet import Fernet
from django.core.exceptions import ImproperlyConfigured
from django.core.management import call_command
from django.utils import timezone

from apps.ads import crypto, meta, payments, placements, services, tasks
from apps.ads.models import (
    AdCampaign,
    AdvertisingAuditLog,
    MetaAdAccount,
    MetaBusinessConfiguration,
)
from apps.ads.serializers import MetaBusinessConfigurationSerializer

from .conftest import (
    ADMIN_API,
    fund_wallet,
    make_published_campaign,
    set_insight_rows,
    submit_request_via_service,
)

pytestmark = pytest.mark.django_db


# ── Encryption / secret handling ─────────────────────────────────────────────


def test_crypto_roundtrip_prefix_fingerprint_and_empty_values():
    secret = "EAAB_crypto_secret_token_1234567890"
    encrypted = crypto.encrypt_secret(secret)
    assert encrypted.startswith("fernet:")
    assert secret not in encrypted
    assert crypto.decrypt_secret(encrypted) == secret
    assert crypto.encrypt_secret("") == ""
    assert crypto.encrypt_secret(None) == ""
    assert crypto.decrypt_secret("") == ""
    assert crypto.decrypt_secret(None) == ""

    first = crypto.fingerprint_secret(secret)
    second = crypto.fingerprint_secret(secret)
    assert first == second
    assert len(first) == 12
    assert secret not in first
    assert first != crypto.fingerprint_secret(secret + "x")
    assert crypto.fingerprint_secret("") == ""
    assert crypto.fingerprint_secret(None) == ""


def test_crypto_rejects_invalid_key_tampering_and_wrong_key(settings):
    secret = "EAAB_crypto_secret_token_1234567890"
    encrypted = crypto.encrypt_secret(secret)
    ciphertext = encrypted[len("fernet:"):]

    tampered = ciphertext[:-1] + ("A" if ciphertext[-1] != "A" else "B")
    with pytest.raises(ImproperlyConfigured) as tampered_exc:
        crypto.decrypt_secret(f"fernet:{tampered}")
    assert ciphertext not in str(tampered_exc.value)

    settings.ADS_TOKEN_ENCRYPTION_KEY = Fernet.generate_key().decode()
    with pytest.raises(ImproperlyConfigured) as wrong_exc:
        crypto.decrypt_secret(encrypted)
    assert ciphertext not in str(wrong_exc.value)

    settings.ADS_TOKEN_ENCRYPTION_KEY = "not-a-valid-fernet-key"
    with pytest.raises(ImproperlyConfigured):
        crypto.encrypt_secret(secret)


def test_crypto_derives_key_from_django_secret_when_unset(settings):
    settings.ADS_TOKEN_ENCRYPTION_KEY = ""
    encrypted = crypto.encrypt_secret("derived-secret-token")
    assert encrypted.startswith("fernet:")
    assert crypto.decrypt_secret(encrypted) == "derived-secret-token"


def test_model_encrypts_secrets_at_rest_and_never_serializes_them(meta_config):
    config, _ = meta_config
    token = "EAAB_model_secret_token_1234567890"
    app_secret = "app_secret_value_should_stay_hidden"
    config.access_token = token
    config.app_secret = app_secret
    config.save()
    config.refresh_from_db()

    assert config.access_token_encrypted.startswith("fernet:")
    assert config.app_secret_encrypted.startswith("fernet:")
    assert token not in config.access_token_encrypted
    assert app_secret not in config.app_secret_encrypted
    assert token not in config.app_secret_encrypted
    assert config.access_token == token
    assert config.app_secret == app_secret
    assert config.has_access_token is True
    assert config.has_app_secret is True

    data = MetaBusinessConfigurationSerializer(config).data
    rendered = str(data)
    assert "access_token" not in data
    assert "app_secret" not in data
    assert "access_token_encrypted" not in data
    assert "app_secret_encrypted" not in data
    assert token not in rendered
    assert app_secret not in rendered
    assert data["has_access_token"] is True
    assert data["has_app_secret"] is True

    masked = config.mask_for_audit()
    assert masked["has_access_token"] is True
    assert token not in str(masked)
    assert app_secret not in str(masked)


def test_env_fallbacks_for_secret_and_identity_fields(meta_config, settings):
    config, _ = meta_config
    config.access_token = ""
    config.app_secret = ""
    config.default_page_id = ""
    config.default_instagram_user_id = ""
    config.default_whatsapp_identity_id = ""
    config.default_whatsapp_phone_number = ""
    config.save()

    settings.META_ACCESS_TOKEN = "EAAB_env_token_1234567890"
    settings.META_APP_SECRET = "env_app_secret"
    settings.META_PAGE_ID = "111111111111"
    settings.META_INSTAGRAM_USER_ID = "222222222222"
    settings.META_WHATSAPP_IDENTITY_ID = "333333333333"
    settings.META_WHATSAPP_PHONE_NUMBER = "+237600000000"

    config.refresh_from_db()
    assert config.access_token == "EAAB_env_token_1234567890"
    assert config.app_secret == "env_app_secret"
    assert config.has_access_token is True
    assert config.resolved_page_id == "111111111111"
    assert config.resolved_instagram_user_id == "222222222222"
    assert config.resolved_whatsapp_identity_id == "333333333333"
    assert config.resolved_whatsapp_phone_number == "+237600000000"

    # Stored values take precedence over environment fallbacks.
    config.access_token = "EAAB_stored_token_1234567890"
    config.app_secret = "stored_app_secret"
    config.default_page_id = "444444444444"
    config.default_whatsapp_phone_number = "+237611111111"
    config.save()
    assert config.access_token == "EAAB_stored_token_1234567890"
    assert config.app_secret == "stored_app_secret"
    assert config.resolved_page_id == "444444444444"
    assert config.resolved_whatsapp_phone_number == "+237611111111"

    settings.META_ACCESS_TOKEN = ""
    config.access_token = ""
    config.save()
    assert config.has_access_token is False
    assert config.token_ready is False


def test_token_ready_respects_expiry(meta_config, settings):
    config, _ = meta_config
    config.token_expires_at = timezone.now() - timedelta(minutes=5)
    config.save()
    assert config.token_ready is False
    assert placements.meta_configuration_status(config)["configured"] is False
    assert placements.meta_configuration_status(config)["token_ready"] is False

    config.token_expires_at = timezone.now() + timedelta(days=1)
    config.save()
    assert config.token_ready is True
    status = placements.meta_configuration_status(config)
    assert status["configured"] is True
    assert status["token_ready"] is True


# ── save_meta_configuration / admin config API ───────────────────────────────


def test_save_meta_configuration_creates_encrypts_and_audits(admin_user):
    assert services.get_active_configuration() is None
    config = services.save_meta_configuration(
        data={
            "name": "Koraa Meta Production",
            "business_id": "2628134404355407",
            "business_name": "Koraa",
            "app_id": "1577929064125323",
            "graph_api_version": "v27.0",
            "default_page_id": "100000000001",
            "default_instagram_user_id": "200000000002",
            "access_token": "EAAB_saved_secret_token_1234567890",
            "app_secret": "saved_app_secret",
            "is_active": True,
        },
        actor=admin_user,
    )
    config.refresh_from_db()
    assert config.name == "Koraa Meta Production"
    assert config.is_active is True
    assert config.is_token_valid is False
    assert config.access_token_encrypted.startswith("fernet:")
    assert "EAAB_saved_secret_token" not in config.access_token_encrypted
    assert config.access_token == "EAAB_saved_secret_token_1234567890"
    assert config.app_secret == "saved_app_secret"
    assert config.has_app_secret is True

    audit = AdvertisingAuditLog.objects.get(action="meta.config_updated")
    assert audit.actor_id == admin_user.id
    assert audit.entity_type == "meta_configuration"
    assert audit.entity_id == str(config.id)
    assert audit.metadata["token_changed"] is True
    assert "access_token" not in audit.metadata["fields"]
    assert "app_secret" not in audit.metadata["fields"]
    assert "business_id" in audit.metadata["fields"]
    assert "EAAB_saved_secret_token" not in str(audit.metadata)

    # Updating non-secret fields preserves the existing token.
    updated = services.save_meta_configuration(
        data={"name": "Koraa Meta Renamed", "business_name": "Koraa SARL"},
        actor=admin_user,
    )
    updated.refresh_from_db()
    assert updated.name == "Koraa Meta Renamed"
    assert updated.business_name == "Koraa SARL"
    assert updated.access_token == "EAAB_saved_secret_token_1234567890"
    assert updated.app_secret == "saved_app_secret"
    latest_audit = AdvertisingAuditLog.objects.filter(action="meta.config_updated").first()
    assert latest_audit.metadata["token_changed"] is False
    assert "token replaced" not in latest_audit.summary


def test_admin_meta_config_patch_updates_and_hides_secrets(admin_client, admin_user, meta_config):
    config, _ = meta_config
    old_token = config.access_token
    response = admin_client.patch(
        f"{ADMIN_API}/meta/config/",
        {
            "name": "Koraa Meta Updated",
            "default_page_id": "123456789",
            "default_instagram_user_id": "987654321",
            "default_whatsapp_identity_id": "555666777",
            "access_token": "EAAB_new_secret_token_1234567890",
            "app_secret": "new_app_secret",
            "graph_api_version": "v27.0",
        },
        format="json",
    )
    assert response.status_code == 200, response.data
    data = response.data
    assert data["name"] == "Koraa Meta Updated"
    assert data["default_page_id"] == "123456789"
    assert data["has_access_token"] is True
    assert data["has_app_secret"] is True
    assert data["token_ready"] is True
    rendered = str(data)
    assert "EAAB_new_secret_token" not in rendered
    assert "new_app_secret" not in rendered
    assert "access_token_encrypted" not in rendered

    config.refresh_from_db()
    assert config.access_token == "EAAB_new_secret_token_1234567890"
    assert config.access_token != old_token
    assert config.app_secret == "new_app_secret"
    assert config.access_token_encrypted.startswith("fernet:")

    # Blank secret fields on a later update leave stored secrets untouched.
    blank = admin_client.patch(
        f"{ADMIN_API}/meta/config/",
        {"name": "No Erase", "access_token": "", "app_secret": ""},
        format="json",
    )
    assert blank.status_code == 200
    config.refresh_from_db()
    assert config.access_token == "EAAB_new_secret_token_1234567890"
    assert config.app_secret == "new_app_secret"

    # Invalid identifiers and API versions are rejected before saving.
    for payload, field in (
        ({"default_page_id": "not-a-number"}, "default_page_id"),
        ({"default_instagram_user_id": "ig_user"}, "default_instagram_user_id"),
        ({"default_whatsapp_identity_id": "wa-id"}, "default_whatsapp_identity_id"),
        ({"graph_api_version": "27"}, "graph_api_version"),
    ):
        bad = admin_client.patch(f"{ADMIN_API}/meta/config/", payload, format="json")
        assert bad.status_code == 400, (payload, bad.status_code, bad.data)
        assert bad.data["code"] == "validation_error"
        assert field in bad.data["fields"]
    config.refresh_from_db()
    assert config.default_page_id == "123456789"

    # POST is accepted as an alias for PATCH.
    posted = admin_client.post(
        f"{ADMIN_API}/meta/config/", {"default_page_name": "Koraa Page"}, format="json"
    )
    assert posted.status_code == 200
    assert posted.data["default_page_name"] == "Koraa Page"


def test_admin_meta_config_encryption_failure_returns_safe_error(
    admin_client, meta_config, settings
):
    config, _ = meta_config
    stored_before = config.access_token_encrypted
    settings.ADS_TOKEN_ENCRYPTION_KEY = "broken-key"
    response = admin_client.patch(
        f"{ADMIN_API}/meta/config/",
        {"access_token": "EAAB_should_not_be_stored_123456"},
        format="json",
    )
    assert response.status_code == 503
    assert response.data["code"] == "configuration_error"
    assert "EAAB_should_not_be_stored" not in str(response.data)
    config.refresh_from_db()
    assert config.access_token_encrypted == stored_before
    assert "EAAB_should_not_be_stored" not in config.access_token_encrypted


# ── Meta ad account sync / default selection ─────────────────────────────────


def test_sync_meta_accounts_updates_creates_and_logs(admin_user, meta_config, fake_meta):
    existing, _ = meta_config
    account = MetaAdAccount.objects.get(ad_account_id="act_1150852111057702")
    account.name = "Old Name"
    account.last_synced_at = None
    account.save(update_fields=["name", "last_synced_at"])

    result = services.sync_meta_accounts(actor=admin_user)
    assert result == {"created": 1, "updated": 1, "total": 2}

    account.refresh_from_db()
    assert account.name == "Koraa Ads XAF"
    assert account.currency == "XAF"
    assert account.is_default is True
    assert account.is_active is True
    assert account.last_synced_at is not None
    assert account.configuration_id == existing.id

    usd = MetaAdAccount.objects.get(ad_account_id="act_1196401189790535")
    assert usd.currency == "USD"
    assert usd.is_default is False
    assert usd.is_active is True
    assert MetaAdAccount.objects.filter(is_default=True).count() == 1

    audit = AdvertisingAuditLog.objects.get(action="meta.accounts_synced")
    assert audit.actor_id == admin_user.id
    assert audit.metadata == {"created": 1, "updated": 1}


def test_sync_meta_accounts_prefers_preferred_then_wallet_currency_and_keeps_default(
    meta_config, fake_meta, settings, monkeypatch
):
    rows = [
        {
            "id": "111",
            "name": "Koraa Ads XAF A",
            "currency": "XAF",
            "timezone_name": "Africa/Douala",
            "account_status": 1,
        },
        {
            "id": "act_222",
            "name": "Koraa Ads XAF B",
            "currency": "XAF",
            "timezone_name": "Africa/Douala",
            "account_status": 1,
        },
        {
            "id": "act_333",
            "name": "Koraa Ads USD",
            "currency": "USD",
            "timezone_name": "Africa/Douala",
            "account_status": 1,
        },
    ]
    monkeypatch.setattr(fake_meta, "list_ad_accounts", lambda self: rows)
    settings.META_AD_ACCOUNT_ID = "222"
    MetaAdAccount.objects.update(is_default=False)

    result = services.sync_meta_accounts()
    assert result["total"] == 3
    a = MetaAdAccount.objects.get(ad_account_id="act_111")
    b = MetaAdAccount.objects.get(ad_account_id="act_222")
    usd = MetaAdAccount.objects.get(ad_account_id="act_333")
    assert a.currency == "XAF"
    assert b.is_default is True
    assert a.is_default is False
    assert usd.is_default is False
    assert MetaAdAccount.objects.filter(is_default=True).count() == 1

    # With no default, an unknown preferred id falls back to a matching
    # wallet-currency account when one exists.
    MetaAdAccount.objects.update(is_default=False)
    settings.META_AD_ACCOUNT_ID = "999"
    services.sync_meta_accounts()
    a.refresh_from_db()
    b.refresh_from_db()
    usd.refresh_from_db()
    assert a.is_default is True
    assert b.is_default is False
    assert usd.is_default is False
    assert MetaAdAccount.objects.filter(is_default=True).count() == 1

    # An existing active default (even USD, bridged by FX) is preserved by
    # sync; admin choice is not silently overridden by currency.
    MetaAdAccount.objects.update(is_default=False)
    MetaAdAccount.objects.filter(pk=usd.pk).update(is_default=True)
    settings.META_AD_ACCOUNT_ID = ""
    services.sync_meta_accounts()
    a.refresh_from_db()
    b.refresh_from_db()
    usd.refresh_from_db()
    assert usd.is_default is True
    assert a.is_default is False
    assert b.is_default is False
    assert MetaAdAccount.objects.filter(is_default=True).count() == 1


def test_sync_meta_accounts_defaults_active_usd_account_when_no_matching_currency(
    meta_config, fake_meta, monkeypatch
):
    rows = [
        {
            "id": "111",
            "name": "Koraa Ads USD",
            "currency": "USD",
            "timezone_name": "Africa/Douala",
            "account_status": 1,
        },
    ]
    monkeypatch.setattr(fake_meta, "list_ad_accounts", lambda self: rows)
    MetaAdAccount.objects.update(is_default=False)

    services.sync_meta_accounts()
    usd = MetaAdAccount.objects.get(ad_account_id="act_111")
    assert usd.currency == "USD"
    assert usd.is_default is True
    assert MetaAdAccount.objects.filter(is_default=True).count() == 1

    # A USD default remains the active default on the next sync.
    services.sync_meta_accounts()
    usd.refresh_from_db()
    assert usd.is_default is True
    assert MetaAdAccount.objects.filter(is_default=True).count() == 1


def test_sync_meta_accounts_errors_and_missing_config(meta_config, fake_meta):
    fake_meta.fail_on = "list_ad_accounts"
    fake_meta.failure_exception = meta.MetaPermissionError(
        "Missing ads_management token EAAB_secret_1234567890"
    )
    with pytest.raises(services.AdsError) as exc:
        services.sync_meta_accounts()
    assert exc.value.status_code == 503
    assert exc.value.code == "meta_error"
    assert "permission" in exc.value.message.lower()
    assert "EAAB_secret" not in exc.value.message

    MetaAdAccount.objects.all().delete()
    MetaBusinessConfiguration.objects.all().delete()
    with pytest.raises(services.AdsError) as missing:
        services.sync_meta_accounts()
    assert missing.value.code == "meta_not_configured"


def test_set_default_meta_account_validation_and_audit(admin_user, meta_config):
    config, default_account = meta_config
    second = MetaAdAccount.objects.create(
        configuration=config,
        ad_account_id="act_222222222222",
        name="Second XAF",
        currency="XAF",
        is_active=True,
        is_default=False,
    )
    usd = MetaAdAccount.objects.create(
        configuration=config,
        ad_account_id="act_333333333333",
        name="USD Account",
        currency="USD",
        is_active=True,
        is_default=False,
    )

    updated = services.set_default_meta_account(second.id, actor=admin_user)
    assert updated.is_default is True
    default_account.refresh_from_db()
    assert default_account.is_default is False
    assert MetaAdAccount.objects.filter(is_default=True).count() == 1
    assert AdvertisingAuditLog.objects.filter(
        action="meta.default_account_set", actor_id=admin_user.id
    ).exists()

    # Any active currency can be the default; launch resolves FX separately.
    updated_usd = services.set_default_meta_account(usd.id, actor=admin_user)
    assert updated_usd.is_default is True
    second.refresh_from_db()
    assert second.is_default is False
    assert MetaAdAccount.objects.filter(is_default=True).count() == 1

    second.is_active = False
    second.save(update_fields=["is_active"])
    with pytest.raises(services.AdsError) as inactive:
        services.set_default_meta_account(second.id, actor=admin_user)
    assert inactive.value.status_code == 400

    with pytest.raises(services.AdsError) as missing:
        services.set_default_meta_account(uuid.uuid4(), actor=admin_user)
    assert missing.value.status_code == 404
    assert missing.value.code == "not_found"


def test_meta_overview_lists_active_accounts_default_first(meta_config):
    config, account = meta_config
    inactive = MetaAdAccount.objects.create(
        configuration=config,
        ad_account_id="act_444444444444",
        name="Inactive XAF",
        currency="XAF",
        is_active=False,
        is_default=False,
    )
    second = MetaAdAccount.objects.create(
        configuration=config,
        ad_account_id="act_555555555555",
        name="Alpha XAF",
        currency="XAF",
        is_active=True,
        is_default=False,
    )
    overview = services.meta_overview(config)
    assert overview["status"]["configured"] is True
    assert overview["status"]["page_ready"] is True
    assert overview["status"]["instagram_ready"] is True
    assert overview["status"]["whatsapp_identity_ready"] is True
    ids = [row["ad_account_id"] for row in overview["accounts"]]
    assert ids == [account.ad_account_id, second.ad_account_id]
    assert str(inactive.id) not in [row["id"] for row in overview["accounts"]]
    assert overview["accounts"][0]["is_default"] is True


# ── Admin Meta endpoints ─────────────────────────────────────────────────────


def test_admin_meta_overview_hides_secrets_and_shows_setup_status(
    admin_client, meta_config
):
    config, account = meta_config
    response = admin_client.get(f"{ADMIN_API}/meta/")
    assert response.status_code == 200
    data = response.data
    assert data["configuration_exists"] is True
    assert data["configuration"]["has_access_token"] is True
    assert data["configuration"]["has_app_secret"] is False
    assert data["configuration"]["token_ready"] is True
    assert data["configuration"]["resolved_page_id"] == "100000000001"
    assert data["configuration"]["resolved_instagram_user_id"] == "200000000002"
    assert data["configuration"]["resolved_whatsapp_identity_id"] == "300000000003"
    assert data["configuration"]["effective_status"]["configured"] is True
    assert data["status"]["configured"] is True
    assert data["environment"]["has_access_token"] is False
    assert data["environment"]["page_id_set"] is False
    assert data["environment"]["graph_api_version"] == "v27.0"
    assert data["meta"]["accounts"][0]["ad_account_id"] == account.ad_account_id
    assert len(data["accounts"]) == 1
    placements = {row["key"]: row for row in data["placements"]}
    assert placements["whatsapp_status"]["available"] is False
    rendered = str(data)
    assert "EAAB_fake_token_for_tests" not in rendered
    assert "access_token_encrypted" not in rendered


def test_admin_meta_overview_without_db_config_uses_effective_env_shell(
    admin_client, settings
):
    settings.META_ACCESS_TOKEN = "EAAB_env_shell_token_1234567890"
    settings.META_PAGE_ID = "111222333"
    settings.META_INSTAGRAM_USER_ID = "444555666"
    settings.META_WHATSAPP_PHONE_NUMBER = "+237600000001"
    settings.META_GRAPH_API_VERSION = "v27.0"
    response = admin_client.get(f"{ADMIN_API}/meta/")
    assert response.status_code == 200
    data = response.data
    assert data["configuration_exists"] is False
    assert data["configuration"]["has_access_token"] is True
    assert data["configuration"]["resolved_page_id"] == "111222333"
    assert data["configuration"]["resolved_instagram_user_id"] == "444555666"
    assert data["configuration"]["resolved_whatsapp_phone_number"] == "+237600000001"
    # The unsaved env shell is inactive until persisted/activated in DB.
    assert data["configuration"]["is_active"] is False
    assert data["status"]["configured"] is False
    assert data["meta"]["status"]["configured"] is False
    assert data["environment"]["has_access_token"] is True
    assert data["environment"]["page_id_set"] is True
    assert "EAAB_env_shell_token" not in str(data)


def test_admin_meta_validate_endpoint_valid_and_invalid(
    admin_client, meta_config, fake_meta
):
    config, _ = meta_config
    config.is_token_valid = False
    config.save(update_fields=["is_token_valid"])
    ok_response = admin_client.post(f"{ADMIN_API}/meta/validate/", {}, format="json")
    assert ok_response.status_code == 200, ok_response.data
    assert ok_response.data["result"] == {"ok": True, "status": "valid"}
    assert ok_response.data["configuration"]["is_token_valid"] is True
    config.refresh_from_db()
    assert config.is_token_valid is True
    assert config.last_error == ""
    assert "EAAB_fake_token_for_tests" not in str(ok_response.data)

    fake_meta.fail_on = "validate_token"
    fake_meta.failure_exception = meta.MetaAuthError(
        "Session expired for EAAB_fake_token_for_tests_1234567890", code="190"
    )
    invalid = admin_client.post(f"{ADMIN_API}/meta/validate/", {}, format="json")
    assert invalid.status_code == 400
    assert invalid.data["result"]["ok"] is False
    assert invalid.data["result"]["status"] == "invalid"
    assert invalid.data["result"]["code"] == "190"
    assert "authorization" in invalid.data["result"]["error"].lower()
    assert "EAAB_fake_token_for_tests" not in str(invalid.data)
    config.refresh_from_db()
    assert config.is_token_valid is False
    assert config.last_checked_at is not None
    assert "authorization" in config.last_error.lower()


def test_admin_meta_sync_accounts_and_default_endpoints(
    admin_client, admin_user, meta_config, fake_meta
):
    config, account = meta_config
    sync_response = admin_client.post(f"{ADMIN_API}/meta/sync-accounts/", {}, format="json")
    assert sync_response.status_code == 200, sync_response.data
    assert sync_response.data["result"] == {"created": 1, "updated": 1, "total": 2}
    assert len(sync_response.data["accounts"]) == 2
    assert "EAAB_fake_token" not in str(sync_response.data)
    assert AdvertisingAuditLog.objects.filter(
        action="meta.accounts_synced", actor_id=admin_user.id
    ).exists()

    second = MetaAdAccount.objects.create(
        configuration=config,
        ad_account_id="act_222222222222",
        name="Second XAF",
        currency="XAF",
        is_active=True,
        is_default=False,
    )
    usd = MetaAdAccount.objects.create(
        configuration=config,
        ad_account_id="act_333333333333",
        name="USD Account",
        currency="USD",
        is_active=True,
        is_default=False,
    )
    default_response = admin_client.post(
        f"{ADMIN_API}/meta/accounts/{second.id}/default/", {}, format="json"
    )
    assert default_response.status_code == 200
    assert default_response.data["is_default"] is True
    account.refresh_from_db()
    assert account.is_default is False

    usd_default = admin_client.post(
        f"{ADMIN_API}/meta/accounts/{usd.id}/default/", {}, format="json"
    )
    assert usd_default.status_code == 200
    assert usd_default.data["is_default"] is True
    second.refresh_from_db()
    assert second.is_default is False
    missing = admin_client.post(
        f"{ADMIN_API}/meta/accounts/{uuid.uuid4()}/default/", {}, format="json"
    )
    assert missing.status_code == 404

    fake_meta.fail_on = "list_ad_accounts"
    fake_meta.failure_exception = meta.MetaAuthError("expired token EAAB_fake_token_for_tests")
    failed_sync = admin_client.post(f"{ADMIN_API}/meta/sync-accounts/", {}, format="json")
    assert failed_sync.status_code == 503
    assert failed_sync.data["code"] == "meta_error"
    assert "authorization" in failed_sync.data["error"].lower()
    assert "EAAB_fake_token_for_tests" not in str(failed_sync.data)


# ── Celery tasks ─────────────────────────────────────────────────────────────


def test_check_meta_health_states(meta_config, fake_meta, settings):
    config, _ = meta_config

    # Valid token: persists healthy state.
    config.is_token_valid = False
    config.last_error = "old error"
    config.save(update_fields=["is_token_valid", "last_error"])
    assert tasks.check_meta_health() == {"ok": True, "status": "valid"}
    config.refresh_from_db()
    assert config.is_token_valid is True
    assert config.last_error == ""
    assert config.last_checked_at is not None

    # Invalid token: safe message and no secret in stored error.
    fake_meta.fail_on = "validate_token"
    fake_meta.failure_exception = meta.MetaAuthError(
        "Session expired EAAB_fake_token_for_tests_1234567890", code="190"
    )
    invalid = tasks.check_meta_health()
    assert invalid["ok"] is False
    assert invalid["status"] == "invalid"
    assert invalid["code"] == "190"
    assert "authorization" in invalid["error"].lower()
    assert "EAAB_fake_token_for_tests" not in invalid["error"]
    config.refresh_from_db()
    assert config.is_token_valid is False
    assert "authorization" in config.last_error.lower()
    assert config.last_checked_at is not None

    # Token missing.
    fake_meta.fail_on = None
    config.access_token = ""
    config.save()
    missing = tasks.check_meta_health()
    assert missing == {"ok": False, "status": "token_missing"}
    config.refresh_from_db()
    assert config.is_token_valid is False
    assert "not configured" in config.last_error.lower()
    assert config.last_checked_at is not None

    # Token expired locally without a network call.
    config.access_token = "EAAB_expiring_token_1234567890"
    config.token_expires_at = timezone.now() - timedelta(minutes=1)
    config.save()
    fake_meta.instances.clear()
    expired = tasks.check_meta_health()
    assert expired == {"ok": False, "status": "token_expired"}
    assert fake_meta.instances == []
    config.refresh_from_db()
    assert config.is_token_valid is False
    assert "expired" in config.last_error.lower()

    # No active configuration at all.
    MetaBusinessConfiguration.objects.update(is_active=False)
    assert tasks.check_meta_health() == {"ok": False, "status": "not_configured"}


def test_publish_campaign_task_success_and_non_retryable_failure(
    seller, admin_user, meta_config, fake_meta
):
    total = Decimal("5000") * Decimal("1.10")
    fund_wallet(seller, total)
    req = submit_request_via_service(seller, ad_budget="5000")
    services.decide_request(request_id=req.id, actor=admin_user, decision="approve")
    campaign = services.launch_request(req.id, actor=admin_user, confirm=True)

    result = tasks.publish_campaign(str(campaign.id))
    assert result == {"ok": True, "status": "paused"}
    campaign.refresh_from_db()
    assert campaign.status == AdCampaign.Status.PAUSED
    assert campaign.meta_campaign_id == "meta_campaign_1"

    # Non-retryable failure returns the safe outcome instead of retrying.
    total = Decimal("5000") * Decimal("1.10")
    fund_wallet(seller, total)
    req2 = submit_request_via_service(seller, ad_budget="5000")
    services.decide_request(request_id=req2.id, actor=admin_user, decision="approve")
    campaign2 = services.launch_request(req2.id, actor=admin_user, confirm=True)
    fake_meta.fail_on = "create_campaign"
    fake_meta.failure_exception = meta.MetaAuthError("Session expired")
    failed = tasks.publish_campaign(str(campaign2.id))
    assert failed["ok"] is False
    assert failed["status"] == "failed"
    assert failed["retryable"] is False
    assert "authorization" in failed["error"].lower()


def test_sync_tasks_and_reconcile_task(seller, meta_config, fake_meta, monkeypatch):
    campaign, _ = make_published_campaign(seller, budget="2000")
    now = timezone.now()
    AdCampaign.objects.filter(pk=campaign.id).update(
        start_time=now - timedelta(days=1), end_time=now + timedelta(days=3)
    )
    today = timezone.localdate()
    set_insight_rows(
        [
            {
                "date_start": today.isoformat(),
                "date_stop": today.isoformat(),
                "impressions": 250,
                "reach": 180,
                "clicks": 5,
                "spend": "120",
                "actions": [{"action_type": "link_click", "value": "3"}],
            }
        ]
    )
    result = tasks.sync_reports(limit=5)
    assert result["examined"] == 1
    assert result["synced"] == 1
    assert result["errors"] == 0
    campaign.refresh_from_db()
    assert campaign.spent == Decimal("120.00")
    assert campaign.impressions == 250

    set_insight_rows([])
    single = tasks.sync_campaign(str(campaign.id))
    assert single["ok"] is True
    assert single["status"] == AdCampaign.Status.PAUSED

    captured = {}

    def fake_reconcile(**kwargs):
        captured.update(kwargs)
        return {"examined": 0, "successful": 0}

    monkeypatch.setattr(payments, "reconcile_wallet_topups", fake_reconcile)
    reconciled = tasks.reconcile_wallet_topups(older_than_minutes=15, limit=5)
    assert reconciled == {"examined": 0, "successful": 0}
    assert captured == {"older_than_minutes": 15, "limit": 5}
    assert payments.reconcile_wallet_topups is fake_reconcile


# ── Management commands ──────────────────────────────────────────────────────


def test_ads_meta_status_command_outputs_without_secrets(meta_config, fake_meta):
    out = io.StringIO()
    call_command("ads_meta_status", stdout=out)
    text = out.getvalue()
    assert "Configuration: Koraa Meta Business" in text
    assert "business=2628134404355407" in text
    assert "app=1577929064125323" in text
    assert "Token valid for: Koraa" in text
    assert "Ad accounts visible: 2" in text
    assert "act_1150852111057702" in text
    assert "Koraa Ads XAF" in text
    assert "EAAB_fake_token_for_tests" not in text


def test_ads_meta_status_command_handles_missing_config_token_and_error(
    fake_meta, settings
):
    out = io.StringIO()
    call_command("ads_meta_status", stdout=out)
    assert "not configured" in out.getvalue()

    config = MetaBusinessConfiguration.objects.create(
        name="Empty Config", business_id="123", app_id="456", is_active=True
    )
    out = io.StringIO()
    call_command("ads_meta_status", stdout=out)
    text = out.getvalue()
    assert "Configuration: Empty Config" in text
    assert "Access token: missing" in text
    assert all("validate_token" not in [c[0] for c in inst.calls] for inst in fake_meta.instances)

    config.access_token = "EAAB_fake_token_for_tests_1234567890"
    config.save()
    fake_meta.fail_on = "validate_token"
    fake_meta.failure_exception = meta.MetaAuthError("Session expired")
    out = io.StringIO()
    call_command("ads_meta_status", stdout=out)
    text = out.getvalue()
    assert "authorization needs attention" in text.lower()
    assert "EAAB_fake_token_for_tests" not in text

    # Account listing failures are warnings, not crashes.
    fake_meta.fail_on = "list_ad_accounts"
    fake_meta.failure_exception = meta.MetaPermissionError("Missing scope")
    out = io.StringIO()
    call_command("ads_meta_status", stdout=out)
    text = out.getvalue()
    assert "Token valid for: Koraa" in text
    assert "missing a permission" in text.lower()


def test_ads_sync_meta_command_modes(meta_config, fake_meta, monkeypatch):
    out, err = io.StringIO(), io.StringIO()
    call_command("ads_sync_meta", stdout=out, stderr=err)
    text = out.getvalue()
    assert "Ad accounts synced:" in text
    assert "Campaigns synced:" in text
    assert err.getvalue() == ""
    assert MetaAdAccount.objects.filter(ad_account_id="act_1150852111057702").exists()

    def boom(**kwargs):
        raise AssertionError("reports sync must not run with --accounts-only")

    monkeypatch.setattr(services, "sync_all_campaigns", boom)
    out = io.StringIO()
    call_command("ads_sync_meta", "--accounts-only", stdout=out)
    assert "Ad accounts synced:" in out.getvalue()
    assert "Campaigns synced:" not in out.getvalue()

    def accounts_boom(**kwargs):
        raise AssertionError("account sync must not run with --reports-only")

    captured = {}

    def fake_reports(**kwargs):
        captured.update(kwargs)
        return {"examined": 0}

    monkeypatch.setattr(services, "sync_meta_accounts", accounts_boom)
    monkeypatch.setattr(services, "sync_all_campaigns", fake_reports)
    out = io.StringIO()
    call_command("ads_sync_meta", "--reports-only", "--limit", "7", stdout=out)
    assert captured == {"limit": 7}
    assert "Campaigns synced:" in out.getvalue()
    assert "Ad accounts synced" not in out.getvalue()


def test_ads_sync_meta_command_handles_account_sync_failure(monkeypatch):
    out, err = io.StringIO(), io.StringIO()
    call_command("ads_sync_meta", stdout=out, stderr=err)
    assert "Account sync failed:" in err.getvalue()
    assert "Campaigns synced:" in out.getvalue()

    captured = {}

    def fake_reports(**kwargs):
        captured.update(kwargs)
        return {"examined": 0}

    monkeypatch.setattr(services, "sync_all_campaigns", fake_reports)
    out, err = io.StringIO(), io.StringIO()
    call_command("ads_sync_meta", "--reports-only", "--limit", "3", stdout=out, stderr=err)
    assert captured == {"limit": 3}
    assert err.getvalue() == ""


def test_ads_reconcile_command_passes_options(monkeypatch):
    captured = {}

    def fake_reconcile(**kwargs):
        captured.update(kwargs)
        return {"examined": 0, "successful": 0, "failed": 0}

    monkeypatch.setattr(payments, "reconcile_wallet_topups", fake_reconcile)
    out = io.StringIO()
    call_command(
        "ads_reconcile", "--older-than-minutes", "15", "--limit", "5", stdout=out
    )
    assert captured == {"older_than_minutes": 15, "limit": 5}
    assert "Ads top-up reconciliation:" in out.getvalue()
    assert "examined" in out.getvalue()
