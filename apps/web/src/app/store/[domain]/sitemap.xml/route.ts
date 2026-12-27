/**
 * `/sitemap.xml` for a storefront host.
 *
 * The robots.txt the backend writes ends with a `Sitemap:` line, so this has to
 * exist or every shop advertises a 404 to the crawlers it just invited.
 *
 * It lists the pages a storefront actually has — the home page and the
 * catalogue at `/shop`. Products open in a dialog on the catalogue rather than
 * on pages of their own, and `/checkout`, `/account` and download links are
 * disallowed or private, so they do not belong here.
 *
 * URLs use the shop's canonical origin (the verified custom domain when one is
 * connected, otherwise its Koraa subdomain) rather than the request host, so a
 * shop reachable on both hostnames points crawlers at one address.
 *
 * A locked or unresolvable shop gets an empty (but valid) sitemap rather than a
 * 404, since a crawler that has been pointed here should be told "nothing to
 * index", not "something is broken".
 */
import { after } from "next/server";
import { getStorefrontByDomain } from "@/lib/api";
import { storefrontOrigin } from "@/lib/rootDomain";
import { flushServerLogs, serverLog } from "@/lib/posthog-logs";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function xml(urls: Array<{ loc: string; lastmod?: string }>) {
  const body = urls
    .map(
      u =>
        `  <url><loc>${escapeXml(u.loc)}</loc>${u.lastmod ? `<lastmod>${escapeXml(u.lastmod)}</lastmod>` : ""}</url>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ domain: string }> },
) {
  const { domain } = await context.params;

  const headers = {
    "Content-Type": "application/xml; charset=utf-8",
    "Cache-Control": "public, max-age=600, s-maxage=600",
  };

  const payload = await getStorefrontByDomain(domain);
  if (!payload || payload.locked) {
    serverLog("info", "storefront sitemap.xml: shop locked or unresolved, serving empty sitemap", {
      route: "/store/[domain]/sitemap.xml",
      locked: Boolean(payload?.locked),
    });
    after(flushServerLogs);
    return new Response(xml([]), { status: 200, headers });
  }

  const origin = storefrontOrigin(payload.store);
  const updatedAt: unknown = payload.config?.updated_at;
  const lastmod =
    typeof updatedAt === "string" && !Number.isNaN(Date.parse(updatedAt))
      ? updatedAt
      : undefined;

  return new Response(
    xml([
      { loc: `${origin}/`, lastmod },
      { loc: `${origin}/shop`, lastmod },
    ]),
    { status: 200, headers },
  );
}
