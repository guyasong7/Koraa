"use client";

import PageTitle from "@/components/PageTitle";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/lib/toast";
import { templateApi, type TemplateScanReport } from "@/lib/api";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  ArrowLeft02Icon,
  Cancel01Icon,
  FileUploadIcon,
  ImageUploadIcon,
  InformationCircleIcon,
  Loading03Icon,
  Tick02Icon,
  Upload04Icon,
} from "@hugeicons/core-free-icons";
import Link from "next/link";
import {
  TEMPLATE_CATEGORIES,
  apiErrorMessage,
  formatBytes,
} from "@/components/templates/templateUtils";

const MAX_PACKAGE_BYTES = 20 * 1024 * 1024;
const MIN_PAID_PRICE = 1000;
const MAX_PREVIEW_IMAGES = 8;

type PricingMode = "free" | "paid";

interface ScanFailure {
  detail: string;
  report: TemplateScanReport | null;
  fieldErrors: string[];
}

function parseScanFailure(err: unknown): ScanFailure {
  const anyErr = err as any;
  const data = anyErr?.response?.data;
  const report: TemplateScanReport | null =
    data && typeof data === "object" && data.scan_report
      ? (data.scan_report as TemplateScanReport)
      : null;

  const detail =
    data && typeof data === "object" && typeof data.detail === "string"
      ? data.detail
      : "";

  const fieldErrors: string[] = [];
  if (data && typeof data === "object") {
    for (const [key, value] of Object.entries(data)) {
      if (key === "detail" || key === "scan_report") continue;
      if (typeof value === "string" && value.trim()) {
        fieldErrors.push(`${key}: ${value.trim()}`);
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === "string" && item.trim()) {
            fieldErrors.push(`${key}: ${item.trim()}`);
          }
        }
      }
    }
  }

  return {
    detail: detail || apiErrorMessage(err, "Could not upload this template."),
    report,
    fieldErrors,
  };
}

const CHECK_LABELS: Record<string, string> = {
  archive_structure: "Archive structure",
  entry_limits: "Entry limits",
  path_traversal: "Path traversal",
  symlinks: "Symlinks",
  encryption: "Encryption",
  zip_bomb: "Zip bomb",
  file_types: "File types",
  magic_bytes: "File signatures",
  injection_patterns: "Injection patterns",
  manifest_schema: "Manifest schema",
  image_sanitization: "Image sanitisation",
};

const SAMPLE_MANIFEST = `{
  "name": "Lagos Boutique",
  "description": "Editorial fashion storefront with a split hero.",
  "version": "1.0.0",
  "template_type": "full_site",
  "category": "fashion",
  "tags": ["fashion", "editorial"],
  "features": ["Split hero", "Filtered catalogue"],
  "config": {
    "primary_color": "#c2410c",
    "secondary_color": "#fff7ed",
    "accent_color": "#9a3412",
    "background_color": "#fffbf5",
    "text_color": "#1c1917",
    "font": "Inter",
    "heading_font": "Outfit",
    "button_style": "pill",
    "product_card_style": "standard",
    "layout": "boutique"
  },
  "sections": [
    {
      "type": "announcement_bar",
      "order": 10,
      "enabled": true,
      "settings": { "text": "Free delivery in Douala" }
    },
    {
      "type": "hero",
      "order": 20,
      "enabled": true,
      "settings": { "title": "New season", "subtitle": "Made in Cameroon" }
    },
    {
      "type": "catalog",
      "order": 30,
      "enabled": true,
      "settings": {}
    },
    {
      "type": "footer",
      "order": 90,
      "enabled": true,
      "settings": { "tagline": "Lagos Boutique" }
    }
  ]
}`;

export default function NewTemplatePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuthStore();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [templateType, setTemplateType] = useState("");
  const [category, setCategory] = useState("");
  const [version, setVersion] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [featuresInput, setFeaturesInput] = useState("");
  const [demoUrl, setDemoUrl] = useState("");
  const [homepageUrl, setHomepageUrl] = useState("");
  const [documentationUrl, setDocumentationUrl] = useState("");
  const [repositoryUrl, setRepositoryUrl] = useState("");
  const [pricingMode, setPricingMode] = useState<PricingMode>("free");
  const [price, setPrice] = useState("");

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [thumbnail, setThumbnail] = useState<File | null>(null);
  const [previewImages, setPreviewImages] = useState<File[]>([]);
  const [dragActive, setDragActive] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [scanFailure, setScanFailure] = useState<ScanFailure | null>(null);

  useEffect(() => {
    if (!isAuthenticated) router.replace("/auth/login");
  }, [isAuthenticated, router]);

  const mutation = useMutation({
    mutationFn: (data: FormData) =>
      templateApi.create(data).then((response) => response.data),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      queryClient.invalidateQueries({ queryKey: ["template-uploads"] });
      toast.success("Template uploaded and passed the security scan.");
      router.push(`/templates/${data.slug}`);
    },
    onError: (err) => {
      const failure = parseScanFailure(err);
      setScanFailure(failure);
      toast.error(failure.detail);
    },
  });

  const handlePackageFile = (file: File | null) => {
    setFormError(null);
    setScanFailure(null);
    if (!file) {
      setSourceFile(null);
      return;
    }
    if (!file.name.toLowerCase().endsWith(".zip")) {
      setFormError("The template package must be a .zip file.");
      return;
    }
    if (file.size > MAX_PACKAGE_BYTES) {
      setFormError(
        `The package is ${formatBytes(file.size)}. The maximum size is 20 MB.`
      );
      return;
    }
    setSourceFile(file);
  };

  const addPreviewImages = (files: FileList | null) => {
    if (!files) return;
    const incoming = Array.from(files);
    setPreviewImages((current) => {
      const next = [...current];
      for (const file of incoming) {
        if (next.length >= MAX_PREVIEW_IMAGES) break;
        if (!next.some((f) => f.name === file.name && f.size === file.size)) {
          next.push(file);
        }
      }
      return next;
    });
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setScanFailure(null);

    if (!sourceFile) {
      setFormError("Choose a ZIP package to upload.");
      return;
    }
    if (!sourceFile.name.toLowerCase().endsWith(".zip")) {
      setFormError("The template package must be a .zip file.");
      return;
    }
    if (sourceFile.size > MAX_PACKAGE_BYTES) {
      setFormError("The package exceeds the 20 MB limit.");
      return;
    }

    let numericPrice = 0;
    if (pricingMode === "paid") {
      numericPrice = Number(price);
      if (!Number.isFinite(numericPrice) || numericPrice < MIN_PAID_PRICE) {
        setFormError(
          `Paid templates must cost at least ${MIN_PAID_PRICE.toLocaleString("en-US")} XAF.`
        );
        return;
      }
    }

    const form = new FormData();
    form.append("source_files", sourceFile);
    form.append("is_free", pricingMode === "free" ? "true" : "false");
    form.append("price", pricingMode === "free" ? "0" : String(numericPrice));
    form.append("currency", "XAF");

    // Only send metadata the author explicitly overrode; anything left blank
    // falls back to the values in manifest.json.
    if (name.trim()) form.append("name", name.trim());
    if (description.trim()) form.append("description", description.trim());
    if (templateType) form.append("template_type", templateType);
    if (category) form.append("category", category);
    if (version.trim()) form.append("version", version.trim());

    const tags = tagsInput
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    if (tags.length > 0) form.append("tags", JSON.stringify(tags));

    const features = featuresInput
      .split("\n")
      .map((feature) => feature.trim())
      .filter(Boolean);
    if (features.length > 0) form.append("features", JSON.stringify(features));

    if (demoUrl.trim()) form.append("demo_url", demoUrl.trim());
    if (homepageUrl.trim()) form.append("homepage_url", homepageUrl.trim());
    if (documentationUrl.trim())
      form.append("documentation_url", documentationUrl.trim());
    if (repositoryUrl.trim())
      form.append("repository_url", repositoryUrl.trim());

    if (thumbnail) form.append("thumbnail", thumbnail);
    previewImages.forEach((file) => form.append("preview_images", file));

    mutation.mutate(form);
  };

  const failedChecks = scanFailure?.report?.checks
    ? Object.entries(scanFailure.report.checks)
        .filter(([, status]) => status === "failed")
        .map(([check]) => check)
    : [];
  const reportErrors = scanFailure?.report?.errors ?? [];
  const reportWarnings = scanFailure?.report?.warnings ?? [];
  const reportFiles = scanFailure?.report?.files ?? [];
  const allErrorLines = Array.from(
    new Set([scanFailure?.detail, ...reportErrors].filter(Boolean) as string[])
  );

  return (
    <>
      <PageTitle title="Upload Template | Koraa Dashboard" />

      <div
        style={{
          padding: "clamp(16px, 4vw, 32px)",
          maxWidth: 1200,
          margin: "0 auto",
        }}
      >
        <Link
          href="/templates"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            color: "var(--text-muted)",
            fontSize: 13,
            textDecoration: "none",
            marginBottom: 20,
          }}
        >
          <HugeiconsIcon icon={ArrowLeft02Icon} size={14} /> Back to marketplace
        </Link>

        <div style={{ marginBottom: 28 }}>
          <h1
            className="font-display"
            style={{
              fontSize: "clamp(26px, 4vw, 34px)",
              fontWeight: 800,
              letterSpacing: "-0.02em",
              margin: "0 0 8px",
            }}
          >
            Upload a template
          </h1>
          <p
            style={{
              color: "var(--text-secondary)",
              fontSize: 15,
              lineHeight: 1.6,
              margin: 0,
              maxWidth: 720,
            }}
          >
            Share a storefront design with Koraa merchants. A template is a ZIP
            package containing a <code>manifest.json</code> that describes the
            colours, typography, layout and homepage sections. Every package is
            scanned and rebuilt before it is stored; nothing inside it is ever
            executed.
          </p>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 380px), 1fr))",
            gap: 24,
            alignItems: "start",
          }}
        >
          {/* ── Upload form ─────────────────────────────────────────── */}
          <form
            onSubmit={handleSubmit}
            noValidate
            style={{ display: "flex", flexDirection: "column", gap: 20, minWidth: 0 }}
          >
            {scanFailure && (
              <div
                role="alert"
                style={{
                  padding: 18,
                  borderRadius: 14,
                  border: "1px solid color-mix(in srgb, var(--danger) 40%, var(--border))",
                  background:
                    "color-mix(in srgb, var(--danger) 8%, var(--surface-900))",
                  color: "var(--danger-text)",
                }}
              >
                <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                  <HugeiconsIcon
                    icon={AlertCircleIcon}
                    size={20}
                    style={{ flexShrink: 0, marginTop: 1 }}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>
                      {scanFailure.report?.status === "rejected"
                        ? "Template package rejected"
                        : "Could not upload template"}
                    </div>
                    <ul
                      style={{
                        margin: "0 0 0 18px",
                        padding: 0,
                        display: "grid",
                        gap: 4,
                        fontSize: 13.5,
                        lineHeight: 1.55,
                      }}
                    >
                      {allErrorLines.map((line, index) => (
                        <li key={`${line}-${index}`}>{line}</li>
                      ))}
                      {scanFailure.fieldErrors.map((line, index) => (
                        <li key={`field-${line}-${index}`}>{line}</li>
                      ))}
                    </ul>

                    {failedChecks.length > 0 && (
                      <div
                        style={{
                          display: "flex",
                          gap: 6,
                          flexWrap: "wrap",
                          marginTop: 10,
                        }}
                      >
                        {failedChecks.map((check) => (
                          <span
                            key={check}
                            style={{
                              padding: "3px 8px",
                              borderRadius: 6,
                              background: "color-mix(in srgb, var(--danger) 14%, var(--surface-900))",
                              border: "1px solid color-mix(in srgb, var(--danger) 30%, var(--border))",
                              fontSize: 11.5,
                              fontWeight: 600,
                            }}
                          >
                            Failed: {CHECK_LABELS[check] ?? check}
                          </span>
                        ))}
                      </div>
                    )}

                    {reportWarnings.length > 0 && (
                      <div style={{ marginTop: 10, fontSize: 13, lineHeight: 1.55 }}>
                        <strong>Warnings:</strong>
                        <ul style={{ margin: "4px 0 0 18px", padding: 0 }}>
                          {reportWarnings.map((warning, index) => (
                            <li key={`${warning}-${index}`}>{warning}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {reportFiles.length > 0 && (
                      <p
                        style={{
                          margin: "10px 0 0",
                          fontSize: 12.5,
                          color: "var(--text-secondary)",
                        }}
                      >
                        {reportFiles.length} file
                        {reportFiles.length === 1 ? "" : "s"} inspected before the
                        package was rejected.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {formError && (
              <div
                role="alert"
                style={{
                  display: "flex",
                  gap: 8,
                  alignItems: "flex-start",
                  padding: 12,
                  borderRadius: 10,
                  border: "1px solid color-mix(in srgb, var(--danger) 35%, var(--border))",
                  background: "color-mix(in srgb, var(--danger) 8%, var(--surface-900))",
                  color: "var(--danger-text)",
                  fontSize: 13.5,
                  lineHeight: 1.5,
                }}
              >
                <HugeiconsIcon
                  icon={AlertCircleIcon}
                  size={16}
                  style={{ flexShrink: 0, marginTop: 1 }}
                />
                <span>{formError}</span>
              </div>
            )}

            {/* Package */}
            <section className="card" style={{ display: "grid", gap: 12 }}>
              <div>
                <h2
                  style={{
                    fontSize: 17,
                    fontWeight: 700,
                    margin: "0 0 4px",
                    fontFamily: "var(--font-display)",
                  }}
                >
                  Template package
                </h2>
                <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-muted)", lineHeight: 1.55 }}>
                  Required. A ZIP archive with <code>manifest.json</code> at its root,
                  plus optional preview images and documentation.
                </p>
              </div>

              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragActive(false);
                  handlePackageFile(event.dataTransfer.files?.[0] ?? null);
                }}
                style={{
                  border: dragActive
                    ? "2px dashed var(--brand-solid)"
                    : "2px dashed var(--border-strong)",
                  borderRadius: 14,
                  padding: "24px 18px",
                  background: dragActive
                    ? "var(--brand-tint)"
                    : "var(--surface-850)",
                  textAlign: "center",
                  transition: "border-color 0.15s, background 0.15s",
                }}
              >
                <input
                  id="template-package-input"
                  type="file"
                  accept=".zip,application/zip,application/x-zip-compressed"
                  onChange={(event) => {
                    handlePackageFile(event.target.files?.[0] ?? null);
                    event.target.value = "";
                  }}
                  style={{ display: "none" }}
                />

                {sourceFile ? (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <div
                      style={{
                        width: 46,
                        height: 46,
                        borderRadius: 12,
                        background: "var(--brand-tint)",
                        color: "var(--brand-text)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <HugeiconsIcon icon={FileUploadIcon} size={22} />
                    </div>
                    <div>
                      <div style={{ fontWeight: 650, fontSize: 14.5, wordBreak: "break-word" }}>
                        {sourceFile.name}
                      </div>
                      <div style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 2 }}>
                        {formatBytes(sourceFile.size)} · ready for security scan
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
                      <label
                        htmlFor="template-package-input"
                        className="btn btn-secondary btn-sm"
                        style={{ cursor: "pointer" }}
                      >
                        Replace ZIP
                      </label>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => handlePackageFile(null)}
                      >
                        <HugeiconsIcon icon={Cancel01Icon} size={14} /> Remove
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <div
                      style={{
                        width: 46,
                        height: 46,
                        borderRadius: 12,
                        background: "var(--surface-900)",
                        border: "1px solid var(--border)",
                        color: "var(--text-muted)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <HugeiconsIcon icon={Upload04Icon} size={22} />
                    </div>
                    <div>
                      <div style={{ fontWeight: 650, fontSize: 14.5 }}>
                        Drag and drop your ZIP package here
                      </div>
                      <div style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 2 }}>
                        or choose a file · maximum 20 MB
                      </div>
                    </div>
                    <label
                      htmlFor="template-package-input"
                      className="btn btn-primary btn-sm"
                      style={{ cursor: "pointer" }}
                    >
                      Choose ZIP package
                    </label>
                  </div>
                )}
              </div>
            </section>

            {/* Pricing */}
            <section className="card" style={{ display: "grid", gap: 14 }}>
              <div>
                <h2
                  style={{
                    fontSize: 17,
                    fontWeight: 700,
                    margin: "0 0 4px",
                    fontFamily: "var(--font-display)",
                  }}
                >
                  Pricing
                </h2>
                <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-muted)", lineHeight: 1.55 }}>
                  Free templates can be added by any merchant. Paid templates are
                  charged in XAF through Mobile Money and must cost at least 1,000 XAF.
                </p>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {(
                  [
                    { value: "free", label: "Free" },
                    { value: "paid", label: "Paid" },
                  ] as Array<{ value: PricingMode; label: string }>
                ).map((option) => {
                  const active = pricingMode === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => {
                        setPricingMode(option.value);
                        setFormError(null);
                      }}
                      style={{
                        padding: "9px 18px",
                        borderRadius: 999,
                        border: active
                          ? "1px solid var(--brand-solid)"
                          : "1px solid var(--border)",
                        background: active
                          ? "var(--brand-solid)"
                          : "var(--surface-900)",
                        color: active
                          ? "var(--on-brand-solid)"
                          : "var(--text-secondary)",
                        fontSize: 13.5,
                        fontWeight: 650,
                        cursor: "pointer",
                      }}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>

              {pricingMode === "paid" && (
                <div>
                  <label className="input-label" htmlFor="template-price">
                    Price (XAF)
                  </label>
                  <input
                    id="template-price"
                    type="number"
                    className="input"
                    min={MIN_PAID_PRICE}
                    step={100}
                    value={price}
                    onChange={(event) => setPrice(event.target.value)}
                    placeholder="5000"
                    disabled={mutation.isPending}
                  />
                  <p className="input-hint" style={{ margin: "6px 0 0" }}>
                    Minimum {MIN_PAID_PRICE.toLocaleString("en-US")} XAF. Currency is
                    always XAF.
                  </p>
                </div>
              )}
            </section>

            {/* Metadata overrides */}
            <section className="card" style={{ display: "grid", gap: 16 }}>
              <div>
                <h2
                  style={{
                    fontSize: 17,
                    fontWeight: 700,
                    margin: "0 0 4px",
                    fontFamily: "var(--font-display)",
                  }}
                >
                  Listing details
                </h2>
                <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-muted)", lineHeight: 1.55 }}>
                  Everything here is optional. Leave a field blank to use the value
                  from <code>manifest.json</code>.
                </p>
              </div>

              <div>
                <label className="input-label" htmlFor="template-name">
                  Template name
                </label>
                <input
                  id="template-name"
                  type="text"
                  className="input"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Use the name from manifest.json"
                  maxLength={100}
                  disabled={mutation.isPending}
                />
              </div>

              <div>
                <label className="input-label" htmlFor="template-description">
                  Description
                </label>
                <textarea
                  id="template-description"
                  className="input"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Use the description from manifest.json"
                  rows={4}
                  maxLength={4000}
                  disabled={mutation.isPending}
                  style={{ resize: "vertical" }}
                />
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                  gap: 14,
                }}
              >
                <div>
                  <label className="input-label" htmlFor="template-type">
                    Template type
                  </label>
                  <select
                    id="template-type"
                    className="input"
                    value={templateType}
                    onChange={(event) => setTemplateType(event.target.value)}
                    disabled={mutation.isPending}
                  >
                    <option value="">Use manifest value</option>
                    <option value="full_site">Full site</option>
                    <option value="landing_page">Landing page</option>
                    <option value="product_page">Product page</option>
                    <option value="checkout">Checkout</option>
                  </select>
                </div>

                <div>
                  <label className="input-label" htmlFor="template-category">
                    Category
                  </label>
                  <select
                    id="template-category"
                    className="input"
                    value={category}
                    onChange={(event) => setCategory(event.target.value)}
                    disabled={mutation.isPending}
                  >
                    <option value="">Use manifest value</option>
                    {TEMPLATE_CATEGORIES.filter((item) => item.value).map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="input-label" htmlFor="template-version">
                    Version
                  </label>
                  <input
                    id="template-version"
                    type="text"
                    className="input"
                    value={version}
                    onChange={(event) => setVersion(event.target.value)}
                    placeholder="Use manifest value (1.0.0)"
                    maxLength={20}
                    disabled={mutation.isPending}
                  />
                </div>
              </div>

              <div>
                <label className="input-label" htmlFor="template-tags">
                  Tags
                </label>
                <input
                  id="template-tags"
                  type="text"
                  className="input"
                  value={tagsInput}
                  onChange={(event) => setTagsInput(event.target.value)}
                  placeholder="fashion, editorial, minimal (comma-separated)"
                  disabled={mutation.isPending}
                />
                <p className="input-hint" style={{ margin: "6px 0 0" }}>
                  Up to 10 tags, 30 characters each.
                </p>
              </div>

              <div>
                <label className="input-label" htmlFor="template-features">
                  Features
                </label>
                <textarea
                  id="template-features"
                  className="input"
                  value={featuresInput}
                  onChange={(event) => setFeaturesInput(event.target.value)}
                  placeholder={"One feature per line\nSplit hero\nFiltered catalogue"}
                  rows={3}
                  disabled={mutation.isPending}
                  style={{ resize: "vertical" }}
                />
                <p className="input-hint" style={{ margin: "6px 0 0" }}>
                  One feature per line, up to 20 features.
                </p>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                  gap: 14,
                }}
              >
                <div>
                  <label className="input-label" htmlFor="template-demo-url">
                    Demo URL
                  </label>
                  <input
                    id="template-demo-url"
                    type="url"
                    className="input"
                    value={demoUrl}
                    onChange={(event) => setDemoUrl(event.target.value)}
                    placeholder="https://demo.example.com"
                    disabled={mutation.isPending}
                  />
                </div>
                <div>
                  <label className="input-label" htmlFor="template-homepage-url">
                    Creator homepage
                  </label>
                  <input
                    id="template-homepage-url"
                    type="url"
                    className="input"
                    value={homepageUrl}
                    onChange={(event) => setHomepageUrl(event.target.value)}
                    placeholder="https://example.com"
                    disabled={mutation.isPending}
                  />
                </div>
                <div>
                  <label className="input-label" htmlFor="template-docs-url">
                    Documentation URL
                  </label>
                  <input
                    id="template-docs-url"
                    type="url"
                    className="input"
                    value={documentationUrl}
                    onChange={(event) => setDocumentationUrl(event.target.value)}
                    placeholder="https://docs.example.com"
                    disabled={mutation.isPending}
                  />
                </div>
                <div>
                  <label className="input-label" htmlFor="template-repo-url">
                    Repository URL
                  </label>
                  <input
                    id="template-repo-url"
                    type="url"
                    className="input"
                    value={repositoryUrl}
                    onChange={(event) => setRepositoryUrl(event.target.value)}
                    placeholder="https://github.com/you/template"
                    disabled={mutation.isPending}
                  />
                </div>
              </div>
            </section>

            {/* Images */}
            <section className="card" style={{ display: "grid", gap: 16 }}>
              <div>
                <h2
                  style={{
                    fontSize: 17,
                    fontWeight: 700,
                    margin: "0 0 4px",
                    fontFamily: "var(--font-display)",
                  }}
                >
                  Preview images
                </h2>
                <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-muted)", lineHeight: 1.55 }}>
                  Optional. Images are sanitised and re-encoded before storage. If you
                  do not upload a thumbnail, the first image in the package or form is
                  used.
                </p>
              </div>

              <div>
                <label className="input-label" htmlFor="template-thumbnail-input">
                  Thumbnail
                </label>
                <input
                  id="template-thumbnail-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => {
                    setThumbnail(event.target.files?.[0] ?? null);
                    event.target.value = "";
                  }}
                  style={{ display: "none" }}
                />
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <label
                    htmlFor="template-thumbnail-input"
                    className="btn btn-secondary btn-sm"
                    style={{ cursor: "pointer" }}
                  >
                    <HugeiconsIcon icon={ImageUploadIcon} size={15} /> Choose thumbnail
                  </label>
                  {thumbnail ? (
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 13,
                        color: "var(--text-secondary)",
                        wordBreak: "break-word",
                      }}
                    >
                      {thumbnail.name} ({formatBytes(thumbnail.size)})
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setThumbnail(null)}
                        aria-label="Remove thumbnail"
                        style={{ padding: "2px 5px" }}
                      >
                        <HugeiconsIcon icon={Cancel01Icon} size={13} />
                      </button>
                    </span>
                  ) : (
                    <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
                      JPG, PNG or WEBP
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label className="input-label" htmlFor="template-previews-input">
                  Gallery images
                </label>
                <input
                  id="template-previews-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(event) => {
                    addPreviewImages(event.target.files);
                    event.target.value = "";
                  }}
                  style={{ display: "none" }}
                />
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <label
                    htmlFor="template-previews-input"
                    className="btn btn-secondary btn-sm"
                    style={{ cursor: "pointer" }}
                  >
                    <HugeiconsIcon icon={ImageUploadIcon} size={15} /> Add gallery images
                  </label>
                  <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
                    {previewImages.length} of {MAX_PREVIEW_IMAGES} selected
                  </span>
                </div>

                {previewImages.length > 0 && (
                  <ul
                    style={{
                      listStyle: "none",
                      margin: "12px 0 0",
                      padding: 0,
                      display: "grid",
                      gap: 6,
                    }}
                  >
                    {previewImages.map((file, index) => (
                      <li
                        key={`${file.name}-${file.size}-${index}`}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 10,
                          padding: "8px 10px",
                          borderRadius: 8,
                          background: "var(--surface-850)",
                          border: "1px solid var(--border)",
                          fontSize: 13,
                        }}
                      >
                        <span style={{ minWidth: 0, wordBreak: "break-word" }}>
                          {file.name}{" "}
                          <span style={{ color: "var(--text-muted)" }}>
                            ({formatBytes(file.size)})
                          </span>
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            setPreviewImages((current) =>
                              current.filter((_, i) => i !== index)
                            )
                          }
                          aria-label={`Remove ${file.name}`}
                          style={{ padding: "3px 6px", flexShrink: 0 }}
                        >
                          <HugeiconsIcon icon={Cancel01Icon} size={13} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={mutation.isPending}
                style={{ minHeight: 46 }}
              >
                <HugeiconsIcon
                  icon={mutation.isPending ? Loading03Icon : Upload04Icon}
                  size={17}
                  className={mutation.isPending ? "spin" : undefined}
                />
                {mutation.isPending
                  ? "Scanning and uploading…"
                  : "Upload and scan template"}
              </button>
              <Link
                href="/templates"
                className="btn btn-secondary"
                style={{ textDecoration: "none" }}
              >
                Cancel
              </Link>
            </div>

            <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-muted)", lineHeight: 1.55 }}>
              After the security scan passes, the template is saved as{" "}
              <strong>Pending review</strong>. You can apply it to your own stores
              immediately; it appears in the public marketplace once Koraa approves it.
            </p>
          </form>

          {/* ── Guidance ────────────────────────────────────────────── */}
          <aside style={{ display: "grid", gap: 16, minWidth: 0 }}>
            <section className="card" style={{ display: "grid", gap: 12 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <HugeiconsIcon
                  icon={InformationCircleIcon}
                  size={18}
                  color="var(--brand-text)"
                />
                <h2
                  style={{
                    fontSize: 16,
                    fontWeight: 700,
                    margin: 0,
                    fontFamily: "var(--font-display)",
                  }}
                >
                  Package requirements
                </h2>
              </div>

              <ul
                style={{
                  margin: 0,
                  paddingLeft: 18,
                  display: "grid",
                  gap: 7,
                  fontSize: 13,
                  lineHeight: 1.55,
                  color: "var(--text-secondary)",
                }}
              >
                <li>
                  <strong>manifest.json</strong> must sit at the root of the ZIP and
                  contain a <strong>name</strong> and a non-empty{" "}
                  <strong>config</strong> object.
                </li>
                <li>
                  <strong>Allowed files:</strong> manifest.json, images
                  (jpg/jpeg/png/webp) and up to 5 text documents (.txt/.md). No
                  scripts, HTML, PHP, executables, symlinks or encrypted entries.
                </li>
                <li>
                  <strong>Limits:</strong> 20 MB archive, 40 entries, 8 images (10 MB
                  each, 30 MB total), 256 KB per text or manifest file.
                </li>
                <li>
                  <strong>Colours</strong> must be six-digit hex values like{" "}
                  <code>#c2410c</code>.
                </li>
                <li>
                  <strong>Fonts:</strong> Inter, Outfit, Poppins, Lato, Raleway, Nunito.
                </li>
                <li>
                  <strong>Button styles:</strong> rounded, square, pill.{" "}
                  <strong>Cards:</strong> compact, standard, large.
                </li>
                <li>
                  <strong>Layouts:</strong> classic, editorial, boutique, menu,
                  techgrid, showcase, service.
                </li>
                <li>
                  <strong>Sections:</strong> announcement_bar, navbar, hero, categories,
                  featured_products, product_grid, catalog, promo_banner, about,
                  testimonials, newsletter, contact_form, footer. Each type may appear
                  once, with order 0–999.
                </li>
                <li>
                  <strong>Unsafe content</strong> such as script tags, inline event
                  handlers, <code>javascript:</code> URLs, template tags or control
                  characters is rejected.
                </li>
              </ul>
            </section>

            <section className="card" style={{ display: "grid", gap: 10 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <HugeiconsIcon
                  icon={Tick02Icon}
                  size={18}
                  color="var(--success-text)"
                />
                <h2
                  style={{
                    fontSize: 16,
                    fontWeight: 700,
                    margin: 0,
                    fontFamily: "var(--font-display)",
                  }}
                >
                  Example manifest.json
                </h2>
              </div>
              <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)", lineHeight: 1.55 }}>
                Allowed top-level keys: name, description, version, template_type,
                category, tags, features, demo_url, homepage_url, documentation_url,
                repository_url, requirements, screenshots, config, sections.
              </p>
              <pre
                style={{
                  margin: 0,
                  padding: 14,
                  borderRadius: 10,
                  background: "var(--surface-850)",
                  border: "1px solid var(--border)",
                  fontSize: 12,
                  lineHeight: 1.55,
                  overflowX: "auto",
                  color: "var(--text-secondary)",
                  fontFamily: "var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)",
                }}
              >
                <code>{SAMPLE_MANIFEST}</code>
              </pre>
              <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-muted)", lineHeight: 1.55 }}>
                Sections are data only: a template changes colours, typography, layout
                and section presets. It never runs code on a merchant&apos;s storefront.
              </p>
            </section>

            <section className="card" style={{ display: "grid", gap: 8 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <HugeiconsIcon icon={AlertCircleIcon} size={18} color="var(--text-muted)" />
                <h2
                  style={{
                    fontSize: 16,
                    fontWeight: 700,
                    margin: 0,
                    fontFamily: "var(--font-display)",
                  }}
                >
                  What the scan checks
                </h2>
              </div>
              <ul
                style={{
                  margin: 0,
                  paddingLeft: 18,
                  display: "grid",
                  gap: 6,
                  fontSize: 13,
                  lineHeight: 1.55,
                  color: "var(--text-secondary)",
                }}
              >
                <li>Archive structure, path traversal, symlinks and encryption</li>
                <li>Zip-bomb ratios and entry/size limits</li>
                <li>File-type allow-list and magic-byte signatures</li>
                <li>Injection patterns in every manifest and text string</li>
                <li>Manifest schema, colour formats, choices and URL safety</li>
                <li>Pillow re-encoding of every image with metadata stripped</li>
              </ul>
              <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "var(--text-muted)", lineHeight: 1.55 }}>
                Rejected uploads show the exact errors and failed checks above the
                form so you can fix the package and try again.
              </p>
            </section>
          </aside>
        </div>
      </div>
    </>
  );
}
