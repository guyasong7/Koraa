"""Customers app configuration."""
from django.apps import AppConfig


class CustomersConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.customers"
    verbose_name = "Customers"

    def ready(self):
        # Imported for the side effect of connecting the Order signals. Doing it
        # here (rather than at module import) is the documented Django pattern:
        # all models are loaded before any AppConfig.ready() runs.
        from . import signals  # noqa: F401
