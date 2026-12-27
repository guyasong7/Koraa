import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getStorefrontByDomain } from "@/lib/api";
import { buildStorefrontMetadata, lockedStorefrontMetadata } from "@/lib/storefrontSeo";
import { StorefrontProvider } from "@/components/StorefrontProvider";
import { ShopRenderer } from "@/components/storefront/ShopRenderer";
import { StorefrontJsonLd } from "@/components/storefront/StorefrontJsonLd";
import { StoreGate } from "@/components/storefront/StoreGate";
import type { GatePayload } from "@/components/storefront/StoreGate";
import type { StorefrontData } from "@/types/storefront";

type Payload = (StorefrontData & { locked?: undefined }) | GatePayload;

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

  return buildStorefrontMetadata(payload, "/shop");
}

export default async function ShopPage(props: {
  params: Promise<{ domain: string }>;
}) {
  const params = await props.params;
  const { domain } = params;
  const storefront: Payload | null = await getStorefrontByDomain(domain);

  if (!storefront) {
    notFound();
  }

  if (isLocked(storefront)) {
    return <StoreGate payload={storefront} />;
  }

  return (
    <>
      <StorefrontJsonLd data={storefront} path="/shop" />
      <StorefrontProvider initialData={storefront} isPreview={false}>
        <ShopRenderer />
      </StorefrontProvider>
    </>
  );
}
