import type { Metadata } from "next";
import { LiveDashboard } from "@/components/LiveDashboard";

/**
 * Owner-only launch statistics.
 *
 * The page itself is deliberately unindexed and hidden from the sitemap; the
 * data behind it is served by owner-gated API endpoints, and LiveDashboard
 * verifies the signed-in account before rendering anything.
 */
export const metadata: Metadata = {
  title: "Platform stats",
  description: "Private platform operations dashboard.",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

export default function StatsPage() {
  return <LiveDashboard />;
}
