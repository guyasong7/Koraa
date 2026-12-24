"""Permissions for Koraa Ads API surfaces."""

from __future__ import annotations

from rest_framework.permissions import BasePermission

from apps.accounts.access import is_platform_owner


class IsAdsAdmin(BasePermission):
    """Active platform owner/staff only. Never granted by seller ownership."""

    message = "Not found."

    def has_permission(self, request, view) -> bool:
        return is_platform_owner(getattr(request, "user", None))
