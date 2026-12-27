import Link from "next/link";
import type { Metadata } from "next";
import LandingNavbar from "@/components/LandingNavbar";
import LandingMotion from "@/components/LandingMotion";
import SmoothScroll from "@/components/SmoothScroll";
import KoraaLogo from "@/components/KoraaLogo";
import { RAILS } from "@/components/RailLogos";
import "./landing.css";
import { absoluteUrl, jsonForScript, SITE_NAME, SITE_URL } from "@/lib/site";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Facebook02Icon,
  InstagramIcon,
  WhatsappIcon,
  NewTwitterIcon,
} from "@hugeicons/core-free-icons";

export const metadata: Metadata = {
  title: {
    absolute: "Koraa | Open your online shop in Cameroon",
  },
  description:
    "Koraa gives you a storefront, a checkout that takes MTN Mobile Money and Orange Money, and one dashboard to run it all. Free to start.",
  openGraph: {
    title: "Koraa | Open your online shop in Cameroon",
    description:
      "A storefront, mobile money checkout and one dashboard to run it all. Free to start.",
    type: "website",
    locale: "en_US",
    siteName: "Koraa",
  },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  "@id": `${SITE_URL}/#software`,
  name: SITE_NAME,
  url: SITE_URL,
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  description:
    "Koraa is a Cameroonian e-commerce platform that gives small businesses a storefront, mobile money checkout (MTN MoMo & Orange Money), and one dashboard to run it all.",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "XAF",
    description: "Free plan — one store, 50 products, mobile money checkout",
  },
  creator: {
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: SITE_NAME,
    url: SITE_URL,
    logo: `${SITE_URL}/koraa-logo.png`,
    contactPoint: {
      "@type": "ContactPoint",
      email: "support@koraa.cm",
      contactType: "customer support",
    },
  },
  sameAs: [],
};

const siteLinksSearchBox = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": `${SITE_URL}/#website`,
  name: SITE_NAME,
  url: SITE_URL,
  description:
    "The e-commerce platform built for Cameroonian businesses. Create your online store, accept mobile money, and sell anywhere.",
  potentialAction: {
    "@type": "SearchAction",
    target: `${absoluteUrl("/showcase")}?q={search_term_string}`,
    "query-input": "required name=search_term_string",
  },
};

/* Only real destinations. Anything that would 404 has been removed
   rather than pointed at "#". */
const FOOTER_COLUMNS = [
  {
    heading: "Product",
    links: [
      { label: "Features", href: "/#features" },
      { label: "Payments", href: "/#payments" },
      { label: "Pricing", href: "/#pricing" },
      { label: "Domains", href: "/domains" },
      { label: ".CM domains", href: "/domains/cm" },
      { label: "Templates", href: "/templates" },
      { label: "Showcase", href: "/showcase" },
    ],
  },
  {
    heading: "Get started",
    links: [
      { label: "Open a shop", href: "/auth/register" },
      { label: "Log in", href: "/auth/login" },
      { label: "Questions", href: "/#faq" },
    ],
  },
  {
    heading: "Contact",
    links: [
      { label: "support@koraa.cm", href: "mailto:support@koraa.cm" },
      { label: "sales@koraa.cm", href: "mailto:sales@koraa.cm" },
    ],
  },
  {
    heading: "Legal",
    links: [
      { label: "Privacy Policy", href: "/privacy" },
      { label: "Terms of Service", href: "/terms" },
    ],
  },
];

/* Named because they are what the checkout actually integrates — a factual
   trust signal in the place a footer usually carries payment badges, rather
   than logos of processors we do not use. The marks come from
   `RailLogos.tsx`, which is also what the payments section and the checkout
   illustration draw from. */

export default function LandingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonForScript(jsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonForScript(siteLinksSearchBox) }}
      />
      {/* The hero's opening states live in CSS, not in JS, so the copy cannot
          be painted at full size and then yanked back to animate. That means
          it has to be un-hidden for anyone whose GSAP will never run — this is
          the only reliable way to do it without a blocking script, and
          `next/script`'s beforeInteractive is documented as root-layout-only,
          which this is not. */}
      <noscript>
        <style>{`[data-hero],[data-draw],[data-rise],.lnav__logo path,.lnav__logo [data-logo="hat"]{opacity:1!important;transform:none!important}.lp-mark{--frame-o:1}`}</style>
      </noscript>

      <LandingNavbar />
      <SmoothScroll />
      <LandingMotion />
      <main>{children}</main>

      <footer className="lfoot">
        <div className="lp-wrap">
          <div className="lfoot__grid">
            <div className="lfoot__brand">
              <Link href="/" aria-label="Koraa home" className="lfoot__home">
                <KoraaLogo className="lfoot__logo" />
              </Link>
              <p className="lfoot__blurb">
                A Cameroonian commerce platform. Koraa gives small businesses a
                storefront, a checkout that takes mobile money, and one place to
                run both.
              </p>
              <div className="lfoot__rails">
                <h2 className="lfoot__rails-label" id="lfoot-rails">
                  Payments accepted
                </h2>
                <ul aria-labelledby="lfoot-rails">
                  {RAILS.map(({ label, Logo }) => (
                    <li key={label}>
                      <Logo className="lfoot__rail-logo" decorative />
                      {label}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {FOOTER_COLUMNS.map((col) => {
              const id = `lfoot-${col.heading.replace(/\s+/g, "-").toLowerCase()}`;
              return (
                <nav key={col.heading} aria-labelledby={id} className="lfoot__col">
                  <h2 id={id}>{col.heading}</h2>
                  <ul>
                    {col.links.map((l) => (
                      <li key={l.href}>
                        {l.href.startsWith("mailto:") ? (
                          <a href={l.href}>{l.label}</a>
                        ) : (
                          <Link href={l.href}>{l.label}</Link>
                        )}
                      </li>
                    ))}
                  </ul>
                </nav>
              );
            })}
          </div>

          <div className="lfoot__bottom">
            <div className="lfoot__bottom-text">
              <span>
                &copy; {new Date().getFullYear()} Koraa. All rights reserved.
              </span>
              <span>Priced and billed in CFA francs, by the year or the month.</span>
            </div>
            <div className="lfoot__socials">
              <a href="https://facebook.com" aria-label="Facebook" target="_blank" rel="noopener noreferrer">
                <HugeiconsIcon icon={Facebook02Icon} size={20} />
              </a>
              <a href="https://instagram.com" aria-label="Instagram" target="_blank" rel="noopener noreferrer">
                <HugeiconsIcon icon={InstagramIcon} size={20} />
              </a>
              <a href="https://whatsapp.com" aria-label="WhatsApp" target="_blank" rel="noopener noreferrer">
                <HugeiconsIcon icon={WhatsappIcon} size={20} />
              </a>
              <a href="https://twitter.com" aria-label="X (Twitter)" target="_blank" rel="noopener noreferrer">
                <HugeiconsIcon icon={NewTwitterIcon} size={20} />
              </a>
            </div>
          </div>
        </div>
      </footer>
    </>
  );
}
