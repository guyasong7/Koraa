"use client";

import { useEffect, useState } from "react";

import type { SiteSettings } from "@/types/storefront";
import {
  cookieChoice,
  rememberCookieChoice,
  storeConsentKey,
  type CookieChoice,
} from "@/lib/cookieConsent";
import {
  CookieConsentDialog,
  type CookieDialogLink,
} from "../CookieConsentDialog";

const KORAA_PRIVACY_URL = "https://www.koraa.cm/privacy#cookies";

function policyLinks(settings?: SiteSettings | null): CookieDialogLink[] {
  const links: CookieDialogLink[] = [];
  const cookiePolicy =
    typeof settings?.cookie_policy_url === "string"
      ? settings.cookie_policy_url.trim()
      : "";
  const privacyPolicy =
    typeof settings?.privacy_policy_url === "string"
      ? settings.privacy_policy_url.trim()
      : "";

  if (cookiePolicy) {
    links.push({ label: "Cookie policy", href: cookiePolicy });
  }
  if (privacyPolicy) {
    links.push({ label: "Privacy policy", href: privacyPolicy });
  }
  if (links.length === 0) {
    links.push({ label: "Privacy & cookie policy", href: KORAA_PRIVACY_URL });
  }
  return links;
}

/**
 * The cookie dialog for a published storefront.
 *
 * Mounted by `app/store/[domain]/layout.tsx` from the server-fetched store, so
 * the home page, /shop, checkout, account, downloads and the passcode gate all
 * get exactly one copy. The answer is stored per shop under
 * `koraa.cookies.<slug>`; analytics reads that same key and refuses to send
 * anything until it says "accepted".
 *
 * In the dashboard preview the dialog is shown without persisted storage and
 * is never tracked, so a merchant can see the design without answering it for
 * a visitor.
 */
export function StorefrontCookieDialog({
  slug,
  storeName,
  settings,
  preview = false,
}: {
  slug: string;
  storeName: string;
  settings?: SiteSettings | null;
  preview?: boolean;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!slug) {
      setOpen(false);
      return;
    }
    // Read after mount: localStorage does not exist on the server, and
    // rendering before reading would flash the dialog at returning visitors.
    setOpen(preview || cookieChoice(slug) === null);
  }, [slug, preview]);

  const answer = (choice: CookieChoice) => {
    if (!preview) rememberCookieChoice(storeConsentKey(slug), choice);
    setOpen(false);
  };

  const customText =
    typeof settings?.cookie_banner_text === "string"
      ? settings.cookie_banner_text.trim()
      : "";
  const name = storeName.trim() || "this shop";
  const description =
    customText ||
    `We use essential cookies and local storage to keep your cart, checkout and account working. With your permission, we also measure visits to help ${name} improve its shop.`;

  return (
    <CookieConsentDialog
      open={open}
      title="Cookies, with your permission"
      description={description}
      links={policyLinks(settings)}
      acceptLabel="Allow cookies"
      declineLabel="Essential only"
      onAccept={() => answer("accepted")}
      onDecline={() => answer("declined")}
    />
  );
}
