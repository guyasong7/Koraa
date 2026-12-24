"""Reconcile pending Ads wallet top-ups against Fapshi."""

from django.core.management.base import BaseCommand

from apps.ads import payments


class Command(BaseCommand):
    help = "Ask Fapshi about pending Ads wallet top-ups and credit confirmed payments once."

    def add_arguments(self, parser):
        parser.add_argument("--older-than-minutes", type=int, default=10)
        parser.add_argument("--limit", type=int, default=100)

    def handle(self, *args, **options):
        result = payments.reconcile_wallet_topups(
            older_than_minutes=options["older_than_minutes"],
            limit=options["limit"],
        )
        self.stdout.write(f"Ads top-up reconciliation: {result}")
