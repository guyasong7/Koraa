/**
 * Live launch dashboard — real-time user & storefront stats.
 *
 * Route: /stats (owner-only). The page never calls an API with a hardcoded
 * origin: it verifies the signed-in account against /auth/me/ first, then
 * polls the owner-gated stats endpoints with the same bearer token. Visitors
 * who are not platform owners see a plain "Page not found" screen.
 */
"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { API_BASE_URL } from "@/lib/apiUrl";
import { apiErrorMessage } from "@/lib/apiErrors";

const BASE = API_BASE_URL.replace(/\/+$/, "");
const POLL_STATS_MS = 3000;
const POLL_STOREFRONTS_MS = 5000;

interface Stats {
  timestamp: string;
  users: { total: number; this_hour: number };
  storefronts: { total: number; this_hour: number };
  paid_users: number;
}

interface Storefront {
  id: string;
  name: string;
  subdomain: string;
  url: string;
  merchant: string;
  created_at: string;
  product_count: number;
}

interface OwnerProfile {
  role?: string;
  is_staff?: boolean;
  is_superuser?: boolean;
}

type Access = "checking" | "owner" | "denied" | "error";

function isPlatformOwner(profile: OwnerProfile | null): boolean {
  if (!profile) return false;
  return (
    profile.is_staff === true ||
    profile.is_superuser === true ||
    profile.role === "admin" ||
    profile.role === "staff"
  );
}

function StatCard({
  label,
  value,
  sub,
  color,
}: {
  label: string;
  value: string | number;
  sub?: string;
  color: string;
}) {
  return (
    <div
      style={{
        background: "var(--surface-900)",
        border: "1px solid var(--border)",
        borderRadius: 16,
        padding: "clamp(16px, 3vw, 24px) clamp(16px, 3vw, 28px)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        minWidth: 0,
      }}
    >
      <div
        style={{
          fontSize: 12,
          color: "var(--text-secondary)",
          fontWeight: 600,
          textTransform: "uppercase",
          letterSpacing: "0.05em",
        }}
      >
        {label}
      </div>
      <div
        style={{
          fontSize: "clamp(1.75rem, 5vw, 2.625rem)",
          fontWeight: 800,
          color,
          lineHeight: 1,
          fontFamily: "var(--font-display)",
          overflowWrap: "anywhere",
        }}
      >
        {typeof value === "number" ? value.toLocaleString() : value}
      </div>
      {sub && (
        <div style={{ fontSize: 13, color: "var(--success-text)", fontWeight: 500 }}>
          {sub}
        </div>
      )}
    </div>
  );
}

function NotFoundScreen() {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: "clamp(20px, 6vw, 48px)",
        background: "var(--surface)",
        color: "var(--text-primary)",
      }}
    >
      <div style={{ textAlign: "center", maxWidth: 420 }}>
        <h1
          style={{
            fontSize: "clamp(1.5rem, 4vw, 2rem)",
            fontWeight: 750,
            fontFamily: "var(--font-display)",
            margin: "0 0 10px",
          }}
        >
          Page not found
        </h1>
        <p
          style={{
            fontSize: "0.9375rem",
            lineHeight: 1.6,
            color: "var(--text-secondary)",
            margin: "0 0 24px",
          }}
        >
          The page you are looking for is not available.
        </p>
        <Link href="/" className="btn btn-primary">
          Back to Koraa
        </Link>
      </div>
    </main>
  );
}

export function LiveDashboard() {
  const [access, setAccess] = useState<Access>("checking");
  const [accessError, setAccessError] = useState<string | null>(null);
  const [checkNonce, setCheckNonce] = useState(0);
  const [stats, setStats] = useState<Stats | null>(null);
  const [storefronts, setStorefronts] = useState<Storefront[]>([]);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [storefrontsError, setStorefrontsError] = useState<string | null>(null);

  // ── Verify the signed-in account is a platform owner ──────────────────
  useEffect(() => {
    let cancelled = false;
    setAccess("checking");
    setAccessError(null);

    const check = async () => {
      const token =
        typeof window !== "undefined"
          ? localStorage.getItem("koraa_access")
          : null;
      if (!token) {
        if (!cancelled) setAccess("denied");
        return;
      }

      try {
        const res = await fetch(`${BASE}/auth/me/`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (cancelled) return;
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          setAccess("denied");
          return;
        }
        if (!res.ok) {
          setAccess("error");
          setAccessError(
            apiErrorMessage(
              { response: { status: res.status } },
              "Could not verify access. Please try again."
            )
          );
          return;
        }
        const profile = (await res.json()) as OwnerProfile;
        if (cancelled) return;
        setAccess(isPlatformOwner(profile) ? "owner" : "denied");
      } catch (err) {
        if (cancelled) return;
        setAccess("error");
        setAccessError(
          apiErrorMessage(err, "Could not verify access. Please try again.")
        );
      }
    };

    void check();
    return () => {
      cancelled = true;
    };
  }, [checkNonce]);

  // ── Owner data polling ────────────────────────────────────────────────
  useEffect(() => {
    if (access !== "owner") return;

    const token =
      typeof window !== "undefined"
        ? localStorage.getItem("koraa_access")
        : null;
    if (!token) {
      setAccess("denied");
      return;
    }

    let cancelled = false;
    const headers = { Authorization: `Bearer ${token}` };

    const fetchStats = async () => {
      try {
        const res = await fetch(`${BASE}/stats/live/`, {
          headers,
          cache: "no-store",
        });
        if (cancelled) return;
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          setAccess("denied");
          return;
        }
        if (!res.ok) {
          setError(
            apiErrorMessage(
              { response: { status: res.status } },
              "Could not load live stats. Please try again shortly."
            )
          );
          return;
        }
        const data = (await res.json()) as Partial<Stats>;
        if (cancelled) return;
        if (data.users && data.storefronts) {
          setStats(data as Stats);
          setLastUpdate(new Date());
          setError(null);
        }
      } catch (err) {
        if (cancelled) return;
        setError(
          apiErrorMessage(err, "Could not load live stats. Please try again shortly.")
        );
      }
    };

    const fetchStorefronts = async () => {
      try {
        const res = await fetch(`${BASE}/stats/storefronts/?limit=20`, {
          headers,
          cache: "no-store",
        });
        if (cancelled) return;
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          setAccess("denied");
          return;
        }
        if (!res.ok) {
          setStorefrontsError(
            apiErrorMessage(
              { response: { status: res.status } },
              "Could not load storefronts right now."
            )
          );
          return;
        }
        const data = (await res.json()) as { storefronts?: Storefront[] };
        if (cancelled) return;
        setStorefronts(Array.isArray(data.storefronts) ? data.storefronts : []);
        setStorefrontsError(null);
      } catch (err) {
        if (cancelled) return;
        setStorefrontsError(
          apiErrorMessage(err, "Could not load storefronts right now.")
        );
      }
    };

    void fetchStats();
    void fetchStorefronts();
    const statsTimer = setInterval(fetchStats, POLL_STATS_MS);
    const storefrontsTimer = setInterval(fetchStorefronts, POLL_STOREFRONTS_MS);
    return () => {
      cancelled = true;
      clearInterval(statsTimer);
      clearInterval(storefrontsTimer);
    };
  }, [access]);

  if (access === "checking") {
    return (
      <main
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: 24,
          background: "var(--surface)",
          color: "var(--text-secondary)",
          fontSize: 14,
        }}
        aria-busy="true"
      >
        Loading…
      </main>
    );
  }

  if (access === "denied") {
    return <NotFoundScreen />;
  }

  if (access === "error") {
    return (
      <main
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: "clamp(20px, 6vw, 48px)",
          background: "var(--surface)",
          color: "var(--text-primary)",
        }}
      >
        <div style={{ textAlign: "center", maxWidth: 420 }}>
          <h1
            style={{
              fontSize: "clamp(1.375rem, 4vw, 1.75rem)",
              fontWeight: 750,
              fontFamily: "var(--font-display)",
              margin: "0 0 10px",
            }}
          >
            Could not load this page
          </h1>
          <p
            style={{
              fontSize: "0.9375rem",
              lineHeight: 1.6,
              color: "var(--text-secondary)",
              margin: "0 0 22px",
            }}
          >
            {accessError}
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setCheckNonce((n) => n + 1)}
          >
            Try again
          </button>
        </div>
      </main>
    );
  }

  const usersTotal = stats?.users?.total ?? 0;
  const usersThisHour = stats?.users?.this_hour ?? 0;
  const storesTotal = stats?.storefronts?.total ?? 0;
  const storesThisHour = stats?.storefronts?.this_hour ?? 0;
  const paidUsers = stats?.paid_users ?? 0;

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "var(--surface-950)",
        color: "var(--text-primary)",
        fontFamily: "var(--font-sans)",
        padding: "clamp(20px, 4vw, 40px) clamp(14px, 4vw, 32px)",
        overflowX: "clip",
      }}
    >
      <div style={{ maxWidth: 1280, margin: "0 auto" }}>
        {/* Header */}
        <div
          style={{
            marginBottom: "clamp(24px, 4vw, 40px)",
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 16,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                marginBottom: 6,
              }}
            >
              <div
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  background: "var(--success)",
                  boxShadow: "0 0 0 3px color-mix(in srgb, var(--success) 22%, transparent)",
                  animation: "pulse 2s infinite",
                }}
              />
              <span
                style={{
                  fontSize: 12,
                  color: "var(--success-text)",
                  fontWeight: 650,
                  textTransform: "uppercase",
                  letterSpacing: "0.1em",
                }}
              >
                Live
              </span>
            </div>
            <h1
              style={{
                fontSize: "clamp(1.5rem, 4vw, 2rem)",
                fontWeight: 800,
                margin: 0,
                fontFamily: "var(--font-display)",
                letterSpacing: "-0.02em",
                lineHeight: 1.15,
              }}
            >
              Koraa Launch Dashboard
            </h1>
            <p
              style={{
                marginTop: 8,
                fontSize: 14,
                lineHeight: 1.5,
                color: "var(--text-secondary)",
              }}
            >
              {lastUpdate
                ? `Last updated ${lastUpdate.toLocaleTimeString()}`
                : "Connecting to live data…"}
              {error && (
                <span
                  style={{
                    color: "var(--danger-text)",
                    display: "inline-block",
                    marginLeft: 12,
                  }}
                  role="status"
                >
                  {error}
                </span>
              )}
            </p>
          </div>
          <div
            style={{
              opacity: 0.75,
              fontSize: 13,
              color: "var(--text-secondary)",
            }}
          >
            Launch Day —{" "}
            {new Date().toLocaleDateString("en-US", {
              month: "long",
              day: "numeric",
              year: "numeric",
            })}
          </div>
        </div>

        {/* Stats Grid */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
            gap: "clamp(12px, 2vw, 20px)",
            marginBottom: "clamp(24px, 4vw, 40px)",
          }}
        >
          <StatCard
            label="Total Users"
            value={usersTotal}
            sub={
              usersThisHour > 0
                ? `+${usersThisHour} this hour`
                : "Joined today: 0"
            }
            color="var(--brand-text)"
          />
          <StatCard
            label="Total Storefronts"
            value={storesTotal}
            sub={
              storesThisHour > 0
                ? `+${storesThisHour} this hour`
                : "Created today: 0"
            }
            color="var(--info-text)"
          />
          <StatCard
            label="Paid Plan Users"
            value={paidUsers}
            sub={
              usersTotal > 0
                ? `${((paidUsers / usersTotal) * 100).toFixed(1)}% conversion`
                : ""
            }
            color="var(--success-text)"
          />
          <StatCard
            label="Activation Rate"
            value={
              usersTotal > 0
                ? `${((storesTotal / usersTotal) * 100).toFixed(1)}%`
                : "0%"
            }
            sub="users who opened a store"
            color="var(--brand-text)"
          />
        </div>

        {/* Storefronts Table */}
        <div
          style={{
            background: "var(--surface-900)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              padding: "clamp(14px, 2.5vw, 20px) clamp(16px, 3vw, 28px)",
              borderBottom: "1px solid var(--border)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <h2
              style={{
                margin: 0,
                fontSize: "clamp(1rem, 2.5vw, 1.125rem)",
                fontWeight: 700,
                fontFamily: "var(--font-display)",
              }}
            >
              Latest Storefronts
            </h2>
            <span
              style={{
                fontSize: 13,
                color: "var(--text-secondary)",
                background: "var(--surface-850)",
                padding: "4px 12px",
                borderRadius: 999,
                whiteSpace: "nowrap",
              }}
            >
              {storesTotal} total
            </span>
          </div>

          {storefrontsError ? (
            <div
              style={{
                padding: "40px 20px",
                textAlign: "center",
                color: "var(--danger-text)",
                fontSize: 14,
              }}
              role="status"
            >
              {storefrontsError}
            </div>
          ) : storefronts.length === 0 ? (
            <div
              style={{
                padding: "40px 20px",
                textAlign: "center",
                color: "var(--text-secondary)",
                fontSize: 14,
              }}
            >
              {stats === null ? "Loading storefronts…" : "No storefronts yet"}
            </div>
          ) : (
            <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
              <table style={{ width: "100%", minWidth: 640, borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--border)" }}>
                    {["Store", "Subdomain", "Merchant", "Products", "Created"].map(
                      (h) => (
                        <th
                          key={h}
                          style={{
                            padding: "12px 16px",
                            textAlign: "left",
                            fontSize: 12,
                            fontWeight: 600,
                            color: "var(--text-secondary)",
                            textTransform: "uppercase",
                            letterSpacing: "0.06em",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {h}
                        </th>
                      )
                    )}
                  </tr>
                </thead>
                <tbody>
                  {storefronts.map((s, i) => (
                    <tr
                      key={s.id}
                      style={{
                        borderBottom:
                          i < storefronts.length - 1
                            ? "1px solid var(--border)"
                            : "none",
                      }}
                    >
                      <td
                        style={{
                          padding: "14px 16px",
                          fontSize: 14,
                          fontWeight: 600,
                          overflowWrap: "anywhere",
                        }}
                      >
                        <a
                          href={s.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            color: "var(--brand-text)",
                            textDecoration: "none",
                          }}
                        >
                          {s.name}
                        </a>
                      </td>
                      <td style={{ padding: "14px 16px", fontSize: 13 }}>
                        <code
                          style={{
                            background: "var(--surface-850)",
                            padding: "3px 8px",
                            borderRadius: 6,
                            fontSize: 12,
                            overflowWrap: "anywhere",
                          }}
                        >
                          {s.subdomain}
                        </code>
                      </td>
                      <td
                        style={{
                          padding: "14px 16px",
                          fontSize: 13,
                          color: "var(--text-secondary)",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {s.merchant}
                      </td>
                      <td
                        style={{
                          padding: "14px 16px",
                          fontSize: 13,
                          color: "var(--text-secondary)",
                        }}
                      >
                        {s.product_count}
                      </td>
                      <td
                        style={{
                          padding: "14px 16px",
                          fontSize: 12,
                          color: "var(--text-secondary)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {new Date(s.created_at).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div
          style={{
            marginTop: 24,
            textAlign: "center",
            fontSize: 12,
            color: "var(--text-secondary)",
            opacity: 0.7,
          }}
        >
          Auto-refreshes every 3 seconds
        </div>
      </div>

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
      `}</style>
    </div>
  );
}
