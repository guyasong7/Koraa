"""Idswyft hosted identity verification tests.

Covers the Idswyft v2 client (initialize + status), response mapping onto
MerchantIdentity (status, OCR, face match, warnings), the start-verification
endpoint, and status polling on GET /merchants/identity/.

All Idswyft HTTP calls are mocked through ``requests.request`` — these tests
never touch the real verification service.
"""
import uuid
from urllib.parse import parse_qs, urlparse

import pytest
import requests
from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APIClient

from apps.merchants import idswyft
from apps.merchants.models import Merchant, MerchantIdentity

User = get_user_model()

VERIFY_URL = "/api/v1/merchants/identity/verify/"
IDENTITY_URL = "/api/v1/merchants/identity/"


class DummyResponse:
    def __init__(self, status_code=200, payload=None, text=""):
        self.status_code = status_code
        self._payload = payload
        self.text = text

    def json(self):
        if isinstance(self._payload, Exception):
            raise self._payload
        return self._payload


class RequestsRecorder:
    """Stub for ``requests.request`` returning queued responses."""

    def __init__(self, *responses):
        self.responses = list(responses)
        self.calls = []

    def __call__(self, method, url, **kwargs):
        self.calls.append({"method": method, "url": url, **kwargs})
        response = self.responses.pop(0) if self.responses else DummyResponse(200, {})
        if isinstance(response, Exception):
            raise response
        return response


@pytest.fixture
def idswyft_settings(settings):
    settings.IDSWYFT_API_KEY = "ik_test_key"
    settings.IDSWYFT_API_URL = "https://verify.koraa.cm/api"
    settings.IDSWYFT_TIMEOUT = 5
    settings.IDSWYFT_VERIFICATION_MODE = "full"
    settings.KORAA_DASHBOARD_URL = "https://koraa.cm"
    return settings


@pytest.fixture
def merchant_identity(db):
    user = User.objects.create_user(
        email="verify@koraa.test",
        full_name="Guy Asong",
        password="Koraa@2024!",
    )
    merchant = Merchant.objects.create(user=user, business_name="Asong Shop")
    identity = MerchantIdentity.objects.create(merchant=merchant)
    return identity


@pytest.fixture
def auth_client(merchant_identity):
    client = APIClient()
    client.force_authenticate(user=merchant_identity.merchant.user)
    return client


def _init_payload(verification_id=None, verification_url=None):
    return {
        "success": True,
        "verification_id": verification_id or str(uuid.uuid4()),
        "session_token": "a" * 64,
        "verification_url": verification_url
        or "https://verify.koraa.cm/user-verification?session=abc123",
        "status": "AWAITING_FRONT",
        "current_step": 1,
        "total_steps": 5,
        "verification_mode": "full",
    }


def _status_payload(**overrides):
    payload = {
        "success": True,
        "status": "AWAITING_FRONT",
        "final_result": None,
        "ocr_data": None,
        "cross_validation_results": None,
        "face_match_results": None,
        "liveness_results": None,
        "rejection_reason": None,
        "rejection_detail": None,
        "manual_review_reason": None,
        "failure_reason": None,
    }
    payload.update(overrides)
    return payload


# ── Idswyft client ───────────────────────────────────────────────────────────


class TestInitializeVerification:
    def test_posts_expected_payload_and_merges_redirect_params(
        self, idswyft_settings, monkeypatch
    ):
        recorder = RequestsRecorder(DummyResponse(201, _init_payload()))
        monkeypatch.setattr(requests, "request", recorder)

        result = idswyft.initialize_verification(
            user_id="11111111-1111-1111-1111-111111111111",
            verification_mode="full",
            redirect_url="https://koraa.cm/dashboard/verify",
        )

        assert len(recorder.calls) == 1
        call = recorder.calls[0]
        assert call["method"] == "POST"
        assert call["url"] == "https://verify.koraa.cm/api/v2/verify/initialize"
        assert call["headers"]["X-API-Key"] == "ik_test_key"
        assert call["json"] == {
            "user_id": "11111111-1111-1111-1111-111111111111",
            "verification_mode": "full",
        }
        assert call["timeout"] == 5

        assert result["success"] is True
        assert result["status"] == "AWAITING_FRONT"
        assert result["current_step"] == 1
        assert result["total_steps"] == 5
        assert uuid.UUID(result["verification_id"])

        parsed = urlparse(result["verification_url"])
        query = parse_qs(parsed.query)
        assert parsed.path == "/user-verification"
        assert query["session"] == ["abc123"]
        assert query["redirect_url"] == ["https://koraa.cm/dashboard/verify"]
        assert query["theme"] == ["light"]

    def test_custom_mode_is_forwarded(self, idswyft_settings, monkeypatch):
        recorder = RequestsRecorder(DummyResponse(201, _init_payload()))
        monkeypatch.setattr(requests, "request", recorder)

        idswyft.initialize_verification(
            user_id=str(uuid.uuid4()), verification_mode="document_only"
        )

        assert recorder.calls[0]["json"]["verification_mode"] == "document_only"
        query = parse_qs(urlparse(recorder.calls[0]["url"]).query)
        assert query == {}

    def test_missing_api_key_raises_configuration_error(
        self, idswyft_settings, monkeypatch
    ):
        idswyft_settings.IDSWYFT_API_KEY = ""
        recorder = RequestsRecorder()
        monkeypatch.setattr(requests, "request", recorder)

        with pytest.raises(idswyft.IdswyftConfigurationError):
            idswyft.initialize_verification(user_id=str(uuid.uuid4()))
        assert recorder.calls == []

    def test_invalid_mode_raises_configuration_error(
        self, idswyft_settings, monkeypatch
    ):
        recorder = RequestsRecorder()
        monkeypatch.setattr(requests, "request", recorder)

        with pytest.raises(idswyft.IdswyftConfigurationError):
            idswyft.initialize_verification(
                user_id=str(uuid.uuid4()), verification_mode="bogus"
            )
        assert recorder.calls == []

    def test_http_error_raises_api_error(self, idswyft_settings, monkeypatch):
        recorder = RequestsRecorder(
            DummyResponse(401, {"error": "Invalid API key", "message": "Invalid API key"})
        )
        monkeypatch.setattr(requests, "request", recorder)

        with pytest.raises(idswyft.IdswyftAPIError):
            idswyft.initialize_verification(user_id=str(uuid.uuid4()))

    def test_network_error_raises_api_error(self, idswyft_settings, monkeypatch):
        recorder = RequestsRecorder(requests.ConnectionError("boom"))
        monkeypatch.setattr(requests, "request", recorder)

        with pytest.raises(idswyft.IdswyftAPIError):
            idswyft.initialize_verification(user_id=str(uuid.uuid4()))

    def test_non_json_error_body_still_raises_api_error(
        self, idswyft_settings, monkeypatch
    ):
        recorder = RequestsRecorder(
            DummyResponse(502, ValueError("not json"), text="<html>Bad gateway</html>")
        )
        monkeypatch.setattr(requests, "request", recorder)

        with pytest.raises(idswyft.IdswyftAPIError):
            idswyft.initialize_verification(user_id=str(uuid.uuid4()))

    def test_incomplete_response_raises_api_error(
        self, idswyft_settings, monkeypatch
    ):
        recorder = RequestsRecorder(DummyResponse(201, {"success": True}))
        monkeypatch.setattr(requests, "request", recorder)

        with pytest.raises(idswyft.IdswyftAPIError):
            idswyft.initialize_verification(user_id=str(uuid.uuid4()))

    def test_non_uuid_verification_id_raises_api_error(
        self, idswyft_settings, monkeypatch
    ):
        recorder = RequestsRecorder(
            DummyResponse(201, _init_payload(verification_id="not-a-uuid"))
        )
        monkeypatch.setattr(requests, "request", recorder)

        with pytest.raises(idswyft.IdswyftAPIError):
            idswyft.initialize_verification(user_id=str(uuid.uuid4()))


class TestGetVerificationStatus:
    def test_gets_status_with_api_key(self, idswyft_settings, monkeypatch):
        vid = str(uuid.uuid4())
        recorder = RequestsRecorder(
            DummyResponse(200, _status_payload(status="AWAITING_LIVE"))
        )
        monkeypatch.setattr(requests, "request", recorder)

        data = idswyft.get_verification_status(vid)

        assert data["status"] == "AWAITING_LIVE"
        call = recorder.calls[0]
        assert call["method"] == "GET"
        assert call["url"] == f"https://verify.koraa.cm/api/v2/verify/{vid}/status"
        assert call["headers"]["X-API-Key"] == "ik_test_key"


# ── Status mapping ───────────────────────────────────────────────────────────


@pytest.mark.django_db
class TestApplyStatus:
    def test_verified_maps_ocr_face_match_and_approves(self, merchant_identity):
        identity = merchant_identity
        data = _status_payload(
            status="COMPLETE",
            final_result="verified",
            ocr_data={
                "full_name": "Guy Asong",
                "document_number": "AB123456",
                "detected_document_type": "passport",
            },
            face_match_results={"passed": True, "similarity_score": 0.91},
        )

        changed = idswyft.apply_status(identity, data)

        assert changed is True
        identity.refresh_from_db()
        assert identity.verification_status == "Approved"
        assert identity.id_document_verified is True
        assert identity.first_name == "Guy"
        assert identity.last_name == "Asong"
        assert identity.document_number == "AB123456"
        assert identity.document_type == "Passport"
        assert identity.face_match_status == "Match"
        assert identity.face_match_score == 91.0
        assert identity.warnings == []
        identity.merchant.refresh_from_db()
        assert identity.merchant.is_verified is True

        # A second identical sync reports no change.
        assert idswyft.apply_status(identity, data) is False

    def test_verified_with_id_number_and_national_id(self, merchant_identity):
        data = _status_payload(
            status="COMPLETE",
            final_result="verified",
            ocr_data={
                "first_name": "Marie",
                "last_name": "Ngo",
                "id_number": "CNI-9988",
                "detected_document_type": "national_id",
            },
            face_match_results={"passed": True, "similarity_score": 0.8},
        )

        idswyft.apply_status(merchant_identity, data)
        merchant_identity.refresh_from_db()

        assert merchant_identity.first_name == "Marie"
        assert merchant_identity.last_name == "Ngo"
        assert merchant_identity.document_number == "CNI-9988"
        assert merchant_identity.document_type == "National ID"
        assert merchant_identity.face_match_status == "Match"
        assert merchant_identity.face_match_score == 80.0

    def test_failed_is_accepted_for_manual_review_with_reason_warning(
        self, merchant_identity
    ):
        data = _status_payload(
            status="HARD_REJECTED",
            final_result="failed",
            rejection_reason="LIVENESS_FAILED",
            rejection_detail="Liveness check did not pass.",
        )

        idswyft.apply_status(merchant_identity, data)
        merchant_identity.refresh_from_db()

        assert merchant_identity.verification_status == "In Review"
        assert merchant_identity.id_document_verified is False
        assert merchant_identity.warnings
        warning = merchant_identity.warnings[0]
        assert warning["short_description"] == "Liveness check failed"
        assert warning["long_description"] == (
            "We could not confirm that you are a real person. Please retry "
            "the live capture in good lighting."
        )
        assert warning["message"] == warning["long_description"]
        assert warning["log_type"] == "warning"
        assert "Liveness check did not pass." not in str(merchant_identity.warnings)

    def test_hard_rejected_without_final_result_maps_to_manual_review(
        self, merchant_identity
    ):
        idswyft.apply_status(
            merchant_identity,
            _status_payload(
                status="HARD_REJECTED",
                final_result=None,
                failure_reason="Document could not be verified",
            ),
        )
        merchant_identity.refresh_from_db()

        assert merchant_identity.verification_status == "In Review"
        assert merchant_identity.warnings

    def test_failed_without_details_gets_generic_warning(self, merchant_identity):
        idswyft.apply_status(
            merchant_identity,
            _status_payload(status="HARD_REJECTED", final_result="failed"),
        )
        merchant_identity.refresh_from_db()

        assert merchant_identity.verification_status == "In Review"
        assert merchant_identity.warnings
        assert merchant_identity.warnings[0]["short_description"] == "Verification failed"

    def test_manual_review_maps_to_in_review(self, merchant_identity):
        idswyft.apply_status(
            merchant_identity,
            _status_payload(
                status="COMPLETE",
                final_result="manual_review",
                manual_review_reason="Name mismatch needs a human check.",
            ),
        )
        merchant_identity.refresh_from_db()

        assert merchant_identity.verification_status == "In Review"
        warning = merchant_identity.warnings[0]
        assert warning["short_description"] == "Manual review"
        assert warning["long_description"] == (
            "Your verification needs a quick manual check. We'll notify you "
            "once it's complete."
        )
        assert warning["message"] == warning["long_description"]
        assert warning["log_type"] == "information"
        assert "Name mismatch needs a human check." not in str(merchant_identity.warnings)

    @pytest.mark.parametrize(
        "raw_status",
        ["AWAITING_FRONT", "AWAITING_BACK", "CROSS_VALIDATING", "AWAITING_LIVE", "FACE_MATCHING"],
    )
    def test_in_progress_states_map_to_in_progress(
        self, merchant_identity, raw_status
    ):
        changed = idswyft.apply_status(
            merchant_identity,
            _status_payload(status=raw_status, final_result=None),
        )
        merchant_identity.refresh_from_db()

        assert merchant_identity.verification_status == "In Progress"
        assert changed is True

    def test_face_match_failed_and_liveness_warnings(self, merchant_identity):
        idswyft.apply_status(
            merchant_identity,
            _status_payload(
                status="AWAITING_LIVE",
                face_match_results={"passed": False, "similarity_score": 0.42},
                liveness_results={"liveness_passed": False},
                cross_validation_results={"verdict": "REJECT"},
            ),
        )
        merchant_identity.refresh_from_db()

        titles = [w["short_description"] for w in merchant_identity.warnings]
        assert "Face match failed" in titles
        assert "Liveness check failed" in titles
        assert "Document check failed" in titles
        assert merchant_identity.face_match_status == "No Match"
        assert merchant_identity.face_match_score == 42.0

    def test_skipped_face_match_and_review_mapping(self, merchant_identity):
        idswyft.apply_status(
            merchant_identity,
            _status_payload(
                status="AWAITING_LIVE",
                face_match_results={"passed": False, "skipped_reason": "passport flow"},
                cross_validation_results={"verdict": "REVIEW"},
            ),
        )
        merchant_identity.refresh_from_db()

        assert merchant_identity.face_match_status == "Skipped"
        assert merchant_identity.face_match_score is None
        titles = [w["short_description"] for w in merchant_identity.warnings]
        assert "Face match skipped" in titles
        assert "Document review" in titles
        assert all(w["log_type"] == "information" for w in merchant_identity.warnings)

    def test_percentage_score_is_not_rescaled(self, merchant_identity):
        idswyft.apply_status(
            merchant_identity,
            _status_payload(face_match_results={"passed": True, "similarity_score": 87.5}),
        )
        merchant_identity.refresh_from_db()

        assert merchant_identity.face_match_score == 87.5
        assert merchant_identity.face_match_status == "Match"


# ── Start verification API ───────────────────────────────────────────────────


@pytest.mark.django_db
class TestStartVerificationView:
    def test_starts_hosted_session(
        self, idswyft_settings, auth_client, merchant_identity, monkeypatch
    ):
        vid = str(uuid.uuid4())
        recorder = RequestsRecorder(
            DummyResponse(201, _init_payload(verification_id=vid))
        )
        monkeypatch.setattr(requests, "request", recorder)

        response = auth_client.post(
            VERIFY_URL, {"verification_mode": "document_only"}, format="json"
        )

        assert response.status_code == status.HTTP_200_OK
        body = response.data
        assert body["success"] is True
        assert body["verification_id"] == vid
        assert body["verification_status"] == "In Progress"
        assert "verify.koraa.cm/user-verification" in body["verification_url"]

        query = parse_qs(urlparse(body["verification_url"]).query)
        assert query["redirect_url"] == ["https://koraa.cm/dashboard/verify"]
        assert query["theme"] == ["light"]

        call = recorder.calls[0]
        assert call["json"] == {
            "user_id": str(merchant_identity.merchant.user_id),
            "verification_mode": "document_only",
        }

        merchant_identity.refresh_from_db()
        assert str(merchant_identity.idswyft_verification_id) == vid
        assert merchant_identity.verification_status == "In Progress"

    def test_defaults_mode_from_settings(
        self, idswyft_settings, auth_client, merchant_identity, monkeypatch
    ):
        idswyft_settings.IDSWYFT_VERIFICATION_MODE = "identity"
        recorder = RequestsRecorder(DummyResponse(201, _init_payload()))
        monkeypatch.setattr(requests, "request", recorder)

        response = auth_client.post(VERIFY_URL, {}, format="json")

        assert response.status_code == status.HTTP_200_OK
        assert recorder.calls[0]["json"]["verification_mode"] == "identity"

    def test_rejects_invalid_mode(self, idswyft_settings, auth_client, monkeypatch):
        recorder = RequestsRecorder()
        monkeypatch.setattr(requests, "request", recorder)

        response = auth_client.post(
            VERIFY_URL, {"verification_mode": "bogus"}, format="json"
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert recorder.calls == []

    def test_rejects_already_approved_identity(
        self, idswyft_settings, auth_client, merchant_identity, monkeypatch
    ):
        merchant_identity.verification_status = "Approved"
        merchant_identity.save()
        recorder = RequestsRecorder()
        monkeypatch.setattr(requests, "request", recorder)

        response = auth_client.post(VERIFY_URL, {}, format="json")

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert recorder.calls == []

    def test_missing_api_key_returns_503(
        self, idswyft_settings, auth_client, merchant_identity, monkeypatch
    ):
        idswyft_settings.IDSWYFT_API_KEY = ""
        recorder = RequestsRecorder()
        monkeypatch.setattr(requests, "request", recorder)

        response = auth_client.post(VERIFY_URL, {}, format="json")

        assert response.status_code == status.HTTP_503_SERVICE_UNAVAILABLE
        assert "error" in response.data
        assert recorder.calls == []

    def test_provider_failure_returns_502(
        self, idswyft_settings, auth_client, merchant_identity, monkeypatch
    ):
        recorder = RequestsRecorder(DummyResponse(500, {"error": "provider down"}))
        monkeypatch.setattr(requests, "request", recorder)

        response = auth_client.post(VERIFY_URL, {}, format="json")

        assert response.status_code == status.HTTP_502_BAD_GATEWAY
        assert "error" in response.data
        merchant_identity.refresh_from_db()
        assert merchant_identity.idswyft_verification_id is None

    def test_user_without_merchant_gets_404(self, idswyft_settings, db):
        user = User.objects.create_user(
            email="nomerchant@koraa.test",
            full_name="No Merchant",
            password="Koraa@2024!",
        )
        client = APIClient()
        client.force_authenticate(user=user)

        response = client.post(VERIFY_URL, {}, format="json")

        assert response.status_code == status.HTTP_404_NOT_FOUND

    def test_anonymous_user_is_rejected(self, idswyft_settings, db):
        response = APIClient().post(VERIFY_URL, {}, format="json")
        assert response.status_code in (
            status.HTTP_401_UNAUTHORIZED,
            status.HTTP_403_FORBIDDEN,
        )


# ── Status polling on identity GET ───────────────────────────────────────────


@pytest.mark.django_db
class TestIdentityPolling:
    def _start_identity(self, identity):
        identity.idswyft_verification_id = uuid.uuid4()
        identity.verification_status = "In Progress"
        identity.save(update_fields=["idswyft_verification_id", "verification_status"])
        return identity

    def test_get_polls_idswyft_and_applies_verified_result(
        self, idswyft_settings, auth_client, merchant_identity, monkeypatch,
        mailoutbox,
    ):
        identity = self._start_identity(merchant_identity)
        recorder = RequestsRecorder(
            DummyResponse(
                200,
                _status_payload(
                    status="COMPLETE",
                    final_result="verified",
                    ocr_data={
                        "full_name": "Guy Asong",
                        "document_number": "AB123",
                        "detected_document_type": "passport",
                    },
                    face_match_results={"passed": True, "similarity_score": 0.95},
                ),
            )
        )
        monkeypatch.setattr(requests, "request", recorder)

        response = auth_client.get(IDENTITY_URL)

        assert response.status_code == status.HTTP_200_OK
        assert response.data["verification_status"] == "Approved"
        assert response.data["id_document_verified"] is True
        assert response.data["idswyft_verification_id"] == str(
            identity.idswyft_verification_id
        )
        assert response.data["document_number"] == "AB123"
        assert response.data["face_match_status"] == "Match"
        assert response.data["face_match_score"] == 95.0

        call = recorder.calls[0]
        assert call["method"] == "GET"
        assert call["url"].endswith(f"/v2/verify/{identity.idswyft_verification_id}/status")

        assert len(mailoutbox) == 2
        admin_mail = [m for m in mailoutbox if m.to == ["guyasong2@gmail.com"]]
        user_mail = [m for m in mailoutbox if m.to == [identity.merchant.user.email]]
        assert len(admin_mail) == 1
        assert "Approved" in admin_mail[0].body
        assert len(user_mail) == 1
        assert "approved" in user_mail[0].subject.lower()

        # Once terminal, GET no longer polls Idswyft.
        recorder.responses.append(DummyResponse(200, _status_payload()))
        response = auth_client.get(IDENTITY_URL)
        assert response.status_code == status.HTTP_200_OK
        assert len(recorder.calls) == 1

    def test_get_returns_in_progress_while_awaiting_capture(
        self, idswyft_settings, auth_client, merchant_identity, monkeypatch,
        mailoutbox,
    ):
        self._start_identity(merchant_identity)
        recorder = RequestsRecorder(
            DummyResponse(200, _status_payload(status="AWAITING_LIVE"))
        )
        monkeypatch.setattr(requests, "request", recorder)

        response = auth_client.get(IDENTITY_URL)

        assert response.status_code == status.HTTP_200_OK
        assert response.data["verification_status"] == "In Progress"
        assert mailoutbox == []

    def test_poll_failure_does_not_break_identity_get(
        self, idswyft_settings, auth_client, merchant_identity, monkeypatch
    ):
        self._start_identity(merchant_identity)
        recorder = RequestsRecorder(DummyResponse(503, {"error": "unavailable"}))
        monkeypatch.setattr(requests, "request", recorder)

        response = auth_client.get(IDENTITY_URL)

        assert response.status_code == status.HTTP_200_OK
        assert response.data["verification_status"] == "In Progress"
        merchant_identity.refresh_from_db()
        assert merchant_identity.verification_status == "In Progress"

    def test_get_does_not_poll_without_verification_id(
        self, idswyft_settings, auth_client, merchant_identity, monkeypatch
    ):
        recorder = RequestsRecorder()
        monkeypatch.setattr(requests, "request", recorder)

        response = auth_client.get(IDENTITY_URL)

        assert response.status_code == status.HTTP_200_OK
        assert recorder.calls == []

    def test_manual_review_triggers_email_once(
        self, idswyft_settings, auth_client, merchant_identity, monkeypatch,
        mailoutbox,
    ):
        self._start_identity(merchant_identity)
        manual = DummyResponse(
            200,
            _status_payload(
                status="COMPLETE",
                final_result="manual_review",
                manual_review_reason="Needs review",
            ),
        )
        recorder = RequestsRecorder(manual, DummyResponse(200, manual._payload))
        monkeypatch.setattr(requests, "request", recorder)

        response = auth_client.get(IDENTITY_URL)
        assert response.data["verification_status"] == "In Review"
        assert len(mailoutbox) == 1
        assert "In Review" in mailoutbox[0].body

        # Still active: polling continues, but no duplicate email.
        response = auth_client.get(IDENTITY_URL)
        assert response.data["verification_status"] == "In Review"
        assert len(mailoutbox) == 1
