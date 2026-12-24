"use client";

import { useEffect, useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  InformationCircleIcon,
  CheckmarkCircle02Icon,
  Loading03Icon,
  Cancel01Icon,
} from "@hugeicons/core-free-icons";
import { adsApi } from "@/lib/adsApi";

export type Tone = "success" | "warning" | "danger" | "neutral" | "brand";

export function formatMoney(
  value: string | number | null | undefined,
  currency = "XAF",
  opts: { compact?: boolean } = {},
): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = Number(value);
  if (!Number.isFinite(num)) return `${value} ${currency}`;
  const abs = Math.abs(num);
  const formatted = opts.compact && abs >= 1_000_000
    ? `${(num / 1_000_000).toLocaleString("en-GB", { maximumFractionDigits: 1 })}M`
    : num.toLocaleString("en-GB", { maximumFractionDigits: 2 });
  return `${formatted} ${currency}`;
}

export function formatNumber(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  return num.toLocaleString("en-GB");
}

export function formatPercent(value: number | string | null | undefined, digits = 2): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return "—";
  return `${(num * 100).toFixed(digits)}%`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function formatDateTime(value: string | null | undefined): string {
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

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Convert a JS Date / ISO string to a `datetime-local` input value. */
export function toLocalInput(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

// ── Status presentation ─────────────────────────────────────────────────────

export function requestStatusMeta(status: string): { label: string; tone: Tone } {
  switch (status) {
    case "pending_review":
      return { label: "Pending review", tone: "warning" };
    case "changes_requested":
      return { label: "Changes requested", tone: "warning" };
    case "approved":
      return { label: "Approved — ready to launch", tone: "brand" };
    case "launched":
      return { label: "Launched", tone: "success" };
    case "rejected":
      return { label: "Rejected", tone: "danger" };
    case "cancelled":
      return { label: "Cancelled", tone: "neutral" };
    default:
      return { label: status.replace(/_/g, " "), tone: "neutral" };
  }
}

export function campaignStatusMeta(status: string): { label: string; tone: Tone } {
  switch (status) {
    case "draft":
      return { label: "Draft", tone: "neutral" };
    case "publishing":
      return { label: "Publishing", tone: "brand" };
    case "paused":
      return { label: "Paused", tone: "warning" };
    case "active":
      return { label: "Active", tone: "success" };
    case "paused_daily_limit":
      return { label: "Paused — daily limit", tone: "warning" };
    case "completed":
      return { label: "Completed", tone: "neutral" };
    case "stopped":
      return { label: "Stopped", tone: "neutral" };
    case "failed":
      return { label: "Needs attention", tone: "danger" };
    default:
      return { label: status.replace(/_/g, " "), tone: "neutral" };
  }
}

export function topupStatusMeta(status: string): { label: string; tone: Tone } {
  switch (status) {
    case "initiated":
      return { label: "Starting…", tone: "warning" };
    case "pending":
      return { label: "Awaiting approval", tone: "warning" };
    case "successful":
      return { label: "Successful", tone: "success" };
    case "failed":
      return { label: "Failed", tone: "danger" };
    case "expired":
      return { label: "Expired", tone: "danger" };
    case "unresolved":
      return { label: "Under review", tone: "warning" };
    default:
      return { label: status.replace(/_/g, " "), tone: "neutral" };
  }
}

export function transactionStatusMeta(status: string): { label: string; tone: Tone } {
  switch (status) {
    case "completed":
      return { label: "Completed", tone: "success" };
    case "pending":
      return { label: "Pending", tone: "warning" };
    case "failed":
      return { label: "Failed", tone: "danger" };
    case "unresolved":
      return { label: "Unresolved", tone: "warning" };
    default:
      return { label: status, tone: "neutral" };
  }
}

export function invoiceStatusMeta(status: string): { label: string; tone: Tone } {
  switch (status) {
    case "paid":
      return { label: "Paid", tone: "success" };
    case "issued":
      return { label: "Issued", tone: "brand" };
    case "void":
      return { label: "Void", tone: "neutral" };
    default:
      return { label: status, tone: "neutral" };
  }
}

export function approvalStatusMeta(status: string): { label: string; tone: Tone } {
  switch (status) {
    case "approved":
      return { label: "Approved", tone: "success" };
    case "rejected":
      return { label: "Rejected", tone: "danger" };
    case "changes_requested":
      return { label: "Changes requested", tone: "warning" };
    case "pending":
      return { label: "Pending", tone: "warning" };
    default:
      return { label: status.replace(/_/g, " "), tone: "neutral" };
  }
}

export function destinationTypeLabel(type: string): string {
  switch (type) {
    case "product":
      return "Product";
    case "storefront":
      return "Storefront";
    case "external_url":
      return "External website";
    default:
      return type;
  }
}

export function callToActionLabel(value: string): string {
  switch (value) {
    case "LEARN_MORE":
      return "Learn more";
    case "SHOP_NOW":
      return "Shop now";
    case "SIGN_UP":
      return "Sign up";
    case "CONTACT_US":
      return "Contact us";
    case "GET_OFFER":
      return "Get offer";
    case "ORDER_NOW":
      return "Order now";
    default:
      return value;
  }
}

export function placementLabel(key: string): string {
  const map: Record<string, string> = {
    facebook_feed: "Facebook Feed",
    facebook_stories: "Facebook Stories",
    facebook_reels: "Facebook Reels",
    instagram_feed: "Instagram Feed",
    instagram_stories: "Instagram Stories",
    instagram_reels: "Instagram Reels",
    whatsapp_status: "WhatsApp Status",
  };
  return map[key] ?? key.replace(/_/g, " ");
}

// ── Primitives ──────────────────────────────────────────────────────────────

export function ToneBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function InlineAlert({
  tone = "danger",
  role = "alert",
  children,
  action,
}: {
  tone?: Tone;
  role?: "alert" | "status";
  children: ReactNode;
  action?: ReactNode;
}) {
  const icon =
    tone === "success"
      ? CheckmarkCircle02Icon
      : tone === "warning" || tone === "danger"
      ? Alert02Icon
      : tone === "brand" || tone === "neutral"
      ? InformationCircleIcon
      : null;
  return (
    <div className={`ads-alert ads-alert--${tone}`} role={role}>
      {icon && (
        <HugeiconsIcon icon={icon} size={17} style={{ flexShrink: 0, marginTop: 2 }} />
      )}
      <div className="ads-alert__body">
        <div className="ads-alert__text">{children}</div>
        {action && <div className="ads-actions">{action}</div>}
      </div>
    </div>
  );
}

export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="ads-field-error">{message}</p>;
}

export function LoadingBlock({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="ads-loading" role="status">
      <HugeiconsIcon icon={Loading03Icon} size={17} className="spin" />
      <span>{label}</span>
    </div>
  );
}

export function SpinIcon({ size = 15 }: { size?: number }) {
  return <HugeiconsIcon icon={Loading03Icon} size={size} className="spin" />;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ComponentProps<typeof HugeiconsIcon>["icon"];
  title?: string;
  description: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="ads-empty">
      {icon && (
        <HugeiconsIcon
          icon={icon}
          size={32}
          strokeWidth={1.5}
          color="var(--text-muted)"
        />
      )}
      {title && <h3>{title}</h3>}
      <p>{description}</p>
      {action && <div className="ads-actions">{action}</div>}
    </div>
  );
}

export function Panel({
  title,
  description,
  action,
  children,
  subtle = false,
}: {
  title?: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  subtle?: boolean;
}) {
  return (
    <section className={`ads-panel${subtle ? " ads-panel--subtle" : ""}`}>
      {(title || description || action) && (
        <div className="ads-panel__head">
          <div>
            {title && <h2 className="ads-panel__title">{title}</h2>}
            {description && <p className="ads-panel__desc">{description}</p>}
          </div>
          {action && <div className="ads-actions">{action}</div>}
        </div>
      )}
      <div className="ads-panel__body">{children}</div>
    </section>
  );
}

export function StatCard({
  label,
  value,
  sub,
  icon,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: React.ComponentProps<typeof HugeiconsIcon>["icon"];
}) {
  return (
    <div className="ads-stat">
      <span className="ads-stat__label">
        {icon && <HugeiconsIcon icon={icon} size={15} color="var(--brand-text)" />}
        {label}
      </span>
      <span className="ads-stat__value">{value}</span>
      {sub && <span className="ads-stat__sub">{sub}</span>}
    </div>
  );
}

export function KeyValue({
  items,
}: {
  items: Array<{ label: string; value: ReactNode; full?: boolean }>;
}) {
  return (
    <div className="ads-kv">
      {items.map((item, index) => (
        <div
          className="ads-kv__item"
          key={`${item.label}-${index}`}
          style={item.full ? { gridColumn: "1 / -1" } : undefined}
        >
          <span className="ads-kv__label">{item.label}</span>
          <span className="ads-kv__value">{item.value}</span>
        </div>
      ))}
    </div>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="ads-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`ads-modal${wide ? " ads-modal--wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="ads-modal__head">
          <div>
            <h2 className="ads-modal__title">{title}</h2>
            {subtitle && <p className="ads-modal__sub">{subtitle}</p>}
          </div>
          <button
            type="button"
            className="ads-modal__close"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={18} />
          </button>
        </div>
        <div className="ads-modal__body">{children}</div>
        {footer && <div className="ads-modal__foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Pagination({
  page,
  count,
  pageSize,
  onPage,
}: {
  page: number;
  count: number;
  pageSize: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(count / pageSize));
  if (count <= pageSize) {
    return (
      <div className="ads-pagination">
        <span>
          {count} {count === 1 ? "record" : "records"}
        </span>
      </div>
    );
  }
  return (
    <div className="ads-pagination">
      <span>
        Page {page} of {pages} · {count} records
      </span>
      <div className="ads-actions">
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}

// ── Authenticated media preview ─────────────────────────────────────────────

export function useAdMediaUrl(mediaId: string | null | undefined) {
  const [state, setState] = useState<{ url: string | null; error: boolean; loading: boolean }>({
    url: null,
    error: false,
    loading: !!mediaId,
  });

  useEffect(() => {
    if (!mediaId) {
      setState({ url: null, error: false, loading: false });
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    setState({ url: null, error: false, loading: true });
    adsApi
      .mediaBlob(mediaId)
      .then((response) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(response.data);
        setState({ url: objectUrl, error: false, loading: false });
      })
      .catch(() => {
        if (!cancelled) setState({ url: null, error: true, loading: false });
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [mediaId]);

  return state;
}

export function MediaPreview({
  mediaId,
  kind,
  thumb = false,
  controls = false,
}: {
  mediaId: string | null | undefined;
  kind: "image" | "video";
  thumb?: boolean;
  controls?: boolean;
}) {
  const { url, error, loading } = useAdMediaUrl(mediaId);
  if (!mediaId) {
    return (
      <div
        className={`ads-media-preview${thumb ? " ads-media-preview--thumb" : ""}`}
        aria-label="No creative uploaded"
      >
        <HugeiconsIcon
          icon={InformationCircleIcon}
          size={thumb ? 18 : 26}
          color="var(--text-muted)"
        />
      </div>
    );
  }
  if (loading) {
    return (
      <div className={`ads-media-preview${thumb ? " ads-media-preview--thumb" : ""}`}>
        <HugeiconsIcon
          icon={Loading03Icon}
          size={thumb ? 16 : 22}
          className="spin"
          color="var(--text-muted)"
        />
      </div>
    );
  }
  if (error || !url) {
    return (
      <div className={`ads-media-preview${thumb ? " ads-media-preview--thumb" : ""}`}>
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
          {thumb ? "—" : "Preview unavailable"}
        </span>
      </div>
    );
  }
  if (kind === "video") {
    return (
      <div className={`ads-media-preview${thumb ? " ads-media-preview--thumb" : ""}`}>
        <video
          src={url}
          controls={controls && !thumb}
          muted={!controls || thumb}
          playsInline
          preload="metadata"
        />
      </div>
    );
  }
  return (
    <div className={`ads-media-preview${thumb ? " ads-media-preview--thumb" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="Ad creative preview" />
    </div>
  );
}

// ── Small shared widgets ────────────────────────────────────────────────────

export function FormField({
  label,
  optional,
  hint,
  error,
  children,
  full = false,
}: {
  label: string;
  optional?: boolean;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  full?: boolean;
}) {
  return (
    <label className={`ads-field${full ? " ads-span-full" : ""}`}>
      <span className="ads-label">
        <span>{label}</span>
        {optional && <span className="ads-label__optional">Optional</span>}
      </span>
      {children}
      {hint && !error && <span className="ads-hint">{hint}</span>}
      <FieldError message={error} />
    </label>
  );
}

export function ReadOnlyField({
  label,
  children,
  full = false,
}: {
  label: string;
  children: ReactNode;
  full?: boolean;
}) {
  return (
    <div className={`ads-field${full ? " ads-span-full" : ""}`}>
      <span className="ads-label">{label}</span>
      <div className="ads-kv__value">{children}</div>
    </div>
  );
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia(query);
    const update = () => setMatches(mql.matches);
    update();
    mql.addEventListener?.("change", update);
    return () => mql.removeEventListener?.("change", update);
  }, [query]);
  return matches;
}
