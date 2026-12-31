import type { Metadata, Viewport } from "next";
import { Inter, Outfit, Poppins, Lato, Raleway, Nunito, Newsreader, Red_Hat_Text } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import Providers from "@/components/Providers";
import PlatformCookieConsent from "@/components/PlatformCookieConsent";
import { SITE_NAME, SITE_URL } from "@/lib/site";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const outfit = Outfit({ subsets: ["latin"], variable: "--font-outfit" });

/*
 * The other storefront faces.
 *
 * StorefrontConfig has offered six fonts since it was written, but only
 * Inter and Outfit were ever loaded — a merchant who picked Poppins got
 * `font-family: Poppins, sans-serif` against a document that had never
 * heard of Poppins, so their shop silently rendered in the system sans.
 * All eight are declared here so the choice means something.
 *
 * preload: false because these are opt-in: Koraa's own chrome uses Inter
 * and Outfit, and a route that never names Raleway should not spend a
 * request on it. Dropping the preload link leaves the @font-face rule in
 * place, so the file is fetched the moment a storefront or a Blueprint
 * type specimen actually asks for it.
 *
 * Poppins and Lato are not variable fonts, so their weights have to be
 * enumerated. Lato has no 500/600/800 — the storefront asks for those and
 * the browser picks the nearest of what is listed. Newsreader and Red Hat
 * Text are variable fonts, so declaring a single face covers the range.
 *
 * Every option is written out per call. next/font resolves these at build
 * time by statically reading the call site, so it rejects a spread or a
 * shared options object outright ("Unexpected spread") — the repetition is
 * required, not an oversight.
 */
const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
  preload: false,
  variable: "--font-poppins",
});
const lato = Lato({
  subsets: ["latin"],
  weight: ["400", "700", "900"],
  display: "swap",
  preload: false,
  variable: "--font-lato",
});
const raleway = Raleway({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-raleway",
});
const nunito = Nunito({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-nunito",
});
const newsreader = Newsreader({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-newsreader",
});
const redHatText = Red_Hat_Text({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-red-hat-text",
});

const FONT_VARS = [inter, outfit, poppins, lato, raleway, nunito, newsreader, redHatText]
  .map((f) => f.variable)
  .join(" ");

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Koraa | Open your online shop in Cameroon",
    template: "%s | Koraa",
  },
  description:
    "Koraa is the e-commerce platform built for Cameroonian businesses. Create your online store, accept MTN Mobile Money & Orange Money, and manage everything from one dashboard. Free to start.",
  keywords: [
    "ecommerce",
    "cameroon",
    "online store",
    "sell online",
    "koraa",
    "storefront",
    "koraa Cameroon",
    "mobile money",
    "MTN MoMo",
    "Orange Money",
    "digital store",
    "buea",
    "douala",
    "yaounde",
  ],
  openGraph: {
    title: "Koraa | Open your online shop in Cameroon",
    description:
      "Create your online store, accept MTN Mobile Money & Orange Money, and manage everything from one dashboard. Free to start.",
    url: SITE_URL,
    siteName: SITE_NAME,
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Koraa | Open your online shop in Cameroon",
    description:
      "Create your online store, accept MTN Mobile Money & Orange Money, and manage everything from one dashboard. Free to start.",
    creator: "@reconraven0x",
  },
  robots: {
    index: true,
    follow: true,
    nocache: true,
    googleBot: {
      index: true,
      follow: true,
      "max-snippet": -1,
      "max-image-preview": "large",
      "max-video-preview": -1,
    },
  },
};


export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${FONT_VARS} antialiased`}
        style={{
          background: "var(--surface-950)",
          color: "var(--text-primary)",
          margin: 0,
          padding: 0,
        }}
      >
        <Providers>{children}</Providers>
        <Analytics />
        <PlatformCookieConsent />
      </body>
    </html>
  );
}
