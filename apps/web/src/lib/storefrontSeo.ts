/**
 * Storefront search metadata and structured data.
 *
 * One source for both the home page and `/shop` so canonical URLs, hreflang
 * and Open Graph tags cannot drift apart between the two. Search metadata
 * comes from the merchant's SEO fields; social metadata comes from the Social
 * Sharing panel, falling back to the SEO copy. Open Graph has to be server
 * rendered — chat apps and crawlers do not run the page's JavaScript.
 */
import type { Metadata } from "next";

import { getSocialLinks } from "@/components/storefront/contact";
import { storefrontOrigin } from "@/lib/rootDomain";
import type {
  SiteSettings,
  Store,
  StorefrontData,
  StorefrontProduct,
} from "@/types/storefront";

export type StorefrontPath = "/" | "/shop";

type StorefrontSeoInput = Pick<StorefrontData, "store" | "settings"> & {
  products?: StorefrontProduct[];
};

/** Open Graph expects language_TERRITORY; the settings offer bare codes. */
const OG_LOCALES: Record<string, string> = {
  en: "en_US",
  fr: "fr_FR",
  pt: "pt_PT",
  ar: "ar_AR",
  sw: "sw_KE",
  ha: "ha_NG",
  yo: "yo_NG",
  ig: "ig_NG",
  am: "am_ET",
  zu: "zu_ZA",
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Trim to a meta-description length without cutting a word in half. */
function clamp(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const atSpace = cut.lastIndexOf(" ");
  const body = atSpace > max * 0.6 ? cut.slice(0, atSpace) : cut;
  return `${body.trimEnd()}…`;
}

/** An absolute http(s) image URL, resolving a relative asset path. */
function resolveAsset(value: unknown, origin: string): string | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  try {
    if (/^https?:\/\//i.test(raw)) return new URL(raw).toString();
    return new URL(raw, `${origin}/`).toString();
  } catch {
    return undefined;
  }
}

function languageCodes(settings: SiteSettings): string[] {
  const selected = Array.isArray(settings.languages) ? settings.languages : [];
  const codes = [text(settings.default_language), ...selected.map(text)].filter(Boolean);
  return Array.from(new Set(codes));
}

function storeDescription(store: Store): string {
  return clamp(
    text(store.seo_description) ||
      text(store.tagline) ||
      text(store.description) ||
      `Shop ${store.name} online.`,
    160,
  );
}

function storeTitle(store: Store, path: StorefrontPath): string {
  // Storefront tabs carry the shop name alone on both pages.
  if (path === "/shop") return store.name;
  return text(store.seo_title) || store.name;
}

function pageDescription(store: Store, path: StorefrontPath): string {
  const base = storeDescription(store);
  if (path !== "/shop") return base;
  return clamp(`Shop all products from ${store.name}. ${base}`, 160);
}

/**
 * Metadata for a locked/passcode-protected storefront.
 *
 * The gate page is all a crawler can reach, so it must not be indexed: a
 * search result leading to a passcode prompt is worse than no result.
 */
export function lockedStorefrontMetadata(store: {
  name: string;
  favicon?: string | null;
}): Metadata {
  return {
    title: { absolute: store.name },
    robots: { index: false, follow: false },
    icons: store.favicon ? { icon: store.favicon } : undefined,
  };
}

/** Metadata for a public storefront page. */
export function buildStorefrontMetadata(
  data: StorefrontSeoInput,
  path: StorefrontPath = "/",
): Metadata {
  const { store } = data;
  const settings = data.settings ?? {};
  const origin = storefrontOrigin(store);
  const pageUrl = path === "/shop" ? `${origin}/shop` : `${origin}/`;

  const title = storeTitle(store, path);
  const description = pageDescription(store, path);

  // Search listings use the merchant's SEO fields; social cards use the
  // Social Sharing fields, falling back to the search copy when left blank.
  const socialTitle = text(settings.social_title) || title;
  const socialDescription = text(settings.social_description) || description;

  const image = resolveAsset(store.social_image || store.logo, origin);
  const favicon = resolveAsset(store.favicon, origin);
  const card = settings.twitter_card === "summary" ? "summary" : "summary_large_image";

  const languages = languageCodes(settings);
  const defaultLanguage = text(settings.default_language) || "en";
  const ogLocale = OG_LOCALES[defaultLanguage];
  const alternateLocale = languages
    .filter((code) => code !== defaultLanguage)
    .map((code) => OG_LOCALES[code])
    .filter((value): value is string => Boolean(value));

  const verification: NonNullable<Metadata["verification"]> = {};
  const googleVerification = text(settings.google_site_verification);
  const bingVerification = text(settings.bing_site_verification);
  if (googleVerification) verification.google = googleVerification;
  if (bingVerification) verification.other = { "msvalidate.01": bingVerification };

  const other: Record<string, string> = {};
  const pinterestVerification = text(settings.pinterest_verify);
  if (pinterestVerification) other["p:domain_verify"] = pinterestVerification;

  const alternates: Metadata["alternates"] = { canonical: pageUrl };
  if (languages.length > 1) {
    // Koraa does not translate copy or route locales to separate URLs: every
    // declared language is this same page. Absolute URLs matter here because
    // the root metadataBase points at Koraa's marketing site, not the shop.
    alternates.languages = {
      ...Object.fromEntries(languages.map((code) => [code, pageUrl])),
      "x-default": pageUrl,
    };
  }

  return {
    metadataBase: new URL(origin),
    // Absolute so the root `%s | Koraa` template does not append the platform
    // name to a title the merchant already wrote to fit a search result.
    title: { absolute: title },
    description,
    icons: favicon ? { icon: favicon } : undefined,
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-snippet": -1,
        "max-image-preview": "large",
        "max-video-preview": -1,
      },
    },
    alternates,
    openGraph: {
      title: socialTitle,
      description: socialDescription,
      url: pageUrl,
      siteName: store.name,
      type: "website",
      ...(ogLocale ? { locale: ogLocale } : {}),
      ...(alternateLocale.length ? { alternateLocale } : {}),
      images: image ? [{ url: image, alt: store.name }] : undefined,
    },
    twitter: {
      card,
      title: socialTitle,
      description: socialDescription,
      images: image ? [image] : undefined,
    },
    verification: Object.keys(verification).length ? verification : undefined,
    other: Object.keys(other).length ? other : undefined,
  };
}

function productNode(
  product: StorefrontProduct,
  store: Store,
  origin: string,
  shopUrl: string,
): Record<string, unknown> {
  const description = text(product.short_description) || text(product.description);
  const images = (product.images?.length
    ? product.images
    : product.image
      ? [product.image]
      : []
  )
    .map((value) => resolveAsset(value, origin))
    .filter((value): value is string => Boolean(value));

  return {
    "@type": "Product",
    name: product.name,
    ...(description ? { description: clamp(description, 500) } : {}),
    ...(images.length === 1
      ? { image: images[0] }
      : images.length
        ? { image: images }
        : {}),
    ...(product.category?.name ? { category: product.category.name } : {}),
    brand: { "@type": "Brand", name: store.name },
    offers: {
      "@type": "Offer",
      // Products open in a dialog on the catalogue rather than on page-per-
      // product URLs, so the catalogue is the honest landing page.
      url: shopUrl,
      price: product.base_price,
      priceCurrency: store.currency || "XAF",
      availability: product.in_stock
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
    },
  };
}

/**
 * The JSON-LD graph for a storefront page: the shop as an OnlineStore, the
 * catalogue products as an ItemList of Products, and a breadcrumb on `/shop`.
 */
export function buildStorefrontJsonLd(
  data: StorefrontSeoInput,
  path: StorefrontPath = "/",
): Record<string, unknown> {
  const { store, products = [] } = data;
  const settings = data.settings ?? {};
  const origin = storefrontOrigin(store);
  const homeUrl = `${origin}/`;
  const shopUrl = `${origin}/shop`;
  const pageUrl = path === "/shop" ? shopUrl : homeUrl;

  const logo = resolveAsset(store.logo, origin);
  const image = resolveAsset(store.social_image || store.logo, origin);
  const sameAs = getSocialLinks(store, settings).map((link) => link.href);

  const storeNode: Record<string, unknown> = {
    "@type": "OnlineStore",
    "@id": `${homeUrl}#store`,
    name: store.name,
    url: homeUrl,
    description:
      text(store.description) || text(store.tagline) || storeDescription(store),
    ...(logo ? { logo } : {}),
    ...(image ? { image } : {}),
    ...(text(store.email) ? { email: text(store.email) } : {}),
    ...(text(store.phone) ? { telephone: text(store.phone) } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };

  const featured = products.filter((product) => product.is_featured);
  const listed =
    path === "/shop"
      ? products
      : (featured.length ? featured : products).slice(0, 12);
  const productNodes = listed.map((product) =>
    productNode(product, store, origin, shopUrl),
  );

  const graph: Array<Record<string, unknown>> = [storeNode];

  if (productNodes.length) {
    graph.push({
      "@type": "ItemList",
      "@id": `${pageUrl}#products`,
      name:
        path === "/shop"
          ? `${store.name} products`
          : `Featured products from ${store.name}`,
      numberOfItems: productNodes.length,
      itemListElement: productNodes.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        item,
      })),
    });
  }

  if (path === "/shop") {
    graph.push({
      "@type": "BreadcrumbList",
      "@id": `${shopUrl}#breadcrumb`,
      itemListElement: [
        { "@type": "ListItem", position: 1, name: store.name, item: homeUrl },
        { "@type": "ListItem", position: 2, name: "Shop", item: shopUrl },
      ],
    });
  }

  return { "@context": "https://schema.org", "@graph": graph };
}
