"""Branded email templates and manual verification notifications."""

import base64
from email.utils import parseaddr

import pytest
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.template.loader import render_to_string
from rest_framework.test import APIClient

from apps.merchants.models import Merchant, MerchantIdentity
from apps.orders import settlement
from apps.orders.tests.factories import make_order

User = get_user_model()

PASSWORD = "Koraa@2024!"
LOGO_URL = "https://koraa.cm/koraa-logo-white.png"
PNG_BYTES = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


def address(value):
    return parseaddr(value or "")[1].lower()


def html_body(message):
    for content, mimetype in getattr(message, "alternatives", []):
        if mimetype == "text/html":
            return content
    return message.body


def make_merchant(email="manual@koraa.test", business_name="Manual Shop"):
    user = User.objects.create_user(
        email=email, full_name="Manual Merchant", password=PASSWORD
    )
    merchant = Merchant.objects.create(
        user=user, business_name=business_name, country="CM"
    )
    return user, merchant


def upload_file(name="id.png"):
    return SimpleUploadedFile(name, PNG_BYTES, content_type="image/png")


@pytest.mark.django_db
class TestWelcomeAndApprovalEmails:
    def test_registration_sends_branded_welcome_email(self, monkeypatch):
        monkeypatch.setattr(
            "apps.accounts.firebase_admin_links.generate_email_verification_link",
            lambda email: (_ for _ in ()).throw(RuntimeError("no firebase user")),
        )
        response = APIClient().post(
            "/api/v1/auth/register/",
            {
                "email": "welcome@koraa.test",
                "full_name": "Welcome User",
                "phone": "+237600000000",
                "password": PASSWORD,
                "password_confirm": PASSWORD,
            },
            format="json",
        )

        assert response.status_code == 201
        welcome = [m for m in mail.outbox if "welcome" in m.subject.lower()]
        assert len(welcome) == 1
        message = welcome[0]
        assert message.to == ["welcome@koraa.test"]
        assert address(message.from_email) == "support@koraa.cm"
        html = html_body(message)
        assert LOGO_URL in html
        assert "Welcome to Koraa, Welcome User!" in html
        assert "9999px" in html

    def test_approval_sends_email_to_merchant(self):
        user, merchant = make_merchant()
        identity = MerchantIdentity.objects.create(merchant=merchant)
        mail.outbox.clear()

        identity.verification_status = MerchantIdentity.VerificationStatus.APPROVED
        identity.save()

        assert len(mail.outbox) == 1
        message = mail.outbox[0]
        assert message.to == [user.email]
        assert address(message.from_email) == "support@koraa.cm"
        assert "approved" in message.subject.lower()
        html = html_body(message)
        assert LOGO_URL in html
        assert "Manual Shop" in html
        identity.refresh_from_db()
        assert identity.id_document_verified is True
        merchant.refresh_from_db()
        assert merchant.is_verified is True

    def test_approval_email_is_only_sent_on_transition(self):
        user, merchant = make_merchant("once-approval@koraa.test")
        identity = MerchantIdentity.objects.create(
            merchant=merchant,
            verification_status=MerchantIdentity.VerificationStatus.APPROVED,
        )
        mail.outbox.clear()

        identity.save()
        identity.save()

        assert mail.outbox == []


@pytest.mark.django_db
class TestManualVerificationFlow:
    def test_manual_submission_accepts_id_and_notifies_admin(self):
        user, merchant = make_merchant()
        client = APIClient()
        client.force_authenticate(user=user)

        response = client.post(
            "/api/v1/merchants/identity/verify/",
            {
                "id_document": upload_file("front.png"),
                "id_document_back": upload_file("back.png"),
                "selfie_with_id": upload_file("selfie.png"),
            },
            format="multipart",
        )

        assert response.status_code == 200
        assert response.data["status"] == "Pending"
        assert response.data["verification_status"] == "Pending"

        identity = MerchantIdentity.objects.get(merchant=merchant)
        assert identity.verification_status == "Pending"
        assert identity.id_document_verified is False
        assert identity.id_document.name.endswith(".png")
        assert identity.id_document_back.name.endswith(".png")
        assert identity.selfie_with_id.name.endswith(".png")

        assert len(mail.outbox) == 1
        notification = mail.outbox[0]
        assert notification.to == [settings.KYC_REVIEW_EMAIL]
        assert address(notification.from_email) == "support@koraa.cm"
        html = html_body(notification)
        assert LOGO_URL in html
        assert "Manual Merchant" in html
        assert "Manual Shop" in html
        assert "Pending" in html

    def test_patch_identity_upload_marks_pending_and_notifies_admin(self):
        user, merchant = make_merchant("patch@koraa.test")
        client = APIClient()
        client.force_authenticate(user=user)

        response = client.patch(
            "/api/v1/merchants/identity/",
            {"id_document": upload_file()},
            format="multipart",
        )

        assert response.status_code == 200
        assert response.data["verification_status"] == "Pending"
        assert len(mail.outbox) == 1
        assert mail.outbox[0].to == [settings.KYC_REVIEW_EMAIL]

    def test_business_document_upload_does_not_notify_admin(self):
        user, merchant = make_merchant("business@koraa.test")
        client = APIClient()
        client.force_authenticate(user=user)

        response = client.patch(
            "/api/v1/merchants/identity/",
            {"business_document": upload_file("business.png")},
            format="multipart",
        )

        assert response.status_code == 200
        assert mail.outbox == []

    def test_admin_can_approve_and_merchant_is_emailed(self):
        user, merchant = make_merchant("approve-flow@koraa.test")
        identity = MerchantIdentity.objects.create(
            merchant=merchant,
            verification_status=MerchantIdentity.VerificationStatus.PENDING,
        )
        mail.outbox.clear()

        identity.verification_status = MerchantIdentity.VerificationStatus.APPROVED
        identity.save()

        identity.refresh_from_db()
        assert identity.id_document_verified is True
        assert len(mail.outbox) == 1
        assert mail.outbox[0].to == [user.email]
        assert "approved" in mail.outbox[0].subject.lower()


@pytest.mark.django_db
class TestOrderNotificationTemplate:
    def test_merchant_order_email_uses_template_with_logo_and_pill_button(self):
        order = make_order()

        settlement._notify_merchant(order)

        assert len(mail.outbox) == 1
        message = mail.outbox[0]
        assert message.to == [order.store.merchant.user.email]
        assert address(message.from_email) == "support@koraa.cm"
        html = html_body(message)
        assert LOGO_URL in html
        assert order.store.name in html
        assert "border-radius:9999px" in html


class TestEmailTemplateBranding:
    TEMPLATES = [
        (
            "emails/welcome.html",
            {"user_name": "Ada", "dashboard_url": "https://koraa.cm"},
        ),
        (
            "emails/verify_email.html",
            {"otp": "123456", "dashboard_url": "https://koraa.cm"},
        ),
        (
            "emails/verify_email_link.html",
            {
                "action_link": "https://example.test/verify",
                "user_name": "Ada",
                "dashboard_url": "https://koraa.cm",
            },
        ),
        (
            "emails/password_reset_link.html",
            {
                "action_link": "https://example.test/reset",
                "user_name": "Ada",
                "dashboard_url": "https://koraa.cm",
            },
        ),
        (
            "emails/verification_approved.html",
            {
                "user_name": "Ada",
                "merchant_name": "Ada Shop",
                "dashboard_url": "https://koraa.cm",
            },
        ),
        (
            "emails/verification_submitted_admin.html",
            {
                "merchant_name": "Ada",
                "merchant_email": "ada@koraa.test",
                "business_name": "Ada Shop",
                "status_label": "Pending",
                "admin_url": "https://api.koraa.cm/admin/",
            },
        ),
        (
            "emails/new_order_merchant.html",
            {
                "merchant_name": "Ada",
                "customer_name": "Buyer",
                "store_name": "Ada Shop",
                "amount": "5000",
                "dashboard_url": "https://koraa.cm",
            },
        ),
        (
            "emails/new_store_merchant.html",
            {
                "merchant_name": "Ada",
                "store_name": "Ada Shop",
                "dashboard_url": "https://koraa.cm",
            },
        ),
    ]

    @pytest.mark.parametrize("template,context", TEMPLATES)
    def test_template_has_logo_at_top_and_rounded_buttons(self, template, context):
        html = render_to_string(template, context)

        assert LOGO_URL in html
        # The logo is in the header, before the email body content.
        assert html.index(LOGO_URL) < html.index('class="content"')
        assert "border-radius: 9999px" in html
        assert html.strip().startswith("<!DOCTYPE html>")
