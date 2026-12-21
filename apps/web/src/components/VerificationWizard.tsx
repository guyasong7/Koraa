"use client";
/**
 * VerificationWizard — manual identity verification for Koraa.
 *
 * Steps: intro → doc_front → doc_back → selfie → processing → result
 *
 * The merchant uploads photos of their ID and a selfie. Koraa accepts every
 * submission into the manual review queue and emails the reviewer; the
 * merchant is emailed once the identity is approved.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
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

const MAX_UPLOAD_EDGE = 2048;
const JPEG_QUALITY = 0.85;
const SKIP_COMPRESSION_BYTES = 1.5 * 1024 * 1024;
const MAX_ORIGINAL_BYTES = 10 * 1024 * 1024;

function replaceExtensionWithJpg(name: string): string {
  if (/\.(jpe?g)$/i.test(name)) return name;
  const base = name.replace(/\.[^.]+$/, "");
  return `${base || "document"}.jpg`;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function validateImageFile(file: File): string | null {
  const looksLikeImage =
    file.type.startsWith("image/") ||
    /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(file.name);
  if (!looksLikeImage) {
    return "Please choose an image file (JPG, PNG or WEBP).";
  }
  if (file.size > MAX_ORIGINAL_BYTES) {
    return "That photo is larger than 10 MB. Please choose a smaller image.";
  }
  return null;
}

async function decodeImageFile(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall through to <img> decoding for browsers/formats it cannot handle.
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Could not decode image"));
      image.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * Phone cameras produce 4-12 MB photos. Downscale and re-encode them in the
 * browser before upload so submissions stay fast on mobile networks and don't
 * hit the server's request-body limit. Falls back to the original file when
 * the browser cannot decode it (e.g. HEIC without a decoder).
 */
async function compressImageForUpload(file: File): Promise<File> {
  if (typeof document === "undefined") return file;
  if (!file.type.startsWith("image/") || /hei[cf]/i.test(file.type)) return file;

  try {
    const decoded = await decodeImageFile(file);
    try {
      const scale = Math.min(1, MAX_UPLOAD_EDGE / Math.max(decoded.width, decoded.height));
      if (scale === 1 && file.size <= SKIP_COMPRESSION_BYTES) return file;

      const width = Math.max(1, Math.round(decoded.width * scale));
      const height = Math.max(1, Math.round(decoded.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;

      // JPEG has no alpha channel; fill white so transparent PNGs do not turn black.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(decoded.source, 0, 0, width, height);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
      );
      if (!blob) return file;
      // If re-encoding made an already-small file larger, keep the original.
      if (blob.size >= file.size && file.size <= MAX_ORIGINAL_BYTES) return file;

      return new File([blob], replaceExtensionWithJpg(file.name), {
        type: "image/jpeg",
        lastModified: file.lastModified,
      });
    } finally {
      decoded.cleanup();
    }
  } catch {
    return file;
  }
}

// ── SVG Icons ─────────────────────────────────────────────────────────────────

type IconProps = { size?: number; className?: string };

function IconShield({ size = 24, className }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <polyline points="9 12 11 14 15 10" />
    </svg>
  );
}

function IconID({ size = 24, className }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <circle cx="8" cy="12" r="2" />
      <path d="M14 9h4M14 13h2" />
    </svg>
  );
}

function IconPassport({ size = 24, className }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="2" width="16" height="20" rx="2" />
      <circle cx="12" cy="10" r="3" />
      <path d="M7 17h10M7 20h6" />
    </svg>
  );
}

function IconCamera({ size = 24, className }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  );
}

function IconFace({ size = 24, className }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
    </svg>
  );
}

function IconCheck({ size = 16, className }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function IconArrowRight({ size = 16, className }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </svg>
  );
}

function IconArrowLeft({ size = 16, className }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="12 19 5 12 12 5" />
    </svg>
  );
}

function IconLock({ size = 16, className }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}

function IconUpload({ size = 16, className }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}

function IconInfo({ size = 16, className }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}

function IconClock({ size = 24, className }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <polyline points="12 7 12 12 15.5 14" />
    </svg>
  );
}

function IconAlert({ size = 24, className }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

// ── Stepper ───────────────────────────────────────────────────────────────────

function Stepper({
  steps,
  current,
}: {
  steps: Array<{ key: string; label: string }>;
  current: number;
}) {
  return (
    <ol className="mb-6 flex items-center gap-2">
      {steps.map((step, index) => {
        const complete = index < current;
        const active = index === current;
        return (
          <li
            key={step.key}
            className={`flex items-center gap-2 ${index < steps.length - 1 ? "flex-1" : ""}`}
          >
            <span
              className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border text-[11px] font-semibold transition-colors ${
                complete
                  ? "border-brand-solid bg-brand-solid text-on-brand-solid"
                  : active
                    ? "border-brand-solid bg-brand-tint text-brand-text"
                    : "border-border bg-surface-950 text-text-muted"
              }`}
            >
              {complete ? <IconCheck size={12} /> : index + 1}
            </span>
            <span
              className={`text-[11px] font-medium sm:text-xs ${
                active || complete ? "text-text-primary" : "text-text-muted"
              }`}
            >
              {step.label}
            </span>
            {index < steps.length - 1 && (
              <span
                className={`mx-1 h-px min-w-3 flex-1 ${complete ? "bg-brand-solid" : "bg-border"}`}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}

// ── Upload zone ───────────────────────────────────────────────────────────────

function UploadZone({
  label,
  hint,
  icon,
  preview,
  onFile,
  onRemove,
  capture,
  actionLabel,
  galleryLabel,
}: {
  label: string;
  hint: string;
  icon: React.ReactNode;
  preview: FilePreview | null;
  onFile: (f: File) => void;
  onRemove: () => void;
  capture?: "environment" | "user";
  actionLabel: string;
  galleryLabel: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);

  const handle = (f: File) => {
    const problem = validateImageFile(f);
    if (problem) {
      toast.error(problem);
      return;
    }
    onFile(f);
  };

  const openGallery = () => fileRef.current?.click();

  return (
    <div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) handle(f);
        }}
      />
      <input
        ref={camRef}
        type="file"
        accept="image/*"
        capture={capture ?? "environment"}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) handle(f);
        }}
      />

      {preview ? (
        <div className="rounded-2xl border border-border bg-surface-950 p-3">
          <div className="relative flex min-h-[220px] max-h-[320px] items-center justify-center overflow-hidden rounded-xl bg-surface-850">
            <img
              src={preview.url}
              alt={`${label} preview`}
              className="max-h-[300px] w-auto max-w-full object-contain"
            />
            <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-success px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm">
              <IconCheck size={11} /> Added
            </span>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3 px-1">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-text-primary">{preview.file.name}</p>
              <p className="mt-0.5 text-xs text-text-muted">{formatFileSize(preview.file.size)}</p>
            </div>
            <button
              type="button"
              onClick={onRemove}
              className="btn btn-ghost btn-sm shrink-0"
              style={{ color: "var(--danger)" }}
            >
              Remove
            </button>
          </div>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          aria-label={label}
          onClick={openGallery}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openGallery();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const f = e.dataTransfer.files?.[0];
            if (f) handle(f);
          }}
          className={`flex min-h-[230px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors ${
            drag
              ? "border-brand-solid bg-brand-tint"
              : "border-border-strong bg-surface-950 hover:border-brand-solid hover:bg-brand-tint"
          }`}
        >
          <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl border border-brand-tint-border bg-brand-tint text-brand-text">
            {icon}
          </div>
          <p className="text-sm font-semibold text-text-primary">{label}</p>
          <p className="mt-1.5 max-w-xs text-xs leading-5 text-text-secondary">{hint}</p>
          <p className="mt-4 text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">
            Drag &amp; drop or click to browse
          </p>
        </div>
      )}

      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => camRef.current?.click()}
          className="btn btn-secondary"
        >
          <IconCamera size={16} /> {actionLabel}
        </button>
        <button type="button" onClick={openGallery} className="btn btn-secondary">
          <IconUpload size={16} /> {galleryLabel}
        </button>
      </div>
    </div>
  );
}

// ── Live selfie capture ───────────────────────────────────────────────────────

type FaceDetectorLike = {
  detect(source: CanvasImageSource): Promise<
    Array<{ boundingBox: { x: number; y: number; width: number; height: number } }>
  >;
};

const SELFIE_STABLE_MS = 1100;
const SELFIE_ANALYSIS_SIZE = 64;
const SELFIE_SAMPLE_INTERVAL = 160;

function evaluateDetectedFaces(
  faces: Array<{ boundingBox: { x: number; y: number; width: number; height: number } }>,
  videoWidth: number,
  videoHeight: number,
): { ok: boolean; message: string } {
  if (faces.length === 0) {
    return { ok: false, message: "Position your face in the circle" };
  }
  if (faces.length > 1) {
    return { ok: false, message: "Only one person in frame" };
  }

  const box = faces[0].boundingBox;
  if (!box || box.width <= 0 || box.height <= 0) {
    return { ok: false, message: "Position your face in the circle" };
  }
  const cx = (box.x + box.width / 2) / videoWidth;
  const cy = (box.y + box.height / 2) / videoHeight;
  const relativeSize = Math.max(box.width / videoWidth, box.height / videoHeight);

  if (relativeSize < 0.14) {
    return { ok: false, message: "Move a little closer" };
  }
  if (relativeSize > 0.84) {
    return { ok: false, message: "Move back a little" };
  }
  if (Math.abs(cx - 0.5) > 0.2 || Math.abs(cy - 0.5) > 0.22) {
    return { ok: false, message: "Center your face in the circle" };
  }
  return { ok: true, message: "Face detected — hold still" };
}

/**
 * Lightweight fallback face-presence heuristic for browsers without the
 * experimental FaceDetector API. It looks for a reasonably sized, centered
 * region of skin tones with enough brightness and contrast (eyes, hair,
 * background) to be a face rather than a flat wall. It is intentionally
 * conservative; the merchant can always press "Capture now" or upload a photo.
 */
function analyseSelfieFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
): { ok: boolean; message: string } {
  const size = SELFIE_ANALYSIS_SIZE;
  if (canvas.width !== size) canvas.width = size;
  if (canvas.height !== size) canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { ok: false, message: "Position your face in the circle" };

  const crop = Math.min(video.videoWidth, video.videoHeight);
  ctx.drawImage(
    video,
    (video.videoWidth - crop) / 2,
    (video.videoHeight - crop) / 2,
    crop,
    crop,
    0,
    0,
    size,
    size,
  );

  let imageData: ImageData;
  try {
    imageData = ctx.getImageData(0, 0, size, size);
  } catch {
    return { ok: false, message: "Position your face in the circle" };
  }

  const pixels = imageData.data;
  let circlePixels = 0;
  let circleSkin = 0;
  let outerPixels = 0;
  let outerSkin = 0;
  let totalSkin = 0;
  let sumX = 0;
  let sumY = 0;
  let minX = size;
  let maxX = -1;
  let minY = size;
  let maxY = -1;
  let brightnessSum = 0;
  let brightnessSqSum = 0;
  const radius = 0.34;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = (y * size + x) * 4;
      const r = pixels[index];
      const g = pixels[index + 1];
      const b = pixels[index + 2];
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const inCircle = dx * dx + dy * dy <= radius * radius;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;

      if (inCircle) {
        circlePixels += 1;
        brightnessSum += luma;
        brightnessSqSum += luma * luma;
      } else {
        outerPixels += 1;
      }

      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      const looksLikeSkin =
        r > 55 &&
        g > 35 &&
        b > 20 &&
        r > g &&
        r > b &&
        r - Math.min(g, b) > 10 &&
        cb >= 77 &&
        cb <= 135 &&
        cr >= 130 &&
        cr <= 178;

      if (!looksLikeSkin) continue;

      totalSkin += 1;
      sumX += x;
      sumY += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (inCircle) {
        circleSkin += 1;
      } else {
        outerSkin += 1;
      }
    }
  }

  if (circlePixels === 0) return { ok: false, message: "Position your face in the circle" };

  const averageBrightness = brightnessSum / circlePixels;
  const variance = Math.max(0, brightnessSqSum / circlePixels - averageBrightness ** 2);
  const contrast = Math.sqrt(variance);
  const totalFraction = totalSkin / (size * size);
  const centerRatio = circleSkin / circlePixels;
  const outerRatio = outerPixels > 0 ? outerSkin / outerPixels : 0;

  if (averageBrightness < 35) {
    return { ok: false, message: "Too dark — move to brighter light" };
  }
  if (contrast < 7) {
    return { ok: false, message: "Move to more even lighting" };
  }
  if (totalFraction < 0.025 || centerRatio < 0.12) {
    return { ok: false, message: "Position your face in the circle" };
  }
  if (centerRatio > 0.86) {
    return { ok: false, message: "Move back a little" };
  }
  if (outerRatio > 0.64) {
    return { ok: false, message: "Use a plainer background" };
  }

  const cx = (sumX / totalSkin + 0.5) / size;
  const cy = (sumY / totalSkin + 0.5) / size;
  const boxWidth = (maxX - minX + 1) / size;
  const boxHeight = (maxY - minY + 1) / size;
  if (Math.abs(cx - 0.5) > 0.12 || Math.abs(cy - 0.5) > 0.14) {
    return { ok: false, message: "Center your face in the circle" };
  }
  if (boxWidth < 0.18 || boxHeight < 0.18) {
    return { ok: false, message: "Move a little closer" };
  }
  if (boxWidth > 0.95 || boxHeight > 0.95) {
    return { ok: false, message: "Move back a little" };
  }

  return { ok: true, message: "Face detected — hold still" };
}

function SelfieCapture({
  preview,
  onFile,
  onRemove,
}: {
  preview: FilePreview | null;
  onFile: (f: File) => void;
  onRemove: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const detectorRef = useRef<FaceDetectorLike | null>(null);
  const detectorUnavailableRef = useRef(false);
  const captureLockRef = useRef(false);
  const stableSinceRef = useRef(0);
  const generationRef = useRef(0);
  const mountedRef = useRef(true);
  const onFileRef = useRef(onFile);
  onFileRef.current = onFile;

  const [cameraState, setCameraState] = useState<"starting" | "ready" | "error">("starting");
  const [cameraError, setCameraError] = useState("");
  const [guidance, setGuidance] = useState("Starting camera...");
  const [progress, setProgress] = useState(0);
  const [drag, setDrag] = useState(false);

  const stopCamera = useCallback(() => {
    generationRef.current += 1;
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    stableSinceRef.current = 0;
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    const generation = generationRef.current;
    captureLockRef.current = false;

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Live camera isn't available here. Take a photo or upload an image from your device.",
      );
      setCameraState("error");
      setGuidance("Camera unavailable");
      return;
    }

    setCameraState("starting");
    setCameraError("");
    setGuidance("Starting camera...");
    setProgress(0);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: "user",
          width: { ideal: 720 },
          height: { ideal: 720 },
        },
      });

      if (!mountedRef.current || generation !== generationRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        try {
          await video.play();
        } catch {
          // Metadata load will start playback; the loop waits for videoWidth.
        }
      }

      if (!mountedRef.current || generation !== generationRef.current) return;
      setCameraState("ready");
      setGuidance("Position your face in the circle");
    } catch (err: any) {
      if (generation !== generationRef.current) return;
      const name = err?.name || "";
      let message =
        "Live camera isn't available on this device. Take a photo or upload one instead.";
      if (name === "NotAllowedError" || name === "SecurityError") {
        message =
          "Camera access was blocked. Allow camera permission in your browser, or upload a photo instead.";
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        message = "No camera was found on this device. You can upload a photo instead.";
      } else if (name === "NotReadableError") {
        message = "Your camera is busy in another app. Close it and try again, or upload a photo.";
      }
      setCameraError(message);
      setCameraState("error");
      setGuidance("Camera unavailable");
      setProgress(0);
    }
  }, [stopCamera]);

  const capturePhoto = useCallback(async () => {
    if (captureLockRef.current) return;
    const video = videoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;

    captureLockRef.current = true;
    setGuidance("Capturing...");
    setProgress(100);

    try {
      const maxEdge = 960;
      const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
      const width = Math.max(1, Math.round(video.videoWidth * scale));
      const height = Math.max(1, Math.round(video.videoHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      ctx.drawImage(video, 0, 0, width, height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9),
      );
      if (!blob) throw new Error("Capture failed");
      const file = new File([blob], `selfie-${Date.now()}.jpg`, {
        type: "image/jpeg",
        lastModified: Date.now(),
      });
      if (mountedRef.current) {
        onFileRef.current(file);
      } else {
        captureLockRef.current = false;
      }
    } catch {
      captureLockRef.current = false;
      stableSinceRef.current = 0;
      setProgress(0);
      setGuidance("Could not capture — try again");
      toast.error("Could not capture a photo. Please try again.");
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    captureLockRef.current = false;
    stableSinceRef.current = 0;
    if (preview) {
      stopCamera();
      setProgress(0);
      return;
    }
    void startCamera();
    return () => {
      stopCamera();
    };
  }, [preview, startCamera, stopCamera]);

  useEffect(() => {
    if (preview || cameraState !== "ready") return;

    let cancelled = false;
    let rafId = 0;
    let lastRun = 0;
    stableSinceRef.current = 0;

    if (
      !detectorRef.current &&
      !detectorUnavailableRef.current &&
      typeof window !== "undefined" &&
      "FaceDetector" in window
    ) {
      try {
        detectorRef.current = new (window as any).FaceDetector({
          fastMode: true,
          maxDetectedFaces: 2,
        });
      } catch {
        detectorUnavailableRef.current = true;
      }
    }

    const tick = async (timestamp: number) => {
      if (cancelled) return;
      rafId = requestAnimationFrame(tick);
      if (captureLockRef.current) return;
      if (timestamp - lastRun < SELFIE_SAMPLE_INTERVAL) return;
      lastRun = timestamp;

      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;

      let result: { ok: boolean; message: string };
      if (detectorRef.current && !detectorUnavailableRef.current) {
        try {
          const faces = await detectorRef.current.detect(video);
          if (cancelled || captureLockRef.current) return;
          result = evaluateDetectedFaces(faces, video.videoWidth, video.videoHeight);
        } catch {
          detectorUnavailableRef.current = true;
          detectorRef.current = null;
          let canvas = sampleCanvasRef.current;
          if (!canvas) {
            canvas = document.createElement("canvas");
            sampleCanvasRef.current = canvas;
          }
          result = analyseSelfieFrame(video, canvas);
        }
      } else {
        let canvas = sampleCanvasRef.current;
        if (!canvas) {
          canvas = document.createElement("canvas");
          sampleCanvasRef.current = canvas;
        }
        result = analyseSelfieFrame(video, canvas);
      }

      if (cancelled || captureLockRef.current) return;

      if (result.ok) {
        if (!stableSinceRef.current) stableSinceRef.current = timestamp;
        const elapsed = timestamp - stableSinceRef.current;
        setGuidance("Face detected — hold still");
        setProgress(Math.min(100, Math.round((elapsed / SELFIE_STABLE_MS) * 100)));
        if (elapsed >= SELFIE_STABLE_MS) {
          void capturePhoto();
        }
      } else {
        stableSinceRef.current = 0;
        setGuidance(result.message);
        setProgress(0);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      stableSinceRef.current = 0;
    };
  }, [preview, cameraState, capturePhoto]);

  const acceptFile = (file: File) => {
    const problem = validateImageFile(file);
    if (problem) {
      toast.error(problem);
      return;
    }
    onFileRef.current(file);
  };

  if (preview) {
    return (
      <div className="rounded-2xl border border-border bg-surface-950 p-3">
        <div className="relative flex min-h-[220px] max-h-[360px] items-center justify-center overflow-hidden rounded-xl bg-surface-850">
          <img
            src={preview.url}
            alt="Selfie preview"
            className="max-h-[340px] w-auto max-w-full object-contain"
          />
          <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-success px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm">
            <IconCheck size={11} /> Captured
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 px-1">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-text-primary">{preview.file.name}</p>
            <p className="mt-0.5 text-xs text-text-muted">{formatFileSize(preview.file.size)}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={onRemove} className="btn btn-secondary btn-sm">
              <IconCamera size={14} /> Retake
            </button>
            <button
              type="button"
              onClick={onRemove}
              className="btn btn-ghost btn-sm"
              style={{ color: "var(--danger)" }}
            >
              Remove
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (cameraState === "error") {
    return (
      <div>
        <div
          role="status"
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-border bg-surface-950 px-3.5 py-3 text-xs leading-5 text-text-secondary"
        >
          <span className="mt-0.5 shrink-0 text-brand-text">
            <IconInfo size={15} />
          </span>
          <div>
            <p>{cameraError}</p>
            <button
              type="button"
              onClick={() => void startCamera()}
              className="mt-1.5 text-xs font-semibold text-brand-text underline-offset-2 hover:underline"
            >
              Try live camera again
            </button>
          </div>
        </div>
        <UploadZone
          label="Your selfie"
          hint="Take a photo or choose an existing image from your device. Face the camera with your full face visible."
          icon={<IconFace size={22} />}
          preview={null}
          onFile={acceptFile}
          onRemove={onRemove}
          capture="user"
          actionLabel="Open camera"
          galleryLabel="Upload photo"
        />
      </div>
    );
  }

  return (
    <div>
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) acceptFile(file);
        }}
      />

      <div
        role="region"
        aria-label="Live selfie camera"
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const file = e.dataTransfer.files?.[0];
          if (file) acceptFile(file);
        }}
        className={`relative mx-auto aspect-square w-full max-w-[380px] overflow-hidden rounded-2xl border-2 bg-black transition-colors ${
          drag ? "border-brand-solid" : "border-border"
        }`}
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          aria-label="Live selfie camera preview"
          className="h-full w-full object-cover"
          style={{ transform: "scaleX(-1)" }}
        />

        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div
            className={`aspect-square w-[64%] rounded-full border-[3px] transition-colors duration-200 ${
              cameraState === "ready" && progress > 0 ? "border-brand-solid" : "border-white/90"
            }`}
            style={{ boxShadow: "0 0 0 9999px rgba(0,0,0,0.30)" }}
          />
        </div>

        {cameraState === "starting" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 text-white">
            <svg
              className="animate-spin"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
            >
              <path d="M21 12a9 9 0 1 1-6.22-8.56" />
            </svg>
            <span className="text-xs font-medium">Starting camera...</span>
          </div>
        )}

        {cameraState === "ready" && (
          <>
            <div
              aria-live="polite"
              className="absolute left-1/2 top-3 w-[calc(100%-24px)] -translate-x-1/2 text-center"
            >
              <span
                className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold shadow-sm ${
                  progress > 0
                    ? "bg-brand-solid text-on-brand-solid"
                    : "bg-black/65 text-white backdrop-blur-sm"
                }`}
              >
                {progress > 0 ? (
                  <IconCheck size={11} className="shrink-0" />
                ) : (
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/80" />
                )}
                <span className="truncate">{guidance}</span>
              </span>
            </div>
            <div className="pointer-events-none absolute inset-x-6 bottom-4">
              <div className="h-1.5 overflow-hidden rounded-full bg-white/25">
                <div
                  className="h-full rounded-full bg-brand-solid transition-[width] duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="mt-2 text-center text-[11px] font-medium text-white/95 drop-shadow">
                {progress > 0
                  ? "Hold still — taking your photo automatically"
                  : "Keep your face inside the circle"}
              </p>
            </div>
          </>
        )}

        {drag && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-brand-solid/25">
            <span className="rounded-full bg-surface-900 px-4 py-2 text-xs font-semibold text-text-primary shadow-sm">
              Drop photo to upload
            </span>
          </div>
        )}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => void capturePhoto()}
          disabled={cameraState !== "ready"}
          className="btn btn-secondary disabled:opacity-50"
        >
          <IconCamera size={16} /> Capture now
        </button>
        <button
          type="button"
          onClick={() => galleryRef.current?.click()}
          className="btn btn-secondary"
        >
          <IconUpload size={16} /> Upload photo
        </button>
      </div>
      <p className="mt-3 text-center text-xs leading-5 text-text-muted">
        The photo is taken automatically once your face is centered and clearly visible. You can
        also drag &amp; drop an image here.
      </p>
    </div>
  );
}

// ── Sidebar ───────────────────────────────────────────────────────────────────

function HelpAside() {
  return (
    <aside className="flex flex-col gap-4">
      <div className="rounded-2xl border border-border bg-surface-900 p-5 shadow-sm">
        <div className="mb-3 flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg border border-brand-tint-border bg-brand-tint text-brand-text">
            <IconShield size={16} />
          </span>
          <h3 className="text-sm font-semibold text-text-primary">Before you start</h3>
        </div>
        <ul className="space-y-2.5 text-sm leading-5 text-text-secondary">
          {[
            "A valid passport or national ID card",
            "A clear photo of your face",
            "Good lighting with no glare or blur",
          ].map((item) => (
            <li key={item} className="flex gap-2.5">
              <span className="mt-0.5 shrink-0 text-success-text">
                <IconCheck size={14} />
              </span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-2xl border border-border bg-surface-900 p-5 shadow-sm">
        <div className="mb-2 flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-surface-850 text-text-secondary">
            <IconLock size={16} />
          </span>
          <h3 className="text-sm font-semibold text-text-primary">Your privacy</h3>
        </div>
        <p className="text-xs leading-5 text-text-secondary">
          Your documents are encrypted in transit, stored securely, and reviewed only by Koraa&rsquo;s verification team.
        </p>
      </div>

      <div className="rounded-2xl border border-border bg-surface-900 p-5 shadow-sm">
        <h3 className="text-sm font-semibold text-text-primary">Need help?</h3>
        <p className="mt-1.5 text-xs leading-5 text-text-secondary">
          Questions about verification? Our team is happy to help.
        </p>
        <a
          href="mailto:support@koraa.cm"
          className="mt-2 inline-block text-xs font-semibold text-brand-text underline-offset-2 hover:underline"
        >
          support@koraa.cm
        </a>
      </div>
    </aside>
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
  const [error, setError] = useState<string | null>(null);

  const toPreview = (f: File): FilePreview => ({ file: f, url: URL.createObjectURL(f) });
  const replacePreview = (
    setter: React.Dispatch<React.SetStateAction<FilePreview | null>>,
    f: File,
  ) => setter(prev => {
    if (prev) URL.revokeObjectURL(prev.url);
    return toPreview(f);
  });
  const clearPreview = (setter: React.Dispatch<React.SetStateAction<FilePreview | null>>) =>
    setter(prev => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });

  const reset = () => {
    [front, back, selfie].forEach(p => { if (p) URL.revokeObjectURL(p.url); });
    setFront(null);
    setBack(null);
    setSelfie(null);
    setResult(null);
    setError(null);
    setStep("intro");
  };

  const submit = async () => {
    if (!front || !selfie) return;
    setStep("processing");
    setError(null);

    try {
      // Compress sequentially to keep peak memory low on phones.
      const frontFile = await compressImageForUpload(front.file);
      const selfieFile = await compressImageForUpload(selfie.file);
      const backFile = back ? await compressImageForUpload(back.file) : null;

      const form = new FormData();
      form.append("id_document", frontFile);
      form.append("selfie_with_id", selfieFile);
      if (backFile) form.append("id_document_back", backFile);

      const res = await merchantApi.startVerification(form);
      setResult(res.data);
      setStep("result");
      onComplete(res.data);
    } catch (err: any) {
      const status = err?.response?.status;
      let msg = err?.response?.data?.error || err?.response?.data?.detail;
      if (!msg) {
        if (status === 413) {
          msg = "Your photos are too large to upload. Please choose smaller images and try again.";
        } else if (!err?.response && (err?.code === "ERR_NETWORK" || /network error/i.test(err?.message || ""))) {
          msg = "We couldn't reach Koraa while uploading your documents. Check your internet connection and try again.";
        } else if (status && status >= 500) {
          msg = "Our servers are having trouble right now. Please try again in a moment.";
        } else {
          msg = err?.message || "Could not submit your documents. Please try again.";
        }
      }
      setResult({ status: "Error", message: msg });
      setError(msg);
      setStep("result");
    }
  };

  const steps = docType === "passport"
    ? [
        { key: "doc_front", label: "Document" },
        { key: "selfie", label: "Selfie" },
      ]
    : [
        { key: "doc_front", label: "Front" },
        { key: "doc_back", label: "Back" },
        { key: "selfie", label: "Selfie" },
      ];
  const currentStepIndex =
    step === "doc_front"
      ? 0
      : step === "doc_back"
        ? 1
        : step === "selfie"
          ? (docType === "passport" ? 1 : 2)
          : -1;

  const status = result?.status || result?.verification_status || "";
  const isApproved = status === "Approved" || status === "Verified";
  const isPending = status === "Pending" || status === "In Review";
  const isError = step === "result" && !isApproved && !isPending;

  const submittedDocs: Array<{ label: string; preview: FilePreview }> = [];
  if (front) submittedDocs.push({ label: "ID front", preview: front });
  if (back) submittedDocs.push({ label: "ID back", preview: back });
  if (selfie) submittedDocs.push({ label: "Selfie", preview: selfie });

  const renderStep = () => {
    // ── INTRO ────────────────────────────────────────────
    if (step === "intro") {
      return (
        <div>
          <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-tint-border bg-brand-tint text-brand-text">
            <IconShield size={24} />
          </div>
          <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-text-primary sm:text-[28px]">
            Verify your identity
          </h2>
          <p className="mt-2 text-sm leading-6 text-text-secondary">
            Upload a photo of your ID and a selfie. Our team reviews every submission manually and will email you as soon as your identity is approved.
          </p>

          <div className="mt-6">
            <p className="mb-2.5 text-xs font-semibold uppercase tracking-[0.08em] text-text-muted">
              Choose your document type
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {(["passport", "id_card"] as const).map((type) => {
                const selected = docType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setDocType(type)}
                    aria-pressed={selected}
                    className={`flex items-center gap-3 rounded-xl border p-4 text-left transition-colors ${
                      selected
                        ? "border-brand-solid bg-brand-tint"
                        : "border-border bg-surface-900 hover:border-border-strong hover:bg-surface-850"
                    }`}
                  >
                    <span
                      className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${
                        selected
                          ? "bg-brand-solid text-on-brand-solid"
                          : "bg-surface-850 text-text-secondary"
                      }`}
                    >
                      {type === "passport" ? <IconPassport size={20} /> : <IconID size={20} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-text-primary">
                        {type === "passport" ? "Passport" : "National ID"}
                      </span>
                      <span className="mt-0.5 block text-xs text-text-muted">
                        {type === "passport" ? "Photo page" : "Front and back"}
                      </span>
                    </span>
                    <span
                      className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border ${
                        selected
                          ? "border-brand-solid bg-brand-solid text-on-brand-solid"
                          : "border-border-strong text-transparent"
                      }`}
                    >
                      <IconCheck size={11} />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-6 flex items-start gap-3 rounded-xl border border-border bg-surface-950 p-4">
            <span className="mt-0.5 shrink-0 text-brand-text">
              <IconLock size={17} />
            </span>
            <p className="text-xs leading-5 text-text-secondary">
              Your documents are private and used only to verify your identity. You can check your review status anytime in Settings.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setStep("doc_front")}
            className="btn btn-primary btn-lg btn-full mt-6"
          >
            Start verification <IconArrowRight size={17} />
          </button>
        </div>
      );
    }

    // ── DOC FRONT ────────────────────────────────────────
    if (step === "doc_front") {
      const isPassport = docType === "passport";
      return (
        <div>
          <Stepper steps={steps} current={currentStepIndex} />
          <div className="mb-5">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-text">
              Step {currentStepIndex + 1} of {steps.length}
            </p>
            <h3 className="mt-1.5 font-display text-xl font-semibold tracking-[-0.01em] text-text-primary">
              {isPassport ? "Passport photo page" : "Front of your ID"}
            </h3>
            <p className="mt-1.5 text-sm leading-6 text-text-secondary">
              {isPassport
                ? "Open your passport to the page with your photo. Make sure all text is clear and unobscured."
                : "Place your ID face-up on a flat surface. All four corners and the text should be visible."}
            </p>
          </div>

          <UploadZone
            label={isPassport ? "Passport photo page" : "Front of your ID"}
            hint="Take a clear photo or choose an existing image from your device."
            icon={isPassport ? <IconPassport size={22} /> : <IconID size={22} />}
            preview={front}
            onFile={f => replacePreview(setFront, f)}
            onRemove={() => clearPreview(setFront)}
            capture="environment"
            actionLabel="Take photo"
            galleryLabel="Upload image"
          />

          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-border bg-surface-950 px-3.5 py-3 text-xs leading-5 text-text-secondary">
            <span className="mt-0.5 shrink-0 text-brand-text">
              <IconInfo size={15} />
            </span>
            <span>Avoid glare, shadows and screenshots. The whole document should fill most of the frame.</span>
          </div>

          <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={() => setStep("intro")}
              className="btn btn-secondary sm:flex-1"
            >
              <IconArrowLeft size={16} /> Back
            </button>
            <button
              type="button"
              onClick={() => setStep(isPassport ? "selfie" : "doc_back")}
              disabled={!front}
              className="btn btn-primary sm:flex-[2]"
            >
              Continue <IconArrowRight size={16} />
            </button>
          </div>
        </div>
      );
    }

    // ── DOC BACK ─────────────────────────────────────────
    if (step === "doc_back") {
      return (
        <div>
          <Stepper steps={steps} current={currentStepIndex} />
          <div className="mb-5">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-text">
              Step {currentStepIndex + 1} of {steps.length}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
              <h3 className="font-display text-xl font-semibold tracking-[-0.01em] text-text-primary">
                Back of your ID
              </h3>
              <span className="badge badge-neutral text-[11px]">Optional</span>
            </div>
            <p className="mt-1.5 text-sm leading-6 text-text-secondary">
              Flip your ID card over and photograph the back. The barcode and machine-readable text should be clear.
            </p>
          </div>

          <UploadZone
            label="Back of your ID"
            hint="Photograph the back of your ID card, or upload an existing image."
            icon={<IconID size={22} />}
            preview={back}
            onFile={f => replacePreview(setBack, f)}
            onRemove={() => clearPreview(setBack)}
            capture="environment"
            actionLabel="Take photo"
            galleryLabel="Upload image"
          />

          <p className="mt-4 text-center text-xs leading-5 text-text-muted">
            Adding the back helps our reviewers approve you faster, but you can skip it.
          </p>

          <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={() => setStep("doc_front")}
              className="btn btn-secondary sm:flex-1"
            >
              <IconArrowLeft size={16} /> Back
            </button>
            <button
              type="button"
              onClick={() => setStep("selfie")}
              className="btn btn-primary sm:flex-[2]"
            >
              {back ? "Continue" : "Skip for now"} <IconArrowRight size={16} />
            </button>
          </div>
        </div>
      );
    }

    // ── SELFIE ───────────────────────────────────────────
    if (step === "selfie") {
      return (
        <div>
          <Stepper steps={steps} current={currentStepIndex} />
          <div className="mb-5">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-text">
              Step {currentStepIndex + 1} of {steps.length}
            </p>
            <h3 className="mt-1.5 font-display text-xl font-semibold tracking-[-0.01em] text-text-primary">
              Take a selfie
            </h3>
            <p className="mt-1.5 text-sm leading-6 text-text-secondary">
              Face the camera directly in good lighting. We compare your selfie with the photo on your ID.
            </p>
          </div>

          <div className="mb-4 grid gap-2 sm:grid-cols-3">
            {["Face the camera", "Good lighting", "No glasses or hats"].map((tip) => (
              <div
                key={tip}
                className="flex items-center gap-2 rounded-lg border border-border bg-surface-950 px-3 py-2 text-xs text-text-secondary"
              >
                <span className="shrink-0 text-success-text">
                  <IconCheck size={13} />
                </span>
                {tip}
              </div>
            ))}
          </div>

          <SelfieCapture
            preview={selfie}
            onFile={f => replacePreview(setSelfie, f)}
            onRemove={() => clearPreview(setSelfie)}
          />

          <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={() => setStep(docType === "passport" ? "doc_front" : "doc_back")}
              className="btn btn-secondary sm:flex-1"
            >
              <IconArrowLeft size={16} /> Back
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!selfie}
              className="btn btn-primary sm:flex-[2]"
            >
              Submit for review <IconArrowRight size={16} />
            </button>
          </div>
        </div>
      );
    }

    // ── PROCESSING ───────────────────────────────────────
    if (step === "processing") {
      return (
        <div className="mx-auto max-w-md py-8 text-center">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl border border-brand-tint-border bg-brand-tint text-brand-text">
            <svg className="animate-spin" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M21 12a9 9 0 1 1-6.22-8.56" />
            </svg>
          </div>
          <h3 className="mt-5 font-display text-xl font-semibold text-text-primary">
            Submitting your documents
          </h3>
          <p className="mt-2 text-sm leading-6 text-text-secondary">
            Uploading your ID and selfie securely for review. This only takes a moment.
          </p>
          <div className="mx-auto mt-6 h-1.5 max-w-xs overflow-hidden rounded-full bg-surface-850">
            <div className="h-full w-2/3 animate-pulse rounded-full bg-brand-solid" />
          </div>
        </div>
      );
    }

    // ── RESULT ───────────────────────────────────────────
    if (step === "result" && result) {
      if (isApproved) {
        return (
          <div className="mx-auto max-w-md py-4 text-center">
            <div
              className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border"
              style={{
                borderColor: "color-mix(in srgb, var(--success) 30%, transparent)",
                background: "color-mix(in srgb, var(--success) 12%, transparent)",
                color: "var(--success-text)",
              }}
            >
              <IconShield size={26} />
            </div>
            <h3 className="mt-4 font-display text-2xl font-semibold tracking-[-0.02em] text-text-primary">
              Identity verified
            </h3>
            <p className="mt-2 text-sm leading-6 text-text-secondary">
              Your identity has been verified. Your merchant account now has full access.
            </p>
            <button type="button" onClick={onClose} className="btn btn-primary btn-full mt-6">
              Done
            </button>
          </div>
        );
      }

      if (isPending) {
        return (
          <div className="mx-auto max-w-xl">
            <div className="text-center">
              <div
                className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border"
                style={{
                  borderColor: "color-mix(in srgb, var(--warning) 30%, transparent)",
                  background: "color-mix(in srgb, var(--warning) 12%, transparent)",
                  color: "var(--warning-text)",
                }}
              >
                <IconClock size={26} />
              </div>
              <h3 className="mt-4 font-display text-2xl font-semibold tracking-[-0.02em] text-text-primary">
                Documents submitted for review
              </h3>
              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-text-secondary">
                {result.message || "Your documents have been received. Our team will review them and email you once your identity is approved."}
              </p>
            </div>

            {submittedDocs.length > 0 && (
              <div className="mt-6">
                <p className="mb-2.5 text-xs font-semibold uppercase tracking-[0.08em] text-text-muted">
                  Submitted documents
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  {submittedDocs.map((item) => (
                    <figure
                      key={item.label}
                      className="overflow-hidden rounded-xl border border-border bg-surface-950"
                    >
                      <div className="flex h-28 items-center justify-center bg-surface-850">
                        <img
                          src={item.preview.url}
                          alt={item.label}
                          className="h-full w-full object-contain"
                        />
                      </div>
                      <figcaption className="flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-text-primary">
                        {item.label}
                        <span className="inline-flex items-center gap-1 text-success-text">
                          <IconCheck size={11} /> Received
                        </span>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-6 rounded-2xl border border-border bg-surface-950 p-5">
              <p className="text-sm font-semibold text-text-primary">What happens next</p>
              <ol className="mt-4 space-y-4">
                {[
                  {
                    title: "Koraa reviews your documents",
                    body: "A reviewer checks your ID and selfie by hand.",
                  },
                  {
                    title: "You get an email update",
                    body: "We'll notify you at your account email as soon as the review is complete.",
                  },
                  {
                    title: "Your badge is activated",
                    body: "Once approved, your merchant account is fully verified.",
                  },
                ].map((item, index) => (
                  <li key={item.title} className="flex gap-3">
                    <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border border-border bg-surface-900 text-[11px] font-semibold text-text-secondary">
                      {index + 1}
                    </span>
                    <div>
                      <p className="text-sm font-medium text-text-primary">{item.title}</p>
                      <p className="mt-0.5 text-xs leading-5 text-text-secondary">{item.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <button type="button" onClick={onClose} className="btn btn-primary btn-full mt-6">
              Back to dashboard
            </button>
          </div>
        );
      }

      if (isError) {
        return (
          <div className="mx-auto max-w-md py-4 text-center">
            <div
              className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border"
              style={{
                borderColor: "color-mix(in srgb, var(--danger) 30%, transparent)",
                background: "color-mix(in srgb, var(--danger) 12%, transparent)",
                color: "var(--danger-text)",
              }}
            >
              <IconAlert size={26} />
            </div>
            <h3 className="mt-4 font-display text-2xl font-semibold tracking-[-0.02em] text-text-primary">
              Could not submit
            </h3>
            <p className="mt-2 text-sm leading-6 text-text-secondary">
              {result.message || error || "Something went wrong. Please try again."}
            </p>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              <button type="button" onClick={reset} className="btn btn-secondary sm:flex-1">
                Start over
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={!front || !selfie}
                className="btn btn-primary sm:flex-1"
              >
                Try again
              </button>
            </div>
          </div>
        );
      }
    }

    return null;
  };

  const content = renderStep();

  if (!fullPage) {
    return (
      <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
        <div className="relative max-h-[90vh] w-full max-w-[560px] overflow-y-auto rounded-2xl border border-border bg-surface-900 shadow-xl">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="absolute right-4 top-4 z-10 grid h-8 w-8 place-items-center rounded-lg text-lg leading-none text-text-muted transition-colors hover:bg-surface-850 hover:text-text-primary"
          >
            ✕
          </button>
          <div className="p-6 sm:p-8">{content}</div>
        </div>
      </div>
    );
  }

  const showAside = ["intro", "doc_front", "doc_back", "selfie"].includes(step);

  return (
    <div className="mx-auto w-full max-w-[1080px]">
      <div
        className={
          showAside
            ? "grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]"
            : "mx-auto max-w-[640px]"
        }
      >
        <section className="overflow-hidden rounded-2xl border border-border bg-surface-900 shadow-sm">
          <div className="p-6 sm:p-8">{content}</div>
        </section>
        {showAside && <HelpAside />}
      </div>
    </div>
  );
}
