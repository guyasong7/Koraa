"""
Storefront customers.

A ``Customer`` is a shop-scoped record for one buyer, identified by the email
they use at checkout. It exists even when the buyer has no account: a guest
checkout upserts the row so the merchant can see who bought from them, and a
shopper account created later with the same email attaches to the same row
rather than starting a second history.

Orders carry a foreign key to the row, so the merchant's customer list and the
shopper's order history read from one source instead of trying to match email
strings at query time.
"""

import uuid
from decimal import Decimal

from django.conf import settings
from django.db import models
from django.utils.translation import gettext_lazy as _


class Customer(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    store = models.ForeignKey(
        "stores.Store", on_delete=models.CASCADE, related_name="customers"
    )
    #: Set when the buyer has a storefront shopper account with the same email.
    #: Null for guest buyers — the merchant still sees those rows.
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="storefront_customers",
    )

    email = models.EmailField()
    full_name = models.CharField(max_length=255, blank=True)
    phone = models.CharField(max_length=32, blank=True)
    city = models.CharField(max_length=100, blank=True)

    # Denormalised aggregates, recalculated from the store's orders whenever an
    # order is created, settled or deleted. Kept on the row so the merchant's
    # list can sort and page without aggregating the whole order book.
    order_count = models.PositiveIntegerField(default=0)
    total_spent = models.DecimalField(
        max_digits=12, decimal_places=2, default=Decimal("0.00")
    )
    last_order_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "customer"
        verbose_name_plural = "customers"
        ordering = ["-last_order_at", "-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["store", "email"], name="uniq_customer_store_email"
            )
        ]
        indexes = [
            models.Index(fields=["store", "user"], name="customer_store_user_idx"),
            models.Index(
                fields=["store", "last_order_at"], name="customer_store_last_order_idx"
            ),
        ]

    def __str__(self):
        return f"{self.email} @ {self.store_id}"

    @property
    def has_account(self) -> bool:
        return self.user_id is not None
