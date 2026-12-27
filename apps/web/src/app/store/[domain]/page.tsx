import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getStorefrontByDomain } from "@/lib/api";
import { buildStorefrontMetadata, lockedStorefrontMetadata } from "@/lib/storefrontSeo";
import { StorefrontProvider } from "@/components/StorefrontProvider";
import { StorefrontRenderer } from "@/components/StorefrontRenderer";
import { StorefrontJsonLd } from "@/components/storefront/StorefrontJsonLd";
import { StoreGate } from "@/components/storefront/StoreGate";
import type { GatePayload } from "@/components/storefront/StoreGate";
import type { StorefrontData } from "@/types/storefront";

type Payload = (StorefrontData & { locked?: undefined }) | GatePayload;

/** A locked shop returns 200 with `locked` set, rather than a 404. */
function isLocked(payload: Payload): payload is GatePayload {
  return typeof (payload as GatePayload).locked === "string";
}

export async function generateMetadata(props: {
  params: Promise<{ domain: string }>;
}): Promise<Metadata> {
  const { domain } = await props.params;
  const payload: Payload | null = await getStorefrontByDomain(domain);

  if (!payload) {
    return {
      title: "Shop not found",
      robots: { index: false, follow: false },
    };
  }

  if (isLocked(payload)) {
    return lockedStorefrontMetadata(payload.store);
  }

  return buildStorefrontMetadata(payload, "/");
}

export default async function StorefrontPage(props: {
  params: Promise<{ domain: string }>;
}) {
  const params = await props.params;
  const { domain } = params;
  const storefront: Payload | null = await getStorefrontByDomain(domain);

  if (!storefront) {
    notFound();
  }

  // Private or passcode-protected. The API decides this — enforcing it here as
  // well would only add a second place to get it wrong — and returns a 200 so
  // that a protected shop is not confused with one that does not exist.
  if (isLocked(storefront)) {
    return <StoreGate payload={storefront} />;
  }

  return (
    <>
      <StorefrontJsonLd data={storefront} path="/" />
      <StorefrontProvider initialData={storefront} isPreview={false}>
        <StorefrontRenderer />
      </StorefrontProvider>
    </>
  );
}
