"use client";

import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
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
  EmptyState,
  InlineAlert,
  LoadingRow,
  ToneBadge,
} from "./DomainUi";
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
    <div className="dom-stack">
      <div className="dom-section-head">
        <div>
          <h2>Domain orders</h2>
          <p>
            Registrations, transfers and renewals you have started. Unpaid
            orders can be completed here at any time.
          </p>
        </div>
      </div>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      {loading ? (
        <LoadingRow>Loading orders…</LoadingRow>
      ) : orders.length === 0 ? (
        <EmptyState
          icon={ShoppingCart01Icon}
          title="No domain orders yet"
          description="Search for a domain or transfer one you already own to get started."
          action={
            onGoBuy ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={onGoBuy}
              >
                Buy or transfer a domain
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="dom-order-list">
          {orders.map((order) => {
            const meta = orderStatusMeta(order.status);
            const retrying = retryingId === order.id;
            return (
              <article key={order.id} className="dom-order-card">
                <div className="dom-order-card__top">
                  <div style={{ minWidth: 0 }}>
                    <div className="dom-order-card__title-row">
                      <span className="dom-order-card__domain">
                        {order.domain}
                      </span>
                      <ToneBadge tone={meta.tone}>{meta.label}</ToneBadge>
                    </div>
                    <div className="dom-order-card__meta">
                      {kindLabel(order.kind)} · {order.years} year
                      {order.years === 1 ? "" : "s"} · Created{" "}
                      {fmtDate(order.created_at)}
                    </div>
                  </div>
                  <div className="dom-order-card__amount">
                    {fmtXaf(order.amount, order.currency)}
                    {order.completed_at && (
                      <div className="dom-order-card__time">
                        Completed {fmtDateTime(order.completed_at)}
                      </div>
                    )}
                  </div>
                </div>

                {order.error_message && order.status !== "failed" && (
                  <InlineAlert tone="danger">{order.error_message}</InlineAlert>
                )}

                {order.status === "completed" ? (
                  <div className="dom-order-card__status-row">
                    <span className="dom-order-done">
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
                  <div className="dom-order-card__status-row">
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
                      <span className="dom-order-card__meta">
                        This order needs a support review before it can be
                        retried.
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
                  <div className="dom-order-card__footer">
                    <OrderPayControl
                      order={order}
                      defaultPhone={defaultPhone}
                      onUpdated={onChanged}
                      onSuccess={(data) => handlePaySuccess(data, order)}
                    />
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
