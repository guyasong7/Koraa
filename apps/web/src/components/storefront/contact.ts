/**
 * Contact and social-link helpers shared by storefront layouts and checkout.
 *
 * Everything here is pure so it can run during server rendering and inside the
 * standalone checkout page, which does not mount a StorefrontProvider. The
 * backend resolves `store.whatsapp` (store number, falling back to the
 * merchant account number) and publishes the remaining social links through
 * Site Settings; these helpers only turn them into safe hrefs.
 */
import type { SiteSettings, Store } from "../../types/storefront";

export interface SocialLinkItem {
  key: string;
  label: string;
  href: string;
}

/** Digits-only WhatsApp address for a `wa.me` link. */
export function whatsappDigits(raw: string | null | undefined): string {
  let digits = (raw || "").replace(/\D/g, "");
  // People sometimes type an international prefix as 00 instead of +.
  if (digits.startsWith("00")) digits = digits.slice(2);
  return digits;
}

/** A `wa.me` URL with an optional pre-filled message, or null without a number. */
export function whatsappUrl(
  raw: string | null | undefined,
  message?: string,
): string | null {
  const digits = whatsappDigits(raw);
  if (!digits) return null;
  const suffix = message ? `?text=${encodeURIComponent(message)}` : "";
  return `https://wa.me/${digits}${suffix}`;
}

/** `mailto:` href, or null when the shop has no email address. */
export function mailtoUrl(email: string | null | undefined): string | null {
  const value = (email || "").trim();
  return value ? `mailto:${value}` : null;
}

/** `tel:` href, keeping a leading plus and stripping spacing/dashes. */
export function telUrl(phone: string | null | undefined): string | null {
  const value = (phone || "").trim();
  if (!value) return null;
  const digits = value.replace(/[^\d+]/g, "");
  return digits ? `tel:${digits}` : null;
}

/**
 * Turn a stored URL into an absolute http(s) URL, refusing other schemes.
 *
 * The backend validates URL fields, but storefront contact fields have been
 * editable through more than one path; a `javascript:` href must never reach
 * an anchor even if a bad value slips through.
 */
function safeHref(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value) return null;
  if (value.startsWith("//")) return `https:${value}`;
  if (/^https?:\/\//i.test(value)) return value;
  // Any other explicit scheme is rejected rather than guessed at.
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
  return `https://${value}`;
}

/**
 * Every social profile the merchant configured, in a stable display order.
 *
 * Instagram and Facebook live as real Store columns; the rest live in Site
 * Settings. Both arrive already validated on the public payload.
 */
export function getSocialLinks(
  store: Pick<Store, "instagram" | "facebook">,
  settings: SiteSettings = {},
): SocialLinkItem[] {
  const candidates: Array<[string, string, unknown]> = [
    ["instagram", "Instagram", store.instagram],
    ["facebook", "Facebook", store.facebook],
    ["x", "X", settings.social_x],
    ["tiktok", "TikTok", settings.social_tiktok],
    ["youtube", "YouTube", settings.social_youtube],
    ["pinterest", "Pinterest", settings.social_pinterest],
    ["linkedin", "LinkedIn", settings.social_linkedin],
  ];
  const out: SocialLinkItem[] = [];
  for (const [key, label, raw] of candidates) {
    const href = safeHref(raw);
    if (href) out.push({ key, label, href });
  }
  return out;
}
