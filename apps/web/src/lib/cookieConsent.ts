"use client";
/**
 * Cookie consent, kept in one place.
 *
 * Every visitor surface — the Koraa platform and every merchant storefront —
 * asks the same two questions in a bottom dialog: allow cookies, or keep only
 * what is essential. The answer lives in `localStorage`, not in a cookie: a
 * consent dialog that sets a cookie before you answer it would be doing the
 * thing it is asking about.
 *
 * The key is separate per shop (and a distinct platform key) so one shop's
 * answer never silently answers for another. A visitor who has not answered,
 * or whose browser blocks storage, reads as `null` and is asked again rather
 * than assumed to have agreed.
 */

export type CookieChoice = "accepted" | "declined";

/**
 * Fired on `window` when a visitor allows cookies.
 *
 * Storefront analytics listens for this to send the opening page view that was
 * held back while the dialog was open. The choice itself is read from storage,
 * so listeners never need the event detail.
 */
export const CONSENT_EVENT = "koraa:consent";

/** Storage key for koraa.cm itself. Separate from any merchant slug. */
export const PLATFORM_CONSENT_KEY = "koraa.platform.cookies";

/** Storage key for one storefront. */
export function storeConsentKey(slug: string): string {
  return `koraa.cookies.${slug}`;
}

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    // Private browsing or a browser configured to block storage.
    return null;
  }
}

/** Read one consent key. Unknown or unreadable values count as unanswered. */
export function readCookieChoice(key: string): CookieChoice | null {
  const store = storage();
  if (!store) return null;
  try {
    const value = store.getItem(key);
    return value === "accepted" || value === "declined" ? value : null;
  } catch {
    return null;
  }
}

/** Read the storefront answer for one shop. */
export function cookieChoice(slug: string): CookieChoice | null {
  return readCookieChoice(storeConsentKey(slug));
}

/** Read the platform answer for koraa.cm. */
export function platformCookieChoice(): CookieChoice | null {
  return readCookieChoice(PLATFORM_CONSENT_KEY);
}

/**
 * Save an answer and, when it is an acceptance, tell listeners that analytics
 * may start. Storage failures are swallowed: the dialog simply appears again
 * next visit, which is the safe failure direction.
 */
export function rememberCookieChoice(key: string, choice: CookieChoice): void {
  const store = storage();
  if (store) {
    try {
      store.setItem(key, choice);
    } catch {
      /* storage blocked — the answer still applies for this page view */
    }
  }
  if (choice === "accepted" && typeof window !== "undefined") {
    window.dispatchEvent(new Event(CONSENT_EVENT));
  }
}
