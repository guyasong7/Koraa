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
import "./domains.css";

type Tab = "domains" | "buy" | "orders" | "contacts";

const TAB_IDS: Tab[] = ["domains", "buy", "orders", "contacts"];

export default function DomainsDashboardPage() {
  return (
    <>
      <PageTitle title="Domains | Koraa" />
      <Suspense
        fallback={
          <div
            className="dom-page-loading"
            role="status"
            aria-label="Loading domains"
          >
            <HugeiconsIcon
              icon={Loading03Icon}
              size={26}
              className="spin"
              color="var(--brand-solid)"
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
    <div className="dom-page">
      <header className="dom-hero">
        <p className="dom-eyebrow">Domain management</p>
        <h1>Domains</h1>
        <p>
          Search, register, transfer and manage your domains — then connect them
          to a Koraa storefront.
        </p>
      </header>

      <div
        role="tablist"
        aria-label="Domain dashboard sections"
        className="dom-tabs"
      >
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              className="dom-tab"
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.count > 0 && (
                <span className="dom-tab__count" aria-hidden="true">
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
