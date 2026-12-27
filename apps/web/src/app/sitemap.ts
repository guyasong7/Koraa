import type { MetadataRoute } from "next";
import { getSitemapTemplates } from "@/lib/api";
import { SITE_URL } from "@/lib/site";

/**
 * Public pages only.
 *
 * Mirrors `robots.txt`: dashboard, auth, stats and `/api/*` are off-limits and
 * deliberately absent, and `/pricing` is omitted because it redirects to the
 * pricing section on the home page (`/#pricing`) rather than being a canonical
 * document of its own.
 *
 * Frequencies and priorities follow the public site's shape: the home page
 * leads, product surfaces (domains, templates, showcase) sit just below it,
 * and legal pages are refreshed rarely and rank lowest. Static pages have no
 * `lastmod` because there is no per-page modified timestamp to report
 * honestly; template entries do, taken from the marketplace record.
 */
const STATIC_PAGES: MetadataRoute.Sitemap = [
  {
    url: SITE_URL,
    changeFrequency: "weekly",
    priority: 1,
  },
  {
    url: `${SITE_URL}/domains`,
    changeFrequency: "weekly",
    priority: 0.9,
  },
  {
    url: `${SITE_URL}/domains/cm`,
    changeFrequency: "weekly",
    priority: 0.9,
  },
  {
    url: `${SITE_URL}/templates`,
    changeFrequency: "weekly",
    priority: 0.8,
  },
  {
    url: `${SITE_URL}/showcase`,
    changeFrequency: "weekly",
    priority: 0.8,
  },
  {
    url: `${SITE_URL}/privacy`,
    changeFrequency: "yearly",
    priority: 0.3,
  },
  {
    url: `${SITE_URL}/terms`,
    changeFrequency: "yearly",
    priority: 0.3,
  },
];

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const templates = await getSitemapTemplates();

  const templatePages: MetadataRoute.Sitemap = (templates ?? [])
    .filter((template) => Boolean(template.slug))
    .map((template) => ({
      url: `${SITE_URL}/templates/${encodeURIComponent(template.slug)}`,
      lastModified: template.published_at ?? template.created_at,
      changeFrequency: "monthly",
      priority: 0.7,
    }));

  return [...STATIC_PAGES, ...templatePages];
}
