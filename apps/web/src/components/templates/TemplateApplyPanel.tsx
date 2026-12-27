"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  CheckmarkCircle02Icon,
  EyeIcon,
  Loading03Icon,
  PaintBoardIcon,
  Refresh01Icon,
  SparklesIcon,
} from "@hugeicons/core-free-icons";
import {
  templateApi,
  type ApplyTemplateResult,
  type Store,
  type TemplateDetail,
} from "@/lib/api";
import { useIsSignedIn } from "@/hooks/useIsSignedIn";
import { toast } from "@/lib/toast";
import posthog from "posthog-js";
import { apiErrorMessage } from "@/lib/apiErrors";
import { previewUrlFor } from "./templateUtils";

interface Props {
  template: TemplateDetail;
  stores: Store[];
  initialStoreId?: string;
  onApplied?: (result: ApplyTemplateResult) => void;
}

interface PaymentGate {
  detail?: string;
  price?: string;
  currency?: string;
  template_id?: string;
  template_name?: string;
  template_slug?: string;
  purchase_id?: string;
  purchase_status?: string;
}

export default function TemplateApplyPanel({
  template,
  stores,
  initialStoreId,
  onApplied,
}: Props) {
  const pathname = usePathname();
  const signedIn = useIsSignedIn();
  const queryClient = useQueryClient();

  const [selectedStoreId, setSelectedStoreId] = useState(initialStoreId ?? "");
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gate, setGate] = useState<PaymentGate | null>(null);
  const [verifyingGate, setVerifyingGate] = useState(false);
  const [result, setResult] = useState<ApplyTemplateResult | null>(null);

  useEffect(() => {
    if (initialStoreId) {
      setSelectedStoreId(initialStoreId);
      return;
    }
    setSelectedStoreId((current) => {
      if (current && stores.some((s) => s.id === current)) return current;
      return stores.length === 1 ? stores[0].id : "";
    });
  }, [initialStoreId, stores]);

  const selectedStore = stores.find((s) => s.id === selectedStoreId) ?? null;
  const clean = template.scan_status === "clean";
  const unlocked = template.is_free || template.is_purchased || template.is_author;

  const refreshRelated = (storeId: string) => {
    queryClient.invalidateQueries({ queryKey: ["store", storeId] });
    queryClient.invalidateQueries({ queryKey: ["stores"] });
    queryClient.invalidateQueries({ queryKey: ["template", template.slug] });
  };

  const applyToStore = async () => {
    if (!selectedStoreId) {
      setError("Choose a store to apply this template to.");
      return;
    }
    setApplying(true);
    setError(null);
    setGate(null);
    try {
      const { data } = await templateApi.apply(selectedStoreId, template.id);
      posthog.capture("template_applied", {
        template_slug: template.slug,
        store_id: selectedStoreId,
      });
      setResult(data);
      const storeName =
        stores.find((s) => s.id === selectedStoreId)?.name || "your store";
      toast.success(`Template applied to ${storeName}.`);
      refreshRelated(selectedStoreId);
      onApplied?.(data);
    } catch (err: any) {
      const status = err?.response?.status;
      const data = err?.response?.data;
      if (status === 402 && data) {
        setGate(data as PaymentGate);
        setError(apiErrorMessage(err, "You must purchase this template before applying it."));
      } else {
        setError(apiErrorMessage(err, "Could not apply this template. Please try again."));
      }
    } finally {
      setApplying(false);
    }
  };

  const checkGatePayment = async () => {
    if (!gate?.purchase_id) return;
    setVerifyingGate(true);
    setError(null);
    try {
      const { data } = await templateApi.verifyPurchase(gate.purchase_id);
      if (data.status === "completed") {
        setGate(null);
        toast.success("Payment confirmed. Applying template…");
        queryClient.invalidateQueries({ queryKey: ["template", template.slug] });
        setVerifyingGate(false);
        await applyToStore();
        return;
      }
      if (data.status === "failed") {
        setGate(null);
        setError(
          data.message || "The payment failed. Try again from the purchase panel above."
        );
      } else {
        setError(
          data.message ||
            "Your payment is still pending. Approve it on your phone and try again."
        );
      }
    } catch (err) {
      setError(apiErrorMessage(err, "Could not verify the payment. Please try again."));
    } finally {
      setVerifyingGate(false);
    }
  };

  if (!signedIn) {
    const next = pathname ? `?next=${encodeURIComponent(pathname)}` : "";
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Link
          href={`/auth/login${next}`}
          className="btn btn-primary btn-full"
          style={{ textDecoration: "none", minHeight: 46 }}
        >
          Sign in to apply this template
        </Link>
        <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)", lineHeight: 1.55 }}>
          Sign in to choose one of your stores and apply this design to its storefront.
        </p>
      </div>
    );
  }

  if (result) {
    const previewHref = previewUrlFor(result.store_id);
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div
          style={{
            padding: 16,
            borderRadius: 12,
            border: "1px solid color-mix(in srgb, var(--success) 40%, var(--border))",
            background: "color-mix(in srgb, var(--success) 10%, var(--surface-900))",
            color: "var(--success-text)",
          }}
        >
          <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
            <HugeiconsIcon
              icon={CheckmarkCircle02Icon}
              size={20}
              style={{ flexShrink: 0, marginTop: 1 }}
            />
            <div>
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>
                Template applied
              </div>
              <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55 }}>
                {result.published
                  ? "Your storefront now uses this design. The change is live for customers."
                  : "Your storefront now uses this design in preview. Publish your store to share it with customers."}
              </p>
            </div>
          </div>
        </div>

        <a
          href={previewHref}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-primary btn-full"
          style={{ textDecoration: "none", minHeight: 46 }}
        >
          <HugeiconsIcon icon={EyeIcon} size={17} /> Preview your storefront
        </a>

        {result.published && (
          <a
            href={result.storefront_url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary btn-full"
            style={{ textDecoration: "none" }}
          >
            <HugeiconsIcon icon={SparklesIcon} size={16} /> Open live store
          </a>
        )}

        <div style={{ display: "flex", gap: 8 }}>
          <Link
            href={`/dashboard/stores/${result.store_id}/settings`}
            className="btn btn-secondary"
            style={{ flex: 1, textDecoration: "none", fontSize: 13.5 }}
          >
            Edit storefront
          </Link>
          <Link
            href={`/dashboard/stores/${result.store_id}`}
            className="btn btn-secondary"
            style={{ flex: 1, textDecoration: "none", fontSize: 13.5 }}
          >
            Back to store
          </Link>
        </div>

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            setResult(null);
            setError(null);
            setGate(null);
          }}
        >
          Apply to another store
        </button>
      </div>
    );
  }

  if (!clean) {
    return (
      <p style={{ margin: 0, fontSize: 13.5, color: "var(--warning-text)", lineHeight: 1.55 }}>
        This template has not passed the security scan and cannot be applied.
      </p>
    );
  }

  if (stores.length === 0) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-secondary)", lineHeight: 1.55 }}>
          You do not have a store to apply this template to yet.
        </p>
        <Link
          href="/dashboard/stores"
          className="btn btn-secondary btn-full"
          style={{ textDecoration: "none" }}
        >
          <HugeiconsIcon icon={PaintBoardIcon} size={16} /> Go to my stores
        </Link>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!initialStoreId && (
        <div>
          <label
            htmlFor="apply-template-store"
            style={{
              display: "block",
              fontSize: 13.5,
              fontWeight: 550,
              color: "var(--text-primary)",
              marginBottom: 6,
            }}
          >
            Apply to store
          </label>
          <select
            id="apply-template-store"
            className="input"
            value={selectedStoreId}
            onChange={(e) => {
              setSelectedStoreId(e.target.value);
              setError(null);
              setGate(null);
            }}
            disabled={applying}
          >
            <option value="">Select a store…</option>
            {stores.map((store) => (
              <option key={store.id} value={store.id}>
                {store.name} ({store.status === "published" ? "Published" : "Draft"})
              </option>
            ))}
          </select>
          {selectedStore?.template_applied_name && (
            <p style={{ margin: "6px 0 0", fontSize: 12.5, color: "var(--text-muted)" }}>
              Currently using {selectedStore.template_applied_name}
            </p>
          )}
        </div>
      )}

      {initialStoreId && selectedStore?.template_applied_name && (
        <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
          Currently using{" "}
          <strong style={{ color: "var(--text-secondary)" }}>
            {selectedStore.template_applied_name}
          </strong>
        </p>
      )}

      <button
        type="button"
        className="btn btn-primary btn-full"
        onClick={applyToStore}
        disabled={applying || !unlocked || !selectedStoreId}
        style={{ minHeight: 46 }}
      >
        <HugeiconsIcon
          icon={applying ? Loading03Icon : CheckmarkCircle02Icon}
          size={17}
          className={applying ? "spin" : undefined}
        />
        {applying
          ? "Applying template…"
          : !unlocked
            ? "Purchase required to apply"
            : "Apply to store"}
      </button>

      {!unlocked && (
        <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)", lineHeight: 1.55 }}>
          Get this template above first, then apply it to your store.
        </p>
      )}

      {unlocked && (
        <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-muted)", lineHeight: 1.55 }}>
          Your products, navigation and existing section copy are preserved. The
          catalogue is always kept visible.
        </p>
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
          <HugeiconsIcon
            icon={AlertCircleIcon}
            size={16}
            style={{ flexShrink: 0, marginTop: 1 }}
          />
          <div>
            <span>{error}</span>
            {gate?.purchase_id && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={checkGatePayment}
                disabled={verifyingGate}
                style={{ marginTop: 10, display: "flex" }}
              >
                <HugeiconsIcon
                  icon={verifyingGate ? Loading03Icon : Refresh01Icon}
                  size={14}
                  className={verifyingGate ? "spin" : undefined}
                />
                {verifyingGate ? "Checking…" : "Check payment status"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
