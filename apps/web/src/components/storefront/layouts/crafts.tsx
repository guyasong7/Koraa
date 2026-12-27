"use client";
/**
 * Handmade & Crafts — artisan, maker-led.
 *
 * Built for the crafts vertical: a warm split hero with a handmade seal and
 * tall maker photograph, craft tiles with a stitched frame, a horizontal
 * artisan picks rail, a generous grid catalogue and a maker story that closes
 * with custom-order prompts.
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
  HammerIcon,
  Mail01Icon,
  ShoppingBag03Icon,
  SparklesIcon,
} from "@hugeicons/core-free-icons";

const styles = `
.sf-l-crafts .sf-cr-eyebrow { display: inline-block; font-size: 11px; font-weight: 800; letter-spacing: .2em; text-transform: uppercase; color: var(--sf-primary); margin-bottom: 14px; }

/* Split hero, photograph left with a maker seal */
.sf-l-crafts .sf-cr-hero { display: grid; grid-template-columns: minmax(0, 1.02fr) minmax(0, .98fr); min-height: 580px; max-width: 1380px; margin: 0 auto; padding: clamp(26px, 4vw, 52px) 40px; gap: clamp(26px, 4vw, 58px); align-items: center; }
.sf-l-crafts .sf-cr-hero-media { position: relative; min-height: 440px; aspect-ratio: 5/6; border-radius: 10px; overflow: hidden; background: linear-gradient(155deg, color-mix(in srgb, var(--sf-primary) 26%, var(--sf-bg)), color-mix(in srgb, var(--sf-accent) 20%, var(--sf-secondary))); }
.sf-l-crafts .sf-cr-hero-media img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sf-l-crafts .sf-cr-hero-ph { position: absolute; inset: 0; background: linear-gradient(150deg, var(--sf-primary), var(--sf-accent) 72%, #3a1c06); }
.sf-l-crafts .sf-cr-hero-media::after { content: ""; position: absolute; inset: 12px; border: 1.5px dashed rgba(255,255,255,.5); border-radius: 6px; pointer-events: none; z-index: 1; }
.sf-l-crafts .sf-cr-seal { position: absolute; right: 18px; top: 18px; z-index: 3; width: 104px; height: 104px; border-radius: 50%; background: var(--sf-bg); color: var(--sf-primary); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; text-align: center; box-shadow: 0 12px 30px -16px rgba(0,0,0,.55); border: 2px solid var(--sf-primary); transform: rotate(7deg); }
.sf-l-crafts .sf-cr-seal strong { font-size: 11px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; line-height: 1.25; }
.sf-l-crafts .sf-cr-seal span { font-size: 10px; letter-spacing: .08em; opacity: .7; }
.sf-l-crafts .sf-cr-hero-media .sf-hs { bottom: 16px; }

.sf-l-crafts .sf-cr-hero-copy { padding: 6px 0; }
.sf-l-crafts .sf-cr-h { font-size: clamp(36px, 4.7vw, 62px); line-height: 1.03; font-weight: 800; letter-spacing: -.03em; margin-bottom: 20px; max-width: 14ch; }
.sf-l-crafts .sf-cr-sub { font-size: 17px; line-height: 1.75; opacity: .72; max-width: 47ch; margin-bottom: 28px; }
.sf-l-crafts .sf-cr-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 28px; }
.sf-l-crafts .sf-cr-cta, .sf-l-crafts .sf-cr-ghost { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 14px 26px; border-radius: var(--sf-r, 10px); font-family: inherit; font-size: 14px; font-weight: 800; text-decoration: none; cursor: pointer; transition: filter .15s, transform .15s, border-color .15s, color .15s; }
.sf-l-crafts .sf-cr-cta { background: var(--sf-primary); color: #fff; border: 1px solid var(--sf-primary); }
.sf-l-crafts .sf-cr-cta:hover { filter: brightness(1.08); transform: translateY(-1px); }
.sf-l-crafts .sf-cr-ghost { background: transparent; color: var(--sf-text); border: 1px solid color-mix(in srgb, var(--sf-text) 20%, transparent); }
.sf-l-crafts .sf-cr-ghost:hover { border-color: var(--sf-primary); color: var(--sf-primary); }
.sf-l-crafts .sf-cr-marks { display: flex; flex-wrap: wrap; gap: 8px; }
.sf-l-crafts .sf-cr-mark { display: inline-flex; align-items: center; gap: 6px; padding: 7px 13px; border-radius: 9999px; background: color-mix(in srgb, var(--sf-secondary) 76%, var(--sf-bg)); border: 1px solid color-mix(in srgb, var(--sf-primary) 18%, transparent); font-size: 12px; font-weight: 700; color: var(--sf-text); }
.sf-l-crafts .sf-cr-mark svg { color: var(--sf-primary); }

.sf-l-crafts .sf-cr-sec { max-width: 1380px; margin: 0 auto; padding: 76px 40px; }
.sf-l-crafts .sf-cr-head { margin-bottom: 32px; }
.sf-l-crafts .sf-cr-head--row { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; }
.sf-l-crafts .sf-cr-head h2 { font-size: clamp(27px, 3.1vw, 40px); line-height: 1.08; font-weight: 800; letter-spacing: -.025em; }
.sf-l-crafts .sf-cr-more { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: var(--sf-primary); text-decoration: none; border-bottom: 1.5px solid currentColor; padding-bottom: 3px; }

/* Craft tiles */
.sf-l-crafts .sf-cr-cats-sec { padding-top: 58px; padding-bottom: 30px; }
.sf-l-crafts .sf-cr-cats { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 18px; }
.sf-l-crafts .sf-cr-tile { position: relative; display: flex; flex-direction: column; padding: 10px; border-radius: 12px; border: 1.5px solid color-mix(in srgb, var(--sf-primary) 22%, transparent); background: color-mix(in srgb, var(--sf-secondary) 40%, var(--sf-bg)); color: var(--sf-text); font-family: inherit; text-align: left; cursor: pointer; transition: transform .22s, box-shadow .22s, border-color .22s; }
.sf-l-crafts .sf-cr-tile::after { content: ""; position: absolute; inset: 5px; border: 1px dashed color-mix(in srgb, var(--sf-primary) 26%, transparent); border-radius: 8px; pointer-events: none; }
.sf-l-crafts .sf-cr-tile:hover { transform: translateY(-3px) rotate(-.4deg); box-shadow: 0 20px 40px -28px rgba(80, 42, 8, .55); border-color: var(--sf-primary); }
.sf-l-crafts .sf-cr-tile.is-on { border-color: var(--sf-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--sf-primary) 25%, transparent); }
.sf-l-crafts .sf-cr-tile-img { position: relative; z-index: 1; aspect-ratio: 4/3; border-radius: 7px; overflow: hidden; background: color-mix(in srgb, var(--sf-primary) 14%, var(--sf-bg)); display: flex; align-items: center; justify-content: center; }
.sf-l-crafts .sf-cr-tile-img img { width: 100%; height: 100%; object-fit: cover; transition: transform .5s cubic-bezier(.2,.8,.2,1); }
.sf-l-crafts .sf-cr-tile:hover .sf-cr-tile-img img { transform: scale(1.05); }
.sf-l-crafts .sf-cr-tile-ph { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; color: #fff; background: linear-gradient(145deg, var(--sf-primary), var(--sf-accent)); }
.sf-l-crafts .sf-cr-tile-cb { position: relative; z-index: 1; padding: 13px 8px 8px; display: flex; flex-direction: column; gap: 3px; }
.sf-l-crafts .sf-cr-tile-name { font-size: 16px; font-weight: 800; line-height: 1.2; }
.sf-l-crafts .sf-cr-tile-count { font-size: 12px; opacity: .58; font-weight: 600; }
.sf-l-crafts .sf-cr-tile-arrow { position: absolute; top: 20px; right: 20px; z-index: 2; width: 30px; height: 30px; border-radius: 50%; background: color-mix(in srgb, var(--sf-bg) 90%, transparent); color: var(--sf-primary); display: inline-flex; align-items: center; justify-content: center; box-shadow: 0 6px 14px -8px rgba(0,0,0,.4); }

/* Artisan picks rail */
.sf-l-crafts .sf-cr-feat { padding-top: 38px; }
.sf-l-crafts .sf-cr-rail { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(228px, 1fr); gap: 18px; overflow-x: auto; padding-bottom: 12px; scroll-snap-type: x mandatory; }
.sf-l-crafts .sf-cr-rail > * { scroll-snap-align: start; }
.sf-l-crafts .sf-cr-rail::-webkit-scrollbar { height: 8px; }
.sf-l-crafts .sf-cr-rail::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--sf-primary) 30%, transparent); border-radius: 9999px; }
.sf-l-crafts .sf-cr-pick { display: flex; flex-direction: column; cursor: pointer; }
.sf-l-crafts .sf-cr-pick-i { position: relative; aspect-ratio: 1/1; border-radius: 10px; overflow: hidden; background: color-mix(in srgb, var(--sf-secondary) 68%, var(--sf-bg)); margin-bottom: 12px; display: flex; align-items: center; justify-content: center; border: 1px solid color-mix(in srgb, var(--sf-text) 7%, transparent); }
.sf-l-crafts .sf-cr-pick-i img { width: 100%; height: 100%; object-fit: var(--sf-img-fit, cover); transition: transform .5s cubic-bezier(.2,.8,.2,1); }
.sf-l-crafts .sf-cr-pick:hover .sf-cr-pick-i img { transform: scale(1.05); }
.sf-l-crafts .sf-cr-noimg { font-size: 11px; letter-spacing: .16em; text-transform: uppercase; opacity: .35; }
.sf-l-crafts .sf-cr-tag { position: absolute; top: 10px; left: 10px; z-index: 2; padding: 4px 9px; border-radius: 4px; background: var(--sf-bg); color: var(--sf-primary); font-size: 10px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; }
.sf-l-crafts .sf-cr-pick-cb { display: flex; flex-direction: column; gap: 3px; padding: 0 2px; flex: 1; }
.sf-l-crafts .sf-cr-cat { font-size: 10.5px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: var(--sf-primary); }
.sf-l-crafts .sf-cr-pick h3 { font-size: 14.5px; line-height: 1.35; font-weight: 700; margin: 0; }
.sf-l-crafts .sf-cr-pick-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: auto; padding-top: 10px; }
.sf-l-crafts .sf-cr-price { font-size: 14.5px; font-weight: 800; color: var(--sf-primary); white-space: nowrap; }
.sf-l-crafts .sf-cr-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 14px; border-radius: var(--sf-r, 10px); border: none; background: var(--sf-primary); color: #fff; font-family: inherit; font-size: 12px; font-weight: 800; cursor: pointer; transition: filter .15s; }
.sf-l-crafts .sf-cr-btn:hover:not(:disabled) { filter: brightness(1.08); }
.sf-l-crafts .sf-cr-btn:disabled { opacity: .5; cursor: default; }

/* Catalogue */
.sf-l-crafts .sf-cr-catalog { max-width: 1380px; margin: 0 auto; padding: 34px 40px 88px; }
.sf-l-crafts .sf-cr-gh { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; margin-bottom: 20px; }
.sf-l-crafts .sf-cr-gh h2 { font-size: clamp(26px, 3vw, 38px); font-weight: 800; letter-spacing: -.025em; }
.sf-l-crafts .sf-cr-gh-meta { display: flex; align-items: center; gap: 14px; }
.sf-l-crafts .sf-cr-count { font-size: 12px; opacity: .55; font-weight: 600; }
.sf-l-crafts .sf-cr-gh select { padding: 8px 12px; border: 1px solid color-mix(in srgb, var(--sf-text) 14%, transparent); border-radius: var(--sf-r, 10px); background: transparent; color: var(--sf-text); font-family: inherit; font-size: 13px; cursor: pointer; }
.sf-l-crafts .sf-cr-tabs { display: flex; gap: 18px; flex-wrap: wrap; margin-bottom: 26px; border-bottom: 1px solid color-mix(in srgb, var(--sf-text) 10%, transparent); }
.sf-l-crafts .sf-cr-tab { padding: 0 0 10px; border: none; border-bottom: 2px solid transparent; background: transparent; color: var(--sf-text); font-family: inherit; font-size: 13px; font-weight: 700; cursor: pointer; opacity: .6; transition: opacity .15s, border-color .15s; }
.sf-l-crafts .sf-cr-tab.is-on { opacity: 1; border-color: var(--sf-primary); color: var(--sf-primary); }
.sf-l-crafts .sf-cr-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 30px 24px; }
.sf-l-crafts .sf-cr-card { display: flex; flex-direction: column; cursor: pointer; }
.sf-l-crafts .sf-cr-card-i { position: relative; aspect-ratio: 1/1; border-radius: 10px; overflow: hidden; background: color-mix(in srgb, var(--sf-secondary) 68%, var(--sf-bg)); margin-bottom: 14px; display: flex; align-items: center; justify-content: center; }
.sf-l-crafts .sf-cr-card-i img { width: 100%; height: 100%; object-fit: var(--sf-img-fit, cover); transition: transform .5s cubic-bezier(.2,.8,.2,1); }
.sf-l-crafts .sf-cr-card:hover .sf-cr-card-i img { transform: scale(1.04); }
.sf-l-crafts .sf-cr-card-cb { display: flex; flex-direction: column; gap: 4px; flex: 1; }
.sf-l-crafts .sf-cr-card-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.sf-l-crafts .sf-cr-card h3 { font-size: 16px; line-height: 1.35; font-weight: 700; margin: 0; }
.sf-l-crafts .sf-cr-desc { font-size: 13px; line-height: 1.6; opacity: .62; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sf-l-crafts .sf-cr-card-add { margin-top: 10px; align-self: flex-start; display: inline-flex; align-items: center; gap: 7px; padding: 9px 16px; border-radius: var(--sf-r, 10px); border: 1px solid color-mix(in srgb, var(--sf-primary) 40%, transparent); background: transparent; color: var(--sf-primary); font-family: inherit; font-size: 12.5px; font-weight: 800; cursor: pointer; transition: background .15s, color .15s, border-color .15s; }
.sf-l-crafts .sf-cr-card-add:hover:not(:disabled) { background: var(--sf-primary); border-color: var(--sf-primary); color: #fff; }
.sf-l-crafts .sf-cr-card-add:disabled { opacity: .45; cursor: default; }

/* Maker story */
.sf-l-crafts .sf-cr-about { background: color-mix(in srgb, var(--sf-secondary) 52%, var(--sf-bg)); padding: 88px 40px; }
.sf-l-crafts .sf-cr-about-i { max-width: 1240px; margin: 0 auto; display: grid; grid-template-columns: minmax(0, .92fr) minmax(0, 1.08fr); gap: 58px; align-items: center; }
.sf-l-crafts .sf-cr-about-media { position: relative; padding: 12px; }
.sf-l-crafts .sf-cr-about-media::before { content: ""; position: absolute; inset: 0; border: 1.5px solid color-mix(in srgb, var(--sf-primary) 35%, transparent); border-radius: 14px; transform: rotate(-1.6deg); }
.sf-l-crafts .sf-cr-about-media img, .sf-l-crafts .sf-cr-about-ph { position: relative; width: 100%; aspect-ratio: 4/3; object-fit: cover; border-radius: 10px; display: block; background: linear-gradient(145deg, var(--sf-primary), var(--sf-accent)); box-shadow: 0 24px 50px -32px rgba(80, 42, 8, .55); }
.sf-l-crafts .sf-cr-about-copy h2 { font-size: clamp(28px, 3.4vw, 46px); line-height: 1.08; font-weight: 800; letter-spacing: -.025em; margin-bottom: 18px; }
.sf-l-crafts .sf-cr-about-copy p { font-size: 16px; line-height: 1.8; opacity: .72; max-width: 52ch; margin-bottom: 26px; }
.sf-l-crafts .sf-cr-about-actions { display: flex; flex-wrap: wrap; gap: 10px; }

/* Custom order band */
.sf-l-crafts .sf-cr-promo { padding: 0 40px 88px; }
.sf-l-crafts .sf-cr-promo-i { max-width: 1300px; margin: 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 32px; flex-wrap: wrap; padding: clamp(30px, 4vw, 50px); border-radius: 16px; background: var(--sf-primary); color: #fff; position: relative; overflow: hidden; }
.sf-l-crafts .sf-cr-promo-i::after { content: ""; position: absolute; right: -40px; bottom: -70px; width: 240px; height: 240px; border-radius: 50%; border: 2px dashed rgba(255,255,255,.25); pointer-events: none; }
.sf-l-crafts .sf-cr-promo-copy { max-width: 580px; position: relative; z-index: 1; }
.sf-l-crafts .sf-cr-promo h3 { font-size: clamp(26px, 3vw, 38px); line-height: 1.08; font-weight: 800; letter-spacing: -.025em; margin-bottom: 12px; }
.sf-l-crafts .sf-cr-promo p { font-size: 15px; line-height: 1.7; color: rgba(255,255,255,.84); }
.sf-l-crafts .sf-cr-promo-actions { position: relative; z-index: 1; display: flex; flex-wrap: wrap; gap: 10px; }
.sf-l-crafts .sf-cr-promo-btn { display: inline-flex; align-items: center; gap: 8px; padding: 14px 26px; border-radius: var(--sf-r, 10px); background: #fff; color: var(--sf-primary); font-family: inherit; font-size: 14px; font-weight: 800; text-decoration: none; transition: transform .15s, filter .15s; }
.sf-l-crafts .sf-cr-promo-btn:hover { transform: translateY(-1px); filter: brightness(.97); }
.sf-l-crafts .sf-cr-promo-wa { background: transparent; color: #fff; border: 1px solid rgba(255,255,255,.55); }

@media (max-width: 1040px) {
  .sf-l-crafts .sf-cr-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 900px) {
  .sf-l-crafts .sf-cr-hero { grid-template-columns: 1fr; padding: 30px 20px; min-height: 0; gap: 30px; }
  .sf-l-crafts .sf-cr-hero-media { min-height: 320px; aspect-ratio: 4/3; }
  .sf-l-crafts .sf-cr-sec { padding: 54px 20px; }
  .sf-l-crafts .sf-cr-catalog { padding: 28px 20px 64px; }
  .sf-l-crafts .sf-cr-about { padding: 60px 20px; }
  .sf-l-crafts .sf-cr-about-i { grid-template-columns: 1fr; gap: 34px; }
  .sf-l-crafts .sf-cr-promo { padding: 0 20px 64px; }
}
@media (max-width: 640px) {
  .sf-l-crafts .sf-cr-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 22px 12px; }
  .sf-l-crafts .sf-cr-cats { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .sf-l-crafts .sf-cr-tile-cb { padding: 10px 6px 6px; }
  .sf-l-crafts .sf-cr-tile-name { font-size: 13.5px; }
  .sf-l-crafts .sf-cr-seal { width: 82px; height: 82px; right: 12px; top: 12px; }
  .sf-l-crafts .sf-cr-seal strong { font-size: 9.5px; }
  .sf-l-crafts .sf-cr-seal span { font-size: 9px; }
  .sf-l-crafts .sf-cr-card h3 { font-size: 14px; }
  .sf-l-crafts .sf-cr-rail { grid-auto-columns: minmax(200px, 78vw); }
  .sf-l-crafts .sf-cr-actions .sf-cr-cta, .sf-l-crafts .sf-cr-actions .sf-cr-ghost { padding: 12px 20px; }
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

function CraftsHero({ s, store }: SectionProps) {
  const show = useHeroSlides(s.settings);
  if (!s.enabled) return null;
  const cur = show.current;
  const animated = show.slides.length > 1;
  const enter = animated ? { "data-sf-slide-enter": "" } : {};
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I'd like to ask about a handmade piece.`);

  return (
    <section className="sf-cr-hero" data-sf-transition={show.transition} {...show.pauseHandlers}>
      <div className="sf-cr-hero-media">
        {cur.image
          ? <img key={animated ? show.index : undefined} {...enter} src={cur.image} alt="" />
          : <div key={animated ? show.index : undefined} {...enter} className="sf-cr-hero-ph" />}
        <span className="sf-cr-seal" aria-hidden="true">
          <HugeiconsIcon icon={HammerIcon} size={18} />
          <strong>Made by hand</strong>
          <span>small batch</span>
        </span>
        <HeroSlideshowControls show={show} />
      </div>
      <div className="sf-cr-hero-copy" key={animated ? `copy-${show.index}` : undefined} {...enter}>
        <span className="sf-cr-eyebrow">{store.name} · Artisan goods</span>
        <h1 className="sf-cr-h sf-d">{cur.title || `Welcome to ${store.name}`}</h1>
        <p className="sf-cr-sub">
          {cur.subtitle || store.tagline || "Artisan-crafted pieces shaped by local makers — woven, carved, painted and finished one at a time."}
        </p>
        <div className="sf-cr-actions">
          <Link href={cur.button_url || "/shop"} className="sf-cr-cta">
            {cur.button_text || "Shop handmade"}
            <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
          </Link>
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="sf-cr-ghost">
              Talk to the maker
            </a>
          )}
        </div>
        <div className="sf-cr-marks">
          <span className="sf-cr-mark"><HugeiconsIcon icon={SparklesIcon} size={13} /> One-of-a-kind</span>
          <span className="sf-cr-mark"><HugeiconsIcon icon={HammerIcon} size={13} /> Hand-finished</span>
          <span className="sf-cr-mark"><HugeiconsIcon icon={SparklesIcon} size={13} /> Made to order</span>
        </div>
      </div>
    </section>
  );
}

function CraftsCategories({ s }: SectionProps) {
  const { products } = useStorefront();
  const { active, setActive } = useFacet();
  if (!s.enabled) return null;

  const raw = deriveFacets(products || []);
  const categories = raw.filter(f => f.id.startsWith("cat:"));
  const all = raw.find(f => f.id === "all");
  const facets = bool(s.settings.show_all, true) && all
    ? [{ id: "all", label: "All crafts", count: all.count }, ...categories]
    : categories;
  if (facets.length < 2) return null;

  return (
    <section className="sf-cr-sec sf-cr-cats-sec">
      {str(s.settings.title) && (
        <header className="sf-cr-head">
          <span className="sf-cr-eyebrow">Browse the stalls</span>
          <h2 className="sf-d">{str(s.settings.title)}</h2>
        </header>
      )}
      <div className="sf-cr-cats">
        {facets.map((f, i) => {
          const img = applyFacet(products || [], f.id).find(p => p.image)?.image;
          const on = active === f.id;
          return (
            <button
              key={f.id}
              type="button"
              className={`sf-cr-tile${on ? " is-on" : ""}`}
              onClick={() => setActive(on ? "all" : f.id)}
              aria-pressed={on}
            >
              <span className="sf-cr-tile-img">
                {img
                  ? <img src={img} alt="" />
                  : <span className="sf-cr-tile-ph"><HugeiconsIcon icon={HammerIcon} size={28} /></span>}
                <span className="sf-cr-tile-arrow" aria-hidden="true">
                  <HugeiconsIcon icon={ArrowRight01Icon} size={13} />
                </span>
              </span>
              <span className="sf-cr-tile-cb">
                <span className="sf-cr-tile-name sf-d">{f.label}</span>
                <span className="sf-cr-tile-count">
                  {f.count} {f.count === 1 ? "piece" : "pieces"}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function CraftsPickCard({ p, store }: { p: StorefrontProduct; store: SectionProps["store"] }) {
  const action = useCardAction();
  const act = action(p, { cart: "Add to bag", soldOut: "Sold out", digital: "Buy & download" });
  const trigger = useQuickViewTrigger(p);
  const tag = p.is_on_sale ? "Sale" : p.is_featured ? "Maker pick" : null;

  return (
    <article className="sf-cr-pick sf-card-tap" {...trigger}>
      <div className="sf-cr-pick-i">
        <ProductMedia product={p} placeholder={<span className="sf-cr-noimg">No image</span>} />
        {tag && <span className="sf-cr-tag">{tag}</span>}
        <PinSaveButton product={p} store={store} />
      </div>
      <div className="sf-cr-pick-cb">
        {p.category && <span className="sf-cr-cat">{p.category.name}</span>}
        <h3>{p.name}</h3>
        <StockNote p={p} />
        <div className="sf-cr-pick-foot">
          <span className="sf-cr-price">{formatPrice(store, p.base_price)}</span>
          {act.kind !== "none" && (
            <button className="sf-cr-btn" disabled={act.disabled} onClick={act.run}>
              {act.kind === "enquire"
                ? <HugeiconsIcon icon={Mail01Icon} size={13} />
                : <HugeiconsIcon icon={ShoppingBag03Icon} size={13} />}
              {act.label}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function CraftsFeatured({ s, store }: SectionProps) {
  const { products } = useStorefront();
  if (!s.enabled) return null;
  const all = products || [];
  const featured = all.filter(p => p.is_featured).slice(0, 6);
  const toShow = featured.length >= 2 ? featured : all.slice(0, 6);
  if (toShow.length === 0) return null;

  return (
    <section className="sf-cr-sec sf-cr-feat">
      <header className="sf-cr-head sf-cr-head--row">
        <div>
          <span className="sf-cr-eyebrow">Chosen by the workshop</span>
          <h2 className="sf-d">{str(s.settings.title, "Artisan picks")}</h2>
        </div>
        <Link href="/shop" className="sf-cr-more">
          View all <HugeiconsIcon icon={ArrowRight01Icon} size={13} />
        </Link>
      </header>
      <div className="sf-cr-rail">
        {toShow.map(p => (
          <CraftsPickCard key={p.id} p={p} store={store} />
        ))}
      </div>
    </section>
  );
}

function CraftsCard({ p, store }: { p: StorefrontProduct; store: SectionProps["store"] }) {
  const action = useCardAction();
  const act = action(p, { cart: "Add to bag", soldOut: "Sold out", digital: "Buy & download" });
  const trigger = useQuickViewTrigger(p);
  const tag = p.is_on_sale ? "Sale" : p.is_featured ? "Maker pick" : null;

  return (
    <article className="sf-cr-card sf-card-tap" {...trigger}>
      <div className="sf-cr-card-i">
        <ProductMedia product={p} placeholder={<span className="sf-cr-noimg">No image</span>} />
        {tag && <span className="sf-cr-tag">{tag}</span>}
        <PinSaveButton product={p} store={store} />
      </div>
      <div className="sf-cr-card-cb">
        {p.category && <span className="sf-cr-cat">{p.category.name}</span>}
        <div className="sf-cr-card-row">
          <h3>{p.name}</h3>
          <span className="sf-cr-price">{formatPrice(store, p.base_price)}</span>
        </div>
        {p.short_description && <p className="sf-cr-desc">{p.short_description}</p>}
        <StockNote p={p} />
        {act.kind !== "none" && (
          <button className="sf-cr-card-add" disabled={act.disabled} onClick={act.run}>
            {act.kind === "enquire"
              ? <HugeiconsIcon icon={Mail01Icon} size={13} />
              : <HugeiconsIcon icon={ShoppingBag03Icon} size={13} />}
            {act.label}
          </button>
        )}
      </div>
    </article>
  );
}

function CraftsCatalog({ s, store }: SectionProps) {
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
  const tabs = bool(s.settings.show_all, true)
    ? raw
    : raw.filter(f => f.id !== "all");
  const activeLabel = raw.find(f => f.id === active)?.label;

  return (
    <section className="sf-cr-catalog">
      <div className="sf-cr-gh">
        <div>
          <span className="sf-cr-eyebrow">From the workshop</span>
          <h2 className="sf-d">{str(s.settings.title, "All handmade pieces")}</h2>
        </div>
        <div className="sf-cr-gh-meta">
          <span className="sf-cr-count">
            {toShow.length} {toShow.length === 1 ? "piece" : "pieces"}
          </span>
          <select value={sort} onChange={e => setSort(e.target.value as Sort)} aria-label="Sort products">
            <option value="featured">Featured</option>
            <option value="price-asc">Price: Low–High</option>
            <option value="price-desc">Price: High–Low</option>
          </select>
        </div>
      </div>

      {tabs.length > 1 && (
        <div className="sf-cr-tabs" role="tablist" aria-label="Filter by craft">
          {tabs.map(f => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={active === f.id}
              className={`sf-cr-tab${active === f.id ? " is-on" : ""}`}
              onClick={() => setActive(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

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
        <div className="sf-cr-grid">
          {toShow.map(p => (
            <CraftsCard key={p.id} p={p} store={store} />
          ))}
        </div>
      )}
    </section>
  );
}

function CraftsAbout({ s, store }: SectionProps) {
  if (!s.enabled) return null;
  const image = str(s.settings.image);
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I'd like to commission a handmade piece.`);
  const email = mailtoUrl(store.email);

  return (
    <section className="sf-cr-about">
      <div className="sf-cr-about-i">
        <div className="sf-cr-about-media">
          {image
            ? <img src={image} alt="" />
            : <div className="sf-cr-about-ph" />}
        </div>
        <div className="sf-cr-about-copy">
          <span className="sf-cr-eyebrow">Every piece has a maker</span>
          <h2 className="sf-d">{str(s.settings.title, "Made slowly, kept for years")}</h2>
          <p>
            {str(s.settings.content, "We work directly with independent artisans who shape each piece by hand. Small variations in colour, grain and finish are part of the craft — no two pieces are exactly alike.")}
          </p>
          <div className="sf-cr-about-actions">
            <Link href="/shop" className="sf-cr-cta">
              Meet the pieces <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
            </Link>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="sf-cr-ghost">
                Commission a piece
              </a>
            )}
            {email && <a href={email} className="sf-cr-ghost">Email the workshop</a>}
          </div>
        </div>
      </div>
    </section>
  );
}

function CraftsPromo({ s, store }: SectionProps) {
  if (!s.enabled) return null;
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I'd like to start a custom order.`);
  return (
    <section className="sf-cr-promo">
      <div className="sf-cr-promo-i">
        <div className="sf-cr-promo-copy">
          <h3 className="sf-d">{str(s.settings.title, "Made to order, made to last")}</h3>
          <p>
            {str(s.settings.subtitle, "Commission a piece in your colours or size — talk to the maker directly.")}
          </p>
        </div>
        <div className="sf-cr-promo-actions">
          <Link href={str(s.settings.button_url, "/shop")} className="sf-cr-promo-btn">
            {str(s.settings.button_text, "Start a custom order")}
            <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
          </Link>
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="sf-cr-promo-btn sf-cr-promo-wa">
              Message the maker
            </a>
          )}
        </div>
      </div>
    </section>
  );
}

const crafts: LayoutModule = {
  styles,
  sections: {
    hero: CraftsHero,
    categories: CraftsCategories,
    featured_products: CraftsFeatured,
    catalog: CraftsCatalog,
    about: CraftsAbout,
    promo_banner: CraftsPromo,
  },
};

export default crafts;
