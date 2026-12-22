"""Camoo Hosting Reseller API client.

Everything Koraa sends to Camoo goes through this module. The API is a
multipart/form-data REST gateway authenticated with a short-lived JWT obtained
from ``POST /auth``; its errors are normally HTTP 200 with
``{"status": "KO", "result": {"message": "..."}}``, which is why every call is
classified into one of three outcomes rather than trusted by HTTP status alone:

``CamooRejected``
    Camoo understood us and said no. Do not retry the same request.
``CamooUnavailable``
    No usable answer (timeout, connection error, 5xx, non-JSON). For a write
    the outcome is unknown, so callers must not blindly repeat it.
``CamooRateLimited``
    HTTP 429; a subclass of ``CamooUnavailable`` so existing "unknown, leave
    state alone" handling is correct without knowing this class exists.

Credentials and endpoint are read from Django settings on every call so
``@override_settings`` works and so importing this module never requires a
configured deployment. Tests patch ``_request`` — the single HTTP seam.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
from decimal import Decimal, InvalidOperation

import requests
from django.conf import settings
from django.core.cache import cache
from django.core.exceptions import ImproperlyConfigured

logger = logging.getLogger(__name__)

DEFAULT_API_URL = "https://api.camoo.hosting/v1"
DEFAULT_NAMESERVERS = ["ns1.camoogroup.com", "ns2.camoogroup.com"]
DEFAULT_TLDS = [
    "cm", "com", "net", "org", "africa", "shop", "store",
    "co", "io", "info", "biz", "site", "pro", "host",
]

_TOKEN_CACHE_PREFIX = "camoo:hosting:token:"
_DEFAULT_TOKEN_TTL = 1500  # tokens last 30 minutes; keep a safety margin


class CamooError(Exception):
    """Base class for every Camoo failure."""


class CamooRejected(CamooError):
    """Camoo answered and refused the request (HTTP 4xx or status KO)."""

    def __init__(self, message: str, *, payload=None):
        super().__init__(message)
        self.payload = payload


class CamooUnavailable(CamooError):
    """No trustworthy answer: network failure, timeout, 5xx or non-JSON."""


class CamooRateLimited(CamooUnavailable):
    """HTTP 429. Retryable, and deliberately an unavailable outcome."""


# ── Configuration ────────────────────────────────────────────────────────────


def api_base() -> str:
    base = (getattr(settings, "CAMOO_HOSTING_API_URL", "") or DEFAULT_API_URL).strip()
    return base.rstrip("/")


def credentials() -> tuple[str, str]:
    email = (getattr(settings, "CAMOO_HOSTING_EMAIL", "") or "").strip()
    password = (getattr(settings, "CAMOO_HOSTING_PASSWORD", "") or "").strip()
    if not password:
        password = (getattr(settings, "CAMOO_HOSTING_API_SECRET", "") or "").strip()
    if not email or not password:
        raise ImproperlyConfigured(
            "Camoo Hosting reseller credentials are not configured. Set "
            "CAMOO_HOSTING_EMAIL and CAMOO_HOSTING_PASSWORD (or "
            "CAMOO_HOSTING_API_SECRET)."
        )
    return email, password


def timeout_seconds() -> float:
    raw = getattr(settings, "CAMOO_HOSTING_TIMEOUT", 20)
    try:
        value = float(raw)
    except (TypeError, ValueError):
        value = 20.0
    return max(value, 1.0)


def default_nameservers() -> list[str]:
    raw = getattr(settings, "CAMOO_HOSTING_DEFAULT_NAMESERVERS", None)
    if raw is None:
        return list(DEFAULT_NAMESERVERS)
    if isinstance(raw, str):
        items = [part.strip() for part in raw.split(",") if part.strip()]
    else:
        items = [str(part).strip() for part in raw if str(part).strip()]
    return items or list(DEFAULT_NAMESERVERS)


def default_tlds() -> list[str]:
    raw = getattr(settings, "CAMOO_HOSTING_DEFAULT_TLDS", None)
    if raw is None:
        return list(DEFAULT_TLDS)
    if isinstance(raw, str):
        items = [part.strip().lstrip(".").lower() for part in raw.split(",") if part.strip()]
    else:
        items = [str(part).strip().lstrip(".").lower() for part in raw if str(part).strip()]
    return items or list(DEFAULT_TLDS)


# ── HTTP seam ────────────────────────────────────────────────────────────────


def _form_files(data: dict) -> dict:
    """Encode a mapping as multipart form fields for requests.

    Camoo documents every non-MCP body as ``multipart/form-data``. Passing the
    mapping via ``files`` with ``(None, value)`` makes requests build a proper
    multipart body (boundary included) without pretending the values are file
    uploads.
    """
    files = {}
    for key, value in data.items():
        if value is None:
            continue
        if isinstance(value, bool):
            value = "1" if value else "0"
        files[str(key)] = (None, str(value))
    return files


def _parse_body(text: str):
    if not text:
        return None
    try:
        return json.loads(text)
    except ValueError:
        return None


def _request(
    method: str,
    path: str,
    *,
    data: dict | None = None,
    params: dict | None = None,
    json_body: dict | None = None,
    headers: dict | None = None,
) -> tuple[int, object, str]:
    """The single place this module performs HTTP.

    Returns ``(status_code, decoded_body_or_None, raw_text)``. Network errors
    are raised as ``CamooUnavailable``; HTTP/body classification happens in
    ``_classify`` so this function can be patched in tests to simulate any
    response without touching ``requests``.
    """
    url = f"{api_base()}/{path.lstrip('/')}"
    request_headers = {"Accept": "application/json"}
    if headers:
        request_headers.update(headers)

    kwargs = {
        "params": {k: v for k, v in (params or {}).items() if v is not None},
        "headers": request_headers,
        "timeout": timeout_seconds(),
    }
    if json_body is not None:
        kwargs["json"] = json_body
    elif data is not None:
        kwargs["files"] = _form_files(data)
    elif method.upper() == "POST":
        # Some POST endpoints accept no fields. Send an empty multipart body so
        # Content-Type is still what the gateway expects.
        kwargs["files"] = {}

    try:
        response = requests.request(method.upper(), url, **kwargs)
    except requests.RequestException as exc:
        raise CamooUnavailable(f"Camoo {method} {path} did not complete: {exc}") from exc

    text = response.text or ""
    return response.status_code, _parse_body(text), text


def _excerpt(text: str, limit: int = 300) -> str:
    cleaned = " ".join((text or "").split())
    return cleaned if len(cleaned) <= limit else f"{cleaned[:limit]}…"


def _extract_message(body, raw_text: str = "") -> str:
    if isinstance(body, dict):
        result = body.get("result")
        if isinstance(result, dict):
            for key in ("message", "error", "detail"):
                if result.get(key):
                    return _excerpt(str(result[key]))
        elif isinstance(result, str) and result.strip():
            return _excerpt(result)
        for key in ("message", "error", "detail"):
            if body.get(key):
                value = body[key]
                if isinstance(value, dict):
                    value = value.get("message") or json.dumps(value)
                return _excerpt(str(value))
    return _excerpt(raw_text or repr(body))


def _classify(status: int, body, raw_text: str, path: str) -> dict:
    """Turn one HTTP answer into a dict body or a typed Camoo exception."""
    if status == 429:
        raise CamooRateLimited(
            f"Camoo {path} rate limited: {_extract_message(body, raw_text)}"
        )
    if status >= 500:
        raise CamooUnavailable(
            f"Camoo {path} returned {status}: {_extract_message(body, raw_text)}"
        )
    if status >= 400:
        raise CamooRejected(
            _extract_message(body, raw_text) or f"Camoo {path} returned HTTP {status}",
            payload=body,
        )
    if body is None:
        raise CamooUnavailable(
            f"Camoo {path} returned HTTP {status} with a non-JSON body: "
            f"{_excerpt(raw_text)}"
        )
    if isinstance(body, dict):
        status_field = body.get("status")
        if isinstance(status_field, str) and status_field.upper() == "KO":
            raise CamooRejected(
                _extract_message(body, raw_text) or "Camoo rejected the request.",
                payload=body,
            )
        return body
    # A list body is valid for some read tools; wrap it so callers can rely on
    # a mapping for the usual endpoints while MCP handles the raw shape.
    return {"result": body}


def _token_cache_key() -> str:
    email, _ = credentials()
    raw = f"{api_base()}|{email}".encode()
    return _TOKEN_CACHE_PREFIX + hashlib.sha256(raw).hexdigest()[:24]


def _get_token(*, force: bool = False) -> str:
    key = _token_cache_key()
    if not force:
        cached = cache.get(key)
        if cached:
            return cached

    email, password = credentials()
    status, body, text = _request(
        "POST", "/auth", data={"email": email, "password": password}
    )
    parsed = _classify(status, body, text, "/auth")
    result = parsed.get("result") if isinstance(parsed, dict) else None
    if not isinstance(result, dict):
        result = parsed if isinstance(parsed, dict) else {}
    token = result.get("access_token") or result.get("token") or (
        parsed.get("access_token") if isinstance(parsed, dict) else None
    )
    if not token or not isinstance(token, str):
        raise CamooRejected(
            _extract_message(parsed, text) or "Camoo authentication returned no access token.",
            payload=parsed,
        )

    # The docs promise token_type/expires_in/scope too, but tolerate responses
    # that omit them. Tokens last 30 minutes; the default keeps a safety margin.
    ttl = _DEFAULT_TOKEN_TTL
    expires_raw = result.get("expires_in")
    if expires_raw is not None:
        try:
            expires = int(float(expires_raw))
            if expires > 0:
                ttl = max(min(expires - 60, 1800), 30)
        except (TypeError, ValueError):
            pass
    cache.set(key, token, ttl)
    return token


def _call(
    method: str,
    path: str,
    *,
    data: dict | None = None,
    params: dict | None = None,
    json_body: dict | None = None,
    is_mcp: bool = False,
) -> dict:
    """Authenticated call returning the whole response body.

    A 401 triggers one forced token refresh and retry; anything else is
    classified by ``_classify``.
    """
    def attempt(force_token: bool) -> tuple[int, object, str]:
        token = _get_token(force=force_token)
        headers = {"Authorization": f"Bearer {token}"}
        if is_mcp:
            headers["Content-Type"] = "application/json"
            headers["Accept"] = "application/json, text/event-stream"
        return _request(
            method,
            path,
            data=data,
            params=params,
            json_body=json_body,
            headers=headers,
        )

    status, body, text = attempt(False)
    if status == 401:
        status, body, text = attempt(True)
    return _classify(status, body, text, path)


def _unwrap(body: dict):
    if isinstance(body, dict) and "result" in body:
        return body["result"]
    return body


def _result_dict(body: dict) -> dict:
    result = _unwrap(body)
    if isinstance(result, dict):
        return result
    return {"value": result}


# ── Auth & public pricing / availability ─────────────────────────────────────


def get_prices() -> dict:
    """``GET /domains/prices`` — reseller cost per TLD."""
    return _result_dict(_call("GET", "/domains/prices"))


def check_availability(domain: str, tlds) -> dict:
    """``POST /domains/availability``.

    ``domain`` is the label without a TLD. ``tlds`` may be a list or the
    comma-separated string Camoo expects.
    """
    if isinstance(tlds, (list, tuple, set)):
        tlds_value = ",".join(str(t) for t in tlds)
    else:
        tlds_value = str(tlds)
    return _result_dict(
        _call(
            "POST",
            "/domains/availability",
            data={"domain": domain, "tlds": tlds_value},
        )
    )


def validate_transfer(domain_name: str) -> dict:
    return _result_dict(
        _call("POST", "/domains/validate-transfer", data={"domain-name": domain_name})
    )


def cm_whois(domain_name: str):
    return _unwrap(
        _call("POST", "/domains/cm-whois", data={"domain-name": domain_name})
    )


# ── Ordering / lifecycle ─────────────────────────────────────────────────────


def register(
    *,
    domain_name: str,
    years: int,
    nameservers: list[str],
    contact_id,
) -> dict:
    return _result_dict(
        _call(
            "POST",
            "/domains/register",
            data={
                "domain-name": domain_name,
                "years": int(years),
                "ns": ",".join(nameservers),
                "reg-contact-id": contact_id,
                "admin-contact-id": contact_id,
                "tech-contact-id": contact_id,
                "billing-contact-id": contact_id,
            },
        )
    )


def transfer(
    *,
    domain_name: str,
    auth_code: str,
    years: int,
    nameservers: list[str],
    contact_id,
) -> dict:
    return _result_dict(
        _call(
            "POST",
            "/domains/transfer",
            data={
                "domain-name": domain_name,
                "auth-code": auth_code,
                "years": int(years),
                "ns": ",".join(nameservers),
                "reg-contact-id": contact_id,
                "admin-contact-id": contact_id,
                "tech-contact-id": contact_id,
                "billing-contact-id": contact_id,
            },
        )
    )


def renew(*, domain_id, years: int, endtime=None) -> dict:
    data = {"id": domain_id, "years": int(years)}
    if endtime is not None:
        data["endtime"] = int(endtime)
    return _result_dict(_call("POST", "/domains/renew", data=data))


def set_auto_renew(domain_id, enabled: bool) -> dict:
    return _result_dict(
        _call(
            "POST",
            "/domains/auto-renew",
            data={"id": domain_id, "enabled": 1 if enabled else 0},
        )
    )


def suspend(domain_id) -> dict:
    return _result_dict(_call("POST", "/domains/suspend", data={"id": domain_id}))


def unsuspend(domain_id) -> dict:
    return _result_dict(_call("POST", "/domains/unsuspend", data={"id": domain_id}))


def domain_details(domain_id) -> dict:
    return _result_dict(
        _call("GET", "/domains/details", params={"id": domain_id})
    )


def modify_nameservers(domain_id, nameservers: list[str]) -> dict:
    return _result_dict(
        _call(
            "POST",
            "/domains/modify-nameservers",
            data={"id": domain_id, "ns": ",".join(nameservers)},
        )
    )


def set_theft_protection(domain_id, enabled: bool) -> dict:
    path = "domains/theft-protection/enable" if enabled else "domains/theft-protection/disable"
    return _result_dict(_call("POST", f"/{path}", data={"id": domain_id}))


def set_whois_privacy(domain_id, enabled: bool) -> dict:
    path = "domains/whois-privacy/enable" if enabled else "domains/whois-privacy/disable"
    return _result_dict(_call("POST", f"/{path}", data={"id": domain_id}))


def resend_verification(domain_id) -> dict:
    return _result_dict(
        _call("POST", "/domains/resend-verification-mail", data={"id": domain_id})
    )


# ── DNSSEC ───────────────────────────────────────────────────────────────────


def dnssec_list(domain_id) -> dict:
    return _result_dict(
        _call("GET", "/domains/dnssec/list", params={"id": domain_id})
    )


def dnssec_status(domain_id) -> dict:
    return _result_dict(
        _call("GET", "/domains/dnssec/status", params={"id": domain_id})
    )


def dnssec_generate(domain_id) -> dict:
    return _result_dict(
        _call("POST", "/domains/dnssec/generate", data={"id": domain_id})
    )


def dnssec_apply(domain_id) -> dict:
    return _result_dict(
        _call("POST", "/domains/dnssec/apply", data={"id": domain_id})
    )


def dnssec_add(
    domain_id, *, key_tag: int, algorithm: int, digest_type: int, digest: str
) -> dict:
    return _result_dict(
        _call(
            "POST",
            "/domains/dnssec/add",
            data={
                "id": domain_id,
                "key_tag": int(key_tag),
                "algorithm": int(algorithm),
                "digest_type": int(digest_type),
                "digest": digest,
            },
        )
    )


def dnssec_delete(domain_id, ds_id) -> dict:
    return _result_dict(
        _call(
            "POST",
            "/domains/dnssec/delete",
            data={"id": domain_id, "ds_id": ds_id},
        )
    )


# ── Contacts & customers ─────────────────────────────────────────────────────


def contact_add(data: dict) -> dict:
    return _result_dict(_call("POST", "/contacts/add", data=data))


def contact_edit(data: dict) -> dict:
    return _result_dict(_call("POST", "/contacts/edit", data=data))


def customer_get_by_email(email: str) -> dict:
    return _result_dict(
        _call("GET", "/customers/get-by-email", params={"email": email})
    )


def customer_get_by_id(customer_id) -> dict:
    return _result_dict(
        _call("GET", "/customers/get-by-id", params={"id": customer_id})
    )


def customer_add(data: dict) -> dict:
    return _result_dict(_call("POST", "/customers/add", data=data))


# ── DNS zone / records ───────────────────────────────────────────────────────


def dns_activate(domain_id) -> dict:
    return _result_dict(_call("POST", "/dns/activate", data={"id": domain_id}))


def dns_add_record(
    *,
    zone_id,
    value: str,
    record_type: str,
    host: str = "@",
    ttl: int = 14400,
    priority=None,
    port=None,
    weight=None,
) -> dict:
    # Camoo expects an empty host for the apex (@); sending "@" creates a
    # literal "@" label in the zone.
    apex = host in (None, "", "@")
    data = {
        "zone_id": zone_id,
        "value": value,
        "type": record_type,
        "host": "" if apex else host,
        "ttl": int(ttl),
    }
    if priority is not None:
        data["priority"] = int(priority)
    if port is not None:
        data["port"] = int(port)
    if weight is not None:
        data["weight"] = int(weight)
    return _result_dict(_call("POST", "/dns/add-record", data=data))


def dns_delete_record(*, zone_id, record_id) -> dict:
    return _result_dict(
        _call(
            "POST",
            "/dns/delete-record",
            data={"zone_id": zone_id, "record_id": record_id},
        )
    )


# ── MCP (read-only discovery) ────────────────────────────────────────────────


def _extract_mcp_payload(result):
    """Pull the useful payload out of an MCP ``tools/call`` result."""
    if not isinstance(result, dict):
        return result
    is_error = bool(result.get("isError"))
    text_payload = None
    content = result.get("content")
    if isinstance(content, list):
        texts = []
        for item in content:
            if isinstance(item, dict) and item.get("type") == "text" and item.get("text"):
                texts.append(str(item["text"]))
        if texts:
            joined = "\n".join(texts)
            try:
                text_payload = json.loads(joined)
            except ValueError:
                text_payload = joined
    if is_error:
        message = text_payload if isinstance(text_payload, str) else _extract_message(text_payload or result)
        raise CamooRejected(message or "Camoo MCP tool returned an error.")
    if "structuredContent" in result and result["structuredContent"] is not None:
        return result["structuredContent"]
    if text_payload is not None:
        return text_payload
    return result


def mcp_call(tool_name: str, arguments: dict | None = None):
    payload = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/call",
        "params": {"name": tool_name, "arguments": arguments or {}},
    }
    body = _call("POST", "/mcp", json_body=payload, is_mcp=True)
    if isinstance(body, dict) and body.get("error"):
        error = body["error"]
        message = error.get("message") if isinstance(error, dict) else str(error)
        raise CamooRejected(message or "Camoo MCP request failed.", payload=body)
    result = body.get("result") if isinstance(body, dict) else body
    return _extract_mcp_payload(result)


def _normalise_mcp_record(record) -> dict | None:
    if isinstance(record, str):
        domain = record.strip().lower()
        return {"domain": domain} if "." in domain else None
    if not isinstance(record, dict):
        return None
    normalised = {}
    for key, value in record.items():
        clean_key = str(key).strip().lower().replace("-", "_")
        normalised[clean_key] = value
    domain = (
        normalised.get("domain")
        or normalised.get("domain_name")
        or normalised.get("name")
        or normalised.get("fqdn")
    )
    if isinstance(domain, str):
        normalised["domain"] = domain.strip().lower().rstrip(".")
    if "id" not in normalised:
        for candidate in ("domain_id", "order_id", "registration_id", "camoo_id"):
            if normalised.get(candidate) is not None:
                normalised["id"] = normalised[candidate]
                break
    return normalised


def _records_from_payload(payload) -> list[dict]:
    if payload is None:
        return []
    if isinstance(payload, dict) and (
        "structuredContent" in payload or "content" in payload
    ):
        try:
            payload = _extract_mcp_payload(payload)
        except CamooRejected:
            return []
    if isinstance(payload, str):
        try:
            payload = json.loads(payload)
        except ValueError:
            return []
    if isinstance(payload, list):
        items = payload
    elif isinstance(payload, dict):
        items = None
        for key in ("domains", "items", "results", "data", "list", "records"):
            value = payload.get(key)
            if isinstance(value, list):
                items = value
                break
            if isinstance(value, dict):
                # Some shapes key domains by name.
                mapped = []
                for name, info in value.items():
                    if isinstance(info, dict):
                        item = dict(info)
                        item.setdefault("domain", name)
                        mapped.append(item)
                    elif isinstance(info, str) and "." in name:
                        mapped.append({"domain": name, "status": info})
                if mapped:
                    items = mapped
                    break
        if items is None:
            if payload.get("domain") or payload.get("domain_name"):
                items = [payload]
            else:
                items = []
    else:
        return []
    out = []
    for item in items:
        normalised = _normalise_mcp_record(item)
        if normalised and normalised.get("domain"):
            out.append(normalised)
    return out


def list_domains(arguments: dict | None = None) -> list[dict]:
    """Call the read-only ``list_domains`` MCP tool and normalise its records.

    The exact shape is not part of the REST contract we were given, so this
    accepts a list, a wrapped object (``domains``/``items``/``results``/...), a
    mapping keyed by domain, or a JSON string inside ``content[].text``.
    """
    payload = mcp_call("list_domains", arguments or {})
    return _records_from_payload(payload)
