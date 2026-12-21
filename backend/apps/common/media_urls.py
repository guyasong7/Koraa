"""URL helpers for media stored in a private object-storage bucket.

Merchant identity documents live under ``media/merchants/identity_docs/`` in
the S3 bucket. That prefix is deliberately *not* publicly readable — the rest
of the bucket (product images, store logos) is public, but KYC documents are
not. An unsigned ``FileField.url`` therefore returns a 403 in both the Django
admin and the merchant dashboard.

Signing happens on read, in the admin and the identity serializer, rather than
by turning ``AWS_QUERYSTRING_AUTH`` on globally: public storefront images are
cached in Redis with their URLs baked in, and expiring query strings there
would start returning 403s partway through a cache entry's lifetime.
"""

from __future__ import annotations

#: How long a signed KYC document link stays valid. Long enough to read a
#: review page or a dashboard tab, short enough that a copied link does not
#: live on indefinitely.
SIGNED_MEDIA_URL_TTL = 3600


def signed_media_url(fieldfile, *, expires: int = SIGNED_MEDIA_URL_TTL) -> str | None:
    """Return a browser-readable URL for a FieldFile, or None if unavailable.

    - S3/R2 storage: a presigned GET URL that works on a private prefix.
    - Local filesystem storage: the ordinary ``.url`` (``/media/...``).
    - Empty / cleared fields and storage errors: None, so admin previews and
      serializers degrade to a missing value instead of a 500.
    """
    if not fieldfile:
        return None
    name = getattr(fieldfile, "name", None)
    if not name:
        return None

    storage = getattr(fieldfile, "storage", None)
    if storage is not None:
        try:
            client = storage.connection.meta.client
            bucket_name = storage.bucket_name
            location = getattr(storage, "location", "") or ""
        except Exception:  # noqa: BLE001 — local storage has no S3 connection.
            client = None
            bucket_name = None
            location = ""

        if client is not None and bucket_name:
            key = name
            if location:
                prefix = location.strip("/") + "/"
                if not key.startswith(prefix):
                    key = prefix + key
            try:
                return client.generate_presigned_url(
                    "get_object",
                    Params={"Bucket": bucket_name, "Key": key},
                    ExpiresIn=expires,
                )
            except Exception:  # noqa: BLE001 — fall back to storage.url below.
                pass

    try:
        return fieldfile.url
    except Exception:  # noqa: BLE001 — every failure mode means "no URL".
        return None
