"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Loading03Icon } from "@hugeicons/core-free-icons";
import PageTitle from "@/components/PageTitle";
import { domainApi, storeApi, type Store } from "@/lib/api";
import { useAuthStore } from "@/stores/auth";
import BuyPanel from "./BuyPanel";
import ContactsPanel from "./ContactsPanel";
import OrdersPanel from "./OrdersPanel";
import OwnedDomains from "./OwnedDomains";
import { apiError } from "./utils";

type Tab = "domains" | "buy" | "orders" | "contacts";

const TAB_IDS: Tab[] = ["domains", "buy", "orders", "contacts"];

export default function DomainsDashboardPage() {
  return (
    <>
      <PageTitle title="Domains | Koraa" />
      <Suspense
        fallback={
          <div
            style={{
              minHeight: 320,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <HugeiconsIcon
              icon={Loading03Icon}
              size={26}
              className="spin"
              color="var(--brand-500)"
            />
          </div>
        }
      >
        <DomainsView />
      </Suspense>
    </>
  );
}

function DomainsView() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);

  const checkoutParam = searchParams.get("checkout") === "1";
  const tabParam = searchParams.get("tab");
  const qParam = searchParams.get("q") || "";

  const initialTab: Tab = checkoutParam
    ? "buy"
    : tabParam && TAB_IDS.includes(tabParam as Tab)
    ? (tabParam as Tab)
    : qParam
    ? "buy"
    : "domains";

  const [tab, setTab] = useState<Tab>(initialTab);
  const [selectedDomainId, setSelectedDomainId] = useState<string | null>(null);

  useEffect(() => {
    if (checkoutParam) {
      setTab("buy");
    } else if (qParam) {
      setTab("buy");
    } else if (tabParam && TAB_IDS.includes(tabParam as Tab)) {
      setTab(tabParam as Tab);
    }
  }, [checkoutParam, tabParam, qParam]);

  const contactsQuery = useQuery({
    queryKey: ["domain-contacts"],
    queryFn: () => domainApi.contacts().then((r) => r.data),
  });

  const ordersQuery = useQuery({
    queryKey: ["domain-orders"],
    queryFn: () => domainApi.orders().then((r) => r.data),
  });

  const domainsQuery = useQuery({
    queryKey: ["domain-domains"],
    queryFn: () => domainApi.list().then((r) => r.data),
  });

  const storesQuery = useQuery({
    queryKey: ["stores"],
    queryFn: () =>
      storeApi.list().then((r) => {
        const data = r.data;
        const rows = Array.isArray(data) ? data : data?.results || [];
        return rows as Store[];
      }),
  });

  const contacts = contactsQuery.data ?? [];
  const orders = ordersQuery.data ?? [];
  const domains = domainsQuery.data ?? [];
  const stores = storesQuery.data ?? [];

  const invalidateContacts = async () => {
    await queryClient.invalidateQueries({ queryKey: ["domain-contacts"] });
  };

  const invalidateDomainData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["domain-domains"] }),
      queryClient.invalidateQueries({ queryKey: ["domain-orders"] }),
    ]);
  };

  const refreshDomainsFromRegistrar = async () => {
    const { data } = await domainApi.list(true);
    queryClient.setQueryData(["domain-domains"], data);
    await queryClient.invalidateQueries({ queryKey: ["domain-orders"] });
  };

  const tabs = useMemo(
    () =>
      [
        { id: "domains" as Tab, label: "My Domains", count: domains.length },
        { id: "buy" as Tab, label: "Buy & Transfer", count: 0 },
        { id: "orders" as Tab, label: "Orders", count: orders.length },
        { id: "contacts" as Tab, label: "Contacts", count: contacts.length },
      ],
    [domains.length, orders.length, contacts.length]
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
      <div>
        <h1
          style={{
            fontSize: 28,
            fontWeight: 800,
            margin: "0 0 6px",
            letterSpacing: "-0.02em",
          }}
        >
          Domains
        </h1>
        <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)", lineHeight: 1.5 }}>
          Search, register, transfer and manage your domains — then connect them to a
          Koraa storefront.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Domain dashboard sections"
        style={{
          display: "flex",
          gap: 6,
          overflowX: "auto",
          paddingBottom: 2,
          borderBottom: "1px solid var(--border)",
        }}
      >
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                background: active ? "var(--brand-tint)" : "none",
                border: "none",
                borderBottom: `2px solid ${active ? "var(--brand-600)" : "transparent"}`,
                color: active ? "var(--brand-text)" : "var(--text-secondary)",
                padding: "10px 14px",
                fontSize: 14,
                fontWeight: active ? 700 : 500,
                cursor: "pointer",
                whiteSpace: "nowrap",
                borderRadius: "8px 8px 0 0",
              }}
            >
              {t.label}
              {t.count > 0 && (
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    minWidth: 20,
                    padding: "1px 6px",
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 700,
                    background: active
                      ? "color-mix(in srgb, var(--brand-600) 18%, transparent)"
                      : "var(--surface-800)",
                    color: active ? "var(--brand-text)" : "var(--text-muted)",
                  }}
                >
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {tab === "domains" && (
        <OwnedDomains
          domains={domains}
          loading={domainsQuery.isLoading}
          error={
            domainsQuery.error
              ? apiError(domainsQuery.error, "Could not load your domains.")
              : undefined
          }
          contacts={contacts}
          contactsLoading={contactsQuery.isLoading}
          reloadContacts={invalidateContacts}
          stores={stores}
          defaultPhone={user?.phone || ""}
          selectedDomainId={selectedDomainId}
          onSelectDomain={setSelectedDomainId}
          onChanged={invalidateDomainData}
          onRefreshDomains={refreshDomainsFromRegistrar}
          onGoBuy={() => setTab("buy")}
          onGoOrders={() => setTab("orders")}
        />
      )}

      {tab === "buy" && (
        <BuyPanel
          contacts={contacts}
          contactsLoading={contactsQuery.isLoading}
          reloadContacts={invalidateContacts}
          stores={stores}
          defaultPhone={user?.phone || ""}
          initialQuery={qParam}
          onOrderActivity={invalidateDomainData}
          onOpenDomain={(id) => {
            setSelectedDomainId(id);
            setTab("domains");
            void queryClient.invalidateQueries({ queryKey: ["domain-domains"] });
          }}
          onGoOrders={() => setTab("orders")}
        />
      )}

      {tab === "orders" && (
        <OrdersPanel
          orders={orders}
          loading={ordersQuery.isLoading}
          error={
            ordersQuery.error
              ? apiError(ordersQuery.error, "Could not load your domain orders.")
              : undefined
          }
          defaultPhone={user?.phone || ""}
          onChanged={invalidateDomainData}
          onOpenDomain={(id) => {
            setSelectedDomainId(id);
            setTab("domains");
            void queryClient.invalidateQueries({ queryKey: ["domain-domains"] });
          }}
          onGoBuy={() => setTab("buy")}
        />
      )}

      {tab === "contacts" && (
        <ContactsPanel
          contacts={contacts}
          loading={contactsQuery.isLoading}
          error={
            contactsQuery.error
              ? apiError(contactsQuery.error, "Could not load your contacts.")
              : undefined
          }
          onChanged={invalidateContacts}
        />
      )}
    </div>
  );
}
