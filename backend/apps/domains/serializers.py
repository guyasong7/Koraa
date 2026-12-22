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


class FlexibleNameserversField(serializers.Field):
    """Accepts either ``["ns1...", "ns2..."]`` or ``"ns1...,ns2..."``."""

    def to_internal_value(self, data):
        if isinstance(data, str):
            return [part.strip() for part in data.split(",") if part.strip()]
        if isinstance(data, (list, tuple)):
            return [str(part).strip() for part in data if str(part).strip()]
        raise serializers.ValidationError("Provide a list or comma-separated nameservers.")

    def to_representation(self, value):
        return list(value or [])


class DomainContactSerializer(serializers.ModelSerializer):
    zipcode = serializers.CharField(required=False, default="0000", max_length=32)
    ccode = serializers.CharField(required=False, default="CM", max_length=2)
    company = serializers.CharField(required=False, allow_blank=True, default="N/A", max_length=255)
    is_default = serializers.BooleanField(required=False, default=True)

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
            raise serializers.ValidationError("Enter the contact's full name.")
        return value

    def validate_company(self, value):
        return (value or "").strip() or "N/A"

    def validate_ccode(self, value):
        value = (value or "").strip().upper()
        if not re.fullmatch(r"[A-Z]{2}", value):
            raise serializers.ValidationError("Use a two-letter ISO country code, e.g. CM.")
        return value

    def validate_phone_cc(self, value):
        value = re.sub(r"\D", "", str(value or ""))
        if not (1 <= len(value) <= 3):
            raise serializers.ValidationError("Phone country code must be 1–3 digits.")
        return value

    def validate_phone(self, value):
        value = re.sub(r"\D", "", str(value or ""))
        if not (4 <= len(value) <= 12):
            raise serializers.ValidationError("Phone number must be 4–12 digits.")
        return value

    def validate_fax_cc(self, value):
        value = re.sub(r"\D", "", str(value or ""))
        if value and len(value) > 3:
            raise serializers.ValidationError("Fax country code must be at most 3 digits.")
        return value

    def validate_fax(self, value):
        value = re.sub(r"\D", "", str(value or ""))
        if value and not (4 <= len(value) <= 12):
            raise serializers.ValidationError("Fax number must be 4–12 digits.")
        return value

    def validate_address_1(self, value):
        value = (value or "").strip()
        if len(value) < 3:
            raise serializers.ValidationError("Enter the street address.")
        return value

    def validate_city(self, value):
        value = (value or "").strip()
        if len(value) < 2:
            raise serializers.ValidationError("Enter the city.")
        return value

    def validate_state(self, value):
        value = (value or "").strip()
        if len(value) < 2:
            raise serializers.ValidationError("Enter the state or region.")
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
    kind = serializers.ChoiceField(choices=DomainOrder.Kind.choices)
    domain = serializers.CharField(max_length=255)
    years = serializers.IntegerField(min_value=1, max_value=services.MAX_YEARS, default=1)
    contact_id = serializers.IntegerField(required=False, allow_null=True)
    nameservers = FlexibleNameserversField(required=False)
    auto_renew = serializers.BooleanField(required=False, default=False)
    auth_code = serializers.CharField(required=False, allow_blank=True, trim_whitespace=False, max_length=255)
    store_id = serializers.UUIDField(required=False, allow_null=True)
    connect_to_store = serializers.BooleanField(required=False, default=False)
    registered_domain_id = serializers.UUIDField(required=False, allow_null=True)


class OrderPaySerializer(serializers.Serializer):
    phone = serializers.CharField(max_length=32)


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
    nameservers = FlexibleNameserversField(required=True)


class EnabledSerializer(serializers.Serializer):
    enabled = serializers.BooleanField(required=True)


class RenewSerializer(serializers.Serializer):
    years = serializers.IntegerField(min_value=1, max_value=services.MAX_YEARS, default=1)
    contact_id = serializers.IntegerField(required=False, allow_null=True)


class DNSSECActionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["generate", "apply", "add", "delete"])
    key_tag = serializers.IntegerField(required=False)
    algorithm = serializers.IntegerField(required=False)
    digest_type = serializers.IntegerField(required=False)
    digest = serializers.CharField(required=False, allow_blank=True)
    ds_id = serializers.IntegerField(required=False)


class DNSRecordCreateSerializer(serializers.Serializer):
    type = serializers.CharField(max_length=10)
    host = serializers.CharField(required=False, allow_blank=True, default="@", max_length=255)
    value = serializers.CharField(max_length=2000)
    ttl = serializers.IntegerField(required=False, default=14400)
    priority = serializers.IntegerField(required=False, allow_null=True)
    port = serializers.IntegerField(required=False, allow_null=True)
    weight = serializers.IntegerField(required=False, allow_null=True)


class ConnectToStoreSerializer(serializers.Serializer):
    store_id = serializers.UUIDField(required=True)


class DomainContactUpdateSerializer(serializers.Serializer):
    contact_id = serializers.IntegerField(required=False, allow_null=True)
    name = serializers.CharField(required=False, max_length=255)
    company = serializers.CharField(required=False, allow_blank=True, max_length=255)
    email = serializers.EmailField(required=False)
    address_1 = serializers.CharField(required=False, max_length=255)
    address_2 = serializers.CharField(required=False, allow_blank=True, max_length=255)
    address_3 = serializers.CharField(required=False, allow_blank=True, max_length=255)
    city = serializers.CharField(required=False, max_length=100)
    state = serializers.CharField(required=False, max_length=100)
    ccode = serializers.CharField(required=False, max_length=2)
    zipcode = serializers.CharField(required=False, max_length=32)
    phone_cc = serializers.CharField(required=False, max_length=3)
    phone = serializers.CharField(required=False, max_length=20)
    fax_cc = serializers.CharField(required=False, allow_blank=True, max_length=3)
    fax = serializers.CharField(required=False, allow_blank=True, max_length=20)

    def validate_ccode(self, value):
        value = (value or "").strip().upper()
        if not re.fullmatch(r"[A-Z]{2}", value):
            raise serializers.ValidationError("Use a two-letter ISO country code, e.g. CM.")
        return value

    def validate_phone_cc(self, value):
        value = re.sub(r"\D", "", str(value or ""))
        if not (1 <= len(value) <= 3):
            raise serializers.ValidationError("Phone country code must be 1–3 digits.")
        return value

    def validate_phone(self, value):
        value = re.sub(r"\D", "", str(value or ""))
        if not (4 <= len(value) <= 12):
            raise serializers.ValidationError("Phone number must be 4–12 digits.")
        return value

    def validate_zipcode(self, value):
        value = (value or "").strip()
        if not value:
            raise serializers.ValidationError("Enter the postal code.")
        return value

    def validate_name(self, value):
        value = (value or "").strip()
        if len(value) < 2:
            raise serializers.ValidationError("Enter the contact's full name.")
        return value

    def validate_address_1(self, value):
        value = (value or "").strip()
        if len(value) < 3:
            raise serializers.ValidationError("Enter the street address.")
        return value

    def validate_city(self, value):
        value = (value or "").strip()
        if len(value) < 2:
            raise serializers.ValidationError("Enter the city.")
        return value

    def validate_state(self, value):
        value = (value or "").strip()
        if len(value) < 2:
            raise serializers.ValidationError("Enter the state or region.")
        return value

    def validate(self, attrs):
        if not attrs:
            raise serializers.ValidationError("Provide a contact_id or contact fields to update.")
        return attrs
