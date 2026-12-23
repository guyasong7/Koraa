"""Idempotent provisioning of paid domain orders at Camoo.

A paid order is a promise: money has settled and the customer is owed a domain,
even if Camoo is down when the payment webhook lands. Provisioning therefore
runs from three places — the browser's verify poll, the Fapshi webhook and the
reconcile task — and every one of them calls ``provision_order``.

The hard case is a write whose answer was lost. Camoo may have registered or
renewed the domain and then timed out before replying. Blindly retrying a
registration is mostly harmless (the registry refuses a duplicate), but a
double renewal charges the reseller twice. So before any retry after an
ambiguous attempt we ask Camoo's read-only MCP ``list_domains`` whether the
work already exists, and for renewals compare the expiry date with the one
recorded before the first attempt. If we cannot check, we leave the order in
``provisioning_failed`` for a human rather than retrying blind.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import timedelta

from django.core.exceptions import ImproperlyConfigured
from django.db import transaction
from django.utils import timezone

from . import camoo, services
from .camoo import CamooError, CamooRejected, CamooUnavailable
from .models import DomainActivity, DomainContact, DomainOrder, RegisteredDomain

logger = logging.getLogger(__name__)

#: A ``provisioning`` row older than this is assumed to have been interrupted
#: (worker killed, deploy) rather than still in flight, and is safe to re-check.
STALE_PROVISIONING_SECONDS = 10 * 60
MAX_PROVISIONING_ATTEMPTS = 5
DEFAULT_RECONCILE_LIMIT = 100


@dataclass
class ProvisioningReport:
    examined: int = 0
    completed: int = 0
    failed: int = 0
    skipped: int = 0

    def summary(self) -> str:
        return (
            f"examined {self.examined}, completed {self.completed}, "
            f"failed {self.failed}, skipped {self.skipped}"
        )


def _iso_now() -> str:
    return timezone.now().isoformat()


def _update_metadata(order: DomainOrder, **updates) -> dict:
    metadata = dict(order.metadata or {})
    metadata.update(updates)
    return metadata


def _claim_order(order_id, *, force: bool = False):
    """Move an order into ``provisioning`` if it is eligible.

    Returns ``(order, claimed)``. The row lock is what keeps a webhook and a
    browser poll from both calling Camoo.
    """
    with transaction.atomic():
        order = (
            DomainOrder.objects.select_for_update()
            .select_related("registered_domain", "contact", "store", "user")
            .get(pk=order_id)
        )
        if order.provisioned_at or order.status == DomainOrder.Status.COMPLETED:
            return order, False
        if order.status not in (
            DomainOrder.Status.PAID,
            DomainOrder.Status.PROVISIONING,
            DomainOrder.Status.PROVISIONING_FAILED,
        ):
            return order, False
        if order.provisioning_attempts >= MAX_PROVISIONING_ATTEMPTS and not force:
            return order, False

        metadata = dict(order.metadata or {})
        if (
            order.status == DomainOrder.Status.PROVISIONING_FAILED
            and not metadata.get("retryable")
            and not force
        ):
            return order, False

        now = timezone.now()
        if order.status == DomainOrder.Status.PROVISIONING and order.provisioning_started_at:
            age = (now - order.provisioning_started_at).total_seconds()
            if age < STALE_PROVISIONING_SECONDS and not force:
                return order, False

        previous_outcome = metadata.get("last_outcome")
        ambiguous = previous_outcome == "unavailable" or order.status == DomainOrder.Status.PROVISIONING
        if previous_outcome == "rejected":
            ambiguous = False

        metadata["ambiguous"] = bool(ambiguous)
        metadata["last_attempt_started_at"] = now.isoformat()
        if order.kind == DomainOrder.Kind.RENEW and not metadata.get("renew_from_expires_at"):
            domain_obj = order.registered_domain
            if domain_obj is not None and domain_obj.expires_at is not None:
                metadata["renew_from_expires_at"] = domain_obj.expires_at.isoformat()

        order.status = DomainOrder.Status.PROVISIONING
        order.provisioning_started_at = now
        order.provisioning_attempts += 1
        order.error_message = ""
        order.metadata = metadata
        order.save(
            update_fields=[
                "status",
                "provisioning_started_at",
                "provisioning_attempts",
                "error_message",
                "metadata",
                "updated_at",
            ]
        )
        return order, True


def _fail_order(
    order_id,
    *,
    message: str,
    retryable: bool,
    ambiguous: bool,
    outcome: str,
) -> DomainOrder:
    with transaction.atomic():
        order = (
            DomainOrder.objects.select_for_update()
            .select_related("registered_domain", "user")
            .get(pk=order_id)
        )
        if order.provisioned_at or order.status == DomainOrder.Status.COMPLETED:
            return order
        order.status = DomainOrder.Status.PROVISIONING_FAILED
        order.error_message = message[:2000]
        metadata = dict(order.metadata or {})
        metadata.update(
            {
                "retryable": retryable,
                "ambiguous": ambiguous,
                "last_outcome": outcome,
                "last_error": message[:500],
                "last_failed_at": _iso_now(),
            }
        )
        order.metadata = metadata
        order.save(update_fields=["status", "error_message", "metadata", "updated_at"])
        DomainActivity.objects.create(
            user=order.user,
            domain=order.registered_domain,
            order=order,
            action="order.provision_failed",
            success=False,
            message=message[:2000],
            detail={"retryable": retryable, "ambiguous": ambiguous, "outcome": outcome},
        )
        return order


def _complete_order(order_id, result: dict, *, message: str = "") -> DomainOrder:
    with transaction.atomic():
        order = (
            DomainOrder.objects.select_for_update()
            .select_related("registered_domain", "contact", "store", "user")
            .get(pk=order_id)
        )
        if order.provisioned_at or order.status == DomainOrder.Status.COMPLETED:
            return order

        now = timezone.now()
        result = result if isinstance(result, dict) else {}
        camoo_id = str(
            result.get("id")
            or result.get("order_id")
            or result.get("domain_id")
            or ""
        )
        domain_obj = order.registered_domain

        if order.kind in (DomainOrder.Kind.REGISTER, DomainOrder.Kind.TRANSFER):
            domain_obj = (
                RegisteredDomain.objects.select_for_update()
                .filter(domain=order.domain)
                .first()
            )
            if domain_obj is None:
                domain_obj = RegisteredDomain(
                    user=order.user,
                    domain=order.domain,
                    tld=order.tld,
                )
            domain_obj.user = order.user
            domain_obj.store = order.store or domain_obj.store
            domain_obj.tld = order.tld
            if camoo_id:
                domain_obj.camoo_id = camoo_id
            domain_obj.status = (
                RegisteredDomain.Status.TRANSFERRING
                if order.kind == DomainOrder.Kind.TRANSFER
                else RegisteredDomain.Status.ACTIVE
            )
            domain_obj.registered_at = now
            # The registrar confirms the exact expiry on a later sync; a paid
            # term of N years starts now.
            domain_obj.expires_at = now + timedelta(days=365 * order.years)
            domain_obj.auto_renew = bool(order.auto_renew)
            if order.nameservers:
                domain_obj.nameservers = list(order.nameservers)
            elif not domain_obj.nameservers:
                domain_obj.nameservers = camoo.default_nameservers()
            domain_obj.contact = order.contact
            domain_obj.last_synced_at = now
            metadata = dict(domain_obj.metadata or {})
            metadata[f"{order.kind}_order_id"] = str(order.id)
            domain_obj.metadata = metadata
            domain_obj.save()
            order.registered_domain = domain_obj

        elif order.kind == DomainOrder.Kind.RENEW:
            if domain_obj is None:
                raise RuntimeError("Renewal order has no registered domain.")
            domain_obj = RegisteredDomain.objects.select_for_update().get(pk=domain_obj.pk)
            base = domain_obj.expires_at
            if base is None or base < now:
                base = now
            domain_obj.expires_at = base + timedelta(days=365 * order.years)
            if domain_obj.status == RegisteredDomain.Status.EXPIRED:
                domain_obj.status = RegisteredDomain.Status.ACTIVE
            domain_obj.last_synced_at = now
            domain_obj.save(
                update_fields=["expires_at", "status", "last_synced_at", "updated_at"]
            )
            order.registered_domain = domain_obj

        order.camoo_order_id = camoo_id or order.camoo_order_id
        order.status = DomainOrder.Status.COMPLETED
        order.provisioned_at = now
        order.completed_at = now
        order.failed_at = None
        order.error_message = ""
        metadata = dict(order.metadata or {})
        default_message = f"{order.kind.title()} completed for {order.domain}."
        metadata.update(
            {
                "last_outcome": "ok",
                "retryable": False,
                "ambiguous": False,
                "provisioned_message": (message or default_message)[:500],
                "completed_at": now.isoformat(),
            }
        )
        order.metadata = metadata
        order.save(
            update_fields=[
                "registered_domain",
                "camoo_order_id",
                "status",
                "provisioned_at",
                "completed_at",
                "failed_at",
                "error_message",
                "metadata",
                "updated_at",
            ]
        )
        DomainActivity.objects.create(
            user=order.user,
            domain=domain_obj,
            order=order,
            action="order.provisioned",
            success=True,
            message=(message or default_message)[:2000],
            detail={"camoo_order_id": camoo_id},
        )
        connect_to_store = bool((order.metadata or {}).get("connect_to_store"))
        if connect_to_store and order.store_id and order.kind in (
            DomainOrder.Kind.REGISTER,
            DomainOrder.Kind.TRANSFER,
        ):
            try:
                services.connect_domain_to_store(
                    order.store, order.domain, order.user, domain_obj=domain_obj
                )
            except services.DomainServiceError as exc:
                # The domain is still the customer's; a store conflict is
                # surfaced in activity rather than undoing the registration.
                DomainActivity.objects.create(
                    user=order.user,
                    domain=domain_obj,
                    order=order,
                    action="store.connect_failed",
                    success=False,
                    message=exc.message[:2000],
                )
        return order


def _ensure_contact_id(order: DomainOrder) -> str:
    contact = order.contact
    if contact is None:
        snapshot = order.contact_snapshot or {}
        if not snapshot:
            raise CamooRejected("Order has no registrant contact.")
        contact = (
            DomainContact.objects.filter(
                user=order.user, email=snapshot.get("email", "")
            )
            .order_by("-updated_at")
            .first()
        )
        if contact is None:
            contact = DomainContact(
                user=order.user,
                is_default=False,
                name=snapshot.get("name", ""),
                company=snapshot.get("company", "N/A") or "N/A",
                email=snapshot.get("email", ""),
                address_1=snapshot.get("address_1", ""),
                address_2=snapshot.get("address_2", ""),
                address_3=snapshot.get("address_3", ""),
                city=snapshot.get("city", ""),
                state=snapshot.get("state", ""),
                ccode=snapshot.get("ccode", "CM"),
                zipcode=snapshot.get("zipcode", "0000"),
                phone_cc=snapshot.get("phone_cc", "237"),
                phone=snapshot.get("phone", ""),
                fax_cc=snapshot.get("fax_cc", ""),
                fax=snapshot.get("fax", ""),
            )
            contact.save()
        order.contact = contact
        order.save(update_fields=["contact", "updated_at"])
    return services.sync_contact_to_camoo(contact)


def _find_remote_domain(domain: str, records: list[dict]) -> dict | None:
    target = domain.strip().lower().rstrip(".")
    for record in records or []:
        if not isinstance(record, dict):
            continue
        rec_domain = str(record.get("domain") or "").strip().lower().rstrip(".")
        if rec_domain == target:
            return record
    return None


def _record_expiry(record: dict):
    if not isinstance(record, dict):
        return None
    for key in (
        "expires_at", "expires", "expiry", "expiry_date", "expire_date",
        "expiration_date", "endtime", "end_time", "renewal_date", "valid_until",
    ):
        if record.get(key) not in (None, ""):
            parsed = services._parse_datetime_value(record.get(key))
            if parsed is not None:
                return parsed
    return None


def _check_ambiguous_attempt(order: DomainOrder) -> tuple[str, dict | None]:
    """Ask Camoo whether an interrupted write already took effect.

    Returns one of:
      ``("provisioned", record)`` — the work exists remotely; finish locally.
      ``("not_applied", None)`` — confirmed absent, safe to call the write.
      ``("unknown", None)`` — could not verify; do not retry blind.
    """
    try:
        records = camoo.list_domains()
    except (CamooUnavailable, CamooRejected, ImproperlyConfigured, CamooError) as exc:
        logger.info("Ambiguous provisioning check for %s failed: %s", order.domain, exc)
        return "unknown", None

    record = _find_remote_domain(order.domain, records)
    if order.kind in (DomainOrder.Kind.REGISTER, DomainOrder.Kind.TRANSFER):
        if record is not None:
            return "provisioned", record
        return "not_applied", None

    # Renewal: the remote expiry is the only evidence of whether the term was
    # added. Compare against the expiry snapshotted before the first attempt.
    if record is None:
        return "unknown", None
    original_raw = (order.metadata or {}).get("renew_from_expires_at")
    original = services._parse_datetime_value(original_raw) if original_raw else None
    remote_expiry = _record_expiry(record)
    if original is not None and remote_expiry is not None:
        if remote_expiry > original:
            return "provisioned", record
        return "not_applied", None
    return "unknown", None


def provision_order(order_id, *, force: bool = False) -> DomainOrder:
    """Provision one paid order, exactly once.

    Safe to call repeatedly and from concurrent callers: the first claim moves
    the row to ``provisioning`` under a lock, and the final write is guarded by
    ``provisioned_at``.
    """
    order, claimed = _claim_order(order_id, force=force)
    if not claimed:
        return order

    ambiguous = bool((order.metadata or {}).get("ambiguous"))
    if ambiguous:
        verdict, record = _check_ambiguous_attempt(order)
        if verdict == "provisioned":
            result = {
                "id": (record or {}).get("id")
                or (record or {}).get("domain_id")
                or order.camoo_order_id,
                "domain": (record or {}).get("domain") or order.domain,
                "message": "Provisioning recovered from the registrar's domain list.",
            }
            return _complete_order(order.id, result, message=result["message"])
        if verdict == "unknown":
            return _fail_order(
                order.id,
                message=(
                    "The previous registrar request could not be verified. "
                    "Please contact support; you have not been charged again."
                ),
                retryable=True,
                ambiguous=True,
                outcome="unavailable",
            )

    try:
        if order.kind == DomainOrder.Kind.REGISTER:
            contact_id = _ensure_contact_id(order)
            result = camoo.register(
                domain_name=order.domain,
                years=order.years,
                nameservers=order.nameservers or camoo.default_nameservers(),
                contact_id=contact_id,
            )
        elif order.kind == DomainOrder.Kind.TRANSFER:
            contact_id = _ensure_contact_id(order)
            result = camoo.transfer(
                domain_name=order.domain,
                auth_code=order.auth_code,
                years=order.years,
                nameservers=order.nameservers or camoo.default_nameservers(),
                contact_id=contact_id,
            )
        elif order.kind == DomainOrder.Kind.RENEW:
            domain_obj = order.registered_domain
            if domain_obj is None or not domain_obj.camoo_id:
                raise CamooRejected("The domain is not linked to a registrar id.")
            endtime = None
            if domain_obj.expires_at is not None:
                endtime = int(domain_obj.expires_at.timestamp())
            result = camoo.renew(
                domain_id=domain_obj.camoo_id,
                years=order.years,
                endtime=endtime,
            )
        else:  # pragma: no cover - choices are enforced on creation
            raise CamooRejected("Unknown order kind.")
    except CamooRejected as exc:
        logger.warning(
            "Camoo rejected provisioning for order %s: %s", order.id, exc
        )
        return _fail_order(
            order.id,
            message=(
                "The registrar rejected this order. Please check the domain "
                "details or contact support."
            ),
            retryable=False,
            ambiguous=False,
            outcome="rejected",
        )
    except ImproperlyConfigured:
        return _fail_order(
            order.id,
            message=(
                "Domain reselling is not configured on this server. "
                "Your payment is recorded and provisioning can be retried."
            ),
            retryable=False,
            ambiguous=False,
            outcome="configuration",
        )
    except CamooUnavailable as exc:
        logger.warning(
            "Camoo did not confirm provisioning for order %s: %s", order.id, exc
        )
        return _fail_order(
            order.id,
            message=(
                "The registrar did not confirm this order. We will check and finish "
                "provisioning automatically; you will not be charged again."
            ),
            retryable=True,
            ambiguous=True,
            outcome="unavailable",
        )
    except CamooError as exc:
        logger.warning(
            "Unexpected Camoo error provisioning order %s: %s", order.id, exc
        )
        return _fail_order(
            order.id,
            message=(
                "The registrar returned an unexpected response. We will check "
                "this order again; you have not been charged again."
            ),
            retryable=True,
            ambiguous=True,
            outcome="unavailable",
        )

    return _complete_order(order.id, result)


def reconcile_provisioning(
    *,
    limit: int = DEFAULT_RECONCILE_LIMIT,
) -> ProvisioningReport:
    """Finish paid orders whose provisioning was interrupted or failed transiently."""
    report = ProvisioningReport()
    cutoff = timezone.now() - timedelta(seconds=STALE_PROVISIONING_SECONDS)

    candidates = list(
        DomainOrder.objects.filter(
            provisioned_at__isnull=True,
            # Paid and retryable failed rows immediately; stale in-flight rows
            # are handled by the separate query below once their worker has
            # plausibly died.
            status__in=[
                DomainOrder.Status.PAID,
                DomainOrder.Status.PROVISIONING_FAILED,
            ],
        )
        .order_by("created_at")[:limit]
    )
    stale = list(
        DomainOrder.objects.filter(
            provisioned_at__isnull=True,
            status=DomainOrder.Status.PROVISIONING,
            provisioning_started_at__lte=cutoff,
        ).order_by("created_at")[:limit]
    )
    seen = set()
    for order in candidates + stale:
        if order.id in seen:
            continue
        seen.add(order.id)
        report.examined += 1
        metadata = order.metadata or {}
        if order.status == DomainOrder.Status.PROVISIONING_FAILED and not metadata.get("retryable"):
            report.skipped += 1
            continue
        if order.provisioning_attempts >= MAX_PROVISIONING_ATTEMPTS:
            report.skipped += 1
            continue
        result = provision_order(order.id)
        if result.status == DomainOrder.Status.COMPLETED:
            report.completed += 1
        elif result.status == DomainOrder.Status.PROVISIONING_FAILED:
            report.failed += 1
        else:
            report.skipped += 1
    return report
