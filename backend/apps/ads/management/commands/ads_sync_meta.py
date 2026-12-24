"""Sync Meta ad accounts and campaign insights/reports."""

from django.core.management.base import BaseCommand

from apps.ads import services


class Command(BaseCommand):
    help = "Sync Meta ad accounts and reconcile campaign reports (safe, idempotent)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--accounts-only", action="store_true", help="Only sync Meta ad accounts."
        )
        parser.add_argument(
            "--reports-only", action="store_true", help="Only sync campaign reports."
        )
        parser.add_argument("--limit", type=int, default=None)

    def handle(self, *args, **options):
        if not options["reports_only"]:
            try:
                result = services.sync_meta_accounts(actor=None)
                self.stdout.write(f"Ad accounts synced: {result}")
            except services.AdsError as exc:
                self.stderr.write(f"Account sync failed: {exc.message}")
        if not options["accounts_only"]:
            result = services.sync_all_campaigns(limit=options["limit"])
            self.stdout.write(f"Campaigns synced: {result}")
