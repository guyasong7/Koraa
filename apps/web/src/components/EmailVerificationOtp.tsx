"use client";

/**
 * The email-verification OTP block, shared by registration, onboarding and
 * Settings → Identity.
 *
 * One component because the three places must behave identically: the same
 * "send code" → "enter 6 digits" → "verified" flow, the same 60-second resend
 * cooldown, and the same wording. Duplicating it three times is how the three
 * copies drift apart.
 *
 * It talks only to the Koraa backend (`authApi.requestOTP` / `authApi.verifyEmail`)
 * — Django owns `is_verified`. The backend mirrors that onto Firebase
 * best-effort on success, so nothing here touches Firebase at all.
 */

import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Loading03Icon, Tick02Icon } from "@hugeicons/core-free-icons";

import { authApi } from "@/lib/api";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/lib/toast";

/** Seconds the resend button stays disabled after a code is sent. */
const RESEND_SECONDS = 60;

interface Props {
  /** The address to verify. Usually `useAuthStore().user.email`. */
  email: string;
  /** Called after a successful confirm, alongside the store refresh. */
  onVerified?: () => void;
  /** Compact styling for tight spaces; the default is the full panel. */
  compact?: boolean;
}

export default function EmailVerificationOtp({ email, onVerified, compact = false }: Props) {
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  // Count down the resend timer once a second.
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (cooldown <= 0) return;
    timerRef.current = setInterval(() => {
      setCooldown((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [cooldown]);

  const sendCode = async () => {
    if (!email || sending || cooldown > 0) return;
    setSending(true);
    setError(null);
    try {
      await authApi.requestOTP(email);
      setSent(true);
      setCooldown(RESEND_SECONDS);
      toast.success("Verification code sent. Check your inbox.");
    } catch (err: any) {
      // The backend answers 200 for unknown/verified addresses too, so a throw
      // here is a genuine transport/500 problem — say so plainly.
      const msg =
        err?.response?.data?.detail ||
        (err?.response?.status === 429
          ? "Too many requests. Please wait a minute and try again."
          : "Could not send the code. Please try again.");
      setError(msg);
    } finally {
      setSending(false);
    }
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifying) return;
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code from your email.");
      return;
    }
    setVerifying(true);
    setError(null);
    try {
      await authApi.verifyEmail(email, code);
      await useAuthStore.getState().fetchMe();
      toast.success("Email verified!");
      onVerified?.();
    } catch (err: any) {
      const msg =
        err?.response?.data?.detail ||
        (err?.response?.status === 429
          ? "Too many attempts. Please wait a minute."
          : "That code is invalid or has expired.");
      setError(msg);
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: compact ? 10 : 14,
        padding: compact ? 0 : 16,
        border: compact ? "none" : "1px solid var(--border)",
        borderRadius: compact ? 0 : 12,
        background: compact ? "transparent" : "var(--surface-900)",
      }}
    >
      {!sent ? (
        <>
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)" }}>
            We'll email a 6-digit code to <strong>{email}</strong>.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={sendCode}
            disabled={sending || !email}
            style={{ alignSelf: "flex-start" }}
          >
            {sending ? (
              <>
                <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" /> Sending…
              </>
            ) : (
              "Send verification code"
            )}
          </button>
        </>
      ) : (
        <form onSubmit={verify} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)" }}>
            Enter the 6-digit code sent to <strong>{email}</strong>.
          </p>
          <input
            className="input"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="000000"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            style={{ letterSpacing: "0.4em", fontFamily: "var(--font-mono, monospace)", maxWidth: 200 }}
            autoFocus
          />
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <button type="submit" className="btn btn-primary" disabled={verifying}>
              {verifying ? (
                <>
                  <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" /> Verifying…
                </>
              ) : (
                <>
                  <HugeiconsIcon icon={Tick02Icon} size={16} /> Verify
                </>
              )}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={sendCode}
              disabled={sending || cooldown > 0}
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
            </button>
          </div>
        </form>
      )}

      {error && (
        <p style={{ margin: 0, fontSize: 13, color: "#ef4444" }} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}