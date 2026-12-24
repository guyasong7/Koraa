"""Encryption for Meta credentials stored by Koraa Ads.

Meta access tokens and app secrets are never written to the database in plain
text and are never returned by an API serializer. They are encrypted with
Fernet (AES-128-CBC + HMAC) using ``ADS_TOKEN_ENCRYPTION_KEY``.

The key must be a URL-safe base64 32-byte key (``Fernet.generate_key()``).
When the variable is absent in development/tests we derive a stable key from
Django's ``SECRET_KEY`` so a fresh checkout works; production deployments
should set a dedicated key and keep it separate from the Django secret.
"""

from __future__ import annotations

import base64
import hashlib
import logging

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

logger = logging.getLogger(__name__)

_PREFIX = "fernet:"


def _derived_key() -> bytes:
    secret = str(getattr(settings, "SECRET_KEY", "") or "")
    if not secret:
        raise ImproperlyConfigured("SECRET_KEY is required to derive the Ads token key.")
    digest = hashlib.sha256(f"koraa-ads-token-key:{secret}".encode("utf-8")).digest()
    return base64.urlsafe_b64encode(digest)


def _fernet() -> Fernet:
    configured = (getattr(settings, "ADS_TOKEN_ENCRYPTION_KEY", "") or "").strip()
    if configured:
        try:
            return Fernet(configured.encode("ascii"))
        except (ValueError, TypeError) as exc:
            raise ImproperlyConfigured(
                "ADS_TOKEN_ENCRYPTION_KEY must be a Fernet key generated with "
                "`python -c \"from cryptography.fernet import Fernet; "
                "print(Fernet.generate_key().decode())\"`."
            ) from exc
    return Fernet(_derived_key())


def encrypt_secret(value: str | None) -> str:
    """Encrypt a secret for storage. Empty/None stays an empty string."""
    if not value:
        return ""
    token = _fernet().encrypt(str(value).encode("utf-8")).decode("ascii")
    return f"{_PREFIX}{token}"


def decrypt_secret(value: str | None) -> str:
    """Decrypt a stored secret. Raises ImproperlyConfigured on key mismatch."""
    if not value:
        return ""
    raw = value[len(_PREFIX):] if value.startswith(_PREFIX) else value
    try:
        return _fernet().decrypt(raw.encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError, TypeError) as exc:
        # Never include the ciphertext or key in the exception/logs.
        raise ImproperlyConfigured(
            "Stored Meta credentials could not be decrypted. Check "
            "ADS_TOKEN_ENCRYPTION_KEY; changing it requires re-entering tokens."
        ) from exc


def fingerprint_secret(value: str | None) -> str:
    """A short one-way fingerprint for logs/diagnostics. Never reversible."""
    if not value:
        return ""
    return hashlib.sha256(str(value).encode("utf-8")).hexdigest()[:12]
