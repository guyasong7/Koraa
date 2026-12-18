"""Backfill existing Koraa users into the configured Resend audience."""

import time

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from apps.accounts import resend_audience

User = get_user_model()


class Command(BaseCommand):
    help = "Add existing active non-staff users to the configured Resend audience."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Report how many users would be synced without calling Resend.",
        )
        parser.add_argument(
            "--delay",
            type=float,
            default=0.1,
            help="Seconds to wait between Resend requests (default: 0.1).",
        )

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        delay = max(0.0, options["delay"])
        audience_id = (getattr(resend_audience.settings, "RESEND_AUDIENCE_ID", "") or "").strip()
        if not audience_id:
            self.stderr.write(
                self.style.ERROR("RESEND_AUDIENCE_ID is not configured; nothing to do.")
            )
            return

        users = (
            User.objects.filter(is_active=True, is_staff=False, is_superuser=False)
            .exclude(email="")
            .order_by("date_joined")
        )
        total = users.count()
        if dry_run:
            self.stdout.write(f"Dry run: would sync {total} users to audience {audience_id}.")
            return

        synced = failed = 0
        for index, user in enumerate(users.iterator(), start=1):
            if resend_audience.sync_user(user):
                synced += 1
            else:
                failed += 1
            if delay and index < total:
                time.sleep(delay)

        self.stdout.write(
            self.style.SUCCESS(
                f"Resend audience sync complete: {synced} synced, {failed} failed, {total} total."
            )
        )
