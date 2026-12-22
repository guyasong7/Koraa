import type { DomainOrderStatus, RegisteredDomain } from "@/lib/api";
import {
  apiErrorMessage,
  parseApiError,
} from "@/lib/domainErrors";

export { parseApiError };
export type { ParsedApiError } from "@/lib/domainErrors";

export type StatusTone = "success" | "warning" | "danger" | "neutral" | "brand";

export function apiError(err: any, fallback: string): string {
  return apiErrorMessage(err, fallback);
}

export function fmtXaf(amount: number | string | null | undefined, currency = "XAF"): string {
  if (amount === null || amount === undefined || amount === "") return "—";
  const n = Number(amount);
  if (Number.isNaN(n)) return `${amount} ${currency}`;
  return `${n.toLocaleString("en-GB")} ${currency}`;
}

export function fmtDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function domainStatusMeta(status: RegisteredDomain["status"]): {
  label: string;
  tone: StatusTone;
} {
  switch (status) {
    case "active":
      return { label: "Active", tone: "success" };
    case "pending":
      return { label: "Pending", tone: "warning" };
    case "transferring":
      return { label: "Transferring", tone: "brand" };
    case "suspended":
      return { label: "Suspended", tone: "danger" };
    case "expired":
      return { label: "Expired", tone: "danger" };
    case "cancelled":
      return { label: "Cancelled", tone: "neutral" };
    default:
      return { label: String(status), tone: "neutral" };
  }
}

export function orderStatusMeta(status: DomainOrderStatus): {
  label: string;
  tone: StatusTone;
} {
  switch (status) {
    case "pending":
      return { label: "Pending", tone: "neutral" };
    case "awaiting_payment":
      return { label: "Awaiting payment", tone: "warning" };
    case "paid":
      return { label: "Paid", tone: "brand" };
    case "provisioning":
      return { label: "Provisioning", tone: "brand" };
    case "completed":
      return { label: "Completed", tone: "success" };
    case "failed":
      return { label: "Failed", tone: "danger" };
    case "provisioning_failed":
      return { label: "Provisioning failed", tone: "danger" };
    default:
      return { label: String(status), tone: "neutral" };
  }
}

export function kindLabel(kind: string): string {
  if (kind === "register") return "Registration";
  if (kind === "transfer") return "Transfer";
  if (kind === "renew") return "Renewal";
  return kind;
}

export function parseNameservers(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Extract a TLD price row matching a domain, longest suffix first. */
export function tldMatchesDomain(domain: string, tlds: string[]): string | null {
  const lower = domain.toLowerCase();
  const sorted = [...tlds].sort((a, b) => b.length - a.length);
  return sorted.find((tld) => lower.endsWith(`.${tld}`)) ?? null;
}
