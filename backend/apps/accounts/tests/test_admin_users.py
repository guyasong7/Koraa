"""Users admin — the support desk's single view of a person.

The Users changelist and change form must show the storefront owner's picture
and ID card, every store they own, the templates they authored, bought or
applied, and their account/merchant/identity data — without an N+1 query
storm or a broken image when a file lives on private S3.
"""

from __future__ import annotations

import io

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client
from django.urls import reverse
from PIL import Image

from apps.merchants.models import (
    Merchant,
    MerchantIdentity,
    MerchantPayoutAccount,
    MerchantStaff,
)
from apps.orders.models import Order
from apps.stores.models import Store
from apps.themes.models import Template, TemplatePurchase

User = get_user_model()
PASSWORD = "Koraa@2024!"


def _image_file(name="doc.png", color=(220, 40, 40)):
    buffer = io.BytesIO()
    Image.new("RGB", (80, 60), color).save(buffer, format="PNG")
    return SimpleUploadedFile(name, buffer.getvalue(), content_type="image/png")


@pytest.fixture
def media_root(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    return tmp_path


@pytest.fixture
def admin_client(db, media_root):
    admin = User.objects.create_superuser(
        email="admin@koraa.test", full_name="Support Admin", password=PASSWORD
    )
    client = Client()
    client.force_login(admin)
    return client, admin


@pytest.fixture
def person(db, media_root):
    user = User.objects.create_user(
        email="amina@koraa.test",
        full_name="Amina Nkeng",
        password=PASSWORD,
        phone="670011223",
        city="Douala",
        id_card_number="CM-998877",
        is_verified=True,
        role=User.Role.MERCHANT,
    )
    merchant = Merchant.objects.create(
        user=user,
        business_name="Amina Boutique",
        business_type=Merchant.BusinessType.FASHION,
        tier=Merchant.SubscriptionTier.PRO,
        is_verified=True,
        phone="670011223",
        city="Douala",
        country="CM",
    )
    identity = MerchantIdentity.objects.create(
        merchant=merchant,
        verification_status=MerchantIdentity.VerificationStatus.APPROVED,
        first_name="Amina",
        last_name="Nkeng",
        document_type="National ID",
        document_number="CM-998877",
        id_document=_image_file("front.png", (200, 20, 20)),
        id_document_back=_image_file("back.png", (20, 200, 20)),
        selfie_with_id=_image_file("selfie.png", (20, 20, 200)),
    )
    store = Store.objects.create(
        merchant=merchant,
        name="Amina Fashion House",
        slug="amina-fashion",
        currency="XAF",
        status=Store.Status.PUBLISHED,
        logo=_image_file("logo.png", (10, 10, 10)),
    )
    template = Template.objects.create(
        slug="amina-editorial",
        name="Amina Editorial",
        description="An editorial template.",
        author=user,
        is_free=False,
        price=5000,
        status=Template.Status.APPROVED,
        scan_status=Template.ScanStatus.CLEAN,
    )
    store.template_applied = template
    store.save(update_fields=["template_applied"])
    purchase = TemplatePurchase.objects.create(
        template=template,
        user=user,
        store=store,
        amount_paid=5000,
        currency="XAF",
        status=TemplatePurchase.Status.COMPLETED,
    )
    MerchantPayoutAccount.objects.create(
        merchant=merchant,
        provider=MerchantPayoutAccount.Provider.MTN,
        name="Amina Nkeng",
        phone="670011223",
        is_default=True,
    )
    teammate = User.objects.create_user(
        email="teammate@koraa.test", full_name="Teammate", password=PASSWORD
    )
    MerchantStaff.objects.create(
        merchant=merchant,
        store=store,
        user=teammate,
        role=MerchantStaff.Role.MANAGER,
        status=MerchantStaff.Status.ACCEPTED,
    )
    Order.objects.create(
        store=store,
        customer_name="Buyer",
        customer_email="buyer@example.com",
        shipping_address="1 Rue",
        city="Douala",
        total_amount="12000.00",
    )
    return {
        "user": user,
        "merchant": merchant,
        "identity": identity,
        "store": store,
        "template": template,
        "purchase": purchase,
    }


@pytest.mark.django_db
class TestUsersChangelist:
    def test_list_shows_owner_photo_id_card_stores_and_templates(
        self, admin_client, person, monkeypatch
    ):
        client, _admin = admin_client
        # Pretend storage is private S3: the admin must use presigned URLs.
        from apps.accounts import admin as accounts_admin
        from apps.common import admin_images

        def fake_signed(fieldfile, **kwargs):
            if not fieldfile or not getattr(fieldfile, "name", ""):
                return None
            return f"https://signed.example.test/{fieldfile.name}?X-Amz-Signature=abc"

        monkeypatch.setattr(accounts_admin, "signed_media_url", fake_signed)
        monkeypatch.setattr(admin_images, "signed_media_url", fake_signed)

        response = client.get(reverse("admin:accounts_user_changelist"))
        assert response.status_code == 200
        body = response.content.decode()
        assert "amina@koraa.test" in body
        assert "Amina Boutique" in body
        assert "Amina Fashion House" in body
        assert "Authored:" in body and "Bought:" in body and "Applied:" in body
        assert "ID" in body and "Front" in body and "Back" in body
        assert "Selfie" in body
        # Presigned owner photo and ID card thumbnails.
        assert "https://signed.example.test/avatars/" in body or (
            "https://signed.example.test/stores/logos/" in body
        )
        assert "https://signed.example.test/merchants/identity_docs/front.png" in body
        assert "https://signed.example.test/merchants/identity_docs/back.png" in body
        assert "https://signed.example.test/merchants/identity_docs/selfies/selfie.png" in body

    def test_changelist_css_is_registered(self, admin_client, person):
        client, _admin = admin_client
        response = client.get(reverse("admin:accounts_user_changelist"))
        assert response.status_code == 200
        assert "accounts/admin_users.css" in response.content.decode()

    def test_search_finds_user_by_store_and_template(self, admin_client, person):
        client, _admin = admin_client
        url = reverse("admin:accounts_user_changelist")

        by_store = client.get(url, {"q": "Amina Fashion House"})
        assert by_store.status_code == 200
        assert "amina@koraa.test" in by_store.content.decode()

        by_template = client.get(url, {"q": "Amina Editorial"})
        assert by_template.status_code == 200
        assert "amina@koraa.test" in by_template.content.decode()

        by_license = client.get(url, {"q": person["purchase"].license_key})
        assert by_license.status_code == 200
        assert "amina@koraa.test" in by_license.content.decode()

    def test_list_makes_a_bounded_number_of_queries(
        self, admin_client, person, django_assert_max_num_queries
    ):
        client, _admin = admin_client
        url = reverse("admin:accounts_user_changelist")
        # Warm up session/auth queries.
        client.get(url)
        with django_assert_max_num_queries(25):
            response = client.get(url)
        assert response.status_code == 200


@pytest.mark.django_db
class TestUserDetail:
    def test_detail_renders_profile_stores_templates_team_and_orders(
        self, admin_client, person, monkeypatch
    ):
        client, _admin = admin_client
        from apps.accounts import admin as accounts_admin
        from apps.common import admin_images

        fake = lambda fieldfile, **kwargs: (
            f"https://signed.example.test/{fieldfile.name}?sig=1"
            if fieldfile
            else None
        )
        monkeypatch.setattr(accounts_admin, "signed_media_url", fake)
        monkeypatch.setattr(admin_images, "signed_media_url", fake)
        user = person["user"]
        response = client.get(
            reverse("admin:accounts_user_change", args=[user.pk])
        )
        assert response.status_code == 200
        body = response.content.decode()
        assert "Amina Nkeng" in body
        assert "Amina Boutique" in body
        assert "Amina Fashion House" in body
        assert "Amina Editorial" in body
        assert "KORAA-" in body
        assert "Teammate" in body
        assert "teammate@koraa.test" in body
        assert "670011223" in body
        assert "CM-998877" in body
        assert "buyer@example.com" in body
        # Document images are presigned and labelled.
        assert "ID — front" in body
        assert "ID — back" in body
        assert "Selfie with ID" in body
        assert "signed.example.test/merchants/identity_docs/front.png" in body
        assert "signed.example.test/merchants/identity_docs/selfies/selfie.png" in body
        # CSS is loaded.
        assert "accounts/admin_users.css" in body

    def test_detail_handles_a_user_with_no_merchant_profile(self, admin_client):
        client, _admin = admin_client
        shopper = User.objects.create_user(
            email="shopper@koraa.test",
            full_name="Plain Shopper",
            password=PASSWORD,
            role=User.Role.SHOPPER,
        )
        response = client.get(
            reverse("admin:accounts_user_change", args=[shopper.pk])
        )
        assert response.status_code == 200
        body = response.content.decode()
        assert "shopper@koraa.test" in body
        assert "no merchant profile" in body.lower()

    def test_owner_photo_falls_back_to_store_logo_when_no_avatar(self, admin_client, person):
        from apps.accounts.admin import _owner_photo_url

        user = person["user"]
        # No avatar yet: the store logo is used so the list is not a wall of initials.
        assert _owner_photo_url(user).endswith(".png")
