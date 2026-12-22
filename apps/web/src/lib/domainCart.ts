/**
 * The domain shopping cart shared between the public `/domains` page and the
 * dashboard checkout.
 *
 * A visitor can search on the marketing page before they have an account, so
 * the cart lives in localStorage and the dashboard reads it on mount. Prices
 * stored here are display hints only — the order endpoint re-quotes from Camoo
 * and its response is the amount actually charged.
 */

export type DomainCartKind = "register" | "transfer";

export interface DomainCartItem {
  domain: string;
  kind: DomainCartKind;
  /** Display hint from availability / price list; never used for charging. */
  price?: number | null;
  renew_price?: number | null;
  currency?: string;
}

const CART_KEY = "koraa_domain_cart";
const RESUME_KEY = "koraa:domain-resume";
const AUTH_CODE_PREFIX = "koraa_domain_auth:";
export const DOMAIN_CART_EVENT = "koraa:domain-cart";

function canUseStorage() {
  return typeof window !== "undefined";
}

export function readDomainCart(): DomainCartItem[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DomainCartItem =>
        !!item &&
        typeof item.domain === "string" &&
        (item.kind === "register" || item.kind === "transfer")
    );
  } catch {
    return [];
  }
}

export function writeDomainCart(items: DomainCartItem[]) {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(CART_KEY, JSON.stringify(items));
  } catch {
    // Storage can be disabled (private mode quota); the in-memory state in the
    // calling component still works for this page view.
  }
  window.dispatchEvent(new Event(DOMAIN_CART_EVENT));
}

export function addDomainToCart(item: DomainCartItem): DomainCartItem[] {
  const existing = readDomainCart();
  if (existing.some((row) => row.domain === item.domain && row.kind === item.kind)) {
    return existing;
  }
  const next = [...existing, item];
  writeDomainCart(next);
  return next;
}

export function removeDomainFromCart(domain: string, kind: DomainCartKind): DomainCartItem[] {
  const next = readDomainCart().filter(
    (row) => !(row.domain === domain && row.kind === kind)
  );
  writeDomainCart(next);
  return next;
}

export function clearDomainCart() {
  writeDomainCart([]);
}

/** Ask the login page to return to `/dashboard/domains?checkout=1` afterwards. */
export function markDomainCheckoutResume() {
  if (!canUseStorage()) return;
  try {
    window.sessionStorage.setItem(RESUME_KEY, "1");
  } catch {
    // ignore
  }
}

export function consumeDomainCheckoutResume(): boolean {
  if (!canUseStorage()) return false;
  try {
    const flag = window.sessionStorage.getItem(RESUME_KEY) === "1";
    if (flag) window.sessionStorage.removeItem(RESUME_KEY);
    return flag;
  } catch {
    return false;
  }
}

/**
 * A transfer authorization code is needed again at checkout, but keeping it in
 * localStorage would leave it on the device indefinitely. sessionStorage lasts
 * exactly as long as this tab's visit to the flow.
 */
export function stashTransferAuthCode(domain: string, code: string) {
  if (!canUseStorage()) return;
  try {
    window.sessionStorage.setItem(`${AUTH_CODE_PREFIX}${domain}`, code);
  } catch {
    // ignore
  }
}

export function peekTransferAuthCode(domain: string): string {
  if (!canUseStorage()) return "";
  try {
    return window.sessionStorage.getItem(`${AUTH_CODE_PREFIX}${domain}`) || "";
  } catch {
    return "";
  }
}

export function clearTransferAuthCode(domain: string) {
  if (!canUseStorage()) return;
  try {
    window.sessionStorage.removeItem(`${AUTH_CODE_PREFIX}${domain}`);
  } catch {
    // ignore
  }
}

export function takeTransferAuthCode(domain: string): string {
  const value = peekTransferAuthCode(domain);
  if (value) clearTransferAuthCode(domain);
  return value;
}
