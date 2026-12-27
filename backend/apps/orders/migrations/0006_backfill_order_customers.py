"""Create Customer rows for orders placed before customer accounts existed.

Existing orders only carried a customer email. Without this pass the merchant's
new Customers page would be empty on a live shop, and the first shopper to
register would not see the orders they had already placed as a guest.
"""

from collections import defaultdict
from decimal import Decimal

from django.db import migrations


def backfill_customers(apps, schema_editor):
    Order = apps.get_model("orders", "Order")
    Customer = apps.get_model("customers", "Customer")
    db = schema_editor.connection.alias

    orders = (
        Order.objects.using(db)
        .filter(customer__isnull=True)
        .exclude(customer_email="")
        .order_by("created_at")
    )

    groups: dict[tuple, dict] = {}
    for order in orders.iterator():
        email = (order.customer_email or "").strip().lower()
        if not email:
            continue
        key = (order.store_id, email)
        bucket = groups.get(key)
        if bucket is None:
            bucket = {
                "email": email,
                "full_name": order.customer_name or "",
                "phone": order.customer_phone or "",
                "city": order.city or "",
                "order_ids": [],
                "order_count": 0,
                "total_spent": Decimal("0.00"),
                "last_order_at": None,
            }
            groups[key] = bucket
        bucket["order_ids"].append(order.pk)
        bucket["order_count"] += 1
        if order.payment_status == "paid":
            bucket["total_spent"] += order.total_amount
        # Iterated oldest-first, so the last value seen is the latest order.
        bucket["last_order_at"] = order.created_at
        if order.customer_name:
            bucket["full_name"] = order.customer_name
        if order.customer_phone:
            bucket["phone"] = order.customer_phone
        if order.city:
            bucket["city"] = order.city

    for (store_id, email), bucket in groups.items():
        customer, _ = Customer.objects.using(db).get_or_create(
            store_id=store_id,
            email=email,
            defaults={
                "full_name": bucket["full_name"],
                "phone": bucket["phone"],
                "city": bucket["city"],
                "order_count": bucket["order_count"],
                "total_spent": bucket["total_spent"],
                "last_order_at": bucket["last_order_at"],
            },
        )
        Order.objects.using(db).filter(pk__in=bucket["order_ids"]).update(
            customer_id=customer.pk
        )


def reverse_backfill(apps, schema_editor):
    Order = apps.get_model("orders", "Order")
    Customer = apps.get_model("customers", "Customer")
    db = schema_editor.connection.alias
    Order.objects.using(db).filter(customer__isnull=False).update(customer=None)
    Customer.objects.using(db).all().delete()


class Migration(migrations.Migration):
    dependencies = [
        ("customers", "0001_initial"),
        ("orders", "0005_order_customer"),
    ]

    operations = [
        migrations.RunPython(backfill_customers, reverse_backfill),
    ]
