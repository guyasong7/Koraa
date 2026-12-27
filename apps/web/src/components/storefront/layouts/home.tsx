"use client";
/**
 * Home & Living — calm, room-led editorial.
 *
 * Built for the home vertical: a quiet split hero with a soft trust strip,
 * room tiles with labels below the photograph, a considered featured grid, a
 * clean filterable catalogue and an about block led by natural materials.
 * Nothing shouts — spacing and warm neutrals do the wayfinding.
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
  DeliveryTruck01Icon,
  Mail01Icon,
  Shield01Icon,
  ShoppingBag03Icon,
  SparklesIcon,
} from "@hugeicons/core-free-icons";

const styles = `
.sf-l-home .sf-hm-eyebrow { display: inline-block; font-size: 11px; font-weight: 800; letter-spacing: .22em; text-transform: uppercase; color: var(--sf-primary); margin-bottom: 16px; }

/* Split hero — calm copy beside a tall room photograph */
.sf-l-home .sf-hm-hero { display: grid; grid-template-columns: minmax(0, .94fr) minmax(0, 1.06fr); gap: clamp(24px, 4vw, 64px); align-items: center; max-width: 1340px; margin: 0 auto; padding: clamp(36px, 5vw, 76px) 40px clamp(28px, 4vw, 48px); }
.sf-l-home .sf-hm-hero-copy { padding: 8px 0; }
.sf-l-home .sf-hm-h { font-size: clamp(36px, 4.6vw, 62px); line-height: 1.04; font-weight: 800; letter-spacing: -.03em; margin-bottom: 20px; max-width: 14ch; }
.sf-l-home .sf-hm-sub { font-size: 17px; line-height: 1.75; opacity: .72; max-width: 46ch; margin-bottom: 30px; }
.sf-l-home .sf-hm-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 30px; }
.sf-l-home .sf-hm-cta, .sf-l-home .sf-hm-ghost { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 14px 26px; border-radius: var(--sf-r, 10px); font-family: inherit; font-size: 14px; font-weight: 800; text-decoration: none; cursor: pointer; transition: filter .15s, transform .15s, border-color .15s, color .15s; }
.sf-l-home .sf-hm-cta { background: var(--sf-primary); color: #fff; border: 1px solid var(--sf-primary); }
.sf-l-home .sf-hm-cta:hover { filter: brightness(1.08); transform: translateY(-1px); }
.sf-l-home .sf-hm-ghost { background: transparent; color: var(--sf-text); border: 1px solid color-mix(in srgb, var(--sf-text) 20%, transparent); }
.sf-l-home .sf-hm-ghost:hover { border-color: var(--sf-primary); color: var(--sf-primary); }
.sf-l-home .sf-hm-points { list-style: none; padding: 0; margin: 0; display: flex; flex-wrap: wrap; gap: 10px 22px; font-size: 12.5px; font-weight: 700; opacity: .62; }
.sf-l-home .sf-hm-points li { display: inline-flex; align-items: center; gap: 7px; }
.sf-l-home .sf-hm-points li svg { color: var(--sf-primary); }
.sf-l-home .sf-hm-hero-media { position: relative; aspect-ratio: 4/3; min-height: 360px; border-radius: 22px; overflow: hidden; background: linear-gradient(150deg, color-mix(in srgb, var(--sf-primary) 18%, var(--sf-bg)), color-mix(in srgb, var(--sf-secondary) 82%, var(--sf-bg))); box-shadow: 0 30px 70px -42px rgba(12, 30, 18, .45); }
.sf-l-home .sf-hm-hero-media img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sf-l-home .sf-hm-hero-ph { position: absolute; inset: 0; background: linear-gradient(145deg, var(--sf-primary), var(--sf-accent) 68%, #1c2a20); opacity: .9; }
.sf-l-home .sf-hm-hero-note { position: absolute; left: 18px; bottom: 18px; z-index: 2; display: inline-flex; align-items: center; gap: 10px; padding: 11px 16px; border-radius: 9999px; background: color-mix(in srgb, var(--sf-bg) 92%, transparent); color: var(--sf-text); backdrop-filter: blur(8px); font-size: 12px; font-weight: 800; letter-spacing: .02em; box-shadow: 0 10px 26px -18px rgba(0,0,0,.5); }
.sf-l-home .sf-hm-hero-note svg { color: var(--sf-primary); }
.sf-l-home .sf-hm-hero-media .sf-hs { bottom: 18px; right: 18px; left: auto; }
.sf-l-home .sf-hm-hero-media .sf-hs-arrow { background: rgba(255,255,255,.92); }
.sf-l-home .sf-hm-hero-media .sf-hs-dots { background: rgba(17,17,17,.35); }

.sf-l-home .sf-hm-strip { max-width: 1340px; margin: 0 auto; padding: 0 40px; }
.sf-l-home .sf-hm-strip-i { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; padding-top: 8px; }
.sf-l-home .sf-hm-strip-item { display: flex; align-items: center; gap: 12px; padding: 16px 18px; border-radius: 16px; background: color-mix(in srgb, var(--sf-secondary) 58%, var(--sf-bg)); border: 1px solid color-mix(in srgb, var(--sf-text) 6%, transparent); }
.sf-l-home .sf-hm-strip-icon { width: 38px; height: 38px; flex-shrink: 0; border-radius: 12px; background: var(--sf-bg); color: var(--sf-primary); display: inline-flex; align-items: center; justify-content: center; }
.sf-l-home .sf-hm-strip-item strong { display: block; font-size: 13.5px; font-weight: 800; }
.sf-l-home .sf-hm-strip-item span { font-size: 12.5px; line-height: 1.5; opacity: .62; }

.sf-l-home .sf-hm-sec { max-width: 1340px; margin: 0 auto; padding: 76px 40px; }
.sf-l-home .sf-hm-head { margin-bottom: 30px; }
.sf-l-home .sf-hm-head--row { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; }
.sf-l-home .sf-hm-head h2 { font-size: clamp(27px, 3.1vw, 40px); line-height: 1.1; font-weight: 800; letter-spacing: -.025em; }
.sf-l-home .sf-hm-more { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: var(--sf-primary); text-decoration: none; }

/* Room tiles — image above a labelled caption */
.sf-l-home .sf-hm-cats-sec { padding-top: 64px; padding-bottom: 28px; }
.sf-l-home .sf-hm-cats { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 18px; }
.sf-l-home .sf-hm-room { display: flex; flex-direction: column; padding: 0; border: 1px solid color-mix(in srgb, var(--sf-text) 8%, transparent); border-radius: 18px; overflow: hidden; background: var(--sf-bg); color: var(--sf-text); font-family: inherit; text-align: left; cursor: pointer; transition: transform .22s ease, box-shadow .22s ease, border-color .22s ease; }
.sf-l-home .sf-hm-room:hover { transform: translateY(-3px); box-shadow: 0 20px 42px -28px rgba(12, 30, 18, .45); }
.sf-l-home .sf-hm-room.is-on { border-color: var(--sf-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--sf-primary) 25%, transparent); }
.sf-l-home .sf-hm-room-img { position: relative; aspect-ratio: 4/3; overflow: hidden; background: color-mix(in srgb, var(--sf-secondary) 80%, var(--sf-bg)); display: flex; align-items: center; justify-content: center; }
.sf-l-home .sf-hm-room-img img { width: 100%; height: 100%; object-fit: cover; transition: transform .55s cubic-bezier(.2,.8,.2,1); }
.sf-l-home .sf-hm-room:hover .sf-hm-room-img img { transform: scale(1.05); }
.sf-l-home .sf-hm-room-ph { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; color: #fff; background: linear-gradient(140deg, var(--sf-primary), var(--sf-accent)); opacity: .82; }
.sf-l-home .sf-hm-room-no { position: absolute; left: 12px; top: 12px; padding: 4px 9px; border-radius: 9999px; background: color-mix(in srgb, var(--sf-bg) 92%, transparent); font-size: 10px; font-weight: 800; letter-spacing: .1em; color: var(--sf-text); backdrop-filter: blur(6px); }
.sf-l-home .sf-hm-room-cb { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 15px 16px; }
.sf-l-home .sf-hm-room-name { font-size: 15.5px; font-weight: 800; line-height: 1.25; }
.sf-l-home .sf-hm-room-count { font-size: 12px; opacity: .55; font-weight: 600; white-space: nowrap; }
.sf-l-home .sf-hm-room-arrow { width: 30px; height: 30px; border-radius: 50%; border: 1px solid color-mix(in srgb, var(--sf-text) 14%, transparent); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; transition: background .15s, color .15s, border-color .15s; }
.sf-l-home .sf-hm-room:hover .sf-hm-room-arrow { background: var(--sf-primary); border-color: var(--sf-primary); color: #fff; }

/* Featured grid */
.sf-l-home .sf-hm-feat { padding-top: 40px; }
.sf-l-home .sf-hm-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 24px 20px; }
.sf-l-home .sf-hm-card { cursor: pointer; display: flex; flex-direction: column; }
.sf-l-home .sf-hm-card-i { position: relative; aspect-ratio: 4/5; border-radius: 16px; overflow: hidden; background: color-mix(in srgb, var(--sf-secondary) 78%, var(--sf-bg)); display: flex; align-items: center; justify-content: center; margin-bottom: 14px; }
.sf-l-home .sf-hm-card-i img { width: 100%; height: 100%; object-fit: var(--sf-img-fit, cover); transition: transform .5s cubic-bezier(.2,.8,.2,1); }
.sf-l-home .sf-hm-card:hover .sf-hm-card-i img { transform: scale(1.045); }
.sf-l-home .sf-hm-noimg { font-size: 11px; letter-spacing: .16em; text-transform: uppercase; opacity: .35; }
.sf-l-home .sf-hm-tag { position: absolute; top: 12px; left: 12px; z-index: 2; padding: 4px 10px; border-radius: 9999px; background: color-mix(in srgb, var(--sf-bg) 94%, transparent); color: var(--sf-text); font-size: 10px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; backdrop-filter: blur(6px); }
.sf-l-home .sf-hm-cb { display: flex; flex-direction: column; gap: 4px; flex: 1; }
.sf-l-home .sf-hm-cat { font-size: 10.5px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: var(--sf-primary); }
.sf-l-home .sf-hm-card h3 { font-size: 15.5px; font-weight: 700; line-height: 1.35; }
.sf-l-home .sf-hm-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: auto; padding-top: 8px; }
.sf-l-home .sf-hm-price { font-size: 15px; font-weight: 800; color: var(--sf-primary); white-space: nowrap; }
.sf-l-home .sf-hm-add { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 14px; border-radius: 9999px; border: 1px solid color-mix(in srgb, var(--sf-text) 16%, transparent); background: transparent; color: var(--sf-text); font-family: inherit; font-size: 12px; font-weight: 800; cursor: pointer; transition: background .15s, color .15s, border-color .15s; }
.sf-l-home .sf-hm-add:hover:not(:disabled) { background: var(--sf-primary); border-color: var(--sf-primary); color: #fff; }
.sf-l-home .sf-hm-add:disabled { opacity: .45; cursor: default; }

/* Catalogue */
.sf-l-home .sf-hm-catalog { max-width: 1340px; margin: 0 auto; padding: 36px 40px 88px; }
.sf-l-home .sf-hm-gh { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; margin-bottom: 20px; }
.sf-l-home .sf-hm-gh h2 { font-size: clamp(26px, 3vw, 38px); font-weight: 800; letter-spacing: -.025em; }
.sf-l-home .sf-hm-gh-meta { display: flex; align-items: center; gap: 14px; }
.sf-l-home .sf-hm-count { font-size: 12px; opacity: .55; font-weight: 600; }
.sf-l-home .sf-hm-gh select { padding: 8px 12px; border: 1px solid color-mix(in srgb, var(--sf-text) 14%, transparent); border-radius: var(--sf-r, 10px); background: transparent; color: var(--sf-text); font-family: inherit; font-size: 13px; cursor: pointer; }
.sf-l-home .sf-hm-tabs { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 26px; }
.sf-l-home .sf-hm-tab { padding: 8px 16px; border-radius: 9999px; border: 1px solid color-mix(in srgb, var(--sf-text) 14%, transparent); background: transparent; color: var(--sf-text); font-family: inherit; font-size: 12.5px; font-weight: 700; cursor: pointer; transition: background .15s, color .15s, border-color .15s; }
.sf-l-home .sf-hm-tab.is-on { background: var(--sf-primary); border-color: var(--sf-primary); color: #fff; }

/* About */
.sf-l-home .sf-hm-about { background: color-mix(in srgb, var(--sf-secondary) 52%, var(--sf-bg)); padding: 88px 40px; }
.sf-l-home .sf-hm-about-i { max-width: 1260px; margin: 0 auto; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 56px; align-items: center; }
.sf-l-home .sf-hm-about-copy h2 { font-size: clamp(28px, 3.3vw, 44px); line-height: 1.1; font-weight: 800; letter-spacing: -.025em; margin-bottom: 18px; }
.sf-l-home .sf-hm-about-copy p { font-size: 16px; line-height: 1.8; opacity: .72; max-width: 50ch; margin-bottom: 24px; }
.sf-l-home .sf-hm-about-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.sf-l-home .sf-hm-about-media img, .sf-l-home .sf-hm-about-ph { width: 100%; aspect-ratio: 4/3; object-fit: cover; border-radius: 22px; display: block; background: linear-gradient(145deg, var(--sf-primary), var(--sf-accent)); box-shadow: 0 26px 54px -34px rgba(12, 30, 18, .5); }
.sf-l-home .sf-hm-values { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; margin-top: 42px; }
.sf-l-home .sf-hm-value { padding: 18px 20px; border-radius: 16px; background: color-mix(in srgb, var(--sf-bg) 82%, transparent); border: 1px solid color-mix(in srgb, var(--sf-text) 7%, transparent); }
.sf-l-home .sf-hm-value strong { display: block; font-size: 13.5px; font-weight: 800; margin-bottom: 4px; }
.sf-l-home .sf-hm-value span { font-size: 12.5px; line-height: 1.55; opacity: .62; display: block; }

/* Promo band */
.sf-l-home .sf-hm-promo { max-width: 1340px; margin: 0 auto; padding: 0 40px 88px; }
.sf-l-home .sf-hm-promo-i { display: flex; align-items: center; justify-content: space-between; gap: 32px; flex-wrap: wrap; padding: clamp(30px, 4vw, 52px); border-radius: 24px; background: linear-gradient(130deg, var(--sf-primary), color-mix(in srgb, var(--sf-accent) 72%, #000)); color: #fff; }
.sf-l-home .sf-hm-promo-copy { max-width: 580px; }
.sf-l-home .sf-hm-promo h3 { font-size: clamp(26px, 3vw, 38px); line-height: 1.08; font-weight: 800; letter-spacing: -.025em; margin-bottom: 12px; }
.sf-l-home .sf-hm-promo p { font-size: 15px; line-height: 1.7; color: rgba(255,255,255,.82); }
.sf-l-home .sf-hm-promo-btn { display: inline-flex; align-items: center; gap: 8px; padding: 14px 26px; border-radius: var(--sf-r, 10px); background: var(--sf-bg); color: var(--sf-text); font-family: inherit; font-size: 14px; font-weight: 800; text-decoration: none; transition: transform .15s, filter .15s; }
.sf-l-home .sf-hm-promo-btn:hover { transform: translateY(-1px); filter: brightness(.97); }

@media (max-width: 1080px) {
  .sf-l-home .sf-hm-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 900px) {
  .sf-l-home .sf-hm-hero { grid-template-columns: 1fr; padding: 36px 20px 24px; gap: 28px; }
  .sf-l-home .sf-hm-hero-media { min-height: 280px; aspect-ratio: 4/3; }
  .sf-l-home .sf-hm-strip { padding: 0 20px; }
  .sf-l-home .sf-hm-strip-i { grid-template-columns: 1fr; }
  .sf-l-home .sf-hm-sec { padding: 54px 20px; }
  .sf-l-home .sf-hm-catalog { padding: 28px 20px 64px; }
  .sf-l-home .sf-hm-about { padding: 60px 20px; }
  .sf-l-home .sf-hm-about-i { grid-template-columns: 1fr; gap: 34px; }
  .sf-l-home .sf-hm-values { grid-template-columns: 1fr; margin-top: 30px; }
  .sf-l-home .sf-hm-promo { padding: 0 20px 64px; }
}
@media (max-width: 640px) {
  .sf-l-home .sf-hm-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px 12px; }
  .sf-l-home .sf-hm-cats { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .sf-l-home .sf-hm-room-cb { padding: 11px 12px; }
  .sf-l-home .sf-hm-room-name { font-size: 13.5px; }
  .sf-l-home .sf-hm-room-arrow { display: none; }
  .sf-l-home .sf-hm-actions .sf-hm-cta, .sf-l-home .sf-hm-actions .sf-hm-ghost { padding: 12px 20px; }
  .sf-l-home .sf-hm-hero-note { display: none; }
  .sf-l-home .sf-hm-hero-media .sf-hs { right: 12px; bottom: 12px; }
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

function HomeHero({ s, store }: SectionProps) {
  const show = useHeroSlides(s.settings);
  if (!s.enabled) return null;
  const cur = show.current;
  const animated = show.slides.length > 1;
  const enter = animated ? { "data-sf-slide-enter": "" } : {};
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I'd like some help choosing pieces for my home.`);

  return (
    <>
      <section className="sf-hm-hero" data-sf-transition={show.transition} {...show.pauseHandlers}>
        <div className="sf-hm-hero-copy" key={animated ? `copy-${show.index}` : undefined} {...enter}>
          <span className="sf-hm-eyebrow">{store.name} · Home &amp; living</span>
          <h1 className="sf-hm-h sf-d">{cur.title || `Welcome to ${store.name}`}</h1>
          <p className="sf-hm-sub">
            {cur.subtitle || store.tagline || "Furniture, textiles and small objects chosen for calm, character and everyday living."}
          </p>
          <div className="sf-hm-actions">
            <Link href={cur.button_url || "/shop"} className="sf-hm-cta">
              {cur.button_text || "Shop home & living"}
              <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
            </Link>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="sf-hm-ghost">
                Ask a stylist
              </a>
            )}
          </div>
          <ul className="sf-hm-points">
            <li><HugeiconsIcon icon={SparklesIcon} size={14} /> Considered materials</li>
            <li><HugeiconsIcon icon={DeliveryTruck01Icon} size={14} /> Nationwide delivery</li>
            <li><HugeiconsIcon icon={Shield01Icon} size={14} /> Made to last</li>
          </ul>
        </div>

        <div className="sf-hm-hero-media">
          {cur.image
            ? <img key={animated ? show.index : undefined} {...enter} src={cur.image} alt="" />
            : <div key={animated ? show.index : undefined} {...enter} className="sf-hm-hero-ph" />}
          <span className="sf-hm-hero-note">
            <HugeiconsIcon icon={SparklesIcon} size={14} /> Pieces that settle in
          </span>
          <HeroSlideshowControls show={show} />
        </div>
      </section>

      <div className="sf-hm-strip">
        <div className="sf-hm-strip-i">
          <div className="sf-hm-strip-item">
            <span className="sf-hm-strip-icon"><HugeiconsIcon icon={SparklesIcon} size={18} /></span>
            <div>
              <strong>Natural materials</strong>
              <span>Wood, linen, clay and stone that age beautifully.</span>
            </div>
          </div>
          <div className="sf-hm-strip-item">
            <span className="sf-hm-strip-icon"><HugeiconsIcon icon={DeliveryTruck01Icon} size={18} /></span>
            <div>
              <strong>Delivered with care</strong>
              <span>Packed to arrive safely, tracked across Cameroon.</span>
            </div>
          </div>
          <div className="sf-hm-strip-item">
            <span className="sf-hm-strip-icon"><HugeiconsIcon icon={Shield01Icon} size={18} /></span>
            <div>
              <strong>Room to consider</strong>
              <span>Message us for sizing, finishes or styling advice.</span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function HomeCategories({ s }: SectionProps) {
  const { products } = useStorefront();
  const { active, setActive } = useFacet();
  if (!s.enabled) return null;

  const raw = deriveFacets(products || []);
  const categories = raw.filter(f => f.id.startsWith("cat:"));
  const all = raw.find(f => f.id === "all");
  const facets = bool(s.settings.show_all, true) && all
    ? [{ id: "all", label: "All rooms", count: all.count }, ...categories]
    : categories;
  if (facets.length < 2) return null;

  return (
    <section className="sf-hm-sec sf-hm-cats-sec">
      {str(s.settings.title) && (
        <header className="sf-hm-head">
          <span className="sf-hm-eyebrow">Room by room</span>
          <h2 className="sf-d">{str(s.settings.title)}</h2>
        </header>
      )}
      <div className="sf-hm-cats">
        {facets.map((f, i) => {
          const img = applyFacet(products || [], f.id).find(p => p.image)?.image;
          const on = active === f.id;
          return (
            <button
              key={f.id}
              type="button"
              className={`sf-hm-room${on ? " is-on" : ""}`}
              onClick={() => setActive(on ? "all" : f.id)}
              aria-pressed={on}
            >
              <span className="sf-hm-room-img">
                {img
                  ? <img src={img} alt="" />
                  : <span className="sf-hm-room-ph">{f.label}</span>}
                <span className="sf-hm-room-no">{String(i + 1).padStart(2, "0")}</span>
              </span>
              <span className="sf-hm-room-cb">
                <span>
                  <span className="sf-hm-room-name sf-d">{f.label}</span>
                  <span className="sf-hm-room-count" style={{ display: "block", marginTop: 2 }}>
                    {f.count} {f.count === 1 ? "piece" : "pieces"}
                  </span>
                </span>
                <span className="sf-hm-room-arrow" aria-hidden="true">
                  <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function HomeCard({
  p,
  store,
  variant = "featured",
}: {
  p: StorefrontProduct;
  store: SectionProps["store"];
  variant?: "featured" | "catalog";
}) {
  const action = useCardAction();
  const act = action(p, { cart: "Add to bag", soldOut: "Sold out", digital: "Buy & download" });
  const trigger = useQuickViewTrigger(p);
  const tag = p.is_on_sale ? "Sale" : p.is_featured ? "Considered" : null;

  return (
    <article className="sf-hm-card sf-card-tap" {...trigger}>
      <div className="sf-hm-card-i">
        <ProductMedia product={p} placeholder={<span className="sf-hm-noimg">No image</span>} />
        {tag && <span className="sf-hm-tag">{tag}</span>}
        <PinSaveButton product={p} store={store} />
      </div>
      <div className="sf-hm-cb">
        {p.category && <span className="sf-hm-cat">{p.category.name}</span>}
        <h3>{p.name}</h3>
        <StockNote p={p} />
        <div className="sf-hm-foot">
          <span className="sf-hm-price">{formatPrice(store, p.base_price)}</span>
          {variant === "catalog" && act.kind !== "none" && (
            <button className="sf-hm-add" disabled={act.disabled} onClick={act.run}>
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

function HomeFeatured({ s, store }: SectionProps) {
  const { products } = useStorefront();
  if (!s.enabled) return null;
  const all = products || [];
  const featured = all.filter(p => p.is_featured).slice(0, 4);
  const toShow = featured.length >= 2 ? featured : all.slice(0, 4);
  if (toShow.length === 0) return null;

  return (
    <section className="sf-hm-sec sf-hm-feat">
      <header className="sf-hm-head sf-hm-head--row">
        <div>
          <span className="sf-hm-eyebrow">Chosen for calm rooms</span>
          <h2 className="sf-d">{str(s.settings.title, "Pieces we love")}</h2>
        </div>
        <Link href="/shop" className="sf-hm-more">
          View all <HugeiconsIcon icon={ArrowRight01Icon} size={13} />
        </Link>
      </header>
      <div className="sf-hm-grid">
        {toShow.map(p => (
          <HomeCard key={p.id} p={p} store={store} />
        ))}
      </div>
    </section>
  );
}

function HomeCatalog({ s, store }: SectionProps) {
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
    <section className="sf-hm-catalog">
      <div className="sf-hm-gh">
        <div>
          <span className="sf-hm-eyebrow">The full house</span>
          <h2 className="sf-d">{str(s.settings.title, "All home & living")}</h2>
        </div>
        <div className="sf-hm-gh-meta">
          <span className="sf-hm-count">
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
        <div className="sf-hm-tabs" role="tablist" aria-label="Filter by room">
          {tabs.map(f => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={active === f.id}
              className={`sf-hm-tab${active === f.id ? " is-on" : ""}`}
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
        <div className="sf-hm-grid">
          {toShow.map(p => (
            <HomeCard key={p.id} p={p} store={store} variant="catalog" />
          ))}
        </div>
      )}
    </section>
  );
}

function HomeAbout({ s, store }: SectionProps) {
  if (!s.enabled) return null;
  const image = str(s.settings.image);
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I have a question about a piece for my home.`);
  const email = mailtoUrl(store.email);

  return (
    <section className="sf-hm-about">
      <div className="sf-hm-about-i">
        <div className="sf-hm-about-copy">
          <span className="sf-hm-eyebrow">Our approach</span>
          <h2 className="sf-d">{str(s.settings.title, "Considered for everyday living")}</h2>
          <p>
            {str(s.settings.content, "We choose pieces that earn their place — honest materials, comfortable proportions and finishes that look better with use. Everything is selected to live well together, room by room.")}
          </p>
          <div className="sf-hm-about-actions">
            <Link href="/shop" className="sf-hm-cta">
              Browse the collection <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
            </Link>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="sf-hm-ghost">
                Ask about a piece
              </a>
            )}
            {email && <a href={email} className="sf-hm-ghost">Email us</a>}
          </div>
        </div>
        <div className="sf-hm-about-media">
          {image
            ? <img src={image} alt="" />
            : <div className="sf-hm-about-ph" />}
        </div>
      </div>
      <div className="sf-hm-values">
        <div className="sf-hm-value">
          <strong>Natural by default</strong>
          <span>Wood, linen, stone and clay chosen for how they feel in the hand.</span>
        </div>
        <div className="sf-hm-value">
          <strong>Quiet forms</strong>
          <span>Simple silhouettes that sit comfortably beside what you already own.</span>
        </div>
        <div className="sf-hm-value">
          <strong>Room to grow</strong>
          <span>Pieces designed to be lived with — and to look better for it.</span>
        </div>
      </div>
    </section>
  );
}

function HomePromo({ s, store }: SectionProps) {
  if (!s.enabled) return null;
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I'd like help putting a room together.`);
  return (
    <section className="sf-hm-promo">
      <div className="sf-hm-promo-i">
        <div className="sf-hm-promo-copy">
          <h3 className="sf-d">{str(s.settings.title, "Made for slow living")}</h3>
          <p>
            {str(s.settings.subtitle, "Natural materials, quiet forms and pieces that settle into your home over time.")}
          </p>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <Link href={str(s.settings.button_url, "/shop")} className="sf-hm-promo-btn">
            {str(s.settings.button_text, "Explore the edit")}
            <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
          </Link>
          {wa && (
            <a
              href={wa}
              target="_blank"
              rel="noopener noreferrer"
              className="sf-hm-promo-btn"
              style={{ background: "transparent", color: "#fff", border: "1px solid rgba(255,255,255,.55)" }}
            >
              Talk to us
            </a>
          )}
        </div>
      </div>
    </section>
  );
}

const home: LayoutModule = {
  styles,
  sections: {
    hero: HomeHero,
    categories: HomeCategories,
    featured_products: HomeFeatured,
    catalog: HomeCatalog,
    about: HomeAbout,
    promo_banner: HomePromo,
  },
};

export default home;
