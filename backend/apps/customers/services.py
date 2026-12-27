"""
Customer bookkeeping shared by checkout, shopper accounts and signals.

The rules live here so the order signal, the storefront registration view and
the checkout view all agree on what "the same customer" means:

* Emails are compared lower-cased and trimmed. Checkout forms and phone
  keyboards produce inconsistent casing, and a merchant should not end up with
  two rows for ``Ama@example.com`` and ``ama@example.com``.
* A row is unique per ``(store, email)``. The same person buying from two
  shops is two customers, because each shop's visibility is its own.
* A shopper ``User`` is attached only for the shopper role and only when its
  email matches the customer row.
* Statistics are recomputed from the orders rather than incremented, so a
  retried signal or a settlement that writes twice cannot drift.
"""

from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.db.models import Count, Max, Q, Sum
from django.db.models.functions import Coalesce

from apps.orders.models import Order

from .models import Customer

User = get_user_model()

ZERO = Decimal("0.00")


def normalize_email(email: str | None) -> str:
    return (email or "").strip().lower()


def _is_shopper(user) -> bool:
    return bool(user and getattr(user, "role", None) == User.Role.SHOPPER)


def upsert_customer(
    store,
    email: str,
    *,
    full_name: str = "",
    phone: str = "",
    city: str = "",
    user=None,
):
    """Find or create the customer row for ``(store, email)``.

    Fills missing profile fields from the checkout form, and attaches a
    matching shopper user when one is supplied. Never overwrites a saved
    profile field with a blank value.
    """
    normalized = normalize_email(email)
    if not normalized:
        return None

    with transaction.atomic():
        customer = (
            Customer.objects.select_for_update()
            .filter(store=store, email=normalized)
            .first()
        )
        if customer is None:
            try:
                customer = Customer.objects.create(
                    store=store,
                    email=normalized,
                    full_name=(full_name or "").strip(),
                    phone=(phone or "").strip(),
                    city=(city or "").strip(),
                    user=user if _is_shopper(user) and normalize_email(user.email) == normalized else None,
                )
                return customer
            except IntegrityError:
                # Another request created the row between our lookup and insert.
                # The unique constraint is the arbiter; read the winner.
                customer = Customer.objects.select_for_update().get(
                    store=store, email=normalized
                )

        changed: list[str] = []
        if full_name and not customer.full_name:
            customer.full_name = full_name.strip()
            changed.append("full_name")
        if phone and not customer.phone:
            customer.phone = phone.strip()
            changed.append("phone")
        if city and not customer.city:
            customer.city = city.strip()
            changed.append("city")
        if (
            _is_shopper(user)
            and normalize_email(user.email) == normalized
            and customer.user_id != user.id
        ):
            customer.user = user
            changed.append("user")
        if changed:
            changed.append("updated_at")
            customer.save(update_fields=changed)
        return customer


def attach_shopper_user(customer: Customer, user) -> Customer:
    """Attach ``user`` to ``customer`` when the emails match and role is shopper."""
    if not _is_shopper(user):
        return customer
    if normalize_email(user.email) != normalize_email(customer.email):
        return customer
    if customer.user_id == user.id:
        return customer

    changed = ["user", "updated_at"]
    customer.user = user
    if user.full_name and not customer.full_name:
        customer.full_name = user.full_name
        changed.append("full_name")
    if user.phone and not customer.phone:
        customer.phone = user.phone
        changed.append("phone")
    customer.save(update_fields=changed)
    return customer


def get_or_create_shopper_customer(store, user) -> Customer:
    """The customer row for a signed-in shopper at ``store``.

    Created on first login/registration so a shopper can sign in at a shop
    before ordering, and their earlier guest orders (same email) are attached
    to the same row.
    """
    customer = upsert_customer(
        store,
        user.email,
        full_name=user.full_name,
        phone=user.phone,
        user=user,
    )
    # Existing guest orders for this email may have been created before this
    # row existed, or while unlinked. Link them now so the account's history is
    # complete from its first page load.
    link_unlinked_orders(customer)
    recalculate_customer_stats(customer.id)
    customer.refresh_from_db()
    return customer


def link_unlinked_orders(customer: Customer) -> int:
    """Attach any orders for this store+email that are not yet linked."""
    return Order.objects.filter(
        store_id=customer.store_id,
        customer__isnull=True,
        customer_email__iexact=customer.email,
    ).update(customer=customer)


def recalculate_customer_stats(customer_id) -> None:
    """Recompute the denormalised order aggregates for one customer."""
    try:
        customer = Customer.objects.only("id", "store_id", "email").get(pk=customer_id)
    except Customer.DoesNotExist:
        return

    orders = Order.objects.filter(
        Q(customer_id=customer.id)
        | Q(store_id=customer.store_id, customer_email__iexact=customer.email)
    )
    agg = orders.aggregate(
        order_count=Count("id"),
        total_spent=Coalesce(
            Sum("total_amount", filter=Q(payment_status=Order.PaymentStatus.PAID)),
            ZERO,
        ),
        last_order_at=Max("created_at"),
    )
    Customer.objects.filter(pk=customer.id).update(
        order_count=agg["order_count"] or 0,
        total_spent=agg["total_spent"] or ZERO,
        last_order_at=agg["last_order_at"],
    )


def sync_order_customer(order: Order, *, user=None) -> Customer | None:
    """Upsert and link the customer for an order, then refresh their stats.

    Called from the Order post_save signal. Does not save the Order model
    instance (which would re-enter the signal); the link is written with a
    queryset update and mirrored on the in-memory instance.
    """
    customer = upsert_customer(
        order.store,
        order.customer_email,
        full_name=order.customer_name,
        phone=order.customer_phone,
        city=order.city,
        user=user,
    )
    if customer is None:
        return None

    if order.customer_id != customer.id:
        Order.objects.filter(pk=order.pk).update(customer_id=customer.id)
        order.customer_id = customer.id
    recalculate_customer_stats(customer.id)
    return customer


def link_order_to_shopper(order: Order, user) -> Customer | None:
    """Attach an order to an authenticated shopper, when emails match.

    A shopper signed in as ``a@example.com`` checking out with a different
    contact email is treated as a guest checkout for that email: the order is
    never silently attached to the signed-in account.
    """
    if not _is_shopper(user):
        return None
    if normalize_email(user.email) != normalize_email(order.customer_email):
        return None
    return sync_order_customer(order, user=user)


def customer_for_order(order: Order) -> Customer | None:
    """The customer a newly created order belongs to, if any."""
    if order.customer_id:
        return Customer.objects.filter(pk=order.customer_id).first()
    return Customer.objects.filter(
        store_id=order.store_id, email=normalize_email(order.customer_email)
    ).first()
