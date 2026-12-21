"""Template package scanner — hostile archives never reach the marketplace.

A template is data, but it arrives as an arbitrary ZIP from the internet. These
tests lock down the structure checks, the allow-list, pattern scanning, manifest
schema validation and the clean rebuild that makes the stored package exactly
what was approved.
"""

from __future__ import annotations

import hashlib
import io
import json
import zipfile

import pytest
from PIL import Image, PngImagePlugin

from apps.themes.scanner import (
    TemplatePackageRejected,
    scan_template_package,
    scan_text_for_unsafe,
)


def png_bytes(color=(180, 40, 40), *, size=(120, 80), metadata=None) -> bytes:
    image = Image.new("RGB", size, color)
    out = io.BytesIO()
    kwargs = {}
    if metadata:
        kwargs["pnginfo"] = metadata
    image.save(out, format="PNG", **kwargs)
    return out.getvalue()


def webp_bytes(color=(20, 120, 200)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (100, 70), color).save(out, format="WEBP")
    return out.getvalue()


def jpeg_bytes(color=(20, 120, 200)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (100, 70), color).save(out, format="JPEG")
    return out.getvalue()


def minimal_manifest(**overrides) -> dict:
    manifest = {
        "name": "Noir Editorial",
        "description": "A bold editorial storefront.",
        "version": "1.0.0",
        "template_type": "full_site",
        "category": "fashion",
        "tags": ["fashion", "editorial"],
        "features": ["Hero", "Catalogue"],
        "config": {
            "primary_color": "#112233",
            "secondary_color": "#f8fafc",
            "accent_color": "#7f1d1d",
            "font": "Inter",
            "heading_font": "Raleway",
            "button_style": "square",
            "product_card_style": "large",
            "layout": "editorial",
        },
        "sections": [
            {
                "type": "hero",
                "order": 10,
                "enabled": True,
                "settings": {
                    "title": "A new season",
                    "subtitle": "Made for the city",
                    "button_url": "/shop",
                },
            },
            {
                "type": "catalog",
                "order": 20,
                "enabled": True,
                "settings": {"title": "Shop all"},
            },
        ],
        "screenshots": [],
    }
    manifest.update(overrides)
    return manifest


def make_zip(entries: dict | None = None, *, manifest: dict | None = None, extra=None) -> bytes:
    if entries is None:
        entries = {
            "manifest.json": json.dumps(manifest or minimal_manifest()).encode(),
            "preview.png": png_bytes(),
            "README.md": b"# Noir Editorial\nA clean template.",
        }
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name, data in entries.items():
            if isinstance(data, str):
                data = data.encode()
            zf.writestr(name, data)
        if extra:
            extra(zf)
    return out.getvalue()


def entries_of(archive: bytes) -> dict[str, bytes]:
    out = {}
    with zipfile.ZipFile(io.BytesIO(archive)) as zf:
        for info in zf.infolist():
            out[info.filename] = zf.read(info)
    return out


def reject(raw: bytes) -> TemplatePackageRejected:
    with pytest.raises(TemplatePackageRejected) as exc:
        scan_template_package(raw)
    return exc.value


def test_clean_package_is_accepted_and_rebuilt():
    info = PngImagePlugin.PngInfo()
    info.add_text("Comment", "secret metadatastring")
    raw = make_zip(
        entries={
            "manifest.json": json.dumps(
                minimal_manifest(screenshots=["preview.png"])
            ).encode(),
            "preview.png": png_bytes(metadata=info),
            "docs/readme.txt": b"Plain documentation only.",
        }
    )
    result = scan_template_package(raw)

    assert result.report["status"] == "clean"
    assert result.report["errors"] == []
    assert result.config["primary_color"] == "#112233"
    assert [s["type"] for s in result.section_presets] == ["hero", "catalog"]
    assert result.sha256 == hashlib.sha256(result.archive_bytes).hexdigest()

    rebuilt = entries_of(result.archive_bytes)
    assert set(rebuilt) == {"manifest.json", "preview.png", "docs/readme.txt"}
    assert b"secret metadatastring" not in rebuilt["preview.png"]
    # The rebuilt manifest is schema-only and has no legacy section_presets key.
    manifest = json.loads(rebuilt["manifest.json"])
    assert "section_presets" not in manifest
    assert manifest["sections"][0]["type"] == "hero"
    assert result.report["manifest"]["name"] == "Noir Editorial"


def test_clean_archive_can_be_reuploaded():
    first = scan_template_package(make_zip())
    second = scan_template_package(first.archive_bytes)
    assert second.report["status"] == "clean"
    assert second.manifest["name"] == first.manifest["name"]
    assert second.manifest["config"] == first.manifest["config"]
    assert second.manifest["sections"] == first.manifest["sections"]


def test_webp_image_is_converted_to_png_and_manifest_reference_rewritten():
    manifest = minimal_manifest(screenshots=["preview.webp"])
    raw = make_zip(
        entries={
            "manifest.json": json.dumps(manifest).encode(),
            "preview.webp": webp_bytes(),
        }
    )
    result = scan_template_package(raw)
    assert result.manifest["screenshots"] == ["preview.png"]
    files = entries_of(result.archive_bytes)
    assert "preview.png" in files and "preview.webp" not in files
    assert files["preview.png"].startswith(b"\x89PNG")


def test_jpeg_is_kept_as_jpeg_and_sanitised():
    raw = make_zip(
        entries={
            "manifest.json": json.dumps(minimal_manifest(screenshots=["photo.jpg"])).encode(),
            "photo.jpg": jpeg_bytes(),
        }
    )
    result = scan_template_package(raw)
    files = entries_of(result.archive_bytes)
    assert files["photo.jpg"].startswith(b"\xff\xd8\xff")
    assert result.images[0]["name"] == "photo.jpg"


class TestStructureRejections:
    def test_path_traversal(self):
        raw = make_zip({"manifest.json": json.dumps(minimal_manifest()), "../evil.txt": "x"})
        exc = reject(raw)
        assert "path traversal" in exc.detail.lower()
        assert exc.report["checks"]["path_traversal"] == "failed"

    def test_absolute_path(self):
        raw = make_zip({"manifest.json": json.dumps(minimal_manifest()), "/etc/passwd": "x"})
        exc = reject(raw)
        assert "absolute" in exc.detail.lower()

    def test_windows_path(self):
        raw = make_zip({"manifest.json": json.dumps(minimal_manifest()), "docs\\readme.txt": "x"})
        exc = reject(raw)
        assert "windows" in exc.detail.lower()

    def test_hidden_file(self):
        raw = make_zip({"manifest.json": json.dumps(minimal_manifest()), ".env": "SECRET=1"})
        exc = reject(raw)
        assert "hidden" in exc.detail.lower()

    def test_finder_metadata_is_ignored(self):
        raw = make_zip({
            "manifest.json": json.dumps(minimal_manifest()),
            "__MACOSX/._manifest.json": b"junk",
            ".DS_Store": b"junk",
        })
        result = scan_template_package(raw)
        assert result.report["status"] == "clean"
        assert set(entries_of(result.archive_bytes)) == {"manifest.json"}

    def test_symlink_entry(self):
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as zf:
            zf.writestr("manifest.json", json.dumps(minimal_manifest()))
            info = zipfile.ZipInfo("link.txt")
            info.external_attr = 0o120777 << 16
            zf.writestr(info, "target")
        exc = reject(out.getvalue())
        assert "symbolic link" in exc.detail.lower()
        assert exc.report["checks"]["symlinks"] == "failed"

    def test_encrypted_entry(self):
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as zf:
            zf.writestr("manifest.json", json.dumps(minimal_manifest()))
            zf.writestr("secret.txt", "hidden")
        data = bytearray(out.getvalue())
        # Flip the encryption bit in both the local header and central directory
        # for secret.txt (Python's zipfile clears it on write, so patch it in).
        local = data.find(b"PK\x03\x04")
        while local != -1:
            if data[local + 30 : local + 40] == b"secret.txt":
                data[local + 6] |= 1
            local = data.find(b"PK\x03\x04", local + 4)
        central = data.find(b"PK\x01\x02")
        while central != -1:
            if data[central + 46 : central + 56] == b"secret.txt":
                data[central + 8] |= 1
            central = data.find(b"PK\x01\x02", central + 4)
        exc = reject(bytes(data))
        assert "encrypted" in exc.detail.lower()

    def test_too_many_entries(self):
        entries = {"manifest.json": json.dumps(minimal_manifest())}
        for index in range(41):
            entries[f"file{index}.txt"] = "x"
        exc = reject(make_zip(entries))
        assert "too many entries" in exc.detail.lower()
        assert exc.report["checks"]["entry_limits"] == "failed"

    def test_duplicate_entry_names(self):
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as zf:
            zf.writestr("manifest.json", json.dumps(minimal_manifest()))
            zf.writestr("readme.txt", "one")
            zf.writestr("README.txt", "two")
        exc = reject(out.getvalue())
        assert "duplicate" in exc.detail.lower()

    def test_zip_bomb_ratio(self):
        entries = {
            "manifest.json": json.dumps(minimal_manifest()),
            "notes.txt": b"a" * 1_500_000,
        }
        raw = make_zip(entries)
        exc = reject(raw)
        assert "compression ratio" in exc.detail.lower()
        assert exc.report["checks"]["zip_bomb"] == "failed"

    def test_not_a_zip(self):
        exc = reject(b"this is not a zip file")
        assert "not a valid zip" in exc.detail.lower()

    def test_empty_archive(self):
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w"):
            pass
        exc = reject(out.getvalue())
        assert "empty" in exc.detail.lower() or "no files" in exc.detail.lower()


class TestFileTypeAndPatternRejections:
    @pytest.mark.parametrize("name", ["index.php", "theme.js", "style.css", "template.html", "run.sh", "app.py"])
    def test_dangerous_extensions_rejected(self, name):
        raw = make_zip({
            "manifest.json": json.dumps(minimal_manifest()),
            name: "harmless looking content",
        })
        exc = reject(raw)
        assert "disallowed" in exc.detail.lower()
        assert exc.report["checks"]["file_types"] == "failed"

    def test_executable_masquerading_as_image(self):
        raw = make_zip({
            "manifest.json": json.dumps(minimal_manifest()),
            "preview.png": b"MZ\x90\x00\x03\x00\x00\x00fake executable",
        })
        exc = reject(raw)
        assert "do not match" in exc.detail.lower()
        assert exc.report["checks"]["magic_bytes"] == "failed"

    def test_svg_is_not_allowed(self):
        raw = make_zip({
            "manifest.json": json.dumps(minimal_manifest()),
            "logo.svg": "<svg><script>alert(1)</script></svg>",
        })
        exc = reject(raw)
        assert "disallowed" in exc.detail.lower()

    def test_script_tag_in_readme(self):
        raw = make_zip({
            "manifest.json": json.dumps(minimal_manifest()),
            "README.txt": "<script>fetch('https://evil.test')</script>",
        })
        exc = reject(raw)
        assert "script tag" in exc.detail.lower()
        assert exc.report["checks"]["injection_patterns"] == "failed"

    @pytest.mark.parametrize(
        "text",
        [
            "onclick=alert(1)",
            "javascript:alert(1)",
            "eval(document.cookie)",
            "<?php system($_GET['x']); ?>",
            "{{ config.SECRET_KEY }}",
            "data:text/html;base64,PHNjcmlwdD4=",
        ],
    )
    def test_injection_patterns_in_text_documents(self, text):
        raw = make_zip({
            "manifest.json": json.dumps(minimal_manifest()),
            "notes.txt": text,
        })
        reject(raw)

    def test_script_tag_in_manifest_description(self):
        manifest = minimal_manifest(description="Hello <script>alert(1)</script>")
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        exc = reject(raw)
        assert "forbidden pattern" in exc.detail.lower()
        assert exc.report["checks"]["injection_patterns"] == "failed"

    def test_script_tag_in_section_settings(self):
        manifest = minimal_manifest(
            sections=[
                {
                    "type": "hero",
                    "order": 10,
                    "settings": {"title": "Hi", "button_url": "javascript:alert(1)"},
                }
            ]
        )
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        reject(raw)

    def test_unsafe_url_in_section_settings(self):
        manifest = minimal_manifest(
            sections=[
                {
                    "type": "hero",
                    "order": 10,
                    "settings": {"title": "Hi", "image": "data:image/svg+xml;base64,abc"},
                }
            ]
        )
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        exc = reject(raw)
        assert "url" in exc.detail.lower()

    def test_prototype_pollution_keys_rejected(self):
        manifest = minimal_manifest(
            sections=[
                {
                    "type": "hero",
                    "order": 10,
                    "settings": {"__proto__": {"polluted": True}},
                }
            ]
        )
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        exc = reject(raw)
        assert "__proto__" in exc.detail.lower() or "not allowed" in exc.detail.lower()

    def test_scan_text_control_characters(self):
        assert scan_text_for_unsafe("ok\x00bad", field_name="title")
        assert scan_text_for_unsafe("plain text\nwith newline") is None


class TestManifestSchemaRejections:
    def test_missing_manifest(self):
        raw = make_zip({"preview.png": png_bytes()})
        exc = reject(raw)
        assert "manifest.json" in exc.detail

    def test_manifest_must_be_at_root(self):
        raw = make_zip({
            "nested/manifest.json": json.dumps(minimal_manifest()),
        })
        exc = reject(raw)
        assert "root" in exc.detail.lower()

    def test_manifest_inside_directory_is_nested_rejected(self):
        raw = make_zip({
            "manifest.json": json.dumps(minimal_manifest()),
            "templates/manifest.json": json.dumps(minimal_manifest()),
        })
        exc = reject(raw)
        assert "root" in exc.detail.lower()

    def test_duplicate_manifest_key(self):
        raw = make_zip(
            {
                "manifest.json": '{"name": "A", "name": "B", "config": {"primary_color": "#112233"}}',
            }
        )
        exc = reject(raw)
        assert "duplicate manifest key" in exc.detail.lower()

    def test_unsupported_manifest_key(self):
        manifest = minimal_manifest()
        manifest["entrypoint"] = "index.php"
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        exc = reject(raw)
        assert "unsupported keys" in exc.detail.lower()

    def test_missing_name(self):
        manifest = minimal_manifest()
        manifest.pop("name")
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        exc = reject(raw)
        assert "name" in exc.detail.lower()

    def test_empty_config_rejected(self):
        raw = make_zip({"manifest.json": json.dumps(minimal_manifest(config={}))})
        exc = reject(raw)
        assert "config" in exc.detail.lower()

    def test_unknown_config_field_rejected(self):
        manifest = minimal_manifest()
        manifest["config"]["custom_css"] = "body { display: none }"
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        exc = reject(raw)
        assert "unsupported fields" in exc.detail.lower()

    @pytest.mark.parametrize("color", ["red", "#fff", "#GGGGGG", "rgb(0,0,0)"])
    def test_invalid_hex_colour_rejected(self, color):
        manifest = minimal_manifest()
        manifest["config"]["primary_color"] = color
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        exc = reject(raw)
        assert "#rrggbb" in exc.detail.lower()

    def test_invalid_font_rejected(self):
        manifest = minimal_manifest()
        manifest["config"]["font"] = "Comic Sans MS"
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        exc = reject(raw)
        assert "font" in exc.detail.lower()

    def test_invalid_layout_rejected(self):
        manifest = minimal_manifest()
        manifest["config"]["layout"] = "popup"
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        exc = reject(raw)
        assert "layout" in exc.detail.lower()

    def test_unknown_section_type_rejected(self):
        manifest = minimal_manifest(
            sections=[{"type": "raw_html", "order": 10, "settings": {"html": "<b>x</b>"}}]
        )
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        exc = reject(raw)
        assert "sections[0].type" in exc.detail.lower()

    def test_duplicate_section_type_rejected(self):
        manifest = minimal_manifest(
            sections=[
                {"type": "hero", "order": 10, "settings": {}},
                {"type": "hero", "order": 20, "settings": {}},
            ]
        )
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        exc = reject(raw)
        assert "duplicate" in exc.detail.lower()

    def test_unsupported_section_key_rejected(self):
        manifest = minimal_manifest(
            sections=[{"type": "hero", "order": 10, "script": "alert(1)", "settings": {}}]
        )
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        exc = reject(raw)
        assert "unsupported keys" in exc.detail.lower()

    def test_invalid_section_order_rejected(self):
        manifest = minimal_manifest(
            sections=[{"type": "hero", "order": 10000, "settings": {}}]
        )
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        exc = reject(raw)
        assert "order" in exc.detail.lower()

    def test_unsafe_demo_url_rejected(self):
        manifest = minimal_manifest(demo_url="javascript:alert(1)")
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        exc = reject(raw)
        assert "url" in exc.detail.lower()

    def test_screenshot_must_reference_included_image_or_safe_url(self):
        manifest = minimal_manifest(screenshots=["missing.png"])
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        exc = reject(raw)
        assert "screenshot" in exc.detail.lower()

    def test_external_https_screenshot_allowed(self):
        manifest = minimal_manifest(
            screenshots=["https://cdn.example.test/preview.png"]
        )
        raw = make_zip({"manifest.json": json.dumps(manifest)})
        result = scan_template_package(raw)
        assert result.manifest["screenshots"] == [
            "https://cdn.example.test/preview.png"
        ]

    def test_invalid_image_bytes_rejected(self):
        raw = make_zip({
            "manifest.json": json.dumps(minimal_manifest(screenshots=[])),
            "preview.png": b"\x89PNG\r\n\x1a\n" + b"not really a png",
        })
        exc = reject(raw)
        assert exc.report["status"] == "rejected"
