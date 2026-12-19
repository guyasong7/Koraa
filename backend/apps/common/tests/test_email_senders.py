"""Outbound email sender policy, pinned across every flow that sends mail.

Auth flows (email verification, OTP, password reset) must send from
noreply@koraa.cm. Product and account notifications must send from
support@koraa.cm. Each test exercises the real view/function and checks the
From address on the mix of Django/pytest mail objects with ``mail.outbox``.
"""

from datetime import timedelta
from email.utils import parseaddr

import pytest
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import mail
from django.utils import timezone
from rest_framework.test import APIClient

from apps.merchants.models import Merchant
from apps.orders import downloads, invoices, settlement
from apps.orders.models import Order
from apps.orders.tests.factories import make_order
from apps.payments import lifecycle
from apps.payments.models import Plan, Subscription
from apps.storefront import enquiries
from apps.storefront.models import FormSubmission, ServiceForm
from apps.stores.models import Store
from apps.stores.serializers import StoreCreateSerializer

User = get_user_model()

NOREPLY = "noreply@koraa.cm"
SUPPORT = "support@koraa.cm"
PASSWORD = "Koraa@2024!"


def address(value):
    return parseaddr(value or "")[1].lower()


def assert_senders(messages, expected):
    assert messages, "expected at least one email"
    for message in messages:
        assert address(message.from_email) == expected, message.from_email


def make_user(email="user@koraa.test", *, verified=False):
    user = User.objects.create_user(
        email=email, full_name="Test User", password=PASSWORD
    )
    if verified:
        user.is_verified = True
        user.save(update_fields=["is_verified"])
    return user


def make_merchant(email="merchant@koraa.test", *, tier=Plan.FREE):
    user = make_user(email)
    merchant = Merchant.objects.create(
        user=user, business_name="Sender Shop", country="CM", tier=tier
    )
    return user, merchant


def test_configured_senders_match_policy():
    assert address(settings.DEFAULT_FROM_EMAIL) == NOREPLY
    assert address(settings.NOTIFICATION_FROM_EMAIL) == SUPPORT


# ── Auth mail: noreply@koraa.cm ──────────────────────────────────────────────


@pytest.mark.django_db
class TestAuthEmailSenders:
    def _register(self, monkeypatch, *, link=True):
        if link:
            monkeypatch.setattr(
                "apps.accounts.firebase_admin_links.generate_email_verification_link",
                lambda email: "https://koraa.cm/_/auth/action?mode=verifyEmail",
            )
        else:
            monkeypatch.setattr(
                "apps.accounts.firebase_admin_links.generate_email_verification_link",
                lambda email: (_ for _ in ()).throw(RuntimeError("no firebase user")),
            )
        response = APIClient().post(
            "/api/v1/auth/register/",
            {
                "email": "new-merchant@koraa.test",
                "full_name": "New Merchant",
                "phone": "+237600000000",
                "password": PASSWORD,
                "password_confirm": PASSWORD,
            },
            format="json",
        )
        assert response.status_code == 201
        assert len(mail.outbox) == 2
        assert all(m.to == ["new-merchant@koraa.test"] for m in mail.outbox)
        welcome = [m for m in mail.outbox if address(m.from_email) == SUPPORT]
        verification = [m for m in mail.outbox if address(m.from_email) == NOREPLY]
        assert len(welcome) == 1
        assert "welcome" in welcome[0].subject.lower()
        assert len(verification) == 1
        assert_senders(verification, NOREPLY)

    def test_registration_firebase_link_uses_noreply(self, monkeypatch):
        self._register(monkeypatch, link=True)

    def test_registration_otp_fallback_uses_noreply(self, monkeypatch):
        self._register(monkeypatch, link=False)

    def test_verify_email_request_firebase_link_uses_noreply(self, monkeypatch):
        make_user("otp-link@koraa.test")
        monkeypatch.setattr(
            "apps.accounts.firebase_admin_links.generate_email_verification_link",
            lambda email: "https://koraa.cm/_/auth/action?mode=verifyEmail",
        )
        response = APIClient().post(
            "/api/v1/auth/verify-email/request/",
            {"email": "otp-link@koraa.test"},
            format="json",
        )
        assert response.status_code == 200
        assert_senders(mail.outbox, NOREPLY)
        assert mail.outbox[0].to == ["otp-link@koraa.test"]

    def test_verify_email_request_otp_fallback_uses_noreply(self, monkeypatch):
        make_user("otp-code@koraa.test")
        monkeypatch.setattr(
            "apps.accounts.firebase_admin_links.generate_email_verification_link",
            lambda email: (_ for _ in ()).throw(RuntimeError("no firebase user")),
        )
        response = APIClient().post(
            "/api/v1/auth/verify-email/request/",
            {"email": "otp-code@koraa.test"},
            format="json",
        )
        assert response.status_code == 200
        assert_senders(mail.outbox, NOREPLY)
        assert "code is:" in mail.outbox[0].body.lower()

    def test_password_reset_firebase_link_uses_noreply(self, monkeypatch):
        make_user("reset-link@koraa.test")
        monkeypatch.setattr(
            "apps.accounts.firebase_admin_links.generate_password_reset_link",
            lambda email: "https://koraa.cm/_/auth/action?mode=resetPassword",
        )
        response = APIClient().post(
            "/api/v1/auth/password-reset/request/",
            {"email": "reset-link@koraa.test"},
            format="json",
        )
        assert response.status_code == 200
        assert_senders(mail.outbox, NOREPLY)
        assert mail.outbox[0].to == ["reset-link@koraa.test"]

    def test_password_reset_django_token_fallback_uses_noreply(self, monkeypatch):
        make_user("reset-token@koraa.test")
        monkeypatch.setattr(
            "apps.accounts.firebase_admin_links.generate_password_reset_link",
            lambda email: (_ for _ in ()).throw(RuntimeError("no firebase user")),
        )
        response = APIClient().post(
            "/api/v1/auth/password-reset/request/",
            {"email": "reset-token@koraa.test"},
            format="json",
        )
        assert response.status_code == 200
        assert_senders(mail.outbox, NOREPLY)
        assert "reset-password?token=" in mail.outbox[0].body

    def test_password_reset_google_only_fallback_uses_noreply(self, monkeypatch):
        user = make_user("reset-google@koraa.test")
        user.set_unusable_password()
        user.save(update_fields=["password"])
        monkeypatch.setattr(
            "apps.accounts.firebase_admin_links.generate_password_reset_link",
            lambda email: (_ for _ in ()).throw(RuntimeError("no firebase user")),
        )
        response = APIClient().post(
            "/api/v1/auth/password-reset/request/",
            {"email": "reset-google@koraa.test"},
            format="json",
        )
        assert response.status_code == 200
        assert_senders(mail.outbox, NOREPLY)
        assert mail.outbox[0].subject == "Signing in to your Koraa account"


# ── Notification mail: support@koraa.cm ─────────────────────────────────────


@pytest.mark.django_db
class TestNotificationEmailSenders:
    def test_kyc_status_notification_uses_support(self):
        from apps.merchants.views import _send_verification_email

        _, merchant = make_merchant("kyc@koraa.test")
        _send_verification_email(merchant, "Approved")

        assert_senders(mail.outbox, SUPPORT)
        assert mail.outbox[0].to == ["guyasong2@gmail.com"]
        assert "Approved" in mail.outbox[0].body

    def test_store_created_notification_uses_support(self):
        user, merchant = make_merchant("store-created@koraa.test")
        store = Store.objects.create(
            merchant=merchant,
            name="Sender Shop",
            slug="sender-shop",
            currency="XAF",
        )
        StoreCreateSerializer._notify_store_created(store, merchant)

        assert_senders(mail.outbox, SUPPORT)
        assert mail.outbox[0].to == [user.email]

    def test_plan_expiring_notification_uses_support(self):
        user, _ = make_merchant("plan-expiring@koraa.test", tier=Plan.STARTER)
        now = timezone.now()
        Subscription.objects.create(
            user=user,
            plan=Plan.STARTER,
            status=Subscription.Status.ACTIVE,
            billing_cycle="yearly",
            amount_paid=50000,
            starts_at=now,
            expires_at=now + timedelta(days=3),
        )

        assert lifecycle.warn_expiring_subscriptions(days=7) == 1

        assert_senders(mail.outbox, SUPPORT)
        assert mail.outbox[0].to == [user.email]

    def test_plan_expired_notification_uses_support(self):
        user, _ = make_merchant("plan-expired@koraa.test", tier=Plan.STARTER)
        now = timezone.now()
        Subscription.objects.create(
            user=user,
            plan=Plan.STARTER,
            status=Subscription.Status.ACTIVE,
            billing_cycle="yearly",
            amount_paid=50000,
            starts_at=now - timedelta(days=366),
            expires_at=now - timedelta(hours=1),
        )

        assert lifecycle.expire_lapsed_subscriptions() == 1

        assert_senders(mail.outbox, SUPPORT)
        assert mail.outbox[0].to == [user.email]

    def test_storefront_enquiry_emails_use_support(self):
        _, merchant = make_merchant("enquiry@koraa.test")
        store = Store.objects.create(
            merchant=merchant,
            name="Enquiry Shop",
            slug="enquiry-shop",
            currency="XAF",
            email="shop@example.test",
        )
        form = ServiceForm.objects.create(store=store)
        submission = FormSubmission.objects.create(
            store=store,
            form=form,
            answers=[
                {"key": "name", "label": "Your name", "value": "Buyer"},
                {
                    "key": "email",
                    "label": "Email address",
                    "value": "buyer@example.test",
                },
                {"key": "message", "label": "Tell us more", "value": "A quote please"},
            ],
            sender_name="Buyer",
            sender_email="buyer@example.test",
        )

        assert enquiries.notify(submission) is True

        assert_senders(mail.outbox, SUPPORT)
        assert {message.to[0] for message in mail.outbox} == {
            "shop@example.test",
            "buyer@example.test",
        }

    def test_invoice_email_uses_support(self):
        order = make_order()
        order.payment_status = Order.PaymentStatus.PAID
        order.save(update_fields=["payment_status"])

        assert invoices.send_invoice(order) is True

        assert_senders(mail.outbox, SUPPORT)
        assert mail.outbox[0].to == [order.customer_email]

    def test_download_email_uses_support(self):
        order = make_order(digital=True)
        order.payment_status = Order.PaymentStatus.PAID
        order.save(update_fields=["payment_status"])
        grants = downloads.mint_for_order(order)

        assert downloads.send_downloads(order, grants) is True

        assert_senders(mail.outbox, SUPPORT)
        assert mail.outbox[0].to == [order.customer_email]

    def test_settlement_merchant_notification_uses_support(self):
        order = make_order()

        settlement._notify_merchant(order)

        assert_senders(mail.outbox, SUPPORT)
        assert mail.outbox[0].to == [order.store.merchant.user.email]
