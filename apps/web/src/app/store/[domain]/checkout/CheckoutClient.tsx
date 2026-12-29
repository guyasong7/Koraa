"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useCartStore } from "@/stores/cart";
import {
  publicStorefrontApi,
  shopperAccountApi,
  shopperTokens,
  type CreatedOrder,
  type OrderStatus,
  type ShopperAccount,
} from "@/lib/api";
import { apiErrorMessage, parseApiError } from "@/lib/apiErrors";
import { trackEvent } from "@/lib/analytics";
import { STOREFRONT_DEFAULTS } from "@/components/storefront/theme";
import { FloatingWhatsApp } from "@/components/storefront/FloatingWhatsApp";
import { formatPrice } from "@/components/storefront/shared";
import { fontStack } from "@/components/storefront/fonts";
import {
  isPlausibleEmail,
  isPlausibleMsisdn,
  inferMedium,
  mediumLabel,
  normaliseMsisdn,
} from "@/lib/momo";
import type { PaymentMedium } from "@/lib/api";
import { toast } from "@/lib/toast";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  SquareLock02Icon,
  ArrowRight01Icon,
  Package01Icon,
  ArrowLeft02Icon,
  ShoppingBag03Icon,
  Tick02Icon,
  Loading03Icon,
  Alert02Icon,
  Clock01Icon,
  AlertCircleIcon,
  MinusSignIcon,
  PlusSignIcon,
  Delete02Icon,
  UserCircleIcon,
} from "@hugeicons/core-free-icons";

type StoreTheme = {
  name: string;
  currency: string;
  primary_color: string;
  accent_color: string;
  background_color: string;
  text_color: string;
  secondary_color: string;
  font: string;
  heading_font?: string;
  button_style: string;
  momo_phone: string | null;
  merchant_email: string | null;
  whatsapp: string | null;
};

/**
 * Where the shopper is in paying.
 *
 * The two-step shape is deliberate. `form` → `review` creates the order without
 * charging anything, so the shopper is shown the **server's** price before they
 * approve a payment.
 *
 * `redirecting` means we got a Fapshi hosted link and are sending the shopper
 * there. `returning` means the shopper just came back from Fapshi and we are
 * checking the order status.
 */
type PayState =
  | { kind: "form" }
  | { kind: "creating" }
  | { kind: "review"; order: CreatedOrder }
  | { kind: "charging"; order: CreatedOrder }
  | { kind: "redirecting"; order: CreatedOrder; link: string }
  | { kind: "polling"; order: CreatedOrder; reference: string }
  | { kind: "returning"; orderId: string }
  | { kind: "paid"; order: CreatedOrder; status: OrderStatus }
  | { kind: "failed"; order: CreatedOrder; reason: string }
  | { kind: "unknown"; order: CreatedOrder; reference: string };

const DELIVERY_FEE = 1000;
const POLL_INTERVAL = 4000;
const POLL_TIMEOUT = 120000;

const REQUIRED_TEXT = "This field is required.";

export default function CheckoutClient({ domain }: { domain: string }) {
  const { items, getCartTotal, clearCart, updateQuantity, removeItem } = useCartStore();
  const [mounted, setMounted] = useState(false);
  const [theme, setTheme] = useState<StoreTheme | null>(null);
  const [shopBlocked, setShopBlocked] = useState<"locked" | "missing" | null>(null);
  const [shopper, setShopper] = useState<ShopperAccount | null>(null);

  const [formData, setFormData] = useState({
    customer_email: "",
    customer_phone: "",
    firstName: "",
    lastName: "",
    shipping_address: "",
    city: "",
    postal_code: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [state, setState] = useState<PayState>({ kind: "form" });

  const [discountCode, setDiscountCode] = useState("");
  const [orderNotes, setOrderNotes] = useState("");

  const [momoPhone, setMomoPhone] = useState("");
  const [momoMedium, setMomoMedium] = useState<PaymentMedium | null>(null);
  const [momoOverride, setMomoOverride] = useState(false);
  const [momoError, setMomoError] = useState("");

  const measured = useRef(false);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Handle return from Fapshi hosted checkout ─────────────────────────────

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const orderId = params.get("orderId");
    if (orderId) {
      setState({ kind: "returning", orderId });
      publicStorefrontApi.getOrderStatus(orderId).then((res) => {
        const s = res.data;
        const stub: CreatedOrder = {
          id: s.id, total_amount: s.total_amount, payment_status: s.payment_status,
          delivery_fee: "0", discount_code: "", discount_amount: "0",
          items: [], created_at: "",
        };
        if (s.payment_status === "paid") {
          clearCart();
          setState({ kind: "paid", order: stub, status: s });
        } else if (s.settled && s.payment_status === "failed") {
          setState({
            kind: "failed",
            order: stub,
            reason: "The payment was not completed. Nothing has been charged — you can try again.",
          });
        } else {
          setState({ kind: "unknown", order: stub, reference: s.reference || "" });
        }
      }).catch(() => {
        const stub: CreatedOrder = {
          id: orderId, total_amount: "0", payment_status: "pending",
          delivery_fee: "0", discount_code: "", discount_amount: "0",
          items: [], created_at: "",
        };
        setState({ kind: "unknown", order: stub, reference: "" });
      });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setMounted(true);
    publicStorefrontApi.getStorefront(domain).then((res: any) => {
      const data = res.data;

      if (data?.locked) {
        setShopBlocked("locked");
        return;
      }

      const slug = data?.store?.slug;
      if (slug && !measured.current) {
        measured.current = true;
        if (useCartStore.getState().items.length > 0) {
          trackEvent({
            slug,
            banner: String(data?.settings?.cookie_banner ?? "off"),
            kind: "checkout_start",
          });
        }
      }

      if (data?.store && data?.config) {
        setTheme({
          name: data.store.name,
          currency: data.store.currency || "XAF",
          primary_color: data.config.primary_color || STOREFRONT_DEFAULTS.primary,
          accent_color: data.config.accent_color || STOREFRONT_DEFAULTS.accent,
          background_color: data.config.background_color || STOREFRONT_DEFAULTS.background,
          text_color: data.config.text_color || STOREFRONT_DEFAULTS.text,
          secondary_color: data.config.secondary_color || STOREFRONT_DEFAULTS.secondary,
          font: data.config.font || STOREFRONT_DEFAULTS.font,
          heading_font: data.config.heading_font || data.config.font || "Outfit",
          button_style: data.config.button_style || "rounded",
          momo_phone: data.store.momo_phone || null,
          merchant_email: data.store.merchant_email || null,
          whatsapp: data.store.whatsapp || null,
        });
      }
    }).catch((err) => {
      if (err.response?.status === 404) {
        setShopBlocked("missing");
      }
    });
  }, [domain]);

  // Prefill from a signed-in shopper account. Guest checkout stays the
  // default: without a shopper session this never fires, and fields the
  // shopper has already typed are left alone.
  useEffect(() => {
    if (!shopperTokens.hasSession()) return;
    let cancelled = false;
    shopperAccountApi
      .me(domain)
      .then((res) => {
        if (cancelled) return;
        const account = res.data;
        setShopper(account);
        const parts = (account.full_name || "").trim().split(/\s+/).filter(Boolean);
        const first = parts[0] || "";
        const last = parts.slice(1).join(" ");
        setFormData((prev) => ({
          ...prev,
          customer_email: prev.customer_email || account.email || "",
          customer_phone: prev.customer_phone || account.phone || "",
          firstName: prev.firstName || first,
          lastName: prev.lastName || last,
          city: prev.city || account.city || "",
        }));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status === 401 || status === 403) {
          shopperTokens.clear();
          setShopper(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [domain]);

  const currency = theme?.currency || "XAF";
  const money = (value: string | number) => formatPrice({ currency }, value);
  const normalizeEmail = (value: string) => value.trim().toLowerCase();
  const shopperMatchesEmail = Boolean(
    shopper && normalizeEmail(shopper.email) === normalizeEmail(formData.customer_email),
  );
  const accountLink = `/account?next=/checkout${
    formData.customer_email.trim()
      ? `&email=${encodeURIComponent(formData.customer_email.trim())}`
      : ""
  }`;

  // ── Form ───────────────────────────────────────────────────────────────────

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => (prev[name] ? { ...prev, [name]: "" } : prev));
  };

  const validateDetails = () => {
    const found: Record<string, string> = {};
    if (!formData.firstName.trim()) found.firstName = REQUIRED_TEXT;
    if (!formData.lastName.trim()) found.lastName = REQUIRED_TEXT;
    if (!formData.shipping_address.trim()) found.shipping_address = REQUIRED_TEXT;
    if (!formData.city.trim()) found.city = REQUIRED_TEXT;
    if (!formData.customer_email.trim()) found.customer_email = REQUIRED_TEXT;
    else if (!isPlausibleEmail(formData.customer_email)) {
      found.customer_email = "That does not look like an email address.";
    }
    setErrors(found);
    return Object.keys(found).length === 0;
  };

  const submitDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) {
      toast.error("Your cart is empty.");
      return;
    }
    if (!validateDetails()) return;

    setState({ kind: "creating" });
    const payload = {
      customer_name: `${formData.firstName} ${formData.lastName}`.trim(),
      customer_email: formData.customer_email.trim(),
      customer_phone: formData.customer_phone.trim(),
      shipping_address: formData.shipping_address.trim(),
      city: formData.city.trim(),
      postal_code: formData.postal_code.trim(),
      items: items.map((i) => ({ product_id: i.product.id, quantity: i.quantity })),
      ...(discountCode.trim() ? { discount_code: discountCode.trim() } : {}),
      ...(orderNotes.trim() ? { notes: orderNotes.trim() } : {}),
    };
    try {
      let res;
      if (shopperMatchesEmail) {
        try {
          // The shopper client attaches the shopper's token, so the backend
          // links this order to their account. A rejected token (expired
          // session that could not refresh) falls back to guest checkout —
          // authentication runs before the order is created, so there is no
          // risk of placing the order twice.
          res = await shopperAccountApi.checkout(domain, payload);
        } catch (err: unknown) {
          const status = (err as { response?: { status?: number } })?.response?.status;
          if (status !== 401 && status !== 403) throw err;
          shopperTokens.clear();
          setShopper(null);
          res = await publicStorefrontApi.checkout(domain, payload);
        }
      } else {
        res = await publicStorefrontApi.checkout(domain, payload);
      }
      setState({ kind: "review", order: res.data });
    } catch (err: unknown) {
      const parsed = parseApiError(
        err,
        "We could not start your order. Please try again."
      );
      const detail =
        parsed.fieldErrors.discount_code || parsed.message;
      toast.error(detail);
      if (parsed.fieldErrors.discount_code || /discount/i.test(detail)) {
        setDiscountCode("");
      }
      setState({ kind: "form" });
    }
  };

  // ── Polling ──────────────────────────────────────────────────────────────

  const stopPolling = () => {
    if (pollRef.current) {
      clearTimeout(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => stopPolling, []);

  const startPolling = (order: CreatedOrder, reference: string) => {
    setState({ kind: "polling", order, reference });
    const started = Date.now();

    const tick = async () => {
      if (Date.now() - started > POLL_TIMEOUT) {
        setState({ kind: "unknown", order, reference });
        return;
      }
      try {
        const res = await publicStorefrontApi.getOrderStatus(order.id);
        const s = res.data;
        if (s.settled && s.payment_status === "paid") {
          clearCart();
          setState({ kind: "paid", order, status: s });
          return;
        }
        if (s.settled) {
          setState({
            kind: "failed",
            order,
            reason: "The payment was not completed. Nothing has been charged — you can try again.",
          });
          return;
        }
      } catch {
        // Transient — keep polling.
      }
      pollRef.current = setTimeout(tick, POLL_INTERVAL);
    };

    pollRef.current = setTimeout(tick, POLL_INTERVAL);
  };

  // ── Charge ──────────────────────────────────────────────────────────────

  const chargeOrder = async (order: CreatedOrder) => {
    setState({ kind: "charging", order });

    try {
      const res = await publicStorefrontApi.chargeOrder(order.id, {});

      if (res.data.payment_link) {
        setState({ kind: "redirecting", order, link: res.data.payment_link });
        window.location.href = res.data.payment_link;
        return;
      }

      if (!res.data.charge_accepted) {
        setState({ kind: "unknown", order, reference: res.data.reference || "" });
        return;
      }

      setState({ kind: "unknown", order, reference: res.data.reference || "" });
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;

      if (status === 409) {
        try {
          const live = (await publicStorefrontApi.getOrderStatus(order.id)).data;
          if (live.settled && live.payment_status === "paid") {
            clearCart();
            setState({ kind: "paid", order, status: live });
            return;
          }
          if (live.settled) {
            setState({
              kind: "failed",
              order,
              reason: apiErrorMessage(
                err,
                "That payment did not complete. Nothing has been charged."
              ),
            });
            return;
          }
          toast.error(
            apiErrorMessage(err, "A payment for this order is already in progress.")
          );
          setState({ kind: "review", order });
          return;
        } catch {
          toast.error(
            apiErrorMessage(
              err,
              "There is already a payment in progress for this order."
            )
          );
          setState({ kind: "review", order });
          return;
        }
      }

      if (status === 503) {
        toast.error(
          apiErrorMessage(
            err,
            "We cannot reach the payment provider. Please try again in a moment."
          )
        );
        setState({ kind: "review", order });
        return;
      }

      const message = apiErrorMessage(
        err,
        "That payment was refused. Please try again."
      );
      toast.error(message);
      setState({ kind: "failed", order, reason: message });
    }
  };

  if (!mounted) return null;

  const primary = theme?.primary_color || STOREFRONT_DEFAULTS.primary;
  const accent = theme?.accent_color || STOREFRONT_DEFAULTS.accent;
  const bg = theme?.background_color || STOREFRONT_DEFAULTS.background;
  const textColor = theme?.text_color || STOREFRONT_DEFAULTS.text;
  const secondaryBg = theme?.secondary_color || STOREFRONT_DEFAULTS.secondary;
  const font = fontStack(theme?.font || STOREFRONT_DEFAULTS.font, "Inter");
  const headingFont = fontStack(theme?.heading_font || theme?.font, "Outfit");
  const radius = theme?.button_style === "square" ? "0px" : theme?.button_style === "pill" ? "9999px" : "10px";

  const cartEstimate = getCartTotal();

  const order = "order" in state ? state.order : null;
  const serverTotal = order ? parseFloat(order.total_amount) : null;
  const priceDiffers =
    serverTotal !== null && Math.abs(serverTotal - cartEstimate) >= 1;

  const cssVars = {
    "--sf-primary": primary,
    "--sf-accent": accent,
    "--sf-bg": bg,
    "--sf-text": textColor,
    "--sf-secondary": secondaryBg,
    "--sf-font": font,
    "--sf-heading-font": headingFont,
    "--sf-r": radius,
  } as React.CSSProperties;

  const shellStyle: React.CSSProperties = {
    ...cssVars,
    minHeight: "100vh",
    background: bg,
    fontFamily: `${font}, sans-serif`,
    color: textColor,
  };

  const styles = (
    <style>{`
      * { box-sizing: border-box; margin: 0; padding: 0; }
      @keyframes co-spin { to { transform: rotate(360deg); } }
      .co-spin { animation: co-spin 0.9s linear infinite; }
      @keyframes co-pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.45; } }
      .co-pulse { animation: co-pulse 1.6s ease-in-out infinite; }
      .co-nav { position: sticky; top: 0; z-index: 100; background: ${bg}; border-bottom: 1px solid rgba(0,0,0,0.06); }
      .co-nav-i { max-width: 600px; margin: 0 auto; padding: 0 20px; height: 56px; display: flex; align-items: center; gap: 14px; }
      .co-nav-back { display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 50%; border: none; background: ${secondaryBg}; color: ${textColor}; cursor: pointer; flex-shrink: 0; transition: background 0.15s; }
      .co-nav-back:hover { background: rgba(0,0,0,0.08); }
      .co-nav-title { font-size: 20px; font-weight: 800; color: ${textColor}; }
      .co-nav-account { margin-left: auto; display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 50%; color: ${textColor}; text-decoration: none; transition: background 0.15s; }
      .co-nav-account:hover { background: rgba(0,0,0,0.06); }
      .co-account { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; padding: 12px 14px; border-radius: 12px; background: ${secondaryBg}; border: 1px solid rgba(0,0,0,0.06); font-size: 13px; line-height: 1.5; margin-bottom: 18px; }
      .co-account > svg { flex-shrink: 0; color: ${primary}; }
      .co-account-text { flex: 1 1 220px; min-width: 0; overflow-wrap: anywhere; }
      .co-account-link { color: ${primary}; font-weight: 700; text-decoration: none; white-space: nowrap; }
      .co-account-link:hover { text-decoration: underline; }
      .co-account-btn { border: none; background: transparent; padding: 0; color: ${primary}; font: inherit; font-weight: 700; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; white-space: nowrap; }
      .co-body { max-width: 600px; margin: 0 auto; padding: 24px 20px; display: flex; flex-direction: column; gap: 20px; }
      .co-breadcrumb { display: flex; align-items: center; gap: 8px; font-size: 13px; margin-bottom: 8px; opacity: 0.6; }
      .co-breadcrumb span.active { opacity: 1; font-weight: 600; color: ${primary}; }
      .co-section { background: ${secondaryBg}; border: 1px solid rgba(0,0,0,0.07); border-radius: 16px; padding: 24px; margin-bottom: 0; }
      .co-section-title { font-size: 15px; font-weight: 700; margin-bottom: 20px; display: flex; align-items: center; gap: 10px; }
      .co-step { width: 26px; height: 26px; border-radius: 50%; background: ${primary}; color: #fff; font-size: 12px; font-weight: 700; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
      .co-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
      .co-full { grid-column: 1 / -1; }
      @media (max-width: 500px) { .co-grid { grid-template-columns: 1fr; } }
      .co-label { display: block; font-size: 12px; font-weight: 600; margin-bottom: 6px; opacity: 0.7; text-transform: uppercase; letter-spacing: 0.04em; }
      .co-input { width: 100%; padding: 11px 14px; border: 1.5px solid rgba(0,0,0,0.12); border-radius: var(--sf-r, 10px); font-family: inherit; font-size: 14px; background: ${bg}; color: ${textColor}; outline: none; transition: border-color 0.15s; }
      .co-input:focus { border-color: ${primary}; }
      .co-input.invalid { border-color: #dc2626; }
      .co-err { display: block; font-size: 12px; color: #dc2626; margin-top: 5px; font-weight: 500; }
      .co-hint { display: block; font-size: 12px; opacity: 0.55; margin-top: 5px; }
      .co-btn { width: 100%; padding: 16px; background: ${primary}; color: #fff; border: none; border-radius: ${radius}; font-family: inherit; font-size: 16px; font-weight: 700; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; transition: filter 0.2s, transform 0.15s; margin-top: 12px; }
      .co-btn:hover:not(:disabled) { filter: brightness(1.08); transform: translateY(-1px); }
      .co-btn:disabled { opacity: 0.6; cursor: not-allowed; transform: none; }
      .co-btn-ghost { background: transparent; color: ${textColor}; border: 1px solid rgba(0,0,0,0.2); }
      .co-summary { background: transparent; border: none; border-radius: 0; padding: 0; }
      .co-summary-title { font-size: 14px; font-weight: 700; margin-bottom: 16px; padding-bottom: 0; border-bottom: none; opacity: 0.5; text-transform: uppercase; letter-spacing: 0.04em; }
      .co-item { display: flex; gap: 14px; padding: 16px; background: ${secondaryBg}; border: 1px solid rgba(0,0,0,0.06); border-radius: 16px; margin-bottom: 12px; align-items: center; }
      .co-item-img { width: 64px; height: 64px; border-radius: 12px; overflow: hidden; background: rgba(0,0,0,0.04); flex-shrink: 0; display: flex; align-items: center; justify-content: center; }
      .co-item-info { flex: 1; min-width: 0; }
      .co-item-name { font-size: 14px; font-weight: 600; line-height: 1.35; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .co-item-price { font-size: 15px; font-weight: 700; margin-top: 2px; color: ${primary}; }
      .co-item-controls { display: flex; align-items: center; gap: 10px; margin-top: 8px; }
      .co-qty { display: inline-flex; align-items: center; gap: 0; border-radius: 9999px; background: ${bg}; border: 1px solid rgba(0,0,0,0.1); overflow: hidden; }
      .co-qty button { display: flex; align-items: center; justify-content: center; width: 32px; height: 32px; border: none; background: transparent; color: ${textColor}; cursor: pointer; font-size: 14px; transition: background 0.15s; }
      .co-qty button:hover:not(:disabled) { background: rgba(0,0,0,0.06); }
      .co-qty button:disabled { opacity: 0.3; cursor: not-allowed; }
      .co-qty span { min-width: 28px; text-align: center; font-size: 14px; font-weight: 600; }
      .co-rm { display: flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 50%; border: 1px solid rgba(0,0,0,0.1); background: transparent; color: ${textColor}; opacity: 0.5; cursor: pointer; transition: opacity 0.15s, background 0.15s; }
      .co-rm:hover { opacity: 1; background: rgba(220,38,38,0.08); color: #dc2626; }
      .co-divider { border: none; border-top: 1px dashed rgba(0,0,0,0.1); margin: 16px 0; }
      .co-row { display: flex; justify-content: space-between; align-items: center; font-size: 14px; margin-bottom: 10px; }
      .co-row span:first-child { opacity: 0.6; }
      .co-total { display: flex; justify-content: space-between; align-items: center; font-size: 20px; font-weight: 800; margin-top: 12px; padding-top: 14px; border-top: 1px solid rgba(0,0,0,0.1); }
      .co-total-amount { color: ${primary}; }
      .co-back { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; font-weight: 500; color: ${textColor}; opacity: 0.6; text-decoration: none; margin-bottom: 16px; transition: opacity 0.15s; }
      .co-back:hover { opacity: 1; }
      .co-trust { display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 12px; opacity: 0.45; margin-top: 12px; }
      .co-notice { display: flex; gap: 12px; padding: 16px; border-radius: 12px; font-size: 13.5px; line-height: 1.6; margin-bottom: 0; }
      .co-notice svg { flex-shrink: 0; margin-top: 2px; }
      .co-outcome { max-width: 520px; margin: 0 auto; padding: 56px 24px; text-align: center; }
      .co-outcome-ring { width: 72px; height: 72px; border-radius: 50%; display: flex; align-items: center; justify-content: center; margin: 0 auto 24px; }
      .co-outcome h1 { font-size: 26px; font-weight: 800; margin-bottom: 12px; }
      .co-outcome p { opacity: 0.7; line-height: 1.65; margin-bottom: 16px; }
      .co-ref { display: inline-block; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; padding: 7px 12px; border-radius: 6px; background: rgba(0,0,0,0.06); margin-bottom: 28px; }

      @media (max-width: 600px) {
        .co-body { padding: 16px; }
        .co-nav-i { padding: 0 16px; }
        .co-section { padding: 20px; }
        .co-outcome { padding: 40px 16px; }
        .co-item { padding: 12px; }
        .co-item-img { width: 56px; height: 56px; }
        .co-total { font-size: 18px; }
        .co-btn { padding: 14px; font-size: 15px; }
      }
    `}</style>
  );

  // ── Whole-page outcomes ────────────────────────────────────────────────────

  const whatsappButton = (
    <FloatingWhatsApp
      phone={theme?.whatsapp}
      message={theme ? `Hello ${theme.name}, I need help with my order.` : undefined}
    />
  );

  if (shopBlocked && state.kind === "form") {
    return (
      <div style={{ ...shellStyle, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {styles}
        <div className="co-outcome">
          <div className="co-outcome-ring" style={{ background: "rgba(0,0,0,0.06)" }}>
            <HugeiconsIcon icon={SquareLock02Icon} size={30} style={{ opacity: 0.5 }} />
          </div>
          <h1>Checkout is closed</h1>
          <p>
            {shopBlocked === "locked"
              ? "This shop is not open to orders right now. Your cart is saved — please try again later."
              : "We could not find a shop at this address, so there is nothing to check out. Your cart is saved."}
          </p>
          <Link href="/" className="co-btn" style={{ textDecoration: "none", maxWidth: 240, margin: "0 auto" }}>
            Back to the shop
          </Link>
        </div>
        {whatsappButton}
      </div>
    );
  }

  if (state.kind === "returning") {
    return (
      <div style={{ ...shellStyle, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {styles}
        <div className="co-outcome">
          <div className="co-outcome-ring co-pulse" style={{ background: `${primary}20` }}>
            <HugeiconsIcon icon={Loading03Icon} size={30} color={primary} className="co-spin" />
          </div>
          <h1>Checking your payment</h1>
          <p>One moment — we are confirming your payment with the provider.</p>
        </div>
        {whatsappButton}
      </div>
    );
  }

  if (state.kind === "paid") {
    return (
      <div style={{ ...shellStyle, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {styles}
        <div className="co-outcome">
          <div className="co-outcome-ring" style={{ background: `${primary}20` }}>
            <HugeiconsIcon icon={Tick02Icon} size={32} color={primary} />
          </div>
          <h1>Payment received</h1>
          <p>
            Thank you — we have your payment of <strong>{money(state.order.total_amount)}</strong>. A
            confirmation is on its way to {formData.customer_email || "your email"}.
          </p>
          {state.status.reference && <div className="co-ref">{state.status.reference}</div>}
          <Link href="/" className="co-btn" style={{ textDecoration: "none", maxWidth: 260, margin: "0 auto" }}>
            Continue shopping
          </Link>
          <div style={{ marginTop: 16 }}>
            <Link
              href={
                shopperMatchesEmail
                  ? "/account"
                  : `/account?email=${encodeURIComponent(formData.customer_email.trim())}`
              }
              style={{ color: primary, fontSize: 13.5, fontWeight: 700, textDecoration: "underline", textUnderlineOffset: 3 }}
            >
              {shopperMatchesEmail ? "View your orders" : "Track your orders"}
            </Link>
          </div>
        </div>
        {whatsappButton}
      </div>
    );
  }

  if (state.kind === "unknown") {
    return (
      <div style={{ ...shellStyle, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {styles}
        <div className="co-outcome">
          <div className="co-outcome-ring" style={{ background: "rgba(217,119,6,0.15)" }}>
            <HugeiconsIcon icon={Clock01Icon} size={30} color="#d97706" />
          </div>
          <h1>Still waiting on your provider</h1>
          <p>
            We haven&apos;t had confirmation from your mobile money provider yet.{" "}
            <strong>If you approved the payment on your phone, your money is safe</strong> — the
            order completes on its own and your receipt goes to {formData.customer_email || "your email"}.
          </p>
          <p style={{ fontWeight: 600, opacity: 0.85 }}>Please don&apos;t pay again.</p>
          {state.reference && <div className="co-ref">{state.reference}</div>}
          <p style={{ fontSize: 13, opacity: 0.6 }}>
            Quote that reference if you need to contact {theme?.name || "the shop"} about this order.
          </p>
          <Link href="/" className="co-btn co-btn-ghost" style={{ textDecoration: "none", maxWidth: 260, margin: "20px auto 0" }}>
            Back to the shop
          </Link>
          <div style={{ marginTop: 14 }}>
            <Link
              href={
                shopperMatchesEmail
                  ? "/account"
                  : `/account?email=${encodeURIComponent(formData.customer_email.trim())}`
              }
              style={{ color: primary, fontSize: 13.5, fontWeight: 700, textDecoration: "underline", textUnderlineOffset: 3 }}
            >
              {shopperMatchesEmail ? "Track this order in your account" : "Track this order"}
            </Link>
          </div>
        </div>
        {whatsappButton}
      </div>
    );
  }

  if (state.kind === "polling") {
    return (
      <div style={{ ...shellStyle, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {styles}
        <div className="co-outcome">
          <div className="co-outcome-ring co-pulse" style={{ background: `${primary}20` }}>
            <HugeiconsIcon icon={Loading03Icon} size={30} color={primary} className="co-spin" />
          </div>
          <h1>Approve on your phone</h1>
          <p>
            We sent a payment prompt of <strong>{money(state.order.total_amount)}</strong> to your
            mobile money account. Open the notification on your handset and enter your PIN to confirm.
          </p>
          {state.reference && <div className="co-ref">{state.reference}</div>}
          <p style={{ fontSize: 13, opacity: 0.55 }}>Do not close this tab — we are waiting for your provider.</p>
        </div>
        {whatsappButton}
      </div>
    );
  }

  // ── The form and review ────────────────────────────────────────────────────

  const busy = state.kind === "creating" || state.kind === "charging" || state.kind === "redirecting";
  const onReview = state.kind === "review" || state.kind === "charging" || state.kind === "redirecting" || state.kind === "failed";
  const displayTotal = serverTotal !== null ? money(serverTotal) : money(cartEstimate);

  const field = (
    name: keyof typeof formData,
    label: string,
    { wrap, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { wrap?: string } = {}
  ) => (
    <div className={wrap}>
      <label className="co-label" htmlFor={`co-${name}`}>{label}</label>
      <input
        id={`co-${name}`}
        name={name}
        value={formData[name]}
        onChange={handleInputChange}
        disabled={onReview || busy}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={errors[name] ? `co-${name}-err` : undefined}
        {...props}
        type={props.type || "text"}
        className={`co-input${errors[name] ? " invalid" : ""}`}
      />
      {errors[name] && <span className="co-err" id={`co-${name}-err`}>{errors[name]}</span>}
    </div>
  );

  return (
    <div style={shellStyle}>
      {styles}

      <nav className="co-nav">
        <div className="co-nav-i">
          <Link href="/" className="co-nav-back" aria-label="Back to store">
            <HugeiconsIcon icon={ArrowLeft02Icon} size={18} />
          </Link>
          <span className="co-nav-title">My Cart</span>
          <Link
            href="/account"
            className="co-nav-account"
            aria-label="Account and orders"
            title="Account & orders"
          >
            <HugeiconsIcon icon={UserCircleIcon} size={21} />
          </Link>
        </div>
      </nav>

      <div className="co-body">
        {/* Cart Items */}
        <div className="co-summary">
          <div className="co-summary-title">
            {items.reduce((t, i) => t + i.quantity, 0)} item{items.reduce((t, i) => t + i.quantity, 0) === 1 ? "" : "s"} in cart
          </div>

          {items.length === 0 ? (
            <p style={{ opacity: 0.5, fontSize: 14 }}>Your cart is empty.</p>
          ) : (
            <>
              {items.map((item, idx) => (
                <div key={idx} className="co-item">
                  <div className="co-item-img">
                    {item.product.image ? (
                      <img src={item.product.image} alt={item.product.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    ) : (
                      <HugeiconsIcon icon={Package01Icon} size={22} style={{ opacity: 0.35 }} />
                    )}
                  </div>
                  <div className="co-item-info">
                    <div className="co-item-name">{item.product.name}</div>
                    <div className="co-item-price">
                      {money(parseFloat(item.product.base_price) * item.quantity)}
                    </div>
                    <div className="co-item-controls">
                      <div className="co-qty">
                        <button
                          onClick={() => updateQuantity(item.product.id, item.quantity - 1)}
                          disabled={item.quantity <= 1}
                          aria-label={`Fewer ${item.product.name}`}
                        >
                          <HugeiconsIcon icon={MinusSignIcon} size={13} />
                        </button>
                        <span aria-live="polite">{item.quantity}</span>
                        <button
                          onClick={() => updateQuantity(item.product.id, item.quantity + 1)}
                          aria-label={`More ${item.product.name}`}
                        >
                          <HugeiconsIcon icon={PlusSignIcon} size={13} />
                        </button>
                      </div>
                      <button
                        className="co-rm"
                        onClick={() => removeItem(item.product.id)}
                        aria-label={`Remove ${item.product.name}`}
                        title="Remove"
                      >
                        <HugeiconsIcon icon={Delete02Icon} size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}

              <hr className="co-divider" />

              <div className="co-row">
                <span>Subtotal</span>
                <span style={{ fontWeight: 700, fontSize: 18 }}>{money(cartEstimate)}</span>
              </div>

              {!onReview && (
                <div className="co-row" style={{ fontSize: 13 }}>
                  <span>Delivery fee</span>
                  <span style={{ opacity: 0.7 }}>
                    {money(DELIVERY_FEE)} <span style={{ fontSize: 11, opacity: 0.5, marginLeft: 4 }}>(covers shipping to your address)</span>
                  </span>
                </div>
              )}

              {!onReview && (
                <button
                  className="co-btn"
                  type="button"
                  onClick={() => {
                    const formEl = document.querySelector<HTMLFormElement>("form");
                    if (formEl) formEl.scrollIntoView({ behavior: "smooth" });
                  }}
                  disabled={items.length === 0}
                >
                  Proceed to Checkout
                </button>
              )}
            </>
          )}
        </div>

        {/* Checkout form */}
        <div>
          <div className="co-breadcrumb">
            <span>Cart</span>
            <HugeiconsIcon icon={ArrowRight01Icon} size={12} />
            <span className={onReview ? undefined : "active"}>Information &amp; Shipping</span>
            <HugeiconsIcon icon={ArrowRight01Icon} size={12} />
            <span className={onReview ? "active" : undefined}>Payment</span>
          </div>

          <form onSubmit={submitDetails} noValidate>
            {!onReview && (
              <div className="co-account">
                <HugeiconsIcon icon={UserCircleIcon} size={19} />
                <span className="co-account-text">
                  {shopper ? (
                    shopperMatchesEmail ? (
                      <>
                        Signed in as <strong>{shopper.email}</strong>. This order will be saved
                        to your account.
                      </>
                    ) : (
                      <>
                        Signed in as <strong>{shopper.email}</strong>.
                      </>
                    )
                  ) : (
                    <>Have an account? Sign in to save your details and track your payments.</>
                  )}
                </span>
                {shopper ? (
                  shopperMatchesEmail ? (
                    <Link href="/account" className="co-account-link">
                      Account &amp; orders
                    </Link>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="co-account-btn"
                        onClick={() => {
                          setFormData((prev) => ({
                            ...prev,
                            customer_email: shopper.email,
                          }));
                          setErrors((prev) => (prev.customer_email ? { ...prev, customer_email: "" } : prev));
                        }}
                      >
                        Use my email
                      </button>
                      <Link href="/account" className="co-account-link">
                        Account
                      </Link>
                    </>
                  )
                ) : (
                  <Link href={accountLink} className="co-account-link">
                    Sign in
                  </Link>
                )}
              </div>
            )}

            <div className="co-section">
              <div className="co-section-title">
                <span className="co-step">1</span> Contact Information
              </div>
              <div className="co-grid">
                {field("customer_email", "Email Address *", {
                  wrap: "co-full",
                  type: "email",
                  inputMode: "email",
                  autoComplete: "email",
                  placeholder: "you@example.com",
                  required: true,
                })}
                {field("customer_phone", "Phone Number (Optional)", {
                  wrap: "co-full",
                  type: "tel",
                  inputMode: "tel",
                  autoComplete: "tel",
                  placeholder: "+237 6 70 00 00 00",
                })}
              </div>
            </div>

            <div className="co-section">
              <div className="co-section-title">
                <span className="co-step">2</span> Shipping Address
              </div>
              <div className="co-grid">
                {field("firstName", "First Name *", { autoComplete: "given-name", placeholder: "John", required: true })}
                {field("lastName", "Last Name *", { autoComplete: "family-name", placeholder: "Doe", required: true })}
                {field("shipping_address", "Street Address *", {
                  wrap: "co-full",
                  autoComplete: "street-address",
                  placeholder: "123 Main Street, Apt 4B",
                  required: true,
                })}
                {field("city", "City *", { autoComplete: "address-level2", placeholder: "Yaoundé", required: true })}
                {field("postal_code", "Postal Code", { autoComplete: "postal-code", placeholder: "000000" })}
              </div>
            </div>

            {!onReview && (
              <div className="co-section">
                <div className="co-section-title">
                  <span className="co-step">3</span> Order Details
                </div>
                <div style={{ marginBottom: 16 }}>
                  <label className="co-label" htmlFor="co-notes">Special Instructions (Optional)</label>
                  <textarea
                    id="co-notes"
                    placeholder="e.g. Size L, colour black, gift wrap please…"
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    disabled={busy}
                    className="co-input"
                    rows={3}
                    style={{ resize: "vertical", minHeight: 70 }}
                  />
                  <p style={{ fontSize: 12, opacity: 0.5, marginTop: 5 }}>
                    Tell the seller about size, colour, custom text or anything else you need.
                  </p>
                </div>
                <div>
                  <label className="co-label" htmlFor="co-discount">Discount Code</label>
                  <input
                    id="co-discount"
                    type="text"
                    placeholder="Enter code"
                    value={discountCode}
                    onChange={(e) => setDiscountCode(e.target.value.toUpperCase())}
                    disabled={busy}
                    className="co-input"
                    style={{ textTransform: "uppercase", letterSpacing: "0.05em" }}
                  />
                  <p style={{ fontSize: 12, opacity: 0.5, marginTop: 5 }}>
                    Have a discount code? Enter it above — it will be applied when we price your order.
                  </p>
                </div>
              </div>
            )}

            {!onReview && (
              <button className="co-btn" type="submit" disabled={items.length === 0 || busy}>
                {state.kind === "creating" ? (
                  <><HugeiconsIcon icon={Loading03Icon} size={16} className="co-spin" /> Pricing your order…</>
                ) : (
                  <>Continue to Payment</>
                )}
              </button>
            )}
          </form>

          {onReview && order && (
            <div>
              <div className="co-section" style={{ border: `2px solid ${primary}`, background: `${primary}08` }}>
                <div className="co-section-title" style={{ marginBottom: 12 }}>
                  <span className="co-step">3</span> Review &amp; Pay
                </div>

                {priceDiffers && (
                  <div className="co-notice" style={{ background: "rgba(217,119,6,0.12)", color: "#92400e" }}>
                    <HugeiconsIcon icon={Alert02Icon} size={17} color="#d97706" />
                    <span>
                      The total has been updated to <strong>{money(serverTotal!)}</strong> — your cart
                      showed {money(cartEstimate)}. Prices are confirmed against the shop&apos;s current
                      catalogue before anything is charged.
                    </span>
                  </div>
                )}

                {state.kind === "failed" && (
                  <div className="co-notice" style={{ background: "rgba(220,38,38,0.1)", color: "#991b1b" }}>
                    <HugeiconsIcon icon={AlertCircleIcon} size={17} color="#dc2626" />
                    <span>{state.reason}</span>
                  </div>
                )}

                <p style={{ fontSize: 14, opacity: 0.8, marginBottom: 20, lineHeight: 1.5 }}>
                  You are about to pay <strong>{money(order.total_amount)}</strong>. Enter your
                  Mobile Money number below and approve the prompt on your phone.
                </p>

                {(theme?.momo_phone || theme?.merchant_email) && (
                  <div style={{ padding: 16, background: bg, borderRadius: 8, border: "1px solid rgba(0,0,0,0.05)", marginBottom: 20, fontSize: 13, lineHeight: 1.8 }}>
                    <strong>Payment details</strong><br />
                    {theme.momo_phone && (<>Mobile Money: <strong>{theme.momo_phone}</strong><br /></>)}
                    {theme.merchant_email && (<>Merchant email: <strong>{theme.merchant_email}</strong><br /></>)}
                  </div>
                )}

                <div style={{ padding: 16, background: bg, borderRadius: 8, border: "1px solid rgba(0,0,0,0.05)", marginBottom: 12, fontSize: 13, lineHeight: 1.6 }}>
                  <strong>Deliver to:</strong><br />
                  {formData.firstName} {formData.lastName}<br />
                  {formData.shipping_address}, {formData.city}<br />
                  {formData.customer_email}{formData.customer_phone && ` • ${formData.customer_phone}`}
                </div>

                {shopperMatchesEmail && (
                  <p style={{ fontSize: 12.5, opacity: 0.6, lineHeight: 1.55, marginBottom: 16 }}>
                    This order will appear in your account.{" "}
                    <Link href="/account" style={{ color: primary, fontWeight: 700 }}>
                      Track orders
                    </Link>
                  </p>
                )}

                {/* Delivery fee info */}
                <div style={{ padding: 14, background: "rgba(0,0,0,0.03)", borderRadius: 8, marginBottom: 16, fontSize: 12.5, lineHeight: 1.6 }}>
                  <strong>Delivery fee: <span style={{ color: primary, fontWeight: 600 }}>{money(DELIVERY_FEE)}</span></strong><br />
                  This covers shipping your order to the address you provided.
                </div>

                {orderNotes.trim() && (
                  <div style={{ padding: 16, background: bg, borderRadius: 8, border: "1px solid rgba(0,0,0,0.05)", marginBottom: 20, fontSize: 13, lineHeight: 1.6 }}>
                    <strong>Your notes:</strong><br />
                    {orderNotes.trim()}
                  </div>
                )}

                {/* ── Proceed to Fapshi hosted checkout ──────────── */}

                <div style={{ display: "flex", gap: 12 }}>
                  <button
                    type="button"
                    className="co-btn co-btn-ghost"
                    disabled={busy}
                    onClick={() => setState({ kind: "form" })}
                    style={{ flex: 1, marginTop: 0 }}
                  >
                    Edit details
                  </button>
                  <button
                    type="button"
                    className="co-btn"
                    disabled={busy}
                    onClick={() => chargeOrder(order)}
                    style={{ flex: 2, marginTop: 0 }}
                  >
                    {state.kind === "charging" || state.kind === "redirecting" ? (
                      <><HugeiconsIcon icon={Loading03Icon} size={16} className="co-spin" /> Redirecting to payment…</>
                    ) : (
                      <><HugeiconsIcon icon={SquareLock02Icon} size={16} /> Pay {money(order.total_amount)}</>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          <p className="co-trust">
            <HugeiconsIcon icon={SquareLock02Icon} size={12} /> Your payment is secured with 256-bit encryption
          </p>
        </div>
      </div>
      {whatsappButton}
    </div>
  );
}
