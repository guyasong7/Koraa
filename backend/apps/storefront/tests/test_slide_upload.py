"""Hero slideshow image uploads.

The storefront editor uploads one image per slide through
``/storefront/sections/<id>/upload-image/?slide_index=N``. The backend has to
persist that URL onto the matching slide without disturbing the top-level
hero image, leave unsaved slides to the editor's normal Save, and reject bad
indices before writing anything to storage.
"""

import uuid

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.merchants.models import Merchant
from apps.storefront.models import StorefrontSection
from apps.stores.models import Store

User = get_user_model()


@pytest.fixture
def media_root(tmp_path, settings):
    settings.MEDIA_ROOT = tmp_path
    return tmp_path


def make_merchant_store(*, email=None):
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
        slug=f"shop-{suffix}",
        currency="XAF",
        status=Store.Status.PUBLISHED,
    )
    return store, user


def auth_client(user):
    refresh = RefreshToken.for_user(user)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {refresh.access_token}")
    return client


def make_hero_section(store, settings_payload=None):
    return StorefrontSection.objects.create(
        store=store,
        type=StorefrontSection.SectionType.HERO,
        settings=settings_payload
        if settings_payload is not None
        else {
            "image": "https://cdn.example.test/old-hero.jpg",
            "slides": [
                {"title": "First", "subtitle": "One"},
                {"title": "Second", "subtitle": "Two", "image": "https://cdn.example.test/old-two.jpg"},
            ],
        },
    )


def upload_image(name="hero.jpg", content=b"fake-image-bytes"):
    return SimpleUploadedFile(name, content, content_type="image/jpeg")


def upload_url(section, store):
    return (
        f"/api/v1/storefront/sections/{section.id}/upload-image/"
        f"?store_id={store.id}"
    )


@pytest.mark.django_db
class TestSectionImageUpload:
    def test_default_upload_sets_top_level_image(self, media_root):
        store, user = make_merchant_store()
        section = make_hero_section(store)
        client = auth_client(user)

        response = client.post(
            upload_url(section, store),
            {"image": upload_image()},
            format="multipart",
        )

        assert response.status_code == 200
        url = response.data["url"]
        assert url
        assert str(section.id) in response.data["section_id"]
        section.refresh_from_db()
        assert section.settings["image"] == url
        assert section.settings["slides"][0].get("image") is None
        assert section.settings["slides"][1]["image"] == "https://cdn.example.test/old-two.jpg"
        assert list(media_root.rglob("*.jpg")), "uploaded file should be stored"

    def test_slide_index_updates_only_the_selected_slide(self, media_root):
        store, user = make_merchant_store()
        section = make_hero_section(store)
        client = auth_client(user)

        response = client.post(
            upload_url(section, store),
            {"image": upload_image("slide-zero.jpg"), "slide_index": "0"},
            format="multipart",
        )

        assert response.status_code == 200
        url = response.data["url"]
        section.refresh_from_db()
        assert section.settings["image"] == "https://cdn.example.test/old-hero.jpg"
        assert section.settings["slides"][0]["image"] == url
        assert section.settings["slides"][0]["title"] == "First"
        assert section.settings["slides"][0]["subtitle"] == "One"
        assert section.settings["slides"][1]["image"] == "https://cdn.example.test/old-two.jpg"

    def test_slide_at_non_zero_index_is_updated(self, media_root):
        store, user = make_merchant_store()
        section = make_hero_section(store)
        client = auth_client(user)

        response = client.post(
            upload_url(section, store),
            {"image": upload_image("slide-one.jpg"), "slide_index": "1"},
            format="multipart",
        )

        assert response.status_code == 200
        section.refresh_from_db()
        assert section.settings["slides"][0].get("image") is None
        assert section.settings["slides"][1]["image"] == response.data["url"]
        assert section.settings["slides"][1]["title"] == "Second"

    def test_unsaved_slide_index_returns_url_and_leaves_settings_alone(self, media_root):
        store, user = make_merchant_store()
        section = make_hero_section(store)
        before = section.settings
        client = auth_client(user)

        # The merchant added another slide in the editor, but it has not been
        # saved to the section yet. The upload is stored and its URL returned
        # so the editor can save it with the rest of the slideshow.
        response = client.post(
            upload_url(section, store),
            {"image": upload_image("new-slide.jpg"), "slide_index": "2"},
            format="multipart",
        )

        assert response.status_code == 200
        assert response.data["url"]
        section.refresh_from_db()
        assert section.settings == before
        assert list(media_root.rglob("*.jpg"))

    @pytest.mark.parametrize("bad_index", ["-1", "abc", "1.5"])
    def test_invalid_slide_index_returns_400_without_writing_file(
        self, media_root, bad_index
    ):
        store, user = make_merchant_store()
        section = make_hero_section(store)
        before = section.settings
        client = auth_client(user)

        response = client.post(
            upload_url(section, store),
            {"image": upload_image(), "slide_index": bad_index},
            format="multipart",
        )

        assert response.status_code == 400
        assert response.data["error"] == "Invalid slide_index."
        section.refresh_from_db()
        assert section.settings == before
        assert not list(media_root.rglob("*")), "rejected upload must not be stored"

    def test_missing_image_returns_400(self, media_root):
        store, user = make_merchant_store()
        section = make_hero_section(store)
        client = auth_client(user)

        response = client.post(
            upload_url(section, store),
            {"slide_index": "0"},
            format="multipart",
        )

        assert response.status_code == 400
        assert response.data["error"] == "No image provided."

    def test_another_merchant_cannot_upload_to_this_section(self, media_root):
        owner_store, _ = make_merchant_store()
        section = make_hero_section(owner_store)
        other_store, other_user = make_merchant_store()
        client = auth_client(other_user)

        response = client.post(
            upload_url(section, other_store),
            {"image": upload_image()},
            format="multipart",
        )

        assert response.status_code == 404
        section.refresh_from_db()
        assert section.settings["image"] == "https://cdn.example.test/old-hero.jpg"
        assert not list(media_root.rglob("*"))
