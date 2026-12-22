import type { DomainOrderStatus, RegisteredDomain } from "@/lib/api";

export function apiError(err: any, fallback: string): string {
  const data = err?.response?.data;
  if (typeof data?.detail === "string" && data.detail) return data.detail;
  if (typeof data?.error === "string" && data.error) return data.error;
  if (typeof data === "string" && data) return data;
  if (data && typeof data === "object") {
    const first = Object.values(data).flat().find((v) => typeof v === "string");
    if (typeof first === "string" && first) return first;
  }
  if (err?.message && !String(err.message).startsWith("Request failed")) {
    return err.message;
  }
  return fallback;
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
  color: string;
  bg: string;
} {
  switch (status) {
    case "active":
      return { label: "Active", color: "#16a34a", bg: "rgba(34,197,94,0.12)" };
    case "pending":
      return { label: "Pending", color: "#d97706", bg: "rgba(245,158,11,0.12)" };
    case "transferring":
      return { label: "Transferring", color: "#2563eb", bg: "rgba(59,130,246,0.12)" };
    case "suspended":
      return { label: "Suspended", color: "#dc2626", bg: "rgba(239,68,68,0.12)" };
    case "expired":
      return { label: "Expired", color: "#dc2626", bg: "rgba(239,68,68,0.12)" };
    case "cancelled":
      return { label: "Cancelled", color: "#64748b", bg: "rgba(100,116,139,0.12)" };
    default:
      return { label: String(status), color: "#64748b", bg: "rgba(100,116,139,0.12)" };
  }
}

export function orderStatusMeta(status: DomainOrderStatus): {
  label: string;
  color: string;
  bg: string;
} {
  switch (status) {
    case "pending":
      return { label: "Pending", color: "#64748b", bg: "rgba(100,116,139,0.12)" };
    case "awaiting_payment":
      return { label: "Awaiting payment", color: "#d97706", bg: "rgba(245,158,11,0.12)" };
    case "paid":
      return { label: "Paid", color: "#2563eb", bg: "rgba(59,130,246,0.12)" };
    case "provisioning":
      return { label: "Provisioning", color: "#2563eb", bg: "rgba(59,130,246,0.12)" };
    case "completed":
      return { label: "Completed", color: "#16a34a", bg: "rgba(34,197,94,0.12)" };
    case "failed":
      return { label: "Failed", color: "#dc2626", bg: "rgba(239,68,68,0.12)" };
    case "provisioning_failed":
      return { label: "Provisioning failed", color: "#dc2626", bg: "rgba(239,68,68,0.12)" };
    default:
      return { label: String(status), color: "#64748b", bg: "rgba(100,116,139,0.12)" };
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
