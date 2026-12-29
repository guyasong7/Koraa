"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, CSSProperties, FormEvent } from "react";
import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowLeft02Icon,
  ArrowRight01Icon,
  Clock01Icon,
  CreditCardIcon,
  Loading03Icon,
  LockPasswordIcon,
  Logout03Icon,
  Package01Icon,
  RefreshIcon,
  ShoppingBag03Icon,
  Wallet01Icon,
} from "@hugeicons/core-free-icons";
import {
  publicStorefrontApi,
  shopperAccountApi,
  shopperTokens,
  type ShopperAccount,
  type ShopperOrder,
} from "@/lib/api";
import { apiErrorMessage, parseApiError } from "@/lib/apiErrors";
import { STOREFRONT_DEFAULTS } from "@/components/storefront/theme";
import { formatPrice, initials } from "@/components/storefront/shared";
import { fontStack } from "@/components/storefront/fonts";
import { toast } from "@/lib/toast";

type StoreTheme = {
  name: string;
  logo: string | null;
  currency: string;
  primary_color: string;
  accent_color: string;
  background_color: string;
  text_color: string;
  secondary_color: string;
  font: string;
  heading_font?: string;
  button_style: string;
  merchant_email: string | null;
  whatsapp: string | null;
};

type AuthMode = "login" | "register";
type Phase = "boot" | "auth" | "account";

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Spinner({ size = 16 }: { size?: number }) {
  return <HugeiconsIcon icon={Loading03Icon} size={size} className="sa-spin" />;
}

const CSS_TEXT = `
.sa { min-height: 100vh; background: var(--sa-bg); color: var(--sa-text); font-family: var(--sa-font), sans-serif; -webkit-font-smoothing: antialiased; }
.sa *, .sa *::before, .sa *::after { box-sizing: border-box; }
.sa a { color: inherit; }
.sa button { font-family: inherit; }
@keyframes sa-spin { to { transform: rotate(360deg); } }
.sa-spin { animation: sa-spin .9s linear infinite; }

.sa-nav { position: sticky; top: 0; z-index: 60; background: color-mix(in srgb, var(--sa-bg) 94%, transparent); backdrop-filter: blur(12px); border-bottom: 1px solid color-mix(in srgb, var(--sa-text) 9%, transparent); }
.sa-nav-i { max-width: 920px; margin: 0 auto; padding: 0 20px; height: 58px; display: flex; align-items: center; gap: 12px; }
.sa-nav-back { width: 36px; height: 36px; border-radius: 50%; background: var(--sa-secondary); color: var(--sa-text); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; text-decoration: none; transition: background .15s; }
.sa-nav-back:hover { background: color-mix(in srgb, var(--sa-text) 10%, var(--sa-bg)); }
.sa-nav-brand { display: inline-flex; align-items: center; min-width: 0; text-decoration: none; }
.sa-nav-brand img { height: 32px; max-width: 160px; object-fit: contain; display: block; }
.sa-nav-brand span { font-size: 17px; font-weight: 800; letter-spacing: -0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sa-nav-shop { margin-left: auto; font-size: 13px; font-weight: 700; text-decoration: none; opacity: .65; white-space: nowrap; }
.sa-nav-shop:hover { opacity: 1; color: var(--sa-primary); }

.sa-center { min-height: 68vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 40px 20px; text-align: center; }
.sa-center h1 { font-size: 24px; font-weight: 800; margin: 0; }
.sa-center p { margin: 0 0 8px; max-width: 380px; font-size: 14px; line-height: 1.65; opacity: .65; }
.sa-center-ic { width: 64px; height: 64px; border-radius: 50%; background: color-mix(in srgb, var(--sa-primary) 12%, transparent); color: var(--sa-primary); display: flex; align-items: center; justify-content: center; }

.sa-auth-wrap { max-width: 480px; margin: 0 auto; padding: 40px 20px 72px; }
.sa-auth-head { text-align: center; margin-bottom: 24px; }
.sa-auth-brand { display: block; font-size: 13px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; color: var(--sa-primary); margin-bottom: 10px; }
.sa-auth-head h1 { font-size: clamp(24px, 4vw, 30px); font-weight: 800; letter-spacing: -0.02em; margin: 0 0 8px; }
.sa-auth-head p { font-size: 14px; line-height: 1.6; opacity: .65; margin: 0; }
.sa-auth-card { border: 1px solid color-mix(in srgb, var(--sa-text) 10%, transparent); border-radius: 20px; padding: 24px; background: color-mix(in srgb, var(--sa-secondary) 32%, var(--sa-bg)); }
.sa-tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px; margin-bottom: 22px; border-radius: 12px; background: color-mix(in srgb, var(--sa-text) 7%, transparent); }
.sa-tab { border: none; background: transparent; color: var(--sa-text); font-size: 13.5px; font-weight: 700; padding: 10px 8px; border-radius: 9px; cursor: pointer; opacity: .62; transition: opacity .15s, background .15s, box-shadow .15s; }
.sa-tab:hover { opacity: 1; }
.sa-tab-on { opacity: 1; background: var(--sa-bg); box-shadow: 0 2px 8px rgba(0,0,0,.08); }
.sa-alert { display: flex; align-items: flex-start; gap: 9px; padding: 12px 14px; margin-bottom: 18px; border-radius: 10px; background: rgba(220,38,38,.11); color: #dc2626; font-size: 13.5px; font-weight: 500; line-height: 1.5; }
.sa-alert svg { flex-shrink: 0; margin-top: 1px; }
.sa-field { margin-bottom: 16px; }
.sa-field label { display: block; font-size: 12px; font-weight: 700; letter-spacing: .03em; text-transform: uppercase; opacity: .68; margin-bottom: 6px; }
.sa-input { width: 100%; padding: 12px 14px; border: 1.5px solid color-mix(in srgb, var(--sa-text) 15%, transparent); border-radius: var(--sa-r, 10px); background: var(--sa-bg); color: var(--sa-text); font-family: inherit; font-size: 14.5px; outline: none; transition: border-color .15s; }
.sa-input:focus { border-color: var(--sa-primary); }
.sa-input.invalid { border-color: #dc2626; }
.sa-input::placeholder { color: color-mix(in srgb, var(--sa-text) 38%, transparent); }
.sa-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; }
.sa-err { display: block; margin-top: 5px; font-size: 12px; font-weight: 500; line-height: 1.45; color: #dc2626; }
.sa-hint { display: block; margin-top: 5px; font-size: 12px; opacity: .52; line-height: 1.45; }
.sa-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 12px 18px; border-radius: var(--sa-r, 10px); border: none; background: var(--sa-primary); color: #fff; font-size: 14.5px; font-weight: 700; cursor: pointer; text-decoration: none; transition: filter .15s, transform .15s; }
.sa-btn:hover:not(:disabled) { filter: brightness(1.08); }
.sa-btn:disabled { opacity: .55; cursor: not-allowed; }
.sa-btn-block { width: 100%; padding: 14px 18px; margin-top: 4px; }
.sa-btn-sm { padding: 9px 14px; font-size: 13px; }
.sa-btn-ghost { background: transparent; color: var(--sa-text); border: 1px solid color-mix(in srgb, var(--sa-text) 20%, transparent); }
.sa-btn-ghost:hover:not(:disabled) { border-color: var(--sa-primary); color: var(--sa-primary); filter: none; }
.sa-auth-foot { margin: 18px 0 0; text-align: center; font-size: 13px; opacity: .68; }
.sa-linkbtn { border: none; background: none; padding: 0; color: var(--sa-primary); font: inherit; font-weight: 700; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.sa-auth-note { display: flex; align-items: center; justify-content: center; gap: 6px; margin: 18px 0 0; font-size: 12px; line-height: 1.5; opacity: .55; text-align: center; }
.sa-auth-note svg { flex-shrink: 0; }
.sa-auth-back { display: flex; align-items: center; justify-content: center; gap: 6px; margin-top: 22px; font-size: 13px; font-weight: 600; text-decoration: none; opacity: .55; }
.sa-auth-back:hover { opacity: 1; }

.sa-wrap { max-width: 920px; margin: 0 auto; padding: 28px 20px 72px; }
.sa-hero { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px; margin-bottom: 24px; }
.sa-hero-id { display: flex; align-items: center; gap: 14px; min-width: 0; }
.sa-avatar { width: 52px; height: 52px; border-radius: 50%; display: flex; align-items: center; justify-content: center; flex-shrink: 0; background: color-mix(in srgb, var(--sa-primary) 13%, transparent); color: var(--sa-primary); font-size: 18px; font-weight: 800; }
.sa-hero h1 { font-size: clamp(22px, 3vw, 28px); font-weight: 800; letter-spacing: -0.02em; margin: 0 0 3px; }
.sa-hero p { font-size: 13.5px; opacity: .62; margin: 0; overflow-wrap: anywhere; line-height: 1.5; }
.sa-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 24px; }
.sa-stat { border: 1px solid color-mix(in srgb, var(--sa-text) 9%, transparent); border-radius: 16px; padding: 16px 18px; background: color-mix(in srgb, var(--sa-secondary) 45%, var(--sa-bg)); min-width: 0; }
.sa-stat-label { display: flex; align-items: center; gap: 6px; font-size: 10.5px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; opacity: .55; margin-bottom: 8px; }
.sa-stat-value { font-size: clamp(17px, 2.4vw, 21px); font-weight: 800; letter-spacing: -0.01em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.sa-stat-sub { font-size: 11.5px; opacity: .52; margin-top: 5px; line-height: 1.45; }

.sa-panel { border: 1px solid color-mix(in srgb, var(--sa-text) 10%, transparent); border-radius: 18px; overflow: hidden; background: var(--sa-bg); }
.sa-panel-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 18px; border-bottom: 1px solid color-mix(in srgb, var(--sa-text) 9%, transparent); }
.sa-panel-head h2 { font-size: 16px; font-weight: 800; margin: 0; letter-spacing: -0.01em; }
.sa-panel-sub { font-size: 12.5px; opacity: .55; margin: 3px 0 0; }
.sa-order-loading { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 44px 20px; font-size: 13.5px; opacity: .65; }

.sa-order + .sa-order { border-top: 1px solid color-mix(in srgb, var(--sa-text) 9%, transparent); }
.sa-order-toggle { width: 100%; display: flex; align-items: center; gap: 14px; padding: 15px 18px; border: none; background: transparent; color: var(--sa-text); text-align: left; cursor: pointer; transition: background .15s; }
.sa-order-toggle:hover { background: color-mix(in srgb, var(--sa-secondary) 45%, transparent); }
.sa-order-main { flex: 1; min-width: 0; }
.sa-order-ref { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 14px; font-weight: 700; font-variant-numeric: tabular-nums; }
.sa-order-date { display: block; margin-top: 4px; font-size: 12.5px; opacity: .55; }
.sa-order-total { font-size: 14.5px; font-weight: 800; font-variant-numeric: tabular-nums; white-space: nowrap; }
.sa-order-chev { flex-shrink: 0; opacity: .45; transition: transform .15s; }
.sa-order-toggle[aria-expanded="true"] .sa-order-chev { transform: rotate(180deg); }
.sa-order-body { padding: 16px 18px 18px; border-top: 1px dashed color-mix(in srgb, var(--sa-text) 12%, transparent); background: color-mix(in srgb, var(--sa-secondary) 34%, var(--sa-bg)); }
.sa-order-grid { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 24px; }
.sa-order-h { font-size: 10.5px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; opacity: .5; margin: 0 0 10px; }
.sa-item { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; padding: 8px 0; border-bottom: 1px solid color-mix(in srgb, var(--sa-text) 8%, transparent); font-size: 13.5px; line-height: 1.45; }
.sa-item:last-child { border-bottom: none; }
.sa-item-name { min-width: 0; overflow-wrap: anywhere; }
.sa-item-qty { opacity: .55; margin-right: 4px; font-variant-numeric: tabular-nums; }
.sa-item-price { white-space: nowrap; font-weight: 600; font-variant-numeric: tabular-nums; }
.sa-totals { display: flex; flex-direction: column; gap: 7px; margin-top: 10px; padding-top: 10px; border-top: 1px solid color-mix(in srgb, var(--sa-text) 9%, transparent); font-size: 13px; }
.sa-total-row { display: flex; justify-content: space-between; gap: 12px; }
.sa-total-row > span:first-child { opacity: .58; }
.sa-total-row > span:last-child { font-variant-numeric: tabular-nums; white-space: nowrap; }
.sa-total-final { padding-top: 8px; margin-top: 2px; border-top: 1px solid color-mix(in srgb, var(--sa-text) 9%, transparent); font-size: 15px; font-weight: 800; }
.sa-total-final > span:last-child { color: var(--sa-primary); }
.sa-addr { margin: 0; font-size: 13px; line-height: 1.65; opacity: .78; white-space: pre-line; overflow-wrap: anywhere; }
.sa-payment-line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 16px; }
.sa-payment-line .sa-order-h { margin: 0; }
.sa-paid-at { font-size: 12px; opacity: .55; }
.sa-order-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 18px; padding-top: 16px; border-top: 1px solid color-mix(in srgb, var(--sa-text) 9%, transparent); }
.sa-order-help { flex: 1 1 260px; min-width: 0; margin: 0; font-size: 12px; line-height: 1.55; opacity: .55; }

.sa-badge { display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: 9999px; font-size: 10.5px; font-weight: 800; letter-spacing: .03em; text-transform: uppercase; white-space: nowrap; }
.sa-badge-paid { background: rgba(22,163,74,.14); color: #15803d; }
.sa-badge-pending { background: rgba(217,119,6,.15); color: #b45309; }
.sa-badge-failed { background: rgba(220,38,38,.14); color: #b91c1c; }
.sa-badge-neutral { background: color-mix(in srgb, var(--sa-text) 9%, transparent); color: var(--sa-text); opacity: .78; }

.sa-empty { padding: 44px 20px; text-align: center; }
.sa-empty-ic { width: 60px; height: 60px; border-radius: 50%; display: flex; align-items: center; justify-content: center; margin: 0 auto 16px; background: color-mix(in srgb, var(--sa-primary) 11%, transparent); color: var(--sa-primary); }
.sa-empty h3 { font-size: 18px; font-weight: 800; margin: 0 0 6px; }
.sa-empty p { max-width: 360px; margin: 0 auto 16px; font-size: 13.5px; line-height: 1.6; opacity: .6; }
.sa-pager { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 13px 18px; border-top: 1px solid color-mix(in srgb, var(--sa-text) 9%, transparent); font-size: 12.5px; opacity: .8; }
.sa-pager-btns { display: flex; gap: 8px; }
.sa-help { margin: 20px 0 0; text-align: center; font-size: 12.5px; line-height: 1.6; opacity: .58; }
.sa-help a { font-weight: 700; color: var(--sa-primary); }

@media (max-width: 680px) {
  .sa-order-grid { grid-template-columns: 1fr; gap: 18px; }
  .sa-stats { grid-template-columns: 1fr; }
  .sa-stat { display: flex; flex-direction: column; }
}
@media (max-width: 520px) {
  .sa-nav-i { padding: 0 16px; }
  .sa-auth-wrap { padding: 28px 16px 56px; }
  .sa-auth-card { padding: 20px 16px; border-radius: 16px; }
  .sa-grid2 { grid-template-columns: 1fr; }
  .sa-wrap { padding: 22px 16px 56px; }
  .sa-order-toggle { padding: 14px 14px; gap: 10px; }
  .sa-order-body { padding: 14px 14px 16px; }
  .sa-panel-head { padding: 14px; }
  .sa-order-total { font-size: 13.5px; }
}
`;

const STATUS_META: Record<string, { label: string; cls: string }> = {
  paid: { label: "Paid", cls: "sa-badge-paid" },
  pending: { label: "Awaiting payment", cls: "sa-badge-pending" },
  failed: { label: "Payment failed", cls: "sa-badge-failed" },
  refunded: { label: "Refunded", cls: "sa-badge-neutral" },
};

function OrderCard({
  order,
  currency,
  expanded,
  onToggle,
  onCheck,
  onPay,
  checking,
  paying,
}: {
  order: ShopperOrder;
  currency: string;
  expanded: boolean;
  onToggle: () => void;
  onCheck: () => void;
  onPay: () => void;
  checking: boolean;
  paying: boolean;
}) {
  const money = (value: string | number) => formatPrice({ currency }, value);
  const meta = STATUS_META[order.payment_status] ?? {
    label: order.payment_status_display || order.payment_status,
    cls: "sa-badge-neutral",
  };
  const items = order.items ?? [];
  const itemCount = items.reduce((n, item) => n + item.quantity, 0);
  const subtotal = items.reduce(
    (sum, item) => sum + parseFloat(item.price) * item.quantity,
    0,
  );
  const discount = parseFloat(order.discount_amount || "0") || 0;
  const canPay = order.payment_status === "pending" && !order.settled;

  return (
    <article className="sa-order">
      <button
        type="button"
        className="sa-order-toggle"
        aria-expanded={expanded}
        aria-controls={`sa-order-${order.id}`}
        onClick={onToggle}
      >
        <span className="sa-order-main">
          <span className="sa-order-ref">
            #{order.reference}
            <span className={`sa-badge ${meta.cls}`}>{meta.label}</span>
          </span>
          <span className="sa-order-date">
            {formatDate(order.created_at)} · {itemCount} item{itemCount === 1 ? "" : "s"}
          </span>
        </span>
        <span className="sa-order-total">{money(order.total_amount)}</span>
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          size={17}
          className="sa-order-chev"
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <div className="sa-order-body" id={`sa-order-${order.id}`}>
          <div className="sa-order-grid">
            <div>
              <h4 className="sa-order-h">Items</h4>
              {items.map((item) => (
                <div key={item.id} className="sa-item">
                  <span className="sa-item-name">
                    <span className="sa-item-qty">{item.quantity}×</span>
                    {item.product_name}
                  </span>
                  <span className="sa-item-price">
                    {money(parseFloat(item.price) * item.quantity)}
                  </span>
                </div>
              ))}

              <div className="sa-totals">
                <div className="sa-total-row">
                  <span>Subtotal</span>
                  <span>{money(subtotal)}</span>
                </div>
                {discount > 0 && (
                  <div className="sa-total-row">
                    <span>
                      Discount{order.discount_code ? ` (${order.discount_code})` : ""}
                    </span>
                    <span>−{money(discount)}</span>
                  </div>
                )}
                <div className="sa-total-row">
                  <span>Delivery fee</span>
                  <span>{money(order.delivery_fee)}</span>
                </div>
                <div className="sa-total-row sa-total-final">
                  <span>Total</span>
                  <span>{money(order.total_amount)}</span>
                </div>
              </div>
            </div>

            <div>
              <h4 className="sa-order-h">Delivery</h4>
              <p className="sa-addr">
                {order.customer_name}
                {"\n"}
                {order.shipping_address}
                {"\n"}
                {order.city}
                {order.postal_code ? `, ${order.postal_code}` : ""}
                {order.customer_phone ? `\n${order.customer_phone}` : ""}
                {order.customer_email ? `\n${order.customer_email}` : ""}
              </p>

              {order.notes && (
                <>
                  <h4 className="sa-order-h" style={{ marginTop: 16 }}>
                    Order notes
                  </h4>
                  <p className="sa-addr">{order.notes}</p>
                </>
              )}

              <div className="sa-payment-line">
                <span className="sa-order-h">Payment</span>
                <span className={`sa-badge ${meta.cls}`}>{meta.label}</span>
                {order.payment_status === "paid" && order.paid_at && (
                  <span className="sa-paid-at">Paid {formatDateTime(order.paid_at)}</span>
                )}
              </div>
            </div>
          </div>

          <div className="sa-order-actions">
            {canPay && (
              <button
                type="button"
                className="sa-btn sa-btn-sm"
                onClick={onPay}
                disabled={paying || checking}
              >
                {paying ? (
                  <Spinner />
                ) : (
                  <HugeiconsIcon icon={CreditCardIcon} size={15} />
                )}
                {order.payment_link ? "Continue payment" : "Pay now"}
              </button>
            )}
            {order.payment_status === "failed" && (
              <Link href="/shop" className="sa-btn sa-btn-ghost sa-btn-sm">
                <HugeiconsIcon icon={ShoppingBag03Icon} size={15} /> Shop again
              </Link>
            )}
            <button
              type="button"
              className="sa-btn sa-btn-ghost sa-btn-sm"
              onClick={onCheck}
              disabled={checking || paying}
            >
              {checking ? (
                <Spinner />
              ) : (
                <HugeiconsIcon icon={RefreshIcon} size={15} />
              )}
              Check payment status
            </button>
            <p className="sa-order-help">
              {order.payment_status === "pending"
                ? "Payment is confirmed by your mobile money provider, usually within a minute. Refresh if it still looks pending."
                : order.payment_status === "failed"
                  ? "This payment did not complete. Place a new order to try again — nothing further will be charged on this one."
                  : order.payment_status === "paid"
                    ? `Payment received. Keep reference #${order.reference} for any questions about this order.`
                    : "Contact the shop with your order reference if you have a question about this payment."}
            </p>
          </div>
        </div>
      )}
    </article>
  );
}

export default function AccountClient({ domain }: { domain: string }) {
  const [phase, setPhase] = useState<Phase>("boot");
  const [mode, setMode] = useState<AuthMode>("login");
  const [theme, setTheme] = useState<StoreTheme | null>(null);
  const [shopBlocked, setShopBlocked] = useState<"locked" | "missing" | null>(null);

  const [account, setAccount] = useState<ShopperAccount | null>(null);
  const [orders, setOrders] = useState<ShopperOrder[]>([]);
  const [ordersCount, setOrdersCount] = useState(0);
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [loginData, setLoginData] = useState({ email: "", password: "" });
  const [registerData, setRegisterData] = useState({
    full_name: "",
    email: "",
    phone: "",
    city: "",
    password: "",
    password_confirm: "",
  });
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [refreshing, setRefreshing] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [payingId, setPayingId] = useState<string | null>(null);

  const nextRef = useRef<string | null>(null);

  const expireSession = useCallback((email = "", message = "") => {
    shopperTokens.clear();
    setAccount(null);
    setOrders([]);
    setOrdersCount(0);
    setOrdersPage(1);
    setExpandedId(null);
    setPhase("auth");
    setMode("login");
    setAuthError(message);
    setFieldErrors({});
    setLoginData((prev) => ({ email: email || prev.email, password: "" }));
  }, []);

  const loadOrders = useCallback(
    async (page: number) => {
      setOrdersLoading(true);
      setOrdersError("");
      try {
        const res = await shopperAccountApi.orders(domain, { page });
        setOrders(res.data.results ?? []);
        setOrdersCount(res.data.count ?? 0);
        setOrdersPage(page);
      } catch (err) {
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status === 401 || status === 403 || status === 404) {
          expireSession(
            "",
            "Your session expired. Please sign in again to see your orders.",
          );
        } else {
          setOrdersError(apiErrorMessage(err, "Could not load your orders."));
        }
      } finally {
        setOrdersLoading(false);
      }
    },
    [domain, expireSession],
  );

  useEffect(() => {
    let cancelled = false;

    const params = new URLSearchParams(window.location.search);
    const queryMode = params.get("mode");
    const queryEmail = (params.get("email") || "").trim();
    const rawNext = params.get("next") || "";
    const safeNext =
      rawNext.startsWith("/") &&
      !rawNext.startsWith("//") &&
      !rawNext.startsWith("/account")
        ? rawNext
        : null;
    nextRef.current = safeNext;

    if (queryMode === "register") setMode("register");
    if (queryEmail) {
      setLoginData((prev) => ({ ...prev, email: queryEmail }));
      setRegisterData((prev) => ({ ...prev, email: queryEmail }));
    }

    publicStorefrontApi
      .getStorefront(domain)
      .then((res: { data: any }) => {
        if (cancelled) return;
        const data = res.data;
        if (data?.locked) {
          setShopBlocked("locked");
          return;
        }
        if (data?.store && data?.config) {
          setTheme({
            name: data.store.name,
            logo: data.store.logo || null,
            currency: data.store.currency || "XAF",
            primary_color:
              data.config.primary_color || STOREFRONT_DEFAULTS.primary,
            accent_color: data.config.accent_color || STOREFRONT_DEFAULTS.accent,
            background_color:
              data.config.background_color || STOREFRONT_DEFAULTS.background,
            text_color: data.config.text_color || STOREFRONT_DEFAULTS.text,
            secondary_color:
              data.config.secondary_color || STOREFRONT_DEFAULTS.secondary,
            font: data.config.font || STOREFRONT_DEFAULTS.font,
            heading_font: data.config.heading_font || data.config.font || "Outfit",
            button_style: data.config.button_style || "rounded",
            merchant_email: data.store.merchant_email || data.store.email || null,
            whatsapp: data.store.whatsapp || null,
          });
        }
      })
      .catch((err: any) => {
        if (!cancelled && err?.response?.status === 404) {
          setShopBlocked("missing");
        }
      });

    if (!shopperTokens.hasSession()) {
      setPhase("auth");
      return () => {
        cancelled = true;
      };
    }

    (async () => {
      try {
        const [meRes, ordersRes] = await Promise.all([
          shopperAccountApi.me(domain),
          shopperAccountApi.orders(domain, { page: 1 }),
        ]);
        if (cancelled) return;
        setAccount(meRes.data);
        setOrders(ordersRes.data.results ?? []);
        setOrdersCount(ordersRes.data.count ?? 0);
        setOrdersPage(1);
        setPhase("account");
      } catch (err: any) {
        if (cancelled) return;
        const status = err?.response?.status;
        if (status === 401 || status === 403 || status === 404) {
          shopperTokens.clear();
          setPhase("auth");
          if (status === 404) {
            setAuthError("Sign in to see your account at this shop.");
          }
        } else {
          setPhase("auth");
          setAuthError(
            "We could not reach the shop to load your account. Please try again.",
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [domain]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setAuthError("");
    setFieldErrors({});
    const email =
      mode === "login" ? loginData.email.trim() : registerData.email.trim();
    if (email) {
      setLoginData((prev) => ({ ...prev, email: prev.email || email }));
      setRegisterData((prev) => ({ ...prev, email: prev.email || email }));
    }
  };

  const clearFieldError = (field: string) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const submitAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAuthError("");
    setFieldErrors({});

    if (mode === "register") {
      if (registerData.password !== registerData.password_confirm) {
        setFieldErrors({ password_confirm: "Passwords do not match." });
        return;
      }
    }

    setAuthBusy(true);
    try {
      const res =
        mode === "login"
          ? await shopperAccountApi.login(domain, {
              email: loginData.email.trim(),
              password: loginData.password,
            })
          : await shopperAccountApi.register(domain, {
              full_name: registerData.full_name.trim(),
              email: registerData.email.trim(),
              phone: registerData.phone.trim(),
              city: registerData.city.trim(),
              password: registerData.password,
              password_confirm: registerData.password_confirm,
            });

      shopperTokens.set({
        access: res.data.access,
        refresh: res.data.refresh,
      });
      setAccount(res.data.account);
      setOrders([]);
      setOrdersCount(0);
      setOrdersPage(1);
      setExpandedId(null);
      setLoginData((prev) => ({ ...prev, password: "" }));
      setRegisterData((prev) => ({
        ...prev,
        password: "",
        password_confirm: "",
      }));
      setPhase("account");

      const next = nextRef.current;
      if (next) {
        window.location.href = next;
        return;
      }

      setAuthBusy(false);
      void loadOrders(1);
    } catch (err) {
      const parsed = parseApiError(
        err,
        mode === "login"
          ? "Could not sign in. Check your email and password."
          : "Could not create your account. Please check the form.",
      );
      setFieldErrors(parsed.fieldErrors);
      setAuthError(parsed.message);
      setAuthBusy(false);
    }
  };

  const logout = () => {
    const email = account?.email || loginData.email;
    shopperTokens.clear();
    setAccount(null);
    setOrders([]);
    setOrdersCount(0);
    setOrdersPage(1);
    setExpandedId(null);
    setPhase("auth");
    setMode("login");
    setAuthError("");
    setFieldErrors({});
    setLoginData({ email, password: "" });
    toast("Signed out.");
  };

  const refreshAll = useCallback(
    async (showToast = true) => {
      if (!account) return;
      setRefreshing(true);
      try {
        const [meRes, ordersRes] = await Promise.all([
          shopperAccountApi.me(domain),
          shopperAccountApi.orders(domain, { page: ordersPage }),
        ]);
        setAccount(meRes.data);
        setOrders(ordersRes.data.results ?? []);
        setOrdersCount(ordersRes.data.count ?? 0);
        if (showToast) toast.success("Orders updated.");
      } catch (err) {
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status === 401 || status === 403 || status === 404) {
          expireSession(
            account.email,
            "Your session expired. Please sign in again to see your orders.",
          );
        } else if (showToast) {
          toast.error(apiErrorMessage(err, "Could not refresh your orders."));
        }
      } finally {
        setRefreshing(false);
      }
    },
    [account, domain, expireSession, ordersPage],
  );

  const checkOrderStatus = async (order: ShopperOrder) => {
    setCheckingId(order.id);
    try {
      const res = await publicStorefrontApi.getOrderStatus(order.id);
      const status = res.data;
      if (status.payment_status === "paid") {
        toast.success("Payment confirmed — thank you!");
      } else if (status.payment_status === "failed") {
        toast.error("That payment did not complete.");
      } else {
        toast("Payment is still pending with your provider.");
      }
      await refreshAll(false);
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not check this payment."));
    } finally {
      setCheckingId(null);
    }
  };

  const payOrder = async (order: ShopperOrder) => {
    if (order.payment_link) {
      window.location.href = order.payment_link;
      return;
    }
    setPayingId(order.id);
    try {
      const res = await publicStorefrontApi.chargeOrder(order.id, {});
      if (res.data.payment_link) {
        window.location.href = res.data.payment_link;
        return;
      }
      if (res.data.charge_accepted) {
        toast.success("Payment started. Approve the prompt on your phone.");
      } else {
        toast("We could not confirm the payment yet. Check the status in a moment.");
      }
      await refreshAll(false);
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not start this payment."));
      await refreshAll(false);
    } finally {
      setPayingId(null);
    }
  };

  const primary = theme?.primary_color || STOREFRONT_DEFAULTS.primary;
  const accent = theme?.accent_color || STOREFRONT_DEFAULTS.accent;
  const bg = theme?.background_color || STOREFRONT_DEFAULTS.background;
  const textColor = theme?.text_color || STOREFRONT_DEFAULTS.text;
  const secondaryBg = theme?.secondary_color || STOREFRONT_DEFAULTS.secondary;
  const font = fontStack(theme?.font || STOREFRONT_DEFAULTS.font, "Inter");
  const headingFont = fontStack(theme?.heading_font || theme?.font, "Outfit");
  const radius =
    theme?.button_style === "square"
      ? "0px"
      : theme?.button_style === "pill"
        ? "9999px"
        : "10px";

  const shellStyle: CSSProperties = {
    "--sa-primary": primary,
    "--sa-accent": accent,
    "--sa-bg": bg,
    "--sa-text": textColor,
    "--sa-secondary": secondaryBg,
    "--sa-font": font,
    "--sa-heading-font": headingFont,
    "--sa-r": radius,
    background: bg,
    color: textColor,
    fontFamily: `${font}, sans-serif`,
  } as CSSProperties;

  const currency = account?.currency || theme?.currency || "XAF";
  const money = (value: string | number) => formatPrice({ currency }, value);

  const handleLoginChange = (event: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setLoginData((prev) => ({ ...prev, [name]: value }));
    clearFieldError(name);
  };

  const handleRegisterChange = (event: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setRegisterData((prev) => ({ ...prev, [name]: value }));
    clearFieldError(name);
  };

  const nav = (
    <header className="sa-nav">
      <div className="sa-nav-i">
        <Link href="/" className="sa-nav-back" aria-label="Back to store">
          <HugeiconsIcon icon={ArrowLeft02Icon} size={18} />
        </Link>
        <Link
          href="/"
          className="sa-nav-brand"
          aria-label={theme?.name ? `${theme.name} home` : "Store home"}
        >
          {theme?.logo ? (
            <img src={theme.logo} alt={theme.name} />
          ) : (
            <span>{theme?.name || "Your account"}</span>
          )}
        </Link>
        <Link href="/shop" className="sa-nav-shop">
          Shop
        </Link>
      </div>
    </header>
  );

  let content: React.ReactNode;

  if (shopBlocked) {
    content = (
      <main className="sa-center">
        <div className="sa-center-ic">
          <HugeiconsIcon icon={LockPasswordIcon} size={28} />
        </div>
        <h1>
          {shopBlocked === "locked"
            ? "This shop is not open right now"
            : "Shop not found"}
        </h1>
        <p>
          {shopBlocked === "locked"
            ? "The shop has closed its storefront for now. Please try again later."
            : "We could not find a shop at this address."}
        </p>
        <Link href="/" className="sa-btn sa-btn-ghost sa-btn-sm">
          Back to shop
        </Link>
      </main>
    );
  } else if (phase === "boot") {
    content = (
      <div className="sa-center">
        <Spinner size={28} />
        <p>Loading your account…</p>
      </div>
    );
  } else if (phase === "auth") {
    content = (
      <main className="sa-auth-wrap">
        <div className="sa-auth-head">
          <span className="sa-auth-brand">{theme?.name || "Your account"}</span>
          <h1>
            {mode === "login"
              ? "Welcome back"
              : "Create your account"}
          </h1>
          <p>
            {mode === "login"
              ? `Sign in to track your orders and payments${theme?.name ? ` at ${theme.name}` : ""}.`
              : `Save your details and follow every order${theme?.name ? ` at ${theme.name}` : ""} in one place.`}
          </p>
        </div>

        <div className="sa-auth-card">
          <div className="sa-tabs" role="tablist" aria-label="Account access">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={mode === "login" ? "sa-tab sa-tab-on" : "sa-tab"}
              onClick={() => switchMode("login")}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              className={mode === "register" ? "sa-tab sa-tab-on" : "sa-tab"}
              onClick={() => switchMode("register")}
            >
              Create account
            </button>
          </div>

          {authError && (
            <div className="sa-alert" role="alert">
              <HugeiconsIcon icon={AlertCircleIcon} size={17} />
              <span>{authError}</span>
            </div>
          )}

          {mode === "login" ? (
            <form onSubmit={submitAuth} noValidate>
              <div className="sa-field">
                <label htmlFor="sa-login-email">Email address</label>
                <input
                  id="sa-login-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  required
                  value={loginData.email}
                  onChange={handleLoginChange}
                  className={`sa-input${fieldErrors.email ? " invalid" : ""}`}
                  aria-invalid={fieldErrors.email ? true : undefined}
                  aria-describedby={fieldErrors.email ? "sa-login-email-err" : undefined}
                />
                {fieldErrors.email && (
                  <span className="sa-err" id="sa-login-email-err">
                    {fieldErrors.email}
                  </span>
                )}
              </div>
              <div className="sa-field">
                <label htmlFor="sa-login-password">Password</label>
                <input
                  id="sa-login-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Your password"
                  required
                  value={loginData.password}
                  onChange={handleLoginChange}
                  className={`sa-input${fieldErrors.password ? " invalid" : ""}`}
                  aria-invalid={fieldErrors.password ? true : undefined}
                  aria-describedby={fieldErrors.password ? "sa-login-password-err" : undefined}
                />
                {fieldErrors.password && (
                  <span className="sa-err" id="sa-login-password-err">
                    {fieldErrors.password}
                  </span>
                )}
              </div>
              <button
                type="submit"
                className="sa-btn sa-btn-block"
                disabled={authBusy}
              >
                {authBusy ? (
                  <>
                    <Spinner /> Signing in…
                  </>
                ) : (
                  "Sign in"
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={submitAuth} noValidate>
              <div className="sa-field">
                <label htmlFor="sa-reg-name">Full name</label>
                <input
                  id="sa-reg-name"
                  name="full_name"
                  type="text"
                  autoComplete="name"
                  placeholder="Ama Mensah"
                  required
                  value={registerData.full_name}
                  onChange={handleRegisterChange}
                  className={`sa-input${fieldErrors.full_name ? " invalid" : ""}`}
                  aria-invalid={fieldErrors.full_name ? true : undefined}
                  aria-describedby={
                    fieldErrors.full_name ? "sa-reg-name-err" : undefined
                  }
                />
                {fieldErrors.full_name && (
                  <span className="sa-err" id="sa-reg-name-err">
                    {fieldErrors.full_name}
                  </span>
                )}
              </div>
              <div className="sa-field">
                <label htmlFor="sa-reg-email">Email address</label>
                <input
                  id="sa-reg-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  required
                  value={registerData.email}
                  onChange={handleRegisterChange}
                  className={`sa-input${fieldErrors.email ? " invalid" : ""}`}
                  aria-invalid={fieldErrors.email ? true : undefined}
                  aria-describedby={
                    fieldErrors.email ? "sa-reg-email-err" : undefined
                  }
                />
                {fieldErrors.email && (
                  <span className="sa-err" id="sa-reg-email-err">
                    {fieldErrors.email}
                  </span>
                )}
              </div>
              <div className="sa-grid2">
                <div className="sa-field">
                  <label htmlFor="sa-reg-phone">Phone (optional)</label>
                  <input
                    id="sa-reg-phone"
                    name="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="+237 6 70 00 00 00"
                    value={registerData.phone}
                    onChange={handleRegisterChange}
                    className={`sa-input${fieldErrors.phone ? " invalid" : ""}`}
                    aria-invalid={fieldErrors.phone ? true : undefined}
                    aria-describedby={
                      fieldErrors.phone ? "sa-reg-phone-err" : undefined
                    }
                  />
                  {fieldErrors.phone && (
                    <span className="sa-err" id="sa-reg-phone-err">
                      {fieldErrors.phone}
                    </span>
                  )}
                </div>
                <div className="sa-field">
                  <label htmlFor="sa-reg-city">City (optional)</label>
                  <input
                    id="sa-reg-city"
                    name="city"
                    type="text"
                    autoComplete="address-level2"
                    placeholder="Douala"
                    value={registerData.city}
                    onChange={handleRegisterChange}
                    className={`sa-input${fieldErrors.city ? " invalid" : ""}`}
                    aria-invalid={fieldErrors.city ? true : undefined}
                    aria-describedby={
                      fieldErrors.city ? "sa-reg-city-err" : undefined
                    }
                  />
                  {fieldErrors.city && (
                    <span className="sa-err" id="sa-reg-city-err">
                      {fieldErrors.city}
                    </span>
                  )}
                </div>
              </div>
              <div className="sa-field">
                <label htmlFor="sa-reg-password">Password</label>
                <input
                  id="sa-reg-password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Choose a password"
                  required
                  value={registerData.password}
                  onChange={handleRegisterChange}
                  className={`sa-input${fieldErrors.password ? " invalid" : ""}`}
                  aria-invalid={fieldErrors.password ? true : undefined}
                  aria-describedby="sa-reg-password-hint"
                />
                <span className="sa-hint" id="sa-reg-password-hint">
                  Use at least 8 characters — not all numbers.
                </span>
                {fieldErrors.password && (
                  <span className="sa-err">{fieldErrors.password}</span>
                )}
              </div>
              <div className="sa-field">
                <label htmlFor="sa-reg-password-confirm">Confirm password</label>
                <input
                  id="sa-reg-password-confirm"
                  name="password_confirm"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Repeat your password"
                  required
                  value={registerData.password_confirm}
                  onChange={handleRegisterChange}
                  className={`sa-input${fieldErrors.password_confirm ? " invalid" : ""}`}
                  aria-invalid={
                    fieldErrors.password_confirm ? true : undefined
                  }
                  aria-describedby={
                    fieldErrors.password_confirm
                      ? "sa-reg-password-confirm-err"
                      : undefined
                  }
                />
                {fieldErrors.password_confirm && (
                  <span className="sa-err" id="sa-reg-password-confirm-err">
                    {fieldErrors.password_confirm}
                  </span>
                )}
              </div>
              <button
                type="submit"
                className="sa-btn sa-btn-block"
                disabled={authBusy}
              >
                {authBusy ? (
                  <>
                    <Spinner /> Creating account…
                  </>
                ) : (
                  "Create account"
                )}
              </button>
            </form>
          )}

          <p className="sa-auth-foot">
            {mode === "login" ? (
              <>
                New here?{" "}
                <button
                  type="button"
                  className="sa-linkbtn"
                  onClick={() => switchMode("register")}
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  className="sa-linkbtn"
                  onClick={() => switchMode("login")}
                >
                  Sign in
                </button>
              </>
            )}
          </p>
        </div>

        {mode === "register" && (
          <p className="sa-auth-note">
            <HugeiconsIcon icon={LockPasswordIcon} size={13} />
            Already ordered as a guest with this email? Your earlier orders will
            appear in your account automatically.
          </p>
        )}
        <Link href="/" className="sa-auth-back">
          <HugeiconsIcon icon={ArrowLeft01Icon} size={14} /> Continue shopping
        </Link>
      </main>
    );
  } else if (account) {
    const firstName = (account.full_name || "").trim().split(/\s+/)[0];
    const totalPages = Math.max(1, Math.ceil(ordersCount / 20));

    content = (
      <main className="sa-wrap">
        <div className="sa-hero">
          <div className="sa-hero-id">
            <div className="sa-avatar" aria-hidden="true">
              {initials(account.full_name || account.email)}
            </div>
            <div style={{ minWidth: 0 }}>
              <h1>{firstName ? `Hi, ${firstName}` : "Your account"}</h1>
              <p>
                {account.email}
                {account.phone ? ` · ${account.phone}` : ""}
                {account.city ? ` · ${account.city}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="sa-btn sa-btn-ghost sa-btn-sm"
            onClick={logout}
          >
            <HugeiconsIcon icon={Logout03Icon} size={15} /> Sign out
          </button>
        </div>

        <div className="sa-stats">
          <div className="sa-stat">
            <div className="sa-stat-label">
              <HugeiconsIcon icon={ShoppingBag03Icon} size={14} /> Orders
            </div>
            <div className="sa-stat-value">{account.order_count}</div>
            <div className="sa-stat-sub">
              At {theme?.name || account.store_name}
            </div>
          </div>
          <div className="sa-stat">
            <div className="sa-stat-label">
              <HugeiconsIcon icon={Wallet01Icon} size={14} /> Total spent
            </div>
            <div className="sa-stat-value">{money(account.total_spent)}</div>
            <div className="sa-stat-sub">Paid orders</div>
          </div>
          <div className="sa-stat">
            <div className="sa-stat-label">
              <HugeiconsIcon icon={Clock01Icon} size={14} /> Last order
            </div>
            <div className="sa-stat-value" style={{ fontSize: 16 }}>
              {account.last_order_at
                ? formatDate(account.last_order_at)
                : "No orders yet"}
            </div>
            <div className="sa-stat-sub">
              {account.last_order_at
                ? formatDateTime(account.last_order_at)
                : "Your order history will appear here"}
            </div>
          </div>
        </div>

        <section className="sa-panel" aria-label="Order history">
          <div className="sa-panel-head">
            <div>
              <h2>Your orders</h2>
              <p className="sa-panel-sub">
                {ordersCount > 0
                  ? `${ordersCount} order${ordersCount === 1 ? "" : "s"} at this shop`
                  : "Orders placed with this email appear here."}
              </p>
            </div>
            <button
              type="button"
              className="sa-btn sa-btn-ghost sa-btn-sm"
              onClick={() => refreshAll(true)}
              disabled={refreshing || ordersLoading}
            >
              {refreshing ? (
                <Spinner />
              ) : (
                <HugeiconsIcon icon={RefreshIcon} size={15} />
              )}
              Refresh
            </button>
          </div>

          {ordersLoading && orders.length === 0 ? (
            <div className="sa-order-loading">
              <Spinner size={24} />
              <span>Loading your orders…</span>
            </div>
          ) : ordersError ? (
            <div className="sa-empty">
              <div className="sa-empty-ic">
                <HugeiconsIcon icon={AlertCircleIcon} size={26} />
              </div>
              <h3>We could not load your orders</h3>
              <p>{ordersError}</p>
              <button
                type="button"
                className="sa-btn sa-btn-sm"
                onClick={() => loadOrders(ordersPage)}
              >
                Try again
              </button>
            </div>
          ) : orders.length === 0 ? (
            <div className="sa-empty">
              <div className="sa-empty-ic">
                <HugeiconsIcon icon={Package01Icon} size={28} />
              </div>
              <h3>No orders yet</h3>
              <p>
                When you place an order as {account.email}, it will show up here
                with its payment status.
              </p>
              <Link href="/shop" className="sa-btn sa-btn-sm">
                Start shopping
              </Link>
            </div>
          ) : (
            <>
              {orders.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  currency={currency}
                  expanded={expandedId === order.id}
                  onToggle={() =>
                    setExpandedId((prev) => (prev === order.id ? null : order.id))
                  }
                  onCheck={() => checkOrderStatus(order)}
                  onPay={() => payOrder(order)}
                  checking={checkingId === order.id}
                  paying={payingId === order.id}
                />
              ))}
              {totalPages > 1 && (
                <div className="sa-pager">
                  <span>
                    Page {ordersPage} of {totalPages}
                  </span>
                  <div className="sa-pager-btns">
                    <button
                      type="button"
                      className="sa-btn sa-btn-ghost sa-btn-sm"
                      disabled={ordersPage <= 1 || ordersLoading}
                      onClick={() => loadOrders(ordersPage - 1)}
                    >
                      <HugeiconsIcon icon={ArrowLeft01Icon} size={14} /> Previous
                    </button>
                    <button
                      type="button"
                      className="sa-btn sa-btn-ghost sa-btn-sm"
                      disabled={ordersPage >= totalPages || ordersLoading}
                      onClick={() => loadOrders(ordersPage + 1)}
                    >
                      Next <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        <p className="sa-help">
          Need help with an order? Contact{" "}
          {theme?.name || account.store_name}
          {theme?.merchant_email ? (
            <>
              {" "}
              at <a href={`mailto:${theme.merchant_email}`}>{theme.merchant_email}</a>.
            </>
          ) : (
            "."
          )}
        </p>
      </main>
    );
  } else {
    content = null;
  }

  return (
    <div className="sa" style={shellStyle}>
      <style>{CSS_TEXT}</style>
      {nav}
      {content}
    </div>
  );
}
