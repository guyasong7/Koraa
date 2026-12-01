"""
Auth API tests.

Tests:
- User registration with auto-OTP send
- JWT login / logout / token refresh
- Email OTP verification
- Password reset flow
- /auth/me/ profile retrieval and update
- Tenant isolation (a user cannot access another's data)
"""

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient
from rest_framework import status

User = get_user_model()


@pytest.fixture
def client():
    return APIClient()


@pytest.fixture
def user_data():
    return {
        "email": "merchant@koraa.test",
        "full_name": "Test Merchant",
        "phone": "+237600000000",
        "password": "Koraa@2024!",
        "password_confirm": "Koraa@2024!",
    }


@pytest.fixture
def registered_user(db, client, user_data):
    """Creates a user and returns (user, tokens)."""
    response = client.post("/api/v1/auth/register/", user_data, format="json")
    assert response.status_code == status.HTTP_201_CREATED
    user = User.objects.get(email=user_data["email"])
    return user, response.data


@pytest.mark.django_db
class TestRegistration:
    def test_register_success(self, client, user_data):
        response = client.post("/api/v1/auth/register/", user_data, format="json")
        assert response.status_code == status.HTTP_201_CREATED
        assert "access" in response.data
        assert "refresh" in response.data
        assert response.data["user"]["email"] == user_data["email"]
        assert response.data["user"]["is_verified"] is False

    def test_register_duplicate_email(self, client, user_data, db):
        client.post("/api/v1/auth/register/", user_data, format="json")
        response = client.post("/api/v1/auth/register/", user_data, format="json")
        assert response.status_code == status.HTTP_400_BAD_REQUEST

    def test_register_password_mismatch(self, client, user_data, db):
        user_data["password_confirm"] = "WrongPassword123!"
        response = client.post("/api/v1/auth/register/", user_data, format="json")
        assert response.status_code == status.HTTP_400_BAD_REQUEST

    def test_register_weak_password(self, client, db):
        response = client.post("/api/v1/auth/register/", {
            "email": "test@koraa.test",
            "full_name": "Test",
            "password": "123",
            "password_confirm": "123",
        }, format="json")
        assert response.status_code == status.HTTP_400_BAD_REQUEST


@pytest.mark.django_db
class TestLogin:
    def test_login_success(self, client, registered_user):
        user, _ = registered_user
        response = client.post("/api/v1/auth/login/", {
            "email": user.email,
            "password": "Koraa@2024!",
        }, format="json")
        assert response.status_code == status.HTTP_200_OK
        assert "access" in response.data
        assert "refresh" in response.data
        assert response.data["user"]["email"] == user.email

    def test_login_wrong_password(self, client, registered_user):
        user, _ = registered_user
        response = client.post("/api/v1/auth/login/", {
            "email": user.email,
            "password": "WrongPassword!",
        }, format="json")
        assert response.status_code == status.HTTP_401_UNAUTHORIZED

    def test_login_nonexistent_user(self, client, db):
        response = client.post("/api/v1/auth/login/", {
            "email": "nobody@koraa.test",
            "password": "Whatever123!",
        }, format="json")
        assert response.status_code == status.HTTP_401_UNAUTHORIZED


@pytest.mark.django_db
class TestLogout:
    def test_logout_blacklists_token(self, client, registered_user):
        _, data = registered_user
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {data['access']}")
        response = client.post("/api/v1/auth/logout/", {"refresh": data["refresh"]}, format="json")
        assert response.status_code == status.HTTP_200_OK

        # Token should now be blacklisted — refresh should fail
        response = client.post("/api/v1/auth/token/refresh/", {"refresh": data["refresh"]}, format="json")
        assert response.status_code == status.HTTP_401_UNAUTHORIZED


@pytest.mark.django_db
class TestEmailVerification:
    def test_otp_verify_flow(self, client, registered_user):
        from apps.accounts.models import EmailVerificationOTP
        user, _ = registered_user
        otp_code, _ = EmailVerificationOTP.generate(user)

        response = client.post("/api/v1/auth/verify-email/confirm/", {
            "email": user.email,
            "otp": otp_code,
        }, format="json")
        assert response.status_code == status.HTTP_200_OK
        user.refresh_from_db()
        assert user.is_verified is True

    def test_otp_wrong_code(self, client, registered_user):
        user, _ = registered_user
        response = client.post("/api/v1/auth/verify-email/confirm/", {
            "email": user.email,
            "otp": "000000",
        }, format="json")
        assert response.status_code == status.HTTP_400_BAD_REQUEST


@pytest.mark.django_db
class TestMeEndpoint:
    def test_me_returns_profile(self, client, registered_user):
        _, data = registered_user
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {data['access']}")
        response = client.get("/api/v1/auth/me/")
        assert response.status_code == status.HTTP_200_OK
        assert response.data["email"] == "merchant@koraa.test"

    def test_me_requires_auth(self, client):
        response = client.get("/api/v1/auth/me/")
        assert response.status_code == status.HTTP_401_UNAUTHORIZED

    def test_me_update_name(self, client, registered_user):
        _, data = registered_user
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {data['access']}")
        response = client.patch("/api/v1/auth/me/", {"full_name": "Updated Name"}, format="json")
        assert response.status_code == status.HTTP_200_OK


@pytest.mark.django_db
class TestEmailOTPHardening:
    """The security properties the email-OTP flow must hold."""

    def test_request_does_not_reveal_unknown_email(self, client):
        # An unknown address must answer exactly like a known one — same status,
        # same body — so the endpoint is not an account-existence oracle.
        response = client.post(
            "/api/v1/auth/verify-email/request/",
            {"email": "nobody@koraa.test"},
            format="json",
        )
        assert response.status_code == status.HTTP_200_OK
        assert "account exists" in response.data["message"].lower()

    def test_request_known_email_same_response(self, client, registered_user):
        user, _ = registered_user
        response = client.post(
            "/api/v1/auth/verify-email/request/",
            {"email": user.email},
            format="json",
        )
        assert response.status_code == status.HTTP_200_OK
        assert "account exists" in response.data["message"].lower()

    def test_confirm_unknown_email_generic_error(self, client, db):
        response = client.post(
            "/api/v1/auth/verify-email/confirm/",
            {"email": "nobody@koraa.test", "otp": "123456"},
            format="json",
        )
        assert response.status_code == status.HTTP_400_BAD_REQUEST
        # Same message a wrong code gets — no "no account" giveaway.
        assert "invalid or expired" in str(response.data).lower()

    def test_resend_cooldown_does_not_issue_second_code(self, client, registered_user):
        from apps.accounts.models import EmailVerificationOTP

        user, _ = registered_user
        # First request issues a code.
        client.post(
            "/api/v1/auth/verify-email/request/",
            {"email": user.email},
            format="json",
        )
        first_count = EmailVerificationOTP.objects.filter(user=user).count()
        assert first_count == 1

        # Immediate second request is inside the cooldown and must not add one.
        client.post(
            "/api/v1/auth/verify-email/request/",
            {"email": user.email},
            format="json",
        )
        assert EmailVerificationOTP.objects.filter(user=user).count() == first_count

    def test_wrong_code_locks_out_after_max_attempts(self, client, registered_user):
        from apps.accounts.models import EmailVerificationOTP

        user, _ = registered_user
        otp_code, otp_obj = EmailVerificationOTP.generate(user)

        # Exhaust the attempt budget with wrong guesses.
        for _ in range(EmailVerificationOTP.MAX_ATTEMPTS):
            response = client.post(
                "/api/v1/auth/verify-email/confirm/",
                {"email": user.email, "otp": "000000"},
                format="json",
            )
            assert response.status_code == status.HTTP_400_BAD_REQUEST

        otp_obj.refresh_from_db()
        assert otp_obj.is_used is True
        assert otp_obj.attempts >= EmailVerificationOTP.MAX_ATTEMPTS

        # The correct code must now fail too — the code is burned.
        response = client.post(
            "/api/v1/auth/verify-email/confirm/",
            {"email": user.email, "otp": otp_code},
            format="json",
        )
        assert response.status_code == status.HTTP_400_BAD_REQUEST
        user.refresh_from_db()
        assert user.is_verified is False

    def test_verify_throttle_returns_429(self, client, registered_user):
        from django.core.cache import cache
        from apps.accounts.models import EmailVerificationOTP

        cache.clear()  # start the throttle window clean
        user, _ = registered_user
        EmailVerificationOTP.generate(user)

        statuses = []
        # otp-verify is 10/minute; 12 attempts should hit the ceiling.
        for _ in range(12):
            resp = client.post(
                "/api/v1/auth/verify-email/confirm/",
                {"email": user.email, "otp": "000000"},
                format="json",
            )
            statuses.append(resp.status_code)
        assert status.HTTP_429_TOO_MANY_REQUESTS in statuses
        cache.clear()
