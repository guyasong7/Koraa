/**
 * Live launch dashboard — real-time user & storefront stats
 * Matches Koraa dashboard UI (surface tokens, brand colors)
 */
"use client";
import React, { useEffect, useState, useRef } from "react";

const API_URL = "https://api.koraa.cm/api/v1";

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
    <div style={{
      background: "var(--surface-800, #1a1a2e)",
      border: "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
      borderRadius: 16,
      padding: "24px 28px",
      display: "flex",
      flexDirection: "column",
      gap: 8,
    }}>
      <div style={{ fontSize: 13, color: "var(--text-secondary, #9ca3af)", fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.05em" }}>
        {label}
      </div>
      <div style={{ fontSize: 42, fontWeight: 800, color, lineHeight: 1, fontFamily: "var(--font-outfit, Outfit, sans-serif)" }}>
        {typeof value === "number" ? value.toLocaleString() : value}
      </div>
      {sub && (
        <div style={{ fontSize: 13, color: "#22c55e", fontWeight: 500 }}>
          {sub}
        </div>
      )}
    </div>
  );
}

export function LiveDashboard() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [storefronts, setStorefronts] = useState<Storefront[]>([]);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pulseRef = useRef(false);

  useEffect(() => {
    const fetchStats = async () => {
      try {
        // No auth — public endpoint
        const res = await fetch(`${API_URL}/stats/live/`, { cache: "no-store" });
        if (!res.ok) { setError(`Stats API error: ${res.status}`); return; }
        const data = await res.json();
        if (data.users) {
          setStats(data);
          setLastUpdate(new Date());
          setError(null);
        }
      } catch (err) {
        setError("Could not reach API");
      }
    };

    const fetchStorefronts = async () => {
      try {
        const res = await fetch(`${API_URL}/stats/storefronts/?limit=20`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        setStorefronts(data.storefronts || []);
      } catch {}
    };

    fetchStats();
    fetchStorefronts();
    const t1 = setInterval(fetchStats, 3000);
    const t2 = setInterval(fetchStorefronts, 5000);
    return () => { clearInterval(t1); clearInterval(t2); };
  }, []);

  const usersTotal = stats?.users?.total ?? 0;
  const usersThisHour = stats?.users?.this_hour ?? 0;
  const storesTotal = stats?.storefronts?.total ?? 0;
  const storesThisHour = stats?.storefronts?.this_hour ?? 0;
  const paidUsers = stats?.paid_users ?? 0;

  return (
    <div style={{
      minHeight: "100vh",
      background: "var(--surface-950, #0d0d1a)",
      color: "var(--text-primary, #f9fafb)",
      fontFamily: "var(--font-inter, Inter, sans-serif)",
      padding: "40px 32px",
    }}>
      <div style={{ maxWidth: 1280, margin: "0 auto" }}>

        {/* Header */}
        <div style={{ marginBottom: 40, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 6 }}>
              <div style={{
                width: 10, height: 10, borderRadius: "50%",
                background: "#22c55e",
                boxShadow: "0 0 0 3px rgba(34,197,94,0.2)",
                animation: "pulse 2s infinite",
              }} />
              <span style={{ fontSize: 13, color: "#22c55e", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.1em" }}>LIVE</span>
            </div>
            <h1 style={{ fontSize: 32, fontWeight: 800, margin: 0, fontFamily: "var(--font-outfit, Outfit, sans-serif)", letterSpacing: "-0.02em" }}>
              Koraa Launch Dashboard
            </h1>
            <p style={{ marginTop: 6, fontSize: 14, color: "var(--text-secondary, #9ca3af)" }}>
              {lastUpdate
                ? `Last updated ${lastUpdate.toLocaleTimeString()}`
                : "Connecting to live data..."}
              {error && <span style={{ color: "#ef4444", marginLeft: 12 }}>⚠ {error}</span>}
            </p>
          </div>
          {/* Koraa logo mark */}
          <div style={{ opacity: 0.6, fontSize: 13, color: "var(--text-secondary, #9ca3af)" }}>
            🚀 Launch Day — {new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}
          </div>
        </div>

        {/* Stats Grid */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 20, marginBottom: 40 }}>
          <StatCard
            label="Total Users"
            value={usersTotal}
            sub={usersThisHour > 0 ? `+${usersThisHour} this hour` : "Joined today: 0"}
            color="var(--brand-400, #f97316)"
          />
          <StatCard
            label="Total Storefronts"
            value={storesTotal}
            sub={storesThisHour > 0 ? `+${storesThisHour} this hour` : "Created today: 0"}
            color="#a78bfa"
          />
          <StatCard
            label="Paid Plan Users"
            value={paidUsers}
            sub={usersTotal > 0 ? `${((paidUsers / usersTotal) * 100).toFixed(1)}% conversion` : ""}
            color="#34d399"
          />
          <StatCard
            label="Activation Rate"
            value={usersTotal > 0 ? `${((storesTotal / usersTotal) * 100).toFixed(1)}%` : "0%"}
            sub="users who opened a store"
            color="#60a5fa"
          />
        </div>

        {/* Storefronts Table */}
        <div style={{
          background: "var(--surface-800, #1a1a2e)",
          border: "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
          borderRadius: 16,
          overflow: "hidden",
        }}>
          <div style={{ padding: "20px 28px", borderBottom: "1px solid var(--border-subtle, rgba(255,255,255,0.08))", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, fontFamily: "var(--font-outfit, Outfit, sans-serif)" }}>
              Latest Storefronts
            </h2>
            <span style={{ fontSize: 13, color: "var(--text-secondary, #9ca3af)", background: "var(--surface-700, rgba(255,255,255,0.05))", padding: "4px 12px", borderRadius: 999 }}>
              {storesTotal} total
            </span>
          </div>

          {storefronts.length === 0 ? (
            <div style={{ padding: "48px 28px", textAlign: "center", color: "var(--text-secondary, #9ca3af)" }}>
              {stats === null ? "Loading storefronts..." : "No storefronts yet"}
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--border-subtle, rgba(255,255,255,0.06))" }}>
                    {["Store", "Subdomain", "Merchant", "Products", "Created"].map(h => (
                      <th key={h} style={{ padding: "12px 20px", textAlign: "left", fontSize: 12, fontWeight: 600, color: "var(--text-secondary, #9ca3af)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {storefronts.map((s, i) => (
                    <tr key={s.id} style={{ borderBottom: i < storefronts.length - 1 ? "1px solid var(--border-subtle, rgba(255,255,255,0.04))" : "none" }}>
                      <td style={{ padding: "14px 20px", fontSize: 14, fontWeight: 600 }}>
                        <a href={s.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--brand-400, #f97316)", textDecoration: "none" }}>
                          {s.name}
                        </a>
                      </td>
                      <td style={{ padding: "14px 20px", fontSize: 13 }}>
                        <code style={{ background: "rgba(255,255,255,0.06)", padding: "3px 8px", borderRadius: 6, fontSize: 12 }}>
                          {s.subdomain}
                        </code>
                      </td>
                      <td style={{ padding: "14px 20px", fontSize: 13, color: "var(--text-secondary, #9ca3af)" }}>{s.merchant}</td>
                      <td style={{ padding: "14px 20px", fontSize: 13, color: "var(--text-secondary, #9ca3af)" }}>{s.product_count}</td>
                      <td style={{ padding: "14px 20px", fontSize: 12, color: "var(--text-secondary, #9ca3af)" }}>
                        {new Date(s.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div style={{ marginTop: 24, textAlign: "center", fontSize: 12, color: "var(--text-secondary, #9ca3af)", opacity: 0.5 }}>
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
