"use client";
/**
 * VerificationWizard — in-app identity verification
 * Steps: intro → doc_front → doc_back → selfie → processing → result
 */
import React, { useCallback, useRef, useState } from "react";
import { merchantApi } from "@/lib/api";
import { toast } from "@/lib/toast";

type Step = "intro" | "doc_front" | "doc_back" | "selfie" | "processing" | "result";

interface WizardProps {
  onComplete: (data: any) => void;
  onClose: () => void;
  fullPage?: boolean;
}

interface FilePreview {
  file: File;
  url: string;
}

const BRAND = "var(--brand-500, #f97316)";
const BRAND_LIGHT = "var(--brand-tint, rgba(249,115,22,0.08))";

// ── SVG Icons ─────────────────────────────────────────────────────────────────

function IconShield({ size = 56, color = BRAND }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}

function IconID({ size = 40, color = "var(--text-secondary,#6b7280)" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <circle cx="8" cy="12" r="2" />
      <path d="M14 9h4M14 13h2" />
    </svg>
  );
}

function IconPassport({ size = 40, color = "var(--text-secondary,#6b7280)" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="2" width="16" height="20" rx="2" />
      <circle cx="12" cy="10" r="3" />
      <path d="M7 17h10M7 20h6" />
    </svg>
  );
}

function IconCamera({ size = 40, color = "var(--text-secondary,#6b7280)" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  );
}

function IconFace({ size = 48, color = "var(--text-secondary,#6b7280)" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
    </svg>
  );
}

function IconCheck({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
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

function IconSpinner({ size = 40, color = BRAND }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round">
      <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
      <style>{`@keyframes vw-spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}`}</style>
      <g style={{ transformOrigin: "50% 50%", animation: "vw-spin 1s linear infinite" }}>
        <path d="M12 2v4" stroke={color} />
      </g>
    </svg>
  );
}

// ── Step dots ─────────────────────────────────────────────────────────────────

function StepDots({ current, total }: { current: number; total: number }) {
  return (
    <div style={{ display: "flex", gap: 6, justifyContent: "center", marginBottom: 24 }}>
      {Array.from({ length: total }).map((_, i) => (
        <div key={i} style={{
          width: i === current ? 24 : 8, height: 8, borderRadius: 999,
          background: i === current ? BRAND : "var(--border-subtle,rgba(0,0,0,0.12))",
          transition: "width 0.3s",
        }} />
      ))}
    </div>
  );
}

// ── Upload zone ───────────────────────────────────────────────────────────────

function UploadZone({
  label, hint, preview, onFile, capture,
}: {
  label: string; hint: string; preview: FilePreview | null;
  onFile: (f: File) => void; capture?: "environment" | "user";
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);

  const handle = (f: File) => {
    if (!f.type.startsWith("image/")) { toast.error("Please upload an image file."); return; }
    if (f.size > 10 * 1024 * 1024) { toast.error("File too large. Max 10 MB."); return; }
    onFile(f);
  };

  return (
    <div>
      {/* Drop zone */}
      <div
        onDragOver={e => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={e => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) handle(f); }}
        style={{
          border: `2px dashed ${drag ? BRAND : preview ? "var(--success,#22c55e)" : "var(--border-subtle,rgba(0,0,0,0.15))"}`,
          borderRadius: 16, padding: preview ? 8 : 36, textAlign: "center",
          background: drag ? BRAND_LIGHT : preview ? "rgba(34,197,94,0.04)" : "var(--surface-800,#fafafa)",
          transition: "all 0.2s", position: "relative", overflow: "hidden",
        }}
      >
        {/* hidden file inputs */}
        <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }}
          onChange={e => { const f = e.target.files?.[0]; if (f) handle(f); }} />
        <input ref={camRef} type="file" accept="image/*" capture={capture ?? "environment"} style={{ display: "none" }}
          onChange={e => { const f = e.target.files?.[0]; if (f) handle(f); }} />

        {preview ? (
          <div style={{ position: "relative", width: "100%", display: "flex", justifyContent: "center" }}>
            <img src={preview.url} alt="preview" style={{ maxHeight: 300, maxWidth: "100%", borderRadius: 10, objectFit: "contain" }} />
            <div style={{
              position: "absolute", top: 8, right: 8, background: "#22c55e", borderRadius: 999,
              padding: "4px 10px", fontSize: 12, fontWeight: 700, color: "#fff",
              display: "flex", alignItems: "center", gap: 4,
            }}>
              <IconCheck size={12} /> Uploaded
            </div>
          </div>
        ) : (
          <>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 12 }}>
              <IconID />
            </div>
            <p style={{ margin: "0 0 4px", fontWeight: 600, fontSize: 15 }}>{label}</p>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>{hint}</p>
            <p style={{ margin: "12px 0 0", fontSize: 12, color: "var(--text-tertiary,#9ca3af)" }}>
              Drag & drop · JPG, PNG, HEIC · Max 10 MB
            </p>
          </>
        )}
      </div>

      {/* Action buttons */}
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button
          type="button"
          onClick={() => camRef.current?.click()}
          style={{
            flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
            padding: "10px 12px", borderRadius: 10, cursor: "pointer", fontSize: 13, fontWeight: 600,
            border: `1.5px solid ${BRAND}`, background: BRAND_LIGHT, color: BRAND,
          }}
        >
          <IconCamera size={16} color={BRAND} /> Take photo
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          style={{
            flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
            padding: "10px 12px", borderRadius: 10, cursor: "pointer", fontSize: 13, fontWeight: 600,
            border: "1.5px solid var(--border-subtle,#e5e7eb)", background: "transparent",
            color: "var(--text-secondary)",
          }}
        >
          Upload from gallery
        </button>
      </div>
    </div>
  );
}

// ── Selfie zone ───────────────────────────────────────────────────────────────

function SelfieZone({ preview, onFile }: { preview: FilePreview | null; onFile: (f: File) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);

  const handle = (f: File) => {
    if (!f.type.startsWith("image/")) { toast.error("Please upload an image file."); return; }
    onFile(f);
  };

  return (
    <div>
      <div style={{
        border: `2px dashed ${preview ? "var(--success,#22c55e)" : "var(--border-subtle,rgba(0,0,0,0.15))"}`,
        borderRadius: "50%", width: 200, height: 200, margin: "0 auto",
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
        background: preview ? "rgba(34,197,94,0.04)" : "var(--surface-800,#fafafa)",
        overflow: "hidden", position: "relative",
      }}>
        <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }}
          onChange={e => { const f = e.target.files?.[0]; if (f) handle(f); }} />
        <input ref={camRef} type="file" accept="image/*" capture="user" style={{ display: "none" }}
          onChange={e => { const f = e.target.files?.[0]; if (f) handle(f); }} />

        {preview ? (
          <>
            <img src={preview.url} alt="selfie" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            <div style={{
              position: "absolute", bottom: 12, background: "#22c55e", borderRadius: 999,
              padding: "3px 10px", fontSize: 11, fontWeight: 700, color: "#fff",
              display: "flex", alignItems: "center", gap: 4,
            }}>
              <IconCheck size={10} /> Done
            </div>
          </>
        ) : (
          <>
            <IconFace size={48} />
            <span style={{ fontSize: 13, fontWeight: 600, marginTop: 10 }}>Your face here</span>
          </>
        )}
      </div>

      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <button type="button" onClick={() => camRef.current?.click()}
          style={{
            flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
            padding: "10px 12px", borderRadius: 10, cursor: "pointer", fontSize: 13, fontWeight: 600,
            border: `1.5px solid ${BRAND}`, background: BRAND_LIGHT, color: BRAND,
          }}>
          <IconCamera size={16} color={BRAND} /> Take selfie
        </button>
        <button type="button" onClick={() => fileRef.current?.click()}
          style={{
            flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
            padding: "10px 12px", borderRadius: 10, cursor: "pointer", fontSize: 13, fontWeight: 600,
            border: "1.5px solid var(--border-subtle,#e5e7eb)", background: "transparent",
            color: "var(--text-secondary)",
          }}>
          Upload photo
        </button>
      </div>
    </div>
  );
}

// ── Wizard ────────────────────────────────────────────────────────────────────

export default function VerificationWizard({ onComplete, onClose, fullPage = false }: WizardProps) {
  const [step, setStep] = useState<Step>("intro");
  const [docType, setDocType] = useState<"passport" | "id_card">("passport");
  const [front, setFront] = useState<FilePreview | null>(null);
  const [back, setBack] = useState<FilePreview | null>(null);
  const [selfie, setSelfie] = useState<FilePreview | null>(null);
  const [result, setResult] = useState<any>(null);

  const toPreview = (f: File): FilePreview => ({ file: f, url: URL.createObjectURL(f) });

  const submit = async () => {
    if (!front || !selfie) return;
    setStep("processing");

    const form = new FormData();
    form.append("id_document", front.file);
    form.append("selfie_with_id", selfie.file);
    if (back) form.append("id_document_back", back.file);

    try {
      const res = await merchantApi.startVerification(form);
      const data = res.data;
      setResult(data);
      setStep("result");
      onComplete(data);
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.response?.data?.detail ||
        err?.response?.data?.message || "Verification failed. Please try again.";
      setResult({ status: "Declined", message: msg });
      setStep("result");
      onComplete({ status: "Declined", message: msg });
    }
  };

  const totalSteps = docType === "passport" ? 4 : 5;

  const containerStyle: React.CSSProperties = fullPage ? {
    width: "100%",
    maxWidth: "100%",
    padding: "24px",
    borderRadius: 0,
    maxHeight: "none",
    boxShadow: "none",
    background: "transparent",
    color: "var(--text-primary,#111)",
  } : {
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

  const overlayStyle: React.CSSProperties = fullPage ? {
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
  } : {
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

  return (
    <div style={overlayStyle}>
      <div style={{ ...containerStyle, background: fullPage ? "transparent" : containerStyle.background }}>
        {step !== "processing" && !fullPage && (
          <button onClick={onClose} style={{
            position: "absolute", top: 16, right: 16, background: "none", border: "none",
            cursor: "pointer", fontSize: 20, color: "var(--text-secondary)", lineHeight: 1,
          }}>✕</button>
        )}

        {step !== "processing" && fullPage && (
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
                Takes about 2 minutes. We use this to keep Koraa safe for merchants and buyers.
              </p>
            </div>

            <div style={{ marginBottom: 24 }}>
              <p style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Choose your document type</p>
              <div style={{ display: "flex", gap: 10 }}>
                {(["passport", "id_card"] as const).map(type => (
                  <button key={type} onClick={() => setDocType(type)} style={{
                    flex: 1, padding: "14px 12px", borderRadius: 12, cursor: "pointer",
                    border: `2px solid ${docType === type ? BRAND : "var(--border-subtle,#e5e7eb)"}`,
                    background: docType === type ? BRAND_LIGHT : "transparent",
                    fontWeight: docType === type ? 700 : 400,
                    color: docType === type ? BRAND : "var(--text-primary)",
                    fontSize: 14, transition: "all 0.15s",
                    display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                  }}>
                    {type === "passport"
                      ? <><IconPassport size={20} color={docType === type ? BRAND : "currentColor"} /> Passport</>
                      : <><IconID size={20} color={docType === type ? BRAND : "currentColor"} /> National ID</>}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ background: "var(--surface-800,#f9fafb)", borderRadius: 12, padding: "16px 18px", marginBottom: 24 }}>
              <p style={{ margin: "0 0 10px", fontWeight: 600, fontSize: 13 }}>You'll need:</p>
              <ul style={{ margin: 0, padding: "0 0 0 18px", fontSize: 13, lineHeight: 2, color: "var(--text-secondary)" }}>
                <li>{docType === "passport" ? "Passport (open to photo page)" : "National ID card, front and back"}</li>
                <li>A clear selfie of your face</li>
                <li>Good lighting</li>
              </ul>
            </div>

            <button onClick={() => setStep("doc_front")} className="btn btn-primary"
              style={{ width: "100%", padding: "14px", fontSize: 15, fontWeight: 700 }}>
              Start verification →
            </button>
          </>
        )}

        {/* ── DOC FRONT ──────────────────────────────────────── */}
        {step === "doc_front" && (
          <>
            <StepDots current={1} total={totalSteps} />
            <h3 style={{ margin: "0 0 6px", fontWeight: 800, fontSize: 18 }}>
              {docType === "passport" ? "Passport — photo page" : "ID card — front"}
            </h3>
            <p style={{ margin: "0 0 20px", fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.6 }}>
              {docType === "passport"
                ? "Open your passport to the page with your photo. All text must be visible and unobscured."
                : "Place your ID face-up on a flat surface. All four corners must be visible."}
            </p>

            <UploadZone
              label={docType === "passport" ? "Passport photo page" : "ID card front"}
              hint="Take a photo or upload from your gallery"
              preview={front}
              onFile={f => setFront(toPreview(f))}
              capture="environment"
            />

            <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
              <button onClick={() => setStep("intro")} className="btn btn-secondary" style={{ flex: 1 }}>Back</button>
              <button
                onClick={() => setStep(docType === "passport" ? "selfie" : "doc_back")}
                disabled={!front} className="btn btn-primary"
                style={{ flex: 2, opacity: front ? 1 : 0.5 }}>
                Continue →
              </button>
            </div>
          </>
        )}

        {/* ── DOC BACK ───────────────────────────────────────── */}
        {step === "doc_back" && (
          <>
            <StepDots current={2} total={totalSteps} />
            <h3 style={{ margin: "0 0 6px", fontWeight: 800, fontSize: 18 }}>ID card — back</h3>
            <p style={{ margin: "0 0 20px", fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.6 }}>
              Flip your ID card over. The barcode and machine-readable zone must be visible.
            </p>

            <UploadZone
              label="ID card back"
              hint="Flip your ID over and photograph the back"
              preview={back}
              onFile={f => setBack(toPreview(f))}
              capture="environment"
            />

            <p style={{ fontSize: 12, color: "var(--text-secondary)", textAlign: "center", margin: "10px 0 0" }}>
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

        {/* ── SELFIE ─────────────────────────────────────────── */}
        {step === "selfie" && (
          <>
            <StepDots current={docType === "passport" ? 2 : 3} total={totalSteps} />
            <h3 style={{ margin: "0 0 6px", fontWeight: 800, fontSize: 18 }}>Take a selfie</h3>
            <p style={{ margin: "0 0 20px", fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.6 }}>
              Face the camera directly. No glasses or hats. Ensure your full face is evenly lit.
            </p>

            <SelfieZone preview={selfie} onFile={f => setSelfie(toPreview(f))} />

            <ul style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 2, marginTop: 20, paddingLeft: 18 }}>
              <li>Neutral expression, face the camera</li>
              <li>No sunglasses or face coverings</li>
              <li>Good lighting — avoid shadows</li>
            </ul>

            <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
              <button onClick={() => setStep(docType === "passport" ? "doc_front" : "doc_back")} className="btn btn-secondary" style={{ flex: 1 }}>Back</button>
              <button onClick={submit} disabled={!selfie} className="btn btn-primary"
                style={{ flex: 2, opacity: selfie ? 1 : 0.5 }}>
                Submit for verification →
              </button>
            </div>
          </>
        )}

        {/* ── PROCESSING ─────────────────────────────────────── */}
        {step === "processing" && (
          <div style={{ textAlign: "center", padding: "20px 0" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 16 }}>
              <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke={BRAND} strokeWidth="2" strokeLinecap="round">
                <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                <style>{`@keyframes vw-rot{from{transform:rotate(0)}to{transform:rotate(360deg)}}`}</style>
                <g style={{ transformOrigin: "12px 12px", animation: "vw-rot 1s linear infinite" }}>
                  <circle cx="12" cy="2" r="1.5" fill={BRAND} stroke="none" />
                </g>
              </svg>
            </div>
            <h3 style={{ margin: "0 0 10px", fontWeight: 800, fontSize: 20 }}>Verifying your identity…</h3>
            <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.6 }}>
              Checking your document and matching your face.
              <br />This takes about 10–30 seconds.
            </p>
            <div style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 8 }}>
              {["Reading document data", "Validating document", "Matching your face"].map(s => (
                <div key={s} style={{
                  display: "flex", alignItems: "center", gap: 10,
                  background: "var(--surface-800,#f9fafb)", borderRadius: 10, padding: "10px 14px",
                }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={BRAND} strokeWidth="2.5">
                    <circle cx="12" cy="12" r="10" strokeOpacity="0.3" />
                    <path d="M12 6v6l4 2" />
                  </svg>
                  <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>{s}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── RESULT ─────────────────────────────────────────── */}
        {step === "result" && result && (
          <div style={{ textAlign: "center" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 16 }}>
              {result.status === "Approved" ? (
                <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <polyline points="9 12 11 14 15 10" />
                </svg>
              ) : result.status === "In Review" ? (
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
              {result.status === "Approved" ? "Identity Verified!" : result.status === "In Review" ? "Under Review" : "Verification Failed"}
            </h3>
            <p style={{ margin: "0 0 20px", color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.6 }}>
              {result.message}
            </p>

            {result.passport_data?.document_number && (
              <div style={{ background: "var(--surface-800,#f9fafb)", borderRadius: 12, padding: "14px 18px", marginBottom: 16, textAlign: "left" }}>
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

            {result.face_match?.match_score !== undefined && (
              <div style={{ background: "var(--surface-800,#f9fafb)", borderRadius: 12, padding: "14px 18px", marginBottom: 16, textAlign: "left" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 700 }}>Face match</span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: result.face_match.verified ? "#22c55e" : "#ef4444" }}>
                    {result.face_match.match_score}%
                  </span>
                </div>
                <div style={{ background: "var(--border-subtle,#e5e7eb)", borderRadius: 999, height: 6, overflow: "hidden" }}>
                  <div style={{
                    height: "100%", borderRadius: 999, width: `${result.face_match.match_score}%`,
                    background: result.face_match.verified ? "#22c55e" : "#ef4444",
                    transition: "width 0.6s ease",
                  }} />
                </div>
              </div>
            )}

            {result.warnings?.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                {result.warnings.map((w: any, i: number) => (
                  <div key={i} style={{
                    background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.15)",
                    borderRadius: 10, padding: "10px 14px", marginBottom: 8,
                    fontSize: 13, color: "#b91c1c", textAlign: "left",
                    display: "flex", alignItems: "flex-start", gap: 8,
                  }}>
                    <span style={{ marginTop: 1 }}><IconWarning /></span>
                    {w.message}
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
              {result.status === "Declined" && (
                <button onClick={() => { setStep("intro"); setFront(null); setBack(null); setSelfie(null); setResult(null); }}
                  className="btn btn-secondary" style={{ flex: 1 }}>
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
