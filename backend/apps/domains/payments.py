"""Domain order payment integration with Fapshi.

Mirrors the template marketplace's direct-pay flow: Fapshi collects mobile
money, the webhook/poll/reconcile loop confirms settlement from Fapshi itself
(never from the caller), and only then does ``provisioning`` talk to Camoo.

A ``PaymentTransaction`` carries ``metadata.domain_order_id`` so the shared
``/api/v1/payments/webhook/fapshi/`` endpoint and this app's own webhook both
find the order without guessing.
"""

from __future__ import annotations

import logging
import secrets
from dataclasses import dataclass
from datetime import timedelta

from django.core.cache import cache
from django.db import transaction
from django.utils import timezone

from apps.payments import fapshi
from apps.payments.fapshi import (
    FapshiError,
    FapshiRejected,
    FapshiUnavailable,
    STATUS_EXPIRED,
    STATUS_FAILED,
    STATUS_SUCCESSFUL,
)
from apps.payments.models import PaymentTransaction

from . import provisioning, services
from .models import DomainOrder

logger = logging.getLogger(__name__)

_FAPSHI_TO_TXN_STATUS = {
    "CREATED": "initiated",
    "PENDING": "pending",
    "SUCCESSFUL": "successful",
    "FAILED": "failed",
    "EXPIRED": "expired",
}

#: Payment is settled for these order states even if provisioning is still
#: running or failed. The frontend stops polling payment once this is true.
SETTLED_ORDER_STATUSES = {
    DomainOrder.Status.PAID,
    DomainOrder.Status.PROVISIONING,
    DomainOrder.Status.COMPLETED,
    DomainOrder.Status.PROVISIONING_FAILED,
}


class DomainPaymentError(Exception):
    """A payment operation failed for a caller-actionable reason."""

    def __init__(self, message: str, *, status_code: int = 400, code: str = "payment"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


@dataclass
class PaymentReconcileReport:
    examined: int = 0
    paid: int = 0
    failed: int = 0
    still_pending: int = 0
    unreachable: int = 0
    unfollowable: int = 0

    def summary(self) -> str:
        return (
            f"examined {self.examined}, paid {self.paid}, failed {self.failed}, "
            f"still pending {self.still_pending}, unreachable {self.unreachable}, "
            f"unfollowable {self.unfollowable}"
        )


def _external_ref(order: DomainOrder) -> str:
    """A fresh Fapshi-safe reference per charge attempt.

    Fapshi treats ``externalId`` as a reconciliation reference, not a
    deduplication key: reusing one on a retry would charge twice.
    """
    return f"dom-{order.id.hex[:20]}-{secrets.token_hex(4)}"


def _rejection_message(exc: Exception) -> str:
    """Customer-facing copy for a payment rejection.

    Raw gateway responses stay in transaction metadata and logs. Customers only
    see an actionable message, with phone-specific problems named as such.
    """
    raw = str(exc)
    lowered = raw.lower()
    if "phone" in lowered or "msisdn" in lowered or "mobile money number" in lowered:
        return (
            "Use a valid Cameroonian Mobile Money number that is registered "
            "for MTN MoMo or Orange Money, such as 670 00 00 00."
        )
    if raw.startswith("Fapshi "):
        return (
            "The payment service could not start this Mobile Money charge. "
            "Please try again later or contact support."
        )
    return raw


def _order_payload(
    order: DomainOrder,
    *,
    message: str = "",
    unavailable: bool = False,
    reused: bool = False,
    payment_status: str | None = None,
) -> dict:
    txn = order.payment_transaction
    payload = {
        "order_id": str(order.id),
        "domain": order.domain,
        "kind": order.kind,
        "years": order.years,
        "status": order.status,
        "amount": float(order.amount),
        "currency": order.currency,
        "transaction_id": (txn.fapshi_trans_id if txn is not None else None) or None,
        "external_id": (txn.external_id if txn is not None else None) or None,
        "payment_status": payment_status
        or (txn.fapshi_status if txn is not None and txn.fapshi_status else None),
        "settled": order.status in SETTLED_ORDER_STATUSES,
        "provisioned": bool(order.provisioned_at),
        "registered_domain_id": (
            str(order.registered_domain_id) if order.registered_domain_id else None
        ),
        "unavailable": unavailable,
        "reused": reused,
        "message": message,
        "error": order.error_message or None,
    }
    return payload


def _load_order(order_id, *, user=None, allow_staff: bool = False) -> DomainOrder:
    qs = DomainOrder.objects.select_related(
        "payment_transaction", "registered_domain", "store", "user", "contact"
    )
    if user is not None and not (allow_staff and getattr(user, "is_staff", False)):
        qs = qs.filter(user=user)
    order = qs.filter(pk=order_id).first()
    if order is None:
        raise DomainPaymentError("Order not found.", status_code=404, code="not_found")
    return order


# ── Initiation ───────────────────────────────────────────────────────────────


def initiate_order_payment(order_id, user, phone_number: str) -> dict:
    """Start (or safely reuse) a Fapshi direct-pay charge for a domain order."""
    order = _load_order(order_id, user=user)

    if order.status == DomainOrder.Status.COMPLETED:
        return _order_payload(order, message="This order is already complete.", reused=True)
    if order.status in (
        DomainOrder.Status.PAID,
        DomainOrder.Status.PROVISIONING,
        DomainOrder.Status.PROVISIONING_FAILED,
    ):
        return _order_payload(
            order,
            message="Payment for this order has already been received.",
            reused=True,
        )

    if order.amount is None or order.amount <= 0:
        raise DomainPaymentError(
            "This order has no payable amount. Please create a new order.",
            status_code=400,
        )

    txn = order.payment_transaction
    if order.status == DomainOrder.Status.AWAITING_PAYMENT and txn is not None:
        if txn.fapshi_trans_id and txn.status in ("initiated", "pending"):
            return _order_payload(
                order,
                message=(
                    "A payment for this order is already pending. "
                    "Please approve the prompt on your phone."
                ),
                reused=True,
            )
        if not txn.fapshi_trans_id and txn.status in ("initiated", "pending"):
            return _order_payload(
                order,
                message=(
                    "Your previous payment attempt is still unresolved. "
                    "Please wait a moment and check its status again."
                ),
                unavailable=True,
                reused=True,
            )

    if order.status not in (
        DomainOrder.Status.PENDING,
        DomainOrder.Status.AWAITING_PAYMENT,
        DomainOrder.Status.FAILED,
    ):
        raise DomainPaymentError(
            "This order cannot be paid in its current state.", status_code=409
        )

    try:
        fapshi.normalise_msisdn(phone_number)
    except FapshiRejected as exc:
        raise DomainPaymentError(str(exc), status_code=400) from exc

    external_ref = _external_ref(order)
    txn = PaymentTransaction.objects.create(
        user=user,
        external_id=external_ref,
        amount=order.amount,
        currency=order.currency,
        status="initiated",
        provider="fapshi",
        metadata={
            "domain_order_id": str(order.id),
            "domain": order.domain,
            "domain_tld": order.tld,
            "kind": order.kind,
            "user_id": str(user.id),
        },
    )
    order.payment_transaction = txn
    order.status = DomainOrder.Status.PENDING
    order.failed_at = None
    order.error_message = ""
    order.save(
        update_fields=[
            "payment_transaction",
            "status",
            "failed_at",
            "error_message",
            "updated_at",
        ]
    )

    try:
        trans_id = fapshi.direct_pay(
            amount=order.amount,
            phone=phone_number,
            external_id=external_ref,
            name=(getattr(user, "full_name", "") or "")[:100],
            email=getattr(user, "email", "") or "",
            message=f"Koraa domain: {order.domain}"[:200],
        )
    except FapshiRejected as exc:
        raw_error = str(exc)
        logger.warning("Domain order %s payment rejected: %s", order.id, raw_error)
        txn.status = "failed"
        txn.fapshi_status = "REJECTED"
        metadata = dict(txn.metadata or {})
        metadata["error"] = raw_error[:300]
        txn.metadata = metadata
        txn.save(update_fields=["status", "fapshi_status", "metadata", "updated_at"])
        order.status = DomainOrder.Status.FAILED
        order.failed_at = timezone.now()
        order.error_message = (
            f"Payment rejected: {_rejection_message(exc)}"
        )[:2000]
        order.save(
            update_fields=["status", "failed_at", "error_message", "updated_at"]
        )
        services.log_activity(
            user,
            "order.payment_rejected",
            order=order,
            success=False,
            message=order.error_message,
        )
        raise DomainPaymentError(order.error_message, status_code=400) from exc
    except (FapshiUnavailable, FapshiError) as exc:
        # The charge may or may not exist. Leave the row pending/unresolved and
        # never send a second charge automatically.
        txn.status = "pending"
        metadata = dict(txn.metadata or {})
        metadata["unresolved"] = True
        metadata["error"] = str(exc)[:300]
        txn.metadata = metadata
        txn.save(update_fields=["status", "metadata", "updated_at"])
        order.status = DomainOrder.Status.AWAITING_PAYMENT
        order_meta = dict(order.metadata or {})
        order_meta["payment_unresolved"] = True
        order.metadata = order_meta
        order.save(update_fields=["status", "metadata", "updated_at"])
        services.log_activity(
            user,
            "order.payment_unavailable",
            order=order,
            success=False,
            message="Payment gateway did not respond; outcome unknown.",
        )
        return _order_payload(
            order,
            message=(
                "Payment service did not respond. We could not confirm the charge; "
                "please wait and check the order status before trying again."
            ),
            unavailable=True,
        )

    trans_id = str(trans_id or "")
    txn.fapshi_trans_id = trans_id
    txn.fapshi_transaction_id = trans_id
    txn.fapshi_status = "PENDING"
    txn.status = "pending"
    txn.save(
        update_fields=[
            "fapshi_trans_id",
            "fapshi_transaction_id",
            "fapshi_status",
            "status",
            "updated_at",
        ]
    )
    order.status = DomainOrder.Status.AWAITING_PAYMENT
    order_meta = dict(order.metadata or {})
    order_meta["payment_unresolved"] = False
    order.metadata = order_meta
    order.save(update_fields=["status", "metadata", "updated_at"])
    services.log_activity(
        user,
        "order.payment_initiated",
        order=order,
        message="Payment initiated; waiting for approval on the phone.",
        detail={"transaction_id": trans_id},
    )
    return _order_payload(
        order,
        message="Payment initiated. Please approve the prompt on your phone.",
        payment_status="PENDING",
    )


# ── Settlement / provisioning bridge ─────────────────────────────────────────


def _mark_order_paid(order_id: int, txn_id: int | None = None, fapshi_status: str = STATUS_SUCCESSFUL) -> DomainOrder:
    """Record a successful payment and move the order to ``paid`` once."""
    with transaction.atomic():
        order = (
            DomainOrder.objects.select_for_update()
            .select_related("payment_transaction", "registered_domain", "user")
            .get(pk=order_id)
        )
        txn = None
        if txn_id is not None:
            txn = PaymentTransaction.objects.select_for_update().filter(pk=txn_id).first()
        elif order.payment_transaction_id:
            txn = PaymentTransaction.objects.select_for_update().get(
                pk=order.payment_transaction_id
            )

        if txn is not None:
            txn.status = "successful"
            txn.fapshi_status = fapshi_status
            if txn.settled_at is None:
                txn.settled_at = timezone.now()
            metadata = dict(txn.metadata or {})
            metadata["processed"] = True
            metadata["processed_at"] = metadata.get("processed_at") or timezone.now().isoformat()
            txn.metadata = metadata
            txn.save(
                update_fields=[
                    "status",
                    "fapshi_status",
                    "settled_at",
                    "metadata",
                    "updated_at",
                ]
            )

        if order.status in (
            DomainOrder.Status.PENDING,
            DomainOrder.Status.AWAITING_PAYMENT,
            DomainOrder.Status.FAILED,
        ):
            order.status = DomainOrder.Status.PAID
            order.failed_at = None
            order.error_message = ""
            order.save(update_fields=["status", "failed_at", "error_message", "updated_at"])
            services.log_activity(
                order.user,
                "order.paid",
                order=order,
                domain=order.registered_domain,
                message=f"Payment confirmed for {order.domain}.",
                detail={
                    "transaction_id": getattr(txn, "fapshi_trans_id", ""),
                    "amount": str(order.amount),
                },
            )
        return order


def _apply_fapshi_status(order_id: int, fapshi_status: str, *, trans_id: str | None = None) -> DomainOrder:
    order = DomainOrder.objects.select_related(
        "payment_transaction", "registered_domain", "user"
    ).get(pk=order_id)
    txn = order.payment_transaction
    if txn is None:
        return order

    now = timezone.now()
    mapped = _FAPSHI_TO_TXN_STATUS.get(fapshi_status, "pending")

    if fapshi_status == STATUS_SUCCESSFUL:
        if trans_id and not txn.fapshi_trans_id:
            txn.fapshi_trans_id = str(trans_id)
            txn.fapshi_transaction_id = str(trans_id)
            txn.save(update_fields=["fapshi_trans_id", "fapshi_transaction_id", "updated_at"])
        order = _mark_order_paid(order.id, txn.pk, fapshi_status)
        # Provisioning is idempotent and may take a moment; never let a
        # registrar error hide the fact that the payment succeeded.
        try:
            order = provisioning.provision_order(order.id)
        except Exception:  # noqa: BLE001 — payment must stay recorded
            logger.exception("Provisioning failed after payment for order %s", order.id)
            order.refresh_from_db()
        return order

    if fapshi_status in (STATUS_FAILED, STATUS_EXPIRED):
        if txn.settled_at is None:
            txn.status = mapped
            txn.fapshi_status = fapshi_status
            txn.settled_at = now
            txn.save(update_fields=["status", "fapshi_status", "settled_at", "updated_at"])
        if order.status in (DomainOrder.Status.PENDING, DomainOrder.Status.AWAITING_PAYMENT):
            order.status = DomainOrder.Status.FAILED
            order.failed_at = now
            order.error_message = "The payment was not completed."
            order.save(update_fields=["status", "failed_at", "error_message", "updated_at"])
            services.log_activity(
                order.user,
                "order.payment_failed",
                order=order,
                success=False,
                message="The payment was not completed.",
                detail={"payment_status": fapshi_status},
            )
        return order

    # CREATED / PENDING — still waiting on the handset. Record the raw status
    # unless the row is already settled.
    if txn.settled_at is None:
        txn.status = mapped
        txn.fapshi_status = fapshi_status
        txn.save(update_fields=["status", "fapshi_status", "updated_at"])
    return order


# ── Verification (browser polling) ───────────────────────────────────────────


def verify_order_payment(order_id, *, user=None) -> dict:
    """Ask Fapshi (not the client) whether an order's payment settled."""
    order = _load_order(order_id, user=user)

    def _message_for(status: str) -> str:
        if status == DomainOrder.Status.COMPLETED:
            return "Payment confirmed and your domain is ready."
        if status == DomainOrder.Status.PROVISIONING:
            return "Payment confirmed. Your domain is being provisioned."
        if status == DomainOrder.Status.PROVISIONING_FAILED:
            return order.error_message or "Payment confirmed, but provisioning needs attention."
        if status == DomainOrder.Status.PAID:
            return "Payment confirmed. Provisioning is pending."
        if status == DomainOrder.Status.FAILED:
            return order.error_message or "This payment failed. You can try again."
        if status == DomainOrder.Status.AWAITING_PAYMENT:
            return "Waiting for approval on your phone."
        return "Waiting for payment to be initiated."

    if order.status == DomainOrder.Status.COMPLETED:
        return _order_payload(
            order, message=_message_for(order.status), payment_status=STATUS_SUCCESSFUL
        )
    if order.status == DomainOrder.Status.PROVISIONING_FAILED:
        return _order_payload(
            order,
            message=_message_for(order.status),
            payment_status=STATUS_SUCCESSFUL,
        )
    if order.status == DomainOrder.Status.PAID:
        order = provisioning.provision_order(order.id)
        order.refresh_from_db()
        return _order_payload(
            order,
            message=_message_for(order.status),
            payment_status=STATUS_SUCCESSFUL,
        )
    if order.status == DomainOrder.Status.PROVISIONING:
        return _order_payload(
            order,
            message=_message_for(order.status),
            payment_status=STATUS_SUCCESSFUL,
        )

    txn = order.payment_transaction
    if order.status == DomainOrder.Status.FAILED:
        if txn is not None and txn.status == "successful":
            order = _mark_order_paid(order.id, txn.pk, STATUS_SUCCESSFUL)
            order = provisioning.provision_order(order.id)
            order.refresh_from_db()
            return _order_payload(
                order,
                message=_message_for(order.status),
                payment_status=STATUS_SUCCESSFUL,
            )
        return _order_payload(
            order,
            message=_message_for(order.status),
            payment_status=txn.fapshi_status if txn is not None else None,
        )

    if txn is None:
        return _order_payload(
            order, message="Waiting for payment to be initiated.", payment_status="CREATED"
        )
    if txn.status == "successful":
        order = _mark_order_paid(order.id, txn.pk, STATUS_SUCCESSFUL)
        order = provisioning.provision_order(order.id)
        order.refresh_from_db()
        return _order_payload(
            order,
            message=_message_for(order.status),
            payment_status=STATUS_SUCCESSFUL,
        )
    if not txn.fapshi_trans_id:
        return _order_payload(
            order,
            message=(
                "Payment is still being confirmed. Please check again shortly."
            ),
            unavailable=True,
        )

    gate = f"fapshi:status-gate:{txn.fapshi_trans_id}"
    if not cache.add(gate, 1, timeout=fapshi.STATUS_MIN_INTERVAL_SECONDS):
        return _order_payload(
            order,
            message="Waiting for approval on your phone.",
            payment_status=txn.fapshi_status or "PENDING",
        )

    try:
        fapshi_status = fapshi.payment_status(txn.fapshi_trans_id)
    except (FapshiUnavailable, FapshiError) as exc:
        logger.info("Domain order %s status unavailable: %s", order.id, exc)
        return _order_payload(
            order,
            message="Payment status is temporarily unavailable. Please try again shortly.",
            unavailable=True,
        )

    order = _apply_fapshi_status(order.id, fapshi_status, trans_id=txn.fapshi_trans_id)
    order.refresh_from_db()
    order = _load_order(order.id)
    message = _message_for(order.status)
    if order.status == DomainOrder.Status.AWAITING_PAYMENT:
        message = "Waiting for approval on your phone."
    return _order_payload(
        order,
        message=message,
        payment_status=fapshi_status,
    )


# ── Webhook handling ─────────────────────────────────────────────────────────


def _domain_order_for_transaction(txn: PaymentTransaction) -> DomainOrder | None:
    metadata = txn.metadata or {}
    order_id = metadata.get("domain_order_id")
    if not order_id:
        return None
    return (
        DomainOrder.objects.select_related(
            "payment_transaction", "registered_domain", "user"
        )
        .filter(pk=order_id)
        .first()
    )


def handle_domain_transaction(txn: PaymentTransaction, trans_id: str | None = None) -> dict:
    """Process a webhook hint for a PaymentTransaction tied to a domain order."""
    order = _domain_order_for_transaction(txn)
    if order is None:
        return {"status": "ignored"}
    if order.payment_transaction_id and order.payment_transaction_id != txn.id:
        # A superseded charge attempt from before a retry. Its outcome must not
        # be written onto the order's current transaction.
        return {"status": "ignored"}

    if txn.settled_at:
        if txn.status == "successful":
            if order.status == DomainOrder.Status.PAID:
                provisioning.provision_order(order.id)
            return {
                "status": "processed",
                "order_id": str(order.id),
                "order_status": DomainOrder.objects.get(pk=order.pk).status,
                "payment_status": txn.fapshi_status or STATUS_SUCCESSFUL,
            }
        return {
            "status": "processed",
            "order_id": str(order.id),
            "order_status": order.status,
            "payment_status": txn.fapshi_status,
        }

    lookup_trans_id = txn.fapshi_trans_id or trans_id
    if not lookup_trans_id:
        return {"status": "deferred"}
    try:
        fapshi_status = fapshi.payment_status(lookup_trans_id)
    except FapshiError as exc:
        logger.info("Domain webhook deferred for txn %s: %s", txn.pk, exc)
        return {"status": "deferred"}

    if trans_id and not txn.fapshi_trans_id:
        txn.fapshi_trans_id = str(trans_id)
        txn.fapshi_transaction_id = str(trans_id)
        txn.save(update_fields=["fapshi_trans_id", "fapshi_transaction_id", "updated_at"])

    order = _apply_fapshi_status(order.id, fapshi_status, trans_id=lookup_trans_id)
    order.refresh_from_db()
    return {
        "status": "processed",
        "order_id": str(order.id),
        "order_status": order.status,
        "payment_status": fapshi_status,
    }


def handle_domain_webhook(webhook_data: dict) -> dict:
    """Find the transaction from a Fapshi webhook payload and process it."""
    data = webhook_data or {}
    external_id = data.get("externalId")
    trans_id = data.get("transId") or data.get("trans_id")
    txn = None
    if external_id:
        txn = PaymentTransaction.objects.filter(external_id=external_id).first()
    if txn is None and trans_id:
        txn = PaymentTransaction.objects.filter(fapshi_trans_id=trans_id).first()
    if txn is None:
        return {"status": "ignored"}
    if not (txn.metadata or {}).get("domain_order_id"):
        return {"status": "ignored"}
    return handle_domain_transaction(txn, trans_id)


# ── Reconcile ────────────────────────────────────────────────────────────────


def reconcile_domain_payments(
    *, older_than_minutes: int = 15, limit: int = 200
) -> PaymentReconcileReport:
    """Ask Fapshi about stranded domain-order payments.

    Fapshi delivers each webhook once and never retries; this is the backstop
    that settles a payment whose webhook was lost.
    """
    report = PaymentReconcileReport()
    cutoff = timezone.now() - timedelta(minutes=older_than_minutes)
    orders = (
        DomainOrder.objects.filter(
            status__in=[
                DomainOrder.Status.PENDING,
                DomainOrder.Status.AWAITING_PAYMENT,
            ],
            created_at__lte=cutoff,
        )
        .select_related("payment_transaction", "registered_domain", "user")
        .order_by("created_at")[:limit]
    )
    for order in orders:
        report.examined += 1
        txn = order.payment_transaction
        if txn is None:
            report.unfollowable += 1
            continue
        if txn.settled_at:
            if txn.status == "successful":
                if order.status not in (
                    DomainOrder.Status.COMPLETED,
                    DomainOrder.Status.PROVISIONING_FAILED,
                ):
                    _mark_order_paid(order.id, txn.pk, txn.fapshi_status or STATUS_SUCCESSFUL)
                    provisioning.provision_order(order.id)
                report.paid += 1
            else:
                _apply_fapshi_status(order.id, txn.fapshi_status or STATUS_FAILED)
                report.failed += 1
            continue
        if not txn.fapshi_trans_id:
            report.unfollowable += 1
            continue
        try:
            fapshi_status = fapshi.payment_status(txn.fapshi_trans_id)
        except FapshiError as exc:
            logger.info("Domain reconcile unavailable for txn %s: %s", txn.pk, exc)
            report.unreachable += 1
            continue
        updated = _apply_fapshi_status(order.id, fapshi_status, trans_id=txn.fapshi_trans_id)
        if fapshi_status == STATUS_SUCCESSFUL:
            report.paid += 1
        elif fapshi_status in (STATUS_FAILED, STATUS_EXPIRED):
            report.failed += 1
        else:
            report.still_pending += 1
    return report
