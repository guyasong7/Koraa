"""Inspect Meta Ads configuration health without exposing secrets."""

from django.conf import settings
from django.core.management.base import BaseCommand

from apps.ads import meta, services


class Command(BaseCommand):
    help = "Validate the configured Meta token and print non-secret configuration status."

    def handle(self, *args, **options):
        config = services.get_active_configuration()
        if config is None:
            self.stdout.write("Meta configuration: not configured")
            return
        api_version = (
            getattr(config, "graph_api_version", "")
            or getattr(settings, "META_GRAPH_API_VERSION", "v27.0")
            or "v27.0"
        )
        self.stdout.write(
            f"Configuration: {config.name} | business={config.business_id or '-'} "
            f"| app={config.app_id or '-'} | api={api_version}"
        )
        if not config.has_access_token:
            self.stdout.write(self.style.ERROR("Access token: missing"))
            return
        client = meta.MetaGraphClient(config)
        try:
            me = client.validate_token()
            self.stdout.write(self.style.SUCCESS(f"Token valid for: {me.get('name') or me.get('id')}"))
        except meta.MetaError as exc:
            self.stdout.write(self.style.ERROR(meta.friendly_meta_error(exc)))
            return
        try:
            accounts = client.list_ad_accounts()
            self.stdout.write(f"Ad accounts visible: {len(accounts)}")
            for row in accounts:
                self.stdout.write(
                    f"  - {row.get('id')} | {row.get('name') or '-'} | "
                    f"{row.get('currency') or '-'} | status={row.get('account_status') or '-'}"
                )
        except meta.MetaError as exc:
            self.stdout.write(self.style.WARNING(meta.friendly_meta_error(exc)))
