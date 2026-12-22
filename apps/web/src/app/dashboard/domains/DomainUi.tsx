"use client";

import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  CheckmarkCircle02Icon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";
import type { StatusTone } from "./utils";

export function ToneBadge({
  tone,
  children,
}: {
  tone: StatusTone;
  children: ReactNode;
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function InlineAlert({
  tone = "danger",
  role = "alert",
  children,
  action,
}: {
  tone?: StatusTone;
  role?: "alert" | "status";
  children: ReactNode;
  action?: ReactNode;
}) {
  const icon =
    tone === "success"
      ? CheckmarkCircle02Icon
      : tone === "warning" || tone === "danger"
      ? AlertCircleIcon
      : null;
  return (
    <div className={`dom-alert dom-alert--${tone}`} role={role}>
      {icon && (
        <HugeiconsIcon
          icon={icon}
          size={17}
          style={{ flexShrink: 0, marginTop: 2 }}
        />
      )}
      <div className="dom-alert__body">
        <div className="dom-alert__text">{children}</div>
        {action && <div className="dom-alert__action">{action}</div>}
      </div>
    </div>
  );
}

export function FieldError({
  id,
  message,
}: {
  id?: string;
  message?: string;
}) {
  if (!message) return null;
  return (
    <p className="dom-field-error" id={id}>
      {message}
    </p>
  );
}

export function LoadingRow({ children }: { children: ReactNode }) {
  return (
    <div className="dom-loading" role="status">
      <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" />
      <span>{children}</span>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
}: {
  icon?: React.ComponentProps<typeof HugeiconsIcon>["icon"];
  title?: string;
  description: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}) {
  if (compact) {
    return (
      <div className="dom-empty dom-empty--compact">
        {icon && (
          <HugeiconsIcon
            icon={icon}
            size={18}
            strokeWidth={1.6}
            color="var(--text-muted)"
            style={{ flexShrink: 0 }}
          />
        )}
        <div>{description}</div>
      </div>
    );
  }
  return (
    <div className="dom-empty">
      {icon && (
        <HugeiconsIcon
          icon={icon}
          size={34}
          strokeWidth={1.5}
          color="var(--text-muted)"
        />
      )}
      {title && <h3>{title}</h3>}
      <p>{description}</p>
      {action && <div className="dom-empty__action">{action}</div>}
    </div>
  );
}
