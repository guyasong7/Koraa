"use client";
import React from "react";
import type { SiteSettings, Store } from "../../types/storefront";
import { getSocialLinks, type SocialLinkItem } from "./contact";

/**
 * The shop's configured social profiles as a row of compact links.
 *
 * Shared by the classic footer and the food/menu footer so a profile added in
 * Site Settings appears on every storefront layout, not only the one that
 * happens to have its own social markup. Renders nothing when no profile is
 * set, so an empty row never leaves a gap.
 */
export function SocialLinks({
  store,
  settings,
  className = "sf-footer-social",
  extraLinks = [],
}: {
  store: Pick<Store, "instagram" | "facebook">;
  settings?: SiteSettings;
  className?: string;
  extraLinks?: SocialLinkItem[];
}) {
  const links = [...getSocialLinks(store, settings ?? {}), ...extraLinks];
  if (links.length === 0) return null;

  return (
    <div className={className}>
      {links.map(({ key, label, href }) => (
        <a key={key} href={href} target="_blank" rel="noopener noreferrer">
          {label}
        </a>
      ))}
    </div>
  );
}
