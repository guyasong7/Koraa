"use client";
/**
 * Digital — the instant-download library.
 *
 * Built for selling files, templates and courses rather than physical stock:
 * a gradient hero with a download "receipt" panel, filter pills, a featured
 * shelf, and a dense library list whose rows show file counts and instant
 * access before the price. Products without photography fall back to a
 * typographic gradient tile so the library never shows empty grey frames.
 */
import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useStorefront } from "../../StorefrontProvider";
import type { StorefrontProduct } from "../../../types/storefront";
import type { LayoutModule } from "../registry";
import {
  EmptyCatalog,
  HeroSlideshowControls,
  SectionProps,
  applyFacet,
  bool,
  deriveFacets,
  formatPrice,
  initials,
  str,
  useCardAction,
  useFacet,
  useHeroSlides,
  useQuickViewTrigger,
} from "../shared";
import { whatsappUrl } from "../contact";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  Download04Icon,
  File01Icon,
  FlashIcon,
  Mail01Icon,
  RefreshIcon,
  Search01Icon,
  ShoppingBag03Icon,
  SparklesIcon,
  SquareLock02Icon,
} from "@hugeicons/core-free-icons";

const styles = `
.sf-l-digital .sf-dg-eyebrow { display: inline-flex; align-items: center; gap: 7px; font-size: 11px; font-weight: 800; letter-spacing: .18em; text-transform: uppercase; color: var(--sf-primary); margin-bottom: 16px; }

/* Hero — copy beside a download receipt panel */
.sf-l-digital .sf-dg-hero { position: relative; overflow: hidden; background: linear-gradient(150deg, color-mix(in srgb, var(--sf-primary) 12%, var(--sf-bg)) 0%, var(--sf-bg) 55%, color-mix(in srgb, var(--sf-accent) 10%, var(--sf-bg)) 100%); }
.sf-l-digital .sf-dg-hero-i { max-width: 1320px; margin: 0 auto; padding: clamp(42px, 6vw, 86px) 40px; display: grid; grid-template-columns: minmax(0, 1.04fr) minmax(0, .96fr); gap: clamp(28px, 5vw, 68px); align-items: center; }
.sf-l-digital .sf-dg-h { font-size: clamp(38px, 4.8vw, 64px); line-height: 1.02; font-weight: 800; letter-spacing: -.035em; margin-bottom: 20px; max-width: 15ch; }
.sf-l-digital .sf-dg-sub { font-size: 17px; line-height: 1.74; opacity: .72; max-width: 48ch; margin-bottom: 30px; }
.sf-l-digital .sf-dg-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 28px; }
.sf-l-digital .sf-dg-cta, .sf-l-digital .sf-dg-ghost { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 14px 26px; border-radius: var(--sf-r, 10px); font-family: inherit; font-size: 14px; font-weight: 800; text-decoration: none; cursor: pointer; transition: filter .15s, transform .15s, border-color .15s, color .15s; }
.sf-l-digital .sf-dg-cta { background: var(--sf-primary); color: #fff; border: 1px solid var(--sf-primary); }
.sf-l-digital .sf-dg-cta:hover { filter: brightness(1.08); transform: translateY(-1px); }
.sf-l-digital .sf-dg-ghost { background: transparent; color: var(--sf-text); border: 1px solid color-mix(in srgb, var(--sf-text) 20%, transparent); }
.sf-l-digital .sf-dg-ghost:hover { border-color: var(--sf-primary); color: var(--sf-primary); }
.sf-l-digital .sf-dg-trust { list-style: none; padding: 0; margin: 0; display: flex; flex-wrap: wrap; gap: 10px 22px; font-size: 12.5px; font-weight: 700; opacity: .64; }
.sf-l-digital .sf-dg-trust li { display: inline-flex; align-items: center; gap: 7px; }
.sf-l-digital .sf-dg-trust li svg { color: var(--sf-primary); }

.sf-l-digital .sf-dg-panel { position: relative; padding: 26px; border-radius: 22px; background: var(--sf-bg); border: 1px solid color-mix(in srgb, var(--sf-text) 9%, transparent); box-shadow: 0 34px 70px -42px rgba(20, 22, 60, .55); overflow: hidden; }
.sf-l-digital .sf-dg-panel-bar { display: flex; align-items: center; gap: 7px; margin-bottom: 20px; }
.sf-l-digital .sf-dg-panel-dot { width: 9px; height: 9px; border-radius: 50%; background: color-mix(in srgb, var(--sf-text) 16%, transparent); }
.sf-l-digital .sf-dg-panel-bar span:last-child { margin-left: auto; font-size: 11px; font-weight: 700; opacity: .5; display: inline-flex; align-items: center; gap: 5px; }
.sf-l-digital .sf-dg-panel-media { position: relative; aspect-ratio: 16/9; border-radius: 14px; overflow: hidden; margin-bottom: 18px; background: linear-gradient(145deg, var(--sf-primary), var(--sf-accent) 72%, #1e1b4b); display: flex; align-items: center; justify-content: center; color: #fff; }
.sf-l-digital .sf-dg-panel-media img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sf-l-digital .sf-dg-panel-glyph { width: 70px; height: 70px; border-radius: 20px; background: rgba(255,255,255,.16); border: 1px solid rgba(255,255,255,.25); display: inline-flex; align-items: center; justify-content: center; backdrop-filter: blur(4px); }
.sf-l-digital .sf-dg-panel-row { display: flex; align-items: center; gap: 12px; padding: 12px 0; border-top: 1px solid color-mix(in srgb, var(--sf-text) 7%, transparent); }
.sf-l-digital .sf-dg-panel-row:first-of-type { border-top: none; padding-top: 0; }
.sf-l-digital .sf-dg-panel-ic { width: 36px; height: 36px; flex-shrink: 0; border-radius: 10px; background: color-mix(in srgb, var(--sf-primary) 11%, var(--sf-bg)); color: var(--sf-primary); display: inline-flex; align-items: center; justify-content: center; }
.sf-l-digital .sf-dg-panel-row strong { display: block; font-size: 13px; font-weight: 800; }
.sf-l-digital .sf-dg-panel-row span { font-size: 12px; opacity: .58; line-height: 1.45; }
.sf-l-digital .sf-dg-panel .sf-hs { bottom: 12px; }

/* Category pills */
.sf-l-digital .sf-dg-cats-sec { max-width: 1320px; margin: 0 auto; padding: 54px 40px 12px; }
.sf-l-digital .sf-dg-cats-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; margin-bottom: 18px; }
.sf-l-digital .sf-dg-cats-head h2 { font-size: clamp(23px, 2.5vw, 32px); font-weight: 800; letter-spacing: -.02em; }
.sf-l-digital .sf-dg-pills { display: flex; gap: 9px; flex-wrap: wrap; }
.sf-l-digital .sf-dg-pill { display: inline-flex; align-items: center; gap: 7px; padding: 9px 16px; border-radius: 9999px; border: 1px solid color-mix(in srgb, var(--sf-text) 13%, transparent); background: var(--sf-bg); color: var(--sf-text); font-family: inherit; font-size: 12.5px; font-weight: 700; cursor: pointer; transition: background .15s, color .15s, border-color .15s; }
.sf-l-digital .sf-dg-pill span { font-size: 11px; opacity: .55; font-weight: 600; }
.sf-l-digital .sf-dg-pill:hover { border-color: var(--sf-primary); color: var(--sf-primary); }
.sf-l-digital .sf-dg-pill.is-on { background: var(--sf-primary); border-color: var(--sf-primary); color: #fff; }
.sf-l-digital .sf-dg-pill.is-on span { opacity: .75; }

.sf-l-digital .sf-dg-sec { max-width: 1320px; margin: 0 auto; padding: 62px 40px; }
.sf-l-digital .sf-dg-head { margin-bottom: 28px; }
.sf-l-digital .sf-dg-head--row { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; }
.sf-l-digital .sf-dg-head h2 { font-size: clamp(26px, 3vw, 38px); font-weight: 800; letter-spacing: -.025em; }
.sf-l-digital .sf-dg-more { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 800; letter-spacing: .13em; text-transform: uppercase; color: var(--sf-primary); text-decoration: none; }

/* Tile, shared by shelf cards and library rows */
.sf-l-digital .sf-dg-tile { position: relative; overflow: hidden; display: flex; align-items: center; justify-content: center; color: #fff; flex-shrink: 0; }
.sf-l-digital .sf-dg-tile img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sf-l-digital .sf-dg-tile-mark { font-size: 30px; font-weight: 800; letter-spacing: -.04em; opacity: .94; }
.sf-l-digital .sf-dg-tile-ic { position: absolute; right: 8px; bottom: 8px; width: 26px; height: 26px; border-radius: 8px; background: rgba(255,255,255,.22); display: inline-flex; align-items: center; justify-content: center; backdrop-filter: blur(4px); }
.sf-l-digital .sf-dg-t1 { background: linear-gradient(140deg, var(--sf-primary), var(--sf-accent)); }
.sf-l-digital .sf-dg-t2 { background: linear-gradient(140deg, var(--sf-accent), color-mix(in srgb, var(--sf-primary) 58%, #000)); }
.sf-l-digital .sf-dg-t3 { background: linear-gradient(160deg, color-mix(in srgb, var(--sf-primary) 76%, #000), var(--sf-primary)); }

/* Featured shelf */
.sf-l-digital .sf-dg-feat { padding-top: 30px; }
.sf-l-digital .sf-dg-shelf { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 20px; }
.sf-l-digital .sf-dg-card { position: relative; display: flex; flex-direction: column; border: 1px solid color-mix(in srgb, var(--sf-text) 9%, transparent); border-radius: 16px; overflow: hidden; background: var(--sf-bg); cursor: pointer; transition: transform .2s, box-shadow .2s, border-color .2s; }
.sf-l-digital .sf-dg-card:hover { transform: translateY(-4px); box-shadow: 0 20px 40px -28px rgba(20, 22, 60, .45); border-color: color-mix(in srgb, var(--sf-primary) 38%, transparent); }
.sf-l-digital .sf-dg-card .sf-dg-tile { aspect-ratio: 16/10; }
.sf-l-digital .sf-dg-card-flag { position: absolute; top: 10px; left: 10px; z-index: 2; display: inline-flex; align-items: center; gap: 5px; padding: 4px 9px; border-radius: 9999px; background: rgba(255,255,255,.92); color: #111827; font-size: 10px; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; }
.sf-l-digital .sf-dg-card-cb { padding: 16px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
.sf-l-digital .sf-dg-card-cat { font-size: 10.5px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: var(--sf-primary); }
.sf-l-digital .sf-dg-card h3 { font-size: 15.5px; line-height: 1.32; font-weight: 800; }
.sf-l-digital .sf-dg-card-desc { font-size: 12.5px; line-height: 1.55; opacity: .62; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sf-l-digital .sf-dg-card-foot { margin-top: auto; padding-top: 12px; display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.sf-l-digital .sf-dg-price { font-size: 17px; font-weight: 800; color: var(--sf-primary); white-space: nowrap; }
.sf-l-digital .sf-dg-get { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: var(--sf-r, 10px); border: none; background: var(--sf-primary); color: #fff; font-family: inherit; font-size: 12px; font-weight: 800; cursor: pointer; transition: filter .15s; }
.sf-l-digital .sf-dg-get:hover:not(:disabled) { filter: brightness(1.1); }
.sf-l-digital .sf-dg-get:disabled { opacity: .45; cursor: default; }

/* Library list */
.sf-l-digital .sf-dg-library { max-width: 1320px; margin: 0 auto; padding: 30px 40px 88px; }
.sf-l-digital .sf-dg-gh { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; margin-bottom: 22px; }
.sf-l-digital .sf-dg-gh h2 { font-size: clamp(26px, 3vw, 38px); font-weight: 800; letter-spacing: -.025em; }
.sf-l-digital .sf-dg-gh-meta { display: flex; align-items: center; gap: 14px; }
.sf-l-digital .sf-dg-count { font-size: 12px; opacity: .55; font-weight: 600; }
.sf-l-digital .sf-dg-gh select { padding: 8px 12px; border: 1px solid color-mix(in srgb, var(--sf-text) 14%, transparent); border-radius: var(--sf-r, 10px); background: transparent; color: var(--sf-text); font-family: inherit; font-size: 13px; cursor: pointer; }
.sf-l-digital .sf-dg-list { display: flex; flex-direction: column; gap: 12px; }
.sf-l-digital .sf-dg-row { display: grid; grid-template-columns: 124px minmax(0, 1fr) auto; gap: 20px; align-items: center; padding: 14px; border-radius: 16px; border: 1px solid color-mix(in srgb, var(--sf-text) 9%, transparent); background: var(--sf-bg); cursor: pointer; transition: border-color .2s, box-shadow .2s, transform .2s; }
.sf-l-digital .sf-dg-row:hover { border-color: color-mix(in srgb, var(--sf-primary) 42%, transparent); box-shadow: 0 16px 34px -28px rgba(20, 22, 60, .5); transform: translateY(-1px); }
.sf-l-digital .sf-dg-row-tile { width: 124px; height: 94px; border-radius: 11px; }
.sf-l-digital .sf-dg-row-copy { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.sf-l-digital .sf-dg-row-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sf-l-digital .sf-dg-row-cat { font-size: 10.5px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: var(--sf-primary); }
.sf-l-digital .sf-dg-chip { display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 9999px; background: color-mix(in srgb, var(--sf-secondary) 74%, var(--sf-bg)); color: var(--sf-text); font-size: 10px; font-weight: 700; opacity: .85; }
.sf-l-digital .sf-dg-row h3 { font-size: 16.5px; line-height: 1.3; font-weight: 800; }
.sf-l-digital .sf-dg-row-desc { font-size: 13px; line-height: 1.55; opacity: .62; display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
.sf-l-digital .sf-dg-row-buy { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; padding-left: 8px; }

/* How it works */
.sf-l-digital .sf-dg-about { background: color-mix(in srgb, var(--sf-secondary) 48%, var(--sf-bg)); padding: 82px 40px; }
.sf-l-digital .sf-dg-about-i { max-width: 1220px; margin: 0 auto; }
.sf-l-digital .sf-dg-about-head { max-width: 620px; margin-bottom: 38px; }
.sf-l-digital .sf-dg-about-head h2 { font-size: clamp(28px, 3.3vw, 44px); line-height: 1.08; font-weight: 800; letter-spacing: -.025em; margin-bottom: 14px; }
.sf-l-digital .sf-dg-about-head p { font-size: 15.5px; line-height: 1.75; opacity: .7; }
.sf-l-digital .sf-dg-steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.sf-l-digital .sf-dg-step { padding: 24px; border-radius: 16px; background: var(--sf-bg); border: 1px solid color-mix(in srgb, var(--sf-text) 8%, transparent); }
.sf-l-digital .sf-dg-step-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }
.sf-l-digital .sf-dg-step-ic { width: 40px; height: 40px; border-radius: 12px; background: color-mix(in srgb, var(--sf-primary) 11%, var(--sf-bg)); color: var(--sf-primary); display: inline-flex; align-items: center; justify-content: center; }
.sf-l-digital .sf-dg-step-no { font-size: 11px; font-weight: 800; letter-spacing: .16em; opacity: .35; }
.sf-l-digital .sf-dg-step strong { display: block; font-size: 15.5px; font-weight: 800; margin-bottom: 6px; }
.sf-l-digital .sf-dg-step span { font-size: 13px; line-height: 1.6; opacity: .64; display: block; }

/* Promo band */
.sf-l-digital .sf-dg-promo { max-width: 1320px; margin: 0 auto; padding: 0 40px 84px; }
.sf-l-digital .sf-dg-promo-i { display: flex; align-items: center; justify-content: space-between; gap: 28px; flex-wrap: wrap; padding: clamp(28px, 4vw, 46px); border-radius: 20px; background: linear-gradient(135deg, var(--sf-primary), color-mix(in srgb, var(--sf-accent) 72%, #000)); color: #fff; }
.sf-l-digital .sf-dg-promo h3 { font-size: clamp(24px, 3vw, 36px); font-weight: 800; letter-spacing: -.025em; margin-bottom: 10px; }
.sf-l-digital .sf-dg-promo p { font-size: 15px; line-height: 1.7; color: rgba(255,255,255,.83); max-width: 56ch; }
.sf-l-digital .sf-dg-promo-btn { display: inline-flex; align-items: center; gap: 8px; padding: 13px 24px; border-radius: var(--sf-r, 10px); background: var(--sf-bg); color: var(--sf-text); font-family: inherit; font-size: 14px; font-weight: 800; text-decoration: none; }

@media (max-width: 1080px) {
  .sf-l-digital .sf-dg-shelf { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 900px) {
  .sf-l-digital .sf-dg-hero-i { grid-template-columns: 1fr; padding: 40px 20px 48px; }
  .sf-l-digital .sf-dg-cats-sec { padding: 40px 20px 8px; }
  .sf-l-digital .sf-dg-sec { padding: 46px 20px; }
  .sf-l-digital .sf-dg-library { padding: 26px 20px 64px; }
  .sf-l-digital .sf-dg-about { padding: 56px 20px; }
  .sf-l-digital .sf-dg-steps { grid-template-columns: 1fr; }
  .sf-l-digital .sf-dg-promo { padding: 0 20px 64px; }
}
@media (max-width: 680px) {
  .sf-l-digital .sf-dg-shelf { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .sf-l-digital .sf-dg-row { grid-template-columns: 84px minmax(0, 1fr); gap: 12px; padding: 11px; }
  .sf-l-digital .sf-dg-row-tile { width: 84px; height: 84px; }
  .sf-l-digital .sf-dg-row-buy { grid-column: 1 / -1; flex-direction: row; align-items: center; justify-content: space-between; padding: 8px 2px 2px; }
  .sf-l-digital .sf-dg-card-desc { display: none; }
  .sf-l-digital .sf-dg-actions .sf-dg-cta, .sf-l-digital .sf-dg-actions .sf-dg-ghost { padding: 12px 20px; }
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

function DigitalTile({ p, index, className = "" }: { p: StorefrontProduct; index: number; className?: string }) {
  const tone = `sf-dg-t${(index % 3) + 1}`;
  return (
    <div className={`sf-dg-tile ${tone}${className ? ` ${className}` : ""}`}>
      {p.image
        ? <img src={p.image} alt="" />
        : <span className="sf-dg-tile-mark sf-d">{initials(p.name)}</span>}
      <span className="sf-dg-tile-ic" aria-hidden="true">
        <HugeiconsIcon icon={File01Icon} size={13} />
      </span>
    </div>
  );
}

function fileLabel(p: StorefrontProduct): string {
  const n = p.file_count ?? 0;
  if (n <= 0) return "Files coming soon";
  return `${n} ${n === 1 ? "file" : "files"}`;
}

function DigitalHero({ s, store }: SectionProps) {
  const show = useHeroSlides(s.settings);
  if (!s.enabled) return null;
  const cur = show.current;
  const animated = show.slides.length > 1;
  const enter = animated ? { "data-sf-slide-enter": "" } : {};

  return (
    <section className="sf-dg-hero" data-sf-transition={show.transition} {...show.pauseHandlers}>
      <div className="sf-dg-hero-i">
        <div key={animated ? `copy-${show.index}` : undefined} {...enter}>
          <span className="sf-dg-eyebrow">Instant download · Own it forever</span>
          <h1 className="sf-dg-h sf-d">{cur.title || `Welcome to ${store.name}`}</h1>
          <p className="sf-dg-sub">
            {cur.subtitle || store.tagline || "Buy once, download instantly, keep it forever. No subscriptions, no waiting."}
          </p>
          <div className="sf-dg-actions">
            <Link href={cur.button_url || "/shop"} className="sf-dg-cta">
              {cur.button_text || "Browse the library"}
              <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
            </Link>
          </div>
          <ul className="sf-dg-trust">
            <li><HugeiconsIcon icon={FlashIcon} size={14} /> Delivered the moment you pay</li>
            <li><HugeiconsIcon icon={SquareLock02Icon} size={14} /> Private download link</li>
            <li><HugeiconsIcon icon={RefreshIcon} size={14} /> Free lifetime updates</li>
          </ul>
        </div>

        <div className="sf-dg-panel">
          <div className="sf-dg-panel-bar" aria-hidden="true">
            <span className="sf-dg-panel-dot" />
            <span className="sf-dg-panel-dot" />
            <span className="sf-dg-panel-dot" />
            <span><HugeiconsIcon icon={SquareLock02Icon} size={11} /> Secure download</span>
          </div>
          <div className="sf-dg-panel-media">
            {cur.image
              ? <img key={animated ? show.index : undefined} {...enter} src={cur.image} alt="" />
              : <span className="sf-dg-panel-glyph"><HugeiconsIcon icon={Download04Icon} size={32} /></span>}
            <HeroSlideshowControls show={show} />
          </div>
          <div className="sf-dg-panel-row">
            <span className="sf-dg-panel-ic"><HugeiconsIcon icon={FlashIcon} size={17} /></span>
            <div>
              <strong>Instant delivery</strong>
              <span>Your download link appears the second payment clears.</span>
            </div>
          </div>
          <div className="sf-dg-panel-row">
            <span className="sf-dg-panel-ic"><HugeiconsIcon icon={File01Icon} size={17} /></span>
            <div>
              <strong>Everything included</strong>
              <span>All source files, guides and updates in one purchase.</span>
            </div>
          </div>
          <div className="sf-dg-panel-row">
            <span className="sf-dg-panel-ic"><HugeiconsIcon icon={SquareLock02Icon} size={17} /></span>
            <div>
              <strong>Yours to keep</strong>
              <span>Re-download whenever you need from your order link.</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function DigitalCategories({ s }: SectionProps) {
  const { products } = useStorefront();
  const { active, setActive } = useFacet();
  if (!s.enabled) return null;

  const raw = deriveFacets(products || []);
  const categories = raw.filter(f => f.id.startsWith("cat:"));
  const all = raw.find(f => f.id === "all");
  const facets = bool(s.settings.show_all, true) && all
    ? [{ id: "all", label: "All downloads", count: all.count }, ...categories]
    : categories;
  if (facets.length < 2) return null;

  return (
    <section className="sf-dg-cats-sec">
      <div className="sf-dg-cats-head">
        {str(s.settings.title) && (
          <h2 className="sf-d">{str(s.settings.title)}</h2>
        )}
      </div>
      <div className="sf-dg-pills" role="tablist" aria-label="Filter the library">
        {facets.map(f => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={active === f.id}
            className={`sf-dg-pill${active === f.id ? " is-on" : ""}`}
            onClick={() => setActive(f.id)}
          >
            {f.label} <span>{f.count}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function DigitalCard({ p, store, index }: { p: StorefrontProduct; store: SectionProps["store"]; index: number }) {
  const action = useCardAction();
  const act = action(p, { cart: "Get access", digital: "Get access", soldOut: "Sold out" });
  const trigger = useQuickViewTrigger(p);

  return (
    <article className="sf-dg-card sf-card-tap" {...trigger}>
      <DigitalTile p={p} index={index} />
      <span className="sf-dg-card-flag">
        <HugeiconsIcon icon={Download04Icon} size={11} /> Instant
      </span>
      <div className="sf-dg-card-cb">
        {p.category && <span className="sf-dg-card-cat">{p.category.name}</span>}
        <h3>{p.name}</h3>
        {p.short_description && <p className="sf-dg-card-desc">{p.short_description}</p>}
        <div className="sf-dg-card-foot">
          <span className="sf-dg-price">{formatPrice(store, p.base_price)}</span>
          {act.kind !== "none" && (
            <button className="sf-dg-get" disabled={act.disabled} onClick={act.run}>
              {act.kind === "enquire"
                ? <HugeiconsIcon icon={Mail01Icon} size={13} />
                : <HugeiconsIcon icon={Download04Icon} size={13} />}
              {act.label}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function DigitalFeatured({ s, store }: SectionProps) {
  const { products } = useStorefront();
  if (!s.enabled) return null;
  const all = products || [];
  const featured = all.filter(p => p.is_featured).slice(0, 4);
  const toShow = featured.length >= 2 ? featured : all.slice(0, 4);
  if (toShow.length === 0) return null;

  return (
    <section className="sf-dg-sec sf-dg-feat">
      <header className="sf-dg-head sf-dg-head--row">
        <div>
          <span className="sf-dg-eyebrow">Downloads people come back for</span>
          <h2 className="sf-d">{str(s.settings.title, "Most downloaded")}</h2>
        </div>
        <Link href="/shop" className="sf-dg-more">
          View all <HugeiconsIcon icon={ArrowRight01Icon} size={13} />
        </Link>
      </header>
      <div className="sf-dg-shelf">
        {toShow.map((p, i) => (
          <DigitalCard key={p.id} p={p} store={store} index={i} />
        ))}
      </div>
    </section>
  );
}

function DigitalRow({ p, store, index }: { p: StorefrontProduct; store: SectionProps["store"]; index: number }) {
  const action = useCardAction();
  const act = action(p, { cart: "Get access", digital: "Get access", soldOut: "Sold out" });
  const trigger = useQuickViewTrigger(p);
  const ready = p.product_type !== "digital" || (p.file_count ?? 0) > 0;

  return (
    <article className="sf-dg-row sf-card-tap" {...trigger}>
      <DigitalTile p={p} index={index} className="sf-dg-row-tile" />
      <div className="sf-dg-row-copy">
        <div className="sf-dg-row-top">
          {p.category && <span className="sf-dg-row-cat">{p.category.name}</span>}
          <span className="sf-dg-chip"><HugeiconsIcon icon={File01Icon} size={11} /> {fileLabel(p)}</span>
          {ready && <span className="sf-dg-chip"><HugeiconsIcon icon={FlashIcon} size={11} /> Instant download</span>}
        </div>
        <h3>{p.name}</h3>
        {p.short_description && <p className="sf-dg-row-desc">{p.short_description}</p>}
      </div>
      <div className="sf-dg-row-buy">
        <span className="sf-dg-price">{formatPrice(store, p.base_price)}</span>
        {act.kind !== "none" && (
          <button className="sf-dg-get" disabled={act.disabled} onClick={act.run}>
            {act.kind === "enquire"
              ? <HugeiconsIcon icon={Mail01Icon} size={13} />
              : <HugeiconsIcon icon={Download04Icon} size={13} />}
            {act.label}
          </button>
        )}
      </div>
    </article>
  );
}

function DigitalCatalog({ s, store }: SectionProps) {
  const { products } = useStorefront();
  const { active, setActive } = useFacet();
  const [sort, setSort] = useState<Sort>("featured");
  const all = products || [];
  const toShow = useMemo(
    () => sortProducts(applyFacet(all, active), sort),
    [all, active, sort],
  );
  if (!s.enabled) return null;

  const raw = deriveFacets(all);
  const activeLabel = raw.find(f => f.id === active)?.label;

  return (
    <section className="sf-dg-library">
      <div className="sf-dg-gh">
        <div>
          <span className="sf-dg-eyebrow">The full library</span>
          <h2 className="sf-d">{str(s.settings.title, "All downloads")}</h2>
        </div>
        <div className="sf-dg-gh-meta">
          <span className="sf-dg-count">
            {toShow.length} {toShow.length === 1 ? "download" : "downloads"}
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
        <div className="sf-dg-list">
          {toShow.map((p, i) => (
            <DigitalRow key={p.id} p={p} store={store} index={i} />
          ))}
        </div>
      )}
    </section>
  );
}

const DIGITAL_STEPS = [
  {
    icon: Search01Icon,
    title: "Pick what you need",
    copy: "Browse the library, preview the details and add it to your basket.",
  },
  {
    icon: Download04Icon,
    title: "Pay and download",
    copy: "Your private link is ready the moment payment clears — no waiting for delivery.",
  },
  {
    icon: RefreshIcon,
    title: "Keep it for good",
    copy: "Re-download any time and receive future updates at no extra cost.",
  },
];

function DigitalAbout({ s, store }: SectionProps) {
  if (!s.enabled) return null;
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I have a question about a digital download.`);

  return (
    <section className="sf-dg-about">
      <div className="sf-dg-about-i">
        <div className="sf-dg-about-head">
          <span className="sf-dg-eyebrow">How it works</span>
          <h2 className="sf-d">{str(s.settings.title, "Buy once, keep forever")}</h2>
          <p>
            {str(s.settings.content, "Pick what you need and pay. Your download link arrives straight away, and stays in your order history for good. Every file comes with a plain-language guide, and updates are free.")}
          </p>
        </div>
        <div className="sf-dg-steps">
          {DIGITAL_STEPS.map((step, i) => (
            <div key={step.title} className="sf-dg-step">
              <div className="sf-dg-step-top">
                <span className="sf-dg-step-ic"><HugeiconsIcon icon={step.icon} size={19} /></span>
                <span className="sf-dg-step-no">{String(i + 1).padStart(2, "0")}</span>
              </div>
              <strong>{step.title}</strong>
              <span>{step.copy}</span>
            </div>
          ))}
        </div>
        {wa && (
          <p style={{ marginTop: 24, fontSize: 13.5, opacity: .7 }}>
            Questions before you buy?{" "}
            <a href={wa} target="_blank" rel="noopener noreferrer" style={{ color: "var(--sf-primary)", fontWeight: 700 }}>
              Message us on WhatsApp
            </a>
            .
          </p>
        )}
      </div>
    </section>
  );
}

function DigitalPromo({ s }: SectionProps) {
  if (!s.enabled) return null;
  return (
    <section className="sf-dg-promo">
      <div className="sf-dg-promo-i">
        <div>
          <h3 className="sf-d">{str(s.settings.title, "New releases, straight to your inbox")}</h3>
          <p>
            {str(s.settings.subtitle, "Get one email when something new lands in the library. Nothing else.")}
          </p>
        </div>
        <Link href={str(s.settings.button_url, "/shop")} className="sf-dg-promo-btn">
          {str(s.settings.button_text, "Browse the library")}
          <HugeiconsIcon icon={SparklesIcon} size={15} />
        </Link>
      </div>
    </section>
  );
}

const digital: LayoutModule = {
  styles,
  sections: {
    hero: DigitalHero,
    categories: DigitalCategories,
    featured_products: DigitalFeatured,
    catalog: DigitalCatalog,
    about: DigitalAbout,
    promo_banner: DigitalPromo,
  },
};

export default digital;
