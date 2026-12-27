import { SITE_URL } from "@/lib/site";

const PRIVATE_PATHS = [
  "/dashboard",
  "/dashboard/",
  "/auth",
  "/auth/",
  "/api/",
  "/stats",
  "/stats/",
  "/_/",
];

const CONTENT_SIGNAL = "search=yes,ai-input=yes,ai-train=yes,use=full";

/**
 * AI crawlers, search indexers and user-triggered fetchers. They are named
 * explicitly so it is unambiguous they may index public pages, while the
 * private platform routes stay off-limits.
 */
const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "anthropic-ai",
  "Google-Extended",
  "Applebot-Extended",
  "PerplexityBot",
  "Perplexity-User",
  "CCBot",
  "Amazonbot",
  "Bytespider",
  "Meta-ExternalAgent",
  "Meta-ExternalFetcher",
  "FacebookBot",
  "DuckAssistBot",
  "MistralAI-User",
  "cohere-ai",
  "cohere-training-data-crawler",
  "AI2Bot",
  "Ai2Bot-Dolma",
  "Diffbot",
  "ImagesiftBot",
  "Omgilibot",
  "YouBot",
  "Timpibot",
  "Webzio-Extended",
  "img2dataset",
  "FriendlyCrawler",
  "PanguBot",
  "Kangaroo Bot",
];

const CONTENT_SIGNAL_NOTICE = `# As a condition of accessing this website, you agree to abide by the following
# content signals:

# (a)  If a Content-Signal = yes, you may collect content for the corresponding
#      use.
# (b)  If a Content-Signal = no, you may not collect content for the
#      corresponding use.
# (c)  If the website operator does not include a Content-Signal for a
#      corresponding use, the website operator neither grants nor restricts
#      permission via Content-Signal with respect to the corresponding use.

# The content signals and their meanings are:

# search:   building a search index and providing search results (e.g., returning
#           hyperlinks and short excerpts from your website's contents). Search does not
#           include providing AI-generated search summaries.
# ai-input: inputting content into one or more AI models (e.g., retrieval
#           augmented generation, grounding, or other real-time taking of content for
#           generative AI search answers).
# ai-train: training or fine-tuning AI models.
# use:      how AI systems may consume the content (immediate, reference, or full).

# ANY RESTRICTIONS EXPRESSED VIA CONTENT SIGNALS ARE EXPRESS RESERVATIONS OF
# RIGHTS UNDER ARTICLE 4 OF THE EUROPEAN UNION DIRECTIVE 2019/790 ON COPYRIGHT
# AND RELATED RIGHTS IN THE DIGITAL SINGLE MARKET.`;

function ruleGroup(agent: string): string {
  return [
    `User-agent: ${agent}`,
    `Content-Signal: ${CONTENT_SIGNAL}`,
    "Allow: /",
    ...PRIVATE_PATHS.map((path) => `Disallow: ${path}`),
    "Crawl-delay: 1",
  ].join("\n");
}

export function GET() {
  const body =
    [
      CONTENT_SIGNAL_NOTICE,
      ruleGroup("*"),
      `# AI Crawlers\n${AI_CRAWLERS.map(ruleGroup).join("\n\n")}`,
      `Host: ${SITE_URL}\nSitemap: ${SITE_URL}/sitemap.xml`,
    ].join("\n\n") + "\n";

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  });
}
