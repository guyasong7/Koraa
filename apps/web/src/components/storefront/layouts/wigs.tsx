"use client";
/**
 * Wigs & Hair — salon lookbook.
 *
 * Built for the wigs vertical rather than a recolored fashion grid: a framed
 * portrait hero with fitting points, texture-led category tiles that borrow a
 * product photograph, arched best-seller portraits, and a full collection wall
 * with quiet hover actions. The about block closes with a fitting CTA wired to
 * the shop's WhatsApp number when one is configured.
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
  Mail01Icon,
  ShoppingBag03Icon,
} from "@hugeicons/core-free-icons";

const styles = `
.sf-l-wigs .sf-wg-eyebrow { display: block; font-size: 11px; font-weight: 800; letter-spacing: .22em; text-transform: uppercase; color: var(--sf-primary); margin-bottom: 14px; }

.sf-l-wigs .sf-wg-hero { display: grid; grid-template-columns: minmax(0, 1.02fr) minmax(0, .98fr); min-height: 580px; background: linear-gradient(130deg, color-mix(in srgb, var(--sf-secondary) 84%, var(--sf-bg)) 0%, var(--sf-bg) 72%); }
.sf-l-wigs .sf-wg-hero-copy { display: flex; flex-direction: column; justify-content: center; padding: 72px clamp(28px, 5vw, 84px); }
.sf-l-wigs .sf-wg-h { font-size: clamp(36px, 4.6vw, 62px); line-height: 1.02; font-weight: 800; letter-spacing: -.03em; margin-bottom: 20px; max-width: 13ch; }
.sf-l-wigs .sf-wg-sub { font-size: 16.5px; line-height: 1.7; opacity: .72; max-width: 46ch; margin-bottom: 30px; }
.sf-l-wigs .sf-wg-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 26px; }
.sf-l-wigs .sf-wg-cta, .sf-l-wigs .sf-wg-ghost { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 14px 26px; border-radius: var(--sf-r, 10px); font-family: inherit; font-size: 14px; font-weight: 800; text-decoration: none; cursor: pointer; transition: filter .15s, transform .15s, border-color .15s, color .15s; }
.sf-l-wigs .sf-wg-cta { background: var(--sf-primary); color: #fff; border: 1px solid var(--sf-primary); }
.sf-l-wigs .sf-wg-cta:hover { filter: brightness(1.08); transform: translateY(-1px); }
.sf-l-wigs .sf-wg-ghost { background: transparent; color: var(--sf-text); border: 1px solid color-mix(in srgb, var(--sf-text) 22%, transparent); }
.sf-l-wigs .sf-wg-ghost:hover { border-color: var(--sf-primary); color: var(--sf-primary); }
.sf-l-wigs .sf-wg-points { list-style: none; display: flex; flex-wrap: wrap; gap: 10px 22px; padding: 0; margin: 0; font-size: 12.5px; font-weight: 700; letter-spacing: .02em; opacity: .68; }
.sf-l-wigs .sf-wg-points li { padding-left: 14px; position: relative; }
.sf-l-wigs .sf-wg-points li::before { content: ""; position: absolute; left: 0; top: .45em; width: 6px; height: 6px; border-radius: 50%; background: var(--sf-primary); }
.sf-l-wigs .sf-wg-hero-media { position: relative; overflow: hidden; min-height: 420px; background: linear-gradient(160deg, color-mix(in srgb, var(--sf-primary) 22%, var(--sf-bg)), var(--sf-bg)); }
.sf-l-wigs .sf-wg-hero-media img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sf-l-wigs .sf-wg-hero-ph { position: absolute; inset: 0; background: linear-gradient(150deg, var(--sf-primary), var(--sf-accent) 70%, #2a1710); }
.sf-l-wigs .sf-wg-hero-soft { position: absolute; inset: 0; background: linear-gradient(to top, rgba(0,0,0,.3), transparent 52%); }
.sf-l-wigs .sf-wg-hero-frame { position: absolute; inset: 22px 22px 22px 34px; border: 1.5px solid rgba(255,255,255,.62); pointer-events: none; }

.sf-l-wigs .sf-wg-sec { max-width: 1400px; margin: 0 auto; padding: 84px 40px; }
.sf-l-wigs .sf-wg-head { margin-bottom: 34px; }
.sf-l-wigs .sf-wg-head h2 { font-size: clamp(26px, 3vw, 40px); font-weight: 800; letter-spacing: -.02em; }
.sf-l-wigs .sf-wg-head--row { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; }
.sf-l-wigs .sf-wg-more { font-size: 12px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; color: var(--sf-primary); text-decoration: none; border-bottom: 1.5px solid currentColor; padding-bottom: 3px; }

/* Texture & length tiles */
.sf-l-wigs .sf-wg-cats-sec { padding-bottom: 44px; }
.sf-l-wigs .sf-wg-cats { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 16px; }
.sf-l-wigs .sf-wg-tile { position: relative; aspect-ratio: 3/4; min-height: 210px; border: none; padding: 0; overflow: hidden; border-radius: 6px; background: linear-gradient(160deg, var(--sf-primary), color-mix(in srgb, var(--sf-accent) 70%, #000)); cursor: pointer; text-align: left; color: #fff; font-family: inherit; transition: transform .25s ease, box-shadow .25s ease; }
.sf-l-wigs .sf-wg-tile:hover { transform: translateY(-3px); box-shadow: 0 16px 36px rgba(0,0,0,.16); }
.sf-l-wigs .sf-wg-tile.is-on { box-shadow: inset 0 0 0 3px var(--sf-bg), inset 0 0 0 5px var(--sf-primary); }
.sf-l-wigs .sf-wg-tile-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: transform .6s cubic-bezier(.2,.8,.2,1); }
.sf-l-wigs .sf-wg-tile:hover .sf-wg-tile-img { transform: scale(1.05); }
.sf-l-wigs .sf-wg-tile-ph { position: absolute; inset: 0; background: linear-gradient(160deg, var(--sf-primary), color-mix(in srgb, var(--sf-accent) 65%, #000)); }
.sf-l-wigs .sf-wg-tile-scrim { position: absolute; inset: 0; background: linear-gradient(to top, rgba(0,0,0,.74), rgba(0,0,0,.04) 64%); }
.sf-l-wigs .sf-wg-tile-no { position: absolute; top: 14px; left: 14px; font-size: 11px; font-weight: 800; letter-spacing: .16em; opacity: .85; }
.sf-l-wigs .sf-wg-tile-label { position: absolute; left: 14px; right: 14px; bottom: 16px; display: flex; flex-direction: column; gap: 4px; }
.sf-l-wigs .sf-wg-tile-name { font-size: 19px; font-weight: 800; line-height: 1.15; }
.sf-l-wigs .sf-wg-tile-count { font-size: 12px; opacity: .8; font-weight: 600; }

/* Featured arched portraits */
.sf-l-wigs .sf-wg-feat { padding-top: 36px; }
.sf-l-wigs .sf-wg-feat-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 30px; align-items: start; }
.sf-l-wigs .sf-wg-feat-card { cursor: pointer; }
.sf-l-wigs .sf-wg-arch { position: relative; aspect-ratio: 3/4; overflow: hidden; border-radius: 240px 240px 8px 8px; background: color-mix(in srgb, var(--sf-secondary) 80%, var(--sf-bg)); display: flex; align-items: center; justify-content: center; }
.sf-l-wigs .sf-wg-arch img { width: 100%; height: 100%; object-fit: var(--sf-img-fit, cover); transition: transform .6s cubic-bezier(.2,.8,.2,1); }
.sf-l-wigs .sf-wg-feat-card:hover .sf-wg-arch img { transform: scale(1.04); }
.sf-l-wigs .sf-wg-arch .sf-wg-tag { top: 20px; left: 50%; transform: translateX(-50%); }
.sf-l-wigs .sf-wg-arch .sf-pin { top: auto; bottom: 12px; right: 12px; }
.sf-l-wigs .sf-wg-feat-cb { padding: 20px 6px 0; text-align: center; }
.sf-l-wigs .sf-wg-feat-no { display: block; font-size: 11px; font-weight: 800; letter-spacing: .2em; opacity: .4; margin-bottom: 8px; }
.sf-l-wigs .sf-wg-feat-cb h3 { font-size: 19px; font-weight: 800; line-height: 1.25; margin: 4px 0 8px; }
.sf-l-wigs .sf-wg-feat-cb p { font-size: 13.5px; line-height: 1.6; opacity: .62; max-width: 34ch; margin: 0 auto 14px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sf-l-wigs .sf-wg-feat-foot { display: flex; align-items: center; justify-content: center; gap: 16px; flex-wrap: wrap; }
.sf-l-wigs .sf-wg-feat-btn { padding: 8px 16px; background: transparent; border: 1.5px solid color-mix(in srgb, var(--sf-text) 20%, transparent); border-radius: var(--sf-r, 10px); color: var(--sf-text); font-family: inherit; font-size: 12px; font-weight: 800; letter-spacing: .04em; cursor: pointer; transition: background .15s, color .15s, border-color .15s; }
.sf-l-wigs .sf-wg-feat-btn:hover:not(:disabled) { background: var(--sf-primary); border-color: var(--sf-primary); color: #fff; }
.sf-l-wigs .sf-wg-feat-btn:disabled { opacity: .45; cursor: default; }

/* Collection wall */
.sf-l-wigs .sf-wg-catalog { max-width: 1400px; margin: 0 auto; padding: 36px 40px 88px; }
.sf-l-wigs .sf-wg-gh { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; margin-bottom: 26px; }
.sf-l-wigs .sf-wg-gh h2 { font-size: clamp(26px, 3vw, 38px); font-weight: 800; letter-spacing: -.02em; margin-top: 4px; }
.sf-l-wigs .sf-wg-gh-meta { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.sf-l-wigs .sf-wg-count { font-size: 12px; opacity: .55; font-weight: 600; }
.sf-l-wigs .sf-wg-gh select { padding: 8px 12px; background: transparent; color: var(--sf-text); border: 1.5px solid color-mix(in srgb, var(--sf-text) 16%, transparent); border-radius: var(--sf-r, 10px); font-family: inherit; font-size: 13px; cursor: pointer; }
.sf-l-wigs .sf-wg-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 30px 24px; }
.sf-l-wigs .sf-wg-card { cursor: pointer; }
.sf-l-wigs .sf-wg-card-i { position: relative; aspect-ratio: 4/5; overflow: hidden; border-radius: 6px; background: color-mix(in srgb, var(--sf-secondary) 78%, var(--sf-bg)); display: flex; align-items: center; justify-content: center; }
.sf-l-wigs .sf-wg-card-i img { width: 100%; height: 100%; object-fit: var(--sf-img-fit, cover); transition: transform .5s cubic-bezier(.2,.8,.2,1); }
.sf-l-wigs .sf-wg-card:hover .sf-wg-card-i img { transform: scale(1.04); }
.sf-l-wigs .sf-wg-noimg { font-size: 11px; letter-spacing: .18em; text-transform: uppercase; opacity: .38; }
.sf-l-wigs .sf-wg-cat { display: block; font-size: 10.5px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; opacity: .5; margin-bottom: 5px; }
.sf-l-wigs .sf-wg-tag { position: absolute; top: 12px; left: 12px; z-index: 2; padding: 4px 10px; background: var(--sf-bg); color: var(--sf-text); font-size: 10px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; border-radius: 2px; }
.sf-l-wigs .sf-wg-add { position: absolute; left: 12px; right: 12px; bottom: 12px; z-index: 2; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 10px 14px; border: none; border-radius: var(--sf-r, 10px); background: color-mix(in srgb, var(--sf-bg) 94%, transparent); color: var(--sf-text); backdrop-filter: blur(8px); font-family: inherit; font-size: 12px; font-weight: 800; letter-spacing: .03em; cursor: pointer; opacity: 0; transform: translateY(6px); transition: opacity .2s, transform .2s, background .15s, color .15s; }
.sf-l-wigs .sf-wg-card:hover .sf-wg-add, .sf-l-wigs .sf-wg-card:focus-within .sf-wg-add { opacity: 1; transform: none; }
.sf-l-wigs .sf-wg-add:hover:not(:disabled) { background: var(--sf-primary); color: #fff; }
.sf-l-wigs .sf-wg-add:disabled { cursor: default; }
.sf-l-wigs .sf-wg-card:hover .sf-wg-add:disabled, .sf-l-wigs .sf-wg-card:focus-within .sf-wg-add:disabled { opacity: .7; }
.sf-l-wigs .sf-wg-cb { padding: 14px 2px 0; display: flex; flex-direction: column; gap: 4px; }
.sf-l-wigs .sf-wg-row { display: flex; align-items: baseline; justify-content: space-between; gap: 14px; }
.sf-l-wigs .sf-wg-row h3 { font-size: 15.5px; font-weight: 700; line-height: 1.35; margin: 0; }
.sf-l-wigs .sf-wg-price { font-size: 15px; font-weight: 800; color: var(--sf-primary); white-space: nowrap; }

/* About */
.sf-l-wigs .sf-wg-about { max-width: 1400px; margin: 0 auto; padding: 40px 40px 96px; display: grid; grid-template-columns: minmax(0, .9fr) minmax(0, 1.1fr); gap: 64px; align-items: center; }
.sf-l-wigs .sf-wg-about-media { position: relative; }
.sf-l-wigs .sf-wg-about-media img, .sf-l-wigs .sf-wg-about-ph { width: 100%; aspect-ratio: 4/5; object-fit: cover; border-radius: 200px 200px 8px 8px; display: block; background: linear-gradient(160deg, var(--sf-secondary), color-mix(in srgb, var(--sf-primary) 18%, var(--sf-bg))); }
.sf-l-wigs .sf-wg-about-badge { position: absolute; right: -18px; bottom: 28px; background: var(--sf-primary); color: #fff; padding: 16px 20px; border-radius: 6px; display: flex; flex-direction: column; gap: 3px; box-shadow: 0 16px 30px rgba(0,0,0,.18); }
.sf-l-wigs .sf-wg-about-badge strong { font-size: 14px; font-weight: 800; letter-spacing: .02em; }
.sf-l-wigs .sf-wg-about-badge span { font-size: 11px; opacity: .82; }
.sf-l-wigs .sf-wg-about-copy h2 { font-size: clamp(30px, 3.6vw, 48px); font-weight: 800; line-height: 1.08; letter-spacing: -.025em; margin-bottom: 20px; }
.sf-l-wigs .sf-wg-about-copy p { font-size: 16.5px; line-height: 1.8; opacity: .72; max-width: 52ch; margin-bottom: 28px; }
.sf-l-wigs .sf-wg-about-actions { display: flex; flex-wrap: wrap; gap: 10px; }

@media (max-width: 1000px) {
  .sf-l-wigs .sf-wg-feat-grid { gap: 20px; }
  .sf-l-wigs .sf-wg-grid { gap: 24px 16px; }
  .sf-l-wigs .sf-wg-about { gap: 40px; }
}
@media (max-width: 900px) {
  .sf-l-wigs .sf-wg-hero { grid-template-columns: 1fr; min-height: 0; }
  .sf-l-wigs .sf-wg-hero-media { order: -1; min-height: 340px; }
  .sf-l-wigs .sf-wg-hero-copy { padding: 40px 20px 46px; }
  .sf-l-wigs .sf-wg-sec { padding: 56px 20px; }
  .sf-l-wigs .sf-wg-catalog { padding: 28px 20px 64px; }
  .sf-l-wigs .sf-wg-about { grid-template-columns: 1fr; padding: 28px 20px 70px; gap: 48px; }
  .sf-l-wigs .sf-wg-about-badge { right: 12px; bottom: 16px; }
  .sf-l-wigs .sf-wg-add { opacity: 1; transform: none; }
  .sf-l-wigs .sf-wg-add:disabled { opacity: .65; }
  .sf-l-wigs .sf-wg-feat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sf-l-wigs .sf-wg-feat-grid > :last-child:nth-child(odd) { grid-column: 1 / -1; max-width: 420px; justify-self: center; width: 100%; }
}
@media (max-width: 620px) {
  .sf-l-wigs .sf-wg-hero-media { min-height: 280px; }
  .sf-l-wigs .sf-wg-hero-frame { inset: 14px; }
  .sf-l-wigs .sf-wg-h { font-size: clamp(32px, 9vw, 44px); }
  .sf-l-wigs .sf-wg-cats { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .sf-l-wigs .sf-wg-tile { min-height: 180px; }
  .sf-l-wigs .sf-wg-feat-grid { grid-template-columns: 1fr; max-width: 440px; margin: 0 auto; }
  .sf-l-wigs .sf-wg-feat-grid > :last-child:nth-child(odd) { grid-column: auto; }
  .sf-l-wigs .sf-wg-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px 12px; }
  .sf-l-wigs .sf-wg-row { flex-direction: column; gap: 2px; }
  .sf-l-wigs .sf-wg-add { padding: 8px 10px; font-size: 11px; }
  .sf-l-wigs .sf-wg-about-media img, .sf-l-wigs .sf-wg-about-ph { border-radius: 140px 140px 8px 8px; }
  .sf-l-wigs .sf-wg-about-badge { padding: 12px 14px; }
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

function WigsCard({ p, store }: { p: StorefrontProduct; store: SectionProps["store"] }) {
  const action = useCardAction();
  const act = action(p, { cart: "Add to bag", soldOut: "Sold out", digital: "Buy & download" });
  const trigger = useQuickViewTrigger(p);
  const tag = p.is_on_sale ? "Sale" : p.is_featured ? "Featured" : null;

  return (
    <article className="sf-wg-card sf-card-tap" {...trigger}>
      <div className="sf-wg-card-i">
        <ProductMedia product={p} placeholder={<span className="sf-wg-noimg">No image</span>} />
        {tag && <span className="sf-wg-tag">{tag}</span>}
        <PinSaveButton product={p} store={store} />
        {act.kind !== "none" && (
          <button className="sf-wg-add" disabled={act.disabled} onClick={act.run}>
            {act.kind === "enquire"
              ? <HugeiconsIcon icon={Mail01Icon} size={13} />
              : <HugeiconsIcon icon={ShoppingBag03Icon} size={13} />}
            {act.label}
          </button>
        )}
      </div>
      <div className="sf-wg-cb">
        {p.category && <span className="sf-wg-cat">{p.category.name}</span>}
        <div className="sf-wg-row">
          <h3>{p.name}</h3>
          <span className="sf-wg-price">{formatPrice(store, p.base_price)}</span>
        </div>
        <StockNote p={p} />
      </div>
    </article>
  );
}

function WigsFeaturedCard({
  p,
  store,
  index,
}: {
  p: StorefrontProduct;
  store: SectionProps["store"];
  index: number;
}) {
  const action = useCardAction();
  const act = action(p, { cart: "Add to bag", soldOut: "Sold out", digital: "Buy & download" });
  const trigger = useQuickViewTrigger(p);
  const tag = p.is_on_sale ? "Sale" : p.is_featured ? "Featured" : null;

  return (
    <article className="sf-wg-feat-card sf-card-tap" {...trigger}>
      <div className="sf-wg-arch">
        <ProductMedia product={p} placeholder={<span className="sf-wg-noimg">No image</span>} />
        {tag && <span className="sf-wg-tag">{tag}</span>}
        <PinSaveButton product={p} store={store} />
      </div>
      <div className="sf-wg-feat-cb">
        <span className="sf-wg-feat-no">{String(index + 1).padStart(2, "0")}</span>
        {p.category && <span className="sf-wg-cat">{p.category.name}</span>}
        <h3>{p.name}</h3>
        {p.short_description && <p>{p.short_description}</p>}
        <div className="sf-wg-feat-foot">
          <span className="sf-wg-price">{formatPrice(store, p.base_price)}</span>
          {act.kind !== "none" && (
            <button className="sf-wg-feat-btn" disabled={act.disabled} onClick={act.run}>
              {act.label}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function WigsHero({ s, store }: SectionProps) {
  const show = useHeroSlides(s.settings);
  if (!s.enabled) return null;
  const cur = show.current;
  const animated = show.slides.length > 1;
  const enter = animated ? { "data-sf-slide-enter": "" } : {};
  const image = cur.image;
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I'd like help choosing a unit.`);

  return (
    <section className="sf-wg-hero" data-sf-transition={show.transition} {...show.pauseHandlers}>
      <div className="sf-wg-hero-copy" key={animated ? `copy-${show.index}` : undefined} {...enter}>
        <span className="sf-wg-eyebrow">{store.name} · Hair atelier</span>
        <h1 className="sf-wg-h sf-d">{cur.title || `Welcome to ${store.name}`}</h1>
        <p className="sf-wg-sub">
          {cur.subtitle || store.tagline || "Human-hair wigs and bundles, styled and fitted with care."}
        </p>
        <div className="sf-wg-actions">
          <Link href={cur.button_url || "/shop"} className="sf-wg-cta">{cur.button_text || "Shop the collection"}</Link>
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="sf-wg-ghost">
              Book a fitting
            </a>
          )}
        </div>
        <ul className="sf-wg-points">
          <li>Human hair</li>
          <li>Custom lace fitting</li>
          <li>Nationwide delivery</li>
        </ul>
      </div>
      <div className="sf-wg-hero-media">
        {image
          ? <img key={animated ? show.index : undefined} {...enter} src={image} alt="" />
          : <div key={animated ? show.index : undefined} {...enter} className="sf-wg-hero-ph" />}
        {image && cur.overlay !== false && <span className="sf-wg-hero-soft" />}
        <span className="sf-wg-hero-frame" aria-hidden="true" />
        <HeroSlideshowControls show={show} />
      </div>
    </section>
  );
}

function WigsCategories({ s }: SectionProps) {
  const { products } = useStorefront();
  const { active, setActive } = useFacet();
  if (!s.enabled) return null;

  const raw = deriveFacets(products || []);
  const categories = raw.filter(f => f.id.startsWith("cat:"));
  const all = raw.find(f => f.id === "all");
  const facets = bool(s.settings.show_all, true) && all
    ? [{ id: "all", label: "All units", count: all.count }, ...categories]
    : categories;
  if (facets.length < 2) return null;

  return (
    <section className="sf-wg-sec sf-wg-cats-sec">
      {str(s.settings.title) && (
        <header className="sf-wg-head">
          <span className="sf-wg-eyebrow">Find your texture</span>
          <h2 className="sf-d">{str(s.settings.title)}</h2>
        </header>
      )}
      <div className="sf-wg-cats">
        {facets.map((f, i) => {
          const img = applyFacet(products || [], f.id).find(p => p.image)?.image;
          const on = active === f.id;
          return (
            <button
              key={f.id}
              type="button"
              className={`sf-wg-tile${on ? " is-on" : ""}`}
              onClick={() => setActive(on ? "all" : f.id)}
              aria-pressed={on}
            >
              {img
                ? <img src={img} alt="" className="sf-wg-tile-img" />
                : <span className="sf-wg-tile-ph" aria-hidden="true" />}
              <span className="sf-wg-tile-scrim" aria-hidden="true" />
              <span className="sf-wg-tile-no">{String(i + 1).padStart(2, "0")}</span>
              <span className="sf-wg-tile-label">
                <span className="sf-wg-tile-name sf-d">{f.label}</span>
                <span className="sf-wg-tile-count">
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

function WigsFeatured({ s, store }: SectionProps) {
  const { products } = useStorefront();
  if (!s.enabled) return null;
  const all = products || [];
  const featured = all.filter(p => p.is_featured).slice(0, 3);
  const toShow = featured.length > 0 ? featured : all.slice(0, 3);
  if (toShow.length === 0) return null;

  return (
    <section className="sf-wg-sec sf-wg-feat">
      <header className="sf-wg-head sf-wg-head--row">
        <div>
          <span className="sf-wg-eyebrow">Salon favourites</span>
          <h2 className="sf-d">{str(s.settings.title, "Best-selling units")}</h2>
        </div>
        <Link href="/shop" className="sf-wg-more">Shop all</Link>
      </header>
      <div className="sf-wg-feat-grid">
        {toShow.map((p, i) => (
          <WigsFeaturedCard key={p.id} p={p} store={store} index={i} />
        ))}
      </div>
    </section>
  );
}

function WigsCatalog({ s, store }: SectionProps) {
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
    <section className="sf-wg-catalog">
      <div className="sf-wg-gh">
        <div>
          <span className="sf-wg-eyebrow">Ready to wear</span>
          <h2 className="sf-d">{str(s.settings.title, "The full collection")}</h2>
        </div>
        <div className="sf-wg-gh-meta">
          <span className="sf-wg-count">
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
        <div className="sf-wg-grid">
          {toShow.map(p => (
            <WigsCard key={p.id} p={p} store={store} />
          ))}
        </div>
      )}
    </section>
  );
}

function WigsAbout({ s, store }: SectionProps) {
  if (!s.enabled) return null;
  const image = str(s.settings.image);
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I'd like to book a wig fitting.`);
  const email = mailtoUrl(store.email);

  return (
    <section className="sf-wg-about">
      <div className="sf-wg-about-media">
        {image
          ? <img src={image} alt="" />
          : <div className="sf-wg-about-ph" />}
        <span className="sf-wg-about-badge">
          <strong>Fit first</strong>
          <span>Consult, match, style.</span>
        </span>
      </div>
      <div className="sf-wg-about-copy">
        <span className="sf-wg-eyebrow">The salon standard</span>
        <h2 className="sf-d">{str(s.settings.title, "Our Story")}</h2>
        <p>
          {str(s.settings.content, "We believe in quality products and exceptional service.")}
        </p>
        <div className="sf-wg-about-actions">
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="sf-wg-cta">
              Book a fitting
            </a>
          )}
          {email && <a href={email} className="sf-wg-ghost">Email the salon</a>}
          <Link href="/shop" className="sf-wg-ghost">Browse units</Link>
        </div>
      </div>
    </section>
  );
}

const wigs: LayoutModule = {
  styles,
  sections: {
    hero: WigsHero,
    categories: WigsCategories,
    featured_products: WigsFeatured,
    catalog: WigsCatalog,
    about: WigsAbout,
  },
};

export default wigs;
