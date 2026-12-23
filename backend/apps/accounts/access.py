"""Owner-only access checks for Koraa's private operator surfaces.

Two areas of the API are for the platform owner rather than merchants or
shoppers: the generated API documentation / schema and the launch stats
dashboard. Keeping the rule in one module means both routes agree on what
"owner" means and anonymous callers never learn that these routes exist.
"""

from __future__ import annotations

from django.conf import settings
from rest_framework.permissions import BasePermission


def _is_active_operator(user) -> bool:
    if user is None or not getattr(user, "is_authenticated", False):
        return False
    if not getattr(user, "is_active", False):
        return False
    if getattr(user, "is_superuser", False) or getattr(user, "is_staff", False):
        return True
    return getattr(user, "role", "") in ("admin", "staff")


def is_platform_owner(user) -> bool:
    """True only for an active authenticated staff/superuser/admin account."""
    return _is_active_operator(user)


def is_api_docs_owner(user) -> bool:
    """Owner check for docs/schema, narrowed by ``API_DOCS_ALLOWED_EMAILS``.

    When the allowlist is empty every platform owner may read the docs. When
    it is configured only those addresses may, which lets the deployed owner
    account keep access while the broader staff role stays locked out.
    """
    if not _is_active_operator(user):
        return False
    allowed = [
        email.strip().lower()
        for email in (getattr(settings, "API_DOCS_ALLOWED_EMAILS", None) or [])
        if str(email).strip()
    ]
    if not allowed:
        return True
    return str(getattr(user, "email", "")).strip().lower() in allowed


class IsPlatformOwner(BasePermission):
    """DRF permission: authenticated active platform owner only."""

    message = "Not found."

    def has_permission(self, request, view) -> bool:
        return is_platform_owner(getattr(request, "user", None))


class IsApiDocsOwner(BasePermission):
    """DRF permission for the docs/schema views (respects the allowlist)."""

    message = "Not found."

    def has_permission(self, request, view) -> bool:
        return is_api_docs_owner(getattr(request, "user", None))
