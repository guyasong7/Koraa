/**
 * Layout names and descriptions, with no component imports.
 *
 * Kept separate from `registry.ts` on purpose: the dashboard's layout picker
 * needs the labels but must not pull six storefront layout modules into the
 * dashboard bundle to get them.
 *
 * Labels mirror `StorefrontConfig.Layout` in
 * `backend/apps/storefront/models.py` — keep the two in step.
 */
import type { StorefrontLayout } from "../../types/storefront";

export interface LayoutChoice {
  key: StorefrontLayout;
  label: string;
  description: string;
}

export const LAYOUT_CHOICES: LayoutChoice[] = [
  { key: "classic",     label: "Classic",     description: "Banner hero, product grid, about block." },
  { key: "editorial",   label: "Editorial",   description: "Full-bleed lookbook, large portrait tiles." },
  { key: "boutique",    label: "Boutique",    description: "Split hero with a filtered catalogue sidebar." },
  { key: "wigs",        label: "Wigs & Hair", description: "Salon lookbook with arched portraits and texture tiles." },
  { key: "skincare",    label: "Skincare",    description: "Calm routine-led layout with concern tiles and a daily edit." },
  { key: "accessories", label: "Accessories", description: "Collection cover, mosaic edits and compact shelves." },
  { key: "menu",        label: "Menu",        description: "Tabbed price list, with hours and a call-to-order bar." },
  { key: "techgrid",    label: "Technical",   description: "Dense spec cards with filter rail." },
  { key: "showcase",    label: "Showcase",    description: "Typographic tiles for products with no photos." },
  { key: "service",     label: "Service",     description: "Centred hero and a list of offerings." },
  { key: "home",        label: "Home & Living", description: "Calm split hero, room tiles and a considered product grid." },
  { key: "crafts",      label: "Handmade & Crafts", description: "Artisan split hero, stitched craft tiles and a maker story." },
  { key: "digital",     label: "Digital",     description: "Instant-download library with file counts and a dense list." },
  { key: "perfume",     label: "Perfume",     description: "White and red maison with product rails and fragrance tiles." },
  { key: "runway",      label: "Runway",      description: "Luxury fashion campaign with product rails, edit tiles and a dark footer." },
];
