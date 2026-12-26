"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Loading03Icon, Refresh01Icon } from "@hugeicons/core-free-icons";
import { domainApi, type DomainOrder, type DomainPayResult } from "@/lib/api";
import { isPlausibleMsisdn } from "@/lib/momo";
import { toast } from "@/lib/toast";
import posthog from "posthog-js";
import { FieldError, InlineAlert } from "./DomainUi";
import { apiError, fmtXaf, parseApiError } from "./utils";

const POLL_INTERVAL_MS = 4000;
const POLL_TIMEOUT_MS = 3 * 60 * 1000;
const PHONE_HINT = "Enter a valid Cameroonian mobile money number, such as 670 00 00 00.";

type Phase = "idle" | "polling" | "success" | "failed" | "unknown";

/** Remove raw gateway internals before a payment failure reaches the UI. */
function cleanPaymentFailure(message: string): string {
  const text = String(message || "").trim();
  const stripped = text.replace(/^Payment rejected:\s*/i, "").trim();
  if (/^Fapshi\b/i.test(stripped)) {
    return "The payment service could not start this charge. Please try again later or contact support.";
  }
  return stripped || text;
}

/** Turn phone-specific API failures into an inline, actionable field error. */
function phoneFailureMessage(message: string): string {
  const text = cleanPaymentFailure(message);
  if (!text || !/phone|mobile money|msisdn/i.test(text)) return "";
  return text;
}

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
  const initialError =
    order.status === "provisioning_failed"
      ? order.error_message || "Payment confirmed, but provisioning needs attention."
      : order.status === "failed"
      ? order.error_message || "The payment was not completed."
      : "";
  const friendlyInitialError = cleanPaymentFailure(initialError);
  const initialPhoneError =
    order.status === "failed" ? phoneFailureMessage(initialError) : "";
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
    initialPhoneError ? "" : friendlyInitialError
  );
  const [phoneError, setPhoneError] = useState(initialPhoneError);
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

  const focusPhoneInput = useCallback(() => {
    requestAnimationFrame(() => {
      const input = document.getElementById(`pay-phone-${order.id}`);
      if (input instanceof HTMLElement) input.focus();
    });
  }, [order.id]);

  const applyResult = useCallback(
    (data: DomainPayResult): boolean => {
      setLastData(data);
      if (data.status === "completed") {
        stopPolling();
        setPhase("success");
        setMessage(data.message || "Payment confirmed and your domain is ready.");
        setError("");
        setPhoneError("");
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
        const failure = cleanPaymentFailure(
          data.error ||
            data.message ||
            "The payment was not completed. You can try again."
        );
        const phoneFailure = phoneFailureMessage(failure);
        updatedRef.current?.();
        if (phoneFailure) {
          setPhase("idle");
          setError("");
          setPhoneError(phoneFailure);
          focusPhoneInput();
        } else {
          setPhase("failed");
          setError(failure);
          setPhoneError("");
        }
        return true;
      }
      if (data.message) setMessage(data.message);
      return false;
    },
    [focusPhoneInput, stopPolling]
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
      setPhoneError(PHONE_HINT);
      setError("");
      const input = document.getElementById(`pay-phone-${order.id}`);
      if (input instanceof HTMLElement) input.focus();
      return;
    }
    setStarting(true);
    setError("");
    setPhoneError("");
    stopPolling();
    try {
      const { data } = await domainApi.payOrder(order.id, phone.trim());
      posthog.capture("domain_order_payment_submitted", {
        order_id: order.id,
        status: data.status,
      });
      setLastData(data);
      if (data.status === "completed") {
        setPhase("success");
        setMessage(data.message || "Payment confirmed and your domain is ready.");
        updatedRef.current?.();
        successRef.current?.(data);
        return;
      }
      if (data.status === "failed") {
        const failure = cleanPaymentFailure(
          data.error || data.message || "The payment was not completed."
        );
        const phoneFailure = phoneFailureMessage(failure);
        updatedRef.current?.();
        if (phoneFailure) {
          setPhase("idle");
          setError("");
          setPhoneError(phoneFailure);
          focusPhoneInput();
        } else {
          setPhase("failed");
          setError(failure);
          setPhoneError("");
        }
        return;
      }
      startPolling(
        data.message || "Payment initiated. Approve the prompt on your phone."
      );
    } catch (err) {
      const parsed = parseApiError(
        err,
        "The payment could not be started. Please try again."
      );
      const message = cleanPaymentFailure(parsed.message);
      const phoneFailure =
        parsed.fieldErrors.phone || phoneFailureMessage(message);
      updatedRef.current?.();
      if (phoneFailure) {
        setPhase("idle");
        setError("");
        setPhoneError(phoneFailure);
        focusPhoneInput();
      } else {
        setPhase("failed");
        setError(message);
        setPhoneError("");
      }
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
      <InlineAlert tone="success" role="status">
        {message || "Payment confirmed and your domain is ready."}
      </InlineAlert>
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
      <InlineAlert
        tone="neutral"
        role="status"
        action={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={manualCheck}
            disabled={checking}
          >
            {checking ? "Checking…" : "Check now"}
          </button>
        }
      >
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 9,
          }}
        >
          <HugeiconsIcon
            icon={Loading03Icon}
            size={17}
            className="spin"
            style={{ flexShrink: 0 }}
          />
          <span>{message || "Waiting for approval on your phone."}</span>
        </span>
      </InlineAlert>
    );
  }

  if (phase === "unknown") {
    return (
      <InlineAlert
        tone="warning"
        action={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={manualCheck}
            disabled={checking}
          >
            {checking ? "Checking…" : "Check status"}
          </button>
        }
      >
        {message}
      </InlineAlert>
    );
  }

  if (phase === "failed") {
    return (
      <InlineAlert
        tone="danger"
        action={
          <>
            {!paidAlready && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setPhase("idle");
                  setError("");
                  setPhoneError("");
                  focusPhoneInput();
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
          </>
        }
      >
        {error}
      </InlineAlert>
    );
  }

  // Idle / ready to pay
  if (order.status === "completed") {
    return null;
  }

  if (order.status === "provisioning_failed") {
    return (
      <InlineAlert tone="danger">
        {error || "Payment confirmed, but provisioning needs attention."}
      </InlineAlert>
    );
  }

  const phoneInputId = `pay-phone-${order.id}`;
  const phoneErrorId = `${phoneInputId}-error`;
  const paying = ["paid", "provisioning"].includes(order.status);

  return (
    <form onSubmit={startPayment} className="dom-pay-form" noValidate>
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {paying ? (
        <div className="dom-pay-wait">
          <span>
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
        <div className="dom-pay-row">
          <div className="dom-pay-phone">
            <label className="input-label" htmlFor={phoneInputId}>
              Mobile Money number
            </label>
            <input
              id={phoneInputId}
              className={`input${phoneError ? " input-error" : ""}`}
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                if (phoneError) setPhoneError("");
              }}
              placeholder="6 70 00 00 00"
              inputMode="tel"
              autoComplete="tel-national"
              disabled={starting}
              aria-invalid={phoneError ? true : undefined}
              aria-describedby={phoneError ? phoneErrorId : undefined}
            />
            <FieldError id={phoneErrorId} message={phoneError} />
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
      <p className="dom-form-footnote">
        You will receive a Mobile Money approval prompt on your phone. Keep this
        page open while we confirm the payment.
      </p>
    </form>
  );
}
