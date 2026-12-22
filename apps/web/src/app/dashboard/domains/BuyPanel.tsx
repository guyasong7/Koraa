"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  CheckmarkCircle02Icon,
  Delete02Icon,
  Loading03Icon,
  Search01Icon,
  ShoppingCart01Icon,
  Tick02Icon,
  Cancel01Icon,
} from "@hugeicons/core-free-icons";
import {
  domainApi,
  type DomainAvailabilityRow,
  type DomainContact,
  type DomainOrder,
  type DomainPayResult,
  type DomainPriceList,
  type DomainPriceRow,
  type DomainTransferCheck,
  type Store,
} from "@/lib/api";
import {
  DOMAIN_CART_EVENT,
  addDomainToCart,
  clearTransferAuthCode,
  peekTransferAuthCode,
  readDomainCart,
  removeDomainFromCart,
  stashTransferAuthCode,
  type DomainCartItem,
} from "@/lib/domainCart";
import { isPlausibleMsisdn } from "@/lib/momo";
import { toast } from "@/lib/toast";
import ContactForm from "./ContactForm";
import OrderPayControl from "./OrderPayControl";
import {
  apiError,
  fmtXaf,
  kindLabel,
  parseNameservers,
  tldMatchesDomain,
} from "./utils";

const FALLBACK_TLDS = ["cm", "com", "net", "org", "africa", "shop", "store"];

function findPriceRow(domain: string, rows: DomainPriceRow[]): DomainPriceRow | null {
  const tld = tldMatchesDomain(
    domain,
    rows.map((row) => row.tld)
  );
  if (!tld) return null;
  return rows.find((row) => row.tld === tld) ?? null;
}

function CheckoutForm({
  item,
  contacts,
  contactsLoading,
  reloadContacts,
  stores,
  prices,
  defaultPhone,
  onSuccess,
  onOrderActivity,
  onGoOrders,
}: {
  item: DomainCartItem;
  contacts: DomainContact[];
  contactsLoading: boolean;
  reloadContacts: () => Promise<unknown> | void;
  stores: Store[];
  prices: DomainPriceList | undefined;
  defaultPhone: string;
  onSuccess: (data: DomainPayResult) => void;
  onOrderActivity?: () => void;
  onGoOrders?: () => void;
}) {
  const priceRows = useMemo(
    () => (prices?.tlds || []).filter((row) => !row.hidden),
    [prices]
  );
  const priceRow = findPriceRow(item.domain, priceRows);

  const [years, setYears] = useState(1);
  const [contactId, setContactId] = useState("");
  const [showContactForm, setShowContactForm] = useState(false);
  const [contactFormKey, setContactFormKey] = useState(0);
  const [nameservers, setNameservers] = useState("");
  const [autoRenew, setAutoRenew] = useState(false);
  const [connectToStore, setConnectToStore] = useState(false);
  const [storeId, setStoreId] = useState(stores[0]?.id || "");
  const [authCode, setAuthCode] = useState(() =>
    item.kind === "transfer" ? peekTransferAuthCode(item.domain) : ""
  );
  const [phone, setPhone] = useState(defaultPhone);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [createdOrder, setCreatedOrder] = useState<DomainOrder | null>(null);

  useEffect(() => {
    if (contactsLoading) return;
    if (!contacts.length) {
      setShowContactForm(true);
      setContactId("");
      return;
    }
    if (!contactId || !contacts.some((c) => String(c.id) === contactId)) {
      const def = contacts.find((c) => c.is_default) || contacts[0];
      setContactId(String(def.id));
    }
  }, [contacts, contactsLoading, contactId]);

  useEffect(() => {
    if (stores.length && !stores.some((s) => s.id === storeId)) {
      setStoreId(stores[0].id);
    }
  }, [stores, storeId]);

  const currency = priceRow?.currency || item.currency || prices?.currency || "XAF";
  const firstYearPrice =
    item.kind === "transfer"
      ? priceRow?.transfer_price ?? item.price ?? null
      : item.price ?? priceRow?.register_price ?? null;
  const renewPrice =
    item.renew_price ?? priceRow?.renew_price ?? firstYearPrice ?? null;
  const estimatedTotal =
    firstYearPrice != null && renewPrice != null
      ? firstYearPrice + renewPrice * (years - 1)
      : null;

  const handleCreateContact = async (payload: Parameters<typeof domainApi.createContact>[0]) => {
    const { data } = await domainApi.createContact(payload);
    await reloadContacts();
    setContactId(String(data.id));
    setShowContactForm(false);
    setContactFormKey((n) => n + 1);
    toast.success("Registrant contact saved.");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!contactId) {
      setError("Select or add a registrant contact.");
      return;
    }
    if (item.kind === "transfer" && !authCode.trim()) {
      setError("Enter the domain's authorization (EPP) code.");
      return;
    }
    if (!isPlausibleMsisdn(phone)) {
      setError("Enter a valid Cameroonian mobile money number, e.g. 670 00 00 00.");
      return;
    }
    if (connectToStore && !storeId) {
      setError("Choose a store to connect this domain to.");
      return;
    }

    setSubmitting(true);
    try {
      const nsList = parseNameservers(nameservers);
      const order = await domainApi.createOrder({
        kind: item.kind,
        domain: item.domain,
        years,
        contact_id: Number(contactId),
        ...(nsList.length ? { nameservers: nsList } : {}),
        auto_renew: autoRenew,
        ...(item.kind === "transfer" ? { auth_code: authCode.trim() } : {}),
        ...(connectToStore ? { store_id: storeId, connect_to_store: true } : {}),
      }).then((res) => res.data);
      if (item.kind === "transfer") clearTransferAuthCode(item.domain);
      setCreatedOrder(order);
      onOrderActivity?.();
    } catch (err) {
      setError(apiError(err, "Could not create this order. Please try again."));
    } finally {
      setSubmitting(false);
    }
  };

  if (createdOrder) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
            padding: "14px 16px",
            borderRadius: 12,
            border: "1px solid var(--border)",
            background: "var(--surface-850)",
          }}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{createdOrder.domain}</div>
            <div style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 2 }}>
              {kindLabel(createdOrder.kind)} · {createdOrder.years} year
              {createdOrder.years === 1 ? "" : "s"}
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 12, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600 }}>
              Amount due
            </div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>
              {fmtXaf(createdOrder.amount, createdOrder.currency)}
            </div>
          </div>
        </div>
        <OrderPayControl
          order={createdOrder}
          defaultPhone={phone}
          autoStart
          onUpdated={onOrderActivity}
          onSuccess={onSuccess}
        />
        {onGoOrders && (
          <div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onGoOrders}>
              Pay later from Orders
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 }}>
        <div>
          <label className="input-label" htmlFor="checkout-years">
            Registration term
          </label>
          <select
            id="checkout-years"
            className="input"
            value={years}
            onChange={(e) => setYears(Number(e.target.value))}
          >
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n} year{n === 1 ? "" : "s"}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="input-label" htmlFor="checkout-phone">
            Mobile Money number *
          </label>
          <input
            id="checkout-phone"
            className="input"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="6 70 00 00 00"
            inputMode="tel"
            autoComplete="tel-national"
            required
          />
        </div>
      </div>

      {item.kind === "transfer" && (
        <div>
          <label className="input-label" htmlFor="checkout-auth-code">
            Authorization (EPP) code *
          </label>
          <input
            id="checkout-auth-code"
            className="input"
            value={authCode}
            onChange={(e) => setAuthCode(e.target.value)}
            placeholder="From your current registrar"
            autoComplete="off"
            spellCheck={false}
            required
          />
        </div>
      )}

      <div style={{ borderTop: "1px solid var(--border)", paddingTop: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
          <div>
            <div className="input-label" style={{ marginBottom: 0 }}>
              Registrant contact *
            </div>
            <p className="input-hint" style={{ margin: "4px 0 0" }}>
              Required by the registrar for registration and transfers.
            </p>
          </div>
          {!showContactForm && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowContactForm(true)}
            >
              Add new contact
            </button>
          )}
        </div>

        {contactsLoading ? (
          <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, color: "var(--text-muted)" }}>
            <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" />
            Loading contacts…
          </div>
        ) : (
          <>
            {contacts.length > 0 && (
              <select
                className="input"
                value={contactId}
                onChange={(e) => setContactId(e.target.value)}
                aria-label="Registrant contact"
              >
                {contacts.map((contact) => (
                  <option key={contact.id} value={contact.id}>
                    {contact.name} — {contact.email}
                    {contact.is_default ? " (default)" : ""}
                  </option>
                ))}
              </select>
            )}
            {showContactForm && (
              <div
                style={{
                  marginTop: contacts.length > 0 ? 14 : 0,
                  padding: 16,
                  borderRadius: 12,
                  border: "1px solid var(--border)",
                  background: "var(--surface-850)",
                }}
              >
                <ContactForm
                  key={contactFormKey}
                  embedded
                  submitLabel={contacts.length ? "Save contact" : "Save registrant contact"}
                  onSubmit={handleCreateContact}
                  onCancel={
                    contacts.length
                      ? () => setShowContactForm(false)
                      : undefined
                  }
                />
              </div>
            )}
          </>
        )}
      </div>

      <div style={{ borderTop: "1px solid var(--border)", paddingTop: 16, display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <label className="input-label" htmlFor="checkout-nameservers">
            Nameservers (optional)
          </label>
          <textarea
            id="checkout-nameservers"
            className="input"
            rows={2}
            value={nameservers}
            onChange={(e) => setNameservers(e.target.value)}
            placeholder="ns1.camoogroup.com, ns2.camoogroup.com"
          />
          <p className="input-hint" style={{ marginTop: 4 }}>
            Comma or space separated. Leave blank to use Koraa&apos;s default nameservers.
          </p>
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
          <input
            type="checkbox"
            checked={autoRenew}
            onChange={(e) => setAutoRenew(e.target.checked)}
          />
          Enable automatic renewal
        </label>

        <div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
            <input
              type="checkbox"
              checked={connectToStore}
              onChange={(e) => setConnectToStore(e.target.checked)}
              disabled={!stores.length}
            />
            Connect to one of my stores after registration
          </label>
          {!stores.length && (
            <p className="input-hint" style={{ marginTop: 4 }}>
              You do not have a store you can manage yet.
            </p>
          )}
          {connectToStore && stores.length > 0 && (
            <select
              className="input"
              style={{ marginTop: 10 }}
              value={storeId}
              onChange={(e) => setStoreId(e.target.value)}
              aria-label="Store to connect"
            >
              {stores.map((store) => (
                <option key={store.id} value={store.id}>
                  {store.name}
                </option>
              ))}
            </select>
          )}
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
            lineHeight: 1.5,
          }}
        >
          <HugeiconsIcon icon={AlertCircleIcon} size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <span>{error}</span>
            {onGoOrders && /already have an open/i.test(error) && (
              <div style={{ marginTop: 6 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={onGoOrders}>
                  View orders
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 12, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600 }}>
            Estimated total
          </div>
          <div style={{ fontSize: 20, fontWeight: 700 }}>
            {estimatedTotal != null
              ? fmtXaf(estimatedTotal, currency)
              : "Confirmed on the next step"}
          </div>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
            Final price is calculated from the live registrar quote.
          </div>
        </div>
        <button type="submit" className="btn btn-primary btn-lg" disabled={submitting}>
          {submitting ? (
            <>
              <HugeiconsIcon icon={Loading03Icon} size={17} className="spin" />
              Creating order…
            </>
          ) : (
            "Continue to payment"
          )}
        </button>
      </div>
    </form>
  );
}

export default function BuyPanel({
  contacts,
  contactsLoading,
  reloadContacts,
  stores,
  defaultPhone,
  initialQuery = "",
  onOrderActivity,
  onOpenDomain,
  onGoOrders,
}: {
  contacts: DomainContact[];
  contactsLoading: boolean;
  reloadContacts: () => Promise<unknown> | void;
  stores: Store[];
  defaultPhone: string;
  initialQuery?: string;
  onOrderActivity?: () => void;
  onOpenDomain?: (domainId: string) => void;
  onGoOrders?: () => void;
}) {
  const [prices, setPrices] = useState<DomainPriceList | null>(null);
  const [pricesLoading, setPricesLoading] = useState(true);
  const [pricesError, setPricesError] = useState("");
  const [query, setQuery] = useState(initialQuery);
  const [ext, setExt] = useState("all");
  const [results, setResults] = useState<DomainAvailabilityRow[] | null>(null);
  const [searchedFor, setSearchedFor] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

  const [transferDomain, setTransferDomain] = useState("");
  const [transferAuthCode, setTransferAuthCode] = useState("");
  const [transferChecking, setTransferChecking] = useState(false);
  const [transferCheck, setTransferCheck] = useState<DomainTransferCheck | null>(null);
  const [transferError, setTransferError] = useState("");

  const [cart, setCart] = useState<DomainCartItem[]>([]);
  const [activeKey, setActiveKey] = useState("");
  const [completed, setCompleted] = useState<DomainPayResult | null>(null);
  const checkoutRef = useRef<HTMLDivElement>(null);
  const lastInitialQueryRef = useRef("");

  const loadPrices = useCallback(() => {
    setPricesLoading(true);
    setPricesError("");
    domainApi
      .prices()
      .then((res) => setPrices(res.data))
      .catch((err) => {
        setPrices(null);
        setPricesError(
          apiError(err, "Live domain prices are unavailable right now.")
        );
      })
      .finally(() => setPricesLoading(false));
  }, []);

  useEffect(() => {
    loadPrices();
  }, [loadPrices]);

  useEffect(() => {
    setCart(readDomainCart());
    const sync = () => setCart(readDomainCart());
    window.addEventListener(DOMAIN_CART_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(DOMAIN_CART_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const priceRows = useMemo(
    () => (prices?.tlds || []).filter((row) => !row.hidden),
    [prices]
  );
  const tldOptions = priceRows.length
    ? priceRows.map((row) => row.tld)
    : FALLBACK_TLDS;

  const activeItem = useMemo(() => {
    if (!cart.length) return null;
    return (
      cart.find((item) => `${item.kind}:${item.domain}` === activeKey) || cart[0]
    );
  }, [cart, activeKey]);

  useEffect(() => {
    if (!activeItem) {
      setActiveKey("");
      return;
    }
    const key = `${activeItem.kind}:${activeItem.domain}`;
    if (key !== activeKey) setActiveKey(key);
  }, [activeItem, activeKey]);

  const runSearch = useCallback(async (raw: string, tld: string) => {
    const text = raw.trim();
    if (!text) return;
    setSearching(true);
    setSearchError("");
    setResults(null);
    setSearchedFor(text);
    try {
      const res = await domainApi.availability(
        text,
        tld === "all" ? undefined : [tld]
      );
      setResults(res.data.results);
    } catch (err) {
      setSearchError(
        apiError(err, "We could not check availability right now. Please try again.")
      );
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    const text = initialQuery.trim();
    if (!text || text === lastInitialQueryRef.current) return;
    lastInitialQueryRef.current = text;
    setQuery(text);
    void runSearch(text, "all");
  }, [initialQuery, runSearch]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(query, ext);
  };

  const inCart = (domain: string, kind: "register" | "transfer") =>
    cart.some((item) => item.domain === domain && item.kind === kind);

  const addRegister = (row: DomainAvailabilityRow) => {
    addDomainToCart({
      domain: row.domain,
      kind: "register",
      price: row.register_price ?? row.price,
      renew_price: row.renew_price,
      currency: row.currency,
    });
    const key = `register:${row.domain}`;
    setActiveKey(key);
    setCompleted(null);
    toast.success(`${row.domain} added to your cart.`);
    setTimeout(() => checkoutRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  const handleTransferCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    const domain = transferDomain.trim();
    const code = transferAuthCode.trim();
    if (!domain) {
      setTransferError("Enter the domain you want to transfer.");
      return;
    }
    if (!code) {
      setTransferError("Enter the domain's authorization (EPP) code.");
      return;
    }
    setTransferChecking(true);
    setTransferError("");
    setTransferCheck(null);
    try {
      const res = await domainApi.validateTransfer(domain);
      setTransferCheck(res.data);
    } catch (err) {
      setTransferError(
        apiError(err, "We could not check this transfer right now. Please try again.")
      );
    } finally {
      setTransferChecking(false);
    }
  };

  const addTransfer = () => {
    if (!transferCheck?.transferable) return;
    const domain = transferCheck.domain;
    const row = findPriceRow(domain, priceRows);
    stashTransferAuthCode(domain, transferAuthCode.trim());
    addDomainToCart({
      domain,
      kind: "transfer",
      price: row?.transfer_price ?? null,
      renew_price: row?.renew_price ?? null,
      currency: row?.currency ?? prices?.currency ?? "XAF",
    });
    setActiveKey(`transfer:${domain}`);
    setCompleted(null);
    setTransferCheck(null);
    setTransferDomain("");
    setTransferAuthCode("");
    toast.success(`${domain} transfer added to your cart.`);
    setTimeout(() => checkoutRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  const handleSuccess = (data: DomainPayResult) => {
    if (activeItem) {
      removeDomainFromCart(activeItem.domain, activeItem.kind);
    }
    setCompleted(data);
    onOrderActivity?.();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {/* ── Cart / checkout ── */}
      <div ref={checkoutRef}>
        {completed && (
          <div
            style={{
              marginBottom: 20,
              padding: 22,
              borderRadius: 14,
              border: "1px solid color-mix(in srgb, var(--success) 40%, var(--border))",
              background: "color-mix(in srgb, var(--success) 8%, var(--surface-900))",
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
          >
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <HugeiconsIcon icon={CheckmarkCircle02Icon} size={22} style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                <h3 style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 700 }}>
                  {completed.domain} is ready
                </h3>
                <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                  {completed.message ||
                    `Your ${kindLabel(completed.kind).toLowerCase()} completed successfully.`}
                </p>
              </div>
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {completed.registered_domain_id && onOpenDomain && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onOpenDomain(completed.registered_domain_id!)}
                >
                  Manage domain
                </button>
              )}
              {onGoOrders && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={onGoOrders}>
                  View orders
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setCompleted(null)}
              >
                Buy another domain
              </button>
            </div>
          </div>
        )}

        {cart.length > 0 ? (
          <div
            style={{
              padding: 22,
              borderRadius: 14,
              border: "1px solid var(--border)",
              background: "var(--surface-900)",
              display: "flex",
              flexDirection: "column",
              gap: 18,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <HugeiconsIcon icon={ShoppingCart01Icon} size={19} />
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
                Your cart ({cart.length})
              </h3>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {cart.map((item) => {
                const key = `${item.kind}:${item.domain}`;
                const selected = activeItem && key === `${activeItem.kind}:${activeItem.domain}`;
                return (
                  <div
                    key={key}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      flexWrap: "wrap",
                      padding: "12px 14px",
                      borderRadius: 10,
                      border: `1.5px solid ${selected ? "var(--brand-600)" : "var(--border)"}`,
                      background: selected
                        ? "color-mix(in srgb, var(--brand-600) 6%, var(--surface-850))"
                        : "var(--surface-850)",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveKey(key);
                        setCompleted(null);
                      }}
                      style={{
                        background: "none",
                        border: "none",
                        padding: 0,
                        textAlign: "left",
                        cursor: "pointer",
                        color: "inherit",
                        flex: 1,
                        minWidth: 160,
                      }}
                    >
                      <div style={{ fontWeight: 600, fontSize: 14, overflowWrap: "anywhere" }}>
                        {item.domain}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                        {kindLabel(item.kind)}
                        {item.price != null
                          ? ` · ${fmtXaf(item.price, item.currency || "XAF")}/yr`
                          : ""}
                      </div>
                    </button>
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      {selected && !completed && (
                        <span className="badge badge-brand">Selected</span>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => removeDomainFromCart(item.domain, item.kind)}
                        aria-label={`Remove ${item.domain} from cart`}
                      >
                        <HugeiconsIcon icon={Delete02Icon} size={14} />
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {activeItem && !completed && (
              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 18 }}>
                <h4 style={{ margin: "0 0 14px", fontSize: 16, fontWeight: 700 }}>
                  Checkout — {activeItem.domain}
                </h4>
                <CheckoutForm
                  key={`${activeItem.kind}:${activeItem.domain}`}
                  item={activeItem}
                  contacts={contacts}
                  contactsLoading={contactsLoading}
                  reloadContacts={reloadContacts}
                  stores={stores}
                  prices={prices || undefined}
                  defaultPhone={defaultPhone}
                  onSuccess={handleSuccess}
                  onOrderActivity={onOrderActivity}
                  onGoOrders={() => {
                    if (activeItem) {
                      removeDomainFromCart(activeItem.domain, activeItem.kind);
                    }
                    onGoOrders?.();
                  }}
                />
              </div>
            )}
          </div>
        ) : (
          !completed && (
            <div
              style={{
                padding: 22,
                borderRadius: 14,
                border: "1px dashed var(--border)",
                display: "flex",
                gap: 10,
                alignItems: "center",
                color: "var(--text-muted)",
                fontSize: 14,
              }}
            >
              <HugeiconsIcon icon={ShoppingCart01Icon} size={18} />
              Your cart is empty. Search for a domain below or transfer one you already own.
            </div>
          )
        )}
      </div>

      {/* ── Search ── */}
      <div
        style={{
          padding: 22,
          borderRadius: 14,
          border: "1px solid var(--border)",
          background: "var(--surface-900)",
          display: "flex",
          flexDirection: "column",
          gap: 16,
        }}
      >
        <div>
          <h3 style={{ margin: "0 0 4px", fontSize: 17, fontWeight: 700 }}>
            Search for a domain
          </h3>
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)" }}>
            Check live availability and pricing across our extensions.
          </p>
        </div>
        <form onSubmit={handleSearch} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input
            className="input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="mybrand or mybrand.com"
            aria-label="Domain name to search"
            autoComplete="off"
            spellCheck={false}
            style={{ flex: "1 1 220px", minWidth: 0 }}
          />
          <select
            className="input"
            value={ext}
            onChange={(e) => setExt(e.target.value)}
            aria-label="Extension"
            style={{ width: "auto", minWidth: 150 }}
          >
            <option value="all">All extensions</option>
            {tldOptions.map((t) => (
              <option key={t} value={t}>
                .{t}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-primary" disabled={searching}>
            {searching ? (
              <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" />
            ) : (
              <HugeiconsIcon icon={Search01Icon} size={16} />
            )}
            Search
          </button>
        </form>

        {searchError && (
          <div
            role="alert"
            style={{
              padding: "12px 14px",
              borderRadius: 10,
              border: "1px solid color-mix(in srgb, var(--danger) 40%, var(--border))",
              background: "color-mix(in srgb, var(--danger) 8%, var(--surface-900))",
              fontSize: 14,
            }}
          >
            {searchError}
          </div>
        )}

        {results && results.length > 0 && (
          <div>
            <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 8 }}>
              Results for <strong>{searchedFor}</strong>
            </div>
            <div style={{ display: "flex", flexDirection: "column", border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden" }}>
              {results.map((row) => {
                const added = inCart(row.domain, "register");
                return (
                  <div
                    key={row.domain}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      flexWrap: "wrap",
                      padding: "12px 14px",
                      borderTop: "1px solid var(--border)",
                      background: row.available ? "var(--surface-900)" : "var(--surface-850)",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                      <span
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: 8,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          background: row.available
                            ? "var(--brand-tint)"
                            : "var(--surface-700)",
                          color: row.available ? "var(--brand-text)" : "var(--text-muted)",
                          flexShrink: 0,
                        }}
                      >
                        <HugeiconsIcon
                          icon={row.available ? Tick02Icon : Cancel01Icon}
                          size={15}
                        />
                      </span>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 14, overflowWrap: "anywhere" }}>
                          {row.domain}
                        </div>
                        <div style={{ fontSize: 12, color: row.available ? "var(--success-text)" : "var(--text-muted)" }}>
                          {row.available ? "Available" : "Taken"}
                          {row.available && row.renew_price != null
                            ? ` · renews at ${fmtXaf(row.renew_price, row.currency)}/yr`
                            : ""}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                      {row.available ? (
                        <>
                          <div style={{ fontWeight: 600, fontSize: 14 }}>
                            {fmtXaf(row.register_price ?? row.price, row.currency)}
                            <span style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 400 }}>/yr</span>
                          </div>
                          <button
                            type="button"
                            className={`btn btn-sm ${added ? "btn-secondary" : "btn-primary"}`}
                            onClick={() => addRegister(row)}
                          >
                            {added ? "In cart" : "Add to cart"}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setTransferDomain(row.domain);
                            setTransferCheck(null);
                            setTransferError("");
                          }}
                        >
                          Transfer instead
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* ── Transfer ── */}
      <div
        style={{
          padding: 22,
          borderRadius: 14,
          border: "1px solid var(--border)",
          background: "var(--surface-900)",
          display: "flex",
          flexDirection: "column",
          gap: 16,
        }}
      >
        <div>
          <h3 style={{ margin: "0 0 4px", fontSize: 17, fontWeight: 700 }}>
            Transfer an existing domain
          </h3>
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)" }}>
            Move a domain you own elsewhere to Koraa. Check eligibility first.
          </p>
        </div>
        <form onSubmit={handleTransferCheck} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
            <div>
              <label className="input-label" htmlFor="transfer-domain">
                Domain
              </label>
              <input
                id="transfer-domain"
                className="input"
                value={transferDomain}
                onChange={(e) => {
                  setTransferDomain(e.target.value);
                  setTransferCheck(null);
                }}
                placeholder="mybrand.com"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <div>
              <label className="input-label" htmlFor="transfer-code">
                Authorization (EPP) code
              </label>
              <input
                id="transfer-code"
                className="input"
                value={transferAuthCode}
                onChange={(e) => setTransferAuthCode(e.target.value)}
                placeholder="From your current registrar"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <button type="submit" className="btn btn-secondary" disabled={transferChecking}>
              {transferChecking ? (
                <>
                  <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" />
                  Checking…
                </>
              ) : (
                "Check transfer"
              )}
            </button>
          </div>
        </form>
        {transferError && (
          <p role="alert" style={{ margin: 0, color: "var(--danger-text)", fontSize: 14 }}>
            {transferError}
          </p>
        )}
        {transferCheck && (
          <div
            style={{
              padding: 14,
              borderRadius: 12,
              border: `1px solid ${
                transferCheck.transferable
                  ? "color-mix(in srgb, var(--success) 40%, var(--border))"
                  : "color-mix(in srgb, var(--warning) 40%, var(--border))"
              }`,
              background: transferCheck.transferable
                ? "color-mix(in srgb, var(--success) 8%, var(--surface-900))"
                : "color-mix(in srgb, var(--warning) 8%, var(--surface-900))",
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, lineHeight: 1.5 }}>
              <HugeiconsIcon
                icon={transferCheck.transferable ? CheckmarkCircle02Icon : AlertCircleIcon}
                size={18}
                style={{ flexShrink: 0, marginTop: 2 }}
              />
              <span>{transferCheck.message}</span>
            </div>
            {transferCheck.transferable && (
              <div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={addTransfer}
                  disabled={inCart(transferCheck.domain, "transfer")}
                >
                  {inCart(transferCheck.domain, "transfer")
                    ? "Transfer in cart"
                    : "Add transfer to cart"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Prices table ── */}
      <div
        style={{
          padding: 22,
          borderRadius: 14,
          border: "1px solid var(--border)",
          background: "var(--surface-900)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
            Extension prices
          </h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={loadPrices} disabled={pricesLoading}>
            {pricesLoading ? "Refreshing…" : "Refresh prices"}
          </button>
        </div>
        {pricesLoading ? (
          <div style={{ display: "flex", gap: 8, alignItems: "center", color: "var(--text-muted)", fontSize: 14 }}>
            <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" />
            Loading live prices…
          </div>
        ) : pricesError ? (
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)" }}>{pricesError}</p>
        ) : priceRows.length === 0 ? (
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-muted)" }}>
            No extensions are available right now.
          </p>
        ) : (
          <div className="table-container" style={{ overflowX: "auto" }}>
            <table className="table" style={{ width: "100%" }}>
              <thead>
                <tr>
                  <th>Extension</th>
                  <th>Register / yr</th>
                  <th>Renew / yr</th>
                  <th>Transfer</th>
                </tr>
              </thead>
              <tbody>
                {priceRows.map((row) => (
                  <tr key={row.tld}>
                    <td style={{ fontWeight: 600 }}>.{row.tld}</td>
                    <td>{fmtXaf(row.register_price, row.currency)}</td>
                    <td>{fmtXaf(row.renew_price, row.currency)}</td>
                    <td>{fmtXaf(row.transfer_price, row.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {prices?.stale && (
          <p style={{ margin: "10px 0 0", fontSize: 12, color: "var(--text-muted)" }}>
            Showing cached prices while the registrar is unreachable.
          </p>
        )}
      </div>
    </div>
  );
}
