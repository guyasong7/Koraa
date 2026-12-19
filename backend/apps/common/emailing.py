"""Shared helpers for rendering and sending Koraa HTML emails."""

from __future__ import annotations

import html as html_lib
import logging
import re

from django.conf import settings
from django.core.mail import send_mail
from django.template.loader import render_to_string

logger = logging.getLogger(__name__)

_SCRIPT_STYLE_RE = re.compile(r"(?is)<(script|style).*?>.*?</\1>")
_BREAK_RE = re.compile(r"(?i)<br\s*/?>")
_BLOCK_END_RE = re.compile(r"(?i)</(p|div|h1|h2|h3|tr|li)>")
_LIST_ITEM_RE = re.compile(r"(?i)<li[^>]*>")
_TAG_RE = re.compile(r"<[^>]+>")
_INLINE_SPACE_RE = re.compile(r"[ \t]+")
_BLANK_LINES_RE = re.compile(r"\n{3,}")


def html_to_text(html: str) -> str:
    """Convert a rendered HTML email into a readable plain-text body."""
    text = _SCRIPT_STYLE_RE.sub("", html)
    text = _BREAK_RE.sub("\n", text)
    text = _BLOCK_END_RE.sub("\n", text)
    text = _LIST_ITEM_RE.sub("- ", text)
    text = _TAG_RE.sub("", text)
    text = html_lib.unescape(text)
    lines = [_INLINE_SPACE_RE.sub(" ", line).strip() for line in text.splitlines()]
    text = "\n".join(line for line in lines if line)
    return _BLANK_LINES_RE.sub("\n\n", text).strip()


def send_template_email(
    *,
    subject: str,
    template: str,
    context: dict | None = None,
    recipient_list: list[str],
    from_email: str | None = None,
    reply_to: list[str] | None = None,
    fail_silently: bool = True,
) -> bool:
    """Render *template* and send it as an HTML email with a text fallback.

    Any delivery error is logged and swallowed so a broken mail server never
    breaks signup or a verification decision.
    """
    recipients = [email for email in (recipient_list or []) if email]
    if not recipients:
        return False

    ctx = dict(context or {})
    ctx.setdefault(
        "dashboard_url",
        getattr(settings, "KORAA_DASHBOARD_URL", "https://koraa.cm").rstrip("/"),
    )
    html_message = render_to_string(template, ctx)
    plain_message = html_to_text(html_message)

    try:
        send_mail(
            subject=subject,
            message=plain_message,
            from_email=from_email or settings.NOTIFICATION_FROM_EMAIL,
            recipient_list=recipients,
            fail_silently=fail_silently,
            html_message=html_message,
        )
    except Exception:
        logger.exception("Could not send email %r to %s", subject, recipients)
        return False
    return True
