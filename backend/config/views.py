"""Owner-only API documentation views.

``drf-spectacular``'s stock views are public by default (``AllowAny`` with an
anonymous query subset). Koraa's schema and docs expose every route and
serializer, so they are treated as a private operator tool: anyone who is not
the platform owner — including anonymous callers, merchants, ordinary staff
outside an optional email allowlist, and requests carrying a bad token — gets
the same 404 as an unknown path.
"""

from __future__ import annotations

import logging

from django.http import Http404
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerView,
)
from rest_framework.authentication import SessionAuthentication
from rest_framework.exceptions import APIException
from rest_framework_simplejwt.authentication import JWTAuthentication

from apps.accounts.access import IsApiDocsOwner

logger = logging.getLogger(__name__)


class OwnerOnlyDocsMixin:
    """Restrict a spectacular view to the owner and hide it behind a 404."""

    authentication_classes = [JWTAuthentication, SessionAuthentication]
    permission_classes = [IsApiDocsOwner]

    def initial(self, request, *args, **kwargs):
        try:
            super().initial(request, *args, **kwargs)
        except APIException as exc:
            # Invalid credentials and permission failures must look exactly
            # like an unknown URL, not like a 401/403 that confirms the route.
            logger.warning(
                "Rejected docs access from %s: %s",
                request.META.get("REMOTE_ADDR", "unknown"),
                type(exc).__name__,
            )
            raise Http404 from exc


class OwnerOnlySchemaView(OwnerOnlyDocsMixin, SpectacularAPIView):
    pass


class OwnerOnlySwaggerView(OwnerOnlyDocsMixin, SpectacularSwaggerView):
    pass


class OwnerOnlyRedocView(OwnerOnlyDocsMixin, SpectacularRedocView):
    pass
