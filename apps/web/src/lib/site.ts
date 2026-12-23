/**
 * The production site origin, without a trailing slash.
 *
 * `apps/web/vercel.json` permanently redirects the apex `koraa.cm` to
 * `www.koraa.cm`, so the www host is the canonical origin every metadata,
 * sitemap, robots and JSON-LD URL should use. Sharing one constant keeps
 * canonical tags and crawl hints from drifting back to the apex.
 */
export const SITE_URL = "https://www.koraa.cm";
export const SITE_NAME = "Koraa";

export function absoluteUrl(path = "/"): string {
  if (!path || path === "/") return SITE_URL;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

/** JSON for a `<script type="application/ld+json">` block, `<` escaped. */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
