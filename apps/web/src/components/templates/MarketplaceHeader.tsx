"use client";

import Link from "next/link";
import KoraaLogo from "@/components/KoraaLogo";
import { useIsSignedIn } from "@/hooks/useIsSignedIn";

export default function MarketplaceHeader() {
  const signedIn = useIsSignedIn();

  return (
    <header
      style={{
        position: "sticky",
        top: 0,
        zIndex: 40,
        background: "color-mix(in srgb, var(--surface-900) 92%, transparent)",
        backdropFilter: "blur(12px)",
        borderBottom: "1px solid var(--border)",
      }}
    >
      <div
        style={{
          maxWidth: 1280,
          margin: "0 auto",
          padding: "0 clamp(16px, 4vw, 32px)",
          minHeight: 64,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          <Link
            href="/"
            aria-label="Koraa home"
            style={{ display: "inline-flex", alignItems: "center", color: "var(--brand-solid)" }}
          >
            <KoraaLogo style={{ height: 26, width: "auto" }} />
          </Link>
          <nav style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <Link
              href="/templates"
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: "var(--text-primary)",
                textDecoration: "none",
              }}
            >
              Templates
            </Link>
            <Link
              href="/dashboard/templates/new"
              style={{
                fontSize: 14,
                fontWeight: 500,
                color: "var(--text-secondary)",
                textDecoration: "none",
              }}
            >
              Upload a template
            </Link>
          </nav>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {!signedIn && (
            <Link
              href="/auth/login"
              className="btn btn-ghost btn-sm"
              style={{ textDecoration: "none" }}
            >
              Log in
            </Link>
          )}
          <Link
            href={signedIn ? "/dashboard" : "/auth/register"}
            className="btn btn-primary btn-sm"
            style={{ textDecoration: "none" }}
          >
            {signedIn ? "Dashboard" : "Open your shop"}
          </Link>
        </div>
      </div>
    </header>
  );
}
