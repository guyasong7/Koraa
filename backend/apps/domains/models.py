"""Domain models.

``StoreDomain`` maps hostnames to Koraa storefronts and predates domain
reselling. The models below add registrar-style domain purchasing and
management backed by the Camoo Hosting Reseller API. They deliberately live in
the same app so a purchased domain can be connected to a store without an extra
lookup table in between.
"""

import uuid

from django.conf import settings
from django.db import models
from django.utils.translation import gettext_lazy as _


class StoreDomain(models.Model):
    """
    Maps a hostname (subdomain or custom domain) to a Store.
    One store can have multiple domains; one is primary.
    """

    class DomainType(models.TextChoices):
        SUBDOMAIN = "subdomain", _("Koraa Subdomain")
        CUSTOM = "custom_domain", _("Custom Domain")

    class Status(models.TextChoices):
        ACTIVE = "active", _("Active")
        PENDING = "pending", _("Pending Verification")
        FAILED = "failed", _("Verification Failed")

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    store = models.ForeignKey(
        "stores.Store",
        on_delete=models.CASCADE,
        related_name="domains",
    )
    domain = models.CharField(
        max_length=255,
        unique=True,
        help_text="e.g. bella-fashion.koraa.cm or bellafashion.com",
    )
    type = models.CharField(
        max_length=20,
        choices=DomainType.choices,
        default=DomainType.SUBDOMAIN,
    )
    is_primary = models.BooleanField(default=False)
    is_verified = models.BooleanField(default=False)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = _("store domain")
        verbose_name_plural = _("store domains")
        indexes = [models.Index(fields=["domain"])]

    def __str__(self):
        return f"{self.domain} → {self.store.name}"


class TLDPrice(models.Model):
    """Cached Camoo reseller price for one TLD.

    ``cost_price`` is what Camoo charges Koraa. The public price is derived
    with ``CAMOO_HOSTING_MARKUP_PERCENT`` at read time, so changing the markup
    does not require a database migration or a price resync.
    """

    tld = models.CharField(max_length=50, unique=True)
    cost_price = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, default="XAF")
    hidden = models.BooleanField(default=False)
    raw = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["tld"]
        verbose_name = _("TLD price")
        verbose_name_plural = _("TLD prices")

    def __str__(self):
        return f".{self.tld} — {self.cost_price} {self.currency}"


class DomainContact(models.Model):
    """A registrant contact stored locally and mirrored to Camoo on demand.

    Camoo requires contact IDs for registration and transfer. We keep the
    address locally so checkout can prefill and so an order carries a snapshot
    of the contact details used at the time it was placed.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="domain_contacts",
    )
    camoo_customer_id = models.CharField(max_length=64, blank=True)
    camoo_contact_id = models.CharField(max_length=64, blank=True)
    is_default = models.BooleanField(default=True)

    name = models.CharField(max_length=255)
    company = models.CharField(max_length=255, blank=True, default="N/A")
    email = models.EmailField()
    address_1 = models.CharField(max_length=255)
    address_2 = models.CharField(max_length=255, blank=True)
    address_3 = models.CharField(max_length=255, blank=True)
    city = models.CharField(max_length=100)
    state = models.CharField(max_length=100)
    ccode = models.CharField(max_length=2)
    zipcode = models.CharField(max_length=32)
    phone_cc = models.CharField(max_length=3, default="237")
    phone = models.CharField(max_length=20)
    fax_cc = models.CharField(max_length=3, blank=True)
    fax = models.CharField(max_length=20, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-is_default", "-updated_at"]
        indexes = [
            models.Index(fields=["user", "is_default"]),
        ]

    def __str__(self):
        return f"{self.name} <{self.email}>"

    def as_camoo_payload(self) -> dict:
        data = {
            "name": self.name,
            "company": self.company or "N/A",
            "email": self.email,
            "address-1": self.address_1,
            "city": self.city,
            "ccode": self.ccode,
            "zipcode": self.zipcode,
            "phone-cc": self.phone_cc,
            "phone": self.phone,
            "state": self.state,
        }
        if self.address_2:
            data["address-2"] = self.address_2
        if self.address_3:
            data["address-3"] = self.address_3
        if self.fax_cc:
            data["fax-cc"] = self.fax_cc
        if self.fax:
            data["fax"] = self.fax
        return data

    def snapshot(self) -> dict:
        return {
            "name": self.name,
            "company": self.company,
            "email": self.email,
            "address_1": self.address_1,
            "address_2": self.address_2,
            "address_3": self.address_3,
            "city": self.city,
            "state": self.state,
            "ccode": self.ccode,
            "zipcode": self.zipcode,
            "phone_cc": self.phone_cc,
            "phone": self.phone,
            "fax_cc": self.fax_cc,
            "fax": self.fax,
        }


class RegisteredDomain(models.Model):
    """A domain owned by a Koraa user and managed through Camoo."""

    class Status(models.TextChoices):
        ACTIVE = "active", _("Active")
        PENDING = "pending", _("Pending")
        TRANSFERRING = "transferring", _("Transferring")
        SUSPENDED = "suspended", _("Suspended")
        EXPIRED = "expired", _("Expired")
        CANCELLED = "cancelled", _("Cancelled")

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="registered_domains",
    )
    store = models.ForeignKey(
        "stores.Store",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="registered_domains",
    )
    domain = models.CharField(max_length=255, unique=True)
    tld = models.CharField(max_length=50)
    camoo_id = models.CharField(max_length=64, blank=True, db_index=True)
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.ACTIVE
    )
    registered_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    auto_renew = models.BooleanField(default=False)
    theft_protection = models.BooleanField(default=False)
    whois_privacy = models.BooleanField(default=False)
    nameservers = models.JSONField(default=list, blank=True)
    dns_zone_id = models.CharField(max_length=64, blank=True)
    dns_activated = models.BooleanField(default=False)
    contact = models.ForeignKey(
        DomainContact,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="domains",
    )
    last_synced_at = models.DateTimeField(null=True, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["domain"]
        indexes = [
            models.Index(fields=["user", "status"]),
            models.Index(fields=["camoo_id"]),
        ]

    def __str__(self):
        return self.domain


class DomainOrder(models.Model):
    """A registration, transfer or renewal order.

    Status flow::

        pending -> awaiting_payment -> paid -> provisioning -> completed
                                       |                    \\
                                       +-> failed           +-> provisioning_failed

    ``paid`` is deliberately distinct from ``completed``: money has settled
    even when Camoo is unreachable, and a later reconcile pass must be able to
    finish provisioning without charging the buyer again.
    """

    class Kind(models.TextChoices):
        REGISTER = "register", _("Register")
        TRANSFER = "transfer", _("Transfer")
        RENEW = "renew", _("Renew")

    class Status(models.TextChoices):
        PENDING = "pending", _("Pending")
        AWAITING_PAYMENT = "awaiting_payment", _("Awaiting payment")
        PAID = "paid", _("Paid")
        PROVISIONING = "provisioning", _("Provisioning")
        COMPLETED = "completed", _("Completed")
        FAILED = "failed", _("Failed")
        PROVISIONING_FAILED = "provisioning_failed", _("Provisioning failed")

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="domain_orders",
    )
    store = models.ForeignKey(
        "stores.Store",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="domain_orders",
    )
    registered_domain = models.ForeignKey(
        RegisteredDomain,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="orders",
    )
    kind = models.CharField(max_length=20, choices=Kind.choices)
    domain = models.CharField(max_length=255, db_index=True)
    tld = models.CharField(max_length=50)
    years = models.PositiveSmallIntegerField(default=1)
    status = models.CharField(
        max_length=30, choices=Status.choices, default=Status.PENDING
    )

    amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    cost_amount = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True
    )
    currency = models.CharField(max_length=3, default="XAF")

    contact = models.ForeignKey(
        DomainContact,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="orders",
    )
    contact_snapshot = models.JSONField(default=dict, blank=True)
    nameservers = models.JSONField(default=list, blank=True)
    auto_renew = models.BooleanField(default=False)
    auth_code = models.CharField(max_length=255, blank=True)

    payment_transaction = models.ForeignKey(
        "payments.PaymentTransaction",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="domain_orders",
    )
    camoo_order_id = models.CharField(max_length=100, blank=True, db_index=True)
    error_message = models.TextField(blank=True)

    provisioning_started_at = models.DateTimeField(null=True, blank=True)
    provisioned_at = models.DateTimeField(null=True, blank=True)
    provisioning_attempts = models.PositiveIntegerField(default=0)
    completed_at = models.DateTimeField(null=True, blank=True)
    failed_at = models.DateTimeField(null=True, blank=True)

    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "status"]),
            models.Index(fields=["domain", "kind"]),
        ]

    def __str__(self):
        return f"{self.kind} {self.domain} ({self.status})"


class DomainDnsRecord(models.Model):
    """A DNS record created through Camoo's DNS API.

    Camoo exposes activate/add/delete but no list endpoint, so the local table
    is the source of truth for records Koraa created.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    domain = models.ForeignKey(
        RegisteredDomain,
        on_delete=models.CASCADE,
        related_name="dns_records",
    )
    zone_id = models.CharField(max_length=64)
    camoo_record_id = models.CharField(max_length=64, blank=True)
    type = models.CharField(max_length=10)
    host = models.CharField(max_length=255, default="@")
    value = models.TextField()
    ttl = models.PositiveIntegerField(default=14400)
    priority = models.PositiveIntegerField(null=True, blank=True)
    port = models.PositiveIntegerField(null=True, blank=True)
    weight = models.PositiveIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["type", "host", "created_at"]

    def __str__(self):
        return f"{self.type} {self.host} → {self.value}"


class DomainActivity(models.Model):
    """Audit trail for domain operations, shown in the dashboard and admin."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="domain_activities",
    )
    domain = models.ForeignKey(
        RegisteredDomain,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="activities",
    )
    order = models.ForeignKey(
        DomainOrder,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="activities",
    )
    action = models.CharField(max_length=64)
    success = models.BooleanField(default=True)
    message = models.TextField(blank=True)
    detail = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["domain", "-created_at"]),
            models.Index(fields=["user", "-created_at"]),
        ]

    def __str__(self):
        return f"{self.action} — {'ok' if self.success else 'failed'}"
