"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  CheckmarkCircle02Icon,
  Loading03Icon,
  Refresh01Icon,
} from "@hugeicons/core-free-icons";
import { domainApi, type DomainOrder, type DomainPayResult } from "@/lib/api";
import { isPlausibleMsisdn } from "@/lib/momo";
import { toast } from "@/lib/toast";
import { apiError, fmtXaf } from "./utils";

const POLL_INTERVAL_MS = 4000;
const POLL_TIMEOUT_MS = 3 * 60 * 1000;

type Phase = "idle" | "polling" | "success" | "failed" | "unknown";

export default function OrderPayControl({
  order,
  defaultPhone = "",
  autoStart = false,
  onUpdated,
  onSuccess,
}: {
  order: DomainOrder;
  defaultPhone?: string;
  /** Immediately start the charge on mount when a plausible phone is present. */
  autoStart?: boolean;
  /** Refresh parent lists after a status change. */
  onUpdated?: () => void;
  /** Fired once when the order completes. */
  onSuccess?: (data: DomainPayResult) => void;
}) {
  const [phone, setPhone] = useState(defaultPhone);
  const [phase, setPhase] = useState<Phase>(
    order.status === "completed" ? "success" : "idle"
  );
  const [message, setMessage] = useState(
    order.status === "completed"
      ? "Payment confirmed and your domain is ready."
      : ""
  );
  const [error, setError] = useState(
    order.status === "provisioning_failed"
      ? order.error_message || "Payment confirmed, but provisioning needs attention."
      : order.status === "failed"
      ? order.error_message || "The payment was not completed."
      : ""
  );
  const [lastData, setLastData] = useState<DomainPayResult | null>(null);
  const [starting, setStarting] = useState(false);
  const [checking, setChecking] = useState(false);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generationRef = useRef(0);
  const updatedRef = useRef(onUpdated);
  const successRef = useRef(onSuccess);
  updatedRef.current = onUpdated;
  successRef.current = onSuccess;
  const autoStartedRef = useRef(false);
  const startPaymentRef = useRef<() => Promise<void>>(async () => {});

  const stopPolling = useCallback(() => {
    generationRef.current += 1;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => stopPolling, [stopPolling]);

  const applyResult = useCallback(
    (data: DomainPayResult): boolean => {
      setLastData(data);
      if (data.status === "completed") {
        stopPolling();
        setPhase("success");
        setMessage(data.message || "Payment confirmed and your domain is ready.");
        setError("");
        updatedRef.current?.();
        successRef.current?.(data);
        return true;
      }
      if (data.status === "provisioning_failed") {
        stopPolling();
        setPhase("failed");
        setError(
          data.error ||
            data.message ||
            "Payment confirmed, but provisioning needs attention."
        );
        updatedRef.current?.();
        return true;
      }
      if (data.status === "failed") {
        stopPolling();
        setPhase("failed");
        setError(
          data.error ||
            data.message ||
            "The payment was not completed. You can try again."
        );
        updatedRef.current?.();
        return true;
      }
      if (data.message) setMessage(data.message);
      return false;
    },
    [stopPolling]
  );

  const verifyOnce = useCallback(
    async (generation: number): Promise<boolean> => {
      try {
        const { data } = await domainApi.verifyOrder(order.id);
        if (generation !== generationRef.current) return true;
        return applyResult(data);
      } catch (err: any) {
        if (generation !== generationRef.current) return true;
        const status = err?.response?.status;
        if (status === 404) {
          stopPolling();
          setPhase("failed");
          setError(apiError(err, "Order not found."));
          return true;
        }
        // Network hiccup or gateway 5xx: money may still be moving, keep waiting.
        return false;
      }
    },
    [applyResult, order.id, stopPolling]
  );

  const startPolling = useCallback(
    (initialMessage?: string) => {
      stopPolling();
      const generation = ++generationRef.current;
      const started = Date.now();
      setPhase("polling");
      if (initialMessage) setMessage(initialMessage);
      else setMessage("Waiting for approval on your phone.");

      const tick = async () => {
        if (generation !== generationRef.current) return;
        if (Date.now() - started > POLL_TIMEOUT_MS) {
          setPhase("unknown");
          setMessage(
            "We have not received confirmation yet. If you approved the prompt, check the status again in a moment — your order will finish automatically."
          );
          return;
        }
        const done = await verifyOnce(generation);
        if (!done && generation === generationRef.current) {
          timerRef.current = setTimeout(tick, POLL_INTERVAL_MS);
        }
      };
      timerRef.current = setTimeout(tick, 3000);
    },
    [stopPolling, verifyOnce]
  );

  const startPayment = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!isPlausibleMsisdn(phone)) {
      setError("Enter a valid Cameroonian mobile money number, e.g. 670 00 00 00.");
      return;
    }
    setStarting(true);
    setError("");
    stopPolling();
    try {
      const { data } = await domainApi.payOrder(order.id, phone.trim());
      setLastData(data);
      if (data.status === "completed") {
        setPhase("success");
        setMessage(data.message || "Payment confirmed and your domain is ready.");
        updatedRef.current?.();
        successRef.current?.(data);
        return;
      }
      if (data.status === "failed") {
        setPhase("failed");
        setError(data.error || data.message || "The payment was not completed.");
        updatedRef.current?.();
        return;
      }
      startPolling(
        data.message || "Payment initiated. Approve the prompt on your phone."
      );
    } catch (err) {
      setPhase("failed");
      setError(apiError(err, "The payment could not be started. Please try again."));
      updatedRef.current?.();
    } finally {
      setStarting(false);
    }
  };

  startPaymentRef.current = startPayment;

  useEffect(() => {
    if (!autoStart || autoStartedRef.current) return;
    if (!isPlausibleMsisdn(defaultPhone)) return;
    if (!["pending", "awaiting_payment", "failed"].includes(order.status)) return;
    autoStartedRef.current = true;
    void startPaymentRef.current();
  }, [autoStart, defaultPhone, order.status]);

  const manualCheck = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const { data } = await domainApi.verifyOrder(order.id);
      const terminal = applyResult(data);
      if (!terminal) {
        if (phase === "unknown" || phase === "idle") {
          startPolling(data.message || "Still waiting for payment confirmation.");
        } else {
          setMessage(data.message || message);
        }
      }
    } catch (err) {
      toast.error(apiError(err, "Could not check the order status."));
    } finally {
      setChecking(false);
    }
  };

  if (phase === "success") {
    return (
      <div
        style={{
          padding: "14px 16px",
          borderRadius: 12,
          border: "1px solid color-mix(in srgb, var(--success) 40%, var(--border))",
          background: "color-mix(in srgb, var(--success) 8%, var(--surface-900))",
          display: "flex",
          gap: 10,
          alignItems: "flex-start",
          fontSize: 14,
          lineHeight: 1.5,
        }}
      >
        <HugeiconsIcon icon={CheckmarkCircle02Icon} size={18} style={{ flexShrink: 0, marginTop: 2 }} />
        <span>{message || "Payment confirmed and your domain is ready."}</span>
      </div>
    );
  }

  const paidAlready =
    lastData?.settled === true ||
    ["paid", "provisioning", "provisioning_failed"].includes(order.status);
  const canCheck =
    order.status === "awaiting_payment" ||
    order.status === "pending" ||
    order.status === "paid" ||
    order.status === "provisioning" ||
    !!order.transaction_id;

  if (phase === "polling") {
    return (
      <div
        style={{
          padding: "14px 16px",
          borderRadius: 12,
          border: "1px solid var(--border)",
          background: "var(--surface-850)",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
          <HugeiconsIcon icon={Loading03Icon} size={18} className="spin" style={{ flexShrink: 0 }} />
          <span>{message || "Waiting for approval on your phone."}</span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={manualCheck}
            disabled={checking}
          >
            {checking ? "Checking…" : "Check now"}
          </button>
        </div>
      </div>
    );
  }

  if (phase === "unknown") {
    return (
      <div
        style={{
          padding: "14px 16px",
          borderRadius: 12,
          border: "1px solid color-mix(in srgb, var(--warning) 40%, var(--border))",
          background: "color-mix(in srgb, var(--warning) 8%, var(--surface-900))",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, lineHeight: 1.5 }}>
          <HugeiconsIcon icon={AlertCircleIcon} size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{message}</span>
        </div>
        <div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={manualCheck}
            disabled={checking}
          >
            {checking ? "Checking…" : "Check status"}
          </button>
        </div>
      </div>
    );
  }

  if (phase === "failed") {
    return (
      <div
        style={{
          padding: "14px 16px",
          borderRadius: 12,
          border: "1px solid color-mix(in srgb, var(--danger) 40%, var(--border))",
          background: "color-mix(in srgb, var(--danger) 8%, var(--surface-900))",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <div role="alert" style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, lineHeight: 1.5 }}>
          <HugeiconsIcon icon={AlertCircleIcon} size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {!paidAlready && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setPhase("idle");
                setError("");
              }}
            >
              Try another payment
            </button>
          )}
          {canCheck && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={manualCheck}
              disabled={checking}
            >
              <HugeiconsIcon icon={Refresh01Icon} size={14} />
              {checking ? "Checking…" : "Check status"}
            </button>
          )}
        </div>
      </div>
    );
  }

  // Idle / ready to pay
  if (order.status === "completed") {
    return null;
  }

  if (order.status === "provisioning_failed") {
    return (
      <div
        style={{
          padding: "14px 16px",
          borderRadius: 12,
          border: "1px solid color-mix(in srgb, var(--danger) 40%, var(--border))",
          background: "color-mix(in srgb, var(--danger) 8%, var(--surface-900))",
          display: "flex",
          gap: 10,
          alignItems: "flex-start",
          fontSize: 14,
          lineHeight: 1.5,
        }}
      >
        <HugeiconsIcon icon={AlertCircleIcon} size={18} style={{ flexShrink: 0, marginTop: 2 }} />
        <span>
          {error || "Payment confirmed, but provisioning needs attention."}
        </span>
      </div>
    );
  }

  return (
    <form
      onSubmit={startPayment}
      style={{ display: "flex", flexDirection: "column", gap: 10 }}
    >
      {error && (
        <p role="alert" style={{ margin: 0, color: "var(--danger-text)", fontSize: 14 }}>
          {error}
        </p>
      )}
      {["paid", "provisioning"].includes(order.status) ? (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 14 }}>
          <span style={{ color: "var(--text-secondary)" }}>
            Payment received. Waiting for the registrar to finish provisioning.
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={manualCheck}
            disabled={checking}
          >
            <HugeiconsIcon icon={Refresh01Icon} size={14} />
            {checking ? "Checking…" : "Check status"}
          </button>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div style={{ flex: "1 1 200px", minWidth: 0 }}>
            <label
              className="input-label"
              htmlFor={`pay-phone-${order.id}`}
              style={{ marginBottom: 4 }}
            >
              Mobile Money number
            </label>
            <input
              id={`pay-phone-${order.id}`}
              className="input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="6 70 00 00 00"
              inputMode="tel"
              autoComplete="tel-national"
              disabled={starting}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={starting}>
            {starting ? (
              <>
                <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" />
                Starting…
              </>
            ) : (
              `Pay ${fmtXaf(order.amount, order.currency)}`
            )}
          </button>
          {canCheck && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={manualCheck}
              disabled={checking || starting}
            >
              {checking ? "Checking…" : "Check status"}
            </button>
          )}
        </div>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--text-muted)", lineHeight: 1.45 }}>
        You will receive a Mobile Money approval prompt on your phone. Keep this page
        open while we confirm the payment.
      </p>
    </form>
  );
}
