"""Shared fixtures and helpers for Koraa Ads tests.

Meta HTTP and Fapshi are faked at the documented seams so tests exercise real
serialization, payload encoding, locking and ledger logic without network
access. No real access tokens are used anywhere in this suite.
"""

from __future__ import annotations

import io
import socket
import uuid
from decimal import Decimal

import pytest
from cryptography.fernet import Fernet
from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.utils import timezone
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient

from apps.ads import services
from apps.ads.models import (
    AdMedia,
    AdvertisingWallet,
    MetaAdAccount,
    MetaBusinessConfiguration,
)
from apps.merchants.models import Merchant
from apps.products.models import Product
from apps.stores.models import Store

User = get_user_model()

API = "/api/v1/ads"
ADMIN_API = f"{API}/admin"
PASSWORD = "Koraa@2024!"

TEST_FERNET_KEY = Fernet.generate_key().decode()


def make_png(width: int = 600, height: int = 600, color=(30, 120, 210)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (width, height), color).save(buffer, format="PNG")
    return buffer.getvalue()


def make_mp4_header() -> bytes:
    # Minimal ftyp box accepted by the upload header check.
    return b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"


@pytest.fixture(autouse=True)
def ads_test_settings(settings, tmp_path, monkeypatch):
    """Isolated media storage, deterministic Ads settings and offline DNS."""
    settings.MEDIA_ROOT = str(tmp_path / "media")
    settings.ADS_TOKEN_ENCRYPTION_KEY = TEST_FERNET_KEY
    settings.ADS_PUBLISH_SYNCHRONOUS = False
    settings.ADS_WHATSAPP_STATUS_ENABLED = False
    settings.ADS_ENABLE_REFUNDS = False
    settings.ADS_SERVICE_FEE_PERCENT = 10.0
    settings.ADS_MIN_BUDGET_XAF = 1000
    settings.ADS_MAX_BUDGET_XAF = 50_000_000
    settings.ADS_MIN_TOPUP_XAF = 500
    settings.ADS_MAX_TOPUP_XAF = 10_000_000
    settings.ADS_MIN_DURATION_DAYS = 1
    settings.ADS_MAX_DURATION_DAYS = 90
    settings.ADS_DEFAULT_COUNTRY = "CM"
    settings.META_ACCESS_TOKEN = ""
    settings.META_APP_SECRET = ""
    settings.META_PAGE_ID = ""
    settings.META_INSTAGRAM_USER_ID = ""
    settings.META_WHATSAPP_IDENTITY_ID = ""
    settings.META_WHATSAPP_PHONE_NUMBER = ""
    settings.META_AD_ACCOUNT_ID = ""
    # Avoid real DNS lookups in destination URL validation.
    monkeypatch.setattr(socket, "getaddrinfo", lambda *args, **kwargs: [])
    # Never touch a Celery broker from Ads tests; tests that care about the
    # dispatch seam patch ``services.dispatch_publish`` themselves.
    monkeypatch.setattr(services, "dispatch_publish", lambda campaign_id: None)


def make_user(email: str | None = None, *, full_name: str = "Test User", **extra):
    email = email or f"user-{uuid.uuid4().hex[:10]}@koraa.test"
    return User.objects.create_user(email=email, full_name=full_name, password=PASSWORD, **extra)


@pytest.fixture
def seller(db):
    return make_user("seller@koraa.test", full_name="Seller One")


@pytest.fixture
def other_seller(db):
    return make_user("other@koraa.test", full_name="Seller Two")


@pytest.fixture
def admin_user(db):
    return make_user(
        "admin@koraa.test", full_name="Koraa Admin", is_staff=True, role="admin"
    )


@pytest.fixture
def staff_user(db):
    return make_user("staff@koraa.test", full_name="Koraa Staff", is_staff=True)


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def anon_client():
    return APIClient()


@pytest.fixture
def seller_client(api_client, seller):
    api_client.force_authenticate(user=seller)
    return api_client


@pytest.fixture
def other_client(other_seller):
    client = APIClient()
    client.force_authenticate(user=other_seller)
    return client


@pytest.fixture
def admin_client(admin_user):
    client = APIClient()
    client.force_authenticate(user=admin_user)
    return client


def make_merchant(user, *, name="Seller Business") -> Merchant:
    return Merchant.objects.create(
        user=user,
        business_name=name,
        country="CM",
        is_verified=True,
    )


def make_store(
    user,
    *,
    name: str = "Seller Store",
    slug: str | None = None,
    status: str = "published",
) -> Store:
    merchant = getattr(user, "merchant", None)
    if merchant is None:
        merchant = make_merchant(user)
    return Store.objects.create(
        merchant=merchant,
        name=name,
        slug=slug or f"store-{uuid.uuid4().hex[:8]}",
        status=status,
        currency="XAF",
        country="CM",
    )


def make_product(
    store: Store,
    *,
    name: str = "Test Product",
    slug: str | None = None,
    status: str = "active",
    price: Decimal = Decimal("15000.00"),
) -> Product:
    return Product.objects.create(
        store=store,
        name=name,
        slug=slug or f"product-{uuid.uuid4().hex[:8]}",
        base_price=price,
        status=status,
    )


def make_media(
    user,
    *,
    kind: str = "image",
    filename: str | None = None,
    raw: bytes | None = None,
) -> AdMedia:
    if kind == "image":
        data = raw or make_png()
        filename = filename or f"creative-{uuid.uuid4().hex[:8]}.png"
        return AdMedia.objects.create(
            user=user,
            file=ContentFile(data, name=filename),
            kind=AdMedia.Kind.IMAGE,
            original_name=filename,
            content_type="image/png",
            size_bytes=len(data),
            width=600,
            height=600,
        )
    data = raw or make_mp4_header()
    filename = filename or f"creative-{uuid.uuid4().hex[:8]}.mp4"
    return AdMedia.objects.create(
        user=user,
        file=ContentFile(data, name=filename),
        kind=AdMedia.Kind.VIDEO,
        original_name=filename,
        content_type="video/mp4",
        size_bytes=len(data),
    )


def png_upload(name: str = "ad.png", width: int = 600, height: int = 600) -> SimpleUploadedFile:
    return SimpleUploadedFile(name, make_png(width, height), content_type="image/png")


@pytest.fixture
def meta_config(db):
    config = MetaBusinessConfiguration.objects.create(
        name="Koraa Meta Business",
        business_id="2628134404355407",
        business_name="Koraa",
        app_id="1577929064125323",
        graph_api_version="v27.0",
        default_page_id="100000000001",
        default_page_name="Koraa Page",
        default_instagram_user_id="200000000002",
        default_instagram_username="koraa",
        default_whatsapp_identity_id="300000000003",
        is_active=True,
        is_token_valid=True,
    )
    config.access_token = "EAAB_fake_token_for_tests_1234567890"
    config.save()
    account = MetaAdAccount.objects.create(
        configuration=config,
        ad_account_id="act_1150852111057702",
        name="Koraa Ads XAF",
        currency="XAF",
        timezone="Africa/Douala",
        is_active=True,
        is_default=True,
    )
    return config, account


def fund_wallet(user, amount) -> AdvertisingWallet:
    wallet = services.get_wallet(user)
    services.credit_wallet_topup(
        wallet_id=wallet.id,
        amount=amount,
        currency=wallet.currency,
        reference="test-topup",
        idempotency_key=f"test-topup:{uuid.uuid4().hex}",
    )
    wallet.refresh_from_db()
    return wallet


def request_payload(media_id, **overrides) -> dict:
    payload = {
        "destination_type": "external_url",
        "destination_url": "https://example.com/offer",
        "media_id": str(media_id),
        "headline": "Fresh sneakers in Buea",
        "description": "Free delivery this week",
        "primary_text": "Order your pair today.",
        "call_to_action": "SHOP_NOW",
        "country_codes": ["CM"],
        "age_min": 18,
        "age_max": 45,
        "gender": "all",
        "placements": ["facebook_feed", "instagram_feed", "instagram_stories"],
        "duration_days": 7,
        "ad_budget": "5000",
        "rights_confirmed": True,
        "policy_confirmed": True,
    }
    payload.update(overrides)
    return payload


def submit_request_via_service(user, **overrides):
    media = overrides.pop("media", None) or make_media(user)
    payload = request_payload(media.id, **overrides)
    payload["destination_type"] = payload.pop("destination_type")
    return services.submit_request(
        user=user,
        validated_data={
            "name": payload.get("name", ""),
            "destination_type": payload["destination_type"],
            "destination_url": payload.get("destination_url", ""),
            "store": payload.get("store"),
            "product": payload.get("product"),
            "headline": payload["headline"],
            "description": payload["description"],
            "primary_text": payload["primary_text"],
            "call_to_action": payload["call_to_action"],
            "country_codes": payload["country_codes"],
            "age_min": payload["age_min"],
            "age_max": payload["age_max"],
            "gender": payload["gender"],
            "placements": payload["placements"],
            "duration_days": payload["duration_days"],
            "start_at": payload.get("start_at"),
            "daily_limit": payload.get("daily_limit"),
            "ad_budget": Decimal(payload["ad_budget"]),
            "rights_confirmed": True,
            "policy_confirmed": True,
            "identity_mode": payload.get("identity_mode", "koraa_managed"),
            "seller_page_id": payload.get("seller_page_id", ""),
            "seller_instagram_user_id": payload.get("seller_instagram_user_id", ""),
            "seller_whatsapp_identity_id": payload.get("seller_whatsapp_identity_id", ""),
            "seller_note": payload.get("seller_note", ""),
        },
        media=media,
        idempotency_key=payload.get("idempotency_key"),
    )


class FakeMetaClient:
    """In-memory stand-in for MetaGraphClient used by publish/control tests."""

    instances: list["FakeMetaClient"] = []
    fail_on: str | None = None
    failure_exception: Exception | None = None
    video_statuses: list[str] = ["ready"]

    def __init__(self, configuration):
        self.configuration = configuration
        self.calls: list[tuple] = []
        self.created = {
            "campaign": "meta_campaign_1",
            "ad_set": "meta_adset_1",
            "creative": "meta_creative_1",
            "ad": "meta_ad_1",
            "image_hash": "img_hash_1",
            "video_id": "video_1",
        }
        FakeMetaClient.instances.append(self)

    def _maybe_fail(self, action):
        if FakeMetaClient.fail_on == action:
            raise FakeMetaClient.failure_exception or RuntimeError(action)

    def create_campaign(self, ad_account_id, payload, **kwargs):
        self.calls.append(("create_campaign", ad_account_id, payload))
        self._maybe_fail("create_campaign")
        return self.created["campaign"]

    def upload_image(self, ad_account_id, raw, filename, **kwargs):
        self.calls.append(("upload_image", ad_account_id, len(raw), filename))
        self._maybe_fail("upload_image")
        return self.created["image_hash"]

    def upload_video(self, ad_account_id, raw, filename, **kwargs):
        self.calls.append(("upload_video", ad_account_id, len(raw), filename, kwargs.get("title")))
        self._maybe_fail("upload_video")
        return self.created["video_id"]

    def get_video_status(self, video_id):
        self.calls.append(("get_video_status", video_id))
        status = (
            FakeMetaClient.video_statuses.pop(0)
            if FakeMetaClient.video_statuses
            else "ready"
        )
        return status

    def create_ad_set(self, ad_account_id, payload, **kwargs):
        self.calls.append(("create_ad_set", ad_account_id, payload))
        self._maybe_fail("create_ad_set")
        return self.created["ad_set"]

    def create_ad_creative(self, ad_account_id, payload, **kwargs):
        self.calls.append(("create_ad_creative", ad_account_id, payload))
        self._maybe_fail("create_ad_creative")
        return self.created["creative"]

    def create_ad(self, ad_account_id, payload, **kwargs):
        self.calls.append(("create_ad", ad_account_id, payload))
        self._maybe_fail("create_ad")
        return self.created["ad"]

    def update_status(self, object_id, status_value, **kwargs):
        self.calls.append(("update_status", object_id, status_value, kwargs.get("action")))
        self._maybe_fail(f"update_status:{kwargs.get('action')}")
        return {"success": True}

    def get_ad_review(self, meta_ad_id):
        self.calls.append(("get_ad_review", meta_ad_id))
        self._maybe_fail("get_ad_review")
        return {"effective_status": "ACTIVE", "review_status": "APPROVED", "issues_info": []}

    _insight_rows = None

    def get_campaign_insights(self, meta_campaign_id, **kwargs):
        self.calls.append(("get_campaign_insights", meta_campaign_id, kwargs))
        self._maybe_fail("get_campaign_insights")
        if FakeMetaClient._insight_rows is not None:
            return FakeMetaClient._insight_rows
        return []

    def validate_token(self):
        self.calls.append(("validate_token",))
        self._maybe_fail("validate_token")
        cfg = self.configuration
        if getattr(cfg, "pk", None):
            cfg.is_token_valid = True
            cfg.last_checked_at = timezone.now()
            cfg.last_error = ""
            cfg.save(update_fields=["is_token_valid", "last_checked_at", "last_error", "updated_at"])
        return {"id": "123", "name": "Koraa"}

    def list_ad_accounts(self):
        self.calls.append(("list_ad_accounts",))
        self._maybe_fail("list_ad_accounts")
        return [
            {
                "id": "act_1150852111057702",
                "name": "Koraa Ads XAF",
                "currency": "XAF",
                "timezone_name": "Africa/Douala",
                "account_status": 1,
            },
            {
                "id": "act_1196401189790535",
                "name": "Koraa Ads USD",
                "currency": "USD",
                "timezone_name": "Africa/Douala",
                "account_status": 1,
            },
        ]


@pytest.fixture
def fake_meta(monkeypatch):
    FakeMetaClient.instances = []
    FakeMetaClient.fail_on = None
    FakeMetaClient.failure_exception = None
    FakeMetaClient.video_statuses = ["ready"]
    FakeMetaClient._insight_rows = None
    from apps.ads import meta

    monkeypatch.setattr(meta, "MetaGraphClient", FakeMetaClient)
    yield FakeMetaClient
    FakeMetaClient._insight_rows = None


def make_published_campaign(user, *, budget="5000", daily_limit=None, **overrides):
    """Create and publish a campaign end-to-end (through services)."""
    _, _, total = services.compute_cost(Decimal(str(budget)))
    wallet = services.get_wallet(user)
    if wallet.balance < total:
        fund_wallet(user, total - wallet.balance)

    request_obj = submit_request_via_service(
        user,
        ad_budget=str(budget),
        daily_limit=daily_limit,
        **overrides,
    )
    reviewer = make_user(
        f"reviewer-{uuid.uuid4().hex[:6]}@koraa.test",
        full_name="Koraa Reviewer",
        is_staff=True,
    )
    services.decide_request(
        request_id=request_obj.id,
        actor=reviewer,
        decision="approve",
    )
    campaign = services.launch_request(request_obj.id, actor=reviewer, confirm=True)
    services.publish_campaign_to_meta(campaign.id)
    campaign.refresh_from_db()
    return campaign, request_obj


def set_insight_rows(rows):
    FakeMetaClient._insight_rows = rows
