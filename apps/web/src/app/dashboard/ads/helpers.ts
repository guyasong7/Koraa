import { useEffect, useState } from "react";
import { parseApiError } from "@/lib/apiErrors";

export const CALL_TO_ACTION_OPTIONS = [
  { value: "LEARN_MORE", label: "Learn more" },
  { value: "SHOP_NOW", label: "Shop now" },
  { value: "SIGN_UP", label: "Sign up" },
  { value: "CONTACT_US", label: "Contact us" },
  { value: "GET_OFFER", label: "Get offer" },
  { value: "ORDER_NOW", label: "Order now" },
];

export const QUICK_COUNTRIES = [
  { code: "CM", name: "Cameroon" },
  { code: "CI", name: "Côte d’Ivoire" },
  { code: "SN", name: "Senegal" },
  { code: "NG", name: "Nigeria" },
  { code: "GH", name: "Ghana" },
  { code: "GA", name: "Gabon" },
  { code: "FR", name: "France" },
];

const COUNTRY_NAMES: Record<string, string> = {
  CM: "Cameroon",
  CI: "Côte d’Ivoire",
  SN: "Senegal",
  NG: "Nigeria",
  GH: "Ghana",
  GA: "Gabon",
  FR: "France",
  BE: "Belgium",
  US: "United States",
  GB: "United Kingdom",
  CA: "Canada",
  DE: "Germany",
  CH: "Switzerland",
  AE: "United Arab Emirates",
  ZA: "South Africa",
  KE: "Kenya",
  TD: "Chad",
  CF: "Central African Republic",
  CG: "Congo",
  CD: "DR Congo",
  GQ: "Equatorial Guinea",
  MA: "Morocco",
  DZ: "Algeria",
  TN: "Tunisia",
  EG: "Egypt",
};

export function countryName(code: string): string {
  return COUNTRY_NAMES[code] ?? code;
}

/** All Meta placement keys with labels for admin review/staging. */
export const ALL_PLACEMENT_KEYS = [
  { key: "facebook_feed", label: "Facebook Feed" },
  { key: "facebook_stories", label: "Facebook Stories" },
  { key: "facebook_reels", label: "Facebook Reels" },
  { key: "instagram_feed", label: "Instagram Feed" },
  { key: "instagram_stories", label: "Instagram Stories" },
  { key: "instagram_reels", label: "Instagram Reels" },
  { key: "whatsapp_status", label: "WhatsApp Status" },
];

export const REQUEST_STATUS_FILTERS = [
  { value: "", label: "All statuses" },
  { value: "pending_review", label: "Pending review" },
  { value: "changes_requested", label: "Changes requested" },
  { value: "approved", label: "Approved" },
  { value: "launched", label: "Launched" },
  { value: "rejected", label: "Rejected" },
  { value: "cancelled", label: "Cancelled" },
];

export const CAMPAIGN_STATUS_FILTERS = [
  { value: "", label: "All statuses" },
  { value: "publishing", label: "Publishing" },
  { value: "active", label: "Active" },
  { value: "paused", label: "Paused" },
  { value: "paused_daily_limit", label: "Paused — daily limit" },
  { value: "completed", label: "Completed" },
  { value: "stopped", label: "Stopped" },
  { value: "failed", label: "Needs attention" },
];

export const TRANSACTION_KIND_FILTERS = [
  { value: "", label: "All kinds" },
  { value: "topup", label: "Top-up" },
  { value: "allocation", label: "Budget allocation" },
  { value: "spend", label: "Ad spend" },
  { value: "refund", label: "Refund" },
  { value: "release", label: "Budget released" },
  { value: "service_fee", label: "Service fee" },
  { value: "adjustment", label: "Adjustment" },
];

export const TOPUP_STATUS_FILTERS = [
  { value: "", label: "All statuses" },
  { value: "initiated", label: "Initiated" },
  { value: "pending", label: "Pending" },
  { value: "successful", label: "Successful" },
  { value: "failed", label: "Failed" },
  { value: "expired", label: "Expired" },
  { value: "unresolved", label: "Under review" },
];

export const TRANSACTION_STATUS_FILTERS = [
  { value: "", label: "All statuses" },
  { value: "completed", label: "Completed" },
  { value: "pending", label: "Pending" },
  { value: "failed", label: "Failed" },
  { value: "unresolved", label: "Unresolved" },
];

export const AUDIT_ENTITY_TYPES = [
  { value: "", label: "All entities" },
  { value: "request", label: "Advertising request" },
  { value: "campaign", label: "Campaign" },
  { value: "refund", label: "Refund" },
  { value: "topup", label: "Top-up" },
  { value: "meta_configuration", label: "Meta configuration" },
  { value: "meta_ad_account", label: "Meta ad account" },
];

export const INVOICE_KIND_FILTERS = [
  { value: "", label: "All documents" },
  { value: "topup", label: "Top-up receipts" },
  { value: "campaign", label: "Campaign invoices" },
  { value: "refund", label: "Refund receipts" },
];

/** Extract raw DRF field errors plus a readable top-level summary. */
export function parseFormError(
  err: unknown,
  fallback: string,
): { message: string; fields: Record<string, string> } {
  const parsed = parseApiError(err, fallback);
  const fields: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed.fieldErrors ?? {})) {
    if (value) fields[key] = value;
  }
  // DRF endpoints in apps/ads return `{error, code, fields}` where `fields`
  // holds DRF validation messages keyed by serializer field.
  const raw = (err as { response?: { data?: unknown } } | null)?.response?.data;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const nested = (raw as Record<string, unknown>).fields;
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      for (const [key, value] of Object.entries(nested as Record<string, unknown>)) {
        const messages = Array.isArray(value)
          ? value.map((item) => String(item))
          : [String(value)];
        fields[key] = messages.join(" ");
      }
    }
  }
  return { message: parsed.message, fields };
}

/** Map backend serializer field keys onto wizard form keys. */
export function mapBackendFieldErrors(
  fields: Record<string, string>,
): Record<string, string> {
  const mapped: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!value) continue;
    if (key === "media_id") mapped.media = value;
    else if (key === "country_codes") mapped.countries = value;
    else if (key === "store_id") mapped.store = value;
    else if (key === "product_id") mapped.product = value;
    else if (key === "destination_url" || key === "destination_type") {
      mapped[key === "destination_type" ? "destination_type" : "destination_url"] = value;
    } else mapped[key] = value;
  }
  return mapped;
}

export function useDebouncedValue<T>(value: T, delayMs = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export function newIdempotencyKey(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // fall through
  }
  return `ads-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function isValidWholeAmount(value: string): boolean {
  const trimmed = value.trim();
  return /^\d+$/.test(trimmed) && Number(trimmed) > 0;
}

/** Parse a comma/space separated country-code entry into normalized codes. */
export function parseCountryInput(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((token) => token.trim().toUpperCase())
    .filter(Boolean);
}

export function placementLabels(keys: string[] | undefined | null): string[] {
  if (!keys || keys.length === 0) return [];
  return keys.map((key) => ALL_PLACEMENT_KEYS.find((p) => p.key === key)?.label ?? key.replace(/_/g, " "));
}
