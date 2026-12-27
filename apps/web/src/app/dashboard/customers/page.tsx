"use client";

/**
 * The merchant's customer book.
 *
 * Every buyer who completes a checkout becomes a row here, guest or shopper
 * account, scoped to the stores the caller can open. Search, store, account
 * type and ordering run on the server so the list stays correct across pages;
 * the drawer-like expanded row fetches the full record only when opened.
 */

import PageTitle from "@/components/PageTitle";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { toast } from "@/lib/toast";

import { customerApi, storeApi } from "@/lib/api";
import type {
  CustomerListParams,
  MerchantCustomer,
  MerchantCustomerDetail,
} from "@/lib/api";
import StoreBackLink from "@/components/StoreBackLink";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Calendar03Icon,
  Loading03Icon,
  Location01Icon,
  Mail01Icon,
  PhoneIcon,
  Search01Icon,
  Tick02Icon,
  UserMultipleIcon,
} from "@hugeicons/core-free-icons";

type AccountFilter = "" | "true" | "false";

const PAYMENT_LABELS: Record<string, string> = {
  paid: "Paid",
  pending: "Awaiting payment",
  failed: "Failed",
};

const PAYMENT_BADGE: Record<string, string> = {
  paid: "badge-success",
  pending: "badge-warning",
  failed: "badge-danger",
};

function money(amount: string | undefined, currency: string): string {
  const value = Number(amount ?? 0);
  return `${value.toLocaleString()} ${currency}`;
}

function when(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function initials(name: string, email: string): string {
  const source = (name || email || "?").trim();
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  return (parts[0]?.[0] ?? "?").toUpperCase() + (parts[1]?.[0] ?? "").toUpperCase();
}

export default function CustomersPage() {
  return (
    <Suspense fallback={<Spinner label="Loading customers…" />}>
      <CustomersView />
    </Suspense>
  );
}

function CustomersView() {
  const storeParam = useSearchParams().get("store");

  const [stores, setStores] = useState<Array<{ id: string; name: string }>>([]);
  const [customers, setCustomers] = useState<MerchantCustomer[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);

  const [storeId, setStoreId] = useState(storeParam ?? "");
  const [accountFilter, setAccountFilter] = useState<AccountFilter>("");
  const [ordering, setOrdering] = useState("-last_order_at");
  const [search, setSearch] = useState("");
  // Separate from `search` so typing does not fire a request per keystroke.
  const [query, setQuery] = useState("");

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, MerchantCustomerDetail>>({});
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);

  useEffect(() => {
    setStoreId(storeParam ?? "");
  }, [storeParam]);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 400);
    return () => clearTimeout(timer);
  }, [search]);

  // Any change of filter invalidates the page number: page 4 of a narrower
  // result set is usually empty, which reads as "no customers".
  useEffect(() => {
    setPage(1);
  }, [storeId, accountFilter, ordering, query]);

  const params = useCallback((): CustomerListParams => {
    const p: CustomerListParams = { ordering };
    if (storeId) p.store = storeId;
    if (accountFilter) p.has_account = accountFilter;
    if (query) p.search = query;
    return p;
  }, [storeId, accountFilter, ordering, query]);

  useEffect(() => {
    storeApi
      .list()
      .then(res => setStores(res.data?.results ?? res.data ?? []))
      .catch(() => {
        /* The customer list is still usable without the store filter. */
      });
  }, []);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    customerApi
      .list({ ...params(), page })
      .then(res => {
        if (cancelled) return;
        setCustomers(res.data.results ?? []);
        setCount(res.data.count ?? 0);
      })
      .catch(() => {
        if (!cancelled) toast.error("Could not load your customers.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [params, page]);

  const toggleRow = (customer: MerchantCustomer) => {
    if (expandedId === customer.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(customer.id);
    if (!details[customer.id]) {
      setLoadingDetailId(customer.id);
      customerApi
        .get(customer.id)
        .then(res => {
          setDetails(prev => ({ ...prev, [customer.id]: res.data }));
        })
        .catch(() => {
          toast.error("Could not open that customer.");
          setExpandedId(prev => (prev === customer.id ? null : prev));
        })
        .finally(() => {
          setLoadingDetailId(prev => (prev === customer.id ? null : prev));
        });
    }
  };

  const pageSize = 20;
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const isFiltered = Boolean(storeId || accountFilter || query || ordering !== "-last_order_at");
  const showStoreColumn = stores.length > 1 && !storeId;

  return (
    <>
      <PageTitle title="Customers | Koraa" />

      <div style={{ maxWidth: 1200, margin: "0 auto" }}>
        <StoreBackLink />

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 16,
            justifyContent: "space-between",
            alignItems: "flex-end",
            marginBottom: 32,
          }}
        >
          <div>
            <h1 style={{ fontSize: 28, fontWeight: 800, marginBottom: 4, letterSpacing: "-0.02em" }}>
              Customers
            </h1>
            <p style={{ color: "var(--text-secondary)", fontSize: 15 }}>
              {count > 0
                ? `${count.toLocaleString()} customer${count === 1 ? "" : "s"}${isFiltered ? " matching your filters" : ""}.`
                : "Understand and manage your customer relationships."}
            </p>
          </div>
        </div>

        <div className="table-container">
          <div
            style={{
              padding: "16px 20px",
              borderBottom: "1px solid var(--border)",
              display: "flex",
              flexWrap: "wrap",
              gap: 12,
              background: "var(--surface-900)",
            }}
          >
            <div style={{ position: "relative", flex: "1 1 220px", maxWidth: "100%" }}>
              <HugeiconsIcon
                icon={Search01Icon}
                size={16}
                style={{
                  position: "absolute",
                  left: 14,
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--text-muted)",
                }}
              />
              <input
                type="text"
                className="input"
                aria-label="Search customers"
                placeholder="Search by name, email, phone or city…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                style={{ width: "100%", paddingLeft: 38, background: "var(--surface)", border: "none" }}
              />
            </div>

            {stores.length > 1 && (
              <select
                className="input"
                aria-label="Filter by store"
                value={storeId}
                onChange={e => setStoreId(e.target.value)}
                style={{ background: "var(--surface)", border: "none", minWidth: 160, fontWeight: 500 }}
              >
                <option value="">All stores</option>
                {stores.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}

            <select
              className="input"
              aria-label="Filter by account type"
              value={accountFilter}
              onChange={e => setAccountFilter(e.target.value as AccountFilter)}
              style={{ background: "var(--surface)", border: "none", minWidth: 155, fontWeight: 500 }}
            >
              <option value="">All buyers</option>
              <option value="true">With account</option>
              <option value="false">Guest only</option>
            </select>

            <select
              className="input"
              aria-label="Order customers"
              value={ordering}
              onChange={e => setOrdering(e.target.value)}
              style={{ background: "var(--surface)", border: "none", minWidth: 170, fontWeight: 500 }}
            >
              <option value="-last_order_at">Recently active</option>
              <option value="-total_spent">Highest spend</option>
              <option value="-order_count">Most orders</option>
              <option value="-created_at">Newest</option>
              <option value="full_name">Name A–Z</option>
            </select>
          </div>

          {isLoading ? (
            <Spinner label="Loading customers…" />
          ) : customers.length === 0 ? (
            <EmptyState isFiltered={isFiltered} />
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ paddingLeft: 24 }}>Customer</th>
                    {showStoreColumn && <th>Store</th>}
                    <th>Account</th>
                    <th>Orders</th>
                    <th>Total spent</th>
                    <th>Last order</th>
                    <th style={{ width: 56 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map(customer => (
                    <CustomerRow
                      key={customer.id}
                      customer={customer}
                      showStore={showStoreColumn}
                      open={expandedId === customer.id}
                      loadingDetail={loadingDetailId === customer.id}
                      detail={details[customer.id]}
                      onToggle={() => toggleRow(customer)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {pages > 1 && (
            <div
              style={{
                padding: "14px 20px",
                borderTop: "1px solid var(--border)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
                Page {page} of {pages}
              </span>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  className="btn btn-secondary"
                  style={{ padding: "6px 12px" }}
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page <= 1}
                >
                  <HugeiconsIcon icon={ArrowLeft01Icon} size={15} /> Previous
                </button>
                <button
                  className="btn btn-secondary"
                  style={{ padding: "6px 12px" }}
                  onClick={() => setPage(p => Math.min(pages, p + 1))}
                  disabled={page >= pages}
                >
                  Next <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function CustomerRow({
  customer,
  showStore,
  open,
  loadingDetail,
  detail,
  onToggle,
}: {
  customer: MerchantCustomer;
  showStore: boolean;
  open: boolean;
  loadingDetail: boolean;
  detail?: MerchantCustomerDetail;
  onToggle: () => void;
}) {
  const columns = showStore ? 7 : 6;
  const ordersHref = `/dashboard/orders?customer=${customer.id}&store=${customer.store}`;

  return (
    <>
      <tr
        style={{ cursor: "pointer" }}
        onClick={onToggle}
        onKeyDown={e => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggle();
          }
        }}
        tabIndex={0}
        aria-expanded={open}
      >
        <td style={{ paddingLeft: 24 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              aria-hidden="true"
              style={{
                width: 36,
                height: 36,
                borderRadius: "50%",
                flexShrink: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: "var(--brand-tint)",
                color: "var(--brand-text)",
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              {initials(customer.full_name, customer.email)}
            </div>
            <div style={{ minWidth: 0 }}>
              <p style={{ fontWeight: 600, fontSize: 14, marginBottom: 2 }}>
                {customer.full_name || "Guest customer"}
              </p>
              <p
                style={{
                  fontSize: 13,
                  color: "var(--text-muted)",
                  overflowWrap: "anywhere",
                }}
              >
                {customer.email}
              </p>
            </div>
          </div>
        </td>
        {showStore && (
          <td style={{ fontSize: 14, color: "var(--text-secondary)" }}>
            {customer.store_name}
          </td>
        )}
        <td>
          {customer.has_account ? (
            <span className="badge badge-success">
              <HugeiconsIcon icon={Tick02Icon} size={12} /> Account
            </span>
          ) : (
            <span className="badge badge-neutral">Guest</span>
          )}
        </td>
        <td style={{ fontSize: 14, fontVariantNumeric: "tabular-nums" }}>
          {customer.order_count}
        </td>
        <td style={{ fontSize: 14, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
          {money(customer.total_spent, customer.currency)}
        </td>
        <td style={{ fontSize: 14, color: "var(--text-secondary)" }}>
          {when(customer.last_order_at)}
        </td>
        <td style={{ paddingRight: 24, textAlign: "right", color: "var(--text-muted)" }}>
          <HugeiconsIcon
            icon={ArrowDown01Icon}
            size={16}
            style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .15s" }}
          />
        </td>
      </tr>

      {open && (
        <tr>
          <td colSpan={columns} style={{ padding: 0, background: "var(--surface-850)" }}>
            {loadingDetail || !detail ? (
              <div
                style={{
                  padding: "24px",
                  textAlign: "center",
                  color: "var(--text-muted)",
                  fontSize: 13,
                }}
              >
                <HugeiconsIcon icon={Loading03Icon} size={18} className="spin" />
              </div>
            ) : (
              <CustomerDetail
                detail={detail}
                ordersHref={ordersHref}
              />
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function CustomerDetail({
  detail,
  ordersHref,
}: {
  detail: MerchantCustomerDetail;
  ordersHref: string;
}) {
  const recent = detail.recent_orders ?? [];
  const average =
    detail.order_count > 0
      ? Number(detail.total_spent) / detail.order_count
      : 0;

  return (
    <div
      style={{
        padding: "22px 24px",
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
        gap: 28,
        alignItems: "start",
      }}
    >
      <div style={{ minWidth: 0 }}>
        <h4
          style={{
            fontSize: 12,
            fontWeight: 700,
            textTransform: "uppercase",
            letterSpacing: ".05em",
            color: "var(--text-muted)",
            marginBottom: 12,
          }}
        >
          Contact
        </h4>
        <p style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>
          {detail.full_name || "Guest customer"}
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 7, fontSize: 13.5 }}>
          <a
            href={`mailto:${detail.email}`}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              color: "var(--text-secondary)",
              textDecoration: "none",
              overflowWrap: "anywhere",
            }}
          >
            <HugeiconsIcon icon={Mail01Icon} size={15} />
            {detail.email}
          </a>
          {detail.phone && (
            <a
              href={`tel:${detail.phone}`}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                color: "var(--text-secondary)",
                textDecoration: "none",
              }}
            >
              <HugeiconsIcon icon={PhoneIcon} size={15} />
              {detail.phone}
            </a>
          )}
          {detail.city && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                color: "var(--text-secondary)",
              }}
            >
              <HugeiconsIcon icon={Location01Icon} size={15} />
              {detail.city}
            </span>
          )}
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              color: "var(--text-secondary)",
            }}
          >
            <HugeiconsIcon icon={Calendar03Icon} size={15} />
            First seen {when(detail.created_at)}
          </span>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
          {detail.has_account ? (
            <span className="badge badge-success">
              <HugeiconsIcon icon={Tick02Icon} size={12} /> Shopper account
            </span>
          ) : (
            <span className="badge badge-neutral">Guest checkout only</span>
          )}
        </div>
      </div>

      <div style={{ minWidth: 0 }}>
        <h4
          style={{
            fontSize: 12,
            fontWeight: 700,
            textTransform: "uppercase",
            letterSpacing: ".05em",
            color: "var(--text-muted)",
            marginBottom: 12,
          }}
        >
          Lifetime value
        </h4>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div>
            <p style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 3 }}>Total spent</p>
            <p style={{ fontSize: 18, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
              {money(detail.total_spent, detail.currency)}
            </p>
          </div>
          <div>
            <p style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 3 }}>Orders</p>
            <p style={{ fontSize: 18, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
              {detail.order_count}
            </p>
          </div>
          <div>
            <p style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 3 }}>Avg. order</p>
            <p style={{ fontSize: 15, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
              {money(String(average), detail.currency)}
            </p>
          </div>
          <div>
            <p style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 3 }}>Last order</p>
            <p style={{ fontSize: 15, fontWeight: 700 }}>
              {when(detail.last_order_at)}
            </p>
          </div>
        </div>
      </div>

      <div style={{ minWidth: 0, gridColumn: "1 / -1" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            marginBottom: 12,
          }}
        >
          <h4
            style={{
              fontSize: 12,
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: ".05em",
              color: "var(--text-muted)",
            }}
          >
            Recent orders
          </h4>
          <Link
            href={ordersHref}
            className="btn btn-secondary btn-sm"
            style={{ textDecoration: "none" }}
          >
            View all orders
            <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
          </Link>
        </div>

        {recent.length === 0 ? (
          <p style={{ fontSize: 13.5, color: "var(--text-muted)", lineHeight: 1.6 }}>
            No orders recorded for this customer yet.
          </p>
        ) : (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-lg)",
              overflow: "hidden",
              background: "var(--surface-900)",
            }}
          >
            {recent.map(order => (
              <div
                key={order.id}
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: "6px 14px",
                  padding: "10px 14px",
                  borderTop: "1px solid var(--border)",
                  fontSize: 13.5,
                }}
              >
                <span
                  style={{
                    fontWeight: 600,
                    fontVariantNumeric: "tabular-nums",
                    minWidth: 86,
                  }}
                >
                  #{order.reference}
                </span>
                <span style={{ color: "var(--text-muted)", flex: "1 1 90px" }}>
                  {when(order.created_at)}
                </span>
                <span style={{ color: "var(--text-secondary)", minWidth: 54 }}>
                  {order.item_count} item{order.item_count === 1 ? "" : "s"}
                </span>
                <span style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                  {money(order.total_amount, order.currency)}
                </span>
                <span
                  className={`badge ${PAYMENT_BADGE[order.payment_status] ?? "badge-neutral"}`}
                >
                  {PAYMENT_LABELS[order.payment_status] ?? order.payment_status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Spinner({ label }: { label: string }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "40vh",
        gap: 16,
      }}
    >
      <HugeiconsIcon icon={Loading03Icon} size={32} className="spin" color="var(--brand-500)" />
      <p style={{ color: "var(--text-secondary)", fontSize: 14, fontWeight: 500 }}>{label}</p>
    </div>
  );
}

function EmptyState({ isFiltered }: { isFiltered: boolean }) {
  return (
    <div className="table-container" style={{ textAlign: "center", padding: "72px 24px" }}>
      <div
        style={{
          width: 64,
          height: 64,
          borderRadius: "var(--radius-xl)",
          background: "color-mix(in srgb, var(--brand-500) 10%, transparent)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          margin: "0 auto 24px",
        }}
      >
        <HugeiconsIcon icon={UserMultipleIcon} size={32} color="var(--brand-500)" />
      </div>
      <h3 style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>
        {isFiltered ? "No customers match those filters" : "No customers yet"}
      </h3>
      <p style={{ color: "var(--text-secondary)", maxWidth: 420, margin: "0 auto", lineHeight: 1.6 }}>
        {isFiltered
          ? "Try a different store, account type, ordering or search term."
          : "When shoppers place orders — as guests or with an account — their details and order history appear here automatically."}
      </p>
    </div>
  );
}
