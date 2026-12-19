"""Merchant identity-verification emails."""

from __future__ import annotations

from django.conf import settings

from apps.common.emailing import send_template_email


def _admin_review_email() -> str:
    return (
        getattr(settings, "KYC_REVIEW_EMAIL", "") or "guyasong2@gmail.com"
    ).strip()


def _dashboard_url() -> str:
    return (getattr(settings, "KORAA_DASHBOARD_URL", "") or "https://koraa.cm").rstrip("/")


def send_verification_approved_email(identity) -> bool:
    """Tell the merchant that their identity was reviewed and approved."""
    merchant = getattr(identity, "merchant", None)
    user = getattr(merchant, "user", None)
    email = (getattr(user, "email", "") or "").strip()
    if not email:
        return False

    name = (getattr(user, "full_name", "") or "").strip() or email.split("@")[0]
    merchant_name = (getattr(merchant, "business_name", "") or "").strip() or "your store"
    return send_template_email(
        subject="Your Koraa identity has been approved",
        template="emails/verification_approved.html",
        context={
            "user_name": name,
            "merchant_name": merchant_name,
            "dashboard_url": _dashboard_url(),
        },
        recipient_list=[email],
        from_email=settings.NOTIFICATION_FROM_EMAIL,
        fail_silently=True,
    )


def send_verification_submitted_email(merchant, status_label, identity=None) -> bool:
    """Notify the Koraa reviewer that a merchant submitted identity documents."""
    admin_email = _admin_review_email()
    user = getattr(merchant, "user", None)
    merchant_email = (getattr(user, "email", "") or "").strip() or "unknown"
    merchant_name = (
        (getattr(user, "full_name", "") or "").strip() or merchant_email
    )
    business_name = (getattr(merchant, "business_name", "") or "").strip()

    api_url = (getattr(settings, "KORAA_API_URL", "") or "").rstrip("/")
    if api_url and identity is not None and getattr(identity, "pk", None):
        admin_url = (
            f"{api_url}/admin/merchants/merchantidentity/{identity.pk}/change/"
        )
    elif api_url:
        admin_url = f"{api_url}/admin/merchants/merchantidentity/"
    else:
        admin_url = _dashboard_url()

    return send_template_email(
        subject=f"Identity Verification Completed: {merchant_name}",
        template="emails/verification_submitted_admin.html",
        context={
            "merchant_name": merchant_name,
            "merchant_email": merchant_email,
            "business_name": business_name,
            "status_label": status_label,
            "admin_url": admin_url,
        },
        recipient_list=[admin_email],
        from_email=settings.NOTIFICATION_FROM_EMAIL,
        fail_silently=False,
    )
