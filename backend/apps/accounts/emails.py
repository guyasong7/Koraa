"""Account lifecycle emails."""

from __future__ import annotations

from django.conf import settings

from apps.common.emailing import send_template_email


def send_welcome_email(user) -> bool:
    """Send the welcome email to a newly created user."""
    email = (getattr(user, "email", "") or "").strip()
    if not email:
        return False
    name = (getattr(user, "full_name", "") or "").strip() or email.split("@")[0]
    dashboard_url = (getattr(settings, "KORAA_DASHBOARD_URL", "") or "https://koraa.cm").rstrip("/")
    return send_template_email(
        subject=f"Welcome to Koraa, {name}!",
        template="emails/welcome.html",
        context={
            "user_name": name,
            "dashboard_url": dashboard_url,
        },
        recipient_list=[email],
        from_email=settings.NOTIFICATION_FROM_EMAIL,
        fail_silently=True,
    )
