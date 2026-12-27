"use client";
/**
 * Skincare — clinical calm, routine-led.
 *
 * Built for the skincare vertical rather than a recolored grid: a centred hero
 * with a framed campaign image and a three-step ritual strip, concern tiles
 * that borrow product imagery, a daily edit with one lead formula beside a
 * short list, and a quiet product grid. The promo block becomes a soft
 * consultation callout wired to WhatsApp or the shop's contact address.
 */
import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useStorefront } from "../../StorefrontProvider";
import type { StorefrontProduct } from "../../../types/storefront";
import type { LayoutModule } from "../registry";
import {
  EmptyCatalog,
  HeroSlideshowControls,
  PinSaveButton,
  ProductMedia,
  SectionProps,
  StockNote,
  applyFacet,
  bool,
  deriveFacets,
  formatPrice,
  str,
  useCardAction,
  useFacet,
  useHeroSlides,
  useQuickViewTrigger,
} from "../shared";
import { mailtoUrl, whatsappUrl } from "../contact";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  Mail01Icon,
  ShoppingBag03Icon,
} from "@hugeicons/core-free-icons";

const styles = `
.sf-l-skincare .sf-sk-eyebrow { display: inline-block; font-size: 11px; font-weight: 800; letter-spacing: .22em; text-transform: uppercase; color: var(--sf-primary); margin-bottom: 16px; }

/* Centred hero with campaign frame and ritual strip */
.sf-l-skincare .sf-sk-hero { position: relative; padding: 76px 24px 0; background: linear-gradient(180deg, color-mix(in srgb, var(--sf-secondary) 72%, var(--sf-bg)) 0%, var(--sf-bg) 86%); }
.sf-l-skincare .sf-sk-hero-top { max-width: 760px; margin: 0 auto; text-align: center; }
.sf-l-skincare .sf-sk-h { font-size: clamp(36px, 4.8vw, 64px); line-height: 1.04; font-weight: 800; letter-spacing: -.03em; margin-bottom: 20px; }
.sf-l-skincare .sf-sk-sub { font-size: 17px; line-height: 1.75; opacity: .7; max-width: 54ch; margin: 0 auto 30px; }
.sf-l-skincare .sf-sk-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin-bottom: 44px; }
.sf-l-skincare .sf-sk-cta, .sf-l-skincare .sf-sk-ghost { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 14px 28px; border-radius: 9999px; font-family: inherit; font-size: 14px; font-weight: 800; text-decoration: none; cursor: pointer; transition: filter .15s, transform .15s, border-color .15s, color .15s, background .15s; }
.sf-l-skincare .sf-sk-cta { background: var(--sf-primary); color: #fff; border: 1px solid var(--sf-primary); }
.sf-l-skincare .sf-sk-cta:hover { filter: brightness(1.08); transform: translateY(-1px); }
.sf-l-skincare .sf-sk-ghost { background: transparent; color: var(--sf-text); border: 1px solid color-mix(in srgb, var(--sf-text) 20%, transparent); }
.sf-l-skincare .sf-sk-ghost:hover { border-color: var(--sf-primary); color: var(--sf-primary); }
.sf-l-skincare .sf-sk-hero-media { position: relative; max-width: 1240px; margin: 0 auto; aspect-ratio: 16/7; min-height: 260px; border-radius: 28px; overflow: hidden; background: linear-gradient(140deg, color-mix(in srgb, var(--sf-primary) 26%, var(--sf-bg)), color-mix(in srgb, var(--sf-accent) 28%, var(--sf-secondary))); box-shadow: 0 24px 60px -30px rgba(16, 32, 26, .35); }
.sf-l-skincare .sf-sk-hero-media img { width: 100%; height: 100%; object-fit: cover; display: block; }
.sf-l-skincare .sf-sk-hero-badge { position: absolute; left: 22px; bottom: 22px; display: inline-flex; align-items: center; gap: 8px; padding: 10px 16px; border-radius: 9999px; background: color-mix(in srgb, var(--sf-bg) 92%, transparent); color: var(--sf-text); backdrop-filter: blur(8px); font-size: 12px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; }
.sf-l-skincare .sf-sk-hero-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--sf-primary); }

.sf-l-skincare .sf-sk-ritual { max-width: 1240px; margin: 0 auto; padding: 26px 0 72px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.sf-l-skincare .sf-sk-step { background: var(--sf-bg); border: 1px solid color-mix(in srgb, var(--sf-text) 9%, transparent); border-radius: 18px; padding: 22px 24px; display: flex; gap: 16px; align-items: flex-start; box-shadow: 0 12px 30px -24px rgba(16, 32, 26, .35); }
.sf-l-skincare .sf-sk-step-no { flex-shrink: 0; width: 34px; height: 34px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; background: color-mix(in srgb, var(--sf-primary) 12%, var(--sf-bg)); color: var(--sf-primary); font-size: 12px; font-weight: 800; letter-spacing: .04em; }
.sf-l-skincare .sf-sk-step strong { display: block; font-size: 15px; font-weight: 800; margin-bottom: 4px; }
.sf-l-skincare .sf-sk-step span { display: block; font-size: 13px; line-height: 1.55; opacity: .62; }

.sf-l-skincare .sf-sk-sec { max-width: 1240px; margin: 0 auto; padding: 76px 40px; }
.sf-l-skincare .sf-sk-head { margin-bottom: 32px; }
.sf-l-skincare .sf-sk-head--row { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; }
.sf-l-skincare .sf-sk-head h2 { font-size: clamp(26px, 3vw, 38px); line-height: 1.1; font-weight: 800; letter-spacing: -.02em; }
.sf-l-skincare .sf-sk-more { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: var(--sf-primary); text-decoration: none; }

/* Concern tiles */
.sf-l-skincare .sf-sk-cats-sec { padding-top: 0; padding-bottom: 40px; }
.sf-l-skincare .sf-sk-cats { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 14px; }
.sf-l-skincare .sf-sk-concern { display: flex; align-items: center; gap: 14px; padding: 16px; border-radius: 18px; border: 1px solid color-mix(in srgb, var(--sf-text) 9%, transparent); background: var(--sf-bg); color: var(--sf-text); font-family: inherit; cursor: pointer; text-align: left; transition: border-color .2s, box-shadow .2s, transform .2s; }
.sf-l-skincare .sf-sk-concern:hover { border-color: color-mix(in srgb, var(--sf-primary) 50%, transparent); transform: translateY(-2px); box-shadow: 0 14px 30px -22px rgba(16, 32, 26, .4); }
.sf-l-skincare .sf-sk-concern.is-on { border-color: var(--sf-primary); box-shadow: inset 0 0 0 1px var(--sf-primary); }
.sf-l-skincare .sf-sk-concern-thumb { width: 58px; height: 58px; flex-shrink: 0; border-radius: 14px; overflow: hidden; background: color-mix(in srgb, var(--sf-primary) 12%, var(--sf-bg)); display: flex; align-items: center; justify-content: center; }
.sf-l-skincare .sf-sk-concern-thumb img { width: 100%; height: 100%; object-fit: cover; }
.sf-l-skincare .sf-sk-concern-no { font-size: 12px; font-weight: 800; color: var(--sf-primary); letter-spacing: .08em; }
.sf-l-skincare .sf-sk-concern-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.sf-l-skincare .sf-sk-concern-name { font-size: 15.5px; font-weight: 800; line-height: 1.25; }
.sf-l-skincare .sf-sk-concern-count { font-size: 12px; opacity: .55; font-weight: 600; }

/* Daily edit: lead formula + short list */
.sf-l-skincare .sf-sk-edit { padding-top: 28px; }
.sf-l-skincare .sf-sk-edit-grid { display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, .95fr); gap: 28px; align-items: stretch; }
.sf-l-skincare .sf-sk-lead { position: relative; display: grid; grid-template-columns: minmax(0, .92fr) minmax(0, 1.08fr); overflow: hidden; border-radius: 24px; background: linear-gradient(140deg, color-mix(in srgb, var(--sf-secondary) 90%, var(--sf-bg)), var(--sf-bg)); border: 1px solid color-mix(in srgb, var(--sf-text) 7%, transparent); cursor: pointer; }
.sf-l-skincare .sf-sk-lead-img { position: relative; min-height: 380px; overflow: hidden; background: color-mix(in srgb, var(--sf-primary) 14%, var(--sf-bg)); display: flex; align-items: center; justify-content: center; }
.sf-l-skincare .sf-sk-lead-img img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: transform .6s cubic-bezier(.2,.8,.2,1); }
.sf-l-skincare .sf-sk-lead:hover .sf-sk-lead-img img { transform: scale(1.04); }
.sf-l-skincare .sf-sk-lead-body { padding: 34px 30px; display: flex; flex-direction: column; justify-content: center; gap: 10px; }
.sf-l-skincare .sf-sk-lead-kicker { font-size: 11px; font-weight: 800; letter-spacing: .18em; text-transform: uppercase; color: var(--sf-primary); }
.sf-l-skincare .sf-sk-lead-body h3 { font-size: clamp(23px, 2.4vw, 32px); line-height: 1.12; font-weight: 800; letter-spacing: -.02em; margin: 0; }
.sf-l-skincare .sf-sk-lead-desc { font-size: 14px; line-height: 1.7; opacity: .68; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.sf-l-skincare .sf-sk-lead-foot { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-top: 10px; flex-wrap: wrap; }
.sf-l-skincare .sf-sk-price { font-size: 18px; font-weight: 800; color: var(--sf-primary); white-space: nowrap; }
.sf-l-skincare .sf-sk-btn { display: inline-flex; align-items: center; justify-content: center; gap: 7px; padding: 11px 20px; border: none; border-radius: 9999px; background: var(--sf-primary); color: #fff; font-family: inherit; font-size: 13px; font-weight: 800; cursor: pointer; transition: filter .15s; }
.sf-l-skincare .sf-sk-btn:hover:not(:disabled) { filter: brightness(1.08); }
.sf-l-skincare .sf-sk-btn:disabled { opacity: .5; cursor: default; }
.sf-l-skincare .sf-sk-lead-tag { position: absolute; top: 16px; left: 16px; z-index: 2; padding: 5px 12px; border-radius: 9999px; background: var(--sf-bg); color: var(--sf-text); font-size: 10px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; }

.sf-l-skincare .sf-sk-list { display: flex; flex-direction: column; gap: 12px; }
.sf-l-skincare .sf-sk-row { display: grid; grid-template-columns: 92px minmax(0, 1fr) auto; align-items: center; gap: 16px; padding: 12px; border-radius: 18px; border: 1px solid color-mix(in srgb, var(--sf-text) 8%, transparent); background: var(--sf-bg); cursor: pointer; transition: border-color .2s, box-shadow .2s; }
.sf-l-skincare .sf-sk-row:hover { border-color: color-mix(in srgb, var(--sf-primary) 45%, transparent); box-shadow: 0 14px 30px -24px rgba(16, 32, 26, .4); }
.sf-l-skincare .sf-sk-row-img { position: relative; width: 92px; height: 92px; border-radius: 14px; overflow: hidden; background: color-mix(in srgb, var(--sf-primary) 12%, var(--sf-bg)); display: flex; align-items: center; justify-content: center; }
.sf-l-skincare .sf-sk-row-img img { width: 100%; height: 100%; object-fit: cover; transition: transform .5s ease; }
.sf-l-skincare .sf-sk-row:hover .sf-sk-row-img img { transform: scale(1.05); }
.sf-l-skincare .sf-sk-row-copy { min-width: 0; }
.sf-l-skincare .sf-sk-row-cat { display: block; font-size: 10px; font-weight: 800; letter-spacing: .15em; text-transform: uppercase; opacity: .5; margin-bottom: 3px; }
.sf-l-skincare .sf-sk-row h4 { font-size: 15px; font-weight: 700; line-height: 1.35; margin: 0 0 4px; }
.sf-l-skincare .sf-sk-row-price { font-size: 14px; font-weight: 800; color: var(--sf-primary); }
.sf-l-skincare .sf-sk-row-add { display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; border-radius: 50%; border: 1px solid color-mix(in srgb, var(--sf-text) 14%, transparent); background: transparent; color: var(--sf-text); cursor: pointer; transition: background .15s, color .15s, border-color .15s; }
.sf-l-skincare .sf-sk-row-add:hover:not(:disabled) { background: var(--sf-primary); border-color: var(--sf-primary); color: #fff; }
.sf-l-skincare .sf-sk-row-add:disabled { opacity: .4; cursor: default; }

/* Catalog */
.sf-l-skincare .sf-sk-catalog { max-width: 1240px; margin: 0 auto; padding: 44px 40px 84px; }
.sf-l-skincare .sf-sk-gh { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; margin-bottom: 26px; }
.sf-l-skincare .sf-sk-gh h2 { font-size: clamp(26px, 3vw, 38px); font-weight: 800; letter-spacing: -.02em; }
.sf-l-skincare .sf-sk-gh-meta { display: flex; align-items: center; gap: 14px; }
.sf-l-skincare .sf-sk-count { font-size: 12px; opacity: .55; font-weight: 600; }
.sf-l-skincare .sf-sk-gh select { padding: 9px 14px; border-radius: 9999px; border: 1px solid color-mix(in srgb, var(--sf-text) 14%, transparent); background: transparent; color: var(--sf-text); font-family: inherit; font-size: 13px; cursor: pointer; }
.sf-l-skincare .sf-sk-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 30px 22px; }
.sf-l-skincare .sf-sk-card { cursor: pointer; }
.sf-l-skincare .sf-sk-card-i { position: relative; aspect-ratio: 1/1; border-radius: 20px; overflow: hidden; background: color-mix(in srgb, var(--sf-primary) 10%, var(--sf-bg)); display: flex; align-items: center; justify-content: center; }
.sf-l-skincare .sf-sk-card-i img { width: 100%; height: 100%; object-fit: var(--sf-img-fit, cover); transition: transform .5s cubic-bezier(.2,.8,.2,1); }
.sf-l-skincare .sf-sk-card:hover .sf-sk-card-i img { transform: scale(1.04); }
.sf-l-skincare .sf-sk-noimg { font-size: 11px; letter-spacing: .16em; text-transform: uppercase; opacity: .35; }
.sf-l-skincare .sf-sk-tag { position: absolute; top: 12px; left: 12px; z-index: 2; padding: 4px 10px; border-radius: 9999px; background: var(--sf-bg); color: var(--sf-text); font-size: 10px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; }
.sf-l-skincare .sf-sk-add { position: absolute; left: 12px; right: 12px; bottom: 12px; z-index: 2; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 10px 12px; border: none; border-radius: 9999px; background: color-mix(in srgb, var(--sf-bg) 94%, transparent); color: var(--sf-text); backdrop-filter: blur(8px); font-family: inherit; font-size: 12px; font-weight: 800; cursor: pointer; opacity: 0; transform: translateY(6px); transition: opacity .2s, transform .2s, background .15s, color .15s; }
.sf-l-skincare .sf-sk-card:hover .sf-sk-add, .sf-l-skincare .sf-sk-card:focus-within .sf-sk-add { opacity: 1; transform: none; }
.sf-l-skincare .sf-sk-add:hover:not(:disabled) { background: var(--sf-primary); color: #fff; }
.sf-l-skincare .sf-sk-add:disabled { cursor: default; }
.sf-l-skincare .sf-sk-card:hover .sf-sk-add:disabled, .sf-l-skincare .sf-sk-card:focus-within .sf-sk-add:disabled { opacity: .7; }
.sf-l-skincare .sf-sk-cb { padding: 14px 4px 0; display: flex; flex-direction: column; gap: 4px; }
.sf-l-skincare .sf-sk-cat { font-size: 10.5px; font-weight: 800; letter-spacing: .15em; text-transform: uppercase; opacity: .48; }
.sf-l-skincare .sf-sk-row2 { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.sf-l-skincare .sf-sk-row2 h3 { font-size: 15px; font-weight: 700; line-height: 1.35; margin: 0; }
.sf-l-skincare .sf-sk-cat-price { font-size: 14.5px; font-weight: 800; color: var(--sf-primary); white-space: nowrap; }

/* About + pillars */
.sf-l-skincare .sf-sk-about { background: color-mix(in srgb, var(--sf-secondary) 62%, var(--sf-bg)); padding: 84px 40px; }
.sf-l-skincare .sf-sk-about-i { max-width: 1160px; margin: 0 auto; display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, .95fr); gap: 56px; align-items: center; }
.sf-l-skincare .sf-sk-about-copy h2 { font-size: clamp(28px, 3.4vw, 44px); line-height: 1.1; font-weight: 800; letter-spacing: -.025em; margin-bottom: 18px; }
.sf-l-skincare .sf-sk-about-copy p { font-size: 16px; line-height: 1.8; opacity: .7; max-width: 50ch; margin-bottom: 24px; }
.sf-l-skincare .sf-sk-about-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.sf-l-skincare .sf-sk-about-media { position: relative; }
.sf-l-skincare .sf-sk-about-media img, .sf-l-skincare .sf-sk-about-ph { width: 100%; aspect-ratio: 4/5; object-fit: cover; border-radius: 26px; display: block; background: linear-gradient(150deg, color-mix(in srgb, var(--sf-primary) 24%, var(--sf-bg)), color-mix(in srgb, var(--sf-accent) 20%, var(--sf-secondary))); box-shadow: 0 24px 50px -30px rgba(16, 32, 26, .4); }
.sf-l-skincare .sf-sk-pillars { max-width: 1160px; margin: 44px auto 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.sf-l-skincare .sf-sk-pillar { padding: 20px 22px; border-radius: 16px; background: color-mix(in srgb, var(--sf-bg) 86%, transparent); border: 1px solid color-mix(in srgb, var(--sf-text) 8%, transparent); }
.sf-l-skincare .sf-sk-pillar strong { display: block; font-size: 14px; font-weight: 800; margin-bottom: 4px; }
.sf-l-skincare .sf-sk-pillar span { font-size: 13px; line-height: 1.55; opacity: .62; display: block; }

/* Consultation callout */
.sf-l-skincare .sf-sk-promo-wrap { max-width: 1240px; margin: 0 auto; padding: 72px 40px 84px; }
.sf-l-skincare .sf-sk-promo { position: relative; overflow: hidden; border-radius: 28px; padding: 52px clamp(26px, 5vw, 64px); background: linear-gradient(125deg, var(--sf-primary), color-mix(in srgb, var(--sf-accent) 80%, #000)); color: #fff; display: flex; align-items: center; justify-content: space-between; gap: 32px; flex-wrap: wrap; }
.sf-l-skincare .sf-sk-promo::after { content: ""; position: absolute; right: -80px; top: -120px; width: 340px; height: 340px; border-radius: 50%; background: rgba(255,255,255,.08); pointer-events: none; }
.sf-l-skincare .sf-sk-promo-copy { position: relative; z-index: 1; max-width: 560px; }
.sf-l-skincare .sf-sk-promo h3 { font-size: clamp(26px, 3vw, 38px); font-weight: 800; letter-spacing: -.02em; line-height: 1.1; margin-bottom: 12px; }
.sf-l-skincare .sf-sk-promo p { font-size: 15px; line-height: 1.7; color: rgba(255,255,255,.82); }
.sf-l-skincare .sf-sk-promo-actions { position: relative; z-index: 1; display: flex; flex-wrap: wrap; gap: 10px; }
.sf-l-skincare .sf-sk-promo-btn, .sf-l-skincare .sf-sk-promo-wa { display: inline-flex; align-items: center; gap: 8px; padding: 14px 24px; border-radius: 9999px; font-family: inherit; font-size: 14px; font-weight: 800; text-decoration: none; cursor: pointer; transition: filter .15s, transform .15s; }
.sf-l-skincare .sf-sk-promo-btn { background: var(--sf-bg); color: var(--sf-text); border: 1px solid var(--sf-bg); }
.sf-l-skincare .sf-sk-promo-wa { background: transparent; color: #fff; border: 1px solid rgba(255,255,255,.55); }
.sf-l-skincare .sf-sk-promo-btn:hover, .sf-l-skincare .sf-sk-promo-wa:hover { transform: translateY(-1px); filter: brightness(1.05); }

@media (max-width: 1080px) {
  .sf-l-skincare .sf-sk-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .sf-l-skincare .sf-sk-edit-grid { grid-template-columns: 1fr; }
  .sf-l-skincare .sf-sk-lead { min-height: 320px; }
}
@media (max-width: 860px) {
  .sf-l-skincare .sf-sk-hero { padding-top: 52px; }
  .sf-l-skincare .sf-sk-hero-media { aspect-ratio: 4/3; border-radius: 22px; }
  .sf-l-skincare .sf-sk-ritual { grid-template-columns: 1fr; padding-bottom: 48px; }
  .sf-l-skincare .sf-sk-sec { padding: 56px 20px; }
  .sf-l-skincare .sf-sk-catalog { padding: 32px 20px 64px; }
  .sf-l-skincare .sf-sk-about { padding: 60px 20px; }
  .sf-l-skincare .sf-sk-about-i { grid-template-columns: 1fr; gap: 36px; }
  .sf-l-skincare .sf-sk-pillars { grid-template-columns: 1fr; }
  .sf-l-skincare .sf-sk-promo-wrap { padding: 32px 20px 64px; }
  .sf-l-skincare .sf-sk-add { opacity: 1; transform: none; }
  .sf-l-skincare .sf-sk-add:disabled { opacity: .65; }
}
@media (max-width: 640px) {
  .sf-l-skincare .sf-sk-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 22px 12px; }
  .sf-l-skincare .sf-sk-lead { grid-template-columns: 1fr; }
  .sf-l-skincare .sf-sk-lead-img { min-height: 250px; }
  .sf-l-skincare .sf-sk-lead-body { padding: 24px 20px; }
  .sf-l-skincare .sf-sk-row { grid-template-columns: 72px minmax(0, 1fr) auto; gap: 12px; padding: 10px; }
  .sf-l-skincare .sf-sk-row-img { width: 72px; height: 72px; border-radius: 12px; }
  .sf-l-skincare .sf-sk-actions .sf-sk-cta, .sf-l-skincare .sf-sk-actions .sf-sk-ghost { padding: 12px 22px; }
  .sf-l-skincare .sf-sk-promo { padding: 36px 22px; border-radius: 22px; }
  .sf-l-skincare .sf-sk-row2 { flex-direction: column; gap: 2px; }
}
`;

type Sort = "featured" | "price-asc" | "price-desc";

function sortProducts(products: StorefrontProduct[], sort: Sort): StorefrontProduct[] {
  if (sort === "featured") return products;
  const price = (p: StorefrontProduct) => {
    const n = parseFloat(p.base_price);
    return Number.isFinite(n) ? n : 0;
  };
  return [...products].sort((a, b) => (sort === "price-asc" ? price(a) - price(b) : price(b) - price(a)));
}

const STEPS = [
  { no: "01", title: "Cleanse", copy: "A gentle start that leaves the barrier intact." },
  { no: "02", title: "Treat", copy: "One targeted serum, layered while skin is damp." },
  { no: "03", title: "Seal", copy: "Moisturise and protect — morning and night." },
];

function SkincareHero({ s, store }: SectionProps) {
  const show = useHeroSlides(s.settings);
  if (!s.enabled) return null;
  const cur = show.current;
  const animated = show.slides.length > 1;
  const enter = animated ? { "data-sf-slide-enter": "" } : {};
  const image = cur.image;
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I'd like help building a skincare routine.`);

  return (
    <section className="sf-sk-hero" data-sf-transition={show.transition} {...show.pauseHandlers}>
      <div className="sf-sk-hero-top" key={animated ? `copy-${show.index}` : undefined} {...enter}>
        <span className="sf-sk-eyebrow">{store.name} · Daily care</span>
        <h1 className="sf-sk-h sf-d">{cur.title || `Welcome to ${store.name}`}</h1>
        <p className="sf-sk-sub">
          {cur.subtitle || store.tagline || "Gentle, effective skincare built around your skin barrier."}
        </p>
        <div className="sf-sk-actions">
          <Link href={cur.button_url || "/shop"} className="sf-sk-cta">
            {cur.button_text || "Build your routine"}
            <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
          </Link>
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="sf-sk-ghost">
              Ask a skin question
            </a>
          )}
        </div>
      </div>

      <div className="sf-sk-hero-media">
        {image
          ? <img key={animated ? show.index : undefined} {...enter} src={image} alt="" />
          : <div key={animated ? show.index : undefined} {...enter} style={{ position: "absolute", inset: 0, background: "linear-gradient(140deg, var(--sf-primary), var(--sf-accent))" }} />}
        <span className="sf-sk-hero-badge">
          <span className="sf-sk-hero-dot" aria-hidden="true" />
          Barrier-first formulas
        </span>
        <HeroSlideshowControls show={show} />
      </div>

      <div className="sf-sk-ritual">
        {STEPS.map(step => (
          <div key={step.no} className="sf-sk-step">
            <span className="sf-sk-step-no">{step.no}</span>
            <div>
              <strong>{step.title}</strong>
              <span>{step.copy}</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function SkincareCategories({ s }: SectionProps) {
  const { products } = useStorefront();
  const { active, setActive } = useFacet();
  if (!s.enabled) return null;

  const raw = deriveFacets(products || []);
  const categories = raw.filter(f => f.id.startsWith("cat:"));
  const all = raw.find(f => f.id === "all");
  const facets = bool(s.settings.show_all, true) && all
    ? [{ id: "all", label: "All formulas", count: all.count }, ...categories]
    : categories;
  if (facets.length < 2) return null;

  return (
    <section className="sf-sk-sec sf-sk-cats-sec">
      {str(s.settings.title) && (
        <header className="sf-sk-head">
          <span className="sf-sk-eyebrow">Shop by concern</span>
          <h2 className="sf-d">{str(s.settings.title)}</h2>
        </header>
      )}
      <div className="sf-sk-cats">
        {facets.map((f, i) => {
          const img = applyFacet(products || [], f.id).find(p => p.image)?.image;
          const on = active === f.id;
          return (
            <button
              key={f.id}
              type="button"
              className={`sf-sk-concern${on ? " is-on" : ""}`}
              onClick={() => setActive(on ? "all" : f.id)}
              aria-pressed={on}
            >
              <span className="sf-sk-concern-thumb">
                {img
                  ? <img src={img} alt="" />
                  : <span className="sf-sk-concern-no">{String(i + 1).padStart(2, "0")}</span>}
              </span>
              <span className="sf-sk-concern-copy">
                <span className="sf-sk-concern-name">{f.label}</span>
                <span className="sf-sk-concern-count">
                  {f.count} {f.count === 1 ? "formula" : "formulas"}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function SkincareEdit({ s, store }: SectionProps) {
  const { products } = useStorefront();
  if (!s.enabled) return null;
  const all = products || [];
  const featured = all.filter(p => p.is_featured);
  const pool = featured.length >= 2 ? featured : all;
  if (pool.length === 0) return null;
  const lead = pool[0];
  const rest = pool.slice(1, 4);

  return (
    <section className="sf-sk-sec sf-sk-edit">
      <header className="sf-sk-head sf-sk-head--row">
        <div>
          <span className="sf-sk-eyebrow">Three steps, no guesswork</span>
          <h2 className="sf-d">{str(s.settings.title, "The daily edit")}</h2>
        </div>
        <Link href="/shop" className="sf-sk-more">
          Shop all <HugeiconsIcon icon={ArrowRight01Icon} size={13} />
        </Link>
      </header>
      <div className="sf-sk-edit-grid">
        <SkincareLead p={lead} store={store} />
        <div className="sf-sk-list">
          {rest.map(p => (
            <SkincareRow key={p.id} p={p} store={store} />
          ))}
        </div>
      </div>
    </section>
  );
}

function SkincareLead({ p, store }: { p: StorefrontProduct; store: SectionProps["store"] }) {
  const action = useCardAction();
  const act = action(p, { cart: "Add to routine", soldOut: "Sold out", digital: "Buy & download" });
  const trigger = useQuickViewTrigger(p);
  const tag = p.is_on_sale ? "Sale" : p.is_featured ? "Editor's pick" : null;

  return (
    <article className="sf-sk-lead sf-card-tap" {...trigger}>
      <div className="sf-sk-lead-img">
        <ProductMedia product={p} placeholder={<span className="sf-sk-noimg">No image</span>} />
        {tag && <span className="sf-sk-lead-tag">{tag}</span>}
        <PinSaveButton product={p} store={store} />
      </div>
      <div className="sf-sk-lead-body">
        {p.category && <span className="sf-sk-lead-kicker">{p.category.name}</span>}
        <h3 className="sf-d">{p.name}</h3>
        {p.short_description && <p className="sf-sk-lead-desc">{p.short_description}</p>}
        <StockNote p={p} />
        <div className="sf-sk-lead-foot">
          <span className="sf-sk-price">{formatPrice(store, p.base_price)}</span>
          {act.kind !== "none" && (
            <button className="sf-sk-btn" disabled={act.disabled} onClick={act.run}>
              {act.kind === "enquire"
                ? <HugeiconsIcon icon={Mail01Icon} size={14} />
                : <HugeiconsIcon icon={ShoppingBag03Icon} size={14} />}
              {act.label}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function SkincareRow({ p, store }: { p: StorefrontProduct; store: SectionProps["store"] }) {
  const action = useCardAction();
  const act = action(p, { cart: "Add", soldOut: "Sold out", digital: "Buy" });
  const trigger = useQuickViewTrigger(p);

  return (
    <article className="sf-sk-row sf-card-tap" {...trigger}>
      <div className="sf-sk-row-img">
        <ProductMedia product={p} placeholder={<span className="sf-sk-noimg">No image</span>} />
      </div>
      <div className="sf-sk-row-copy">
        {p.category && <span className="sf-sk-row-cat">{p.category.name}</span>}
        <h4>{p.name}</h4>
        <span className="sf-sk-row-price">{formatPrice(store, p.base_price)}</span>
        <StockNote p={p} />
      </div>
      {act.kind !== "none" && (
        <button className="sf-sk-row-add" disabled={act.disabled} onClick={act.run} aria-label={act.label} title={act.label}>
          {act.kind === "enquire"
            ? <HugeiconsIcon icon={Mail01Icon} size={15} />
            : <HugeiconsIcon icon={ShoppingBag03Icon} size={15} />}
        </button>
      )}
    </article>
  );
}

function SkincareCatalog({ s, store }: SectionProps) {
  const { products } = useStorefront();
  const { active, setActive } = useFacet();
  const [sort, setSort] = useState<Sort>("featured");
  const all = products || [];
  const toShow = useMemo(
    () => sortProducts(applyFacet(all, active), sort),
    [all, active, sort],
  );
  if (!s.enabled) return null;

  const facets = deriveFacets(all);
  const activeLabel = facets.find(f => f.id === active)?.label;

  return (
    <section className="sf-sk-catalog">
      <div className="sf-sk-gh">
        <div>
          <span className="sf-sk-eyebrow">The shelf</span>
          <h2 className="sf-d">{str(s.settings.title, "All skincare")}</h2>
        </div>
        <div className="sf-sk-gh-meta">
          <span className="sf-sk-count">
            {toShow.length} {toShow.length === 1 ? "product" : "products"}
          </span>
          <select value={sort} onChange={e => setSort(e.target.value as Sort)} aria-label="Sort products">
            <option value="featured">Featured</option>
            <option value="price-asc">Price: Low–High</option>
            <option value="price-desc">Price: High–Low</option>
          </select>
        </div>
      </div>
      {toShow.length === 0 ? (
        active === "all" || !activeLabel ? (
          <EmptyCatalog />
        ) : (
          <div className="sf-none">
            <p>Nothing in {activeLabel} right now.</p>
            <button className="sf-none-btn" onClick={() => setActive("all")}>
              Show everything
            </button>
          </div>
        )
      ) : (
        <div className="sf-sk-grid">
          {toShow.map(p => (
            <SkincareCard key={p.id} p={p} store={store} />
          ))}
        </div>
      )}
    </section>
  );
}

function SkincareCard({ p, store }: { p: StorefrontProduct; store: SectionProps["store"] }) {
  const action = useCardAction();
  const act = action(p, { cart: "Add to routine", soldOut: "Sold out", digital: "Buy & download" });
  const trigger = useQuickViewTrigger(p);
  const tag = p.is_on_sale ? "Sale" : p.is_featured ? "Featured" : null;

  return (
    <article className="sf-sk-card sf-card-tap" {...trigger}>
      <div className="sf-sk-card-i">
        <ProductMedia product={p} placeholder={<span className="sf-sk-noimg">No image</span>} />
        {tag && <span className="sf-sk-tag">{tag}</span>}
        <PinSaveButton product={p} store={store} />
        {act.kind !== "none" && (
          <button className="sf-sk-add" disabled={act.disabled} onClick={act.run}>
            {act.kind === "enquire"
              ? <HugeiconsIcon icon={Mail01Icon} size={13} />
              : <HugeiconsIcon icon={ShoppingBag03Icon} size={13} />}
            {act.label}
          </button>
        )}
      </div>
      <div className="sf-sk-cb">
        {p.category && <span className="sf-sk-cat">{p.category.name}</span>}
        <div className="sf-sk-row2">
          <h3>{p.name}</h3>
          <span className="sf-sk-cat-price">{formatPrice(store, p.base_price)}</span>
        </div>
        <StockNote p={p} />
      </div>
    </article>
  );
}

function SkincareAbout({ s, store }: SectionProps) {
  if (!s.enabled) return null;
  const image = str(s.settings.image);
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I have a question about your skincare.`);
  const email = mailtoUrl(store.email);

  return (
    <section className="sf-sk-about">
      <div className="sf-sk-about-i">
        <div className="sf-sk-about-copy">
          <span className="sf-sk-eyebrow">Our formulation note</span>
          <h2 className="sf-d">{str(s.settings.title, "Formulated with purpose")}</h2>
          <p>
            {str(s.settings.content, "We keep routines simple and ingredients purposeful — chosen for a clear role and for skin that deserves to be treated gently.")}
          </p>
          <div className="sf-sk-about-actions">
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="sf-sk-cta">
                Ask a skin question
              </a>
            )}
            {email && <a href={email} className="sf-sk-ghost">Email us</a>}
          </div>
        </div>
        <div className="sf-sk-about-media">
          {image
            ? <img src={image} alt="" />
            : <div className="sf-sk-about-ph" />}
        </div>
      </div>
      <div className="sf-sk-pillars">
        <div className="sf-sk-pillar">
          <strong>Barrier-first</strong>
          <span>Ingredients chosen to support, never strip, your skin&apos;s natural defences.</span>
        </div>
        <div className="sf-sk-pillar">
          <strong>Fewer, better steps</strong>
          <span>A short routine you will actually keep, morning and evening.</span>
        </div>
        <div className="sf-sk-pillar">
          <strong>Honest guidance</strong>
          <span>Message us with your skin type and we will suggest what fits your day.</span>
        </div>
      </div>
    </section>
  );
}

function SkincarePromo({ s, store }: SectionProps) {
  if (!s.enabled) return null;
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I'd like help finding the right routine.`);
  return (
    <section className="sf-sk-promo-wrap">
      <div className="sf-sk-promo">
        <div className="sf-sk-promo-copy">
          <h3 className="sf-d">{str(s.settings.title, "Not sure where to start?")}</h3>
          <p>
            {str(s.settings.subtitle, "Tell us your skin type and concerns and we will suggest a simple routine that fits your day.")}
          </p>
        </div>
        <div className="sf-sk-promo-actions">
          <a href={str(s.settings.button_url, "/shop")} className="sf-sk-promo-btn">
            {str(s.settings.button_text, "Find my routine")}
          </a>
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="sf-sk-promo-wa">
              Chat with us
            </a>
          )}
        </div>
      </div>
    </section>
  );
}

const skincare: LayoutModule = {
  styles,
  sections: {
    hero: SkincareHero,
    categories: SkincareCategories,
    about: SkincareAbout,
    featured_products: SkincareEdit,
    catalog: SkincareCatalog,
    promo_banner: SkincarePromo,
  },
};

export default skincare;
