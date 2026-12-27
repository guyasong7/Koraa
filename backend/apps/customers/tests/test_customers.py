"""Storefront shopper accounts, guest customer capture and merchant customer book."""

import uuid
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db.models import Q
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.customers.models import Customer
from apps.merchants.models import Merchant
from apps.orders.models import Order
from apps.products.models import Product, ProductVariant
from apps.stores.models import Store

User = get_user_model()


@pytest.fixture(autouse=True)
def clean_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def client():
    return APIClient()


def make_merchant_store(*, email=None, slug=None):
    suffix = uuid.uuid4().hex[:8]
    user = User.objects.create_user(
        email=email or f"merchant-{suffix}@koraa.test",
        full_name="Shop Owner",
        password="Shop@2024!",
    )
    merchant = Merchant.objects.create(
        user=user, business_name=f"Shop {suffix}", country="CM"
    )
    store = Store.objects.create(
        merchant=merchant,
        name=f"Shop {suffix}",
        slug=slug or f"shop-{suffix}",
        currency="XAF",
        status=Store.Status.PUBLISHED,
    )
    return store, user


def make_order(store, *, email="buyer@example.test", total="5000.00", **kwargs):
    return Order.objects.create(
        store=store,
        customer_name=kwargs.pop("customer_name", "A Buyer"),
        customer_email=email,
        customer_phone=kwargs.pop("customer_phone", "670000001"),
        shipping_address="1 Rue de la Paix",
        city="Douala",
        total_amount=Decimal(total),
        **kwargs,
    )


def auth_client(user):
    refresh = RefreshToken.for_user(user)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {refresh.access_token}")
    return client


def published_store_with_product(store, price="2500.00"):
    product = Product.objects.create(
        store=store,
        name="A Kettle",
        slug=f"kettle-{uuid.uuid4().hex[:8]}",
        product_type=Product.ProductType.SIMPLE,
        base_price=Decimal(price),
        status=Product.Status.ACTIVE,
    )
    ProductVariant.objects.create(
        product=product,
        price=Decimal(price),
        stock_quantity=10,
        is_default=True,
    )
    return product


def checkout_payload(product, *, email="Shopper@Example.Test", name="A Buyer"):
    return {
        "customer_name": name,
        "customer_email": email,
        "customer_phone": "670000001",
        "shipping_address": "1 Rue de la Paix",
        "city": "Douala",
        "items": [{"product_id": str(product.id), "quantity": 1}],
    }


# ── Guest checkout creates and links the customer row ────────────────────────


@pytest.mark.django_db
class TestGuestCheckoutCustomer:
    def test_checkout_upserts_customer_and_links_the_order(self, client):
        store, _ = make_merchant_store()
        product = published_store_with_product(store)

        response = client.post(
            f"/api/v1/public/storefront/{store.slug}.localhost:3000/orders/",
            checkout_payload(product),
            format="json",
        )

        assert response.status_code == 201
        order = Order.objects.get(pk=response.data["id"])
        customer = Customer.objects.get(store=store, email="shopper@example.test")
        assert order.customer_id == customer.id
        assert customer.order_count == 1
        assert customer.total_spent == Decimal("0.00")
        assert customer.last_order_at == order.created_at
        assert customer.user_id is None
        assert customer.full_name == "A Buyer"
        assert customer.phone == "670000001"

    def test_repeat_checkout_reuses_the_same_row_case_insensitively(self, client):
        store, _ = make_merchant_store()
        product = published_store_with_product(store)
        url = f"/api/v1/public/storefront/{store.slug}.localhost:3000/orders/"

        first = client.post(url, checkout_payload(product, email="Buyer@Example.Test"), format="json")
        second = client.post(url, checkout_payload(product, email="buyer@example.test"), format="json")

        assert first.status_code == second.status_code == 201
        customer = Customer.objects.get(store=store, email="buyer@example.test")
        assert Customer.objects.filter(store=store, email__iexact="buyer@example.test").count() == 1
        assert customer.order_count == 2
        assert {str(pk) for pk in customer.orders.values_list("id", flat=True)} == {
            first.data["id"], second.data["id"]
        }

    def test_same_email_at_two_shops_is_two_customers(self, client):
        store_a, _ = make_merchant_store()
        store_b, _ = make_merchant_store()

        make_order(store_a, email="buyer@example.test")
        make_order(store_b, email="buyer@example.test")

        assert Customer.objects.filter(email="buyer@example.test").count() == 2
        assert Customer.objects.get(store=store_a).order_count == 1
        assert Customer.objects.get(store=store_b).order_count == 1

    def test_paid_and_failed_orders_update_statistics(self):
        store, _ = make_merchant_store()
        pending = make_order(store, total="4000.00")
        failed = make_order(store, total="9000.00")

        customer = Customer.objects.get(store=store, email=pending.customer_email)
        assert customer.order_count == 2
        assert customer.total_spent == Decimal("0.00")

        pending.payment_status = Order.PaymentStatus.PAID
        pending.paid_at = pending.created_at
        pending.save(update_fields=["payment_status", "paid_at"])

        customer.refresh_from_db()
        assert customer.total_spent == Decimal("4000.00")
        assert customer.order_count == 2

        failed.payment_status = Order.PaymentStatus.FAILED
        failed.save(update_fields=["payment_status"])
        customer.refresh_from_db()
        assert customer.total_spent == Decimal("4000.00")
        assert customer.order_count == 2

    def test_deleting_an_order_recomputes_statistics(self):
        store, _ = make_merchant_store()
        paid = make_order(store, total="7500.00")
        paid.payment_status = Order.PaymentStatus.PAID
        paid.save(update_fields=["payment_status"])
        make_order(store, total="1000.00")

        customer = Customer.objects.get(store=store, email=paid.customer_email)
        assert customer.order_count == 2
        assert customer.total_spent == Decimal("7500.00")

        paid.delete()
        customer.refresh_from_db()
        assert customer.order_count == 1
        assert customer.total_spent == Decimal("0.00")

    def test_authenticated_shopper_checkout_attaches_the_user(self, client):
        store, _ = make_merchant_store()
        product = published_store_with_product(store)
        register = client.post(
            f"/api/v1/public/storefront/{store.slug}.localhost:3000/account/register/",
            {
                "full_name": "Ama Shopper",
                "email": "ama@example.test",
                "phone": "670000002",
                "password": "KoraaShop@2024!",
                "password_confirm": "KoraaShop@2024!",
            },
            format="json",
        )
        assert register.status_code == 201
        shopper = User.objects.get(email="ama@example.test")
        shopper_client = APIClient()
        shopper_client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {register.data['access']}"
        )

        response = shopper_client.post(
            f"/api/v1/public/storefront/{store.slug}.localhost:3000/orders/",
            checkout_payload(product, email="ama@example.test", name="Ama Shopper"),
            format="json",
        )

        assert response.status_code == 201
        customer = Customer.objects.get(store=store, user=shopper)
        assert customer.order_count == 1
        assert Order.objects.get(pk=response.data["id"]).customer_id == customer.id

    def test_authenticated_checkout_with_another_email_stays_guest(self, client):
        store, _ = make_merchant_store()
        product = published_store_with_product(store)
        register = client.post(
            f"/api/v1/public/storefront/{store.slug}.localhost:3000/account/register/",
            {
                "full_name": "Ama Shopper",
                "email": "ama@example.test",
                "phone": "",
                "password": "KoraaShop@2024!",
                "password_confirm": "KoraaShop@2024!",
            },
            format="json",
        )
        shopper = User.objects.get(email="ama@example.test")
        shopper_client = APIClient()
        shopper_client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {register.data['access']}"
        )

        response = shopper_client.post(
            f"/api/v1/public/storefront/{store.slug}.localhost:3000/orders/",
            checkout_payload(product, email="gift@example.test"),
            format="json",
        )

        assert response.status_code == 201
        gift_customer = Customer.objects.get(store=store, email="gift@example.test")
        ama_customer = Customer.objects.get(store=store, user=shopper)
        assert gift_customer.user_id is None
        assert ama_customer.order_count == 0
        assert Order.objects.get(pk=response.data["id"]).customer_id == gift_customer.id


# ── Shopper registration, login and order tracking ──────────────────────────


@pytest.mark.django_db
class TestShopperAccount:
    ACCOUNT_BASE = "/api/v1/public/storefront/{}/account"

    def register(self, client, store, *, email="ama@example.test", password="KoraaShop@2024!"):
        return client.post(
            self.ACCOUNT_BASE.format(f"{store.slug}.localhost:3000") + "/register/",
            {
                "full_name": "Ama Shopper",
                "email": email,
                "phone": "670000002",
                "city": "Yaoundé",
                "password": password,
                "password_confirm": password,
            },
            format="json",
        )

    def test_register_attaches_existing_guest_customer_by_email(self, client):
        store, _ = make_merchant_store()
        order = make_order(store, email="Buyer@Example.Test", total="6000.00")

        response = self.register(client, store, email="buyer@example.test")

        assert response.status_code == 201
        assert response.data["access"] and response.data["refresh"]
        shopper = User.objects.get(email="buyer@example.test")
        assert shopper.role == User.Role.SHOPPER
        customer = Customer.objects.get(store=store, user=shopper)
        assert customer.email == "buyer@example.test"
        assert customer.order_count == 1
        assert customer.total_spent == Decimal("0.00")
        order.refresh_from_db()
        assert order.customer_id == customer.id
        assert response.data["account"]["order_count"] == 1
        assert response.data["account"]["email"] == "buyer@example.test"

    def test_duplicate_registration_is_refused(self, client):
        store, _ = make_merchant_store()
        assert self.register(client, store).status_code == 201

        response = self.register(client, store)
        assert response.status_code == 400
        assert "already exists" in str(response.data["email"]).lower()

    def test_merchant_email_cannot_register_as_shopper(self, client):
        store, owner = make_merchant_store()
        response = self.register(client, store, email=owner.email)
        assert response.status_code == 400

    def test_weak_password_is_refused(self, client):
        store, _ = make_merchant_store()
        response = self.register(client, store, password="123")
        assert response.status_code == 400
        assert "password" in response.data

    def test_login_returns_tokens_and_me_resolves_customer(self, client):
        store, _ = make_merchant_store()
        make_order(store, email="buyer@example.test")
        self.register(client, store, email="buyer@example.test")

        login = client.post(
            self.ACCOUNT_BASE.format(f"{store.slug}.localhost:3000") + "/login/",
            {"email": "BUYER@example.test", "password": "KoraaShop@2024!"},
            format="json",
        )
        assert login.status_code == 200
        assert login.data["account"]["order_count"] == 1

        shopper_client = APIClient()
        shopper_client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {login.data['access']}"
        )
        me = shopper_client.get(
            self.ACCOUNT_BASE.format(f"{store.slug}.localhost:3000") + "/me/"
        )
        assert me.status_code == 200
        assert me.data["email"] == "buyer@example.test"
        assert me.data["order_count"] == 1

    def test_login_rejects_bad_password_and_merchant_accounts(self, client):
        store, owner = make_merchant_store()
        self.register(client, store)

        bad = client.post(
            self.ACCOUNT_BASE.format(f"{store.slug}.localhost:3000") + "/login/",
            {"email": "ama@example.test", "password": "wrong-password"},
            format="json",
        )
        assert bad.status_code == 401

        merchant = client.post(
            self.ACCOUNT_BASE.format(f"{store.slug}.localhost:3000") + "/login/",
            {"email": owner.email, "password": "Shop@2024!"},
            format="json",
        )
        assert merchant.status_code == 403

    def test_account_endpoints_require_shopper_auth(self, client):
        store, owner = make_merchant_store()
        base = self.ACCOUNT_BASE.format(f"{store.slug}.localhost:3000")

        assert client.get(base + "/me/").status_code == 401
        assert client.get(base + "/orders/").status_code == 401

        owner_client = auth_client(owner)
        assert owner_client.get(base + "/me/").status_code == 403
        assert owner_client.get(base + "/orders/").status_code == 403

    def test_shopper_sees_only_their_orders_at_that_store(self, client):
        store, _ = make_merchant_store()
        other_store, _ = make_merchant_store()
        mine = make_order(store, email="buyer@example.test", total="2500.00")
        theirs = make_order(store, email="someone@example.test", total="9900.00")
        elsewhere = make_order(other_store, email="buyer@example.test", total="100.00")

        register = self.register(client, store, email="buyer@example.test")
        shopper_client = APIClient()
        shopper_client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {register.data['access']}"
        )

        listing = shopper_client.get(
            self.ACCOUNT_BASE.format(f"{store.slug}.localhost:3000") + "/orders/"
        )
        assert listing.status_code == 200
        ids = [row["id"] for row in listing.data["results"]]
        assert ids == [str(mine.id)]
        assert str(theirs.id) not in ids
        assert str(elsewhere.id) not in ids

        own_detail = shopper_client.get(
            self.ACCOUNT_BASE.format(f"{store.slug}.localhost:3000")
            + f"/orders/{mine.id}/"
        )
        assert own_detail.status_code == 200
        assert own_detail.data["payment_status"] == "pending"
        assert own_detail.data["settled"] is False
        assert own_detail.data["total_amount"] == "2500.00"

        other_detail = shopper_client.get(
            self.ACCOUNT_BASE.format(f"{store.slug}.localhost:3000")
            + f"/orders/{theirs.id}/"
        )
        assert other_detail.status_code == 404

    def test_order_listing_reflects_payment_settlement(self, client):
        store, _ = make_merchant_store()
        order = make_order(store, email="buyer@example.test", total="4200.00")
        self.register(client, store, email="buyer@example.test")
        shopper = User.objects.get(email="buyer@example.test")
        shopper_client = auth_client(shopper)

        order.payment_status = Order.PaymentStatus.PAID
        order.settled_at = order.created_at
        order.paid_at = order.created_at
        order.save(update_fields=["payment_status", "settled_at", "paid_at"])

        res = shopper_client.get(
            self.ACCOUNT_BASE.format(f"{store.slug}.localhost:3000") + "/orders/"
        )
        assert res.status_code == 200
        row = res.data["results"][0]
        assert row["payment_status"] == "paid"
        assert row["settled"] is True
        assert row["paid_at"] is not None

        me = shopper_client.get(
            self.ACCOUNT_BASE.format(f"{store.slug}.localhost:3000") + "/me/"
        )
        assert me.data["total_spent"] == "4200.00"

    def test_login_at_a_second_store_creates_a_customer_row_there(self, client):
        store_a, _ = make_merchant_store()
        store_b, _ = make_merchant_store()
        self.register(client, store_a, email="buyer@example.test")

        login = client.post(
            self.ACCOUNT_BASE.format(f"{store_b.slug}.localhost:3000") + "/login/",
            {"email": "buyer@example.test", "password": "KoraaShop@2024!"},
            format="json",
        )
        assert login.status_code == 200
        shopper = User.objects.get(email="buyer@example.test")
        assert Customer.objects.filter(user=shopper).count() == 2
        first = Customer.objects.get(store=store_a, user=shopper)
        second = Customer.objects.get(store=store_b, user=shopper)
        assert first.id != second.id

    def test_token_for_one_store_cannot_read_another_stores_account(self, client):
        store_a, _ = make_merchant_store()
        store_b, _ = make_merchant_store()
        register = self.register(client, store_a, email="buyer@example.test")
        shopper_client = APIClient()
        shopper_client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {register.data['access']}"
        )

        res = shopper_client.get(
            self.ACCOUNT_BASE.format(f"{store_b.slug}.localhost:3000") + "/me/"
        )
        assert res.status_code == 404
        orders = shopper_client.get(
            self.ACCOUNT_BASE.format(f"{store_b.slug}.localhost:3000") + "/orders/"
        )
        assert orders.status_code == 404


# ── Merchant customer book ───────────────────────────────────────────────────


@pytest.mark.django_db
class TestMerchantCustomers:
    def test_list_is_scoped_and_searchable(self):
        store_a, owner_a = make_merchant_store()
        store_b, owner_b = make_merchant_store()
        make_order(store_a, email="ama@example.test", customer_name="Ama Mensah")
        make_order(store_a, email="bob@example.test", customer_name="Bob Eto")
        make_order(store_b, email="carla@example.test", customer_name="Carla Ng")

        client_a = auth_client(owner_a)
        res = client_a.get("/api/v1/customers/")
        assert res.status_code == 200
        assert res.data["count"] == 2
        emails = {row["email"] for row in res.data["results"]}
        assert emails == {"ama@example.test", "bob@example.test"}
        assert all(row["store_name"] == store_a.name for row in res.data["results"])
        assert all("order_count" in row and "total_spent" in row for row in res.data["results"])

        search = client_a.get("/api/v1/customers/?search=ama")
        assert [r["email"] for r in search.data["results"]] == ["ama@example.test"]

        store_filter = client_a.get(f"/api/v1/customers/?store={store_b.id}")
        assert store_filter.data["count"] == 0

        client_b = auth_client(owner_b)
        res_b = client_b.get("/api/v1/customers/")
        assert [r["email"] for r in res_b.data["results"]] == ["carla@example.test"]

        anonymous = APIClient()
        assert anonymous.get("/api/v1/customers/").status_code == 401

    def test_detail_includes_recent_orders_and_respects_scope(self):
        store_a, owner_a = make_merchant_store()
        store_b, owner_b = make_merchant_store()
        order = make_order(store_a, email="ama@example.test", total="5500.00")
        customer = Customer.objects.get(store=store_a, email="ama@example.test")

        owner_client = auth_client(owner_a)
        res = owner_client.get(f"/api/v1/customers/{customer.id}/")
        assert res.status_code == 200
        assert res.data["order_count"] == 1
        assert res.data["total_spent"] == "0.00"
        assert len(res.data["recent_orders"]) == 1
        assert res.data["recent_orders"][0]["id"] == str(order.id)
        assert res.data["recent_orders"][0]["total_amount"] == "5500.00"

        other_client = auth_client(owner_b)
        assert other_client.get(f"/api/v1/customers/{customer.id}/").status_code == 404

    def test_customer_filter_and_account_state(self):
        store, owner = make_merchant_store()
        make_order(store, email="guest@example.test")
        make_order(store, email="member@example.test")
        member_user = User.objects.create_user(
            email="member@example.test",
            password="KoraaShop@2024!",
            role=User.Role.SHOPPER,
        )
        member = Customer.objects.get(store=store, email="member@example.test")
        member.user = member_user
        member.save(update_fields=["user"])

        client = auth_client(owner)
        guests = client.get("/api/v1/customers/?has_account=false")
        assert [r["email"] for r in guests.data["results"]] == ["guest@example.test"]
        members = client.get("/api/v1/customers/?has_account=true")
        assert [r["email"] for r in members.data["results"]] == ["member@example.test"]
        assert members.data["results"][0]["has_account"] is True

        member_order = Order.objects.get(customer=member)
        filtered = client.get(f"/api/v1/orders/?customer={member.id}")
        assert filtered.status_code == 200
        assert [r["id"] for r in filtered.data["results"]] == [str(member_order.id)]

    def test_customer_list_orders_by_total_spent(self):
        store, owner = make_merchant_store()
        low = make_order(store, email="low@example.test", total="1000.00")
        high = make_order(store, email="high@example.test", total="9000.00")
        for order in (low, high):
            order.payment_status = Order.PaymentStatus.PAID
            order.save(update_fields=["payment_status"])

        client = auth_client(owner)
        res = client.get("/api/v1/customers/?ordering=-total_spent")
        assert [r["email"] for r in res.data["results"][:2]] == [
            "high@example.test",
            "low@example.test",
        ]
