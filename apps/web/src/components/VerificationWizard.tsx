"use client";
/**
 * VerificationWizard — hosted identity verification via Idswyft.
 *
 * Flow:
 *   intro → start session (POST /merchants/identity/verify/) → redirect to
 *   Idswyft's hosted verification page → return to /dashboard/verify with
 *   verification_id/status/user_id → poll GET /merchants/identity/ (the
 *   backend polls Idswyft) → result screen.
 */
import React, { useEffect, useRef, useState } from "react";
import { merchantApi } from "@/lib/api";
import { toast } from "@/lib/toast";

type Step = "intro" | "starting" | "checking" | "result";

interface WizardProps {
  onComplete: (data: any) => void;
  onClose: () => void;
  fullPage?: boolean;
}

const BRAND = "var(--brand-500, #f97316)";
const BRAND_LIGHT = "var(--brand-tint, rgba(249,115,22,0.08))";

const ACTIVE_STATUSES = ["In Progress", "Pending"];
const TERMINAL_STATUSES = ["Approved", "Declined", "In Review", "Refused"];

const POLL_INTERVAL_MS = 2500;
const MAX_POLL_ATTEMPTS = 40; // ~100 seconds

// ── SVG Icons ─────────────────────────────────────────────────────────────────

function IconShield({ size = 56, color = BRAND }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}

function IconLock({ size = 16, color = BRAND }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 018 0v4" />
    </svg>
  );
}

function IconWarning({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  );
}

function IconSpinner({ size = 56, color = BRAND }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round">
      <style>{`@keyframes vw-spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}`}</style>
      <g style={{ transformOrigin: "50% 50%", animation: "vw-spin 1s linear infinite" }}>
        <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4" />
      </g>
    </svg>
  );
}

// ── Wizard ───────────────────────────────────────────────────────────────────

export default function VerificationWizard({ onComplete, onClose, fullPage = false }: WizardProps) {
  const [step, setStep] = useState<Step>("intro");
  const [identity, setIdentity] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [returnedFromProvider, setReturnedFromProvider] = useState(false);
  const [readyToCheck, setReadyToCheck] = useState(false);
  const [pollToken, setPollToken] = useState(0);
  const [timedOut, setTimedOut] = useState(false);

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const completedRef = useRef(false);

  // Detect return from the hosted verification page and clean the callback
  // params out of the URL so a reload doesn't re-trigger the callback flow.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const returned =
      params.has("verification_id") || params.has("status") || params.has("user_id");
    if (returned) {
      window.history.replaceState({}, "", window.location.pathname);
    }
    setReturnedFromProvider(returned);
    setReadyToCheck(true);
  }, []);

  // Fetch/poll identity status. The backend polls Idswyft whenever an Idswyft
  // verification is active, so this endpoint is the source of truth.
  useEffect(() => {
    if (!readyToCheck) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    setTimedOut(false);

    const finish = (data: any) => {
      if (cancelled) return;
      setIdentity(data);
      setStep("result");
      if (!completedRef.current) {
        completedRef.current = true;
        onCompleteRef.current?.(data);
      }
    };

    const check = async (attempt: number) => {
      try {
        const res = await merchantApi.getIdentity();
        if (cancelled) return;
        const data = res.data || {};
        const status = data.verification_status;

        if (TERMINAL_STATUSES.includes(status)) {
          finish(data);
          return;
        }

        const shouldPoll = returnedFromProvider || ACTIVE_STATUSES.includes(status);
        if (shouldPoll) {
          setIdentity(data);
          setStep("checking");
          if (attempt < MAX_POLL_ATTEMPTS) {
            timer = setTimeout(() => check(attempt + 1), POLL_INTERVAL_MS);
          } else {
            setTimedOut(true);
          }
          return;
        }

        // Fresh visit with no active verification → show intro.
        setStep("intro");
      } catch {
        if (cancelled) return;
        if (returnedFromProvider || attempt > 0) {
          setStep("checking");
          if (attempt < MAX_POLL_ATTEMPTS) {
            timer = setTimeout(() => check(attempt + 1), POLL_INTERVAL_MS);
          } else {
            setTimedOut(true);
          }
          return;
        }
        // Initial probe failed — don't block starting a new verification.
        setStep("intro");
      }
    };

    check(0);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [readyToCheck, returnedFromProvider, pollToken]);

  const startVerification = async () => {
    if (step === "starting") return;
    setError(null);
    setStep("starting");

    try {
      const res = await merchantApi.startVerification();
      const url = res.data?.verification_url;
      if (!url) {
        throw new Error("The verification service did not return a verification link.");
      }
      window.location.assign(url);
    } catch (err: any) {
      const message =
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        err?.message ||
        "Could not start verification. Please try again.";
      setError(message);
      setStep("intro");
      toast.error(message);
    }
  };

  const retryAfterDecline = () => {
    completedRef.current = false;
    setIdentity(null);
    setError(null);
    setTimedOut(false);
    setStep("intro");
  };

  const containerStyle: React.CSSProperties = fullPage
    ? {
        width: "100%",
        maxWidth: "100%",
        padding: "24px",
        borderRadius: 0,
        maxHeight: "none",
        boxShadow: "none",
        background: "transparent",
        color: "var(--text-primary,#111)",
      }
    : {
        background: "var(--surface-950,#fff)",
        color: "var(--text-primary,#111)",
        borderRadius: 20,
        padding: "32px 28px",
        width: "100%",
        maxWidth: 480,
        maxHeight: "90vh",
        overflowY: "auto",
        boxShadow: "0 24px 80px rgba(0,0,0,0.3)",
        position: "relative",
      };

  const overlayStyle: React.CSSProperties = fullPage
    ? {
        position: "relative",
        inset: "auto",
        zIndex: "auto",
        background: "transparent",
        backdropFilter: "none",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        padding: 0,
        paddingTop: 80,
        minHeight: "100vh",
      }
    : {
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        background: "rgba(0,0,0,0.65)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      };

  const status = identity?.verification_status || "";
  const isApproved = status === "Approved";
  const isReview = status === "In Review";
  const isDeclined = status === "Declined" || status === "Refused";

  const resultTitle = isApproved
    ? "Identity Verified!"
    : isReview
      ? "Under Review"
      : isDeclined
        ? "Verification Failed"
        : "Verification Status";

  const resultMessage = isApproved
    ? "Your identity has been verified. Your merchant account now has full access."
    : isReview
      ? "Your verification needs a quick manual check. We'll notify you once it's complete."
      : isDeclined
        ? "We couldn't verify your identity. Review the feedback below, then try again."
        : status
          ? `Current verification status: ${status}.`
          : "We couldn't read your verification status. Please check again from Settings.";

  const fullName = [identity?.first_name, identity?.last_name].filter(Boolean).join(" ");
  const hasDocumentInfo = Boolean(
    fullName || identity?.document_number || identity?.document_type
  );

  const warnings: any[] = Array.isArray(identity?.warnings) ? identity.warnings : [];
  const hasFaceScore =
    identity?.face_match_score !== null && identity?.face_match_score !== undefined;
  const faceScore = hasFaceScore
    ? Math.max(0, Math.min(100, Number(identity.face_match_score)))
    : 0;
  const faceMatchGood = identity?.face_match_status === "Match";
  const faceMatchBad = identity?.face_match_status === "No Match";

  return (
    <div style={overlayStyle}>
      <div style={{ ...containerStyle, background: fullPage ? "transparent" : containerStyle.background }}>
        {step !== "starting" && !fullPage && (
          <button onClick={onClose} style={{
            position: "absolute", top: 16, right: 16, background: "none", border: "none",
            cursor: "pointer", fontSize: 20, color: "var(--text-secondary)", lineHeight: 1,
          }}>✕</button>
        )}

        {step !== "starting" && fullPage && (
          <button onClick={onClose} style={{
            position: "absolute", top: 20, left: 20, background: "none", border: "none",
            cursor: "pointer", fontSize: 20, color: "var(--text-secondary)", lineHeight: 1,
            zIndex: 10,
          }}>← Back</button>
        )}

        {/* ── INTRO ──────────────────────────────────────────── */}
        {step === "intro" && (
          <>
            <div style={{ textAlign: "center", marginBottom: 28 }}>
              <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
                <IconShield size={56} />
              </div>
              <h2 style={{ margin: "0 0 8px", fontSize: 22, fontWeight: 800 }}>Verify your identity</h2>
              <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.6 }}>
                You'll be taken to our secure verification partner to scan your ID and take a quick
                selfie. It takes about 2 minutes.
              </p>
            </div>

            <div style={{ background: "var(--surface-800,#f9fafb)", borderRadius: 12, padding: "16px 18px", marginBottom: 24 }}>
              <p style={{ margin: "0 0 10px", fontWeight: 600, fontSize: 13 }}>You'll need:</p>
              <ul style={{ margin: 0, padding: "0 0 0 18px", fontSize: 13, lineHeight: 2, color: "var(--text-secondary)" }}>
                <li>Your national ID card or passport</li>
                <li>A clear selfie of your face</li>
                <li>Good lighting</li>
              </ul>
            </div>

            {error && (
              <div style={{
                background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.2)",
                borderRadius: 10, padding: "10px 14px", marginBottom: 16,
                fontSize: 13, color: "#b91c1c", display: "flex", alignItems: "flex-start", gap: 8,
              }}>
                <span style={{ marginTop: 1 }}><IconWarning /></span>
                <span>{error}</span>
              </div>
            )}

            <button
              onClick={startVerification}
              className="btn btn-primary"
              style={{ width: "100%", padding: "14px", fontSize: 15, fontWeight: 700 }}
            >
              Start verification →
            </button>

            <p style={{
              margin: "16px 0 0", fontSize: 12, color: "var(--text-secondary)",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
            }}>
              <IconLock size={14} color="var(--text-secondary)" />
              Your ID is processed securely by our verification partner.
            </p>
          </>
        )}

        {/* ── STARTING ───────────────────────────────────────── */}
        {step === "starting" && (
          <div style={{ textAlign: "center", padding: "32px 0" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 18 }}>
              <IconSpinner size={56} />
            </div>
            <h3 style={{ margin: "0 0 10px", fontWeight: 800, fontSize: 20 }}>
              Opening secure verification…
            </h3>
            <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.6 }}>
              You're being redirected to our verification partner.
              <br />Please don't close this page.
            </p>
          </div>
        )}

        {/* ── CHECKING ───────────────────────────────────────── */}
        {step === "checking" && (
          <div style={{ textAlign: "center", padding: "32px 0" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 18 }}>
              <IconSpinner size={56} />
            </div>
            <h3 style={{ margin: "0 0 10px", fontWeight: 800, fontSize: 20 }}>
              {timedOut ? "Still processing" : "Checking your verification…"}
            </h3>
            <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.6 }}>
              {timedOut
                ? "This is taking a little longer than expected. You can check again now or view your status later in Settings."
                : "Confirming your result with our verification partner. This usually takes just a few seconds."}
            </p>
            {timedOut && (
              <div style={{ display: "flex", gap: 10, marginTop: 24, justifyContent: "center" }}>
                <button
                  onClick={() => setPollToken(t => t + 1)}
                  className="btn btn-primary"
                  style={{ flex: 1, maxWidth: 220 }}
                >
                  Check again
                </button>
                <button onClick={onClose} className="btn btn-secondary" style={{ flex: 1, maxWidth: 180 }}>
                  Back to dashboard
                </button>
              </div>
            )}
          </div>
        )}

        {/* ── RESULT ─────────────────────────────────────────── */}
        {step === "result" && (
          <div style={{ textAlign: "center" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 16 }}>
              {isApproved ? (
                <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <polyline points="9 12 11 14 15 10" />
                </svg>
              ) : isReview ? (
                <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
              ) : (
                <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="15" y1="9" x2="9" y2="15" />
                  <line x1="9" y1="9" x2="15" y2="15" />
                </svg>
              )}
            </div>
            <h3 style={{ margin: "0 0 8px", fontWeight: 800, fontSize: 22 }}>
              {resultTitle}
            </h3>
            <p style={{ margin: "0 0 20px", color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.6 }}>
              {resultMessage}
            </p>

            {hasDocumentInfo && (
              <div style={{ background: "var(--surface-800,#f9fafb)", borderRadius: 12, padding: "14px 18px", marginBottom: 16, textAlign: "left" }}>
                <p style={{ margin: "0 0 8px", fontWeight: 700, fontSize: 13 }}>Verified details</p>
                {[
                  ["Name", fullName],
                  ["Document No.", identity?.document_number],
                  ["Type", identity?.document_type],
                ].filter(([, v]) => v).map(([k, v]) => (
                  <div key={k as string} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "3px 0", gap: 12 }}>
                    <span style={{ color: "var(--text-secondary)" }}>{k}</span>
                    <span style={{ fontWeight: 600, textAlign: "right" }}>{v}</span>
                  </div>
                ))}
              </div>
            )}

            {hasFaceScore && (
              <div style={{ background: "var(--surface-800,#f9fafb)", borderRadius: 12, padding: "14px 18px", marginBottom: 16, textAlign: "left" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 700 }}>
                    Face match{identity?.face_match_status ? ` · ${identity.face_match_status}` : ""}
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: faceMatchGood ? "#22c55e" : faceMatchBad ? "#ef4444" : "var(--text-secondary)" }}>
                    {Math.round(faceScore)}%
                  </span>
                </div>
                <div style={{ background: "var(--border-subtle,#e5e7eb)", borderRadius: 999, height: 6, overflow: "hidden" }}>
                  <div style={{
                    height: "100%", borderRadius: 999, width: `${faceScore}%`,
                    background: faceMatchGood ? "#22c55e" : faceMatchBad ? "#ef4444" : "#f59e0b",
                    transition: "width 0.6s ease",
                  }} />
                </div>
              </div>
            )}

            {warnings.length > 0 && (
              <div style={{ marginBottom: 16, textAlign: "left", display: "flex", flexDirection: "column", gap: 8 }}>
                {warnings.map((w: any, i: number) => {
                  const title = w.short_description || w.risk || w.code || "Notice";
                  const detail = w.long_description || w.message || w.short_description || "";
                  const isInfo = w.log_type === "information";
                  return (
                    <div key={i} style={{
                      background: isInfo ? "rgba(59,130,246,0.05)" : "rgba(239,68,68,0.06)",
                      border: `1px solid ${isInfo ? "rgba(59,130,246,0.2)" : "rgba(239,68,68,0.15)"}`,
                      borderRadius: 10, padding: "10px 14px",
                      fontSize: 13, color: isInfo ? "#1d4ed8" : "#b91c1c",
                      display: "flex", alignItems: "flex-start", gap: 8,
                    }}>
                      <span style={{ marginTop: 1 }}>{isInfo ? "ℹ" : <IconWarning />}</span>
                      <div>
                        <div style={{ fontWeight: 700, marginBottom: detail && detail !== title ? 3 : 0 }}>{title}</div>
                        {detail && detail !== title && (
                          <div style={{ opacity: 0.9, lineHeight: 1.45 }}>{detail}</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
              {isDeclined && (
                <button onClick={retryAfterDecline} className="btn btn-secondary" style={{ flex: 1 }}>
                  Try again
                </button>
              )}
              <button onClick={onClose} className="btn btn-primary" style={{ flex: 2 }}>
                {isApproved ? "Done ✓" : "Back to dashboard"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
