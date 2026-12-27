"use client";
import React from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import {
  Facebook02Icon,
  InstagramIcon,
  Link01Icon,
  Linkedin01Icon,
  NewTwitterIcon,
  PinterestIcon,
  TiktokIcon,
  WhatsappIcon,
  YoutubeIcon,
} from "@hugeicons/core-free-icons";
import type { SiteSettings, Store } from "../../types/storefront";
import { getSocialLinks, type SocialLinkItem } from "./contact";

/**
 * One compact, branded icon per configured social profile.
 *
 * Shared by storefront layouts and the classic footer so a profile added in
 * Site Settings appears everywhere without turning the footer into a row of
 * text links. The label stays in `aria-label`/`title` for screen readers and
 * hover hints; only the icon is visible.
 */
const SOCIAL_ICONS: Record<string, IconSvgElement> = {
  instagram: InstagramIcon,
  facebook: Facebook02Icon,
  x: NewTwitterIcon,
  twitter: NewTwitterIcon,
  tiktok: TiktokIcon,
  youtube: YoutubeIcon,
  pinterest: PinterestIcon,
  linkedin: Linkedin01Icon,
  whatsapp: WhatsappIcon,
  email: Link01Icon,
  mail: Link01Icon,
  link: Link01Icon,
};

function iconFor(key: string): IconSvgElement {
  return SOCIAL_ICONS[key.toLowerCase()] ?? Link01Icon;
}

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
    <div className={className} role="list" aria-label="Social media and contact links">
      {links.map(({ key, label, href }) => (
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={label}
          title={label}
          role="listitem"
        >
          <HugeiconsIcon icon={iconFor(key)} size={17} strokeWidth={1.8} aria-hidden="true" />
        </a>
      ))}
    </div>
  );
}
