"use client";
/**
 * VerificationWizard
 * In-app identity verification flow — mirrors Didit.me UX.
 *
 * Steps:
 *   1. Intro  — explain what's needed
 *   2. Doc front — upload ID / passport front
 *   3. Doc back  — upload ID back (optional for passports)
 *   4. Selfie    — upload selfie (face clearly visible)
 *   5. Processing — backend OCR + face match
 *   6. Result    — Approved / In Review / Declined
 */
import React, { useCallback, useRef, useState } from "react";
import { merchantApi } from "@/lib/api";
import toast from "react-hot-toast";

type Step = "intro" | "doc_front" | "doc_back" | "selfie" | "processing" | "result";

interface WizardProps {
  onComplete: (data: any) => void;
  onClose: () => void;
}

interface FilePreview {
  file: File;
  url: string;
}

const BRAND = "var(--brand-500, #f97316)";
const BRAND_LIGHT = "var(--brand-tint, rgba(249,115,22,0.08))";

// ── Shared UI ─────────────────────────────────────────────────────────────────

function StepDots({ current, total }: { current: number; total: number }) {
  return (
    <div style={{ display: "flex", gap: 6, justifyContent: "center", marginBottom: 24 }}>
      {Array.from({ length: total }).map((_, i) => (
        <div
          key={i}
          style={{
            width: i === current ? 24 : 8,
            height: 8,
            borderRadius: 999,
            background: i === current ? BRAND : "var(--border-subtle, rgba(0,0,0,0.12))",
            transition: "width 0.3s",
          }}
        />
      ))}
    </div>
  );
}

function UploadZone({
  label, hint, preview, onFile, accept = "image/*",
}: {
  label: string;
  hint: string;
  preview: FilePreview | null;
  onFile: (f: File) => void;
  accept?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);

  const handle = (f: File) => {
    if (!f.type.startsWith("image/")) { toast.error("Please upload an image file."); return; }
    if (f.size > 10 * 1024 * 1024) { toast.error("File too large. Maximum 10 MB."); return; }
    onFile(f);
  };

  return (
    <div
      onClick={() => ref.current?.click()}
      onDragOver={e => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={e => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) handle(f); }}
      style={{
        border: `2px dashed ${drag ? BRAND : preview ? "var(--success, #22c55e)" : "var(--border-subtle, rgba(0,0,0,0.15))"}`,
        borderRadius: 16,
        padding: preview ? 8 : 36,
        cursor: "pointer",
        textAlign: "center",
        background: drag ? BRAND_LIGHT : preview ? "rgba(34,197,94,0.04)" : "var(--surface-800, #fafafa)",
        transition: "all 0.2s",
        position: "relative",
        overflow: "hidden",
      }}
    >
      <input ref={ref} type="file" accept={accept} style={{ display: "none" }}
        onChange={e => { const f = e.target.files?.[0]; if (f) handle(f); }} />

      {preview ? (
        <div style={{ position: "relative" }}>
          <img src={preview.url} alt="preview" style={{ maxHeight: 220, maxWidth: "100%", borderRadius: 10, objectFit: "contain" }} />
          <div style={{
            position: "absolute", top: 8, right: 8, background: "#22c55e", borderRadius: 999,
            padding: "4px 10px", fontSize: 12, fontWeight: 700, color: "#fff",
          }}>✓ Uploaded</div>
          <p style={{ marginTop: 8, fontSize: 12, color: "var(--text-secondary)", marginBottom: 0 }}>
            Tap to replace
          </p>
        </div>
      ) : (
        <>
          <div style={{ fontSize: 40, marginBottom: 12 }}>📄</div>
          <p style={{ margin: "0 0 4px", fontWeight: 600, fontSize: 15 }}>{label}</p>
          <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>{hint}</p>
          <p style={{ margin: "12px 0 0", fontSize: 12, color: "var(--text-tertiary, #9ca3af)" }}>
            JPG, PNG or HEIC · Max 10 MB
          </p>
        </>
      )}
    </div>
  );
}

function SelfieZone({ preview, onFile }: { preview: FilePreview | null; onFile: (f: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);

  const handle = (f: File) => {
    if (!f.type.startsWith("image/")) { toast.error("Please upload an image file."); return; }
    onFile(f);
  };

  return (
    <div
      onClick={() => ref.current?.click()}
      style={{
        border: `2px dashed ${preview ? "var(--success, #22c55e)" : "var(--border-subtle, rgba(0,0,0,0.15))"}`,
        borderRadius: "50%",
        width: 200,
        height: 200,
        margin: "0 auto",
        cursor: "pointer",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        background: preview ? "rgba(34,197,94,0.04)" : "var(--surface-800, #fafafa)",
        overflow: "hidden",
        transition: "all 0.2s",
        position: "relative",
      }}
    >
      <input ref={ref} type="file" accept="image/*" capture="user" style={{ display: "none" }}
        onChange={e => { const f = e.target.files?.[0]; if (f) handle(f); }} />

      {preview ? (
        <>
          <img src={preview.url} alt="selfie" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          <div style={{
            position: "absolute", bottom: 12, background: "#22c55e", borderRadius: 999,
            padding: "3px 10px", fontSize: 11, fontWeight: 700, color: "#fff",
          }}>✓ Done</div>
        </>
      ) : (
        <>
          <span style={{ fontSize: 48 }}>🤳</span>
          <span style={{ fontSize: 13, fontWeight: 600, marginTop: 8 }}>Tap to take selfie</span>
          <span style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 4 }}>or upload photo</span>
        </>
      )}
    </div>
  );
}

// ── Wizard ────────────────────────────────────────────────────────────────────

export default function VerificationWizard({ onComplete, onClose }: WizardProps) {
  const [step, setStep] = useState<Step>("intro");
  const [docType, setDocType] = useState<"passport" | "id_card">("passport");
  const [front, setFront] = useState<FilePreview | null>(null);
  const [back, setBack] = useState<FilePreview | null>(null);
  const [selfie, setSelfie] = useState<FilePreview | null>(null);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string>("");

  const toPreview = (f: File): FilePreview => ({ file: f, url: URL.createObjectURL(f) });

  const submit = async () => {
    if (!front || !selfie) return;
    setStep("processing");
    setError("");

    const form = new FormData();
    form.append("id_document", front.file);
    form.append("selfie_with_id", selfie.file);
    if (back) form.append("id_document_back", back.file);

    try {
      const res = await merchantApi.startVerification(form);
      setResult(res.data);
      setStep("result");
      onComplete(res.data);
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.response?.data?.detail || "Verification failed. Please try again.";
      setError(msg);
      setResult({ status: "Declined", message: msg });
      setStep("result");
    }
  };

  const stepIndex: Record<Step, number> = {
    intro: 0, doc_front: 1, doc_back: 2, selfie: 3, processing: 4, result: 4,
  };
  const totalSteps = docType === "passport" ? 4 : 5;

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 1000,
      background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)",
      display: "flex", alignItems: "center", justifyContent: "center",
      padding: 16,
    }}>
      <div style={{
        background: "var(--surface-950, #fff)",
        color: "var(--text-primary, #111)",
        borderRadius: 20,
        padding: "32px 28px",
        width: "100%",
        maxWidth: 480,
        maxHeight: "90vh",
        overflowY: "auto",
        boxShadow: "0 24px 80px rgba(0,0,0,0.3)",
        position: "relative",
      }}>
        {/* Close */}
        {step !== "processing" && (
          <button onClick={onClose} style={{
            position: "absolute", top: 16, right: 16, background: "none", border: "none",
            cursor: "pointer", fontSize: 20, color: "var(--text-secondary)", lineHeight: 1,
          }}>✕</button>
        )}

        {/* ── STEP: Intro ─────────────────────────────────────── */}
        {step === "intro" && (
          <>
            <div style={{ textAlign: "center", marginBottom: 28 }}>
              <div style={{ fontSize: 56, marginBottom: 12 }}>🛡️</div>
              <h2 style={{ margin: "0 0 8px", fontSize: 22, fontWeight: 800 }}>Verify your identity</h2>
              <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.6 }}>
                Takes about 2 minutes. We use this to keep Koraa safe and protect merchants and buyers.
              </p>
            </div>

            {/* Doc type selector */}
            <div style={{ marginBottom: 24 }}>
              <p style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Choose your document type</p>
              <div style={{ display: "flex", gap: 10 }}>
                {(["passport", "id_card"] as const).map(type => (
                  <button key={type} onClick={() => setDocType(type)} style={{
                    flex: 1, padding: "14px 12px", borderRadius: 12, cursor: "pointer",
                    border: `2px solid ${docType === type ? BRAND : "var(--border-subtle, #e5e7eb)"}`,
                    background: docType === type ? BRAND_LIGHT : "transparent",
                    fontWeight: docType === type ? 700 : 400,
                    color: docType === type ? BRAND : "var(--text-primary)",
                    fontSize: 14, transition: "all 0.15s",
                  }}>
                    {type === "passport" ? "🛂 Passport" : "🪪 National ID"}
                  </button>
                ))}
              </div>
            </div>

            {/* What you need */}
            <div style={{ background: "var(--surface-800, #f9fafb)", borderRadius: 12, padding: "16px 18px", marginBottom: 24 }}>
              <p style={{ margin: "0 0 10px", fontWeight: 600, fontSize: 13 }}>You'll need:</p>
              <ul style={{ margin: 0, padding: "0 0 0 18px", fontSize: 13, lineHeight: 2, color: "var(--text-secondary)" }}>
                <li>{docType === "passport" ? "Your passport (open to photo page)" : "Your national ID card, front and back"}</li>
                <li>A clear selfie of your face</li>
                <li>Good lighting</li>
              </ul>
            </div>

            <button onClick={() => setStep("doc_front")} className="btn btn-primary" style={{ width: "100%", padding: "14px", fontSize: 15, fontWeight: 700 }}>
              Start verification →
            </button>
          </>
        )}

        {/* ── STEP: Document front ───────────────────────────── */}
        {step === "doc_front" && (
          <>
            <StepDots current={1} total={totalSteps} />
            <h3 style={{ margin: "0 0 6px", fontWeight: 800, fontSize: 18 }}>
              {docType === "passport" ? "Passport photo page" : "ID card — front"}
            </h3>
            <p style={{ margin: "0 0 20px", fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.6 }}>
              {docType === "passport"
                ? "Open your passport to the page with your photo. Make sure all text is visible and not glared over."
                : "Place your national ID face-up on a flat surface. All four corners must be visible."}
            </p>

            <UploadZone
              label={docType === "passport" ? "Upload passport photo page" : "Upload ID front"}
              hint="Take a photo or upload from your gallery"
              preview={front}
              onFile={f => setFront(toPreview(f))}
            />

            <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
              <button onClick={() => setStep("intro")} className="btn btn-secondary" style={{ flex: 1 }}>Back</button>
              <button
                onClick={() => setStep(docType === "passport" ? "selfie" : "doc_back")}
                disabled={!front}
                className="btn btn-primary"
                style={{ flex: 2, opacity: front ? 1 : 0.5 }}
              >
                Continue →
              </button>
            </div>
          </>
        )}

        {/* ── STEP: Document back (ID only) ──────────────────── */}
        {step === "doc_back" && (
          <>
            <StepDots current={2} total={totalSteps} />
            <h3 style={{ margin: "0 0 6px", fontWeight: 800, fontSize: 18 }}>ID card — back</h3>
            <p style={{ margin: "0 0 20px", fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.6 }}>
              Flip your ID card and photograph the back side. The barcode and machine-readable zone must be visible.
            </p>

            <UploadZone
              label="Upload ID back"
              hint="Flip your ID card over"
              preview={back}
              onFile={f => setBack(toPreview(f))}
            />

            <p style={{ fontSize: 12, color: "var(--text-secondary)", textAlign: "center", margin: "10px 0" }}>
              Back is optional but improves accuracy
            </p>

            <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
              <button onClick={() => setStep("doc_front")} className="btn btn-secondary" style={{ flex: 1 }}>Back</button>
              <button onClick={() => setStep("selfie")} className="btn btn-primary" style={{ flex: 2 }}>
                {back ? "Continue →" : "Skip →"}
              </button>
            </div>
          </>
        )}

        {/* ── STEP: Selfie ───────────────────────────────────── */}
        {step === "selfie" && (
          <>
            <StepDots current={docType === "passport" ? 2 : 3} total={totalSteps} />
            <h3 style={{ margin: "0 0 6px", fontWeight: 800, fontSize: 18 }}>Take a selfie</h3>
            <p style={{ margin: "0 0 20px", fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.6 }}>
              Look straight at the camera. Remove glasses or hats. Make sure your face is fully visible and evenly lit.
            </p>

            <SelfieZone preview={selfie} onFile={f => setSelfie(toPreview(f))} />

            <ul style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 2, marginTop: 20, paddingLeft: 18 }}>
              <li>Neutral expression, face the camera</li>
              <li>No sunglasses or face coverings</li>
              <li>Good lighting — avoid shadows</li>
            </ul>

            <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
              <button onClick={() => setStep(docType === "passport" ? "doc_front" : "doc_back")} className="btn btn-secondary" style={{ flex: 1 }}>Back</button>
              <button onClick={submit} disabled={!selfie} className="btn btn-primary" style={{ flex: 2, opacity: selfie ? 1 : 0.5 }}>
                Submit for verification →
              </button>
            </div>
          </>
        )}

        {/* ── STEP: Processing ───────────────────────────────── */}
        {step === "processing" && (
          <div style={{ textAlign: "center", padding: "20px 0" }}>
            <div style={{ fontSize: 56, marginBottom: 16 }}>
              <span style={{ display: "inline-block", animation: "spin 1.5s linear infinite" }}>🔍</span>
            </div>
            <h3 style={{ margin: "0 0 10px", fontWeight: 800, fontSize: 20 }}>Verifying your identity…</h3>
            <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.6 }}>
              We're checking your document and matching your face.
              <br />This takes about 10–30 seconds.
            </p>
            <div style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 8 }}>
              {["Reading document data", "Validating document", "Matching your face"].map((s, i) => (
                <div key={s} style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--surface-800, #f9fafb)", borderRadius: 10, padding: "10px 14px" }}>
                  <span style={{ fontSize: 16 }}>⏳</span>
                  <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>{s}</span>
                </div>
              ))}
            </div>
            <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
          </div>
        )}

        {/* ── STEP: Result ───────────────────────────────────── */}
        {step === "result" && result && (
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 64, marginBottom: 16 }}>
              {result.status === "Approved" ? "✅" : result.status === "In Review" ? "🔎" : "❌"}
            </div>
            <h3 style={{ margin: "0 0 8px", fontWeight: 800, fontSize: 22 }}>
              {result.status === "Approved"
                ? "Identity Verified!"
                : result.status === "In Review"
                ? "Under Review"
                : "Verification Failed"}
            </h3>
            <p style={{ margin: "0 0 20px", color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.6 }}>
              {result.message}
            </p>

            {/* Extracted data */}
            {result.passport_data?.document_number && (
              <div style={{ background: "var(--surface-800, #f9fafb)", borderRadius: 12, padding: "14px 18px", marginBottom: 16, textAlign: "left" }}>
                <p style={{ margin: "0 0 8px", fontWeight: 700, fontSize: 13 }}>Extracted from document</p>
                {[
                  ["Name", [result.passport_data.given_names, result.passport_data.surname].filter(Boolean).join(" ")],
                  ["Document No.", result.passport_data.document_number],
                  ["Nationality", result.passport_data.country],
                  ["Type", result.passport_data.document_type === "P" ? "Passport" : "National ID"],
                ].filter(([, v]) => v).map(([k, v]) => (
                  <div key={k as string} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "3px 0" }}>
                    <span style={{ color: "var(--text-secondary)" }}>{k}</span>
                    <span style={{ fontWeight: 600 }}>{v}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Face match score */}
            {result.face_match?.match_score !== undefined && (
              <div style={{ background: "var(--surface-800, #f9fafb)", borderRadius: 12, padding: "14px 18px", marginBottom: 16, textAlign: "left" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 700 }}>Face match</span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: result.face_match.verified ? "#22c55e" : "#ef4444" }}>
                    {result.face_match.match_score}%
                  </span>
                </div>
                <div style={{ background: "var(--border-subtle, #e5e7eb)", borderRadius: 999, height: 6, overflow: "hidden" }}>
                  <div style={{
                    height: "100%", borderRadius: 999,
                    width: `${result.face_match.match_score}%`,
                    background: result.face_match.verified ? "#22c55e" : "#ef4444",
                    transition: "width 0.6s ease",
                  }} />
                </div>
              </div>
            )}

            {/* Warnings */}
            {result.warnings?.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                {result.warnings.map((w: any, i: number) => (
                  <div key={i} style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.15)", borderRadius: 10, padding: "10px 14px", marginBottom: 8, fontSize: 13, color: "#b91c1c", textAlign: "left" }}>
                    ⚠ {w.message}
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
              {result.status === "Declined" && (
                <button onClick={() => { setStep("intro"); setFront(null); setBack(null); setSelfie(null); setResult(null); }} className="btn btn-secondary" style={{ flex: 1 }}>
                  Try again
                </button>
              )}
              <button onClick={onClose} className="btn btn-primary" style={{ flex: 2 }}>
                {result.status === "Approved" ? "Done ✓" : "Close"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
