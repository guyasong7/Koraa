"use client";

import Link from "next/link";
import KoraaLogo from "@/components/KoraaLogo";
import { useIsSignedIn } from "@/hooks/useIsSignedIn";

export default function MarketplaceHeader() {
  const signedIn = useIsSignedIn();

  return (
    <>
      <style>{`
        .mkt-header__bar {
          max-width: 1280px;
          margin: 0 auto;
          padding: 0 clamp(16px, 4vw, 32px);
          min-height: 64px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          flex-wrap: wrap;
        }
        .mkt-header__nav {
          display: flex;
          align-items: center;
          gap: 18px;
        }
        .mkt-header__actions {
          display: flex;
          align-items: center;
          gap: 10px;
          margin-left: auto;
        }
        .mkt-header__link {
          font-size: 14px;
          text-decoration: none;
          white-space: nowrap;
        }
        @media (max-width: 700px) {
          .mkt-header__bar {
            padding-top: 10px;
            padding-bottom: 10px;
            gap: 8px 12px;
          }
          .mkt-header__nav {
            order: 3;
            flex-basis: 100%;
            gap: 16px;
            padding-top: 2px;
            overflow-x: auto;
            -webkit-overflow-scrolling: touch;
          }
          .mkt-header__actions {
            gap: 8px;
          }
        }
      `}</style>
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
        <div className="mkt-header__bar">
          <Link
            href="/"
            aria-label="Koraa home"
            style={{ display: "inline-flex", alignItems: "center", color: "var(--brand-solid)" }}
          >
            <KoraaLogo style={{ height: 26, width: "auto" }} />
          </Link>

          <nav className="mkt-header__nav" aria-label="Marketplace">
            <Link
              href="/templates"
              className="mkt-header__link"
              style={{ fontWeight: 600, color: "var(--text-primary)" }}
            >
              Templates
            </Link>
            <Link
              href="/dashboard/templates/new"
              className="mkt-header__link"
              style={{ fontWeight: 500, color: "var(--text-secondary)" }}
            >
              Upload a template
            </Link>
          </nav>

          <div className="mkt-header__actions">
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
    </>
  );
}
