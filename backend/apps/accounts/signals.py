"""Accounts signals."""
from django.db.models.signals import post_save
from django.dispatch import receiver
from django.contrib.auth import get_user_model

from . import resend_audience

User = get_user_model()


@receiver(post_save, sender=User)
def on_user_created(sender, instance, created, **kwargs):
    """Add every new signup to the Resend audience."""
    if not created:
        return
    # Internal/admin accounts are not signups and should not receive broadcasts.
    if instance.is_staff or instance.is_superuser:
        return
    resend_audience.sync_user(instance)
