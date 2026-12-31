import AppProviders from "@/components/AppProviders";
import { StorefrontCookieDialog } from "@/components/storefront/StorefrontCookieDialog";
import { getStorefrontByDomain } from "@/lib/api";
import type { SiteSettings } from "@/types/storefront";

type StorefrontLayoutPayload = {
  store?: { slug?: string; name?: string };
  settings?: SiteSettings;
};

/**
 * Mounts the data and notification providers for the storefronts, and the one
 * cookie consent dialog every storefront page shares.
 *
 * The providers are not in the root layout any more — see
 * `components/Providers.tsx`. A storefront needs them because
 * `StorefrontRenderer`'s newsletter form and the checkout both raise toasts,
 * and neither works without a `<Toaster>` above it.
 *
 * The dialog lives here rather than in `StorefrontRenderer` so the home page,
 * `/shop`, checkout, account, download links and the passcode gate all ask the
 * same question once. It portals itself to `<body>`, so the layout still has no
 * wrapper element around the merchant's template.
 */
export default async function StoreLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ domain: string }>;
}) {
  const { domain } = await params;
  const payload = (await getStorefrontByDomain(domain)) as
    | StorefrontLayoutPayload
    | null;
  const store = payload?.store;
  const slug = typeof store?.slug === "string" ? store.slug : "";
  const storeName = typeof store?.name === "string" ? store.name : "";

  return (
    <AppProviders>
      {children}
      {slug && (
        <StorefrontCookieDialog
          slug={slug}
          storeName={storeName}
          settings={payload?.settings}
        />
      )}
    </AppProviders>
  );
}
