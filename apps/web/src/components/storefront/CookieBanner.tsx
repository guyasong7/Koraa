"use client";
/**
 * Provider-bound cookie dialog for the dashboard preview.
 *
 * Published storefronts get their copy from `app/store/[domain]/layout.tsx`,
 * which mounts `StorefrontCookieDialog` outside every page's provider. The
 * preview is a sibling route with no `[domain]` layout, so it keeps this thin
 * adapter to read the previewed store and settings from context. `preview`
 * prevents a preview click from saving consent for the merchant's real shop.
 */
import { useStorefront } from "../StorefrontProvider";
import { useSiteSettings } from "./siteSettings";
import { StorefrontCookieDialog } from "./StorefrontCookieDialog";

export function CookieBanner() {
  const { store, isPreview } = useStorefront();
  const settings = useSiteSettings();

  return (
    <StorefrontCookieDialog
      slug={store.slug}
      storeName={store.name}
      settings={settings}
      preview={isPreview}
    />
  );
}
