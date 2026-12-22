"""Test factories and the fake Camoo HTTP seam."""

from __future__ import annotations

import json
from decimal import Decimal

from django.contrib.auth import get_user_model

from apps.domains.models import DomainContact, DomainOrder, RegisteredDomain
from apps.merchants.models import Merchant
from apps.stores.models import Store

User = get_user_model()
PASSWORD = "Koraa@2024!"

_UNSET = object()


class FakeCamoo:
    """A programmable stand-in for ``camoo._request``."""

    def __init__(self):
        self.routes = {}
        self.calls = []
        self.auth_calls = 0

    def route(
        self,
        method,
        path,
        *,
        result=_UNSET,
        status=200,
        body=_UNSET,
        raw_text=None,
        error=None,
        handler=None,
    ):
        key = (method.upper(), path.lstrip("/"))
        if error is not None:
            self.routes[key] = error
            return self
        if handler is not None:
            self.routes[key] = handler
            return self
        if body is not _UNSET:
            text = raw_text if raw_text is not None else (
                json.dumps(body) if body is not None else ""
            )
            self.routes[key] = (status, body, text)
            return self
        payload = {"status": "OK", "result": {} if result is _UNSET else result}
        self.routes[key] = (status, payload, json.dumps(payload))
        return self

    def reject(self, method, path, message="Request parameter validation error", *, status=200):
        payload = {"status": "KO", "result": {"message": message}}
        self.routes[(method.upper(), path.lstrip("/"))] = (
            status,
            payload,
            json.dumps(payload),
        )
        return self

    def _request(
        self,
        method,
        path,
        *,
        data=None,
        params=None,
        json_body=None,
        headers=None,
    ):
        key = (method.upper(), path.lstrip("/"))
        call = {
            "method": method.upper(),
            "path": path.lstrip("/"),
            "data": dict(data or {}),
            "params": dict(params or {}),
            "json": json_body,
            "headers": dict(headers or {}),
        }
        self.calls.append(call)

        if key == ("POST", "auth") and key not in self.routes:
            self.auth_calls += 1
            payload = {
                "status": "OK",
                "result": {
                    "access_token": f"token-{self.auth_calls}",
                    "token_type": "Bearer",
                    "expires_in": 1800,
                    "scope": "read write",
                },
            }
            return 200, payload, json.dumps(payload)

        if key not in self.routes:
            raise AssertionError(f"Unexpected Camoo request: {method.upper()} {path}")
        response = self.routes[key]
        if isinstance(response, BaseException):
            raise response
        if callable(response):
            response = response(call)
            if isinstance(response, BaseException):
                raise response
        return response

    def calls_for(self, method, path):
        return [
            call
            for call in self.calls
            if call["method"] == method.upper() and call["path"] == path.lstrip("/")
        ]

    def last_call(self, method, path):
        matches = self.calls_for(method, path)
        assert matches, f"No {method} {path} call recorded"
        return matches[-1]


def make_user(email="buyer@koraa.test", *, full_name="Test Buyer", **overrides):
    return User.objects.create_user(
        email=email, full_name=full_name, password=PASSWORD, **overrides
    )


def make_contact(user, **overrides):
    defaults = {
        "user": user,
        "is_default": True,
        "name": "Jane Doe",
        "company": "N/A",
        "email": "jane@example.com",
        "address_1": "123 Main Street",
        "city": "Yaounde",
        "state": "Centre",
        "ccode": "CM",
        "zipcode": "0000",
        "phone_cc": "237",
        "phone": "670000000",
    }
    defaults.update(overrides)
    return DomainContact.objects.create(**defaults)


def make_domain(user, domain="example.cm", **overrides):
    defaults = {
        "user": user,
        "domain": domain,
        "tld": domain.rsplit(".", 1)[-1],
        "camoo_id": "1001",
        "status": RegisteredDomain.Status.ACTIVE,
    }
    defaults.update(overrides)
    return RegisteredDomain.objects.create(**defaults)


def make_store(user, slug="test-shop", **overrides):
    merchant = Merchant.objects.create(
        user=user, business_name=f"Business {slug}", country="CM"
    )
    defaults = {
        "merchant": merchant,
        "name": f"Store {slug}",
        "slug": slug,
        "currency": "XAF",
    }
    defaults.update(overrides)
    return Store.objects.create(**defaults)


def make_order(user, **overrides):
    defaults = {
        "user": user,
        "kind": DomainOrder.Kind.REGISTER,
        "domain": "example.cm",
        "tld": "cm",
        "years": 1,
        "status": DomainOrder.Status.PENDING,
        "amount": Decimal("6000.00"),
        "currency": "XAF",
    }
    defaults.update(overrides)
    return DomainOrder.objects.create(**defaults)
