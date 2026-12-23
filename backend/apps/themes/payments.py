"""
Template purchase payment integration with Fapshi.

Handles:
- Template purchase payments (direct pay)
- Revenue sharing (70% creator, 30% platform)
- Webhook processing
- Payment verification
"""

from __future__ import annotations

import logging
import secrets
from decimal import Decimal, ROUND_DOWN

from django.db import models, transaction
from django.utils import timezone

from apps.payments.fapshi import (
    FapshiError,
    FapshiRejected,
    FapshiUnavailable,
    STATUS_EXPIRED,
    STATUS_FAILED,
    STATUS_SUCCESSFUL,
    direct_pay,
    payment_status,
    public_rejection_message,
)
from apps.themes.models import Template, TemplatePurchase

logger = logging.getLogger(__name__)

# Revenue sharing configuration
PLATFORM_SHARE = Decimal("0.30")  # 30% to Koraa
CREATOR_SHARE = Decimal("0.70")  # 70% to creator
MIN_TEMPLATE_PRICE = Decimal("1000.00")  # 1000 XAF minimum

#: Fapshi status -> PaymentTransaction.status (our lowercase vocabulary).
_FAPSHI_TO_TXN_STATUS = {
    "CREATED": "initiated",
    "PENDING": "pending",
    "SUCCESSFUL": "successful",
    "FAILED": "failed",
    "EXPIRED": "expired",
}


class TemplatePurchaseError(Exception):
    """Template purchase error."""

    pass


def calculate_revenue_split(total_amount: Decimal) -> dict:
    """Calculate the 30/70 revenue split for a template sale."""
    platform_amount = (total_amount * PLATFORM_SHARE).quantize(
        Decimal("0.01"), rounding=ROUND_DOWN
    )
    creator_amount = total_amount - platform_amount
    return {
        "platform_amount": platform_amount,
        "creator_amount": creator_amount,
        "total_amount": total_amount,
    }


def _external_ref(purchase: TemplatePurchase) -> str:
    """A fresh Fapshi-safe reference for each charge attempt.

    Fapshi treats ``externalId`` as a reconciliation reference, not a
    deduplication key: sending the same one twice charges twice. A retry after
    a failed attempt is a new charge, so it gets a new reference. The webhook
    still finds the purchase through ``PaymentTransaction.metadata``.
    """
    return f"tpl-{purchase.id.hex[:20]}-{secrets.token_hex(4)}"


def _purchase_result(
    purchase: TemplatePurchase,
    *,
    message: str,
    unavailable: bool = False,
    reused: bool = False,
) -> dict:
    txn = purchase.transaction
    return {
        "purchase_id": str(purchase.id),
        "transaction_id": getattr(txn, "fapshi_trans_id", "") or None,
        "external_id": getattr(txn, "external_id", None),
        "amount": float(purchase.amount_paid),
        "currency": purchase.currency,
        "status": purchase.status,
        "message": message,
        "unavailable": unavailable,
        "reused": reused,
    }


def initiate_template_purchase(
    template: Template,
    user,
    phone_number: str,
    store=None,
) -> dict:
    """Initiate (or safely reuse) a Fapshi direct-pay charge for a template.

    Returns a dict describing the purchase state. Raises
    ``TemplatePurchaseError`` for validation/refusal cases the caller should
    show to the buyer. A network/outage outcome is returned as pending with
    ``unavailable=True`` because the charge may or may not exist.
    """
    if template.is_free:
        raise TemplatePurchaseError("This template is free - no payment needed")
    if template.scan_status != Template.ScanStatus.CLEAN:
        raise TemplatePurchaseError("This template has not passed the security scan")
    if template.price < MIN_TEMPLATE_PRICE:
        raise TemplatePurchaseError(
            f"Template price must be at least {MIN_TEMPLATE_PRICE} {template.currency}"
        )

    purchase = (
        TemplatePurchase.objects.select_related("transaction")
        .filter(template=template, user=user)
        .first()
    )

    if purchase and purchase.status == TemplatePurchase.Status.COMPLETED:
        return _purchase_result(
            purchase, message="You already own this template.", reused=True
        )

    # Never charge a second time while a prior attempt may still settle. A
    # pending transaction with a Fapshi trans id is polled, not replaced.
    if purchase and purchase.transaction_id:
        txn = purchase.transaction
        if txn is not None and txn.fapshi_trans_id and txn.status in (
            "initiated",
            "pending",
        ):
            return _purchase_result(
                purchase,
                message="A payment for this template is already pending. Please approve it on your phone.",
                reused=True,
            )
        if txn is not None and not txn.fapshi_trans_id and txn.status in (
            "initiated",
            "pending",
        ):
            return _purchase_result(
                purchase,
                message=(
                    "Your previous payment attempt is still unresolved. "
                    "Please wait a moment and check its status again."
                ),
                unavailable=True,
                reused=True,
            )

    from apps.payments.models import PaymentTransaction

    if purchase is None:
        purchase = TemplatePurchase(
            template=template,
            user=user,
            amount_paid=template.price,
            currency=template.currency,
            status=TemplatePurchase.Status.PENDING,
            store=store,
        )
        # License generation happens in TemplatePurchase.save().
        purchase.save()
    else:
        purchase.status = TemplatePurchase.Status.PENDING
        purchase.amount_paid = template.price
        purchase.currency = template.currency
        if store is not None:
            purchase.store = store
        purchase.save(
            update_fields=["status", "amount_paid", "currency", "store"]
        )

    revenue_split = calculate_revenue_split(template.price)
    external_ref = _external_ref(purchase)

    txn = PaymentTransaction.objects.create(
        user=user,
        external_id=external_ref,
        amount=template.price,
        currency=template.currency,
        status="initiated",
        provider="fapshi",
        metadata={
            "template_id": str(template.id),
            "template_name": template.name,
            "template_purchase_id": str(purchase.id),
            "template_slug": template.slug,
            "user_id": str(user.id),
            "revenue_split": {
                "platform": str(revenue_split["platform_amount"]),
                "creator": str(revenue_split["creator_amount"]),
            },
        },
    )
    purchase.transaction = txn
    purchase.save(update_fields=["transaction"])

    try:
        trans_id = direct_pay(
            amount=template.price,
            phone=phone_number,
            external_id=external_ref,
            name=(getattr(user, "full_name", "") or "")[:100],
            email=getattr(user, "email", "") or "",
            message=f"Koraa template: {template.name}"[:200],
        )
    except FapshiRejected as exc:
        logger.warning("Template purchase %s payment rejected: %s", purchase.id, exc)
        public_error = public_rejection_message(exc)
        txn.status = "failed"
        txn.fapshi_status = "REJECTED"
        metadata = dict(txn.metadata or {})
        metadata["error"] = f"Payment rejected: {public_error}"[:300]
        txn.metadata = metadata
        txn.save(update_fields=["status", "fapshi_status", "metadata", "updated_at"])
        purchase.status = TemplatePurchase.Status.FAILED
        purchase.save(update_fields=["status"])
        raise TemplatePurchaseError(f"Payment rejected: {public_error}") from exc
    except (FapshiUnavailable, FapshiError) as exc:
        # The charge may or may not exist. Leave both rows pending/unresolved;
        # resending could take the buyer's money twice.
        logger.warning("Template purchase %s payment outcome unknown: %s", purchase.id, exc)
        txn.status = "pending"
        metadata = dict(txn.metadata or {})
        metadata["unresolved"] = True
        metadata["error"] = "Payment gateway did not respond; outcome unknown."
        txn.metadata = metadata
        txn.save(update_fields=["status", "metadata", "updated_at"])
        purchase.status = TemplatePurchase.Status.PENDING
        purchase.save(update_fields=["status"])
        return _purchase_result(
            purchase,
            message=(
                "Payment service did not respond. We could not confirm the charge; "
                "please wait and check the purchase status before trying again."
            ),
            unavailable=True,
        )

    if not isinstance(trans_id, str):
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

    return _purchase_result(
        purchase,
        message="Payment initiated. Please approve it on your phone.",
    )


def verify_template_purchase(purchase_id: str) -> dict:
    """Ask Fapshi (not the client) whether a template payment settled."""
    try:
        purchase = TemplatePurchase.objects.select_related(
            "transaction", "template", "user"
        ).get(id=purchase_id)
    except (TemplatePurchase.DoesNotExist, ValueError):
        raise TemplatePurchaseError("Purchase not found")

    def _response(status: str, message: str | None = None, fapshi: str | None = None):
        payload = {
            "purchase_id": str(purchase.id),
            "status": status,
            "template_id": str(purchase.template_id),
            "template": purchase.template.name,
            "template_slug": purchase.template.slug,
            "amount": float(purchase.amount_paid),
            "currency": purchase.currency,
            "license_key": purchase.license_key,
            "store_id": str(purchase.store_id) if purchase.store_id else None,
        }
        if message:
            payload["message"] = message
        if fapshi:
            payload["payment_status"] = fapshi
        return payload

    if purchase.status == TemplatePurchase.Status.COMPLETED:
        return _response("completed", "Payment confirmed.")
    if purchase.status == TemplatePurchase.Status.FAILED:
        return _response("failed", "This payment failed. You can try again.")

    txn = purchase.transaction
    if txn is None:
        return _response("pending", "Waiting for payment to be initiated.")
    if txn.status == "successful":
        _process_template_payment_success(purchase)
        purchase.refresh_from_db()
        return _response("completed", "Payment confirmed.", STATUS_SUCCESSFUL)
    if not txn.fapshi_trans_id:
        return _response(
            "pending",
            "Payment is still being confirmed. Please check again shortly.",
        )

    try:
        fapshi_status = payment_status(txn.fapshi_trans_id)
    except (FapshiUnavailable, FapshiError) as exc:
        logger.info("Template purchase %s status unavailable: %s", purchase.id, exc)
        return _response(
            "pending",
            "Payment status is temporarily unavailable. Please try again shortly.",
        )

    txn.status = _FAPSHI_TO_TXN_STATUS.get(fapshi_status, "pending")
    txn.fapshi_status = fapshi_status
    if fapshi_status == STATUS_SUCCESSFUL and txn.settled_at is None:
        txn.settled_at = timezone.now()
    txn.save(
        update_fields=["status", "fapshi_status", "settled_at", "updated_at"]
    )

    if fapshi_status == STATUS_SUCCESSFUL:
        _process_template_payment_success(purchase)
        purchase.refresh_from_db()
        return _response("completed", "Payment confirmed.", fapshi_status)
    if fapshi_status in (STATUS_FAILED, STATUS_EXPIRED):
        purchase.status = TemplatePurchase.Status.FAILED
        purchase.save(update_fields=["status"])
        return _response(
            "failed",
            "Payment was not completed. You can try again.",
            fapshi_status,
        )
    return _response(
        "pending", "Waiting for approval on your phone.", fapshi_status
    )


@transaction.atomic
def _process_template_payment_success(purchase: TemplatePurchase):
    """Mark a paid purchase complete and record its revenue split once."""
    from apps.payments.models import RevenueSplit

    locked = (
        TemplatePurchase.objects.select_for_update()
        .select_related("transaction", "template", "template__author", "user")
        .get(pk=purchase.pk)
    )
    txn = locked.transaction
    if locked.status == TemplatePurchase.Status.COMPLETED and (
        txn is None or (txn.metadata or {}).get("processed")
    ):
        return

    if txn is not None:
        txn.status = "successful"
        txn.fapshi_status = STATUS_SUCCESSFUL
        if txn.settled_at is None:
            txn.settled_at = timezone.now()
        metadata = dict(txn.metadata or {})
        already_processed = bool(metadata.get("processed"))
        metadata["processed"] = True
        metadata["processed_at"] = metadata.get(
            "processed_at", timezone.now().isoformat()
        )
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

        if not already_processed and not RevenueSplit.objects.filter(
            transaction=txn
        ).exists():
            revenue_split = calculate_revenue_split(locked.amount_paid)
            RevenueSplit.objects.create(
                transaction=txn,
                recipient_type="platform",
                amount=revenue_split["platform_amount"],
                currency=locked.currency,
            )
            RevenueSplit.objects.create(
                transaction=txn,
                recipient=locked.template.author,
                recipient_type="creator",
                amount=revenue_split["creator_amount"],
                currency=locked.currency,
                metadata={
                    "template_id": str(locked.template_id),
                    "template_name": locked.template.name,
                    "template_purchase_id": str(locked.id),
                },
            )

    if locked.status != TemplatePurchase.Status.COMPLETED:
        locked.status = TemplatePurchase.Status.COMPLETED
        locked.save(update_fields=["status"])


def handle_template_purchase_webhook(webhook_data: dict) -> dict:
    """Process a Fapshi webhook for a template purchase.

    The payload is only used to find the transaction. The authoritative status
    is always re-fetched from Fapshi so a forged or stale webhook cannot settle
    an unpaid purchase.
    """
    from apps.payments.models import PaymentTransaction

    external_id = (webhook_data or {}).get("externalId")
    trans_id = (webhook_data or {}).get("transId")
    txn = None
    if external_id:
        txn = PaymentTransaction.objects.filter(external_id=external_id).first()
    if txn is None and trans_id:
        txn = PaymentTransaction.objects.filter(fapshi_trans_id=trans_id).first()
    if txn is None:
        return {"status": "ignored"}

    purchase = (
        TemplatePurchase.objects.select_related("transaction")
        .filter(transaction=txn)
        .first()
    )
    if purchase is None:
        return {"status": "ignored"}

    lookup_trans_id = txn.fapshi_trans_id or trans_id
    if not lookup_trans_id:
        return {"status": "deferred"}
    try:
        fapshi_status = payment_status(lookup_trans_id)
    except FapshiError as exc:
        logger.info("Template webhook deferred for txn %s: %s", txn.pk, exc)
        return {"status": "deferred"}

    txn.status = _FAPSHI_TO_TXN_STATUS.get(fapshi_status, "pending")
    txn.fapshi_status = fapshi_status
    if trans_id and not txn.fapshi_trans_id:
        txn.fapshi_trans_id = str(trans_id)
        txn.fapshi_transaction_id = str(trans_id)
    if fapshi_status == STATUS_SUCCESSFUL and txn.settled_at is None:
        txn.settled_at = timezone.now()
    txn.save(
        update_fields=[
            "status",
            "fapshi_status",
            "fapshi_trans_id",
            "fapshi_transaction_id",
            "settled_at",
            "updated_at",
        ]
    )

    if fapshi_status == STATUS_SUCCESSFUL:
        _process_template_payment_success(purchase)
    elif fapshi_status in (STATUS_FAILED, STATUS_EXPIRED):
        if purchase.status != TemplatePurchase.Status.COMPLETED:
            purchase.status = TemplatePurchase.Status.FAILED
            purchase.save(update_fields=["status"])

    return {"status": "processed"}
