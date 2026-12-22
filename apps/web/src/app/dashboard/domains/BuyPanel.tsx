"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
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
import { EmptyState, FieldError, InlineAlert, LoadingRow } from "./DomainUi";
import OrderPayControl from "./OrderPayControl";
import {
  apiError,
  fmtXaf,
  kindLabel,
  parseApiError,
  parseNameservers,
  tldMatchesDomain,
} from "./utils";

const FALLBACK_TLDS = ["cm", "com", "net", "org", "africa", "shop", "store"];

const CHECKOUT_FIELD_LABELS: Record<string, string> = {
  years: "registration term",
  phone: "Mobile Money number",
  auth_code: "authorization (EPP) code",
  nameservers: "nameservers",
  contact_id: "registrant contact",
  store_id: "store",
  connect_to_store: "store connection",
};

const CHECKOUT_FIELD_IDS: Record<string, string> = {
  years: "checkout-years",
  phone: "checkout-phone",
  auth_code: "checkout-auth-code",
  nameservers: "checkout-nameservers",
  contact_id: "checkout-contact",
  store_id: "checkout-store",
  connect_to_store: "checkout-store",
};

const TRANSFER_FIELD_IDS: Record<string, string> = {
  domain: "transfer-domain",
  auth_code: "transfer-code",
};

function focusById(id: string) {
  const el = document.getElementById(id);
  if (el instanceof HTMLElement) el.focus();
}

function focusFirstField(
  errors: Record<string, string>,
  idMap: Record<string, string>
) {
  const first = Object.keys(errors).find((key) => idMap[key]);
  if (first) focusById(idMap[first]);
}

function summarizeFieldErrors(
  errors: Record<string, string>,
  labels: Record<string, string>
): string {
  const keys = Object.keys(errors);
  if (!keys.length) return "";
  if (keys.length === 1) return errors[keys[0]];
  const names = keys.map((key) => labels[key] || key);
  return `Please fix the highlighted fields: ${names.join(", ")}.`;
}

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
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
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

  const clearFieldError = (key: string) => {
    if (!fieldErrors[key]) return;
    const next = { ...fieldErrors };
    delete next[key];
    setFieldErrors(next);
    if (!Object.keys(next).length) setError("");
  };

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
    setFieldErrors({});
    const nsList = parseNameservers(nameservers);
    const errors: Record<string, string> = {};
    if (!contactId) {
      errors.contact_id =
        "Select a registrant contact, or add a new contact before continuing.";
    }
    if (item.kind === "transfer" && !authCode.trim()) {
      errors.auth_code =
        "Enter the authorization (EPP) code from your current registrar.";
    }
    if (!Number.isInteger(years) || years < 1 || years > 10) {
      errors.years = "Choose a registration term between 1 and 10 years.";
    }
    if (!isPlausibleMsisdn(phone)) {
      errors.phone =
        "Enter a valid Cameroonian mobile money number, such as 670 00 00 00.";
    }
    if (nameservers.trim() && nsList.length < 2) {
      errors.nameservers =
        "Enter at least two nameservers, such as ns1.example.com and ns2.example.com.";
    }
    if (connectToStore && !storeId) {
      errors.store_id = "Choose a store to connect this domain to.";
    }
    if (Object.keys(errors).length) {
      setFieldErrors(errors);
      setError(
        summarizeFieldErrors(errors, CHECKOUT_FIELD_LABELS)
      );
      focusFirstField(errors, CHECKOUT_FIELD_IDS);
      return;
    }

    setSubmitting(true);
    try {
      const order = await domainApi
        .createOrder({
          kind: item.kind,
          domain: item.domain,
          years,
          contact_id: Number(contactId),
          ...(nsList.length ? { nameservers: nsList } : {}),
          auto_renew: autoRenew,
          ...(item.kind === "transfer" ? { auth_code: authCode.trim() } : {}),
          ...(connectToStore ? { store_id: storeId, connect_to_store: true } : {}),
        })
        .then((res) => res.data);
      if (item.kind === "transfer") clearTransferAuthCode(item.domain);
      setCreatedOrder(order);
      onOrderActivity?.();
    } catch (err) {
      const parsed = parseApiError(
        err,
        "Could not create this order. Please try again."
      );
      setError(parsed.message);
      setFieldErrors(parsed.fieldErrors);
      focusFirstField(parsed.fieldErrors, CHECKOUT_FIELD_IDS);
    } finally {
      setSubmitting(false);
    }
  };

  if (createdOrder) {
    return (
      <div className="dom-stack--sm">
        <div className="dom-order-preview">
          <div>
            <div className="dom-order-preview__domain">{createdOrder.domain}</div>
            <div className="dom-order-preview__meta">
              {kindLabel(createdOrder.kind)} · {createdOrder.years} year
              {createdOrder.years === 1 ? "" : "s"}
            </div>
          </div>
          <div>
            <div className="dom-order-preview__label">Amount due</div>
            <div className="dom-order-preview__amount">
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
          <div className="dom-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onGoOrders}>
              Pay later from Orders
            </button>
          </div>
        )}
      </div>
    );
  }

  const contactError = fieldErrors.contact_id;
  const storeFieldError =
    fieldErrors.store_id || fieldErrors.connect_to_store || "";

  return (
    <form onSubmit={submit} className="dom-form" noValidate>
      <div className="dom-form-grid dom-form-grid--compact">
        <div className="dom-field">
          <label className="input-label" htmlFor="checkout-years">
            Registration term
          </label>
          <select
            id="checkout-years"
            className={`input${fieldErrors.years ? " input-error" : ""}`}
            value={years}
            onChange={(e) => {
              setYears(Number(e.target.value));
              clearFieldError("years");
            }}
            aria-invalid={fieldErrors.years ? true : undefined}
            aria-describedby={fieldErrors.years ? "checkout-years-error" : undefined}
          >
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n} year{n === 1 ? "" : "s"}
              </option>
            ))}
          </select>
          <FieldError id="checkout-years-error" message={fieldErrors.years} />
        </div>
        <div className="dom-field">
          <label className="input-label" htmlFor="checkout-phone">
            Mobile Money number *
          </label>
          <input
            id="checkout-phone"
            className={`input${fieldErrors.phone ? " input-error" : ""}`}
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              clearFieldError("phone");
            }}
            placeholder="6 70 00 00 00"
            inputMode="tel"
            autoComplete="tel-national"
            required
            aria-invalid={fieldErrors.phone ? true : undefined}
            aria-describedby={fieldErrors.phone ? "checkout-phone-error" : undefined}
          />
          <FieldError id="checkout-phone-error" message={fieldErrors.phone} />
        </div>
      </div>

      {item.kind === "transfer" && (
        <div className="dom-field">
          <label className="input-label" htmlFor="checkout-auth-code">
            Authorization (EPP) code *
          </label>
          <input
            id="checkout-auth-code"
            className={`input${fieldErrors.auth_code ? " input-error" : ""}`}
            value={authCode}
            onChange={(e) => {
              setAuthCode(e.target.value);
              clearFieldError("auth_code");
            }}
            placeholder="From your current registrar"
            autoComplete="off"
            spellCheck={false}
            required
            aria-invalid={fieldErrors.auth_code ? true : undefined}
            aria-describedby={
              fieldErrors.auth_code ? "checkout-auth-code-error" : undefined
            }
          />
          <FieldError id="checkout-auth-code-error" message={fieldErrors.auth_code} />
        </div>
      )}

      <div className="dom-form-section">
        <div className="dom-panel__head">
          <div>
            <h4 className="dom-section-title">Registrant contact *</h4>
            <p className="dom-section-desc">
              Required by the registrar for registration and transfers. We use it
              for ownership verification and official notices.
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
          <LoadingRow>Loading contacts…</LoadingRow>
        ) : (
          <>
            {contacts.length > 0 && (
              <div className="dom-field">
                <select
                  id="checkout-contact"
                  className={`input${contactError ? " input-error" : ""}`}
                  value={contactId}
                  onChange={(e) => {
                    setContactId(e.target.value);
                    clearFieldError("contact_id");
                  }}
                  aria-label="Registrant contact"
                  aria-invalid={contactError ? true : undefined}
                  aria-describedby={contactError ? "checkout-contact-error" : undefined}
                >
                  {contacts.map((contact) => (
                    <option key={contact.id} value={contact.id}>
                      {contact.name} — {contact.email}
                      {contact.is_default ? " (default)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <FieldError id="checkout-contact-error" message={contactError} />
            {showContactForm && (
              <div className="dom-embedded">
                <ContactForm
                  key={contactFormKey}
                  embedded
                  submitLabel={
                    contacts.length ? "Save contact" : "Save registrant contact"
                  }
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

      <div className="dom-form-section">
        <div className="dom-field">
          <label className="input-label" htmlFor="checkout-nameservers">
            Nameservers (optional)
          </label>
          <textarea
            id="checkout-nameservers"
            className={`input${fieldErrors.nameservers ? " input-error" : ""}`}
            rows={2}
            value={nameservers}
            onChange={(e) => {
              setNameservers(e.target.value);
              clearFieldError("nameservers");
            }}
            placeholder="ns1.camoogroup.com, ns2.camoogroup.com"
            aria-invalid={fieldErrors.nameservers ? true : undefined}
            aria-describedby={
              fieldErrors.nameservers ? "checkout-nameservers-error" : undefined
            }
          />
          <FieldError
            id="checkout-nameservers-error"
            message={fieldErrors.nameservers}
          />
          <p className="input-hint" style={{ marginTop: 6 }}>
            Comma or space separated. Leave blank to use Koraa&apos;s default
            nameservers.
          </p>
        </div>

        <label className="dom-check">
          <input
            type="checkbox"
            checked={autoRenew}
            onChange={(e) => setAutoRenew(e.target.checked)}
          />
          Enable automatic renewal
        </label>

        <div className="dom-field">
          <label className="dom-check">
            <input
              type="checkbox"
              checked={connectToStore}
              onChange={(e) => {
                setConnectToStore(e.target.checked);
                if (!e.target.checked) {
                  clearFieldError("store_id");
                  clearFieldError("connect_to_store");
                }
              }}
              disabled={!stores.length}
            />
            Connect to one of my stores after registration
          </label>
          {!stores.length && (
            <p className="input-hint" style={{ marginTop: 6 }}>
              You do not have a store you can manage yet.
            </p>
          )}
          {connectToStore && stores.length > 0 && (
            <select
              id="checkout-store"
              className={`input${storeFieldError ? " input-error" : ""}`}
              style={{ marginTop: 10 }}
              value={storeId}
              onChange={(e) => {
                setStoreId(e.target.value);
                clearFieldError("store_id");
                clearFieldError("connect_to_store");
              }}
              aria-label="Store to connect"
              aria-invalid={storeFieldError ? true : undefined}
              aria-describedby={storeFieldError ? "checkout-store-error" : undefined}
            >
              {stores.map((store) => (
                <option key={store.id} value={store.id}>
                  {store.name}
                </option>
              ))}
            </select>
          )}
          <FieldError id="checkout-store-error" message={storeFieldError} />
        </div>
      </div>

      {error && (
        <InlineAlert
          tone="danger"
          action={
            onGoOrders && /already have an open/i.test(error) ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onGoOrders}
              >
                View orders
              </button>
            ) : undefined
          }
        >
          {error}
        </InlineAlert>
      )}

      <div className="dom-checkout-footer">
        <div>
          <div className="dom-total-label">Estimated total</div>
          <div className="dom-total-value">
            {estimatedTotal != null
              ? fmtXaf(estimatedTotal, currency)
              : "Confirmed on the next step"}
          </div>
          <div className="dom-total-note">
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
  const [searchFieldError, setSearchFieldError] = useState("");

  const [transferDomain, setTransferDomain] = useState("");
  const [transferAuthCode, setTransferAuthCode] = useState("");
  const [transferChecking, setTransferChecking] = useState(false);
  const [transferCheck, setTransferCheck] = useState<DomainTransferCheck | null>(null);
  const [transferError, setTransferError] = useState("");
  const [transferFieldErrors, setTransferFieldErrors] = useState<Record<string, string>>({});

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
    setSearchFieldError("");
    setResults(null);
    setSearchedFor(text);
    try {
      const res = await domainApi.availability(
        text,
        tld === "all" ? undefined : [tld]
      );
      setResults(res.data.results);
    } catch (err) {
      const parsed = parseApiError(
        err,
        "We could not check availability right now. Please try again."
      );
      setSearchError(parsed.message);
      setSearchFieldError(parsed.fieldErrors.domain || "");
      if (parsed.fieldErrors.domain) focusById("buy-search-query");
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
    if (!query.trim()) {
      const message = "Enter a domain name or brand to search for.";
      setSearchError(message);
      setSearchFieldError(message);
      focusById("buy-search-query");
      return;
    }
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
    setTimeout(
      () => checkoutRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      50
    );
  };

  const clearTransferFieldError = (key: string) => {
    if (!transferFieldErrors[key]) return;
    const next = { ...transferFieldErrors };
    delete next[key];
    setTransferFieldErrors(next);
    if (!Object.keys(next).length) setTransferError("");
  };

  const handleTransferCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    const domain = transferDomain.trim();
    const code = transferAuthCode.trim();
    const errors: Record<string, string> = {};
    if (!domain) {
      errors.domain = "Enter the domain you want to transfer, such as mybrand.com.";
    }
    if (!code) {
      errors.auth_code =
        "Enter the authorization (EPP) code from your current registrar.";
    }
    if (Object.keys(errors).length) {
      setTransferFieldErrors(errors);
      setTransferError(
        summarizeFieldErrors(errors, {
          domain: "domain",
          auth_code: "authorization (EPP) code",
        })
      );
      focusFirstField(errors, TRANSFER_FIELD_IDS);
      return;
    }
    setTransferChecking(true);
    setTransferError("");
    setTransferFieldErrors({});
    setTransferCheck(null);
    try {
      const res = await domainApi.validateTransfer(domain);
      setTransferCheck(res.data);
    } catch (err) {
      const parsed = parseApiError(
        err,
        "We could not check this transfer right now. Please try again."
      );
      setTransferError(parsed.message);
      setTransferFieldErrors(parsed.fieldErrors);
      focusFirstField(parsed.fieldErrors, TRANSFER_FIELD_IDS);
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
    setTransferError("");
    setTransferFieldErrors({});
    toast.success(`${domain} transfer added to your cart.`);
    setTimeout(
      () => checkoutRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      50
    );
  };

  const handleSuccess = (data: DomainPayResult) => {
    if (activeItem) {
      removeDomainFromCart(activeItem.domain, activeItem.kind);
    }
    setCompleted(data);
    onOrderActivity?.();
  };

  return (
    <div className="dom-stack">
      {/* ── Cart / checkout ── */}
      <div ref={checkoutRef} className="dom-stack">
        {completed && (
          <section className="dom-panel dom-success-card">
            <div className="dom-success-card__head">
              <HugeiconsIcon
                icon={CheckmarkCircle02Icon}
                size={22}
                style={{ flexShrink: 0, marginTop: 1, color: "var(--success-text)" }}
              />
              <div>
                <h3>{completed.domain} is ready</h3>
                <p>
                  {completed.message ||
                    `Your ${kindLabel(completed.kind).toLowerCase()} completed successfully.`}
                </p>
              </div>
            </div>
            <div className="dom-actions">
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
          </section>
        )}

        {cart.length > 0 ? (
          <section className="dom-panel">
            <div className="dom-cart-head">
              <HugeiconsIcon icon={ShoppingCart01Icon} size={19} />
              <h3>Your cart ({cart.length})</h3>
              <span className="dom-cart-head__hint">
                Review items, then complete checkout for the selected domain.
              </span>
            </div>

            <div className="dom-cart-list">
              {cart.map((item) => {
                const key = `${item.kind}:${item.domain}`;
                const selected =
                  activeItem && key === `${activeItem.kind}:${activeItem.domain}`;
                return (
                  <div
                    key={key}
                    className={`dom-cart-item${selected ? " dom-cart-item--selected" : ""}`}
                  >
                    <button
                      type="button"
                      className="dom-cart-item__main"
                      onClick={() => {
                        setActiveKey(key);
                        setCompleted(null);
                      }}
                    >
                      <div className="dom-cart-item__domain">{item.domain}</div>
                      <div className="dom-cart-item__meta">
                        {kindLabel(item.kind)}
                        {item.price != null
                          ? ` · ${fmtXaf(item.price, item.currency || "XAF")}/yr`
                          : ""}
                      </div>
                    </button>
                    <div className="dom-cart-item__actions">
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
              <div className="dom-checkout-section">
                <div className="dom-section-head" style={{ marginBottom: 14 }}>
                  <div>
                    <h4 className="dom-section-title" style={{ fontSize: 16 }}>
                      Checkout — {activeItem.domain}
                    </h4>
                    <p className="dom-section-desc">
                      Confirm the term, registrant contact and payment details for
                      this domain.
                    </p>
                  </div>
                </div>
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
          </section>
        ) : (
          !completed && (
            <EmptyState
              compact
              icon={ShoppingCart01Icon}
              description="Your cart is empty. Search for a domain below or transfer one you already own."
            />
          )
        )}
      </div>

      {/* ── Search ── */}
      <section className="dom-panel">
        <div>
          <h3 className="dom-panel__title">Search for a domain</h3>
          <p className="dom-panel__desc">
            Check live availability and pricing across our extensions.
          </p>
        </div>
        <form onSubmit={handleSearch} className="dom-search-row" noValidate>
          <input
            id="buy-search-query"
            className={`input dom-search-input${searchFieldError ? " input-error" : ""}`}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (searchFieldError) {
                setSearchFieldError("");
                setSearchError("");
              }
            }}
            placeholder="mybrand or mybrand.com"
            aria-label="Domain name to search"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={searchFieldError ? true : undefined}
            aria-describedby={searchFieldError ? "buy-search-query-error" : undefined}
          />
          <select
            className="input dom-search-select"
            value={ext}
            onChange={(e) => setExt(e.target.value)}
            aria-label="Extension"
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
        <FieldError id="buy-search-query-error" message={searchFieldError} />

        {searchError && <InlineAlert tone="danger">{searchError}</InlineAlert>}

        {results && results.length > 0 && (
          <div className="dom-results">
            <div className="dom-results__caption">
              Results for <strong>{searchedFor}</strong>
            </div>
            <div className="dom-result-list">
              {results.map((row) => {
                const added = inCart(row.domain, "register");
                return (
                  <div
                    key={row.domain}
                    className={`dom-result-row${row.available ? "" : " dom-result-row--taken"}`}
                  >
                    <div className="dom-result-row__main">
                      <span
                        className={`dom-result-row__icon${row.available ? " dom-result-row__icon--available" : ""}`}
                      >
                        <HugeiconsIcon
                          icon={row.available ? Tick02Icon : Cancel01Icon}
                          size={15}
                        />
                      </span>
                      <div>
                        <div className="dom-result-row__domain">{row.domain}</div>
                        <div
                          className={`dom-result-row__status${row.available ? " dom-result-row__status--available" : ""}`}
                        >
                          {row.available ? "Available" : "Taken"}
                          {row.available && row.renew_price != null
                            ? ` · renews at ${fmtXaf(row.renew_price, row.currency)}/yr`
                            : ""}
                        </div>
                      </div>
                    </div>
                    <div className="dom-result-row__side">
                      {row.available ? (
                        <>
                          <span className="dom-price">
                            {fmtXaf(row.register_price ?? row.price, row.currency)}
                            <span className="dom-price__unit">/yr</span>
                          </span>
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
                            setTransferFieldErrors({});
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
        {results && results.length === 0 && (
          <EmptyState
            compact
            description={`No availability results found for "${searchedFor}". Try another spelling or extension.`}
          />
        )}
      </section>

      {/* ── Transfer ── */}
      <section className="dom-panel">
        <div>
          <h3 className="dom-panel__title">Transfer an existing domain</h3>
          <p className="dom-panel__desc">
            Move a domain you own elsewhere to Koraa. Check eligibility first,
            then add it to your cart.
          </p>
        </div>
        <form onSubmit={handleTransferCheck} className="dom-form" noValidate>
          <div className="dom-form-grid">
            <div className="dom-field">
              <label className="input-label" htmlFor="transfer-domain">
                Domain
              </label>
              <input
                id="transfer-domain"
                className={`input${transferFieldErrors.domain ? " input-error" : ""}`}
                value={transferDomain}
                onChange={(e) => {
                  setTransferDomain(e.target.value);
                  setTransferCheck(null);
                  clearTransferFieldError("domain");
                }}
                placeholder="e.g. mybrand.com"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={transferFieldErrors.domain ? true : undefined}
                aria-describedby={
                  transferFieldErrors.domain ? "transfer-domain-error" : undefined
                }
              />
              <FieldError
                id="transfer-domain-error"
                message={transferFieldErrors.domain}
              />
            </div>
            <div className="dom-field">
              <label className="input-label" htmlFor="transfer-code">
                Authorization (EPP) code
              </label>
              <input
                id="transfer-code"
                className={`input${transferFieldErrors.auth_code ? " input-error" : ""}`}
                value={transferAuthCode}
                onChange={(e) => {
                  setTransferAuthCode(e.target.value);
                  clearTransferFieldError("auth_code");
                }}
                placeholder="From your current registrar"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={transferFieldErrors.auth_code ? true : undefined}
                aria-describedby={
                  transferFieldErrors.auth_code ? "transfer-code-error" : undefined
                }
              />
              <FieldError
                id="transfer-code-error"
                message={transferFieldErrors.auth_code}
              />
            </div>
          </div>
          <div className="dom-form-actions">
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
        {transferError && <InlineAlert tone="danger">{transferError}</InlineAlert>}
        {transferCheck && (
          <InlineAlert
            tone={transferCheck.transferable ? "success" : "warning"}
            role="status"
            action={
              transferCheck.transferable ? (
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
              ) : undefined
            }
          >
            {transferCheck.message}
          </InlineAlert>
        )}
      </section>

      {/* ── Prices table ── */}
      <section className="dom-panel">
        <div className="dom-panel__head">
          <div>
            <h3 className="dom-panel__title">Extension prices</h3>
            <p className="dom-panel__desc">
              Live registration, renewal and transfer pricing from the registrar.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={loadPrices}
            disabled={pricesLoading}
          >
            {pricesLoading ? "Refreshing…" : "Refresh prices"}
          </button>
        </div>
        {pricesLoading ? (
          <LoadingRow>Loading live prices…</LoadingRow>
        ) : pricesError ? (
          <InlineAlert tone="danger">{pricesError}</InlineAlert>
        ) : priceRows.length === 0 ? (
          <EmptyState
            compact
            description="No extensions are available right now."
          />
        ) : (
          <div className="table-container" style={{ overflowX: "auto" }}>
            <table className="table dom-price-table">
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
          <p className="dom-price-note">
            Showing cached prices while the registrar is unreachable.
          </p>
        )}
      </section>
    </div>
  );
}
