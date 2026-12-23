"use client";

import Link from "next/link";
import KoraaLogo from "@/components/KoraaLogo";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuthStore } from "@/stores/auth";
import { parseApiError } from "@/lib/apiErrors";
import { toast } from "@/lib/toast";
import { signInWithEmail } from "@/lib/firebase";
import { consumeDomainCheckoutResume } from "@/lib/domainCart";
import { useGoogleAuth } from "@/hooks/useGoogleAuth";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ViewIcon,
  ViewOffSlashIcon,
  ArrowRight02Icon,
} from "@hugeicons/core-free-icons";
import GoogleMark from "@/components/GoogleMark";

/**
 * Why the user is here, when SessionGuard sent them rather than a link.
 *
 * An unexplained bounce to the login page reads as a bug, so every automatic
 * sign-out names its trigger. Unrecognised values render nothing — the reason
 * is in a query string, so anyone can put anything there.
 */
const SIGNED_OUT_REASONS: Record<string, string> = {
  idle: "You were signed out after 10 minutes of inactivity.",
  offline: "You were signed out because your connection dropped.",
};

/**
 * The banner explaining an automatic sign-out, in its own component.
 *
 * `useSearchParams` opts its caller out of prerendering and Next.js requires a
 * Suspense boundary to contain that — `next build` fails on the route without
 * one. Sibling pages wrap their whole body (auth/register, auth/reset-password);
 * here the boundary is just this line, so the form above it is still in the
 * initial HTML. A sign-in page is the wrong place to wait for JavaScript.
 */
function SignedOutNotice() {
  const reason = SIGNED_OUT_REASONS[useSearchParams().get("reason") ?? ""];
  if (!reason) return null;

  return (
    <div style={{ background: "var(--brand-tint)", border: "1px solid var(--border)", padding: "12px 16px", marginBottom: 20, fontSize: 13, color: "var(--text-secondary)" }}>
      {reason}
    </div>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const { socialLogin, isLoading } = useAuthStore();
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Completes a returning Google redirect on mount and hands back the button's
  // handler. See hooks/useGoogleAuth.ts for why this is not two copies.
  const { signIn: handleGoogleLogin } = useGoogleAuth();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});
    try {
      useAuthStore.setState({ isLoading: true });
      const idToken = await signInWithEmail(form.email, form.password);
      await socialLogin("firebase", idToken);

      const user = useAuthStore.getState().user;
      const resumeDomainCheckout = consumeDomainCheckoutResume();
      if (user && !user.has_merchant) {
        toast.success("Welcome! Let's set up your store.");
        router.push("/auth/onboarding");
      } else if (resumeDomainCheckout) {
        toast.success("Welcome back! Continue your domain checkout.");
        router.push("/dashboard/domains?checkout=1");
      } else {
        toast.success("Welcome back!");
        router.push("/dashboard");
      }
    } catch (err: any) {
      if (
        err.code === "auth/invalid-credential" ||
        err.code === "auth/user-not-found" ||
        err.code === "auth/wrong-password"
      ) {
        setErrors({ general: "Invalid email or password." });
      } else if (err.code === "auth/user-disabled") {
        setErrors({ general: "This account has been disabled. Please contact support." });
      } else {
        // Backend social auth returns {error: "..."}, not {detail: "..."}.
        const parsed = parseApiError(err, "Failed to sign in. Please try again.");
        const status = (err as { response?: { status?: number } })?.response?.status;
        const message =
          status === 401 &&
          parsed.message === "Your session has expired. Please sign in again."
            ? "Invalid email or password."
            : parsed.message;
        if (parsed.fieldErrors.email || parsed.fieldErrors.password) {
          setErrors({
            general:
              parsed.fieldErrors.email ||
              parsed.fieldErrors.password ||
              parsed.message,
          });
        } else {
          toast.error(message);
        }
      }
    } finally {
      useAuthStore.setState({ isLoading: false });
    }
  };

  return (
    <div className="auth-container">

      <div className="auth-card">
        <div style={{ textAlign: "center", marginBottom: 36 }}>
          <KoraaLogo className="auth-logo" />
          <p style={{ color: "var(--text-muted)", fontSize: 13 }}>The Cameroonian ecommerce platform</p>
        </div>

        <h1 className="font-display" style={{ fontSize: 24, fontWeight: 700, marginBottom: 6, color: "var(--text-primary)" }}>
          Welcome back
        </h1>
        <p style={{ color: "var(--text-secondary)", fontSize: 14, marginBottom: 28 }}>
          Sign in to manage your store
        </p>

        {!errors.general && (
          <Suspense fallback={null}>
            <SignedOutNotice />
          </Suspense>
        )}

        {errors.general && (
          <div style={{ background: "rgba(248,113,113,0.08)", border: "1px solid rgba(248,113,113,0.2)", padding: "12px 16px", marginBottom: 20, fontSize: 13, color: "#ef4444" }}>
            {errors.general}
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 24 }}>
          <button type="button" className="btn btn-secondary" style={{ width: "100%" }}
            onClick={() => handleGoogleLogin()} disabled={isLoading}>
            <GoogleMark size={18} /> Continue with Google
          </button>
        </div>

        <div className="divider" style={{ marginBottom: 24, fontSize: 12, textTransform: "uppercase", fontWeight: 600 }}>
          Or sign in with email
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div className="input-group">
            <label className="input-label">Email address</label>
            <input type="email" className="input" placeholder="you@example.com" value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })} required autoFocus />
          </div>

          <div className="input-group">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <label className="input-label" style={{ margin: 0 }}>Password</label>
              <Link href="/auth/forgot-password" style={{ fontSize: 13, color: "var(--brand-600)", textDecoration: "none" }}>
                Forgot password?
              </Link>
            </div>
            <div style={{ position: "relative" }}>
              <input type={showPassword ? "text" : "password"} className="input" placeholder="••••••••"
                value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })}
                required style={{ paddingRight: 44 }} />
              <button type="button" onClick={() => setShowPassword(!showPassword)}
                style={{ position: "absolute", right: 14, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)", display: "flex", alignItems: "center" }}>
                {showPassword ? <HugeiconsIcon icon={ViewOffSlashIcon} size={17} /> : <HugeiconsIcon icon={ViewIcon} size={17} />}
              </button>
            </div>
          </div>

          <button type="submit" className="btn btn-primary btn-full" disabled={isLoading} style={{ marginTop: 4 }}>
            {isLoading ? (
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="spin-fast"><circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeDasharray="30 60" /></svg>
                Signing in…
              </span>
            ) : (
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>Sign in <HugeiconsIcon icon={ArrowRight02Icon} size={16} /></span>
            )}
          </button>
        </form>

        <p style={{ textAlign: "center", fontSize: 14, color: "var(--text-muted)", marginTop: 28 }}>
          Don&apos;t have an account?{" "}
          <Link href="/auth/register" style={{ color: "var(--brand-600)", fontWeight: 600, textDecoration: "none" }}>
            Create one free →
          </Link>
        </p>
      </div>
    </div>
  );
}
