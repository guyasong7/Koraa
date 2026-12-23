import type { Metadata } from "next";
import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowUpRight01Icon,
  GlobalIcon,
  ShieldIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { getDomainPrices, type DomainPriceRow } from "@/lib/api";
import { absoluteUrl, jsonForScript, SITE_NAME, SITE_URL } from "@/lib/site";
import DomainsClient from "../DomainsClient";

const PAGE_PATH = "/domains/cm";
const PAGE_URL = absoluteUrl(PAGE_PATH);
const PAGE_TITLE = "Buy a .CM Domain in Cameroon | Best .CM Domains | Koraa";
const PAGE_DESCRIPTION =
  "Buy a .cm domain in Cameroon with Koraa. Check live .cm availability, see transparent XAF registration and renewal prices, and manage WHOIS privacy, DNS and your storefront from one dashboard.";

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  keywords: [
    "buy .cm domain",
    ".cm domain Cameroon",
    "register .cm domain",
    ".cm domain registration",
    "best .cm domains",
    "best sellers for .cm domains",
    ".cm domains Cameroon",
    "Cameroon domain names",
    "domain .cm prix",
    "domain purchase Cameroon",
  ],
  alternates: { canonical: PAGE_PATH },
  openGraph: {
    title: "Buy a .CM Domain in Cameroon | Best .CM Domains | Koraa",
    description:
      "Check live .cm availability and XAF prices, then register your .cm domain with Koraa in Cameroon.",
    url: PAGE_PATH,
    siteName: SITE_NAME,
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Buy a .CM Domain in Cameroon | Koraa",
    description:
      "Check live .cm availability and XAF prices, then register your .cm domain with Koraa.",
  },
};

export const revalidate = 900;

function fmt(amount: number | null | undefined, currency = "XAF"): string {
  if (amount === null || amount === undefined) return "—";
  return `${Number(amount).toLocaleString("en-GB")} ${currency}`;
}

function buildFaqs(cm: DomainPriceRow | null) {
  const register = cm
    ? `${fmt(cm.register_price, cm.currency)} per year`
    : "the live XAF price shown above";
  const renew = cm
    ? `${fmt(cm.renew_price, cm.currency)} per year`
    : "the renewal price shown above";
  const transfer = cm
    ? `${fmt(cm.transfer_price, cm.currency)}`
    : "the transfer price shown above";

  return [
    {
      q: "How much does a .cm domain cost in Cameroon?",
      a: `A .cm domain costs ${register} to register with Koraa. Renewal is ${renew}, and transferring an existing .cm domain to Koraa costs ${transfer}. All prices are shown in CFA francs (XAF) and confirmed at checkout.`,
    },
    {
      q: "How do I buy a .cm domain in Cameroon?",
      a: "Search for your name in the search box above with .cm selected. Pick an available domain and add it to your cart, sign in or create your free Koraa account, then complete checkout in XAF. After payment and registration complete, the domain appears in your dashboard.",
    },
    {
      q: "Can I pay for a .cm domain with Mobile Money?",
      a: "Yes. Domain orders are paid in CFA francs (XAF) using the Mobile Money options offered at checkout in your Koraa dashboard. Payment is confirmed after you approve the prompt on your phone.",
    },
    {
      q: "What makes the best .cm domains?",
      a: "The best .cm domains are short, easy to spell and closely tied to your business or brand. A memorable name that customers can type from memory or radio is more valuable than a long string of keywords. If your preferred .cm name is taken, try a clear variation and check the matching .com as well.",
    },
    {
      q: "Is a .cm domain better than a .com for a Cameroon business?",
      a: "For a business mainly serving customers in Cameroon, a .cm domain immediately signals that you are local and makes your web address easier to recognise. A .com domain can help if you also sell internationally. Many businesses register both and point them at the same Koraa storefront.",
    },
    {
      q: "Can I transfer an existing .cm domain to Koraa?",
      a: "Yes. Open the Transfer a domain option above, enter your domain and the authorization (EPP) code from your current registrar, and check whether it can be transferred. The domain should be unlocked and past any 60-day transfer lock before you start.",
    },
    {
      q: "What can I do with my .cm domain after registering it?",
      a: "You can connect the domain to your Koraa storefront, manage nameservers, DNS records and DNSSEC, turn WHOIS privacy on or off, and control auto-renewal and transfer locking from your domain dashboard.",
    },
  ];
}

export default async function CmDomainsPage() {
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
    name: ".cm domain registration in Cameroon",
    serviceType: "Domain name registration",
    description:
      "Register, renew or transfer a .cm domain in Cameroon with live availability and XAF pricing from Koraa.",
    provider: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
    areaServed: { "@type": "Country", name: "Cameroon" },
    url: PAGE_URL,
  };
  if (cm) {
    serviceLd.offers = {
      "@type": "Offer",
      price: cm.register_price,
      priceCurrency: cm.currency || "XAF",
      url: PAGE_URL,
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
        item: absoluteUrl("/domains"),
      },
      {
        "@type": "ListItem",
        position: 3,
        name: ".CM domains",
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

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [webPageLd, breadcrumbLd, serviceLd, faqLd],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonForScript(jsonLd) }}
      />
      <DomainsClient
        initialPrices={prices}
        initialExt="cm"
        heroEyebrow="Best .cm domains in Cameroon"
        heroTitle="Buy a .cm domain in Cameroon"
        heroSubtitle="Secure your .cm domain — Cameroon's national domain extension — with live availability, clear XAF prices and a checkout built for local businesses."
      >
        {/* ── .cm pricing ── */}
        <section
          className="lp-section lp-section--tight dm-seo"
          id="cm-pricing"
          aria-labelledby="cm-pricing-title"
        >
          <div className="dm-body">
            <div className="lp-head">
              <p className="lp-eyebrow">.cm pricing in XAF</p>
              <h2 className="lp-display lp-h2" id="cm-pricing-title">
                How much does a .cm domain cost in Cameroon?
              </h2>
              <p className="lp-lead">
                {cm
                  ? `Register a .cm domain for ${fmt(
                      cm.register_price,
                      cm.currency
                    )} per year. Renewals are ${fmt(
                      cm.renew_price,
                      cm.currency
                    )} per year, and transfers cost ${fmt(
                      cm.transfer_price,
                      cm.currency
                    )}.`
                  : "Check the live .cm price in the extension price list above. All domain prices are shown in CFA francs (XAF) and confirmed before you pay."}
              </p>
            </div>

            <div className="dm-price-cards">
              <div className="dm-price-card dm-price-card--featured">
                <p className="dm-price-card__label">Register .cm</p>
                <p className="dm-price-card__value">
                  {cm ? fmt(cm.register_price, cm.currency) : "Live price"}
                </p>
                <p className="dm-price-card__sub">
                  {cm ? "First year registration" : "Shown in the price list above"}
                </p>
              </div>
              <div className="dm-price-card">
                <p className="dm-price-card__label">Renew .cm</p>
                <p className="dm-price-card__value">
                  {cm ? fmt(cm.renew_price, cm.currency) : "Live price"}
                </p>
                <p className="dm-price-card__sub">
                  {cm ? "Per year after registration" : "Shown in the price list above"}
                </p>
              </div>
              <div className="dm-price-card">
                <p className="dm-price-card__label">Transfer .cm</p>
                <p className="dm-price-card__value">
                  {cm ? fmt(cm.transfer_price, cm.currency) : "Live price"}
                </p>
                <p className="dm-price-card__sub">
                  Move an existing .cm domain to Koraa
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ── Why .cm ── */}
        <section
          className="lp-section lp-section--tight dm-seo"
          aria-labelledby="why-cm"
        >
          <div className="dm-body">
            <div className="lp-head">
              <p className="lp-eyebrow">A local domain for local customers</p>
              <h2 className="lp-display lp-h2" id="why-cm">
                Why choose a .cm domain for your Cameroon business?
              </h2>
              <p className="lp-lead">
                .cm is the country-code top-level domain for Cameroon. It
                tells customers straight away that your business is local, and
                it gives you a shorter, more memorable option when the .com
                name you want is already taken.
              </p>
            </div>

            <div className="dm-seo__grid">
              <article className="dm-seo__card">
                <span className="dm-seo__icon" aria-hidden="true">
                  <HugeiconsIcon icon={GlobalIcon} size={20} strokeWidth={2} />
                </span>
                <h3 className="lp-display">Local trust and recognition</h3>
                <p>
                  A .cm address is instantly recognisable in Cameroon and
                  makes your shop look established to local customers.
                </p>
              </article>
              <article className="dm-seo__card">
                <span className="dm-seo__icon" aria-hidden="true">
                  <HugeiconsIcon icon={Tick02Icon} size={20} strokeWidth={2} />
                </span>
                <h3 className="lp-display">More good names available</h3>
                <p>
                  Short, brandable names are often still open under .cm even
                  when the matching .com is already registered.
                </p>
              </article>
              <article className="dm-seo__card">
                <span className="dm-seo__icon" aria-hidden="true">
                  <HugeiconsIcon icon={ShieldIcon} size={20} strokeWidth={2} />
                </span>
                <h3 className="lp-display">Full domain controls</h3>
                <p>
                  Manage nameservers, DNS records, DNSSEC, WHOIS privacy,
                  auto-renewal and transfer locking from your Koraa dashboard.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* ── Choosing a name ── */}
        <section
          className="lp-section lp-section--tight dm-seo"
          aria-labelledby="choose-cm-domain"
        >
          <div className="dm-body">
            <div className="lp-head">
              <p className="lp-eyebrow">Best .cm domains</p>
              <h2 className="lp-display lp-h2" id="choose-cm-domain">
                How to choose the best .cm domain name
              </h2>
              <p className="lp-lead">
                The best .cm domain for your business is one customers can
                remember and spell after hearing it once. Keep these tips in
                mind before you search.
              </p>
            </div>

            <ul className="dm-tips">
              <li>
                <strong>Start with your business name</strong>
                Your existing shop or brand name is usually the easiest domain
                for customers to remember and trust.
              </li>
              <li>
                <strong>Keep it short and easy to say</strong>
                Aim for a name that works on a phone call, a radio spot or a
                flyer without needing to spell it out twice.
              </li>
              <li>
                <strong>Avoid hyphens and numbers</strong>
                Plain words are easier to type and less likely to be misheard
                or mistyped by customers.
              </li>
              <li>
                <strong>Add a local keyword only if it helps</strong>
                A city or product word can make your purpose clear, but do not
                force keywords into a name that becomes hard to remember.
              </li>
              <li>
                <strong>Check the matching .com too</strong>
                If the .com is available and fits your budget, registering both
                helps protect your brand online. Compare all extensions on the{" "}
                <Link href="/domains">domain names page</Link>.
              </li>
              <li>
                <strong>Avoid other companies&apos; trademarks</strong>
                Do not register a name that copies a brand you do not own or
                have permission to use.
              </li>
            </ul>
          </div>
        </section>

        {/* ── How to register ── */}
        <section
          className="lp-section lp-section--tight dm-seo"
          aria-labelledby="how-register-cm"
        >
          <div className="dm-body">
            <div className="lp-head">
              <p className="lp-eyebrow">Step by step</p>
              <h2 className="lp-display lp-h2" id="how-register-cm">
                How to register a .cm domain in Cameroon
              </h2>
            </div>
            <ol className="dm-steps">
              <li>
                <strong>Search your name with .cm selected.</strong> Use the
                search box above — .cm is already preselected on this page — to
                check live availability.
              </li>
              <li>
                <strong>Add an available .cm domain to your cart.</strong> The
                registration price in XAF is shown next to the domain.
              </li>
              <li>
                <strong>Sign in or create a free Koraa account.</strong> Your
                domain cart carries over to the dashboard checkout.
              </li>
              <li>
                <strong>Complete checkout in XAF.</strong> Pay with the Mobile
                Money option available at checkout and approve it on your
                phone.
              </li>
              <li>
                <strong>Connect the domain to your shop.</strong> Once
                registration completes, the domain appears in your dashboard
                where you can manage DNS, nameservers and WHOIS privacy, and
                link it to your Koraa storefront.
              </li>
            </ol>
            <div className="dm-callout">
              <div>
                <h3 className="lp-display lp-h3">
                  Need a different extension?
                </h3>
                <p>
                  Compare live prices and availability for .com, .africa,
                  .shop, .store and more on the main domain registration page.
                </p>
              </div>
              <Link href="/domains" className="lp-btn lp-btn--primary">
                Compare all extensions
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
          aria-labelledby="cm-faq-title"
        >
          <div className="dm-body">
            <div className="lp-head lp-head--center">
              <p className="lp-eyebrow">Questions</p>
              <h2 className="lp-display lp-h2" id="cm-faq-title">
                .cm domain registration: FAQ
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
