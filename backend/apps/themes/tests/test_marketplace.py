"""Template marketplace API — upload, scan gate, acquisition, download.

Covers the merchant-facing flow end to end with the payment gateway mocked:
upload a package (accepted or rejected by the scanner), obtain free or paid
templates, verify a Fapshi payment without trusting the client or the webhook
payload, and stream a sanitised package only to someone entitled to it.
"""

from __future__ import annotations

import hashlib
import io
import json
import zipfile
from decimal import Decimal
from urllib.parse import urlsplit

import pytest
from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient

from apps.merchants.models import Merchant
from apps.payments import fapshi
from apps.payments.models import PaymentTransaction, RevenueSplit
from apps.stores.models import Store
from apps.themes.models import Template, TemplatePurchase

User = get_user_model()
PASSWORD = "Koraa@2024!"


def png_bytes(color=(180, 40, 40)):
    out = io.BytesIO()
    Image.new("RGB", (100, 70), color).save(out, format="PNG")
    return out.getvalue()


def manifest(**overrides):
    data = {
        "name": "Noir Editorial",
        "description": "A bold editorial storefront.",
        "version": "1.0.0",
        "template_type": "full_site",
        "category": "fashion",
        "tags": ["fashion"],
        "features": ["Hero"],
        "config": {
            "primary_color": "#112233",
            "font": "Inter",
            "heading_font": "Raleway",
            "button_style": "square",
            "layout": "editorial",
        },
        "sections": [
            {"type": "hero", "order": 10, "enabled": True, "settings": {"title": "Hello"}},
            {"type": "catalog", "order": 20, "enabled": True, "settings": {}},
        ],
        "screenshots": ["preview.png"],
    }
    data.update(overrides)
    return data


def package_zip(data: dict | None = None, *, entries: dict | None = None) -> bytes:
    if entries is None:
        entries = {
            "manifest.json": json.dumps(data or manifest()).encode(),
            "preview.png": png_bytes(),
            "README.md": b"# Noir Editorial",
        }
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name, value in entries.items():
            if isinstance(value, str):
                value = value.encode()
            zf.writestr(name, value)
    return out.getvalue()


@pytest.fixture
def media_root(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    return tmp_path


@pytest.fixture
def author(db):
    return User.objects.create_user(
        email="author@koraa.test", full_name="Template Author", password=PASSWORD
    )


@pytest.fixture
def buyer(db):
    return User.objects.create_user(
        email="buyer@koraa.test", full_name="Template Buyer", password=PASSWORD
    )


@pytest.fixture
def other_user(db):
    return User.objects.create_user(
        email="stranger@koraa.test", full_name="Stranger", password=PASSWORD
    )


@pytest.fixture
def staff(db):
    return User.objects.create_user(
        email="staff@koraa.test",
        full_name="Koraa Staff",
        password=PASSWORD,
        is_staff=True,
    )


@pytest.fixture
def buyer_store(db, buyer):
    merchant = Merchant.objects.create(user=buyer, business_name="Buyer Shop", country="CM")
    return Store.objects.create(merchant=merchant, name="Buyer Shop", slug="buyer-shop", currency="XAF")


def make_template(
    author,
    *,
    slug="noir-editorial",
    name="Noir Editorial",
    is_free=True,
    price=Decimal("0.00"),
    status=Template.Status.APPROVED,
    scan_status=Template.ScanStatus.CLEAN,
    with_package=True,
    package_bytes=None,
    sections=None,
    config=None,
):
    template = Template.objects.create(
        slug=slug,
        name=name,
        description="A template.",
        author=author,
        is_free=is_free,
        price=price,
        currency="XAF",
        status=status,
        scan_status=scan_status,
        default_config=config
        or {
            "primary_color": "#112233",
            "font": "Inter",
            "heading_font": "Raleway",
            "button_style": "square",
            "layout": "editorial",
        },
        section_presets=sections
        or [
            {"type": "hero", "order": 10, "enabled": True, "settings": {"title": "Hello"}},
            {"type": "catalog", "order": 20, "enabled": True, "settings": {}},
        ],
        scan_report={"status": "clean", "errors": [], "checks": {}},
    )
    if with_package:
        blob = package_bytes or package_zip()
        template.package_file.save(f"{slug}.zip", ContentFile(blob), save=False)
        template.package_hash = hashlib.sha256(blob).hexdigest()
        template.save(update_fields=["package_file", "package_hash"])
    return template


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


# ── Upload & scan gate ───────────────────────────────────────────────────────


@pytest.mark.django_db
class TestUpload:
    def test_upload_clean_package_is_scanned_and_stored(self, author, media_root):
        client = client_for(author)
        upload = SimpleUploadedFile(
            "noir.zip", package_zip(), content_type="application/zip"
        )
        response = client.post(
            "/api/v1/templates/",
            {
                "source_files": upload,
                "price": "0",
                "description": "Uploaded from the dashboard.",
                "tags": "fashion, dark",
            },
            format="multipart",
        )
        assert response.status_code == 201, response.data
        data = response.data
        assert data["name"] == "Noir Editorial"
        assert data["scan_status"] == "clean"
        assert data["status"] == "pending_review"
        assert data["is_free"] is True
        assert data["default_config"]["primary_color"] == "#112233"
        assert [s["type"] for s in data["section_presets"]] == ["hero", "catalog"]
        assert data["scan_report"]["status"] == "clean"
        assert data["thumbnail"]
        assert data["screenshots"]

        template = Template.objects.get(pk=data["id"])
        assert template.package_file.name.startswith("templates/packages/")
        template.package_file.seek(0)
        stored_bytes = template.package_file.read()
        assert template.package_hash == hashlib.sha256(stored_bytes).hexdigest()
        # The stored archive is the rebuilt, sanitised one.
        with zipfile.ZipFile(io.BytesIO(stored_bytes)) as zf:
            stored_manifest = json.loads(zf.read("manifest.json"))
        assert stored_manifest["name"] == "Noir Editorial"
        assert "section_presets" not in stored_manifest

    def test_upload_rejects_unsafe_package_with_scan_report(self, author, media_root):
        client = client_for(author)
        bad = package_zip(manifest(description="<script>alert(1)</script>"))
        response = client.post(
            "/api/v1/templates/",
            {
                "source_files": SimpleUploadedFile(
                    "bad.zip", bad, content_type="application/zip"
                )
            },
            format="multipart",
        )
        assert response.status_code == 400
        assert "scan_report" in response.data
        assert response.data["scan_report"]["status"] == "rejected"
        assert any("script" in e.lower() for e in response.data["scan_report"]["errors"])
        assert Template.objects.count() == 0

    def test_upload_rejects_dangerous_file_inside_package(self, author, media_root):
        client = client_for(author)
        bad = package_zip(
            entries={
                "manifest.json": json.dumps(manifest()).encode(),
                "shell.php": b"<?php system($_GET['c']); ?>",
            }
        )
        response = client.post(
            "/api/v1/templates/",
            {
                "source_files": SimpleUploadedFile(
                    "bad.zip", bad, content_type="application/zip"
                )
            },
            format="multipart",
        )
        assert response.status_code == 400
        assert "disallowed" in response.data["detail"].lower()
        assert Template.objects.count() == 0

    def test_upload_requires_a_package(self, author, media_root):
        client = client_for(author)
        response = client.post(
            "/api/v1/templates/", {"name": "No package"}, format="multipart"
        )
        assert response.status_code == 400

    def test_paid_upload_below_minimum_price_is_refused(self, author, media_root):
        client = client_for(author)
        response = client.post(
            "/api/v1/templates/",
            {
                "source_files": SimpleUploadedFile(
                    "noir.zip", package_zip(), content_type="application/zip"
                ),
                "price": "500",
                "is_free": "false",
            },
            format="multipart",
        )
        assert response.status_code == 400
        assert "price" in response.data

    def test_paid_upload_keeps_price_and_marks_not_free(self, author, media_root):
        client = client_for(author)
        response = client.post(
            "/api/v1/templates/",
            {
                "source_files": SimpleUploadedFile(
                    "noir.zip", package_zip(), content_type="application/zip"
                ),
                "price": "15000",
                "is_free": "false",
            },
            format="multipart",
        )
        assert response.status_code == 201, response.data
        assert response.data["is_free"] is False
        assert Decimal(response.data["price"]) == Decimal("15000.00")

    def test_upload_requires_authentication(self, media_root):
        client = APIClient()
        response = client.post(
            "/api/v1/templates/",
            {
                "source_files": SimpleUploadedFile(
                    "noir.zip", package_zip(), content_type="application/zip"
                )
            },
            format="multipart",
        )
        assert response.status_code == 401


# ── Marketplace listing & detail ─────────────────────────────────────────────


@pytest.mark.django_db
class TestListingAndDetail:
    def test_list_only_exposes_approved_clean_templates(self, author):
        good = make_template(author, slug="good", name="Good")
        make_template(author, slug="dirty", name="Dirty", scan_status=Template.ScanStatus.REJECTED)
        make_template(author, slug="pending", name="Pending", scan_status=Template.ScanStatus.PENDING)
        make_template(author, slug="draft", name="Draft", status=Template.Status.DRAFT)

        response = APIClient().get("/api/v1/templates/")
        assert response.status_code == 200
        results = response.data.get("results", response.data)
        assert [row["slug"] for row in results] == [good.slug]

    def test_author_sees_own_pending_and_rejected_templates_in_detail(self, author):
        template = make_template(
            author, slug="unlisted", status=Template.Status.PENDING_REVIEW
        )
        client = client_for(author)
        response = client.get(f"/api/v1/templates/{template.slug}/")
        assert response.status_code == 200
        assert response.data["scan_report"] is not None

        anon = APIClient()
        assert anon.get(f"/api/v1/templates/{template.slug}/").status_code == 404

    def test_scan_report_is_hidden_from_other_users(self, author, buyer):
        template = make_template(author)
        response = client_for(buyer).get(f"/api/v1/templates/{template.slug}/")
        assert response.status_code == 200
        assert response.data["scan_report"] is None

    def test_my_uploads_lists_author_templates_with_scan_state(self, author, buyer):
        mine = make_template(author, slug="mine", status=Template.Status.PENDING_REVIEW)
        make_template(buyer, slug="theirs")
        response = client_for(author).get("/api/v1/templates/my_uploads/")
        assert response.status_code == 200
        results = response.data.get("results", response.data)
        assert [row["slug"] for row in results] == [mine.slug]
        assert results[0]["scan_status"] == "clean"


# ── Free acquisition ─────────────────────────────────────────────────────────


@pytest.mark.django_db
class TestFreePurchase:
    def test_free_purchase_is_completed_idempotently_with_a_licence(self, author, buyer, buyer_store):
        template = make_template(author, is_free=True)
        client = client_for(buyer)

        first = client.post(
            f"/api/v1/templates/{template.slug}/purchase/",
            {"store_id": str(buyer_store.id)},
            format="json",
        )
        assert first.status_code == 201, first.data
        assert first.data["status"] == "completed"
        purchase = TemplatePurchase.objects.get(pk=first.data["purchase_id"])
        assert purchase.status == TemplatePurchase.Status.COMPLETED
        assert purchase.amount_paid == Decimal("0.00")
        assert purchase.license_key.startswith("KORAA-")
        assert purchase.store_id == buyer_store.id

        second = client.post(
            f"/api/v1/templates/{template.slug}/purchase/",
            {"store_id": str(buyer_store.id)},
            format="json",
        )
        assert second.status_code == 200
        assert second.data["purchase_id"] == first.data["purchase_id"]
        assert TemplatePurchase.objects.filter(template=template, user=buyer).count() == 1

    def test_free_purchase_rejects_someone_elses_store(self, author, buyer, other_user, buyer_store):
        template = make_template(author, is_free=True)
        client = client_for(other_user)
        response = client.post(
            f"/api/v1/templates/{template.slug}/purchase/",
            {"store_id": str(buyer_store.id)},
            format="json",
        )
        assert response.status_code == 404

    def test_author_obtaining_own_template_is_told_they_own_it(self, author):
        template = make_template(author, is_free=True)
        response = client_for(author).post(
            f"/api/v1/templates/{template.slug}/purchase/", {}, format="json"
        )
        assert response.status_code == 200
        assert response.data["status"] == "owned"
        assert not TemplatePurchase.objects.filter(template=template, user=author).exists()

    def test_my_templates_lists_completed_purchases(self, author, buyer):
        template = make_template(author, is_free=True)
        client = client_for(buyer)
        client.post(f"/api/v1/templates/{template.slug}/purchase/", {}, format="json")
        response = client.get("/api/v1/templates/my_templates/")
        assert response.status_code == 200
        assert len(response.data) == 1
        assert response.data[0]["template"]["slug"] == template.slug
        assert response.data[0]["status"] == "completed"
        assert response.data[0]["license_key"].startswith("KORAA-")

    def test_cannot_purchase_a_template_that_failed_the_scan(self, author, buyer):
        template = make_template(
            author, scan_status=Template.ScanStatus.REJECTED, status=Template.Status.PENDING_REVIEW
        )
        # The author can see their own rejected row, but purchase refuses it.
        response = client_for(author).post(
            f"/api/v1/templates/{template.slug}/purchase/", {}, format="json"
        )
        assert response.status_code == 400
        # A buyer cannot even see an unlisted/dirty template.
        assert client_for(buyer).post(
            f"/api/v1/templates/{template.slug}/purchase/", {}, format="json"
        ).status_code == 404


# ── Paid acquisition via Fapshi ──────────────────────────────────────────────


@pytest.fixture
def fapshi_mock(monkeypatch):
    state = {"calls": [], "status": "PENDING", "trans_ids": []}

    def fake_direct_pay(**kwargs):
        state["calls"].append(kwargs)
        trans_id = f"fapshi-tx-{len(state['calls'])}"
        state["trans_ids"].append(trans_id)
        return trans_id

    monkeypatch.setattr("apps.themes.payments.direct_pay", fake_direct_pay)
    monkeypatch.setattr(
        "apps.themes.payments.payment_status",
        lambda trans_id: state["status"],
    )
    return state


@pytest.mark.django_db
class TestPaidPurchase:
    def test_phone_is_required(self, author, buyer, fapshi_mock):
        template = make_template(
            author, is_free=False, price=Decimal("5000.00")
        )
        response = client_for(buyer).post(
            f"/api/v1/templates/{template.slug}/purchase/", {}, format="json"
        )
        assert response.status_code == 400
        assert "phone" in response.data["detail"].lower()
        assert fapshi_mock["calls"] == []

    def test_initiates_pending_purchase_and_reuses_it_while_pending(
        self, author, buyer, buyer_store, fapshi_mock
    ):
        template = make_template(author, is_free=False, price=Decimal("5000.00"))
        client = client_for(buyer)
        first = client.post(
            f"/api/v1/templates/{template.slug}/purchase/",
            {"phone": "670000001", "store_id": str(buyer_store.id)},
            format="json",
        )
        assert first.status_code == 200, first.data
        assert first.data["status"] == "pending"
        assert first.data["transaction_id"] == "fapshi-tx-1"
        assert first.data["license_key"].startswith("KORAA-")
        assert len(fapshi_mock["calls"]) == 1
        call = fapshi_mock["calls"][0]
        assert call["amount"] == Decimal("5000.00")
        assert call["phone"] == "670000001"
        assert call["email"] == buyer.email
        assert call["external_id"].startswith("tpl-")

        purchase = TemplatePurchase.objects.get(template=template, user=buyer)
        assert purchase.status == TemplatePurchase.Status.PENDING
        assert purchase.store_id == buyer_store.id
        txn = purchase.transaction
        assert txn.fapshi_trans_id == "fapshi-tx-1"
        assert txn.status == "pending"
        assert txn.metadata["template_purchase_id"] == str(purchase.id)
        assert txn.metadata["template_id"] == str(template.id)

        # A second tap while the USSD prompt is open must not charge twice.
        second = client.post(
            f"/api/v1/templates/{template.slug}/purchase/",
            {"phone": "670000001", "store_id": str(buyer_store.id)},
            format="json",
        )
        assert second.status_code == 200
        assert second.data["reused"] is True
        assert second.data["purchase_id"] == first.data["purchase_id"]
        assert len(fapshi_mock["calls"]) == 1
        assert TemplatePurchase.objects.filter(template=template, user=buyer).count() == 1
        assert PaymentTransaction.objects.count() == 1

    def test_verify_success_settles_purchase_and_records_revenue_split_once(
        self, author, buyer, fapshi_mock
    ):
        template = make_template(author, is_free=False, price=Decimal("5000.00"))
        client = client_for(buyer)
        start = client.post(
            f"/api/v1/templates/{template.slug}/purchase/",
            {"phone": "670000001"},
            format="json",
        )
        purchase_id = start.data["purchase_id"]

        fapshi_mock["status"] = "PENDING"
        pending = client.get(f"/api/v1/templates/purchases/{purchase_id}/verify/")
        assert pending.status_code == 200
        assert pending.data["status"] == "pending"

        fapshi_mock["status"] = "SUCCESSFUL"
        settled = client.get(f"/api/v1/templates/purchases/{purchase_id}/verify/")
        assert settled.status_code == 200, settled.data
        assert settled.data["status"] == "completed"
        assert settled.data["license_key"].startswith("KORAA-")
        assert settled.data["template_slug"] == template.slug

        purchase = TemplatePurchase.objects.get(pk=purchase_id)
        assert purchase.status == TemplatePurchase.Status.COMPLETED
        purchase.transaction.refresh_from_db()
        assert purchase.transaction.status == "successful"
        assert purchase.transaction.settled_at is not None

        splits = RevenueSplit.objects.filter(transaction=purchase.transaction)
        assert splits.count() == 2
        platform = splits.get(recipient_type="platform")
        creator = splits.get(recipient_type="creator")
        assert platform.amount == Decimal("1500.00")
        assert creator.amount == Decimal("3500.00")
        assert creator.recipient_id == author.id

        # Polling again (or a replaying webhook) must not duplicate splits.
        again = client.get(f"/api/v1/templates/purchases/{purchase_id}/verify/")
        assert again.status_code == 200
        assert again.data["status"] == "completed"
        assert RevenueSplit.objects.filter(transaction=purchase.transaction).count() == 2

    def test_verify_failure_marks_purchase_failed_and_allows_a_retry(
        self, author, buyer, fapshi_mock
    ):
        template = make_template(author, is_free=False, price=Decimal("5000.00"))
        client = client_for(buyer)
        first = client.post(
            f"/api/v1/templates/{template.slug}/purchase/",
            {"phone": "670000001"},
            format="json",
        )
        fapshi_mock["status"] = "FAILED"
        failed = client.get(
            f"/api/v1/templates/purchases/{first.data['purchase_id']}/verify/"
        )
        assert failed.data["status"] == "failed"
        assert TemplatePurchase.objects.get(pk=first.data["purchase_id"]).status == "failed"

        fapshi_mock["status"] = "PENDING"
        retry = client.post(
            f"/api/v1/templates/{template.slug}/purchase/",
            {"phone": "670000002"},
            format="json",
        )
        assert retry.status_code == 200
        assert retry.data["transaction_id"] == "fapshi-tx-2"
        assert len(fapshi_mock["calls"]) == 2
        assert fapshi_mock["calls"][0]["external_id"] != fapshi_mock["calls"][1]["external_id"]
        assert PaymentTransaction.objects.filter(
            user=buyer, metadata__template_purchase_id=first.data["purchase_id"]
        ).count() == 2

    def test_gateway_rejection_fails_the_purchase(
        self, author, buyer, monkeypatch
    ):
        template = make_template(author, is_free=False, price=Decimal("5000.00"))

        def reject(**kwargs):
            raise fapshi.FapshiRejected("Insufficient balance")

        monkeypatch.setattr("apps.themes.payments.direct_pay", reject)
        client = client_for(buyer)
        response = client.post(
            f"/api/v1/templates/{template.slug}/purchase/",
            {"phone": "670000001"},
            format="json",
        )
        assert response.status_code == 400
        purchase = TemplatePurchase.objects.get(template=template, user=buyer)
        assert purchase.status == TemplatePurchase.Status.FAILED
        assert purchase.transaction.status == "failed"

    def test_gateway_outage_leaves_attempt_unresolved_and_does_not_recharge(
        self, author, buyer, monkeypatch
    ):
        template = make_template(author, is_free=False, price=Decimal("5000.00"))

        def down(**kwargs):
            raise fapshi.FapshiUnavailable("timeout")

        monkeypatch.setattr("apps.themes.payments.direct_pay", down)
        client = client_for(buyer)
        response = client.post(
            f"/api/v1/templates/{template.slug}/purchase/",
            {"phone": "670000001"},
            format="json",
        )
        assert response.status_code == 202
        assert response.data["unavailable"] is True
        purchase = TemplatePurchase.objects.get(template=template, user=buyer)
        assert purchase.status == TemplatePurchase.Status.PENDING
        assert purchase.transaction.status == "pending"
        assert purchase.transaction.metadata["unresolved"] is True

        # Retrying must not issue a second charge while the first is unresolved.
        again = client.post(
            f"/api/v1/templates/{template.slug}/purchase/",
            {"phone": "670000001"},
            format="json",
        )
        assert again.status_code == 202
        assert again.data["reused"] is True

    def test_only_the_buyer_or_staff_can_verify(self, author, buyer, other_user, staff, fapshi_mock):
        template = make_template(author, is_free=False, price=Decimal("5000.00"))
        start = client_for(buyer).post(
            f"/api/v1/templates/{template.slug}/purchase/",
            {"phone": "670000001"},
            format="json",
        )
        purchase_id = start.data["purchase_id"]
        url = f"/api/v1/templates/purchases/{purchase_id}/verify/"

        assert client_for(other_user).get(url).status_code == 404
        assert client_for(staff).get(url).status_code == 200
        assert APIClient().get(url).status_code == 401


@pytest.mark.django_db
class TestWebhook:
    def _started(self, author, buyer, fapshi_mock):
        template = make_template(author, is_free=False, price=Decimal("5000.00"))
        response = client_for(buyer).post(
            f"/api/v1/templates/{template.slug}/purchase/",
            {"phone": "670000001"},
            format="json",
        )
        purchase = TemplatePurchase.objects.get(pk=response.data["purchase_id"])
        return template, purchase

    def test_rejects_bad_webhook_secret(self, author, buyer, fapshi_mock, monkeypatch):
        template, purchase = self._started(author, buyer, fapshi_mock)
        monkeypatch.setattr(fapshi, "webhook_secret_ok", lambda supplied: False)
        response = APIClient().post(
            "/api/v1/templates/webhook/",
            {"externalId": purchase.transaction.external_id, "status": "SUCCESSFUL"},
            format="json",
        )
        assert response.status_code == 403
        purchase.refresh_from_db()
        assert purchase.status == TemplatePurchase.Status.PENDING

    def test_re_fetches_status_and_settles_a_confirmed_webhook(
        self, author, buyer, fapshi_mock, monkeypatch
    ):
        template, purchase = self._started(author, buyer, fapshi_mock)
        monkeypatch.setattr(fapshi, "webhook_secret_ok", lambda supplied: supplied == "good")
        fapshi_mock["status"] = "SUCCESSFUL"
        response = APIClient().post(
            "/api/v1/templates/webhook/",
            {"externalId": purchase.transaction.external_id, "status": "PENDING"},
            headers={"x-wh-secret": "good"},
            format="json",
        )
        assert response.status_code == 200
        assert response.data["status"] == "processed"
        purchase.refresh_from_db()
        assert purchase.status == TemplatePurchase.Status.COMPLETED
        assert RevenueSplit.objects.filter(transaction=purchase.transaction).count() == 2

    def test_forged_successful_payload_cannot_settle_an_unpaid_purchase(
        self, author, buyer, fapshi_mock, monkeypatch
    ):
        template, purchase = self._started(author, buyer, fapshi_mock)
        monkeypatch.setattr(fapshi, "webhook_secret_ok", lambda supplied: True)
        fapshi_mock["status"] = "FAILED"
        response = APIClient().post(
            "/api/v1/templates/webhook/",
            {"externalId": purchase.transaction.external_id, "status": "SUCCESSFUL"},
            format="json",
        )
        assert response.status_code == 200
        purchase.refresh_from_db()
        assert purchase.status == TemplatePurchase.Status.FAILED
        assert not RevenueSplit.objects.filter(transaction=purchase.transaction).exists()

    def test_unknown_transaction_is_ignored(self, monkeypatch):
        monkeypatch.setattr(fapshi, "webhook_secret_ok", lambda supplied: True)
        response = APIClient().post(
            "/api/v1/templates/webhook/", {"externalId": "nope"}, format="json"
        )
        assert response.status_code == 200
        assert response.data["status"] == "ignored"


# ── Downloads ────────────────────────────────────────────────────────────────


@pytest.mark.django_db
class TestDownloads:
    def test_paid_template_download_requires_completed_purchase(self, author, buyer, fapshi_mock):
        template = make_template(author, is_free=False, price=Decimal("5000.00"))
        client = client_for(buyer)
        refused = client.get(f"/api/v1/templates/{template.slug}/download/")
        assert refused.status_code == 403

        start = client.post(
            f"/api/v1/templates/{template.slug}/purchase/",
            {"phone": "670000001"},
            format="json",
        )
        # Still pending — no download yet.
        assert client.get(f"/api/v1/templates/{template.slug}/download/").status_code == 403

        fapshi_mock["status"] = "SUCCESSFUL"
        client.get(f"/api/v1/templates/purchases/{start.data['purchase_id']}/verify/")

        issued = client.get(f"/api/v1/templates/{template.slug}/download/")
        assert issued.status_code == 200, issued.data
        assert issued.data["download_url"].startswith("http://testserver/api/v1/")
        assert issued.data["expires_in"] == 600
        assert issued.data["filename"] == f"{template.slug}-{template.version}.zip"
        assert issued.data["package_hash"] == template.package_hash
        template.refresh_from_db()
        assert template.downloads == 1

        parts = urlsplit(issued.data["download_url"])
        streamed = APIClient().get(f"{parts.path}?{parts.query}")
        assert streamed.status_code == 200
        assert streamed["Content-Type"] == "application/zip"
        assert streamed["X-Content-Type-Options"] == "nosniff"
        assert "attachment" in streamed["Content-Disposition"]
        assert b"".join(streamed.streaming_content) == template.package_file.read()

    def test_free_template_is_downloadable_by_any_authenticated_user(
        self, author, buyer, fapshi_mock
    ):
        template = make_template(author, is_free=True)
        issued = client_for(buyer).get(f"/api/v1/templates/{template.slug}/download/")
        assert issued.status_code == 200
        parts = urlsplit(issued.data["download_url"])
        streamed = APIClient().get(f"{parts.path}?{parts.query}")
        assert streamed.status_code == 200
        template.refresh_from_db()
        assert template.downloads == 1

    def test_download_requires_authentication(self, author):
        template = make_template(author, is_free=True)
        assert APIClient().get(f"/api/v1/templates/{template.slug}/download/").status_code == 401

    def test_missing_package_and_non_clean_templates_cannot_be_downloaded(self, author, buyer):
        client = client_for(buyer)
        no_package = make_template(author, slug="empty", with_package=False)
        assert client.get(f"/api/v1/templates/{no_package.slug}/download/").status_code == 400

        dirty = make_template(
            author,
            slug="dirty",
            scan_status=Template.ScanStatus.REJECTED,
            status=Template.Status.PENDING_REVIEW,
        )
        # Author can see the row but it must not serve the file.
        assert client_for(author).get(f"/api/v1/templates/{dirty.slug}/download/").status_code == 400

    def test_tampered_token_and_wrong_template_are_rejected(self, author, buyer):
        template = make_template(author, is_free=True)
        issued = client_for(buyer).get(f"/api/v1/templates/{template.slug}/download/")
        parts = urlsplit(issued.data["download_url"])
        token = parts.query.split("token=", 1)[1]

        bad = APIClient().get(f"{parts.path}?token={token[:-4]}xxxx")
        assert bad.status_code == 403

        other = make_template(author, slug="other-template", name="Other", is_free=True)
        wrong = APIClient().get(
            f"/api/v1/templates/packages/{other.pk}/file/?token={token}"
        )
        assert wrong.status_code == 403

    def test_download_requires_a_token(self, author, buyer):
        template = make_template(author, is_free=True)
        response = APIClient().get(
            f"/api/v1/templates/packages/{template.pk}/file/"
        )
        assert response.status_code == 403
