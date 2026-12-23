/**
 * The one safe error mapper for every Koraa screen.
 *
 * Turns DRF/Django validation payloads and axios failures into readable,
 * customer-facing copy. It never surfaces raw provider/exception text,
 * HTTP status codes, or an axios `message` such as
 * "Request failed with status code 500" — those are diagnostics for the
 * server log, not for a shopper or merchant.
 */

export type ParsedApiError = {
  /** A complete, display-ready summary that names the affected field(s). */
  message: string;
  /** Inline messages keyed by the API field name, for form inputs. */
  fieldErrors: Record<string, string>;
};

type Copy = { label: string; hint?: string };

const FIELD_COPY: Record<string, Copy> = {
  name: { label: "Full name", hint: "Enter the contact's full name." },
  company: { label: "Company" },
  email: {
    label: "Email",
    hint: "Enter a valid email address, such as name@example.com.",
  },
  address_1: { label: "Street address", hint: "Enter the street address." },
  address_2: { label: "Address line 2" },
  address_3: { label: "Address line 3" },
  city: { label: "City", hint: "Enter the city." },
  state: { label: "State / region", hint: "Enter the state or region." },
  ccode: {
    label: "Country code",
    hint: "Use a 2-letter country code, such as CM.",
  },
  zipcode: { label: "Postal code", hint: "Enter the postal code, such as 0000." },
  phone_cc: {
    label: "Phone country code",
    hint: "Use 1–3 digits for the phone country code, such as 237.",
  },
  phone: { label: "Phone number", hint: "Enter a valid phone number (4–12 digits)." },
  fax_cc: { label: "Fax country code" },
  fax: { label: "Fax number" },
  kind: { label: "Order type", hint: "Choose registration, transfer, or renewal." },
  domain: { label: "Domain name", hint: "Enter a domain name, such as mybrand.com." },
  years: { label: "Term", hint: "Choose a term between 1 and 10 years." },
  contact_id: { label: "Registrant contact", hint: "Choose a valid registrant contact." },
  nameservers: {
    label: "Nameservers",
    hint: "Use at least two valid nameservers, such as ns1.example.com and ns2.example.com.",
  },
  auth_code: {
    label: "Authorization (EPP) code",
    hint: "Enter the authorization code from your current registrar.",
  },
  store_id: { label: "Store", hint: "Choose a store you manage." },
  connect_to_store: { label: "Store connection" },
  registered_domain_id: { label: "Domain", hint: "Choose a valid domain." },
  auto_renew: { label: "Auto-renew" },
  enabled: { label: "Setting", hint: "Choose whether to enable this setting." },
  action: { label: "Action", hint: "Choose a valid action." },
  type: { label: "Record type", hint: "Choose a valid DNS record type." },
  host: { label: "Host / name", hint: "Enter a DNS host, such as @ or www." },
  value: { label: "Value / target", hint: "Enter the record value." },
  ttl: { label: "TTL", hint: "Enter a TTL in seconds, such as 14400." },
  priority: { label: "Priority", hint: "Enter a priority number." },
  weight: { label: "Weight", hint: "Enter a weight number." },
  port: { label: "Port", hint: "Enter a port number." },
  key_tag: { label: "Key tag", hint: "Enter a key tag between 1 and 65535." },
  algorithm: { label: "Algorithm", hint: "Choose a valid DNSSEC algorithm." },
  digest_type: { label: "Digest type", hint: "Choose a valid digest type." },
  digest: { label: "Digest", hint: "Enter the DS digest in hexadecimal." },
  ds_id: { label: "DS record", hint: "Choose a valid DS record." },
  non_field_errors: { label: "" },
};

function labelFor(field: string): string {
  const known = FIELD_COPY[field]?.label;
  if (known !== undefined) return known;
  return field
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function addPeriod(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

const MAX_SERVER_MESSAGE_LENGTH = 400;

/**
 * Server-supplied copy is only shown when it looks like a sentence written
 * for a person. Provider payloads, stack traces, HTML error pages, status
 * codes and exception dumps all fail this check and fall back to fixed copy.
 */
const UNSAFE_SERVER_MESSAGE = [
  /<\s*\/?\s*(?:!doctype|html|head|body|script|style|pre|div|span|table)\b/i,
  /\b(?:traceback|stack\s*trace|stacktrace)\b/i,
  /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|KeyError|ValueError|AttributeError|IntegrityError|OperationalError|Internal Server Error)\b/i,
  /^\s*[A-Za-z]*Error\s*:/,
  /\brequest failed with status code\b/i,
  /\b(?:http(?:\/\d(?:\.\d)?)?|status(?:\s+code)?)\s*[:=]?\s*[1-5]\d{2}\b/i,
  /\b(?:errno|econnrefused|econnreset|etimedout|enotfound|eai_again)\b/i,
  /\bat\s+[\w.$<>]+\s*\([^)]*:\d+:\d+\)/,
  /(?:^|[\s(])\/(?:[\w.-]+\/)+[\w.-]+\.(?:py|js|jsx|ts|tsx):\d+/,
  /^\s*(?:<!doctype|<html\b)/i,
];

export function isSafeServerMessage(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const text = raw.trim();
  if (!text || text.length > MAX_SERVER_MESSAGE_LENGTH) return false;
  if (/[\r\n\t]/.test(text)) return false;
  return !UNSAFE_SERVER_MESSAGE.some((pattern) => pattern.test(text));
}

function safeServerText(raw: unknown): string | null {
  return isSafeServerMessage(raw) ? addPeriod(raw.trim()) : null;
}

/**
 * Rewrites Django/DRF's generic default validation messages into specific,
 * actionable copy. Field-specific rules take priority over generic lengths.
 */
export function humanizeFieldMessage(field: string, raw: string): string {
  const message = String(raw || "").trim();
  if (!message) return "Check this field and try again.";
  const copy = FIELD_COPY[field];
  const label = labelFor(field) || "This field";
  if (!isSafeServerMessage(message)) {
    return copy?.hint ?? `Check ${label.toLowerCase()} and try again.`;
  }

  const maxLength = /^Ensure this field has no more than (\d+) characters?\.?$/i.exec(message);
  if (maxLength) {
    const n = Number(maxLength[1]);
    switch (field) {
      case "ccode":
        return "Use a 2-letter country code, such as CM.";
      case "phone_cc":
        return "Use 1–3 digits for the phone country code, such as 237.";
      case "fax_cc":
        return "Use up to 3 digits for the fax country code.";
      case "phone":
        return "Enter a phone number with 4–12 digits.";
      case "fax":
        return "Enter a fax number with 4–12 digits.";
      default:
        if (copy?.hint && /required|enter|use|choose/i.test(copy.hint)) {
          return copy.hint;
        }
        return `${label} must be ${n} characters or fewer.`;
    }
  }

  const minLength = /^Ensure this field has at least (\d+) characters?\.?$/i.exec(message);
  if (minLength) {
    if (copy?.hint) return copy.hint;
    return `${label} must be at least ${minLength[1]} characters.`;
  }

  const ge = /^Ensure this value is greater than or equal to (-?\d+(?:\.\d+)?)\.?$/i.exec(message);
  if (ge) return `${label} must be at least ${ge[1]}.`;

  const le = /^Ensure this value is less than or equal to (-?\d+(?:\.\d+)?)\.?$/i.exec(message);
  if (le) return `${label} must be ${le[1]} or less.`;

  const gt = /^Ensure this value is greater than (-?\d+(?:\.\d+)?)\.?$/i.exec(message);
  if (gt) return `${label} must be greater than ${gt[1]}.`;

  const lt = /^Ensure this value is less than (-?\d+(?:\.\d+)?)\.?$/i.exec(message);
  if (lt) return `${label} must be less than ${lt[1]}.`;

  if (/^This field (?:may not be blank|is required|may not be null)\.?$/i.test(message)) {
    if (copy?.hint) return copy.hint;
    if (field === "non_field_errors") return "Check the form and try again.";
    return `Enter ${label.toLowerCase()}.`;
  }

  if (/^(?:A valid integer is required|Enter a valid integer)\.?$/i.test(message)) {
    return copy?.hint ?? `Enter a whole number for ${label.toLowerCase()}.`;
  }
  if (/^(?:A valid number is required|Enter a valid number)\.?$/i.test(message)) {
    return copy?.hint ?? `Enter a number for ${label.toLowerCase()}.`;
  }
  if (
    /^(?:Enter a valid email address|This field is not a valid email address)\.?$/i.test(message) ||
    /valid email/i.test(message)
  ) {
    return "Enter a valid email address, such as name@example.com.";
  }
  if (/^Enter a valid URL\.?$/i.test(message)) {
    return "Enter a full URL starting with https://.";
  }
  if (/^Invalid pk\b|object does not exist/i.test(message)) {
    return copy?.hint ?? `Choose a valid ${label.toLowerCase()}.`;
  }
  if (/^Must be a valid boolean/i.test(message)) {
    return "Choose on or off.";
  }
  if (/^Expected a list of items/i.test(message)) {
    return copy?.hint ?? "Provide a list of values.";
  }
  if (/^Invalid choice\.?$/i.test(message)) {
    return copy?.hint ?? `Choose a valid ${label.toLowerCase()}.`;
  }
  if (/^Choose a valid/i.test(message)) {
    return addPeriod(message);
  }

  // Already specific custom copy from Koraa's API, but strip any leftover
  // DRF default prefix so no developer-facing phrase gets through.
  if (/^Ensure\b/i.test(message)) {
    return copy?.hint ?? `${label} is invalid.`;
  }
  if (/^This field\b/i.test(message)) {
    return copy?.hint ?? `Check ${label.toLowerCase()} and try again.`;
  }
  return addPeriod(message);
}

function flattenMessages(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.flatMap(flattenMessages);
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).flatMap(flattenMessages);
  }
  // Booleans/numbers in an error body are status flags, never field copy.
  return [];
}

const NON_FIELD_ERROR_KEYS = new Set([
  "detail",
  "error",
  "errors",
  "code",
  "status",
  "status_code",
  "charge_accepted",
  "payment_link",
  "payment_status",
  "reference",
  "settled",
  "message",
  "scan_report",
]);

function fieldErrorsFromData(data: unknown): Record<string, string> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const errors: Record<string, string> = {};
  for (const [field, value] of Object.entries(data as Record<string, unknown>)) {
    if (NON_FIELD_ERROR_KEYS.has(field)) continue;
    const rawMessages = flattenMessages(value);
    if (!rawMessages.length) continue;
    const messages = Array.from(
      new Set(rawMessages.map((item) => humanizeFieldMessage(field, item)))
    );
    errors[field] = messages.join(" ");
  }
  return errors;
}

export function parseApiError(
  err: unknown,
  fallback: string
): ParsedApiError {
  const axiosLike = err as {
    response?: { data?: unknown; status?: number };
    message?: string;
    code?: string;
  };
  const data = axiosLike?.response?.data;

  if (typeof data === "string") {
    const message = safeServerText(data);
    if (message) return { message, fieldErrors: {} };
  }

  if (data && typeof data === "object" && !Array.isArray(data)) {
    const record = data as Record<string, unknown>;
    const detail = flattenMessages(record.detail)
      .map(safeServerText)
      .find(Boolean);
    if (detail) {
      return { message: detail, fieldErrors: {} };
    }
    const error = flattenMessages(record.error)
      .map(safeServerText)
      .find(Boolean);
    if (error) {
      return { message: error, fieldErrors: {} };
    }

    const fieldErrors = fieldErrorsFromData(record);
    const names = Object.keys(fieldErrors);
    if (names.length) {
      const parts = names.map((field) => {
        const label = labelFor(field);
        const text = fieldErrors[field];
        return label ? `${label}: ${text}` : text;
      });
      return { message: parts.join(" "), fieldErrors };
    }
  }

  if (Array.isArray(data)) {
    const messages = flattenMessages(data)
      .map((m) => humanizeFieldMessage("non_field_errors", m))
      .filter(Boolean);
    if (messages.length) {
      return { message: messages.join(" "), fieldErrors: {} };
    }
  }

  const status = axiosLike?.response?.status;
  if (status === 401) {
    return {
      message: "Your session has expired. Please sign in again.",
      fieldErrors: {},
    };
  }
  if (status === 403) {
    return {
      message: "You do not have permission to do that.",
      fieldErrors: {},
    };
  }
  if (status === 404) {
    return {
      message: "We could not find that item. Refresh the page and try again.",
      fieldErrors: {},
    };
  }
  if (status === 429) {
    return {
      message: "Too many requests. Please wait a moment and try again.",
      fieldErrors: {},
    };
  }
  if (status && status >= 500) {
    return { message: addPeriod(fallback), fieldErrors: {} };
  }

  const rawMessage = typeof axiosLike?.message === "string" ? axiosLike.message : "";
  if (
    axiosLike?.code === "ERR_NETWORK" ||
    /network error|failed to fetch|load failed/i.test(rawMessage)
  ) {
    return {
      message:
        "We could not connect to the server. Check your internet connection and try again.",
      fieldErrors: {},
    };
  }
  if (
    axiosLike?.code === "ECONNABORTED" ||
    /timeout/i.test(rawMessage)
  ) {
    return { message: "The request took too long. Please try again.", fieldErrors: {} };
  }

  return { message: addPeriod(fallback), fieldErrors: {} };
}

/** Backwards-compatible string-only helper for toasts and page-level alerts. */
export function apiErrorMessage(err: unknown, fallback: string): string {
  return parseApiError(err, fallback).message;
}
