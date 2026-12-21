import type { Template, TemplateDetail, TemplateScanStatus, TemplateStatus } from "@/lib/api";

export const TEMPLATE_CATEGORIES = [
  { value: "", label: "All categories" },
  { value: "fashion", label: "Fashion" },
  { value: "food", label: "Food & Beverage" },
  { value: "electronics", label: "Electronics" },
  { value: "beauty", label: "Beauty & Cosmetics" },
  { value: "general", label: "General Store" },
  { value: "minimal", label: "Minimal" },
  { value: "bold", label: "Bold" },
];

export const TEMPLATE_CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  TEMPLATE_CATEGORIES.filter((c) => c.value).map((c) => [c.value, c.label])
);

export const TEMPLATE_TYPE_LABELS: Record<string, string> = {
  full_site: "Full site",
  landing_page: "Landing page",
  product_page: "Product page",
  checkout: "Checkout",
};

export const TEMPLATE_STATUS_LABELS: Record<TemplateStatus, string> = {
  draft: "Draft",
  pending_review: "Pending review",
  approved: "Approved",
  rejected: "Rejected",
  archived: "Archived",
};

export const SCAN_STATUS_LABELS: Record<TemplateScanStatus, string> = {
  pending: "Scan pending",
  clean: "Security scan passed",
  rejected: "Security scan failed",
};

export function formatTemplatePrice(
  price: string | number | null | undefined,
  currency = "XAF"
): string {
  const amount = Number(price ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) return "Free";
  return `${amount.toLocaleString("en-US")} ${currency}`;
}

export function templateAuthorName(
  template: Pick<Template, "author">
): string {
  const author = template.author;
  if (!author) return "Koraa";
  return (
    author.full_name?.trim() ||
    [author.first_name, author.last_name].filter(Boolean).join(" ").trim() ||
    author.email?.split("@")[0] ||
    "Koraa"
  );
}

export function apiErrorMessage(err: unknown, fallback: string): string {
  const anyErr = err as any;
  const data = anyErr?.response?.data;
  if (typeof data === "string" && data.trim()) return data.trim();
  if (data && typeof data === "object") {
    if (typeof data.detail === "string" && data.detail.trim()) {
      return data.detail.trim();
    }
    if (typeof data.error === "string" && data.error.trim()) {
      return data.error.trim();
    }
    for (const value of Object.values(data)) {
      if (typeof value === "string" && value.trim()) return value.trim();
      if (Array.isArray(value) && typeof value[0] === "string") {
        return value[0];
      }
    }
  }
  if (anyErr?.message === "Network Error") {
    return "Could not reach Koraa. Check your connection and try again.";
  }
  return fallback;
}

export function previewUrlFor(storeId: string): string {
  const token =
    typeof window !== "undefined" ? localStorage.getItem("koraa_access") : null;
  const base = `/store/preview/${storeId}`;
  return token ? `${base}?token=${encodeURIComponent(token)}` : base;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function shortHash(hash: string | null | undefined): string {
  if (!hash) return "";
  return hash.length > 12 ? `${hash.slice(0, 12)}…` : hash;
}

/** Palette swatches from a template's manifest config, when present. */
export function templatePalette(
  template: Pick<TemplateDetail, "default_config"> | null | undefined
): Array<{ label: string; value: string }> {
  const config = template?.default_config ?? {};
  const fields: Array<[string, string]> = [
    ["primary_color", "Primary"],
    ["accent_color", "Accent"],
    ["secondary_color", "Secondary"],
    ["background_color", "Background"],
    ["text_color", "Text"],
  ];
  const out: Array<{ label: string; value: string }> = [];
  for (const [key, label] of fields) {
    const value = config[key];
    if (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)) {
      out.push({ label, value });
    }
  }
  return out;
}

export function parseStoresList(data: unknown): any[] {
  if (Array.isArray(data)) return data;
  const results = (data as any)?.results;
  return Array.isArray(results) ? results : [];
}

export function parseTemplatesList(data: unknown): Template[] {
  if (Array.isArray(data)) return data as Template[];
  const results = (data as any)?.results;
  return Array.isArray(results) ? (results as Template[]) : [];
}
