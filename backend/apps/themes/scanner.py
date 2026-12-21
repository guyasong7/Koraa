"""Safe inspection and sanitisation of uploaded template packages.

A template on Koraa is *data*: a manifest describing a colour palette, type
pairing, layout and homepage sections, plus optional preview images and
plain-text documentation. Nothing inside the archive is ever executed or
served as an executable asset.

Uploads still arrive as arbitrary ZIP files from the internet, so every
archive is treated as hostile until proven otherwise:

* structure checks — path traversal, absolute paths, symlinks, encrypted
  entries, duplicate names, entry-count/size limits and zip-bomb ratios;
* an allow-list of file types — ``manifest.json`` at the archive root,
  static images (JPEG/PNG/WEBP) and small UTF-8 text documents;
* magic-byte sniffing so a renamed executable cannot masquerade as an image;
* pattern scanning of every manifest/text string for script tags, inline
  event handlers, ``javascript:`` URLs, template injection markers and PHP;
* schema validation of the manifest against the storefront models' real
  choices (hex colours, fonts, layouts, section types) and URL safety;
* Pillow re-encoding of every image and full re-serialisation of the ZIP, so
  the file stored on S3 contains only validated bytes with metadata stripped.

The stored package hash is the SHA256 of the rebuilt archive, not of what was
uploaded. Consumers download exactly what the scanner approved.
"""

from __future__ import annotations

import hashlib
import io
import json
import re
import zipfile
from dataclasses import dataclass, field
from datetime import datetime, timezone as dt_timezone
from typing import Any

from PIL import Image, UnidentifiedImageError

from apps.storefront.models import StorefrontConfig, StorefrontSection
from apps.themes.models import Theme, Template

SCANNER_VERSION = "1.0"

MAX_ARCHIVE_BYTES = 20 * 1024 * 1024
MAX_UNCOMPRESSED_BYTES = 60 * 1024 * 1024
MAX_ENTRIES = 40
MAX_MANIFEST_BYTES = 256 * 1024
MAX_TEXT_BYTES = 256 * 1024
MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_TOTAL_IMAGE_BYTES = 30 * 1024 * 1024
MAX_IMAGES = 8
MAX_TEXT_FILES = 5
MAX_COMPRESSION_RATIO = 120
MAX_IMAGE_PIXELS = 36_000_000

ALLOWED_TEXT_EXTENSIONS = {".txt", ".md"}
ALLOWED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
DANGEROUS_EXTENSIONS = {
    ".php", ".phtml", ".phar", ".php3", ".php4", ".php5", ".php7", ".pht",
    ".py", ".pyc", ".pyo", ".pyw", ".rb", ".pl", ".pm", ".cgi", ".lua",
    ".sh", ".bash", ".zsh", ".fish", ".bat", ".cmd", ".com", ".ps1", ".vbs",
    ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".html", ".htm", ".xhtml",
    ".shtml", ".svg", ".svgz", ".xml", ".xsl", ".xslt", ".css", ".scss",
    ".sass", ".less", ".wasm", ".exe", ".dll", ".so", ".dylib", ".msi",
    ".jar", ".class", ".apk", ".deb", ".rpm", ".htaccess", ".env", ".ini",
    ".conf", ".yml", ".yaml", ".toml", ".sql", ".pem", ".key", ".crt",
    ".p12", ".pfx", ".jsp", ".jspx", ".asp", ".aspx", ".cshtml",
}

UNSAFE_EXTENSIONS_NOTE = (
    "Only manifest.json, JPG/PNG/WEBP images and TXT/MD documents are allowed "
    "in a template package."
)

UNSAFE_PATTERNS = [
    (re.compile(r"<\s*script\b", re.I), "script tag"),
    (re.compile(r"<\s*/\s*script", re.I), "script tag"),
    (re.compile(r"javascript\s*:", re.I), "javascript URL"),
    (re.compile(r"vbscript\s*:", re.I), "vbscript URL"),
    (re.compile(r"data\s*:\s*text/html", re.I), "data HTML URL"),
    (re.compile(r"data\s*:\s*image/svg", re.I), "data SVG URL"),
    (
        re.compile(
            r"on(?:abort|animationstart|blur|change|click|error|focus|input|"
            r"keydown|keypress|keyup|load|mousedown|mouseenter|mouseleave|"
            r"mousemove|mouseout|mouseover|mouseup|reset|resize|scroll|"
            r"select|submit|toggle|unload)\s*=",
            re.I,
        ),
        "inline event handler",
    ),
    (re.compile(r"\beval\s*\(", re.I), "eval call"),
    (re.compile(r"\bnew\s+Function\b", re.I), "Function constructor"),
    (re.compile(r"\bdocument\s*\.\s*(?:cookie|write|location|domain)\b", re.I), "DOM access"),
    (re.compile(r"\bwindow\s*\.\s*(?:location|open|eval)\b", re.I), "window access"),
    (re.compile(r"\bexpression\s*\(", re.I), "CSS expression"),
    (re.compile(r"<\?php", re.I), "PHP tag"),
    (re.compile(r"\{\{"), "template expression"),
    (re.compile(r"\{%"), "server template tag"),
    (re.compile(r"<%"), "server template tag"),
    (re.compile(r"\b(?:shell_exec|base64_decode|passthru|proc_open)\s*\("), "server code"),
]

MANIFEST_ALLOWED_KEYS = {
    "name", "description", "version", "template_type", "category", "tags",
    "features", "demo_url", "homepage_url", "documentation_url",
    "repository_url", "requirements", "screenshots", "config", "sections",
}

CONFIG_HEX_FIELDS = {
    "primary_color", "secondary_color", "accent_color",
    "background_color", "text_color",
}
CONFIG_FONT_FIELDS = {"font", "heading_font"}
CONFIG_CHOICE_FIELDS = {
    "button_style": StorefrontConfig.ButtonStyle.values,
    "product_card_style": StorefrontConfig.ProductCardStyle.values,
    "layout": StorefrontConfig.Layout.values,
}
CONFIG_JSON_FIELDS = {"navigation", "footer", "announcement_bar"}
CONFIG_ALLOWED_FIELDS = (
    CONFIG_HEX_FIELDS
    | CONFIG_FONT_FIELDS
    | set(CONFIG_CHOICE_FIELDS)
    | CONFIG_JSON_FIELDS
)

HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,99}$")
VERSION_RE = re.compile(r"^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$")
PATH_SEGMENT_RE = re.compile(r"^[A-Za-z0-9_-][A-Za-z0-9._-]{0,80}$")
SAFE_KEY_RE = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")
URL_SETTING_KEYS = {
    "url", "link", "href", "src", "image", "button_url", "video_url",
    "background_image", "logo",
}
FORBIDDEN_KEYS = {"__proto__", "constructor", "prototype"}


class TemplatePackageRejected(Exception):
    """Raised when an uploaded package is unsafe or malformed."""

    def __init__(self, detail: str, report: dict | None = None):
        super().__init__(detail)
        self.detail = detail
        self.report = report or {
            "status": Template.ScanStatus.REJECTED,
            "errors": [detail],
            "files": [],
            "checks": {},
            "scanner_version": SCANNER_VERSION,
        }


@dataclass
class ScanResult:
    """A validated, rebuilt package and everything extracted from its manifest."""

    archive_bytes: bytes
    sha256: str
    manifest: dict
    images: list[dict] = field(default_factory=list)
    report: dict = field(default_factory=dict)

    @property
    def config(self) -> dict:
        return dict(self.manifest.get("config") or {})

    @property
    def section_presets(self) -> list[dict]:
        # The manifest schema calls the list ``sections``; older callers used
        # ``section_presets``. Accept both without writing a non-schema key into
        # the rebuilt package (which must stay re-uploadable).
        return list(
            self.manifest.get("sections")
            or self.manifest.get("section_presets")
            or []
        )


def _now_iso() -> str:
    return datetime.now(dt_timezone.utc).isoformat()


def _report_template() -> dict:
    return {
        "status": Template.ScanStatus.PENDING,
        "errors": [],
        "warnings": [],
        "files": [],
        "checks": {
            "archive_structure": "pending",
            "entry_limits": "pending",
            "path_traversal": "pending",
            "symlinks": "pending",
            "encryption": "pending",
            "zip_bomb": "pending",
            "file_types": "pending",
            "magic_bytes": "pending",
            "injection_patterns": "pending",
            "manifest_schema": "pending",
            "image_sanitization": "pending",
        },
        "manifest": {},
        "scanner_version": SCANNER_VERSION,
        "scanned_at": _now_iso(),
    }


def _reject(report: dict, message: str, check: str | None = None) -> None:
    if check:
        report["checks"][check] = "failed"
    report["status"] = Template.ScanStatus.REJECTED
    report["errors"] = [message]
    report["scanned_at"] = _now_iso()
    raise TemplatePackageRejected(message, report)


def scan_text_for_unsafe(value: str, *, field_name: str = "value") -> str | None:
    """Return the first unsafe pattern description found in ``value``."""
    if not isinstance(value, str):
        return None
    if any(ord(ch) < 32 and ch not in "\n\r\t" for ch in value):
        return f"{field_name} contains control characters"
    for pattern, label in UNSAFE_PATTERNS:
        if pattern.search(value):
            return f"{field_name} contains a forbidden pattern ({label})"
    return None


def is_safe_url(value: Any) -> bool:
    """Allow https/http URLs, root-relative paths and anchors only."""
    if not isinstance(value, str):
        return False
    candidate = value.strip()
    if not candidate or len(candidate) > 500:
        return False
    if any(ord(ch) < 32 for ch in candidate) or "\\" in candidate:
        return False
    if candidate.startswith("//"):
        return False
    if candidate.startswith("/") or candidate.startswith("#"):
        return True
    lowered = candidate.lower()
    if lowered.startswith(("http://", "https://")):
        rest = candidate.split("://", 1)[1]
        return bool(rest) and not rest.startswith("/")
    return False


def _validate_safe_tree(
    value: Any,
    *,
    path: str,
    errors: list[str],
    depth: int = 0,
    url_values: bool = False,
) -> None:
    """Validate JSON-ish settings/manifest subtrees for safety and size."""
    if depth > 5:
        errors.append(f"{path}: nested too deeply")
        return
    if value is None or isinstance(value, bool):
        return
    if isinstance(value, (int, float)):
        if isinstance(value, float) and (value != value or value in (float("inf"), float("-inf"))):
            errors.append(f"{path}: invalid number")
        elif abs(value) > 1_000_000_000:
            errors.append(f"{path}: number out of range")
        return
    if isinstance(value, str):
        if len(value) > 4000:
            errors.append(f"{path}: text is too long")
            return
        unsafe = scan_text_for_unsafe(value, field_name=path)
        if unsafe:
            errors.append(unsafe)
        if url_values and value.strip() and not is_safe_url(value):
            errors.append(f"{path}: URL must be http(s), root-relative or an anchor")
        return
    if isinstance(value, list):
        if len(value) > 60:
            errors.append(f"{path}: list has too many entries")
            return
        for index, item in enumerate(value):
            _validate_safe_tree(
                item, path=f"{path}[{index}]", errors=errors, depth=depth + 1
            )
        return
    if isinstance(value, dict):
        if len(value) > 60:
            errors.append(f"{path}: object has too many keys")
            return
        for key, item in value.items():
            if not isinstance(key, str) or not SAFE_KEY_RE.match(key):
                errors.append(f"{path}: invalid key")
                continue
            if key.lower() in FORBIDDEN_KEYS:
                errors.append(f"{path}.{key}: key is not allowed")
                continue
            child_path = f"{path}.{key}" if path else key
            key_lower = key.lower()
            if key_lower.endswith("_color") or key_lower in {
                "color", "bg_color", "text_color", "background_color", "primary_color",
            }:
                if not isinstance(item, str) or not HEX_RE.match(item):
                    errors.append(f"{child_path}: colour must be a #RRGGBB hex value")
                continue
            if key_lower in URL_SETTING_KEYS or key_lower.endswith("_url"):
                if item not in ("", None):
                    if not isinstance(item, str) or not is_safe_url(item):
                        errors.append(f"{child_path}: URL must be http(s), root-relative or an anchor")
                continue
            _validate_safe_tree(
                item, path=child_path, errors=errors, depth=depth + 1
            )
        return
    errors.append(f"{path}: unsupported value type")


def _validate_name(raw_name: str, report: dict) -> str:
    """Validate and normalise a ZIP entry name; raise on traversal/absolute paths."""
    if not isinstance(raw_name, str) or not raw_name:
        _reject(report, "Archive contains an empty file name.", "path_traversal")
    if "\x00" in raw_name:
        _reject(report, "Archive contains a file name with a null byte.", "path_traversal")
    if "\\" in raw_name:
        _reject(report, "Archive contains a Windows-style path.", "path_traversal")
    stripped = raw_name[:-1] if raw_name.endswith("/") else raw_name
    if stripped.startswith("/") or re.match(r"^[A-Za-z]:", stripped):
        _reject(report, "Archive contains an absolute path.", "path_traversal")
    segments = stripped.split("/")
    if not segments or len(segments) > 5:
        _reject(report, "Archive contains an invalid or too-deep path.", "path_traversal")
    for segment in segments:
        if segment in ("", ".", ".."):
            _reject(report, "Archive contains a path traversal entry.", "path_traversal")
        if segment.startswith("."):
            _reject(report, "Archive contains a hidden file.", "path_traversal")
        if not PATH_SEGMENT_RE.match(segment):
            _reject(
                report,
                f"Archive contains an unsupported file name: {segment!r}.",
                "path_traversal",
            )
    return "/".join(segments)


def _looks_like_jpeg(data: bytes) -> bool:
    return data.startswith(b"\xff\xd8\xff")


def _looks_like_png(data: bytes) -> bool:
    return data.startswith(b"\x89PNG\r\n\x1a\n")


def _looks_like_webp(data: bytes) -> bool:
    return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"


def sanitize_image_bytes(data: bytes, filename: str = "image") -> tuple[bytes, str]:
    """Open, verify and re-encode an image with Pillow, stripping metadata.

    Returns ``(clean_bytes, extension)`` where extension is ``.jpg`` or
    ``.png``. Raises ``TemplatePackageRejected`` when the bytes are not a
    valid static JPEG/PNG/WEBP or exceed the pixel budget.
    """
    report = _report_template()

    if not data or len(data) > MAX_IMAGE_BYTES:
        _reject(report, f"{filename}: image is empty or exceeds 10 MB.", "image_sanitization")
    if not (
        _looks_like_jpeg(data) or _looks_like_png(data) or _looks_like_webp(data)
    ):
        _reject(report, f"{filename}: file is not a valid JPEG, PNG or WEBP image.", "magic_bytes")

    try:
        with Image.open(io.BytesIO(data)) as probe:
            fmt = (probe.format or "").upper()
            if fmt not in {"JPEG", "PNG", "WEBP"}:
                _reject(report, f"{filename}: image format {fmt or 'unknown'} is not allowed.", "magic_bytes")
            width, height = probe.size
            if width <= 0 or height <= 0 or width * height > MAX_IMAGE_PIXELS:
                _reject(report, f"{filename}: image dimensions are too large.", "image_sanitization")
            probe.verify()
    except TemplatePackageRejected:
        raise
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, Exception) as exc:
        _reject(report, f"{filename}: image could not be decoded ({exc.__class__.__name__}).", "image_sanitization")

    try:
        with Image.open(io.BytesIO(data)) as img:
            img.load()
            has_alpha = img.mode in ("RGBA", "LA") or (
                img.mode == "P" and "transparency" in img.info
            )
            if fmt == "JPEG":
                clean = img.convert("RGB")
                out = io.BytesIO()
                clean.save(out, format="JPEG", quality=88, optimize=True)
                return out.getvalue(), ".jpg"
            # PNG and WEBP both become PNG so every stored pixel is lossless
            # and metadata is guaranteed gone. WEBP callers rename the suffix.
            if has_alpha:
                clean = img.convert("RGBA")
            else:
                clean = img.convert("RGB")
            out = io.BytesIO()
            clean.save(out, format="PNG", optimize=True)
            return out.getvalue(), ".png"
    except TemplatePackageRejected:
        raise
    except Exception as exc:
        _reject(report, f"{filename}: image could not be sanitised ({exc.__class__.__name__}).", "image_sanitization")
        raise  # unreachable; keeps type checkers happy


def _write_zip_entry(zf: zipfile.ZipFile, name: str, data: bytes) -> None:
    """Write a deterministic ZIP entry with safe, regular-file attributes."""
    info = zipfile.ZipInfo(filename=name, date_time=(2020, 1, 1, 0, 0, 0))
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = 0o100644 << 16
    info.create_system = 3
    zf.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)


def _no_duplicate_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate manifest key: {key}")
        result[key] = value
    return result


def validate_manifest(
    manifest: Any,
    *,
    image_paths: set[str],
    report: dict,
    image_name_map: dict[str, str] | None = None,
) -> dict:
    """Validate the manifest schema and return a normalised copy."""
    errors: list[str] = []
    if not isinstance(manifest, dict):
        _reject(report, "manifest.json must contain a JSON object.", "manifest_schema")

    unknown = sorted(set(manifest.keys()) - MANIFEST_ALLOWED_KEYS)
    if unknown:
        _reject(
            report,
            f"manifest.json contains unsupported keys: {', '.join(unknown)}.",
            "manifest_schema",
        )

    # Every string anywhere in the manifest is scanned first so the error
    # mentions the forbidden pattern rather than a downstream schema issue.
    _validate_safe_tree(manifest, path="manifest", errors=errors)
    if errors:
        _reject(report, errors[0], "injection_patterns" if "forbidden pattern" in errors[0] or "control" in errors[0] else "manifest_schema")

    name = manifest.get("name")
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > 100:
        _reject(report, "manifest.json requires a name (1-100 characters).", "manifest_schema")
    clean_name = name.strip()

    description = manifest.get("description", "")
    if description is None:
        description = ""
    if not isinstance(description, str) or len(description) > 4000:
        _reject(report, "manifest.json description must be text under 4000 characters.", "manifest_schema")
    if description and not description.strip():
        description = ""

    version = manifest.get("version", "1.0.0")
    if not isinstance(version, str) or not VERSION_RE.match(version) or len(version) > 20:
        _reject(report, "manifest.json version must look like 1.0.0.", "manifest_schema")

    template_type = manifest.get("template_type", Template.TemplateType.FULL_SITE)
    valid_types = {choice.value for choice in Template.TemplateType}
    if template_type not in valid_types:
        _reject(
            report,
            f"manifest.json template_type must be one of: {', '.join(sorted(valid_types))}.",
            "manifest_schema",
        )

    category = manifest.get("category", Theme.Category.GENERAL)
    valid_categories = {choice.value for choice in Theme.Category}
    if category not in valid_categories:
        _reject(
            report,
            f"manifest.json category must be one of: {', '.join(sorted(valid_categories))}.",
            "manifest_schema",
        )

    def _string_list(key: str, *, limit: int, max_len: int) -> list[str]:
        raw = manifest.get(key, [])
        if raw is None:
            return []
        if not isinstance(raw, list) or len(raw) > limit:
            _reject(report, f"manifest.json {key} must be a list of at most {limit} items.", "manifest_schema")
        cleaned = []
        for item in raw:
            if not isinstance(item, str) or not item.strip() or len(item.strip()) > max_len:
                _reject(report, f"manifest.json {key} entries must be short non-empty strings.", "manifest_schema")
            cleaned.append(item.strip())
        return cleaned

    tags = _string_list("tags", limit=10, max_len=30)
    features = _string_list("features", limit=20, max_len=120)

    url_fields = {}
    for key in ("demo_url", "homepage_url", "documentation_url", "repository_url"):
        value = manifest.get(key, "")
        if value in (None, ""):
            url_fields[key] = ""
            continue
        if not isinstance(value, str) or not is_safe_url(value):
            _reject(report, f"manifest.json {key} must be an http(s) URL.", "manifest_schema")
        url_fields[key] = value.strip()

    requirements = manifest.get("requirements", {})
    if requirements is None:
        requirements = {}
    if not isinstance(requirements, dict):
        _reject(report, "manifest.json requirements must be an object.", "manifest_schema")

    screenshots = manifest.get("screenshots", [])
    if screenshots is None:
        screenshots = []
    if not isinstance(screenshots, list) or len(screenshots) > MAX_IMAGES:
        _reject(report, f"manifest.json screenshots must be a list of at most {MAX_IMAGES} items.", "manifest_schema")
    clean_screenshots = []
    for shot in screenshots:
        if not isinstance(shot, str) or not shot.strip():
            _reject(report, "manifest.json screenshots entries must be strings.", "manifest_schema")
        value = shot.strip()
        # A sanitised WEBP becomes PNG, so a manifest entry naming the
        # original file is rewritten to the archive path that actually ships.
        mapped_value = (image_name_map or {}).get(value, value)
        if mapped_value in image_paths:
            clean_screenshots.append(mapped_value)
        elif is_safe_url(value):
            clean_screenshots.append(value)
        else:
            _reject(
                report,
                f"manifest.json screenshot {value!r} is neither an included image nor a safe URL.",
                "manifest_schema",
            )

    # ── config ────────────────────────────────────────────────────────────
    config = manifest.get("config")
    if not isinstance(config, dict) or not config:
        _reject(report, "manifest.json config must be a non-empty object.", "manifest_schema")
    unknown_config = sorted(set(config.keys()) - CONFIG_ALLOWED_FIELDS)
    if unknown_config:
        _reject(
            report,
            f"manifest.json config contains unsupported fields: {', '.join(unknown_config)}.",
            "manifest_schema",
        )
    clean_config: dict[str, Any] = {}
    for key, value in config.items():
        if key in CONFIG_HEX_FIELDS:
            if not isinstance(value, str) or not HEX_RE.match(value):
                _reject(report, f"config.{key} must be a #RRGGBB hex colour.", "manifest_schema")
            clean_config[key] = value.lower()
        elif key in CONFIG_FONT_FIELDS:
            if value not in StorefrontConfig.Font.values:
                _reject(
                    report,
                    f"config.{key} must be one of: {', '.join(StorefrontConfig.Font.values)}.",
                    "manifest_schema",
                )
            clean_config[key] = value
        elif key in CONFIG_CHOICE_FIELDS:
            if value not in CONFIG_CHOICE_FIELDS[key]:
                _reject(
                    report,
                    f"config.{key} must be one of: {', '.join(CONFIG_CHOICE_FIELDS[key])}.",
                    "manifest_schema",
                )
            clean_config[key] = value
        else:  # navigation / footer / announcement_bar
            if not isinstance(value, dict):
                _reject(report, f"config.{key} must be an object.", "manifest_schema")
            clean_config[key] = value

    # ── sections ──────────────────────────────────────────────────────────
    raw_sections = manifest.get("sections", [])
    if raw_sections is None:
        raw_sections = []
    if not isinstance(raw_sections, list) or len(raw_sections) > 20:
        _reject(report, "manifest.json sections must be a list of at most 20 entries.", "manifest_schema")
    valid_sections = {choice.value for choice in StorefrontSection.SectionType}
    seen_sections: set[str] = set()
    clean_sections: list[dict] = []
    for index, entry in enumerate(raw_sections):
        if not isinstance(entry, dict):
            _reject(report, f"sections[{index}] must be an object.", "manifest_schema")
        unknown_section_keys = sorted(set(entry.keys()) - {"type", "order", "enabled", "settings"})
        if unknown_section_keys:
            _reject(
                report,
                f"sections[{index}] contains unsupported keys: {', '.join(unknown_section_keys)}.",
                "manifest_schema",
            )
        section_type = entry.get("type")
        if section_type not in valid_sections:
            _reject(
                report,
                f"sections[{index}].type must be one of: {', '.join(sorted(valid_sections))}.",
                "manifest_schema",
            )
        if section_type in seen_sections:
            _reject(report, f"sections contains duplicate type {section_type}.", "manifest_schema")
        seen_sections.add(section_type)

        order = entry.get("order", (index + 1) * 10)
        if isinstance(order, bool) or not isinstance(order, int) or not (0 <= order <= 999):
            _reject(report, f"sections[{index}].order must be an integer from 0 to 999.", "manifest_schema")
        enabled = entry.get("enabled", True)
        if not isinstance(enabled, bool):
            _reject(report, f"sections[{index}].enabled must be true or false.", "manifest_schema")
        settings = entry.get("settings", {})
        if settings is None:
            settings = {}
        if not isinstance(settings, dict):
            _reject(report, f"sections[{index}].settings must be an object.", "manifest_schema")
        settings_errors: list[str] = []
        _validate_safe_tree(settings, path=f"sections[{index}].settings", errors=settings_errors)
        if settings_errors:
            _reject(report, settings_errors[0], "injection_patterns" if "forbidden pattern" in settings_errors[0] or "control" in settings_errors[0] else "manifest_schema")
        clean_sections.append(
            {
                "type": section_type,
                "order": order,
                "enabled": enabled,
                "settings": settings,
            }
        )

    clean_sections.sort(key=lambda s: (s["order"], s["type"]))

    normalised = {
        "name": clean_name,
        "description": description.strip(),
        "version": version,
        "template_type": template_type,
        "category": category,
        "tags": tags,
        "features": features,
        **url_fields,
        "requirements": requirements,
        "screenshots": clean_screenshots,
        "config": clean_config,
        "sections": clean_sections,
    }
    return normalised


def scan_template_package(raw_bytes: bytes, filename: str = "package.zip") -> ScanResult:
    """Inspect, validate and rebuild an uploaded template ZIP."""
    report = _report_template()

    if not raw_bytes:
        _reject(report, "The uploaded package is empty.", "archive_structure")
    if len(raw_bytes) > MAX_ARCHIVE_BYTES:
        _reject(report, "The package exceeds the 20 MB limit.", "archive_structure")
    buffer = io.BytesIO(raw_bytes)
    if not zipfile.is_zipfile(buffer):
        _reject(report, "The uploaded file is not a valid ZIP archive.", "archive_structure")

    try:
        zf = zipfile.ZipFile(io.BytesIO(raw_bytes), "r")
    except (zipfile.BadZipFile, OSError):
        _reject(report, "The uploaded file is not a valid ZIP archive.", "archive_structure")

    with zf:
        report["checks"]["archive_structure"] = "passed"
        infos = zf.infolist()
        if not infos:
            _reject(report, "The ZIP archive is empty.", "entry_limits")
        if len(infos) > MAX_ENTRIES:
            _reject(report, f"The ZIP archive has too many entries (limit {MAX_ENTRIES}).", "entry_limits")

        entries: list[tuple[str, zipfile.ZipInfo]] = []
        seen_names: set[str] = set()
        total_uncompressed = 0
        total_compressed = 0

        for info in infos:
            raw_name = info.filename
            # Metadata folders/files written by macOS Finder are common and
            # harmless; skip them before enforcing the hidden-file rule.
            parts = raw_name.split("/")
            if raw_name.startswith("__MACOSX/") or parts[-1] == ".DS_Store":
                continue

            name = _validate_name(raw_name, report)
            report["checks"]["path_traversal"] = "passed"

            lower = name.lower()
            if lower in seen_names:
                _reject(report, f"Archive contains duplicate entry {name}.", "archive_structure")
            seen_names.add(lower)

            mode = (info.external_attr >> 16) & 0o170000
            if mode == 0o120000:
                _reject(report, f"Archive contains a symbolic link ({name}).", "symlinks")
            if mode not in (0, 0o100000, 0o040000):
                _reject(report, f"Archive contains a special file ({name}).", "symlinks")
            report["checks"]["symlinks"] = "passed"

            if info.flag_bits & 0x1:
                _reject(report, f"Archive contains an encrypted entry ({name}).", "encryption")

            if info.is_dir() or raw_name.endswith("/"):
                continue

            total_uncompressed += info.file_size
            total_compressed += info.compress_size
            if info.file_size > MAX_IMAGE_BYTES or total_uncompressed > MAX_UNCOMPRESSED_BYTES:
                _reject(report, "The package expands beyond the allowed size.", "zip_bomb")
            if info.file_size > 1_000_000 and info.compress_size > 0:
                if info.file_size / info.compress_size > MAX_COMPRESSION_RATIO:
                    _reject(report, f"Archive entry {name} has a suspicious compression ratio.", "zip_bomb")
            entries.append((name, info))

        if not entries:
            _reject(report, "The ZIP archive contains no files.", "entry_limits")
        if total_compressed > 0 and total_uncompressed / total_compressed > MAX_COMPRESSION_RATIO:
            _reject(report, "The ZIP archive has a suspicious compression ratio.", "zip_bomb")
        report["checks"]["entry_limits"] = "passed"
        report["checks"]["encryption"] = "passed"
        report["checks"]["zip_bomb"] = "passed"

        manifest_bytes: bytes | None = None
        sanitized_files: dict[str, bytes] = {}
        image_paths: set[str] = set()
        image_name_map: dict[str, str] = {}
        image_results: list[dict] = []
        text_count = 0
        bad_extension_seen = False

        for name, info in entries:
            basename = name.rsplit("/", 1)[-1]
            extension = ("." + basename.rsplit(".", 1)[1].lower()) if "." in basename else ""

            if extension in DANGEROUS_EXTENSIONS:
                _reject(
                    report,
                    f"Archive contains a disallowed executable or active file ({name}). {UNSAFE_EXTENSIONS_NOTE}",
                    "file_types",
                )

            try:
                with zf.open(info, "r") as handle:
                    data = handle.read(info.file_size + 1)
            except (RuntimeError, zipfile.BadZipFile, OSError):
                _reject(report, f"Archive entry {name} could not be read.", "archive_structure")
            if len(data) != info.file_size:
                _reject(report, f"Archive entry {name} failed its integrity check.", "zip_bomb")

            if name == "manifest.json":
                if manifest_bytes is not None:
                    _reject(report, "Archive contains more than one manifest.json.", "manifest_schema")
                if len(data) > MAX_MANIFEST_BYTES:
                    _reject(report, "manifest.json is too large.", "manifest_schema")
                manifest_bytes = data
                report["files"].append({"name": name, "type": "manifest", "size": len(data)})
                continue

            if basename == "manifest.json":
                _reject(report, "manifest.json must be at the root of the ZIP archive.", "manifest_schema")

            if extension in ALLOWED_IMAGE_EXTENSIONS:
                if len(image_results) >= MAX_IMAGES:
                    _reject(report, f"Archive contains more than {MAX_IMAGES} images.", "entry_limits")
                if sum(len(b) for b in sanitized_files.values()) + len(data) > MAX_TOTAL_IMAGE_BYTES:
                    _reject(report, "Images in the package are too large in total.", "entry_limits")
                if not (
                    (extension in {".jpg", ".jpeg"} and _looks_like_jpeg(data))
                    or (extension == ".png" and _looks_like_png(data))
                    or (extension == ".webp" and _looks_like_webp(data))
                ):
                    _reject(
                        report,
                        f"{name}: file contents do not match its image extension.",
                        "magic_bytes",
                    )
                try:
                    clean_bytes, clean_ext = sanitize_image_bytes(data, name)
                except TemplatePackageRejected as exc:
                    report["status"] = Template.ScanStatus.REJECTED
                    report["errors"] = [exc.detail]
                    report["scanned_at"] = _now_iso()
                    raise
                target_name = name
                if clean_ext != extension:
                    target_name = name.rsplit(".", 1)[0] + clean_ext
                # Avoid collisions if e.g. a.webp and a.png both exist.
                if target_name in sanitized_files:
                    _reject(report, f"Archive image {name} collides with another sanitised file.", "archive_structure")
                sanitized_files[target_name] = clean_bytes
                image_paths.add(target_name)
                image_name_map[name] = target_name
                image_results.append(
                    {
                        "name": target_name,
                        "original_name": name,
                        "type": "image",
                        "size": len(clean_bytes),
                        "sha256": hashlib.sha256(clean_bytes).hexdigest(),
                        "data": clean_bytes,
                    }
                )
                report["files"].append(
                    {
                        "name": target_name,
                        "original_name": name,
                        "type": "image",
                        "size": len(clean_bytes),
                        "sanitized": True,
                    }
                )
                continue

            if extension in ALLOWED_TEXT_EXTENSIONS:
                text_count += 1
                if text_count > MAX_TEXT_FILES:
                    _reject(report, f"Archive contains more than {MAX_TEXT_FILES} text documents.", "entry_limits")
                if len(data) > MAX_TEXT_BYTES:
                    _reject(report, f"{name} exceeds the 256 KB text-file limit.", "entry_limits")
                if b"\x00" in data:
                    _reject(report, f"{name} contains binary data.", "magic_bytes")
                try:
                    text = data.decode("utf-8")
                except UnicodeDecodeError:
                    _reject(report, f"{name} is not valid UTF-8 text.", "magic_bytes")
                unsafe = scan_text_for_unsafe(text, field_name=name)
                if unsafe:
                    _reject(report, unsafe, "injection_patterns")
                sanitized_files[name] = text.encode("utf-8")
                report["files"].append(
                    {"name": name, "type": "text", "size": len(sanitized_files[name])}
                )
                continue

            bad_extension_seen = True
            _reject(
                report,
                f"Archive contains a disallowed file type ({name}). {UNSAFE_EXTENSIONS_NOTE}",
                "file_types",
            )

        if not bad_extension_seen:
            report["checks"]["file_types"] = "passed"
        report["checks"]["magic_bytes"] = "passed"
        report["checks"]["injection_patterns"] = "passed"
        report["checks"]["image_sanitization"] = "passed"

        if manifest_bytes is None:
            _reject(report, "Archive must include manifest.json at the root.", "manifest_schema")
        if b"\x00" in manifest_bytes:
            _reject(report, "manifest.json contains binary data.", "magic_bytes")
        try:
            manifest_text = manifest_bytes.decode("utf-8")
            manifest = json.loads(manifest_text, object_pairs_hook=_no_duplicate_keys)
        except (UnicodeDecodeError, json.JSONDecodeError, ValueError) as exc:
            _reject(report, f"manifest.json is not valid JSON: {exc}", "manifest_schema")

        normalised = validate_manifest(
            manifest,
            image_paths=image_paths,
            report=report,
            image_name_map=image_name_map,
        )
        report["checks"]["manifest_schema"] = "passed"

        # Rebuild a clean archive from the validated manifest and sanitised files.
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as clean_zip:
            _write_zip_entry(
                clean_zip,
                "manifest.json",
                json.dumps(normalised, indent=2, ensure_ascii=False).encode("utf-8"),
            )
            for name in sorted(sanitized_files):
                _write_zip_entry(clean_zip, name, sanitized_files[name])
        clean_bytes = out.getvalue()
        digest = hashlib.sha256(clean_bytes).hexdigest()

        report["status"] = Template.ScanStatus.CLEAN
        report["errors"] = []
        report["manifest"] = {
            "name": normalised["name"],
            "version": normalised["version"],
            "template_type": normalised["template_type"],
            "category": normalised["category"],
            "config_fields": sorted(normalised["config"].keys()),
            "sections": [s["type"] for s in normalised["sections"]],
            "images": len(image_results),
        }
        report["package_sha256"] = digest
        report["scanned_at"] = _now_iso()

        return ScanResult(
            archive_bytes=clean_bytes,
            sha256=digest,
            manifest=normalised,
            images=image_results,
            report=report,
        )


def slugify_name(value: str) -> str:
    """A safe template slug derived from its name."""
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:80]
    return slug or "template"
