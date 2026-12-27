import { jsonForScript } from "@/lib/site";
import { buildStorefrontJsonLd, type StorefrontPath } from "@/lib/storefrontSeo";
import type { StorefrontData } from "@/types/storefront";

/**
 * Structured data for a public storefront page.
 *
 * Rendered as a plain script tag in the page body rather than through
 * `next/script`: JSON-LD is data, not executable code, and a native tag is
 * present in the server-rendered HTML a crawler reads.
 */
export function StorefrontJsonLd({
  data,
  path = "/",
}: {
  data: StorefrontData;
  path?: StorefrontPath;
}) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: jsonForScript(buildStorefrontJsonLd(data, path)),
      }}
    />
  );
}
