"use client";

import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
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
import {
  EmptyState,
  InlineAlert,
  LoadingRow,
  ToneBadge,
} from "./DomainUi";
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
      return <LoadingRow>Loading domain…</LoadingRow>;
    }
    return (
      <EmptyState
        icon={GlobalIcon}
        title="Domain not found"
        description="It may have been removed or belongs to another account."
        action={
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onSelectDomain(null)}
          >
            Back to my domains
          </button>
        }
      />
    );
  }

  return (
    <div className="dom-stack">
      <div className="dom-section-head">
        <div>
          <h2>My domains</h2>
          <p>
            Manage renewals, nameservers, DNS, DNSSEC, contacts and store
            connections for domains you own through Koraa.
          </p>
        </div>
        <div className="dom-actions">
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

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      {loading ? (
        <LoadingRow>Loading your domains…</LoadingRow>
      ) : domains.length === 0 ? (
        <EmptyState
          icon={GlobalIcon}
          title="You do not own any domains yet"
          description="Register a new domain or transfer one you already own, then manage it right here."
          action={
            <button
              type="button"
              className="btn btn-primary"
              onClick={onGoBuy}
            >
              Search domains
            </button>
          }
        />
      ) : (
        <div className="dom-domain-list">
          {domains.map((d) => {
            const meta = domainStatusMeta(d.status);
            return (
              <button
                key={d.id}
                type="button"
                className="dom-domain-row"
                onClick={() => onSelectDomain(d.id)}
              >
                <div className="dom-domain-row__main">
                  <div className="dom-domain-row__title-line">
                    <span className="dom-domain-row__name">{d.domain}</span>
                    <ToneBadge tone={meta.tone}>{meta.label}</ToneBadge>
                    {d.store_name && (
                      <ToneBadge tone="brand">{d.store_name}</ToneBadge>
                    )}
                  </div>
                  <div className="dom-domain-row__meta">
                    <span>Expires {fmtDate(d.expires_at)}</span>
                    <span className={d.auto_renew ? "dom-meta--on" : undefined}>
                      Auto-renew {d.auto_renew ? "on" : "off"}
                    </span>
                    <span
                      className={
                        d.theft_protection ? "dom-meta--on" : undefined
                      }
                    >
                      Transfer lock {d.theft_protection ? "on" : "off"}
                    </span>
                    <span
                      className={d.whois_privacy ? "dom-meta--on" : undefined}
                    >
                      WHOIS privacy {d.whois_privacy ? "on" : "off"}
                    </span>
                  </div>
                </div>
                <span className="dom-domain-row__action">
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
