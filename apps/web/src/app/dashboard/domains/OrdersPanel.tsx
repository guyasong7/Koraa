"use client";

import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  Loading03Icon,
  Refresh01Icon,
  ShoppingCart01Icon,
} from "@hugeicons/core-free-icons";
import {
  domainApi,
  type DomainOrder,
  type DomainPayResult,
} from "@/lib/api";
import { removeDomainFromCart } from "@/lib/domainCart";
import { toast } from "@/lib/toast";
import OrderPayControl from "./OrderPayControl";
import {
  apiError,
  fmtDate,
  fmtDateTime,
  fmtXaf,
  kindLabel,
  orderStatusMeta,
} from "./utils";

export default function OrdersPanel({
  orders,
  loading,
  error,
  defaultPhone,
  onChanged,
  onOpenDomain,
  onGoBuy,
}: {
  orders: DomainOrder[];
  loading: boolean;
  error?: string;
  defaultPhone: string;
  onChanged: () => Promise<unknown> | void;
  onOpenDomain?: (domainId: string) => void;
  onGoBuy?: () => void;
}) {
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const clearCartForOrder = (order: Pick<DomainOrder, "kind" | "domain">) => {
    if (order.kind === "register" || order.kind === "transfer") {
      removeDomainFromCart(order.domain, order.kind);
    }
  };

  const handleRetry = async (order: DomainOrder) => {
    setRetryingId(order.id);
    try {
      const { data } = await domainApi.retryOrder(order.id);
      if (data.status === "completed") {
        clearCartForOrder(order);
        toast.success(`${data.domain} is ready.`);
      } else if (data.status === "provisioning_failed") {
        toast.error(data.error_message || "Provisioning failed again.");
      } else {
        toast.message("Provisioning attempt finished.");
      }
      await Promise.resolve(onChanged());
    } catch (err) {
      toast.error(apiError(err, "Could not retry provisioning."));
    } finally {
      setRetryingId(null);
    }
  };

  const handlePaySuccess = async (data: DomainPayResult, order: DomainOrder) => {
    clearCartForOrder(order);
    toast.success(data.message || "Payment confirmed and your domain is ready.");
    await Promise.resolve(onChanged());
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div>
        <h2 style={{ margin: "0 0 4px", fontSize: 20, fontWeight: 700 }}>
          Domain orders
        </h2>
        <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)", lineHeight: 1.5 }}>
          Registrations, transfers and renewals you have started. Unpaid orders can be
          completed here at any time.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            padding: "12px 14px",
            borderRadius: 10,
            border: "1px solid color-mix(in srgb, var(--danger) 40%, var(--border))",
            background: "color-mix(in srgb, var(--danger) 8%, var(--surface-900))",
            display: "flex",
            gap: 10,
            alignItems: "flex-start",
            fontSize: 14,
          }}
        >
          <HugeiconsIcon icon={AlertCircleIcon} size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            color: "var(--text-muted)",
            fontSize: 14,
            padding: "24px 0",
          }}
        >
          <HugeiconsIcon icon={Loading03Icon} size={17} className="spin" />
          Loading orders…
        </div>
      ) : orders.length === 0 ? (
        <div
          style={{
            padding: "44px 24px",
            borderRadius: 14,
            border: "1px dashed var(--border)",
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 10,
          }}
        >
          <HugeiconsIcon
            icon={ShoppingCart01Icon}
            size={34}
            strokeWidth={1.5}
            color="var(--text-muted)"
          />
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>No domain orders yet</h3>
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)", maxWidth: 420 }}>
            Search for a domain or transfer one you already own to get started.
          </p>
          {onGoBuy && (
            <button
              type="button"
              className="btn btn-primary"
              style={{ marginTop: 6 }}
              onClick={onGoBuy}
            >
              Buy or transfer a domain
            </button>
          )}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {orders.map((order) => {
            const meta = orderStatusMeta(order.status);
            const retrying = retryingId === order.id;
            return (
              <div
                key={order.id}
                style={{
                  padding: 18,
                  borderRadius: 14,
                  border: "1px solid var(--border)",
                  background: "var(--surface-900)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 14,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 14,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        flexWrap: "wrap",
                      }}
                    >
                      <span style={{ fontSize: 16, fontWeight: 700, overflowWrap: "anywhere" }}>
                        {order.domain}
                      </span>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          padding: "2px 9px",
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 600,
                          color: meta.color,
                          background: meta.bg,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {meta.label}
                      </span>
                    </div>
                    <div
                      style={{
                        marginTop: 4,
                        fontSize: 13,
                        color: "var(--text-muted)",
                      }}
                    >
                      {kindLabel(order.kind)} · {order.years} year
                      {order.years === 1 ? "" : "s"} · Created{" "}
                      {fmtDate(order.created_at)}
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 17, fontWeight: 700 }}>
                      {fmtXaf(order.amount, order.currency)}
                    </div>
                    {order.completed_at && (
                      <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                        Completed {fmtDateTime(order.completed_at)}
                      </div>
                    )}
                  </div>
                </div>

                {order.error_message && order.status !== "failed" && (
                  <div
                    role="alert"
                    style={{
                      padding: "10px 12px",
                      borderRadius: 10,
                      border: "1px solid color-mix(in srgb, var(--danger) 35%, var(--border))",
                      background: "color-mix(in srgb, var(--danger) 7%, var(--surface-850))",
                      display: "flex",
                      gap: 9,
                      alignItems: "flex-start",
                      fontSize: 13,
                      lineHeight: 1.5,
                    }}
                  >
                    <HugeiconsIcon
                      icon={AlertCircleIcon}
                      size={16}
                      style={{ flexShrink: 0, marginTop: 2 }}
                    />
                    <span>{order.error_message}</span>
                  </div>
                )}

                {order.status === "completed" ? (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 13,
                        color: "var(--success-text)",
                        fontWeight: 600,
                      }}
                    >
                      <HugeiconsIcon icon={CheckmarkCircle02Icon} size={16} />
                      Order complete
                    </span>
                    {order.registered_domain && onOpenDomain && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => onOpenDomain(order.registered_domain!)}
                      >
                        Manage domain
                        <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
                      </button>
                    )}
                  </div>
                ) : order.status === "provisioning_failed" ? (
                  <div
                    style={{
                      display: "flex",
                      gap: 10,
                      alignItems: "center",
                      flexWrap: "wrap",
                    }}
                  >
                    {order.can_retry ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => handleRetry(order)}
                        disabled={retrying}
                      >
                        <HugeiconsIcon
                          icon={retrying ? Loading03Icon : Refresh01Icon}
                          size={14}
                          className={retrying ? "spin" : undefined}
                        />
                        {retrying ? "Retrying…" : "Retry provisioning"}
                      </button>
                    ) : (
                      <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
                        This order needs a support review before it can be retried.
                      </span>
                    )}
                    {order.registered_domain && onOpenDomain && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onOpenDomain(order.registered_domain!)}
                      >
                        Manage domain
                      </button>
                    )}
                  </div>
                ) : (
                  <div
                    style={{
                      paddingTop: 14,
                      borderTop: "1px solid var(--border)",
                    }}
                  >
                    <OrderPayControl
                      order={order}
                      defaultPhone={defaultPhone}
                      onUpdated={onChanged}
                      onSuccess={(data) => handlePaySuccess(data, order)}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
