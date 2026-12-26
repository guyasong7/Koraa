"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  CheckmarkCircle02Icon,
  Download01Icon,
  Loading03Icon,
  Refresh01Icon,
  SmartPhone01Icon,
} from "@hugeicons/core-free-icons";
import { templateApi, type TemplateDetail } from "@/lib/api";
import { useIsSignedIn } from "@/hooks/useIsSignedIn";
import { toast } from "@/lib/toast";
import posthog from "posthog-js";
import { apiErrorMessage } from "@/lib/apiErrors";
import {
  formatBytes,
  formatTemplatePrice,
  shortHash,
} from "./templateUtils";

const POLL_INTERVAL_MS = 4000;
const POLL_TIMEOUT_MS = 3 * 60 * 1000;

interface Props {
  template: TemplateDetail;
  /** Attach the purchase to a store when bought from the store's page. */
  storeId?: string;
  onChanged?: () => void;
}

export default function TemplatePurchasePanel({
  template,
  storeId,
  onChanged,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const signedIn = useIsSignedIn();
  const onChangedRef = useRef(onChanged);
  useEffect(() => {
    onChangedRef.current = onChanged;
  }, [onChanged]);

  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [polling, setPolling] = useState(false);
  const [pendingPurchaseId, setPendingPurchaseId] = useState<string | null>(null);
  const [pendingNotice, setPendingNotice] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadMeta, setDownloadMeta] = useState<{
    filename: string;
    version: string;
    size: number | null;
    package_hash: string;
  } | null>(null);

  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollGeneration = useRef(0);

  const stopPolling = useCallback(() => {
    pollGeneration.current += 1;
    if (pollTimer.current) {
      clearTimeout(pollTimer.current);
      pollTimer.current = null;
    }
  }, []);

  useEffect(() => stopPolling, [stopPolling]);

  const owns = template.is_author || template.is_purchased;
  const clean = template.scan_status === "clean";

  // If a refetch reveals ownership (e.g. webhook settled while we were away),
  // clear any lingering pending UI.
  useEffect(() => {
    if (owns && pendingPurchaseId) {
      stopPolling();
      setPendingPurchaseId(null);
      setPendingNotice(null);
      setPolling(false);
      setChecking(false);
    }
  }, [owns, pendingPurchaseId, stopPolling]);

  const ensureSignedIn = useCallback(() => {
    if (typeof window !== "undefined" && localStorage.getItem("koraa_access")) {
      return true;
    }
    const next = pathname ? `?next=${encodeURIComponent(pathname)}` : "";
    router.push(`/auth/login${next}`);
    return false;
  }, [pathname, router]);

  const finishPurchase = useCallback(
    (status: "completed" | "failed", message?: string) => {
      stopPolling();
      setPolling(false);
      setChecking(false);
      setPendingPurchaseId(null);
      setPendingNotice(null);
      if (status === "completed") {
        toast.success(message || "Payment confirmed. Template unlocked.");
      } else {
        setError(message || "The payment did not complete. You can try again.");
      }
      onChangedRef.current?.();
    },
    [stopPolling]
  );

  const verifyNow = useCallback(
    async (purchaseId: string, generation: number): Promise<boolean> => {
      try {
        const { data } = await templateApi.verifyPurchase(purchaseId);
        if (generation !== pollGeneration.current) return true;
        if (data.status === "completed") {
          finishPurchase("completed", data.message);
          return true;
        }
        if (data.status === "failed") {
          finishPurchase("failed", data.message);
          return true;
        }
      } catch (err: any) {
        if (generation !== pollGeneration.current) return true;
        const status = err?.response?.status;
        if (status === 400 || status === 404) {
          finishPurchase("failed", apiErrorMessage(err, "Payment verification failed."));
          return true;
        }
        // Network hiccup or gateway 502: keep waiting.
      }
      return false;
    },
    [finishPurchase]
  );

  const startPolling = useCallback(
    (purchaseId: string) => {
      stopPolling();
      const generation = ++pollGeneration.current;
      const started = Date.now();
      setPolling(true);

      const tick = async () => {
        if (generation !== pollGeneration.current) return;
        if (Date.now() - started > POLL_TIMEOUT_MS) {
          setPolling(false);
          setPendingNotice(
            "We have not received confirmation yet. Approve the prompt on your phone, then check again."
          );
          return;
        }
        const done = await verifyNow(purchaseId, generation);
        if (!done && generation === pollGeneration.current) {
          pollTimer.current = setTimeout(tick, POLL_INTERVAL_MS);
        }
      };

      pollTimer.current = setTimeout(tick, POLL_INTERVAL_MS);
    },
    [stopPolling, verifyNow]
  );

  const acquireFree = async () => {
    if (!ensureSignedIn()) return;
    setStarting(true);
    setError(null);
    try {
      const { data } = await templateApi.purchase(
        template.slug,
        storeId ? { store_id: storeId } : {}
      );
      posthog.capture("template_acquired", { template_slug: template.slug });
      toast.success("Template added to your library.");
      onChangedRef.current?.();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not add this template to your library."));
    } finally {
      setStarting(false);
    }
  };

  const startPaid = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ensureSignedIn()) return;
    const trimmed = phone.trim();
    if (!trimmed) {
      setError("Enter the Mobile Money number to charge.");
      return;
    }
    setStarting(true);
    setError(null);
    try {
      const { data } = await templateApi.purchase(template.slug, {
        phone: trimmed,
        ...(storeId ? { store_id: storeId } : {}),
      });
      posthog.capture("template_purchase_started", {
        template_slug: template.slug,
        status: data.status,
      });
      if (data.status === "completed") {
        toast.success(data.message || "Payment confirmed. Template unlocked.");
        onChangedRef.current?.();
        return;
      }
      if (data.status === "failed") {
        setError(data.message || "The payment failed. Please try again.");
        return;
      }
      if (data.purchase_id) {
        setPendingPurchaseId(data.purchase_id);
        setPendingNotice(
          data.message ||
            "Approve the payment prompt on your phone. We will unlock the template as soon as it is confirmed."
        );
        startPolling(data.purchase_id);
      } else {
        setError(data.message || "The payment could not be started. Please try again.");
      }
    } catch (err) {
      setError(apiErrorMessage(err, "The payment could not be started. Please try again."));
    } finally {
      setStarting(false);
    }
  };

  const checkPending = async () => {
    if (!pendingPurchaseId) return;
    setChecking(true);
    const generation = pollGeneration.current;
    const done = await verifyNow(pendingPurchaseId, generation);
    if (!done && generation === pollGeneration.current) {
      setChecking(false);
      setPendingNotice(
        "Still waiting for confirmation. Approve the prompt on your phone, then try again in a moment."
      );
    }
  };

  const download = async () => {
    if (!ensureSignedIn()) return;
    setDownloading(true);
    setError(null);
    try {
      const { data } = await templateApi.download(template.slug);
      setDownloadMeta(data);
      const link = document.createElement("a");
      link.href = data.download_url;
      link.download = data.filename;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success(`Download started: ${data.filename}`);
    } catch (err) {
      setError(apiErrorMessage(err, "Could not download this template."));
    } finally {
      setDownloading(false);
    }
  };

  if (!clean) {
    return (
      <div
        style={{
          padding: 16,
          borderRadius: 12,
          border: "1px solid color-mix(in srgb, var(--warning) 40%, var(--border))",
          background: "color-mix(in srgb, var(--warning) 10%, var(--surface-900))",
          color: "var(--warning-text)",
          fontSize: 14,
          lineHeight: 1.55,
        }}
      >
        <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
          <HugeiconsIcon icon={AlertCircleIcon} size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            This template has not passed the Koraa security scan yet, so it cannot be
            downloaded or applied.
          </span>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {owns ? (
        <>
          <div
            style={{
              display: "flex",
              gap: 10,
              alignItems: "flex-start",
              padding: 14,
              borderRadius: 12,
              border: "1px solid color-mix(in srgb, var(--success) 40%, var(--border))",
              background: "color-mix(in srgb, var(--success) 10%, var(--surface-900))",
              color: "var(--success-text)",
              fontSize: 14,
              fontWeight: 600,
              lineHeight: 1.45,
            }}
          >
            <HugeiconsIcon icon={CheckmarkCircle02Icon} size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              {template.is_author
                ? "You authored this template. You can download the package and apply it to your own stores."
                : "You own this template. Download the package or apply it to a store below."}
            </span>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-full"
            onClick={download}
            disabled={downloading}
            style={{ minHeight: 48, fontSize: 15 }}
          >
            <HugeiconsIcon
              icon={downloading ? Loading03Icon : Download01Icon}
              size={18}
              className={downloading ? "spin" : undefined}
            />
            {downloading ? "Preparing download…" : "Download template package"}
          </button>

          {downloadMeta && (
            <p
              style={{
                margin: 0,
                fontSize: 12.5,
                color: "var(--text-muted)",
                lineHeight: 1.5,
                wordBreak: "break-word",
              }}
            >
              {downloadMeta.filename} · v{downloadMeta.version}
              {downloadMeta.size != null ? ` · ${formatBytes(downloadMeta.size)}` : ""}
              {downloadMeta.package_hash
                ? ` · SHA-256 ${shortHash(downloadMeta.package_hash)}`
                : ""}
            </p>
          )}

          {template.is_author && template.status === "pending_review" && (
            <p
              style={{
                margin: 0,
                fontSize: 13,
                color: "var(--text-secondary)",
                lineHeight: 1.55,
              }}
            >
              Your template passed the security scan and is awaiting review. You can
              apply it to your own store right away; it will appear in the public
              marketplace once approved.
            </p>
          )}
        </>
      ) : template.is_free ? (
        <>
          <div>
            <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 2 }}>
              Price
            </div>
            <div
              style={{
                fontSize: 30,
                fontWeight: 800,
                fontFamily: "var(--font-display)",
                color: "var(--success-text)",
                letterSpacing: "-0.02em",
              }}
            >
              Free
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-full"
            onClick={acquireFree}
            disabled={starting}
            style={{ minHeight: 48, fontSize: 15 }}
          >
            <HugeiconsIcon
              icon={starting ? Loading03Icon : CheckmarkCircle02Icon}
              size={18}
              className={starting ? "spin" : undefined}
            />
            {starting
              ? "Adding to your library…"
              : signedIn
                ? "Get this template"
                : "Sign in to get this template"}
          </button>
          <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)", lineHeight: 1.55 }}>
            Free templates are added to your library and can be applied to any of your
            stores. Your products and existing copy are preserved.
          </p>
        </>
      ) : pendingPurchaseId ? (
        <>
          <div>
            <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 2 }}>
              Price
            </div>
            <div
              style={{
                fontSize: 30,
                fontWeight: 800,
                fontFamily: "var(--font-display)",
                color: "var(--brand-text)",
                letterSpacing: "-0.02em",
              }}
            >
              {formatTemplatePrice(template.price, template.currency)}
            </div>
          </div>

          <div
            style={{
              padding: 16,
              borderRadius: 12,
              border: "1px solid var(--brand-tint-border)",
              background: "var(--brand-tint)",
              color: "var(--text-primary)",
              fontSize: 14,
              lineHeight: 1.55,
            }}
          >
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <HugeiconsIcon
                icon={SmartPhone01Icon}
                size={20}
                style={{ flexShrink: 0, marginTop: 1, color: "var(--brand-text)" }}
              />
              <div>
                <div style={{ fontWeight: 650, marginBottom: 4 }}>
                  Approve the payment on your phone
                </div>
                <p style={{ margin: 0, color: "var(--text-secondary)" }}>
                  {pendingNotice ||
                    "We are checking for confirmation automatically. This page will unlock the template as soon as the payment settles."}
                </p>
                {polling && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      marginTop: 10,
                      fontSize: 13,
                      color: "var(--text-secondary)",
                    }}
                  >
                    <HugeiconsIcon icon={Loading03Icon} size={14} className="spin" />
                    Checking payment status…
                  </div>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-full"
            onClick={checkPending}
            disabled={checking}
          >
            <HugeiconsIcon
              icon={checking ? Loading03Icon : Refresh01Icon}
              size={16}
              className={checking ? "spin" : undefined}
            />
            {checking ? "Checking…" : "Check payment status now"}
          </button>
        </>
      ) : (
        <>
          <div>
            <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 2 }}>
              Price
            </div>
            <div
              style={{
                fontSize: 30,
                fontWeight: 800,
                fontFamily: "var(--font-display)",
                color: "var(--brand-text)",
                letterSpacing: "-0.02em",
              }}
            >
              {formatTemplatePrice(template.price, template.currency)}
            </div>
          </div>

          <form onSubmit={startPaid} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <label
              htmlFor="template-momo-phone"
              style={{
                fontSize: 13.5,
                fontWeight: 550,
                color: "var(--text-primary)",
              }}
            >
              Mobile Money number
            </label>
            <input
              id="template-momo-phone"
              type="tel"
              className="input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 6 7X XX XX XX"
              autoComplete="tel"
              inputMode="tel"
              disabled={starting}
            />
            <button
              type="submit"
              className="btn btn-primary btn-full"
              disabled={starting}
              style={{ minHeight: 48, fontSize: 15, marginTop: 2 }}
            >
              <HugeiconsIcon
                icon={starting ? Loading03Icon : SmartPhone01Icon}
                size={18}
                className={starting ? "spin" : undefined}
              />
              {starting
                ? "Starting payment…"
                : signedIn
                  ? `Buy for ${formatTemplatePrice(template.price, template.currency)}`
                  : "Sign in to buy this template"}
            </button>
          </form>

          <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)", lineHeight: 1.55 }}>
            You will receive a prompt on your phone to approve the payment with MTN
            Mobile Money or Orange Money. The template unlocks automatically once
            confirmed.
          </p>
        </>
      )}

      {error && (
        <div
          role="alert"
          style={{
            display: "flex",
            gap: 8,
            alignItems: "flex-start",
            padding: 12,
            borderRadius: 10,
            border: "1px solid color-mix(in srgb, var(--danger) 35%, var(--border))",
            background: "color-mix(in srgb, var(--danger) 8%, var(--surface-900))",
            color: "var(--danger-text)",
            fontSize: 13.5,
            lineHeight: 1.5,
          }}
        >
          <HugeiconsIcon icon={AlertCircleIcon} size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
