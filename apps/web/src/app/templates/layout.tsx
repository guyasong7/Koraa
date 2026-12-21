import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import AppProviders from "@/components/AppProviders";
import MarketplaceHeader from "@/components/templates/MarketplaceHeader";

export const metadata: Metadata = {
  title: "Storefront Templates",
  description:
    "Beautiful, customizable templates for your online store. Choose from free and premium designs, upload your own, and apply them instantly.",
};

export default function TemplatesLayout({ children }: { children: ReactNode }) {
  return (
    <AppProviders>
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          background: "var(--surface)",
          color: "var(--text-primary)",
        }}
      >
        <MarketplaceHeader />
        <main style={{ flex: 1 }}>{children}</main>
        <footer
          style={{
            borderTop: "1px solid var(--border)",
            background: "var(--surface-900)",
          }}
        >
          <div
            style={{
              maxWidth: 1280,
              margin: "0 auto",
              padding: "20px clamp(16px, 4vw, 32px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
              fontSize: 13,
              color: "var(--text-muted)",
            }}
          >
            <span>Koraa template marketplace</span>
            <div style={{ display: "flex", gap: 18 }}>
              <Link href="/templates" style={{ color: "inherit", textDecoration: "none" }}>
                Browse templates
              </Link>
              <Link
                href="/dashboard/templates/new"
                style={{ color: "inherit", textDecoration: "none" }}
              >
                Upload a template
              </Link>
              <Link href="/" style={{ color: "inherit", textDecoration: "none" }}>
                koraa.cm
              </Link>
            </div>
          </div>
        </footer>
      </div>
    </AppProviders>
  );
}
