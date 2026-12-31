"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { CookieConsentDialog } from "./CookieConsentDialog";
import {
  PLATFORM_CONSENT_KEY,
  platformCookieChoice,
  rememberCookieChoice,
  type CookieChoice,
} from "@/lib/cookieConsent";
import { ROOT_DOMAIN } from "@/lib/rootDomain";

/**
 * Subdomains owned by the platform rather than a merchant — mirrors the
 * RESERVED set in `middleware.ts`, so opening `app.koraa.cm` or a Vercel
 * deployment gets the platform dialog, while `shop.koraa.cm` does not.
 */
const RESERVED_SUBDOMAINS = new Set([
  "www", "api", "app", "admin", "dashboard", "auth",
  "static", "cdn", "assets", "mail", "smtp", "ftp", "preview", "staging",
]);

/**
 * Whether this window is a platform surface that should mount the koraa.cm
 * consent dialog.
 *
 * The root layout is shared with storefronts, whose hostnames are rewritten to
 * `/store/[domain]` by middleware. On a merchant host the storefront layout
 * mounts its own dialog, so this one must stay silent; on `/store/*` paths the
 * storefront mount is also the owner even under a platform host (preview and
 * direct `/store/<slug>` links).
 */
function isPlatformSurface(pathname: string): boolean {
  if (pathname === "/store" || pathname.startsWith("/store/")) return false;

  const host = window.location.host.toLowerCase();
  const hostname = window.location.hostname.toLowerCase();
  const root = ROOT_DOMAIN.toLowerCase();

  if (host === root || host === `www.${root}` || host === `demo.${root}`) {
    return true;
  }

  if (host.endsWith(`.${root}`)) {
    const label = host.slice(0, -(root.length + 1));
    return label.includes(".") || RESERVED_SUBDOMAINS.has(label);
  }

  if (hostname.endsWith(".vercel.app")) return true;

  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "0.0.0.0" ||
    hostname === "[::1]" ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)
  );
}

/**
 * The cookie consent dialog for koraa.cm and its dashboard/auth surfaces.
 *
 * Mounted once in the root layout. It renders only after hydration, hides
 * itself on merchant storefront hosts and `/store/*` routes, and remembers the
 * visitor's answer across the whole platform under its own storage key.
 */
export default function PlatformCookieConsent() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !isPlatformSurface(pathname || "/")) {
      setOpen(false);
      return;
    }
    setOpen(platformCookieChoice() === null);
  }, [pathname]);

  const answer = (choice: CookieChoice) => {
    rememberCookieChoice(PLATFORM_CONSENT_KEY, choice);
    setOpen(false);
  };

  return (
    <CookieConsentDialog
      open={open}
      title="Cookies, with your permission"
      description="Essential cookies keep Koraa working, handling sign-in, preferences and security. Analytics cookies help us see how the platform is used so we can improve it. Allow cookies to accept analytics, or choose essential only to decline."
      links={[{ label: "Cookie & privacy policy", href: "/privacy#cookies" }]}
      acceptLabel="Allow cookies"
      declineLabel="Essential only"
      onAccept={() => answer("accepted")}
      onDecline={() => answer("declined")}
    />
  );
}
