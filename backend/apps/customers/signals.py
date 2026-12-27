"""Keep customer rows and order statistics in sync with order writes."""

from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

from apps.orders.models import Order

from . import services


@receiver(post_save, sender=Order)
def order_saved(sender, instance, **kwargs):
    """Create/refresh the customer row and order aggregates on every write.

    Settlement writes ``payment_status`` with ``save(update_fields=...)``, which
    fires this signal, so switching an order to PAID updates ``total_spent``.
    Order creation inside checkout's transaction also fires it, so the customer
    row rolls back with an order that fails pricing.
    """
    services.sync_order_customer(instance)


@receiver(post_delete, sender=Order)
def order_deleted(sender, instance, **kwargs):
    """Recompute after an order disappears so stats do not count a ghost."""
    customer_id = instance.customer_id
    if not customer_id:
        from .models import Customer

        customer_id = (
            Customer.objects.filter(
                store_id=instance.store_id,
                email=services.normalize_email(instance.customer_email),
            )
            .values_list("id", flat=True)
            .first()
        )
    if customer_id:
        services.recalculate_customer_stats(customer_id)
