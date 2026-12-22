"use client";

import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  ArrowRight01Icon,
  GlobalIcon,
  Loading03Icon,
  Refresh01Icon,
  ShoppingCart01Icon,
} from "@hugeicons/core-free-icons";
import {
  type DomainContact,
  type RegisteredDomain,
  type Store,
} from "@/lib/api";
import { toast } from "@/lib/toast";
import DomainDetail from "./DomainDetail";
import { apiError, domainStatusMeta, fmtDate } from "./utils";

export default function OwnedDomains({
  domains,
  loading,
  error,
  contacts,
  contactsLoading,
  reloadContacts,
  stores,
  defaultPhone,
  selectedDomainId,
  onSelectDomain,
  onChanged,
  onRefreshDomains,
  onGoBuy,
  onGoOrders,
}: {
  domains: RegisteredDomain[];
  loading: boolean;
  error?: string;
  contacts: DomainContact[];
  contactsLoading: boolean;
  reloadContacts: () => Promise<unknown> | void;
  stores: Store[];
  defaultPhone: string;
  selectedDomainId: string | null;
  onSelectDomain: (id: string | null) => void;
  onChanged: () => Promise<unknown> | void;
  onRefreshDomains: () => Promise<unknown> | void;
  onGoBuy: () => void;
  onGoOrders?: () => void;
}) {
  const [refreshing, setRefreshing] = useState(false);

  const refreshAll = async () => {
    setRefreshing(true);
    try {
      await Promise.resolve(onRefreshDomains());
      toast.success("Domains refreshed from the registrar.");
    } catch (err) {
      toast.error(apiError(err, "Could not refresh domains from the registrar."));
    } finally {
      setRefreshing(false);
    }
  };

  const selected = selectedDomainId
    ? domains.find((d) => d.id === selectedDomainId) || null
    : null;

  if (selectedDomainId) {
    if (selected) {
      return (
        <DomainDetail
          domain={selected}
          contacts={contacts}
          contactsLoading={contactsLoading}
          reloadContacts={reloadContacts}
          stores={stores}
          defaultPhone={defaultPhone}
          onChanged={onChanged}
          onBack={() => onSelectDomain(null)}
          onGoOrders={onGoOrders}
        />
      );
    }
    if (loading) {
      return (
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            color: "var(--text-muted)",
            fontSize: 14,
            padding: "24px 0",
          }}
        >
          <HugeiconsIcon icon={Loading03Icon} size={17} className="spin" />
          Loading domain…
        </div>
      );
    }
    return (
      <div
        style={{
          padding: "40px 24px",
          borderRadius: 14,
          border: "1px dashed var(--border)",
          textAlign: "center",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 10,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
          Domain not found
        </h3>
        <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)" }}>
          It may have been removed or belongs to another account.
        </p>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => onSelectDomain(null)}
        >
          Back to my domains
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        <div>
          <h2 style={{ margin: "0 0 4px", fontSize: 20, fontWeight: 700 }}>
            My domains
          </h2>
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)", lineHeight: 1.5 }}>
            Manage renewals, nameservers, DNS, DNSSEC, contacts and store connections
            for domains you own through Koraa.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={refreshAll}
            disabled={refreshing || loading || domains.length === 0}
          >
            <HugeiconsIcon
              icon={refreshing ? Loading03Icon : Refresh01Icon}
              size={15}
              className={refreshing ? "spin" : undefined}
            />
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
          <button type="button" className="btn btn-primary" onClick={onGoBuy}>
            <HugeiconsIcon icon={ShoppingCart01Icon} size={15} />
            Buy a domain
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            padding: "12px 14px",
            borderRadius: 10,
            border: "1px solid color-mix(in srgb, var(--danger) 40%, var(--border))",
            background: "color-mix(in srgb, var(--danger) 8%, var(--surface-900))",
            display: "flex",
            gap: 10,
            alignItems: "flex-start",
            fontSize: 14,
          }}
        >
          <HugeiconsIcon
            icon={AlertCircleIcon}
            size={17}
            style={{ flexShrink: 0, marginTop: 2 }}
          />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            color: "var(--text-muted)",
            fontSize: 14,
            padding: "24px 0",
          }}
        >
          <HugeiconsIcon icon={Loading03Icon} size={17} className="spin" />
          Loading your domains…
        </div>
      ) : domains.length === 0 ? (
        <div
          style={{
            padding: "44px 24px",
            borderRadius: 14,
            border: "1px dashed var(--border)",
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 10,
          }}
        >
          <HugeiconsIcon
            icon={GlobalIcon}
            size={36}
            strokeWidth={1.5}
            color="var(--text-muted)"
          />
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
            You do not own any domains yet
          </h3>
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)", maxWidth: 430 }}>
            Register a new domain or transfer one you already own, then manage it
            right here.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            style={{ marginTop: 6 }}
            onClick={onGoBuy}
          >
            Search domains
          </button>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {domains.map((d) => {
            const meta = domainStatusMeta(d.status);
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => onSelectDomain(d.id)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 14,
                  flexWrap: "wrap",
                  padding: "16px 18px",
                  borderRadius: 14,
                  border: "1px solid var(--border)",
                  background: "var(--surface-900)",
                  cursor: "pointer",
                  textAlign: "left",
                  color: "inherit",
                  width: "100%",
                }}
              >
                <div style={{ minWidth: 0, flex: "1 1 260px" }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <span
                      style={{
                        fontSize: 16,
                        fontWeight: 700,
                        overflowWrap: "anywhere",
                      }}
                    >
                      {d.domain}
                    </span>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        padding: "2px 9px",
                        borderRadius: 999,
                        fontSize: 12,
                        fontWeight: 600,
                        color: meta.color,
                        background: meta.bg,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {meta.label}
                    </span>
                    {d.store_name && (
                      <span className="badge badge-brand">{d.store_name}</span>
                    )}
                  </div>
                  <div
                    style={{
                      marginTop: 5,
                      fontSize: 13,
                      color: "var(--text-muted)",
                      display: "flex",
                      gap: 12,
                      flexWrap: "wrap",
                    }}
                  >
                    <span>Expires {fmtDate(d.expires_at)}</span>
                    <span>{d.auto_renew ? "Auto-renew on" : "Auto-renew off"}</span>
                    <span>
                      {d.theft_protection ? "Transfer lock on" : "Transfer lock off"}
                    </span>
                    <span>{d.whois_privacy ? "WHOIS privacy on" : "WHOIS privacy off"}</span>
                  </div>
                </div>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    fontSize: 13,
                    fontWeight: 600,
                    color: "var(--brand-text)",
                    whiteSpace: "nowrap",
                  }}
                >
                  Manage
                  <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
