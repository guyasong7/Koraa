"""Domain reselling API views."""

from __future__ import annotations

import logging

from django.core.exceptions import ImproperlyConfigured
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.payments import fapshi
from apps.stores.access import accessible_stores

from . import camoo, payments, pricing, provisioning, services
from .camoo import CamooRejected, CamooUnavailable
from .models import (
    DomainActivity,
    DomainContact,
    DomainDnsRecord,
    DomainOrder,
    RegisteredDomain,
)
from .serializers import (
    ConnectToStoreSerializer,
    DNSSECActionSerializer,
    DNSRecordCreateSerializer,
    DomainActivitySerializer,
    DomainContactSerializer,
    DomainContactUpdateSerializer,
    DomainDnsRecordSerializer,
    DomainOrderSerializer,
    DomainPayResultSerializer,
    EnabledSerializer,
    NameserversUpdateSerializer,
    OrderCreateSerializer,
    OrderPaySerializer,
    RegisteredDomainSerializer,
    RenewSerializer,
)

logger = logging.getLogger(__name__)

_PROVIDER_ERROR_KEYS = {
    "error", "errors", "err", "code", "error_code", "status_code",
    "message", "detail", "reason", "traceback", "exception",
}


def _public_provider_payload(value, *, _depth: int = 0):
    """Return registrar data safe to hand to a browser.

    WHOIS and DNSSEC responses pass through provider-shaped dictionaries. We
    keep the public record fields but drop error/meta keys (raw gateway error
    messages and internal codes) and any multiline or oversized provider text.
    """
    if _depth > 8:
        return None
    if isinstance(value, dict):
        return {
            str(key): _public_provider_payload(item, _depth=_depth + 1)
            for key, item in value.items()
            if str(key).strip().lower() not in _PROVIDER_ERROR_KEYS
        }
    if isinstance(value, (list, tuple)):
        return [
            _public_provider_payload(item, _depth=_depth + 1)
            for item in value[:200]
        ]
    if isinstance(value, str):
        text = value.strip()
        if len(text) > 500 or "\n" in text or "\r" in text:
            return ""
        return text
    if value is None or isinstance(value, (bool, int, float)):
        return value
    return str(value)[:200]


class DomainAPIView(APIView):
    """Maps domain/registrar exceptions onto consistent HTTP responses."""

    def handle_exception(self, exc):
        if isinstance(exc, (services.DomainServiceError, payments.DomainPaymentError)):
            return Response(
                {"detail": exc.message, "code": exc.code},
                status=exc.status_code,
            )
        if isinstance(exc, pricing.InvalidDomainName):
            return Response(
                {"detail": str(exc), "code": "validation"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if isinstance(exc, pricing.DomainPricingError):
            code = (
                status.HTTP_503_SERVICE_UNAVAILABLE
                if isinstance(exc, pricing.DomainPricingUnavailable)
                else status.HTTP_400_BAD_REQUEST
            )
            return Response({"detail": str(exc), "code": "pricing"}, status=code)
        if isinstance(exc, CamooRejected):
            logger.warning("Domain registrar rejected a request: %s", exc)
            return Response(
                {
                    "detail": "The domain registrar rejected this request. Please check the details and try again.",
                    "code": "registrar_rejected",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        if isinstance(exc, CamooUnavailable):
            return Response(
                {
                    "detail": (
                        "The domain registrar did not respond. Please try again shortly."
                    ),
                    "code": "registrar_unavailable",
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        if isinstance(exc, ImproperlyConfigured):
            return Response(
                {
                    "detail": "Domain reselling is not configured on this server.",
                    "code": "not_configured",
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return super().handle_exception(exc)


# ── Public: pricing, availability, transfer check, WHOIS ─────────────────────


@extend_schema(tags=["domains"])
class DomainPriceListView(DomainAPIView):
    """GET /api/v1/domains/prices/ — public TLD price list."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        return Response(pricing.public_prices())


@extend_schema(tags=["domains"])
class DomainAvailabilityView(DomainAPIView):
    """GET/POST /api/v1/domains/availability/ — search one label."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def _search(self, data):
        raw = data.get("domain") or data.get("q") or data.get("query") or ""
        tlds = data.get("tlds")
        return Response(pricing.check_availability(raw, tlds))

    def get(self, request):
        return self._search(request.query_params)

    def post(self, request):
        return self._search(request.data)


@extend_schema(tags=["domains"])
class DomainTransferValidateView(DomainAPIView):
    """POST /api/v1/domains/transfer/validate/ — is a domain transferable?"""

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        raw = request.data.get("domain") or request.data.get("domain_name") or ""
        domain = services.normalize_domain(raw)
        result = camoo.validate_transfer(domain)
        raw_status = result.get("status") if isinstance(result, dict) else result
        transferable = raw_status not in (0, "0", False, "N", "no", None, "")
        provider_message = result.get("message") if isinstance(result, dict) else None
        if provider_message or raw_status not in ("Y", "N", True, False, 1, 0, "1", "0"):
            logger.info(
                "Transfer validation for %s: status=%r message=%r",
                domain,
                raw_status,
                provider_message,
            )
        return Response(
            {
                "domain": domain,
                "transferable": transferable,
                "status": "transferable" if transferable else "not_transferable",
                "message": (
                    "This domain can be transferred to Koraa."
                    if transferable
                    else "This domain cannot be transferred right now."
                ),
            }
        )


@extend_schema(tags=["domains"])
class DomainWhoisView(DomainAPIView):
    """GET/POST /api/v1/domains/whois/ — .cm WHOIS lookup."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def _lookup(self, data):
        raw = data.get("domain") or data.get("domain_name") or ""
        domain = services.normalize_domain(raw)
        result = camoo.cm_whois(domain)
        return Response(
            {"domain": domain, "whois": _public_provider_payload(result)}
        )

    def get(self, request):
        return self._lookup(request.query_params)

    def post(self, request):
        return self._lookup(request.data)


# ── Webhook ──────────────────────────────────────────────────────────────────


@extend_schema(tags=["domains"])
class DomainFapshiWebhookView(DomainAPIView):
    """POST /api/v1/domains/webhook/fapshi/ — Fapshi notification for orders.

    The payload is only a hint: the transaction outcome is always re-fetched
    from Fapshi before anything is settled or provisioned.
    """

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        supplied = request.headers.get("x-wh-secret") or request.META.get(
            "HTTP_X_WH_SECRET"
        )
        if not fapshi.webhook_secret_ok(supplied):
            return Response(
                {"detail": "Invalid webhook secret."},
                status=status.HTTP_403_FORBIDDEN,
            )
        try:
            result = payments.handle_domain_webhook(request.data)
        except Exception:  # noqa: BLE001 — let Fapshi/ops see 502
            logger.exception("Domain webhook processing failed")
            return Response(
                {"detail": "Webhook processing failed."},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        return Response(result, status=status.HTTP_200_OK)


# ── Contacts ─────────────────────────────────────────────────────────────────


@extend_schema(tags=["domains"])
class DomainContactListCreateView(DomainAPIView):
    """GET/POST /api/v1/domains/contact/ — registrant contacts."""

    permission_classes = [IsAuthenticated]
    serializer_class = DomainContactSerializer

    def get(self, request):
        contacts = DomainContact.objects.filter(user=request.user)
        return Response(DomainContactSerializer(contacts, many=True).data)

    def post(self, request):
        serializer = DomainContactSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        contact = services.create_contact(request.user, serializer.validated_data)
        return Response(
            DomainContactSerializer(contact).data,
            status=status.HTTP_201_CREATED,
        )


@extend_schema(tags=["domains"])
class DomainContactDetailView(DomainAPIView):
    """GET/PATCH/DELETE /api/v1/domains/contact/<id>/."""

    permission_classes = [IsAuthenticated]
    serializer_class = DomainContactSerializer

    def _contact(self, request, pk):
        contact = DomainContact.objects.filter(pk=pk, user=request.user).first()
        if contact is None:
            raise services.DomainServiceError(
                "Contact not found.", status_code=404, code="not_found"
            )
        return contact

    def get(self, request, pk):
        return Response(DomainContactSerializer(self._contact(request, pk)).data)

    def patch(self, request, pk):
        return self._update(request, pk, partial=True)

    def put(self, request, pk):
        return self._update(request, pk, partial=False)

    def _update(self, request, pk, *, partial):
        contact = self._contact(request, pk)
        serializer = DomainContactSerializer(
            contact, data=request.data, partial=partial
        )
        serializer.is_valid(raise_exception=True)
        contact = services.update_contact(
            contact, serializer.validated_data, sync=True
        )
        return Response(DomainContactSerializer(contact).data)

    def delete(self, request, pk):
        contact = self._contact(request, pk)
        contact.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


# ── Orders ───────────────────────────────────────────────────────────────────


@extend_schema(tags=["domains"])
class DomainOrderListCreateView(DomainAPIView):
    """GET/POST /api/v1/domains/orders/ — list or create domain orders."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        qs = DomainOrder.objects.filter(user=request.user).select_related(
            "payment_transaction", "registered_domain", "store"
        )
        kind = request.query_params.get("kind")
        if kind:
            qs = qs.filter(kind=kind)
        order_status = request.query_params.get("status")
        if order_status:
            qs = qs.filter(status=order_status)
        return Response(DomainOrderSerializer(qs, many=True).data)

    def post(self, request):
        serializer = OrderCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        registered_domain = None
        if data.get("registered_domain_id"):
            registered_domain = RegisteredDomain.objects.filter(
                pk=data["registered_domain_id"], user=request.user
            ).first()
            if registered_domain is None:
                raise services.DomainServiceError(
                    "Domain not found.", status_code=404, code="not_found"
                )
        order = services.create_order(
            request.user,
            kind=data["kind"],
            domain=data["domain"],
            years=data.get("years", 1),
            contact_id=data.get("contact_id"),
            nameservers=data.get("nameservers"),
            auto_renew=data.get("auto_renew", False),
            auth_code=data.get("auth_code", ""),
            store_id=data.get("store_id"),
            connect_to_store=data.get("connect_to_store", False),
            registered_domain=registered_domain,
        )
        return Response(
            DomainOrderSerializer(order).data, status=status.HTTP_201_CREATED
        )


def _user_order(request, pk):
    order = (
        DomainOrder.objects.filter(pk=pk, user=request.user)
        .select_related("payment_transaction", "registered_domain", "store", "contact")
        .first()
    )
    if order is None:
        raise services.DomainServiceError(
            "Order not found.", status_code=404, code="not_found"
        )
    return order


@extend_schema(tags=["domains"])
class DomainOrderDetailView(DomainAPIView):
    """GET /api/v1/domains/orders/<id>/."""

    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        return Response(DomainOrderSerializer(_user_order(request, pk)).data)


@extend_schema(tags=["domains"])
class DomainOrderPayView(DomainAPIView):
    """POST /api/v1/domains/orders/<id>/pay/ — start a Fapshi charge."""

    permission_classes = [IsAuthenticated]
    serializer_class = OrderPaySerializer

    def post(self, request, pk):
        serializer = OrderPaySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = payments.initiate_order_payment(
            pk, request.user, serializer.validated_data["phone"]
        )
        code = (
            status.HTTP_202_ACCEPTED
            if result.get("unavailable")
            else status.HTTP_200_OK
        )
        return Response(result, status=code)


@extend_schema(tags=["domains"])
class DomainOrderVerifyView(DomainAPIView):
    """GET/POST /api/v1/domains/orders/<id>/verify/ — poll payment/provisioning."""

    permission_classes = [IsAuthenticated]

    def _verify(self, request, pk):
        return Response(payments.verify_order_payment(pk, user=request.user))

    def get(self, request, pk):
        return self._verify(request, pk)

    def post(self, request, pk):
        return self._verify(request, pk)


@extend_schema(tags=["domains"])
class DomainOrderRetryView(DomainAPIView):
    """POST /api/v1/domains/orders/<id>/retry/ — retry a failed provisioning."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        order = _user_order(request, pk)
        if order.status not in (
            DomainOrder.Status.PAID,
            DomainOrder.Status.PROVISIONING_FAILED,
        ):
            raise services.DomainServiceError(
                "Only paid orders with failed provisioning can be retried.",
                status_code=400,
            )
        metadata = order.metadata or {}
        if order.status == DomainOrder.Status.PROVISIONING_FAILED and not metadata.get("retryable") and not request.user.is_staff:
            raise services.DomainServiceError(
                "This order needs support review before it can be retried.",
                status_code=400,
            )
        order = provisioning.provision_order(
            order.id, force=bool(request.user.is_staff)
        )
        order = _user_order(request, pk)
        return Response(DomainOrderSerializer(order).data)


# ── Owned domains ────────────────────────────────────────────────────────────


@extend_schema(tags=["domains"])
class RegisteredDomainListView(DomainAPIView):
    """GET /api/v1/domains/ — the caller's owned domains."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        domains = list(
            RegisteredDomain.objects.filter(user=request.user).select_related(
                "store", "contact"
            )
        )
        if request.query_params.get("refresh") in ("1", "true", "yes") and domains:
            services.sync_domains_from_camoo(domains)
            domains = list(
                RegisteredDomain.objects.filter(user=request.user).select_related(
                    "store", "contact"
                )
            )
        return Response(RegisteredDomainSerializer(domains, many=True).data)


def _user_domain(request, pk):
    return services.get_owned_domain(request.user, pk)


@extend_schema(tags=["domains"])
class RegisteredDomainDetailView(DomainAPIView):
    """GET /api/v1/domains/<id>/ — one owned domain."""

    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        domain = _user_domain(request, pk)
        if request.query_params.get("refresh") in ("1", "true", "yes"):
            services.refresh_domain(domain)
        return Response(RegisteredDomainSerializer(domain).data)


@extend_schema(tags=["domains"])
class RegisteredDomainRefreshView(DomainAPIView):
    """POST /api/v1/domains/<id>/refresh/ — sync status from Camoo."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        domain = services.refresh_domain(_user_domain(request, pk), raise_on_unavailable=True)
        return Response(RegisteredDomainSerializer(domain).data)


@extend_schema(tags=["domains"])
class RegisteredDomainRenewView(DomainAPIView):
    """POST /api/v1/domains/<id>/renew/ — create a renewal order."""

    permission_classes = [IsAuthenticated]
    serializer_class = RenewSerializer

    def post(self, request, pk):
        domain = _user_domain(request, pk)
        serializer = RenewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order = services.create_renewal_order(
            request.user,
            domain,
            years=serializer.validated_data.get("years", 1),
            contact_id=serializer.validated_data.get("contact_id"),
        )
        return Response(
            DomainOrderSerializer(order).data, status=status.HTTP_201_CREATED
        )


@extend_schema(tags=["domains"])
class RegisteredDomainAutoRenewView(DomainAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = EnabledSerializer

    def post(self, request, pk):
        domain = _user_domain(request, pk)
        serializer = EnabledSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        domain = services.set_auto_renew(
            domain, serializer.validated_data["enabled"]
        )
        return Response(RegisteredDomainSerializer(domain).data)


@extend_schema(tags=["domains"])
class RegisteredDomainNameserversView(DomainAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = NameserversUpdateSerializer

    def post(self, request, pk):
        return self._update(request, pk)

    def put(self, request, pk):
        return self._update(request, pk)

    def _update(self, request, pk):
        domain = _user_domain(request, pk)
        serializer = NameserversUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        domain = services.update_nameservers(
            domain, serializer.validated_data["nameservers"]
        )
        return Response(RegisteredDomainSerializer(domain).data)


@extend_schema(tags=["domains"])
class RegisteredDomainTheftProtectionView(DomainAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = EnabledSerializer

    def post(self, request, pk):
        domain = _user_domain(request, pk)
        serializer = EnabledSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        domain = services.set_theft_protection(
            domain, serializer.validated_data["enabled"]
        )
        return Response(RegisteredDomainSerializer(domain).data)


@extend_schema(tags=["domains"])
class RegisteredDomainWhoisPrivacyView(DomainAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = EnabledSerializer

    def post(self, request, pk):
        domain = _user_domain(request, pk)
        serializer = EnabledSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        domain = services.set_whois_privacy(
            domain, serializer.validated_data["enabled"]
        )
        return Response(RegisteredDomainSerializer(domain).data)


@extend_schema(tags=["domains"])
class RegisteredDomainSuspendView(DomainAPIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        domain = services.suspend_domain(_user_domain(request, pk))
        return Response(RegisteredDomainSerializer(domain).data)


@extend_schema(tags=["domains"])
class RegisteredDomainUnsuspendView(DomainAPIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        domain = services.unsuspend_domain(_user_domain(request, pk))
        return Response(RegisteredDomainSerializer(domain).data)


@extend_schema(tags=["domains"])
class RegisteredDomainResendVerificationView(DomainAPIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        domain = _user_domain(request, pk)
        services.resend_verification(domain)
        return Response(
            {
                "detail": "Verification email requested.",
                "result": {"requested": True},
            }
        )


@extend_schema(tags=["domains"])
class RegisteredDomainContactView(DomainAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = DomainContactUpdateSerializer

    def _update(self, request, pk):
        domain = _user_domain(request, pk)
        serializer = DomainContactUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        attrs = dict(serializer.validated_data)
        contact_id = attrs.pop("contact_id", None)
        domain = services.update_domain_contact(
            domain, contact_id=contact_id, fields=attrs or None
        )
        return Response(RegisteredDomainSerializer(domain).data)

    def patch(self, request, pk):
        return self._update(request, pk)

    def put(self, request, pk):
        return self._update(request, pk)

    def post(self, request, pk):
        return self._update(request, pk)


@extend_schema(tags=["domains"])
class RegisteredDomainDNSSECView(DomainAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        domain = _user_domain(request, pk)
        listing = _public_provider_payload(services.dnssec_list(domain))
        try:
            status_payload = _public_provider_payload(services.dnssec_status(domain))
        except services.DomainServiceError as exc:
            status_payload = {"error": exc.message}
        return Response({"list": listing, "status": status_payload})

    def post(self, request, pk):
        domain = _user_domain(request, pk)
        serializer = DNSSECActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        action = data.pop("action")
        return Response(
            _public_provider_payload(services.dnssec_action(domain, action, data))
        )


@extend_schema(tags=["domains"])
class RegisteredDomainDNSView(DomainAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        domain = _user_domain(request, pk)
        records = DomainDnsRecord.objects.filter(domain=domain)
        return Response(
            {
                "activated": domain.dns_activated,
                "zone_id": domain.dns_zone_id or None,
                "records": DomainDnsRecordSerializer(records, many=True).data,
            }
        )

    def post(self, request, pk):
        domain = _user_domain(request, pk)
        data = request.data if hasattr(request.data, "get") else {}
        action = str(data.get("action") or "").strip().lower()
        if action == "activate":
            zone_id = services.activate_dns(domain)
            return Response({"activated": True, "zone_id": zone_id})
        if action == "delete":
            record_id = data.get("record_id") or data.get("id")
            services.delete_dns_record(domain, record_id)
            return Response({"detail": "DNS record deleted."})
        payload = {k: v for k, v in data.items() if k != "action"}
        serializer = DNSRecordCreateSerializer(data=payload)
        serializer.is_valid(raise_exception=True)
        record = services.add_dns_record(domain, serializer.validated_data)
        return Response(
            DomainDnsRecordSerializer(record).data,
            status=status.HTTP_201_CREATED,
        )


@extend_schema(tags=["domains"])
class RegisteredDomainDNSRecordDeleteView(DomainAPIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk, record_id):
        domain = _user_domain(request, pk)
        services.delete_dns_record(domain, record_id)
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(tags=["domains"])
class RegisteredDomainConnectToStoreView(DomainAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = ConnectToStoreSerializer

    def post(self, request, pk):
        domain = _user_domain(request, pk)
        serializer = ConnectToStoreSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        store = accessible_stores(request.user).filter(
            pk=serializer.validated_data["store_id"]
        ).first()
        if store is None:
            raise services.DomainServiceError(
                "Store not found.", status_code=404, code="not_found"
            )
        services.connect_domain_to_store(
            store, domain.domain, request.user, domain_obj=domain
        )
        return Response(
            {
                "detail": f"{domain.domain} is now connected to {store.name}.",
                "domain": domain.domain,
                "store": str(store.id),
                "storefront_url": store.storefront_url,
            }
        )


@extend_schema(tags=["domains"])
class RegisteredDomainActivityView(DomainAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        domain = _user_domain(request, pk)
        activities = DomainActivity.objects.filter(domain=domain)[:200]
        return Response(DomainActivitySerializer(activities, many=True).data)


@extend_schema(tags=["domains"])
class DomainAccountActivityView(DomainAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        activities = DomainActivity.objects.filter(user=request.user)[:200]
        return Response(DomainActivitySerializer(activities, many=True).data)
