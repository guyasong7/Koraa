"""Serializers for the domain reselling API."""

from __future__ import annotations

import re

from rest_framework import serializers

from . import services
from .models import (
    DomainActivity,
    DomainContact,
    DomainDnsRecord,
    DomainOrder,
    RegisteredDomain,
)


def _messages(required: str, **overrides: str) -> dict[str, str]:
    """Build DRF error messages with field-specific, customer-facing copy."""
    messages = {"required": required, "null": required}
    messages.update(overrides)
    return messages


# Contact field copy is shared between creation and partial updates so the
# same rule never reads two different ways depending on the form.
_CONTACT_MESSAGES = {
    "name": _messages(
        "Enter the contact's full name.",
        blank="Enter the contact's full name.",
        invalid="Enter the contact's full name as text.",
        max_length="Full name must be 255 characters or fewer.",
    ),
    "company": _messages(
        "Enter a company name or leave this field blank.",
        blank="Enter a company name or leave this field blank.",
        invalid="Enter the company name as text.",
        max_length="Company name must be 255 characters or fewer.",
    ),
    "email": _messages(
        "Enter an email address.",
        blank="Enter an email address.",
        invalid="Enter a valid email address, such as name@example.com.",
        max_length="Email address must be 254 characters or fewer.",
    ),
    "address_1": _messages(
        "Enter the street address.",
        blank="Enter the street address.",
        invalid="Enter the street address as text.",
        max_length="Street address must be 255 characters or fewer.",
    ),
    "address_2": _messages(
        "Enter the second address line or leave it blank.",
        blank="Enter the second address line or leave it blank.",
        invalid="Enter the second address line as text.",
        max_length="Address line 2 must be 255 characters or fewer.",
    ),
    "address_3": _messages(
        "Enter the third address line or leave it blank.",
        blank="Enter the third address line or leave it blank.",
        invalid="Enter the third address line as text.",
        max_length="Address line 3 must be 255 characters or fewer.",
    ),
    "city": _messages(
        "Enter the city.",
        blank="Enter the city.",
        invalid="Enter the city as text.",
        max_length="City must be 100 characters or fewer.",
    ),
    "state": _messages(
        "Enter the state or region.",
        blank="Enter the state or region.",
        invalid="Enter the state or region as text.",
        max_length="State or region must be 100 characters or fewer.",
    ),
    "ccode": _messages(
        "Use a two-letter country code, such as CM.",
        blank="Use a two-letter country code, such as CM.",
        invalid="Use a two-letter country code, such as CM.",
        max_length="Country code must be exactly 2 letters, such as CM.",
    ),
    "zipcode": _messages(
        "Enter the postal code.",
        blank="Enter the postal code.",
        invalid="Enter the postal code as text.",
        max_length="Postal code must be 32 characters or fewer.",
    ),
    "phone_cc": _messages(
        "Enter the phone country code, such as 237.",
        blank="Enter the phone country code, such as 237.",
        invalid="Enter the phone country code as digits, such as 237.",
        max_length="Phone country code must be 1–3 digits, such as 237.",
    ),
    "phone": _messages(
        "Enter the phone number.",
        blank="Enter the phone number.",
        invalid="Enter the phone number as digits.",
        max_length="Phone number must be 4–12 digits.",
    ),
    "fax_cc": _messages(
        "Enter the fax country code or leave it blank.",
        blank="Enter the fax country code or leave it blank.",
        invalid="Enter the fax country code as digits.",
        max_length="Fax country code must be at most 3 digits.",
    ),
    "fax": _messages(
        "Enter the fax number or leave it blank.",
        blank="Enter the fax number or leave it blank.",
        invalid="Enter the fax number as digits.",
        max_length="Fax number must be 4–12 digits.",
    ),
}


def _contact_error_messages(field: str) -> dict[str, str]:
    return dict(_CONTACT_MESSAGES[field])


class FlexibleNameserversField(serializers.Field):
    """Accepts either ``["ns1...", "ns2..."]`` or ``"ns1...,ns2..."``."""

    default_error_messages = {
        "invalid": (
            "Enter nameservers as a list or comma-separated hostnames, "
            "such as ns1.example.com and ns2.example.com."
        ),
        "required": "Enter at least two nameservers.",
        "blank": "Enter at least two nameservers.",
        "null": "Enter at least two nameservers.",
    }

    def to_internal_value(self, data):
        if isinstance(data, str):
            return [part.strip() for part in data.split(",") if part.strip()]
        if isinstance(data, (list, tuple)):
            return [str(part).strip() for part in data if str(part).strip()]
        self.fail("invalid")

    def to_representation(self, value):
        return list(value or [])


class DomainContactSerializer(serializers.ModelSerializer):
    is_default = serializers.BooleanField(
        required=False,
        default=True,
        error_messages=_messages(
            "Choose whether to use this as the default contact.",
            invalid="Choose whether to use this as the default contact.",
        ),
    )
    name = serializers.CharField(
        max_length=255,
        allow_blank=False,
        error_messages=_contact_error_messages("name"),
    )
    company = serializers.CharField(
        required=False,
        allow_blank=True,
        default="N/A",
        max_length=255,
        error_messages=_contact_error_messages("company"),
    )
    email = serializers.EmailField(
        max_length=254,
        allow_blank=False,
        error_messages=_contact_error_messages("email"),
    )
    address_1 = serializers.CharField(
        max_length=255,
        allow_blank=False,
        error_messages=_contact_error_messages("address_1"),
    )
    address_2 = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=255,
        error_messages=_contact_error_messages("address_2"),
    )
    address_3 = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=255,
        error_messages=_contact_error_messages("address_3"),
    )
    city = serializers.CharField(
        max_length=100,
        allow_blank=False,
        error_messages=_contact_error_messages("city"),
    )
    state = serializers.CharField(
        max_length=100,
        allow_blank=False,
        error_messages=_contact_error_messages("state"),
    )
    ccode = serializers.CharField(
        required=False,
        default="CM",
        max_length=2,
        allow_blank=False,
        error_messages=_contact_error_messages("ccode"),
    )
    zipcode = serializers.CharField(
        required=False,
        default="0000",
        max_length=32,
        allow_blank=False,
        error_messages=_contact_error_messages("zipcode"),
    )
    phone_cc = serializers.CharField(
        required=False,
        max_length=3,
        allow_blank=False,
        error_messages=_contact_error_messages("phone_cc"),
    )
    phone = serializers.CharField(
        max_length=20,
        allow_blank=False,
        error_messages=_contact_error_messages("phone"),
    )
    fax_cc = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=3,
        error_messages=_contact_error_messages("fax_cc"),
    )
    fax = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=20,
        error_messages=_contact_error_messages("fax"),
    )

    class Meta:
        model = DomainContact
        fields = [
            "id",
            "is_default",
            "name",
            "company",
            "email",
            "address_1",
            "address_2",
            "address_3",
            "city",
            "state",
            "ccode",
            "zipcode",
            "phone_cc",
            "phone",
            "fax_cc",
            "fax",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate_name(self, value):
        value = (value or "").strip()
        if len(value) < 2:
            raise serializers.ValidationError(
                "Full name must be at least 2 characters."
            )
        return value

    def validate_company(self, value):
        return (value or "").strip() or "N/A"

    def validate_ccode(self, value):
        value = (value or "").strip().upper()
        if not re.fullmatch(r"[A-Z]{2}", value):
            raise serializers.ValidationError(
                "Use a two-letter country code, such as CM."
            )
        return value

    def validate_phone_cc(self, value):
        value = re.sub(r"\D", "", str(value or ""))
        if not (1 <= len(value) <= 3):
            raise serializers.ValidationError(
                "Phone country code must be 1–3 digits, such as 237."
            )
        return value

    def validate_phone(self, value):
        value = re.sub(r"\D", "", str(value or ""))
        if not (4 <= len(value) <= 12):
            raise serializers.ValidationError(
                "Phone number must be 4–12 digits."
            )
        return value

    def validate_fax_cc(self, value):
        value = re.sub(r"\D", "", str(value or ""))
        if value and len(value) > 3:
            raise serializers.ValidationError(
                "Fax country code must be at most 3 digits."
            )
        return value

    def validate_fax(self, value):
        value = re.sub(r"\D", "", str(value or ""))
        if value and not (4 <= len(value) <= 12):
            raise serializers.ValidationError("Fax number must be 4–12 digits.")
        return value

    def validate_address_1(self, value):
        value = (value or "").strip()
        if len(value) < 3:
            raise serializers.ValidationError(
                "Street address must be at least 3 characters."
            )
        return value

    def validate_city(self, value):
        value = (value or "").strip()
        if len(value) < 2:
            raise serializers.ValidationError("City must be at least 2 characters.")
        return value

    def validate_state(self, value):
        value = (value or "").strip()
        if len(value) < 2:
            raise serializers.ValidationError(
                "State or region must be at least 2 characters."
            )
        return value


class DomainOrderSerializer(serializers.ModelSerializer):
    store = serializers.PrimaryKeyRelatedField(read_only=True)
    registered_domain = serializers.PrimaryKeyRelatedField(read_only=True)
    contact = serializers.PrimaryKeyRelatedField(read_only=True)
    transaction_id = serializers.SerializerMethodField()
    can_retry = serializers.SerializerMethodField()

    class Meta:
        model = DomainOrder
        fields = [
            "id",
            "kind",
            "domain",
            "tld",
            "years",
            "status",
            "amount",
            "currency",
            "nameservers",
            "auto_renew",
            "error_message",
            "store",
            "registered_domain",
            "contact",
            "transaction_id",
            "provisioned_at",
            "completed_at",
            "provisioning_attempts",
            "can_retry",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def get_transaction_id(self, obj):
        txn = obj.payment_transaction
        return txn.fapshi_trans_id if txn is not None and txn.fapshi_trans_id else None

    def get_can_retry(self, obj):
        metadata = obj.metadata or {}
        if obj.provisioned_at or obj.status != DomainOrder.Status.PROVISIONING_FAILED:
            return False
        return bool(metadata.get("retryable")) and obj.provisioning_attempts < 5


class OrderCreateSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(
        choices=DomainOrder.Kind.choices,
        error_messages=_messages(
            "Choose an order type: registration, transfer or renewal.",
            invalid_choice=(
                "Choose a valid order type: registration, transfer or renewal."
            ),
        ),
    )
    domain = serializers.CharField(
        max_length=255,
        allow_blank=False,
        error_messages=_messages(
            "Enter the domain name.",
            blank="Enter the domain name.",
            invalid="Enter the domain name as text, such as mybrand.com.",
            max_length="Domain name must be 255 characters or fewer.",
        ),
    )
    years = serializers.IntegerField(
        min_value=1,
        max_value=services.MAX_YEARS,
        default=1,
        required=False,
        error_messages=_messages(
            "Choose a term between 1 and 10 years.",
            invalid="Enter a whole number of years between 1 and 10.",
            min_value="Choose a term between 1 and 10 years.",
            max_value="Choose a term between 1 and 10 years.",
        ),
    )
    contact_id = serializers.IntegerField(
        required=False,
        allow_null=True,
        error_messages=_messages(
            "Choose a registrant contact.",
            invalid="Choose a valid registrant contact.",
        ),
    )
    nameservers = FlexibleNameserversField(required=False)
    auto_renew = serializers.BooleanField(
        required=False,
        default=False,
        error_messages=_messages(
            "Choose whether to enable automatic renewal.",
            invalid="Choose whether to enable automatic renewal.",
        ),
    )
    auth_code = serializers.CharField(
        required=False,
        allow_blank=True,
        trim_whitespace=False,
        max_length=255,
        error_messages=_messages(
            "Enter the authorization (EPP) code from your current registrar.",
            blank="Enter the authorization (EPP) code from your current registrar.",
            invalid="Enter the authorization (EPP) code as text.",
            max_length="Authorization code must be 255 characters or fewer.",
        ),
    )
    store_id = serializers.UUIDField(
        required=False,
        allow_null=True,
        error_messages=_messages(
            "Choose a store you manage.",
            invalid="Choose a valid store you manage.",
        ),
    )
    connect_to_store = serializers.BooleanField(
        required=False,
        default=False,
        error_messages=_messages(
            "Choose whether to connect this domain to a store.",
            invalid="Choose whether to connect this domain to a store.",
        ),
    )
    registered_domain_id = serializers.UUIDField(
        required=False,
        allow_null=True,
        error_messages=_messages(
            "Choose a domain you own.",
            invalid="Choose a valid domain you own.",
        ),
    )


class OrderPaySerializer(serializers.Serializer):
    phone = serializers.CharField(
        max_length=32,
        allow_blank=False,
        error_messages=_messages(
            "Enter your Mobile Money number.",
            blank="Enter your Mobile Money number.",
            invalid="Enter your Mobile Money number as digits.",
            max_length="Mobile Money number must be 32 characters or fewer.",
        ),
    )


class DomainPayResultSerializer(serializers.Serializer):
    order_id = serializers.CharField()
    domain = serializers.CharField()
    kind = serializers.CharField()
    years = serializers.IntegerField()
    status = serializers.CharField()
    amount = serializers.FloatField()
    currency = serializers.CharField()
    transaction_id = serializers.CharField(allow_null=True)
    external_id = serializers.CharField(allow_null=True)
    payment_status = serializers.CharField(allow_null=True)
    settled = serializers.BooleanField()
    provisioned = serializers.BooleanField()
    registered_domain_id = serializers.CharField(allow_null=True)
    unavailable = serializers.BooleanField()
    reused = serializers.BooleanField()
    message = serializers.CharField()
    error = serializers.CharField(allow_null=True)


class RegisteredDomainSerializer(serializers.ModelSerializer):
    store_name = serializers.SerializerMethodField()
    contact = serializers.PrimaryKeyRelatedField(read_only=True)
    store = serializers.PrimaryKeyRelatedField(read_only=True)

    class Meta:
        model = RegisteredDomain
        fields = [
            "id",
            "domain",
            "tld",
            "status",
            "registered_at",
            "expires_at",
            "auto_renew",
            "theft_protection",
            "whois_privacy",
            "nameservers",
            "dns_activated",
            "dns_zone_id",
            "store",
            "store_name",
            "contact",
            "last_synced_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def get_store_name(self, obj):
        return obj.store.name if obj.store_id and obj.store else None


class DomainDnsRecordSerializer(serializers.ModelSerializer):
    class Meta:
        model = DomainDnsRecord
        fields = [
            "id",
            "type",
            "host",
            "value",
            "ttl",
            "priority",
            "port",
            "weight",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class DomainActivitySerializer(serializers.ModelSerializer):
    class Meta:
        model = DomainActivity
        fields = [
            "id",
            "action",
            "success",
            "message",
            "detail",
            "domain",
            "order",
            "created_at",
        ]
        read_only_fields = fields


class NameserversUpdateSerializer(serializers.Serializer):
    nameservers = FlexibleNameserversField(
        required=True,
        error_messages={
            "required": "Enter at least two nameservers.",
            "blank": "Enter at least two nameservers.",
            "null": "Enter at least two nameservers.",
        },
    )


class EnabledSerializer(serializers.Serializer):
    enabled = serializers.BooleanField(
        required=True,
        error_messages=_messages(
            "Choose whether to enable this setting.",
            invalid="Choose whether to enable this setting.",
        ),
    )


class RenewSerializer(serializers.Serializer):
    years = serializers.IntegerField(
        min_value=1,
        max_value=services.MAX_YEARS,
        default=1,
        required=False,
        error_messages=_messages(
            "Choose a renewal term between 1 and 10 years.",
            invalid="Enter a whole number of years between 1 and 10.",
            min_value="Choose a renewal term between 1 and 10 years.",
            max_value="Choose a renewal term between 1 and 10 years.",
        ),
    )
    contact_id = serializers.IntegerField(
        required=False,
        allow_null=True,
        error_messages=_messages(
            "Choose a registrant contact.",
            invalid="Choose a valid registrant contact.",
        ),
    )


class DNSSECActionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(
        choices=["generate", "apply", "add", "delete"],
        error_messages=_messages(
            "Choose a DNSSEC action: generate, apply, add or delete.",
            invalid_choice=(
                "Choose a valid DNSSEC action: generate, apply, add or delete."
            ),
        ),
    )
    key_tag = serializers.IntegerField(
        required=False,
        error_messages=_messages(
            "Enter the DS key tag.",
            invalid="Enter the key tag as a whole number between 1 and 65535.",
        ),
    )
    algorithm = serializers.IntegerField(
        required=False,
        error_messages=_messages(
            "Enter the DNSSEC algorithm.",
            invalid="Choose a valid DNSSEC algorithm number.",
        ),
    )
    digest_type = serializers.IntegerField(
        required=False,
        error_messages=_messages(
            "Choose the DS digest type.",
            invalid="Choose a valid digest type: 2 (SHA-256) or 4 (SHA-384).",
        ),
    )
    digest = serializers.CharField(
        required=False,
        allow_blank=True,
        error_messages=_messages(
            "Enter the DS digest.",
            blank="Enter the DS digest.",
            invalid="Enter the DS digest as hexadecimal characters.",
        ),
    )
    ds_id = serializers.IntegerField(
        required=False,
        error_messages=_messages(
            "Choose the DS record to delete.",
            invalid="Choose a valid DS record.",
        ),
    )


class DNSRecordCreateSerializer(serializers.Serializer):
    type = serializers.CharField(
        max_length=10,
        allow_blank=False,
        error_messages=_messages(
            "Choose a DNS record type.",
            blank="Choose a DNS record type.",
            invalid="Choose a valid DNS record type.",
            max_length="Record type must be 10 characters or fewer.",
        ),
    )
    host = serializers.CharField(
        required=False,
        allow_blank=True,
        default="@",
        max_length=255,
        error_messages=_messages(
            "Enter the host name or leave it as @.",
            blank="Enter the host name or leave it as @.",
            invalid="Enter the host name as text, such as @ or www.",
            max_length="Host name must be 255 characters or fewer.",
        ),
    )
    value = serializers.CharField(
        max_length=2000,
        allow_blank=False,
        error_messages=_messages(
            "Enter the record value.",
            blank="Enter the record value.",
            invalid="Enter the record value as text.",
            max_length="Record value must be 2000 characters or fewer.",
        ),
    )
    ttl = serializers.IntegerField(
        required=False,
        default=14400,
        error_messages=_messages(
            "Enter a TTL in seconds, such as 14400.",
            invalid="Enter the TTL as a whole number of seconds between 60 and 86400.",
        ),
    )
    priority = serializers.IntegerField(
        required=False,
        allow_null=True,
        error_messages=_messages(
            "Enter a priority number.",
            invalid="Enter the priority as a whole number between 0 and 65535.",
        ),
    )
    port = serializers.IntegerField(
        required=False,
        allow_null=True,
        error_messages=_messages(
            "Enter a port number.",
            invalid="Enter the port as a whole number between 0 and 65535.",
        ),
    )
    weight = serializers.IntegerField(
        required=False,
        allow_null=True,
        error_messages=_messages(
            "Enter a weight number.",
            invalid="Enter the weight as a whole number between 0 and 65535.",
        ),
    )


class ConnectToStoreSerializer(serializers.Serializer):
    store_id = serializers.UUIDField(
        required=True,
        error_messages=_messages(
            "Choose a store.",
            invalid="Choose a valid store you manage.",
        ),
    )


class DomainContactUpdateSerializer(serializers.Serializer):
    contact_id = serializers.IntegerField(
        required=False,
        allow_null=True,
        error_messages=_messages(
            "Choose a registrant contact.",
            invalid="Choose a valid registrant contact.",
        ),
    )
    name = serializers.CharField(
        required=False,
        max_length=255,
        allow_blank=False,
        error_messages=_contact_error_messages("name"),
    )
    company = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=255,
        error_messages=_contact_error_messages("company"),
    )
    email = serializers.EmailField(
        required=False,
        allow_blank=False,
        error_messages=_contact_error_messages("email"),
    )
    address_1 = serializers.CharField(
        required=False,
        max_length=255,
        allow_blank=False,
        error_messages=_contact_error_messages("address_1"),
    )
    address_2 = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=255,
        error_messages=_contact_error_messages("address_2"),
    )
    address_3 = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=255,
        error_messages=_contact_error_messages("address_3"),
    )
    city = serializers.CharField(
        required=False,
        max_length=100,
        allow_blank=False,
        error_messages=_contact_error_messages("city"),
    )
    state = serializers.CharField(
        required=False,
        max_length=100,
        allow_blank=False,
        error_messages=_contact_error_messages("state"),
    )
    ccode = serializers.CharField(
        required=False,
        max_length=2,
        allow_blank=False,
        error_messages=_contact_error_messages("ccode"),
    )
    zipcode = serializers.CharField(
        required=False,
        max_length=32,
        allow_blank=False,
        error_messages=_contact_error_messages("zipcode"),
    )
    phone_cc = serializers.CharField(
        required=False,
        max_length=3,
        allow_blank=False,
        error_messages=_contact_error_messages("phone_cc"),
    )
    phone = serializers.CharField(
        required=False,
        max_length=20,
        allow_blank=False,
        error_messages=_contact_error_messages("phone"),
    )
    fax_cc = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=3,
        error_messages=_contact_error_messages("fax_cc"),
    )
    fax = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=20,
        error_messages=_contact_error_messages("fax"),
    )

    def validate_ccode(self, value):
        value = (value or "").strip().upper()
        if not re.fullmatch(r"[A-Z]{2}", value):
            raise serializers.ValidationError(
                "Use a two-letter country code, such as CM."
            )
        return value

    def validate_phone_cc(self, value):
        value = re.sub(r"\D", "", str(value or ""))
        if not (1 <= len(value) <= 3):
            raise serializers.ValidationError(
                "Phone country code must be 1–3 digits, such as 237."
            )
        return value

    def validate_phone(self, value):
        value = re.sub(r"\D", "", str(value or ""))
        if not (4 <= len(value) <= 12):
            raise serializers.ValidationError(
                "Phone number must be 4–12 digits."
            )
        return value

    def validate_zipcode(self, value):
        value = (value or "").strip()
        if not value:
            raise serializers.ValidationError("Enter the postal code.")
        return value

    def validate_name(self, value):
        value = (value or "").strip()
        if len(value) < 2:
            raise serializers.ValidationError(
                "Full name must be at least 2 characters."
            )
        return value

    def validate_address_1(self, value):
        value = (value or "").strip()
        if len(value) < 3:
            raise serializers.ValidationError(
                "Street address must be at least 3 characters."
            )
        return value

    def validate_city(self, value):
        value = (value or "").strip()
        if len(value) < 2:
            raise serializers.ValidationError("City must be at least 2 characters.")
        return value

    def validate_state(self, value):
        value = (value or "").strip()
        if len(value) < 2:
            raise serializers.ValidationError(
                "State or region must be at least 2 characters."
            )
        return value

    def validate(self, attrs):
        if not attrs:
            raise serializers.ValidationError(
                "Choose a contact or enter contact details to update."
            )
        return attrs
