import type { Metadata } from "next";
import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowUpRight01Icon,
  GlobalIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { getDomainPrices, type DomainPriceRow } from "@/lib/api";
import { absoluteUrl, jsonForScript, SITE_NAME, SITE_URL } from "@/lib/site";
import DomainsClient from "./DomainsClient";

const PAGE_PATH = "/domains";
const PAGE_URL = absoluteUrl(PAGE_PATH);
const PAGE_TITLE = "Buy a Domain Name in Cameroon | .CM & .COM Domains | Koraa";
const PAGE_DESCRIPTION =
  "Buy a domain name in Cameroon with Koraa. Search live availability and XAF prices for .cm, .com, .africa, .shop and more, then register or transfer with WHOIS privacy, DNS control and Mobile Money checkout.";

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  keywords: [
    "domain purchase Cameroon",
    "buy domain in Cameroon",
    "domain registration Cameroon",
    ".cm domain",
    "buy .cm domain",
    "register .cm domain",
    "best .cm domains",
    "Cameroon domain names",
    "domain name Cameroon",
    "Koraa domains",
  ],
  alternates: { canonical: PAGE_PATH },
  openGraph: {
    title: "Buy a Domain Name in Cameroon | .CM & .COM Domains",
    description:
      "Search live domain availability and XAF prices in Cameroon for .cm, .com, .africa and more. Register or transfer with Koraa.",
    url: PAGE_PATH,
    siteName: SITE_NAME,
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Buy a Domain Name in Cameroon | Koraa",
    description:
      "Search live domain availability and XAF prices for .cm, .com, .africa and more in Cameroon.",
  },
};

export const revalidate = 900;

function fmt(amount: number | null | undefined, currency = "XAF"): string {
  if (amount === null || amount === undefined) return "—";
  return `${Number(amount).toLocaleString("en-GB")} ${currency}`;
}

function buildFaqs(cm: DomainPriceRow | null) {
  const cmPrice = cm
    ? `${fmt(cm.register_price, cm.currency)} per year`
    : "clear, transparent pricing in CFA francs (XAF)";
  return [
    {
      q: "How do I buy a domain name in Cameroon?",
      a: "Search for your brand or business name above to check live availability across .cm, .com, .africa, .shop and other extensions. Add an available domain to your cart, sign in to your Koraa account if you have not already, and complete checkout in CFA francs (XAF).",
    },
    {
      q: "How much does a .cm domain cost in Cameroon?",
      a: `Registering a .cm domain with Koraa costs ${cmPrice}, with the exact price shown before you pay. Renewal and transfer prices are displayed in the live extension price list on this page and in your cart.`,
    },
    {
      q: "Can I register a .cm domain with Koraa?",
      a: "Yes. .cm is Cameroon's country-code top-level domain and one of the extensions Koraa sells. Search your name, choose .cm from the extension list and add it to your cart. You can also visit our dedicated .cm domain page for a step-by-step guide and .cm pricing.",
    },
    {
      q: "Should I choose a .cm or a .com domain?",
      a: "A .cm domain is the local choice for businesses serving Cameroon: it signals that your shop is based here and is easy for local customers to recognise. A .com domain works well if you also sell internationally. Many businesses register both and point them at the same Koraa storefront.",
    },
    {
      q: "Can I transfer my existing domain to Koraa?",
      a: "Yes. Open the Transfer a domain option above, enter the domain and its authorization (EPP) code from your current registrar, and check whether it is transferable. Make sure the domain is unlocked and past any 60-day transfer lock before starting.",
    },
    {
      q: "What can I do with my domain after buying it?",
      a: "You can connect the domain to a Koraa storefront, manage nameservers, DNS records and DNSSEC from the domain dashboard, turn WHOIS privacy on or off, and control auto-renewal and transfer locking from the same account.",
    },
    {
      q: "How can I pay for a domain registered in Cameroon?",
      a: "Domain orders are priced and charged in CFA francs (XAF) using the Mobile Money payment methods available at checkout in your Koraa dashboard. Your order is confirmed once the payment is approved on your phone.",
    },
  ];
}

export default async function DomainsPage() {
  const prices = await getDomainPrices();
  const cm =
    prices?.tlds?.find((row) => row.tld === "cm" && !row.hidden) ?? null;
  const faqs = buildFaqs(cm);

  const webPageLd = {
    "@type": "WebPage",
    "@id": `${PAGE_URL}#webpage`,
    url: PAGE_URL,
    name: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
    inLanguage: "en",
    isPartOf: { "@id": `${SITE_URL}/#website` },
    about: { "@id": `${PAGE_URL}#service` },
    breadcrumb: { "@id": `${PAGE_URL}#breadcrumb` },
  };

  const serviceLd: Record<string, unknown> = {
    "@type": "Service",
    "@id": `${PAGE_URL}#service`,
    name: "Domain name registration in Cameroon",
    serviceType: "Domain registration and transfer",
    description:
      "Register or transfer .cm, .com, .africa, .shop and other domain extensions in Cameroon with live availability and XAF pricing.",
    provider: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
    areaServed: { "@type": "Country", name: "Cameroon" },
    url: PAGE_URL,
  };
  if (cm) {
    serviceLd.offers = {
      "@type": "Offer",
      price: cm.register_price,
      priceCurrency: cm.currency || "XAF",
      url: absoluteUrl("/domains/cm"),
      description: ".cm domain registration per year",
      availability: "https://schema.org/InStock",
    };
  }

  const breadcrumbLd = {
    "@type": "BreadcrumbList",
    "@id": `${PAGE_URL}#breadcrumb`,
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: SITE_URL,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Domain names in Cameroon",
        item: PAGE_URL,
      },
    ],
  };

  const faqLd = {
    "@type": "FAQPage",
    "@id": `${PAGE_URL}#faq`,
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };

  const visiblePrices = (prices?.tlds ?? []).filter((row) => !row.hidden);
  const itemListLd = visiblePrices.length
    ? {
        "@type": "ItemList",
        "@id": `${PAGE_URL}#extensions`,
        name: "Domain extensions and prices in Cameroon",
        itemListElement: visiblePrices.map((row, index) => ({
          "@type": "ListItem",
          position: index + 1,
          item: {
            "@type": "Product",
            name: `.${row.tld} domain registration`,
            brand: { "@type": "Brand", name: SITE_NAME },
            offers: {
              "@type": "Offer",
              price: row.register_price,
              priceCurrency: row.currency || "XAF",
              url: PAGE_URL,
            },
          },
        })),
      }
    : null;

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      webPageLd,
      breadcrumbLd,
      serviceLd,
      faqLd,
      ...(itemListLd ? [itemListLd] : []),
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonForScript(jsonLd) }}
      />
      <DomainsClient
        initialPrices={prices}
        initialExt="all"
        heroEyebrow="Domain registration in Cameroon"
        heroTitle="Buy a domain name in Cameroon"
        heroSubtitle="Search live availability and prices in XAF across .cm, .com, .africa, .shop and more — then register or transfer and connect the domain to your Koraa storefront."
      >
        {/* ── Why Koraa for domains ── */}
        <section
          className="lp-section lp-section--tight dm-seo"
          aria-labelledby="why-buy-domain"
        >
          <div className="dm-body">
            <div className="lp-head">
              <p className="lp-eyebrow">Domains in Cameroon</p>
              <h2 className="lp-display lp-h2" id="why-buy-domain">
                Buy your domain where your shop is built
              </h2>
              <p className="lp-lead">
                Koraa is a Cameroonian commerce platform, so domain
                registration is made for local businesses: prices in CFA
                francs, Mobile Money checkout, and one dashboard that connects
                your domain straight to your online store.
              </p>
            </div>

            <div className="dm-seo__grid">
              <article className="dm-seo__card">
                <span className="dm-seo__icon" aria-hidden="true">
                  <HugeiconsIcon icon={GlobalIcon} size={20} strokeWidth={2} />
                </span>
                <h3 className="lp-display">Local .cm domains</h3>
                <p>
                  Register Cameroon&apos;s national domain extension, or
                  choose .com, .africa, .shop, .store and more for a name that
                  fits your brand.
                </p>
              </article>
              <article className="dm-seo__card">
                <span className="dm-seo__icon" aria-hidden="true">
                  <HugeiconsIcon icon={Tick02Icon} size={20} strokeWidth={2} />
                </span>
                <h3 className="lp-display">Clear XAF prices</h3>
                <p>
                  See live registration, renewal and transfer prices in CFA
                  francs before you add a domain to your cart. No hidden
                  currency conversion at checkout.
                </p>
              </article>
              <article className="dm-seo__card">
                <span className="dm-seo__icon" aria-hidden="true">
                  <HugeiconsIcon
                    icon={ArrowUpRight01Icon}
                    size={20}
                    strokeWidth={2}
                  />
                </span>
                <h3 className="lp-display">DNS and store control</h3>
                <p>
                  Manage nameservers, DNS records and DNSSEC, switch WHOIS
                  privacy on or off, and connect the domain to a Koraa store
                  from one account.
                </p>
              </article>
            </div>

            <div className="dm-callout">
              <div>
                <h3 className="lp-display lp-h3">
                  Looking specifically for a .cm domain?
                </h3>
                <p>
                  {cm
                    ? `.cm domains register from ${fmt(
                        cm.register_price,
                        cm.currency
                      )}/year with Koraa.`
                    : ".cm is Cameroon's country-code domain extension."}{" "}
                  See our .cm domain guide, pricing and tips for choosing the
                  best .cm domain for your business.
                </p>
              </div>
              <Link
                href="/domains/cm"
                className="lp-btn lp-btn--primary"
              >
                Buy a .cm domain in Cameroon
                <HugeiconsIcon
                  icon={ArrowUpRight01Icon}
                  size={17}
                  aria-hidden="true"
                />
              </Link>
            </div>
          </div>
        </section>

        {/* ── FAQ ── */}
        <section
          className="lp-section lp-section--tight dm-seo"
          aria-labelledby="domain-faq"
        >
          <div className="dm-body">
            <div className="lp-head lp-head--center">
              <p className="lp-eyebrow">Questions</p>
              <h2 className="lp-display lp-h2" id="domain-faq">
                Domain registration in Cameroon: FAQ
              </h2>
            </div>
            <div className="dm-faq">
              {faqs.map((faq) => (
                <details key={faq.q}>
                  <summary>{faq.q}</summary>
                  <p>{faq.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </DomainsClient>
    </>
  );
}
