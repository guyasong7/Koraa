"use client";
/**
 * Accessories — plum editorial collection.
 *
 * Built for the accessories vertical: a collection-cover hero with an inset
 * solid panel, landscape collection tiles, an asymmetric featured mosaic, a
 * compact shelf catalogue with hairline framing, and a full-bleed gift band.
 * The about block closes as a centred manifesto with a wide campaign image.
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
  ArrowUpRight01Icon,
  Mail01Icon,
  ShoppingBag03Icon,
} from "@hugeicons/core-free-icons";

const styles = `
.sf-l-accessories .sf-ac-eyebrow { display: inline-block; font-size: 11px; font-weight: 800; letter-spacing: .24em; text-transform: uppercase; color: var(--sf-primary); margin-bottom: 16px; }

/* Collection cover with inset solid panel */
.sf-l-accessories .sf-ac-hero { position: relative; min-height: 620px; display: flex; align-items: flex-end; overflow: hidden; padding: clamp(20px, 4vw, 54px); background: linear-gradient(140deg, color-mix(in srgb, var(--sf-primary) 22%, var(--sf-bg)), color-mix(in srgb, var(--sf-accent) 28%, var(--sf-secondary))); }
.sf-l-accessories .sf-ac-hero-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sf-l-accessories .sf-ac-hero-scrim { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(0,0,0,.42) 0%, rgba(0,0,0,.08) 58%, transparent 100%); }
.sf-l-accessories .sf-ac-hero-panel { position: relative; z-index: 1; max-width: 560px; padding: 46px clamp(26px, 4vw, 54px); background: var(--sf-primary); color: #fff; border-radius: 4px; box-shadow: 0 30px 70px -28px rgba(0,0,0,.55); }
.sf-l-accessories .sf-ac-hero .sf-ac-eyebrow { color: rgba(255,255,255,.78); margin-bottom: 14px; }
.sf-l-accessories .sf-ac-h { font-size: clamp(34px, 4.2vw, 58px); line-height: 1.02; font-weight: 800; letter-spacing: -.025em; margin-bottom: 18px; }
.sf-l-accessories .sf-ac-sub { font-size: 16px; line-height: 1.72; color: rgba(255,255,255,.82); margin-bottom: 28px; max-width: 44ch; }
.sf-l-accessories .sf-ac-hero-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.sf-l-accessories .sf-ac-hero-btn { display: inline-flex; align-items: center; gap: 8px; padding: 14px 26px; border-radius: var(--sf-r, 10px); background: #fff; color: var(--sf-primary); font-family: inherit; font-size: 14px; font-weight: 800; text-decoration: none; border: 1px solid #fff; transition: transform .15s, filter .15s; }
.sf-l-accessories .sf-ac-hero-btn:hover { transform: translateY(-1px); filter: brightness(.97); }
.sf-l-accessories .sf-ac-hero-ghost { display: inline-flex; align-items: center; gap: 8px; padding: 14px 24px; border-radius: var(--sf-r, 10px); background: transparent; color: #fff; border: 1px solid rgba(255,255,255,.5); font-family: inherit; font-size: 14px; font-weight: 800; text-decoration: none; transition: border-color .15s, background .15s; }
.sf-l-accessories .sf-ac-hero-ghost:hover { border-color: #fff; background: rgba(255,255,255,.08); }
.sf-l-accessories .sf-ac-hero-meta { position: absolute; right: clamp(20px, 4vw, 54px); top: clamp(20px, 4vw, 54px); z-index: 1; display: flex; flex-direction: column; gap: 6px; align-items: flex-end; color: rgba(255,255,255,.9); font-size: 11px; font-weight: 800; letter-spacing: .2em; text-transform: uppercase; text-shadow: 0 1px 14px rgba(0,0,0,.4); }
.sf-l-accessories .sf-ac-hero-meta span:last-child { opacity: .7; }

.sf-l-accessories .sf-ac-sec { max-width: 1320px; margin: 0 auto; padding: 84px 40px; }
.sf-l-accessories .sf-ac-head { margin-bottom: 34px; }
.sf-l-accessories .sf-ac-head--row { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; }
.sf-l-accessories .sf-ac-head h2 { font-size: clamp(27px, 3.1vw, 42px); line-height: 1.06; font-weight: 800; letter-spacing: -.025em; }
.sf-l-accessories .sf-ac-more { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; color: var(--sf-primary); text-decoration: none; }

/* Landscape collection tiles */
.sf-l-accessories .sf-ac-cats-sec { padding-top: 76px; padding-bottom: 40px; }
.sf-l-accessories .sf-ac-cats { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
.sf-l-accessories .sf-ac-tile { position: relative; aspect-ratio: 4/3; padding: 0; border: none; overflow: hidden; border-radius: 4px; background: linear-gradient(150deg, var(--sf-primary), color-mix(in srgb, var(--sf-accent) 72%, #000)); color: #fff; font-family: inherit; text-align: left; cursor: pointer; transition: transform .25s ease, box-shadow .25s ease; }
.sf-l-accessories .sf-ac-tile:hover { transform: translateY(-3px); box-shadow: 0 20px 44px -22px rgba(0,0,0,.45); }
.sf-l-accessories .sf-ac-tile.is-on { outline: 3px solid var(--sf-primary); outline-offset: 3px; }
.sf-l-accessories .sf-ac-tile-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: transform .65s cubic-bezier(.2,.8,.2,1); }
.sf-l-accessories .sf-ac-tile:hover .sf-ac-tile-img { transform: scale(1.06); }
.sf-l-accessories .sf-ac-tile-ph { position: absolute; inset: 0; background: linear-gradient(150deg, var(--sf-primary), color-mix(in srgb, var(--sf-accent) 68%, #000)); }
.sf-l-accessories .sf-ac-tile-scrim { position: absolute; inset: 0; background: linear-gradient(to top, rgba(0,0,0,.76), rgba(0,0,0,.02) 62%); }
.sf-l-accessories .sf-ac-tile-no { position: absolute; left: 18px; top: 16px; font-size: 11px; font-weight: 800; letter-spacing: .2em; opacity: .85; }
.sf-l-accessories .sf-ac-tile-arrow { position: absolute; right: 16px; top: 14px; width: 36px; height: 36px; border-radius: 50%; border: 1px solid rgba(255,255,255,.45); display: inline-flex; align-items: center; justify-content: center; transition: background .2s, border-color .2s, transform .2s; }
.sf-l-accessories .sf-ac-tile:hover .sf-ac-tile-arrow { background: rgba(255,255,255,.14); transform: translate(2px, -2px); }
.sf-l-accessories .sf-ac-tile-label { position: absolute; left: 18px; right: 18px; bottom: 18px; display: flex; flex-direction: column; gap: 3px; }
.sf-l-accessories .sf-ac-tile-name { font-size: 21px; line-height: 1.15; font-weight: 800; }
.sf-l-accessories .sf-ac-tile-count { font-size: 12px; font-weight: 600; opacity: .8; }

/* Featured mosaic */
.sf-l-accessories .sf-ac-feat { padding-top: 32px; }
.sf-l-accessories .sf-ac-mosaic { display: grid; grid-template-columns: minmax(0, 1.12fr) minmax(0, .88fr); gap: 26px 22px; align-items: start; }
.sf-l-accessories .sf-ac-mosaic.is-pair { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.sf-l-accessories .sf-ac-mosaic.is-solo { grid-template-columns: minmax(0, 560px); }
.sf-l-accessories .sf-ac-mosaic-card { cursor: pointer; }
.sf-l-accessories .sf-ac-mosaic-i { position: relative; overflow: hidden; border-radius: 4px; background: color-mix(in srgb, var(--sf-secondary) 82%, var(--sf-bg)); display: flex; align-items: center; justify-content: center; }
.sf-l-accessories .sf-ac-mosaic-card:not(.is-flat) .sf-ac-mosaic-i { aspect-ratio: 4/3; }
.sf-l-accessories .sf-ac-mosaic-card.is-lead .sf-ac-mosaic-i { aspect-ratio: 3/4; }
.sf-l-accessories .sf-ac-mosaic.is-solo .sf-ac-mosaic-card.is-lead .sf-ac-mosaic-i { aspect-ratio: 4/3; }
.sf-l-accessories .sf-ac-mosaic-i img { width: 100%; height: 100%; object-fit: var(--sf-img-fit, cover); transition: transform .6s cubic-bezier(.2,.8,.2,1); }
.sf-l-accessories .sf-ac-mosaic-card:hover .sf-ac-mosaic-i img { transform: scale(1.04); }
.sf-l-accessories .sf-ac-noimg { font-size: 11px; letter-spacing: .18em; text-transform: uppercase; opacity: .35; }
.sf-l-accessories .sf-ac-tag { position: absolute; top: 14px; left: 14px; z-index: 2; padding: 5px 11px; background: var(--sf-primary); color: #fff; font-size: 10px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; border-radius: 2px; }
.sf-l-accessories .sf-ac-mosaic-cb { padding: 16px 2px 0; display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.sf-l-accessories .sf-ac-mosaic-copy { min-width: 0; }
.sf-l-accessories .sf-ac-cat { display: block; font-size: 10.5px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; opacity: .5; margin-bottom: 5px; }
.sf-l-accessories .sf-ac-mosaic-copy h3 { font-size: 18px; line-height: 1.25; font-weight: 800; margin: 0 0 5px; }
.sf-l-accessories .sf-ac-price { font-size: 15px; font-weight: 800; color: var(--sf-primary); white-space: nowrap; }
.sf-l-accessories .sf-ac-mosaic-desc { font-size: 13.5px; line-height: 1.6; opacity: .62; max-width: 42ch; margin: 0 0 10px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sf-l-accessories .sf-ac-mosaic-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
.sf-l-accessories .sf-ac-btn { display: inline-flex; align-items: center; gap: 7px; padding: 10px 18px; border: none; border-radius: var(--sf-r, 10px); background: var(--sf-primary); color: #fff; font-family: inherit; font-size: 12px; font-weight: 800; letter-spacing: .02em; cursor: pointer; transition: filter .15s, transform .15s; }
.sf-l-accessories .sf-ac-btn:hover:not(:disabled) { filter: brightness(1.08); transform: translateY(-1px); }
.sf-l-accessories .sf-ac-btn:disabled { opacity: .5; cursor: default; }

/* Compact shelf catalogue */
.sf-l-accessories .sf-ac-catalog { max-width: 1320px; margin: 0 auto; padding: 40px 40px 86px; }
.sf-l-accessories .sf-ac-gh { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; margin-bottom: 26px; }
.sf-l-accessories .sf-ac-gh h2 { font-size: clamp(27px, 3.1vw, 40px); font-weight: 800; letter-spacing: -.025em; }
.sf-l-accessories .sf-ac-gh-meta { display: flex; align-items: center; gap: 14px; }
.sf-l-accessories .sf-ac-count { font-size: 12px; opacity: .55; font-weight: 600; }
.sf-l-accessories .sf-ac-gh select { padding: 8px 12px; border: 1px solid color-mix(in srgb, var(--sf-text) 16%, transparent); border-radius: var(--sf-r, 10px); background: transparent; color: var(--sf-text); font-family: inherit; font-size: 13px; cursor: pointer; }
.sf-l-accessories .sf-ac-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 18px; }
.sf-l-accessories .sf-ac-card { display: flex; flex-direction: column; padding: 12px; border: 1px solid color-mix(in srgb, var(--sf-text) 9%, transparent); border-radius: 5px; background: var(--sf-bg); cursor: pointer; transition: border-color .2s, box-shadow .2s, transform .2s; }
.sf-l-accessories .sf-ac-card:hover { border-color: color-mix(in srgb, var(--sf-primary) 50%, transparent); transform: translateY(-2px); box-shadow: 0 18px 34px -26px rgba(0,0,0,.4); }
.sf-l-accessories .sf-ac-card-i { position: relative; aspect-ratio: 1/1; overflow: hidden; border-radius: 3px; background: color-mix(in srgb, var(--sf-secondary) 82%, var(--sf-bg)); display: flex; align-items: center; justify-content: center; }
.sf-l-accessories .sf-ac-card-i img { width: 100%; height: 100%; object-fit: var(--sf-img-fit, cover); transition: transform .5s cubic-bezier(.2,.8,.2,1); }
.sf-l-accessories .sf-ac-card:hover .sf-ac-card-i img { transform: scale(1.05); }
.sf-l-accessories .sf-ac-cb { display: flex; flex-direction: column; gap: 4px; padding: 13px 2px 4px; flex: 1; }
.sf-l-accessories .sf-ac-cat-row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.sf-l-accessories .sf-ac-cb h3 { font-size: 14.5px; line-height: 1.35; font-weight: 700; margin: 0; }
.sf-l-accessories .sf-ac-card-price { font-size: 14px; font-weight: 800; color: var(--sf-primary); white-space: nowrap; }
.sf-l-accessories .sf-ac-card-add { margin-top: 10px; width: 100%; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 9px 12px; border: 1px solid color-mix(in srgb, var(--sf-text) 15%, transparent); border-radius: var(--sf-r, 10px); background: transparent; color: var(--sf-text); font-family: inherit; font-size: 11.5px; font-weight: 800; letter-spacing: .02em; cursor: pointer; transition: background .15s, color .15s, border-color .15s; }
.sf-l-accessories .sf-ac-card-add:hover:not(:disabled) { background: var(--sf-primary); border-color: var(--sf-primary); color: #fff; }
.sf-l-accessories .sf-ac-card-add:disabled { opacity: .45; cursor: default; }

/* Manifesto about */
.sf-l-accessories .sf-ac-about { padding: 92px 40px 84px; }
.sf-l-accessories .sf-ac-about-i { max-width: 1080px; margin: 0 auto; text-align: center; }
.sf-l-accessories .sf-ac-about h2 { font-size: clamp(30px, 4vw, 52px); line-height: 1.06; font-weight: 800; letter-spacing: -.03em; max-width: 20ch; margin: 0 auto 20px; }
.sf-l-accessories .sf-ac-about p { font-size: 16.5px; line-height: 1.85; opacity: .7; max-width: 62ch; margin: 0 auto 26px; }
.sf-l-accessories .sf-ac-about-actions { display: flex; justify-content: center; flex-wrap: wrap; gap: 10px; }
.sf-l-accessories .sf-ac-about-media { max-width: 1180px; margin: 46px auto 0; }
.sf-l-accessories .sf-ac-about-media img, .sf-l-accessories .sf-ac-about-ph { width: 100%; aspect-ratio: 21/9; object-fit: cover; border-radius: 6px; display: block; background: linear-gradient(140deg, var(--sf-primary), var(--sf-accent)); box-shadow: 0 28px 60px -34px rgba(0,0,0,.5); }
.sf-l-accessories .sf-ac-values { max-width: 1180px; margin: 26px auto 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid color-mix(in srgb, var(--sf-text) 12%, transparent); padding-top: 24px; gap: 16px 28px; }
.sf-l-accessories .sf-ac-value { display: flex; flex-direction: column; gap: 4px; }
.sf-l-accessories .sf-ac-value strong { font-size: 13.5px; font-weight: 800; letter-spacing: .02em; }
.sf-l-accessories .sf-ac-value span { font-size: 13px; line-height: 1.55; opacity: .6; }

/* Full-bleed gift band */
.sf-l-accessories .sf-ac-promo { background: var(--sf-primary); color: #fff; padding: 68px 40px; }
.sf-l-accessories .sf-ac-promo-i { max-width: 1240px; margin: 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 36px; flex-wrap: wrap; }
.sf-l-accessories .sf-ac-promo-copy { max-width: 620px; }
.sf-l-accessories .sf-ac-promo .sf-ac-eyebrow { color: rgba(255,255,255,.72); }
.sf-l-accessories .sf-ac-promo h3 { font-size: clamp(30px, 3.8vw, 48px); line-height: 1.04; font-weight: 800; letter-spacing: -.025em; margin-bottom: 12px; }
.sf-l-accessories .sf-ac-promo p { font-size: 15.5px; line-height: 1.75; color: rgba(255,255,255,.8); }
.sf-l-accessories .sf-ac-promo-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.sf-l-accessories .sf-ac-promo-btn { display: inline-flex; align-items: center; gap: 8px; padding: 15px 28px; border-radius: var(--sf-r, 10px); background: #fff; color: var(--sf-primary); border: 1px solid #fff; font-family: inherit; font-size: 14px; font-weight: 800; text-decoration: none; transition: transform .15s, filter .15s; }
.sf-l-accessories .sf-ac-promo-btn:hover { transform: translateY(-1px); filter: brightness(.97); }
.sf-l-accessories .sf-ac-promo-wa { display: inline-flex; align-items: center; gap: 8px; padding: 15px 24px; border-radius: var(--sf-r, 10px); background: transparent; color: #fff; border: 1px solid rgba(255,255,255,.5); font-family: inherit; font-size: 14px; font-weight: 800; text-decoration: none; }
.sf-l-accessories .sf-ac-promo-wa:hover { border-color: #fff; background: rgba(255,255,255,.08); }

@media (max-width: 1080px) {
  .sf-l-accessories .sf-ac-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .sf-l-accessories .sf-ac-hero { min-height: 540px; }
}
@media (max-width: 860px) {
  .sf-l-accessories .sf-ac-sec { padding: 56px 20px; }
  .sf-l-accessories .sf-ac-catalog { padding: 30px 20px 64px; }
  .sf-l-accessories .sf-ac-mosaic { grid-template-columns: 1fr; }
  .sf-l-accessories .sf-ac-mosaic-card.is-lead .sf-ac-mosaic-i { aspect-ratio: 4/3; }
  .sf-l-accessories .sf-ac-about { padding: 60px 20px 64px; }
  .sf-l-accessories .sf-ac-about-media { margin-top: 32px; }
  .sf-l-accessories .sf-ac-about-media img, .sf-l-accessories .sf-ac-about-ph { aspect-ratio: 4/3; }
  .sf-l-accessories .sf-ac-values { grid-template-columns: 1fr; }
  .sf-l-accessories .sf-ac-promo { padding: 48px 20px; }
  .sf-l-accessories .sf-ac-hero-meta { display: none; }
}
@media (max-width: 640px) {
  .sf-l-accessories .sf-ac-hero { min-height: 460px; align-items: flex-end; padding: 14px; }
  .sf-l-accessories .sf-ac-hero-panel { padding: 28px 22px; width: 100%; }
  .sf-l-accessories .sf-ac-hero-actions .sf-ac-hero-btn, .sf-l-accessories .sf-ac-hero-actions .sf-ac-hero-ghost { padding: 12px 20px; }
  .sf-l-accessories .sf-ac-cats { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .sf-l-accessories .sf-ac-tile:last-child:nth-child(odd) { grid-column: 1 / -1; aspect-ratio: 16/9; }
  .sf-l-accessories .sf-ac-tile-no { left: 12px; top: 10px; }
  .sf-l-accessories .sf-ac-tile-arrow { right: 10px; top: 8px; width: 30px; height: 30px; }
  .sf-l-accessories .sf-ac-tile-label { left: 12px; right: 12px; bottom: 12px; }
  .sf-l-accessories .sf-ac-tile-name { font-size: 16px; }
  .sf-l-accessories .sf-ac-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .sf-l-accessories .sf-ac-card { padding: 9px; }
  .sf-l-accessories .sf-ac-cat-row { flex-direction: column; gap: 2px; }
  .sf-l-accessories .sf-ac-promo-i { gap: 24px; }
  .sf-l-accessories .sf-ac-mosaic-cb { flex-direction: column; gap: 8px; }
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

function AccessoriesHero({ s, store }: SectionProps) {
  const show = useHeroSlides(s.settings);
  if (!s.enabled) return null;
  const cur = show.current;
  const animated = show.slides.length > 1;
  const enter = animated ? { "data-sf-slide-enter": "" } : {};
  const image = cur.image;
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I'm looking for an accessory.`);

  return (
    <section className="sf-ac-hero" data-sf-transition={show.transition} {...show.pauseHandlers}>
      {image
        ? <img key={animated ? show.index : undefined} {...enter} src={image} alt="" className="sf-ac-hero-img" />
        : <div key={animated ? show.index : undefined} {...enter} className="sf-ac-hero-img" style={{ background: "linear-gradient(140deg, var(--sf-primary), var(--sf-accent))" }} />}
      {image && cur.overlay !== false && <div className="sf-ac-hero-scrim" />}
      <div className="sf-ac-hero-meta" aria-hidden="true">
        <span>{store.name}</span>
        <span>Edition · Accessories</span>
      </div>
      <div className="sf-ac-hero-panel" key={animated ? `copy-${show.index}` : undefined} {...enter}>
        <span className="sf-ac-eyebrow">{store.name} · The collection</span>
        <h1 className="sf-ac-h sf-d">{cur.title || `Welcome to ${store.name}`}</h1>
        <p className="sf-ac-sub">
          {cur.subtitle || store.tagline || "Jewellery, bags, watches and eyewear chosen to complete the look."}
        </p>
        <div className="sf-ac-hero-actions">
          <Link href={cur.button_url || "/shop"} className="sf-ac-hero-btn">
            {cur.button_text || "Shop accessories"}
            <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
          </Link>
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="sf-ac-hero-ghost">
              Ask about a piece
            </a>
          )}
        </div>
      </div>
      <HeroSlideshowControls show={show} />
    </section>
  );
}

function AccessoriesCategories({ s }: SectionProps) {
  const { products } = useStorefront();
  const { active, setActive } = useFacet();
  if (!s.enabled) return null;

  const raw = deriveFacets(products || []);
  const categories = raw.filter(f => f.id.startsWith("cat:"));
  const all = raw.find(f => f.id === "all");
  const facets = bool(s.settings.show_all, true) && all
    ? [{ id: "all", label: "All pieces", count: all.count }, ...categories]
    : categories;
  if (facets.length < 2) return null;

  return (
    <section className="sf-ac-sec sf-ac-cats-sec">
      {str(s.settings.title) && (
        <header className="sf-ac-head">
          <span className="sf-ac-eyebrow">Curated edits</span>
          <h2 className="sf-d">{str(s.settings.title)}</h2>
        </header>
      )}
      <div className="sf-ac-cats">
        {facets.map((f, i) => {
          const img = applyFacet(products || [], f.id).find(p => p.image)?.image;
          const on = active === f.id;
          return (
            <button
              key={f.id}
              type="button"
              className={`sf-ac-tile${on ? " is-on" : ""}`}
              onClick={() => setActive(on ? "all" : f.id)}
              aria-pressed={on}
            >
              {img
                ? <img src={img} alt="" className="sf-ac-tile-img" />
                : <span className="sf-ac-tile-ph" aria-hidden="true" />}
              <span className="sf-ac-tile-scrim" aria-hidden="true" />
              <span className="sf-ac-tile-no">{String(i + 1).padStart(2, "0")}</span>
              <span className="sf-ac-tile-arrow" aria-hidden="true">
                <HugeiconsIcon icon={ArrowUpRight01Icon} size={15} />
              </span>
              <span className="sf-ac-tile-label">
                <span className="sf-ac-tile-name sf-d">{f.label}</span>
                <span className="sf-ac-tile-count">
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

function AccessoriesFeatured({ s, store }: SectionProps) {
  const { products } = useStorefront();
  if (!s.enabled) return null;
  const all = products || [];
  const featured = all.filter(p => p.is_featured).slice(0, 3);
  const toShow = featured.length > 0 ? featured : all.slice(0, 3);
  if (toShow.length === 0) return null;

  const countClass = toShow.length === 1 ? " is-solo" : toShow.length === 2 ? " is-pair" : "";

  return (
    <section className="sf-ac-sec sf-ac-feat">
      <header className="sf-ac-head sf-ac-head--row">
        <div>
          <span className="sf-ac-eyebrow">Signature pieces</span>
          <h2 className="sf-d">{str(s.settings.title, "Statement pieces")}</h2>
        </div>
        <Link href="/shop" className="sf-ac-more">
          View all <HugeiconsIcon icon={ArrowRight01Icon} size={13} />
        </Link>
      </header>
      <div className={`sf-ac-mosaic${countClass}`}>
        {toShow.map((p, i) => (
          <AccessoriesMosaicCard
            key={p.id}
            p={p}
            store={store}
            lead={i === 0 && toShow.length === 3}
            flat={toShow.length < 3}
          />
        ))}
      </div>
    </section>
  );
}

function AccessoriesMosaicCard({
  p,
  store,
  lead,
  flat,
}: {
  p: StorefrontProduct;
  store: SectionProps["store"];
  lead: boolean;
  flat: boolean;
}) {
  const action = useCardAction();
  const act = action(p, { cart: "Add to bag", soldOut: "Sold out", digital: "Buy & download" });
  const trigger = useQuickViewTrigger(p);
  const tag = p.is_on_sale ? "Sale" : p.is_featured ? "Featured" : null;

  return (
    <article
      className={`sf-ac-mosaic-card sf-card-tap${lead ? " is-lead" : ""}${flat ? " is-flat" : ""}`}
      {...trigger}
    >
      <div className="sf-ac-mosaic-i">
        <ProductMedia product={p} placeholder={<span className="sf-ac-noimg">No image</span>} />
        {tag && <span className="sf-ac-tag">{tag}</span>}
        <PinSaveButton product={p} store={store} />
      </div>
      <div className="sf-ac-mosaic-cb">
        <div className="sf-ac-mosaic-copy">
          {p.category && <span className="sf-ac-cat">{p.category.name}</span>}
          <h3>{p.name}</h3>
          {p.short_description && <p className="sf-ac-mosaic-desc">{p.short_description}</p>}
          <span className="sf-ac-price">{formatPrice(store, p.base_price)}</span>
          <StockNote p={p} />
          {act.kind !== "none" && (
            <div className="sf-ac-mosaic-actions">
              <button className="sf-ac-btn" disabled={act.disabled} onClick={act.run}>
                {act.kind === "enquire"
                  ? <HugeiconsIcon icon={Mail01Icon} size={13} />
                  : <HugeiconsIcon icon={ShoppingBag03Icon} size={13} />}
                {act.label}
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

function AccessoriesCatalog({ s, store }: SectionProps) {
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
    <section className="sf-ac-catalog">
      <div className="sf-ac-gh">
        <div>
          <span className="sf-ac-eyebrow">The shelf</span>
          <h2 className="sf-d">{str(s.settings.title, "The collection")}</h2>
        </div>
        <div className="sf-ac-gh-meta">
          <span className="sf-ac-count">
            {toShow.length} {toShow.length === 1 ? "piece" : "pieces"}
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
        <div className="sf-ac-grid">
          {toShow.map(p => (
            <AccessoriesCard key={p.id} p={p} store={store} />
          ))}
        </div>
      )}
    </section>
  );
}

function AccessoriesCard({ p, store }: { p: StorefrontProduct; store: SectionProps["store"] }) {
  const action = useCardAction();
  const act = action(p, { cart: "Add to bag", soldOut: "Sold out", digital: "Buy & download" });
  const trigger = useQuickViewTrigger(p);
  const tag = p.is_on_sale ? "Sale" : p.is_featured ? "Featured" : null;

  return (
    <article className="sf-ac-card sf-card-tap" {...trigger}>
      <div className="sf-ac-card-i">
        <ProductMedia product={p} placeholder={<span className="sf-ac-noimg">No image</span>} />
        {tag && <span className="sf-ac-tag">{tag}</span>}
        <PinSaveButton product={p} store={store} />
      </div>
      <div className="sf-ac-cb">
        {p.category && <span className="sf-ac-cat">{p.category.name}</span>}
        <div className="sf-ac-cat-row">
          <h3>{p.name}</h3>
          <span className="sf-ac-card-price">{formatPrice(store, p.base_price)}</span>
        </div>
        <StockNote p={p} />
        {act.kind !== "none" && (
          <button className="sf-ac-card-add" disabled={act.disabled} onClick={act.run}>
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

function AccessoriesAbout({ s, store }: SectionProps) {
  if (!s.enabled) return null;
  const image = str(s.settings.image);
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I have a question about a piece.`);
  const email = mailtoUrl(store.email);

  return (
    <section className="sf-ac-about">
      <div className="sf-ac-about-i">
        <span className="sf-ac-eyebrow">Our point of view</span>
        <h2 className="sf-d">{str(s.settings.title, "Made to be worn, kept and handed down")}</h2>
        <p>
          {str(s.settings.content, "We look for clean lines, considered materials and hardware that holds up — a small, intentional collection that works with what you already own.")}
        </p>
        <div className="sf-ac-about-actions">
          <Link href="/shop" className="sf-ac-btn">
            Explore the collection
            <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
          </Link>
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="sf-ac-more">
              Message us on WhatsApp <HugeiconsIcon icon={ArrowUpRight01Icon} size={13} />
            </a>
          )}
          {email && (
            <a href={email} className="sf-ac-more">
              Email us <HugeiconsIcon icon={Mail01Icon} size={13} />
            </a>
          )}
        </div>
      </div>
      <div className="sf-ac-about-media">
        {image
          ? <img src={image} alt="" />
          : <div className="sf-ac-about-ph" />}
      </div>
      <div className="sf-ac-values">
        <div className="sf-ac-value">
          <strong>Considered materials</strong>
          <span>Clean lines and finishes chosen to age well with wear.</span>
        </div>
        <div className="sf-ac-value">
          <strong>Gift-ready packaging</strong>
          <span>Every order arrives wrapped and ready to give.</span>
        </div>
        <div className="sf-ac-value">
          <strong>Delivered nationwide</strong>
          <span>Tracked delivery across Cameroon, straight to your door.</span>
        </div>
      </div>
    </section>
  );
}

function AccessoriesPromo({ s, store }: SectionProps) {
  if (!s.enabled) return null;
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I'd like help choosing a gift.`);
  return (
    <section className="sf-ac-promo">
      <div className="sf-ac-promo-i">
        <div className="sf-ac-promo-copy">
          <span className="sf-ac-eyebrow">Gift service</span>
          <h3 className="sf-d">{str(s.settings.title, "Gift-ready, always")}</h3>
          <p>
            {str(s.settings.subtitle, "Every order arrives in signature packaging. Add a handwritten note at checkout.")}
          </p>
        </div>
        <div className="sf-ac-promo-actions">
          <a href={str(s.settings.button_url, "/shop")} className="sf-ac-promo-btn">
            {str(s.settings.button_text, "Find a gift")}
            <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
          </a>
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="sf-ac-promo-wa">
              Ask for a recommendation
            </a>
          )}
        </div>
      </div>
    </section>
  );
}

const accessories: LayoutModule = {
  styles,
  sections: {
    hero: AccessoriesHero,
    categories: AccessoriesCategories,
    featured_products: AccessoriesFeatured,
    catalog: AccessoriesCatalog,
    about: AccessoriesAbout,
    promo_banner: AccessoriesPromo,
  },
};

export default accessories;
