"use client";

import { useState, useEffect, useRef, useId, useCallback, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { gsap } from "gsap";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Search01Icon,
  Tick02Icon,
  Cancel01Icon,
  ShoppingCart01Icon,
  GlobalIcon,
  ArrowUpRight01Icon,
  ShieldIcon,
  FlashIcon,
  Refresh01Icon,
  AlertCircleIcon,
  Delete02Icon,
} from "@hugeicons/core-free-icons";
import {
  domainApi,
  type DomainAvailabilityRow,
  type DomainPriceList,
  type DomainPriceRow,
  type DomainTransferCheck,
} from "@/lib/api";
import {
  DOMAIN_CART_EVENT,
  addDomainToCart,
  markDomainCheckoutResume,
  readDomainCart,
  removeDomainFromCart,
  stashTransferAuthCode,
  type DomainCartItem,
} from "@/lib/domainCart";
import { apiErrorMessage } from "@/lib/apiErrors";

const FALLBACK_TLDS = ["cm", "com", "net", "org", "africa", "shop", "store"];
const POPULAR_ORDER = ["cm", "com", "africa", "shop", "store", "net", "org", "co", "io"];

const FEATURES = [
  {
    icon: ShieldIcon,
    title: "WHOIS privacy controls",
    desc: "Turn WHOIS privacy on or off from your dashboard whenever you want.",
  },
  {
    icon: FlashIcon,
    title: "Storefront-ready",
    desc: "Connect a domain you buy to a Koraa store and point it at your shop in a couple of clicks.",
  },
  {
    icon: GlobalIcon,
    title: "DNS you control",
    desc: "Manage nameservers, DNS records and DNSSEC from the same dashboard as your store.",
  },
];

function fmt(amount: number | null | undefined, currency = "XAF"): string {
  if (amount === null || amount === undefined) return "—";
  return `${Number(amount).toLocaleString("en-GB")} ${currency}`;
}

function apiError(err: any, fallback: string): string {
  return apiErrorMessage(err, fallback);
}

function sortTlds(rows: DomainPriceRow[]): DomainPriceRow[] {
  return [...rows].sort((a, b) => {
    const ai = POPULAR_ORDER.indexOf(a.tld);
    const bi = POPULAR_ORDER.indexOf(b.tld);
    if (ai !== -1 || bi !== -1) {
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    }
    return a.tld.localeCompare(b.tld);
  });
}

/** Best-effort TLD match for a full domain, longest suffix first. */
function tldForDomain(domain: string, rows: DomainPriceRow[]): DomainPriceRow | null {
  const lower = domain.toLowerCase();
  const sorted = [...rows].sort((a, b) => b.tld.length - a.tld.length);
  return sorted.find((row) => lower.endsWith(`.${row.tld}`)) ?? null;
}

interface DomainsClientProps {
  /** Price list fetched on the server, so the HTML carries prices before JS. */
  initialPrices?: DomainPriceList | null;
  /** Preselect an extension, e.g. "cm" on the /domains/cm landing page. */
  initialExt?: string;
  initialQuery?: string;
  heroEyebrow?: string;
  heroTitle?: string;
  heroSubtitle?: string;
  /** Server-rendered SEO content inserted above the features/CTA sections. */
  children?: ReactNode;
}

export default function DomainsClient({
  initialPrices = null,
  initialExt = "all",
  initialQuery = "",
  heroEyebrow = "Domain registration in Cameroon",
  heroTitle = "Buy a domain name in Cameroon",
  heroSubtitle = "Search live availability and prices in XAF across .cm, .com, .africa, .shop and more — then register or transfer and connect the domain to your Koraa storefront.",
  children,
}: DomainsClientProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"register" | "transfer">("register");
  const [query, setQuery] = useState(initialQuery);
  const [ext, setExt] = useState(initialExt);
  const [results, setResults] = useState<DomainAvailabilityRow[] | null>(null);
  const [searchedFor, setSearchedFor] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

  const [prices, setPrices] = useState<DomainPriceList | null>(initialPrices);
  const [pricesLoading, setPricesLoading] = useState(!initialPrices);
  const [pricesError, setPricesError] = useState("");

  const [cart, setCart] = useState<DomainCartItem[]>([]);
  const [notice, setNotice] = useState("");

  const [transferDomain, setTransferDomain] = useState("");
  const [transferAuthCode, setTransferAuthCode] = useState("");
  const [transferChecking, setTransferChecking] = useState(false);
  const [transferCheck, setTransferCheck] = useState<DomainTransferCheck | null>(null);
  const [transferError, setTransferError] = useState("");

  const heroRef = useRef<HTMLDivElement>(null);
  const searchId = useId();
  const extId = useId();
  const transferDomainId = useId();
  const transferAuthId = useId();

  const loadPrices = useCallback(() => {
    setPricesLoading(true);
    setPricesError("");
    domainApi
      .prices()
      .then((res) => setPrices(res.data))
      .catch((err) => {
        setPrices(null);
        setPricesError(
          apiError(err, "Domain prices are temporarily unavailable. Please try again shortly.")
        );
      })
      .finally(() => setPricesLoading(false));
  }, []);

  useEffect(() => {
    if (!initialPrices) {
      loadPrices();
      return;
    }
    // Revalidate quietly in the background: the server-provided table is
    // already in the HTML, so a transient failure must not replace it.
    let cancelled = false;
    domainApi
      .prices()
      .then((res) => {
        if (!cancelled && res.data?.tlds?.length) setPrices(res.data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initialPrices, loadPrices]);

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

  useEffect(() => {
    if (!heroRef.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        ".anim",
        { opacity: 0, y: 24 },
        { opacity: 1, y: 0, stagger: 0.09, duration: 0.6, ease: "power3.out" }
      );
    }, heroRef);
    return () => ctx.revert();
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  const priceRows = prices?.tlds?.filter((row) => !row.hidden) ?? [];
  const sortedRows = sortTlds(priceRows);
  const tldOptions = sortedRows.length
    ? sortedRows.map((row) => row.tld)
    : FALLBACK_TLDS;
  const chipTlds = tldOptions.slice(0, 7);
  const currency = prices?.currency || "XAF";

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const raw = query.trim();
    if (!raw) return;
    setSearching(true);
    setSearchError("");
    setResults(null);
    setSearchedFor(raw);
    try {
      const res = await domainApi.availability(
        raw,
        ext === "all" ? undefined : [ext]
      );
      setResults(res.data.results);
    } catch (err) {
      setSearchError(
        apiError(err, "We could not check availability right now. Please try again shortly.")
      );
    } finally {
      setSearching(false);
    }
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
    setNotice(`${row.domain} added to your cart.`);
  };

  const removeItem = (domain: string, kind: "register" | "transfer") => {
    removeDomainFromCart(domain, kind);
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
        apiError(err, "We could not check this transfer right now. Please try again shortly.")
      );
    } finally {
      setTransferChecking(false);
    }
  };

  const addTransfer = () => {
    if (!transferCheck?.transferable) return;
    const domain = transferCheck.domain;
    const row = tldForDomain(domain, sortedRows);
    stashTransferAuthCode(domain, transferAuthCode.trim());
    addDomainToCart({
      domain,
      kind: "transfer",
      price: row?.transfer_price ?? null,
      renew_price: row?.renew_price ?? null,
      currency: row?.currency ?? currency,
    });
    setNotice(`${domain} transfer added to your cart.`);
  };

  const goToCheckout = () => {
    if (!cart.length) return;
    const signedIn =
      typeof window !== "undefined" && !!localStorage.getItem("koraa_access");
    if (!signedIn) {
      markDomainCheckoutResume();
      router.push("/auth/login");
      return;
    }
    router.push("/dashboard/domains?checkout=1");
  };

  const cartTotal = cart.reduce((sum, item) => sum + (item.price ?? 0), 0);
  const cartHasUnknownPrice = cart.some((item) => item.price == null);

  return (
    <div className="dm">
      {/* ── Hero + search ── */}
      <section className="dm-hero" ref={heroRef}>
        <div className="lp-wrap">
          <div className="dm-hero__inner">
            <p className="lp-eyebrow anim">{heroEyebrow}</p>
            <h1 className="lp-display lp-h1 anim">{heroTitle}</h1>
            <p className="dm-hero__sub anim">{heroSubtitle}</p>

            <div className="anim" style={{ display: "flex", gap: 8, marginBottom: 16 }}>
              <button
                type="button"
                className="dm-chip"
                aria-pressed={mode === "register"}
                onClick={() => setMode("register")}
              >
                Register a new domain
              </button>
              <button
                type="button"
                className="dm-chip"
                aria-pressed={mode === "transfer"}
                onClick={() => setMode("transfer")}
              >
                Transfer a domain
              </button>
            </div>

            {mode === "register" ? (
              <>
                <form className="dm-search anim" onSubmit={handleSearch} role="search">
                  <label className="lp-sr-only" htmlFor={searchId}>
                    Domain name to search for
                  </label>
                  <label className="lp-sr-only" htmlFor={extId}>
                    Limit search to one extension
                  </label>

                  <span className="dm-search__icon" aria-hidden="true">
                    <HugeiconsIcon icon={Search01Icon} size={20} strokeWidth={2} />
                  </span>
                  <input
                    id={searchId}
                    className="dm-search__input"
                    name="domain"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="mybrand, mystore…"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <select
                    id={extId}
                    className="dm-search__ext"
                    value={ext}
                    onChange={(e) => setExt(e.target.value)}
                  >
                    <option value="all">All extensions</option>
                    {tldOptions.map((t) => (
                      <option key={t} value={t}>
                        .{t}
                      </option>
                    ))}
                  </select>
                  <button className="dm-search__submit" type="submit" disabled={searching}>
                    {searching ? "Searching…" : "Search"}
                  </button>
                </form>

                <div className="dm-chips anim">
                  {chipTlds.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className="dm-chip"
                      aria-pressed={ext === t}
                      onClick={() => setExt(ext === t ? "all" : t)}
                    >
                      .{t}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <form
                className="anim"
                onSubmit={handleTransferCheck}
                style={{
                  display: "grid",
                  gap: 12,
                  background: "var(--surface-900)",
                  border: "1px solid var(--border)",
                  borderRadius: "var(--radius-xl)",
                  padding: 20,
                  boxShadow: "var(--shadow-lg)",
                }}
              >
                <div>
                  <label htmlFor={transferDomainId} className="input-label">
                    Domain to transfer
                  </label>
                  <input
                    id={transferDomainId}
                    className="input"
                    value={transferDomain}
                    onChange={(e) => {
                      setTransferDomain(e.target.value);
                      setTransferCheck(null);
                    }}
                    placeholder="e.g. mybrand.com"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                <div>
                  <label htmlFor={transferAuthId} className="input-label">
                    Authorization (EPP) code
                  </label>
                  <input
                    id={transferAuthId}
                    className="input"
                    value={transferAuthCode}
                    onChange={(e) => setTransferAuthCode(e.target.value)}
                    placeholder="From your current registrar"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <p className="input-hint" style={{ marginTop: 6 }}>
                    Ask your current registrar for the transfer authorization code. The
                    domain should be unlocked and past any 60-day transfer lock.
                  </p>
                </div>
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                  <button
                    type="submit"
                    className="lp-btn lp-btn--primary"
                    disabled={transferChecking}
                  >
                    {transferChecking ? "Checking…" : "Check transfer"}
                  </button>
                </div>
                {transferError && (
                  <p
                    role="alert"
                    style={{ margin: 0, color: "var(--danger-text)", fontSize: 14 }}
                  >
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
                    }}
                  >
                    <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                      <HugeiconsIcon
                        icon={transferCheck.transferable ? Tick02Icon : AlertCircleIcon}
                        size={18}
                        style={{ flexShrink: 0, marginTop: 2 }}
                      />
                      <div style={{ flex: 1 }}>
                        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
                          {transferCheck.message}
                        </p>
                        {transferCheck.transferable && (
                          <button
                            type="button"
                            className="lp-btn lp-btn--primary"
                            style={{ marginTop: 12 }}
                            onClick={addTransfer}
                            disabled={inCart(transferCheck.domain, "transfer")}
                          >
                            {inCart(transferCheck.domain, "transfer")
                              ? "Transfer in cart"
                              : "Add transfer to cart"}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </form>
            )}
          </div>
        </div>
      </section>

      {/* ── Results + cart ── */}
      <section className="lp-section">
        <div className="lp-wrap">
          <div className="dm-body">
            {notice && (
              <div
                role="status"
                style={{
                  marginBottom: 20,
                  padding: "12px 16px",
                  borderRadius: 12,
                  border: "1px solid color-mix(in srgb, var(--success) 35%, var(--border))",
                  background: "color-mix(in srgb, var(--success) 8%, var(--surface-900))",
                  fontSize: 14,
                }}
              >
                {notice}
              </div>
            )}

            {searching && (
              <div className="dm-state" role="status">
                <div className="dm-spinner" aria-hidden="true" />
                <p>Checking availability…</p>
              </div>
            )}

            {!searching && searchError && (
              <div
                role="alert"
                style={{
                  marginBottom: 24,
                  padding: "16px 18px",
                  borderRadius: 12,
                  border: "1px solid color-mix(in srgb, var(--danger) 35%, var(--border))",
                  background: "color-mix(in srgb, var(--danger) 8%, var(--surface-900))",
                  display: "flex",
                  gap: 10,
                  alignItems: "flex-start",
                  fontSize: 14,
                  lineHeight: 1.5,
                }}
              >
                <HugeiconsIcon icon={AlertCircleIcon} size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{searchError}</span>
              </div>
            )}

            {!searching && results && results.length > 0 && (
              <div>
                <div className="dm-results__head">
                  <h2 className="lp-display lp-h2">
                    Results for <span className="dm-results__q">{searchedFor}</span>
                  </h2>
                  {cart.length > 0 && (
                    <button
                      type="button"
                      className="lp-btn lp-btn--primary"
                      onClick={goToCheckout}
                    >
                      <HugeiconsIcon
                        icon={ShoppingCart01Icon}
                        size={16}
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                      Checkout ({cart.length})
                    </button>
                  )}
                </div>

                <div className="dm-rows">
                  {results.map((r) => {
                    const added = inCart(r.domain, "register");
                    return (
                      <div
                        key={r.domain}
                        className={`dm-row${r.available ? "" : " dm-row--taken"}`}
                      >
                        <div className="dm-row__id">
                          <span className="dm-row__mark" aria-hidden="true">
                            {r.available ? (
                              <HugeiconsIcon icon={Tick02Icon} size={16} strokeWidth={2} />
                            ) : (
                              <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
                            )}
                          </span>
                          <div>
                            <div className="dm-row__name">{r.domain}</div>
                            <div
                              className={`dm-row__status dm-row__status--${
                                r.available ? "free" : "taken"
                              }`}
                            >
                              {r.available ? "Available" : "Taken"}
                              {r.available && r.renew_price != null && (
                                <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>
                                  {" "}
                                  · renews at {fmt(r.renew_price, r.currency)}
                                  /yr
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="dm-row__end">
                          {r.available ? (
                            <>
                              <div className="dm-row__price">
                                {fmt(r.register_price ?? r.price, r.currency)}{" "}
                                <span className="dm-row__unit">/yr</span>
                              </div>
                              {added ? (
                                <button
                                  type="button"
                                  className="lp-btn lp-btn--ghost"
                                  onClick={() => removeItem(r.domain, "register")}
                                >
                                  Remove
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="lp-btn lp-btn--primary"
                                  onClick={() => addRegister(r)}
                                >
                                  Add to cart
                                </button>
                              )}
                            </>
                          ) : (
                            <button
                              type="button"
                              className="lp-btn lp-btn--ghost"
                              onClick={() => {
                                setMode("transfer");
                                setTransferDomain(r.domain);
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

            {!searching && !results && !searchError && (
              <div className="dm-state">
                <HugeiconsIcon
                  icon={GlobalIcon}
                  size={40}
                  strokeWidth={1.5}
                  className="dm-state__icon"
                  aria-hidden="true"
                />
                <h3 className="lp-display lp-h3">Search for your domain above</h3>
                <p>
                  Type any name and we&apos;ll check live availability and pricing across
                  every extension we sell.
                </p>
              </div>
            )}

            {/* Cart */}
            {cart.length > 0 && (
              <div
                style={{
                  marginTop: 32,
                  padding: 22,
                  borderRadius: "var(--radius-xl)",
                  border: "1px solid var(--border)",
                  background: "var(--surface-900)",
                }}
              >
                <div className="dm-results__head" style={{ marginBottom: 16 }}>
                  <h2 className="lp-display lp-h3" style={{ margin: 0 }}>
                    Your cart
                  </h2>
                  <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
                    Final price is confirmed at checkout
                  </span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {cart.map((item) => (
                    <div
                      key={`${item.kind}-${item.domain}`}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                        padding: "12px 14px",
                        borderRadius: 12,
                        border: "1px solid var(--border)",
                        background: "var(--surface-850)",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>
                          {item.domain}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                          {item.kind === "transfer" ? "Transfer" : "Registration"}
                          {item.price != null
                            ? ` · ${fmt(item.price, item.currency || currency)}/yr`
                            : ""}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="lp-btn lp-btn--ghost lp-btn--sm"
                        onClick={() => removeItem(item.domain, item.kind)}
                        aria-label={`Remove ${item.domain} from cart`}
                      >
                        <HugeiconsIcon icon={Delete02Icon} size={15} />
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 16,
                    flexWrap: "wrap",
                    marginTop: 18,
                    paddingTop: 18,
                    borderTop: "1px solid var(--border)",
                  }}
                >
                  <div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600 }}>
                      Estimated first-year total
                    </div>
                    <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>
                      {cartHasUnknownPrice
                        ? "Calculated at checkout"
                        : fmt(cartTotal, currency)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="lp-btn lp-btn--primary lp-btn--lg"
                    onClick={goToCheckout}
                  >
                    Proceed to checkout
                    <HugeiconsIcon icon={ArrowUpRight01Icon} size={17} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ── Live extension prices ── */}
      <section className="lp-section lp-section--tight">
        <div className="lp-wrap">
          <div className="dm-body">
            <div className="dm-sec-head">
              <HugeiconsIcon icon={GlobalIcon} size={18} strokeWidth={2} aria-hidden="true" />
              <h2 className="lp-display lp-h3">Live extension prices</h2>
              {prices?.stale && (
                <span className="lp-tag" style={{ marginLeft: "auto" }}>
                  Cached prices
                </span>
              )}
            </div>

            {pricesLoading && (
              <div className="dm-state" role="status">
                <div className="dm-spinner" aria-hidden="true" />
                <p>Loading live prices…</p>
              </div>
            )}

            {!pricesLoading && pricesError && (
              <div
                role="alert"
                style={{
                  padding: 20,
                  borderRadius: 12,
                  border: "1px solid color-mix(in srgb, var(--warning) 35%, var(--border))",
                  background: "color-mix(in srgb, var(--warning) 8%, var(--surface-900))",
                  display: "flex",
                  gap: 12,
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                }}
              >
                <span style={{ fontSize: 14 }}>{pricesError}</span>
                <button
                  type="button"
                  className="lp-btn lp-btn--ghost lp-btn--sm"
                  onClick={loadPrices}
                >
                  <HugeiconsIcon icon={Refresh01Icon} size={15} />
                  Retry
                </button>
              </div>
            )}

            {!pricesLoading && !pricesError && sortedRows.length > 0 && (
              <div className="dm-premium">
                {sortedRows.map((row) => (
                  <div className="dm-prem" key={row.tld}>
                    <div>
                      <div className="dm-prem__name">.{row.tld}</div>
                      <div style={{ fontSize: 13, color: "var(--text-muted)" }}>
                        Renew {fmt(row.renew_price, row.currency)}/yr
                        {" · "}
                        Transfer {fmt(row.transfer_price, row.currency)}
                      </div>
                    </div>
                    <div className="dm-prem__end">
                      <div className="dm-prem__price">
                        {fmt(row.register_price, row.currency)}
                        <span className="dm-row__unit">/yr</span>
                      </div>
                      <button
                        type="button"
                        className="lp-btn lp-btn--ghost lp-btn--sm"
                        onClick={() => {
                          setMode("register");
                          setExt(row.tld);
                          const input = document.getElementById(searchId) as HTMLInputElement | null;
                          input?.focus();
                        }}
                      >
                        Search .{row.tld}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {!pricesLoading && !pricesError && sortedRows.length === 0 && (
              <div className="dm-state">
                <p>No extensions are available for sale right now.</p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ── Page-specific SEO content ── */}
      {children}

      {/* ── What comes with every domain ── */}
      <section className="lp-section dm-features">
        <div className="lp-wrap">
          <h2 className="lp-display lp-h2 lp-center">
            Everything you need with every domain
          </h2>
          <div className="dm-feature-grid">
            {FEATURES.map((f) => (
              <div className="dm-feature" key={f.title}>
                <span className="dm-feature__icon" aria-hidden="true">
                  <HugeiconsIcon icon={f.icon} size={20} strokeWidth={2} />
                </span>
                <h3 className="lp-display lp-h3">{f.title}</h3>
                <p className="lp-body">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA ── */}
      <section className="lp-section lp-center">
        <div className="lp-wrap">
          <h2 className="lp-display lp-h2">Ready to launch your store?</h2>
          <p className="lp-lede">
            Pair your new domain with a Koraa storefront and go live today.
          </p>
          <Link href="/auth/register" className="lp-btn lp-btn--primary lp-btn--lg">
            Get started free
            <HugeiconsIcon icon={ArrowUpRight01Icon} size={18} strokeWidth={2} aria-hidden="true" />
          </Link>
        </div>
      </section>
    </div>
  );
}
