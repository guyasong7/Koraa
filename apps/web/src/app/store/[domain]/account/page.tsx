import type { Metadata } from "next";
import { notFound } from "next/navigation";
import AccountClient from "./AccountClient";

/**
 * Never indexed.
 *
 * The account page renders one shopper's profile, orders and payment state.
 * A crawled copy is at best an empty sign-in form and at worst a cached
 * snapshot of someone else's order history, so it stays out of search and
 * out of caches.
 */
export const metadata: Metadata = {
  title: "Your account",
  robots: { index: false, follow: false, nocache: true },
};

export default async function AccountPage(props: {
  params: Promise<{ domain: string }>;
}) {
  const params = await props.params;
  const { domain } = params;

  if (!domain) {
    notFound();
  }

  return <AccountClient domain={domain} />;
}
