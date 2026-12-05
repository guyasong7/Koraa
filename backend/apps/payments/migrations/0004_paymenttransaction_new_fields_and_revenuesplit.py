"""Add fields to PaymentTransaction that were added to the model without
a migration, and create the RevenueSplit model.

Fields added to PaymentTransaction:
  - external_id  (unique, nullable — existing rows have no value)
  - fapshi_transaction_id  (alias for fapshi_trans_id, blank)
  - currency  (3-char code, defaults to XAF)
  - provider  (payment gateway name, defaults to fapshi)
  - metadata  (JSON blob for flexible use)

The ``status`` choices list is also updated: ``"pending"`` was missing,
causing ORM validation warnings on new rows.

RevenueSplit tracks revenue splits for template sales (platform 30%,
creator 70%).
"""

import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("payments", "0003_paymenttransaction_settled_at"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        # --- PaymentTransaction new fields -----------------------------------

        migrations.AddField(
            model_name="paymenttransaction",
            name="external_id",
            field=models.CharField(
                blank=True,
                help_text="Our reference (order-123, template-uuid, etc.)",
                max_length=100,
                null=True,
                unique=True,
            ),
        ),
        migrations.AddField(
            model_name="paymenttransaction",
            name="fapshi_transaction_id",
            field=models.CharField(
                blank=True,
                help_text="Alias for fapshi_trans_id",
                max_length=100,
            ),
        ),
        migrations.AddField(
            model_name="paymenttransaction",
            name="currency",
            field=models.CharField(default="XAF", max_length=3),
        ),
        migrations.AddField(
            model_name="paymenttransaction",
            name="provider",
            field=models.CharField(default="fapshi", max_length=20),
        ),
        migrations.AddField(
            model_name="paymenttransaction",
            name="metadata",
            field=models.JSONField(blank=True, default=dict),
        ),

        # ``plan`` was NOT NULL in the initial migration but is now blank=True
        # in the model (because non-subscription transactions have no plan).
        migrations.AlterField(
            model_name="paymenttransaction",
            name="plan",
            field=models.CharField(
                blank=True,
                choices=[
                    ("free", "Free"),
                    ("starter", "Starter"),
                    ("pro", "Pro"),
                    ("enterprise", "Enterprise"),
                ],
                max_length=20,
            ),
        ),

        # ``status`` was missing the ``pending`` choice.
        migrations.AlterField(
            model_name="paymenttransaction",
            name="status",
            field=models.CharField(
                choices=[
                    ("initiated", "Initiated"),
                    ("pending", "Pending"),
                    ("successful", "Successful"),
                    ("failed", "Failed"),
                    ("expired", "Expired"),
                ],
                default="initiated",
                max_length=20,
            ),
        ),

        # --- RevenueSplit model ----------------------------------------------

        migrations.CreateModel(
            name="RevenueSplit",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                (
                    "recipient_type",
                    models.CharField(
                        choices=[
                            ("platform", "Platform"),
                            ("creator", "Creator"),
                        ],
                        max_length=20,
                    ),
                ),
                (
                    "amount",
                    models.DecimalField(decimal_places=2, max_digits=10),
                ),
                ("currency", models.CharField(default="XAF", max_length=3)),
                (
                    "payout_status",
                    models.CharField(
                        choices=[
                            ("pending", "Pending"),
                            ("processing", "Processing"),
                            ("completed", "Completed"),
                            ("failed", "Failed"),
                        ],
                        default="pending",
                        max_length=20,
                    ),
                ),
                ("payout_reference", models.CharField(blank=True, max_length=100)),
                ("payout_date", models.DateTimeField(blank=True, null=True)),
                ("metadata", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "transaction",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="revenue_splits",
                        to="payments.paymenttransaction",
                    ),
                ),
                (
                    "recipient",
                    models.ForeignKey(
                        blank=True,
                        help_text="Creator user (null for platform)",
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="template_revenues",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "db_table": "revenue_splits",
                "indexes": [
                    models.Index(
                        fields=["recipient", "payout_status"],
                        name="revenuesplit_recipient_status_idx",
                    ),
                    models.Index(
                        fields=["recipient_type", "payout_status"],
                        name="revenuesplit_type_status_idx",
                    ),
                    models.Index(
                        fields=["-created_at"],
                        name="revenuesplit_created_desc_idx",
                    ),
                ],
            },
        ),
    ]
