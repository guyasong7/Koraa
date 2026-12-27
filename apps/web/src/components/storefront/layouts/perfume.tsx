"use client";
/**
 * Perfume — white and red maison luxury, modelled on mkhasa.com.
 *
 * Built for fragrance sellers: centred chrome with search, account and cart
 * over a spaced uppercase nav; a full-bleed campaign carousel; brand and
 * fragrance-family tiles; horizontal product rails (New In, Featured, Best
 * Sellers, Deals); a refined collection grid; and a contact/socials footer.
 * Deep red (#a40001) is the accent, white the stage.
 */
import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useStorefront } from "../../StorefrontProvider";
import type { StorefrontProduct } from "../../../types/storefront";
import type { LayoutModule } from "../registry";
import type { FooterProps, NavbarProps } from "../shared";
import {
  CartButton,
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
  linkList,
  str,
  useCardAction,
  useFacet,
  useHeroSlides,
  useQuickViewTrigger,
} from "../shared";
import { mailtoUrl, telUrl, whatsappUrl } from "../contact";
import { SocialLinks } from "../SocialLinks";
import { useSiteSettings } from "../siteSettings";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  Call02Icon,
  Cancel01Icon,
  Mail01Icon,
  Menu01Icon,
  PerfumeIcon,
  Search01Icon,
  ShoppingBag03Icon,
  UserIcon,
} from "@hugeicons/core-free-icons";

const styles = `
.sf-l-perfume { --sf-pf-line: color-mix(in srgb, var(--sf-text) 11%, transparent); --sf-pf-soft: #fbf6f5; background: var(--sf-bg); }
.sf-l-perfume .sf-pf-eyebrow { display: block; font-size: 11px; font-weight: 800; letter-spacing: .25em; text-transform: uppercase; color: var(--sf-primary); margin-bottom: 14px; }

/* Chrome — centred maison header */
.sf-l-perfume .sf-pf-head { position: sticky; top: 0; z-index: 120; background: color-mix(in srgb, var(--sf-bg) 96%, transparent); backdrop-filter: blur(12px); border-bottom: 1px solid var(--sf-pf-line); }
.sf-l-perfume .sf-pf-head-top { max-width: 1400px; margin: 0 auto; padding: 0 32px; height: 76px; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 20px; }
.sf-l-perfume .sf-pf-search { position: relative; max-width: 250px; width: 100%; }
.sf-l-perfume .sf-pf-search input { width: 100%; padding: 9px 12px 9px 34px; border: 1px solid transparent; border-bottom-color: var(--sf-pf-line); background: transparent; color: var(--sf-text); font-family: inherit; font-size: 13px; outline: none; transition: border-color .15s; }
.sf-l-perfume .sf-pf-search input::placeholder { color: color-mix(in srgb, var(--sf-text) 46%, transparent); letter-spacing: .02em; }
.sf-l-perfume .sf-pf-search input:focus { border-color: var(--sf-primary); }
.sf-l-perfume .sf-pf-search-ic { position: absolute; left: 2px; top: 50%; transform: translateY(-50%); color: var(--sf-text); opacity: .55; pointer-events: none; }
.sf-l-perfume .sf-pf-brand { display: inline-flex; align-items: center; justify-content: center; text-decoration: none; color: var(--sf-text); justify-self: center; }
.sf-l-perfume .sf-pf-brand img { height: 42px; max-width: 170px; object-fit: contain; display: block; }
.sf-l-perfume .sf-pf-brand span { font-family: var(--sf-heading-font, Raleway), sans-serif; font-size: clamp(20px, 2.2vw, 28px); font-weight: 800; letter-spacing: .16em; text-transform: uppercase; white-space: nowrap; }
.sf-l-perfume .sf-pf-head-actions { display: flex; align-items: center; justify-content: flex-end; gap: 4px; }
.sf-l-perfume .sf-pf-icon-btn { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: 50%; border: none; background: transparent; color: var(--sf-text); cursor: pointer; text-decoration: none; transition: background .15s, color .15s; }
.sf-l-perfume .sf-pf-icon-btn:hover { background: color-mix(in srgb, var(--sf-primary) 8%, transparent); color: var(--sf-primary); }
.sf-l-perfume .sf-pf-icon-btn .sf-badge, .sf-l-perfume .sf-pf-badge { position: absolute; top: 4px; right: 3px; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 9999px; background: var(--sf-primary); color: #fff; font-size: 9.5px; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; }
.sf-l-perfume .sf-pf-menu-btn { display: none; }
.sf-l-perfume .sf-pf-nav { border-top: 1px solid var(--sf-pf-line); }
.sf-l-perfume .sf-pf-nav-links { max-width: 1400px; margin: 0 auto; padding: 0 32px; height: 46px; display: flex; align-items: center; justify-content: center; gap: clamp(18px, 2.6vw, 38px); }
.sf-l-perfume .sf-pf-nav-link { color: var(--sf-text); text-decoration: none; font-size: 11.5px; font-weight: 700; letter-spacing: .18em; text-transform: uppercase; opacity: .74; position: relative; padding: 6px 0; transition: opacity .15s, color .15s; }
.sf-l-perfume .sf-pf-nav-link::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 1.5px; background: var(--sf-primary); transform: scaleX(0); transition: transform .2s; }
.sf-l-perfume .sf-pf-nav-link:hover { opacity: 1; color: var(--sf-primary); }
.sf-l-perfume .sf-pf-nav-link:hover::after { transform: scaleX(1); }
.sf-l-perfume .sf-pf-mobile-nav { display: none; }

/* Campaign carousel */
.sf-l-perfume .sf-pf-hero { position: relative; max-width: 1440px; margin: 0 auto; min-height: clamp(380px, 46vw, 580px); display: flex; align-items: center; overflow: hidden; background: var(--sf-primary); }
.sf-l-perfume .sf-pf-hero-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sf-l-perfume .sf-pf-hero-ph { position: absolute; inset: 0; background: linear-gradient(125deg, color-mix(in srgb, var(--sf-primary) 92%, #000), var(--sf-primary) 48%, color-mix(in srgb, var(--sf-accent) 72%, #000)); }
.sf-l-perfume .sf-pf-hero-scrim { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(20, 2, 2, .62) 0%, rgba(20, 2, 2, .34) 48%, rgba(20, 2, 2, .06) 100%); }
.sf-l-perfume .sf-pf-hero-c { position: relative; z-index: 1; width: 100%; max-width: 1400px; margin: 0 auto; padding: 56px clamp(24px, 6vw, 84px) 84px; color: #fff; }
.sf-l-perfume .sf-pf-hero-copy { max-width: 600px; }
.sf-l-perfume .sf-pf-hero-eyebrow { display: inline-block; font-size: 11px; font-weight: 800; letter-spacing: .3em; text-transform: uppercase; color: rgba(255,255,255,.82); margin-bottom: 18px; }
.sf-l-perfume .sf-pf-h { font-size: clamp(34px, 4.8vw, 64px); line-height: 1.03; font-weight: 800; letter-spacing: -.01em; margin-bottom: 18px; text-wrap: balance; }
.sf-l-perfume .sf-pf-sub { font-size: 16.5px; line-height: 1.72; color: rgba(255,255,255,.86); max-width: 48ch; margin-bottom: 28px; }
.sf-l-perfume .sf-pf-hero-cta { display: inline-flex; align-items: center; gap: 9px; padding: 14px 30px; background: #fff; color: var(--sf-primary); font-family: inherit; font-size: 12.5px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; text-decoration: none; border: 1px solid #fff; transition: transform .15s, background .15s, color .15s; }
.sf-l-perfume .sf-pf-hero-cta:hover { transform: translateY(-1px); background: transparent; color: #fff; }
.sf-l-perfume .sf-pf-hero .sf-hs { bottom: 26px; }

.sf-l-perfume .sf-pf-sec { max-width: 1400px; margin: 0 auto; padding: 72px 32px; }
.sf-l-perfume .sf-pf-head-row { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; margin-bottom: 30px; }
.sf-l-perfume .sf-pf-head-row h2 { font-size: clamp(24px, 2.7vw, 36px); line-height: 1.1; font-weight: 800; letter-spacing: .02em; text-transform: uppercase; }
.sf-l-perfume .sf-pf-more { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; color: var(--sf-primary); text-decoration: none; border-bottom: 1px solid currentColor; padding-bottom: 3px; }

/* Fragrance-family tiles */
.sf-l-perfume .sf-pf-cats-sec { padding-top: 64px; padding-bottom: 24px; }
.sf-l-perfume .sf-pf-cats { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 16px; }
.sf-l-perfume .sf-pf-family { display: flex; flex-direction: column; align-items: center; padding: 0; border: 1px solid var(--sf-pf-line); background: var(--sf-bg); color: var(--sf-text); font-family: inherit; cursor: pointer; transition: border-color .2s, box-shadow .2s, transform .2s; }
.sf-l-perfume .sf-pf-family:hover { border-color: var(--sf-primary); transform: translateY(-2px); box-shadow: 0 18px 36px -28px rgba(80, 3, 4, .5); }
.sf-l-perfume .sf-pf-family.is-on { border-color: var(--sf-primary); box-shadow: 0 0 0 1px var(--sf-primary); }
.sf-l-perfume .sf-pf-family-img { position: relative; width: 100%; aspect-ratio: 1/1; overflow: hidden; display: flex; align-items: center; justify-content: center; background: var(--sf-pf-soft); }
.sf-l-perfume .sf-pf-family-img img { width: 100%; height: 100%; object-fit: cover; transition: transform .55s cubic-bezier(.2,.8,.2,1); }
.sf-l-perfume .sf-pf-family:hover .sf-pf-family-img img { transform: scale(1.05); }
.sf-l-perfume .sf-pf-family-ph { color: var(--sf-primary); opacity: .6; }
.sf-l-perfume .sf-pf-family-cb { width: 100%; padding: 13px 12px; display: flex; flex-direction: column; align-items: center; gap: 3px; border-top: 1px solid var(--sf-pf-line); }
.sf-l-perfume .sf-pf-family-name { font-size: 12px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; line-height: 1.3; text-align: center; }
.sf-l-perfume .sf-pf-family-count { font-size: 11px; opacity: .55; font-weight: 600; }

/* Product rails */
.sf-l-perfume .sf-pf-rails { max-width: 1440px; margin: 0 auto; padding: 30px 32px 20px; }
.sf-l-perfume .sf-pf-rails-title { font-size: clamp(22px, 2.5vw, 32px); font-weight: 800; letter-spacing: .02em; text-transform: uppercase; margin-bottom: 8px; }
.sf-l-perfume .sf-pf-rail { padding: 26px 0 8px; }
.sf-l-perfume .sf-pf-rail-head { display: flex; align-items: center; gap: 14px; margin-bottom: 18px; }
.sf-l-perfume .sf-pf-rail-head h3 { font-size: 14px; font-weight: 800; letter-spacing: .18em; text-transform: uppercase; color: var(--sf-primary); white-space: nowrap; }
.sf-l-perfume .sf-pf-rail-rule { height: 1px; flex: 1; background: var(--sf-pf-line); }
.sf-l-perfume .sf-pf-rail-link { font-size: 11px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: var(--sf-text); text-decoration: none; opacity: .62; white-space: nowrap; transition: opacity .15s, color .15s; }
.sf-l-perfume .sf-pf-rail-link:hover { opacity: 1; color: var(--sf-primary); }
.sf-l-perfume .sf-pf-rail-track { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(188px, 1fr); gap: 16px; overflow-x: auto; padding-bottom: 10px; scroll-snap-type: x mandatory; }
.sf-l-perfume .sf-pf-rail-track > * { scroll-snap-align: start; }
.sf-l-perfume .sf-pf-rail-track::-webkit-scrollbar { height: 6px; }
.sf-l-perfume .sf-pf-rail-track::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--sf-primary) 34%, transparent); }

/* Product cards */
.sf-l-perfume .sf-pf-card { display: flex; flex-direction: column; cursor: pointer; background: var(--sf-bg); }
.sf-l-perfume .sf-pf-card-i { position: relative; aspect-ratio: 4/5; overflow: hidden; background: var(--sf-pf-soft); display: flex; align-items: center; justify-content: center; margin-bottom: 12px; }
.sf-l-perfume .sf-pf-card-i img { width: 100%; height: 100%; object-fit: var(--sf-img-fit, cover); transition: transform .5s cubic-bezier(.2,.8,.2,1); }
.sf-l-perfume .sf-pf-card:hover .sf-pf-card-i img { transform: scale(1.04); }
.sf-l-perfume .sf-pf-noimg { color: var(--sf-primary); opacity: .35; display: inline-flex; }
.sf-l-perfume .sf-pf-sale { position: absolute; top: 10px; left: 10px; z-index: 2; padding: 3px 8px; background: var(--sf-primary); color: #fff; font-size: 9.5px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; }
.sf-l-perfume .sf-pf-card-cb { display: flex; flex-direction: column; gap: 3px; flex: 1; }
.sf-l-perfume .sf-pf-cat { font-size: 9.5px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; opacity: .48; }
.sf-l-perfume .sf-pf-card h3 { font-size: 13.5px; line-height: 1.4; font-weight: 600; margin: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sf-l-perfume .sf-pf-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: auto; padding-top: 9px; }
.sf-l-perfume .sf-pf-price { font-size: 14.5px; font-weight: 800; color: var(--sf-primary); white-space: nowrap; }
.sf-l-perfume .sf-pf-add { display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 7px 12px; border: 1px solid var(--sf-primary); background: transparent; color: var(--sf-primary); font-family: inherit; font-size: 10.5px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; cursor: pointer; transition: background .15s, color .15s; }
.sf-l-perfume .sf-pf-add:hover:not(:disabled) { background: var(--sf-primary); color: #fff; }
.sf-l-perfume .sf-pf-add:disabled { opacity: .4; cursor: default; }

/* Collection grid */
.sf-l-perfume .sf-pf-collection { max-width: 1400px; margin: 0 auto; padding: 36px 32px 88px; }
.sf-l-perfume .sf-pf-gh { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; margin-bottom: 22px; }
.sf-l-perfume .sf-pf-gh h2 { font-size: clamp(24px, 2.7vw, 36px); line-height: 1.1; font-weight: 800; letter-spacing: .02em; text-transform: uppercase; }
.sf-l-perfume .sf-pf-gh-meta { display: flex; align-items: center; gap: 14px; }
.sf-l-perfume .sf-pf-count { font-size: 11.5px; opacity: .55; font-weight: 600; }
.sf-l-perfume .sf-pf-gh select { padding: 8px 12px; border: 1px solid var(--sf-pf-line); background: transparent; color: var(--sf-text); font-family: inherit; font-size: 12px; cursor: pointer; }
.sf-l-perfume .sf-pf-tabs { display: flex; gap: 20px; flex-wrap: wrap; justify-content: center; margin-bottom: 30px; padding-bottom: 12px; border-bottom: 1px solid var(--sf-pf-line); }
.sf-l-perfume .sf-pf-tab { padding: 0 0 10px; border: none; border-bottom: 2px solid transparent; margin-bottom: -13px; background: transparent; color: var(--sf-text); font-family: inherit; font-size: 11px; font-weight: 800; letter-spacing: .15em; text-transform: uppercase; cursor: pointer; opacity: .56; transition: opacity .15s, color .15s, border-color .15s; }
.sf-l-perfume .sf-pf-tab:hover { opacity: 1; }
.sf-l-perfume .sf-pf-tab.is-on { opacity: 1; color: var(--sf-primary); border-color: var(--sf-primary); }
.sf-l-perfume .sf-pf-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 30px 18px; }
.sf-l-perfume .sf-pf-grid .sf-pf-card-cb { text-align: center; }
.sf-l-perfume .sf-pf-grid .sf-pf-card-foot { flex-direction: column; gap: 8px; align-items: center; }
.sf-l-perfume .sf-pf-grid .sf-pf-add { width: 100%; }

/* Maison story */
.sf-l-perfume .sf-pf-about { background: var(--sf-pf-soft); padding: 86px 32px; }
.sf-l-perfume .sf-pf-about-i { max-width: 1240px; margin: 0 auto; display: grid; grid-template-columns: minmax(0, .92fr) minmax(0, 1.08fr); gap: 56px; align-items: center; }
.sf-l-perfume .sf-pf-about-copy h2 { font-size: clamp(27px, 3.2vw, 42px); line-height: 1.08; font-weight: 800; letter-spacing: .01em; text-transform: uppercase; margin-bottom: 18px; }
.sf-l-perfume .sf-pf-about-copy > p { font-size: 15.5px; line-height: 1.82; opacity: .72; max-width: 52ch; margin-bottom: 26px; }
.sf-l-perfume .sf-pf-about-media img, .sf-l-perfume .sf-pf-about-ph { width: 100%; aspect-ratio: 4/5; object-fit: cover; display: block; background: linear-gradient(155deg, var(--sf-primary), var(--sf-accent)); }
.sf-l-perfume .sf-pf-notes { max-width: 1240px; margin: 38px auto 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.sf-l-perfume .sf-pf-note { padding: 20px 22px; background: var(--sf-bg); border: 1px solid var(--sf-pf-line); }
.sf-l-perfume .sf-pf-note strong { display: block; font-size: 11.5px; font-weight: 800; letter-spacing: .18em; text-transform: uppercase; color: var(--sf-primary); margin-bottom: 6px; }
.sf-l-perfume .sf-pf-note span { font-size: 13px; line-height: 1.62; opacity: .68; display: block; }
.sf-l-perfume .sf-pf-about-actions { display: flex; flex-wrap: wrap; gap: 10px; }

/* Campaign band */
.sf-l-perfume .sf-pf-promo { max-width: 1440px; margin: 0 auto; padding: 72px 32px; }
.sf-l-perfume .sf-pf-promo-i { position: relative; overflow: hidden; padding: clamp(34px, 5vw, 62px) clamp(24px, 5vw, 68px); background: var(--sf-primary); color: #fff; display: flex; align-items: center; justify-content: space-between; gap: 32px; flex-wrap: wrap; }
.sf-l-perfume .sf-pf-promo-i::after { content: ""; position: absolute; right: -60px; top: -80px; width: 280px; height: 280px; border-radius: 50%; border: 1px solid rgba(255,255,255,.22); pointer-events: none; }
.sf-l-perfume .sf-pf-promo-copy { max-width: 600px; position: relative; z-index: 1; }
.sf-l-perfume .sf-pf-promo h3 { font-size: clamp(26px, 3.2vw, 42px); line-height: 1.06; font-weight: 800; letter-spacing: .01em; text-transform: uppercase; margin-bottom: 12px; }
.sf-l-perfume .sf-pf-promo p { font-size: 15px; line-height: 1.72; color: rgba(255,255,255,.84); }
.sf-l-perfume .sf-pf-promo-btn { position: relative; z-index: 1; display: inline-flex; align-items: center; gap: 9px; padding: 14px 28px; background: #fff; color: var(--sf-primary); font-family: inherit; font-size: 12px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; text-decoration: none; transition: transform .15s; }
.sf-l-perfume .sf-pf-promo-btn:hover { transform: translateY(-1px); }

/* Footer — contact and socials */
.sf-l-perfume .sf-pf-foot { border-top: 2px solid var(--sf-primary); background: var(--sf-bg); color: var(--sf-text); }
.sf-l-perfume .sf-pf-foot-i { max-width: 1400px; margin: 0 auto; padding: 56px 32px 40px; display: grid; grid-template-columns: 1.4fr .8fr 1fr 1fr; gap: 40px; }
.sf-l-perfume .sf-pf-foot-brand { align-self: start; }
.sf-l-perfume .sf-pf-foot-name { font-family: var(--sf-heading-font, Raleway), sans-serif; font-size: 20px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; margin-bottom: 10px; }
.sf-l-perfume .sf-pf-foot-tag { font-size: 13px; line-height: 1.7; opacity: .64; max-width: 34ch; }
.sf-l-perfume .sf-pf-foot-col h2 { font-size: 11px; font-weight: 800; letter-spacing: .18em; text-transform: uppercase; color: var(--sf-primary); margin-bottom: 14px; }
.sf-l-perfume .sf-pf-foot-col ul { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
.sf-l-perfume .sf-pf-foot-col a, .sf-l-perfume .sf-pf-foot-col p { font-size: 13px; line-height: 1.6; color: var(--sf-text); text-decoration: none; opacity: .72; transition: opacity .15s, color .15s; }
.sf-l-perfume .sf-pf-foot-col a:hover { opacity: 1; color: var(--sf-primary); }
.sf-l-perfume .sf-pf-foot-contact a { display: inline-flex; align-items: flex-start; gap: 8px; opacity: .74; }
.sf-l-perfume .sf-pf-foot-contact svg { flex-shrink: 0; margin-top: 2px; color: var(--sf-primary); }
.sf-l-perfume .sf-pf-social { display: flex; flex-wrap: wrap; gap: 8px; }
.sf-l-perfume .sf-pf-social a { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; border: 1px solid var(--sf-pf-line); color: var(--sf-text); text-decoration: none; transition: background .15s, color .15s, border-color .15s; }
.sf-l-perfume .sf-pf-social a:hover { background: var(--sf-primary); border-color: var(--sf-primary); color: #fff; }
.sf-l-perfume .sf-pf-foot-bottom { border-top: 1px solid var(--sf-pf-line); }
.sf-l-perfume .sf-pf-foot-bottom-i { max-width: 1400px; margin: 0 auto; padding: 16px 32px; display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; font-size: 11.5px; opacity: .6; }

@media (max-width: 1120px) {
  .sf-l-perfume .sf-pf-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .sf-l-perfume .sf-pf-foot-i { grid-template-columns: 1.2fr 1fr 1fr; }
  .sf-l-perfume .sf-pf-foot-brand { grid-column: 1 / -1; }
}
@media (max-width: 900px) {
  .sf-l-perfume .sf-pf-head-top { grid-template-columns: auto 1fr auto; padding: 0 16px; height: 64px; }
  .sf-l-perfume .sf-pf-search { display: none; }
  .sf-l-perfume .sf-pf-menu-btn { display: inline-flex; justify-self: start; }
  .sf-l-perfume .sf-pf-nav { display: none; }
  .sf-l-perfume .sf-pf-mobile-nav { display: block; border-top: 1px solid var(--sf-pf-line); padding: 14px 20px 18px; background: var(--sf-bg); }
  .sf-l-perfume .sf-pf-mobile-search { position: relative; margin-bottom: 12px; }
  .sf-l-perfume .sf-pf-mobile-search input { width: 100%; padding: 10px 12px 10px 36px; border: 1px solid var(--sf-pf-line); background: transparent; color: var(--sf-text); font-family: inherit; font-size: 14px; outline: none; }
  .sf-l-perfume .sf-pf-mobile-search .sf-pf-search-ic { left: 11px; }
  .sf-l-perfume .sf-pf-mobile-links { display: flex; flex-direction: column; gap: 2px; }
  .sf-l-perfume .sf-pf-mobile-links a { padding: 10px 2px; font-size: 12px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; color: var(--sf-text); text-decoration: none; border-bottom: 1px solid var(--sf-pf-line); }
  .sf-l-perfume .sf-pf-hero { min-height: 420px; }
  .sf-l-perfume .sf-pf-hero-scrim { background: linear-gradient(180deg, rgba(20, 2, 2, .18) 0%, rgba(20, 2, 2, .58) 72%, rgba(20, 2, 2, .72) 100%); }
  .sf-l-perfume .sf-pf-hero-c { padding: 40px 20px 72px; }
  .sf-l-perfume .sf-pf-sec { padding: 52px 20px; }
  .sf-l-perfume .sf-pf-cats-sec { padding-top: 46px; }
  .sf-l-perfume .sf-pf-rails { padding: 26px 20px 14px; }
  .sf-l-perfume .sf-pf-collection { padding: 30px 20px 64px; }
  .sf-l-perfume .sf-pf-about { padding: 58px 20px; }
  .sf-l-perfume .sf-pf-about-i { grid-template-columns: 1fr; gap: 32px; }
  .sf-l-perfume .sf-pf-notes { grid-template-columns: 1fr; margin-top: 28px; }
  .sf-l-perfume .sf-pf-promo { padding: 48px 20px; }
  .sf-l-perfume .sf-pf-foot-i { padding: 42px 20px 32px; gap: 28px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sf-l-perfume .sf-pf-foot-bottom-i { padding: 14px 20px; }
  .sf-l-perfume .sf-pf-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 640px) {
  .sf-l-perfume .sf-pf-cats { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .sf-l-perfume .sf-pf-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px 12px; }
  .sf-l-perfume .sf-pf-rail-track { grid-auto-columns: minmax(164px, 62vw); gap: 12px; }
  .sf-l-perfume .sf-pf-foot-i { grid-template-columns: 1fr; gap: 26px; }
  .sf-l-perfume .sf-pf-foot-brand { grid-column: auto; }
  .sf-l-perfume .sf-pf-h { font-size: clamp(30px, 9vw, 42px); }
  .sf-l-perfume .sf-pf-hero-c { padding: 32px 18px 66px; }
  .sf-l-perfume .sf-pf-tabs { gap: 12px; }
  .sf-l-perfume .sf-pf-gh select { font-size: 11px; }
}
`;

function waLink(raw?: string | null): string | null {
  return whatsappUrl(raw);
}

function PerfumeNavbar({ store, cfg }: NavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const baseLinks = linkList(cfg.navigation?.links, [
    { label: "Home", url: "/" },
    { label: "All products", url: "/shop" },
    { label: "Fragrance families", url: "/shop" },
    { label: "About", url: "/shop" },
  ]);
  const links = baseLinks.map(l =>
    l.label.toLowerCase() === "shop" || l.label.toLowerCase() === "all products"
      ? { ...l, url: "/shop" }
      : l,
  );

  return (
    <header className="sf-pf-head">
      <div className="sf-pf-head-top">
        <form action="/shop" method="GET" className="sf-pf-search" role="search">
          <HugeiconsIcon icon={Search01Icon} size={15} className="sf-pf-search-ic" />
          <input name="q" placeholder="Search perfumes…" aria-label="Search products" />
        </form>

        <button
          type="button"
          className="sf-pf-icon-btn sf-pf-menu-btn"
          onClick={() => setMenuOpen(open => !open)}
          aria-expanded={menuOpen}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
        >
          {menuOpen
            ? <HugeiconsIcon icon={Cancel01Icon} size={20} />
            : <HugeiconsIcon icon={Menu01Icon} size={20} />}
        </button>

        <a href="/" className="sf-pf-brand" aria-label={`${store.name} home`}>
          {store.logo
            ? <img src={store.logo} alt={store.name} />
            : <span>{store.name}</span>}
        </a>

        <div className="sf-pf-head-actions">
          <a href="/account" className="sf-pf-icon-btn" aria-label="Your account" title="Account">
            <HugeiconsIcon icon={UserIcon} size={20} />
          </a>
          <CartButton
            className="sf-pf-icon-btn"
            badgeClassName="sf-pf-badge"
            size={20}
            label="Open cart"
          />
        </div>
      </div>

      <nav className="sf-pf-nav" aria-label="Primary">
        <div className="sf-pf-nav-links">
          {links.map((l, i) => (
            <a key={i} href={l.url} className="sf-pf-nav-link">{l.label}</a>
          ))}
        </div>
      </nav>

      {menuOpen && (
        <div className="sf-pf-mobile-nav">
          <form action="/shop" method="GET" className="sf-pf-mobile-search" role="search">
            <HugeiconsIcon icon={Search01Icon} size={15} className="sf-pf-search-ic" />
            <input name="q" placeholder="Search perfumes…" aria-label="Search products" />
          </form>
          <div className="sf-pf-mobile-links">
            {links.map((l, i) => (
              <a key={i} href={l.url} onClick={() => setMenuOpen(false)}>{l.label}</a>
            ))}
            <a href="/account" onClick={() => setMenuOpen(false)}>Account &amp; orders</a>
          </div>
        </div>
      )}
    </header>
  );
}

function PerfumeFooter({ settings, store }: FooterProps) {
  const siteSettings = useSiteSettings();
  const links = linkList(settings.links, [
    { label: "Home", url: "/" },
    { label: "All products", url: "/shop" },
    { label: "About", url: "/shop" },
  ]);
  const wa = waLink(store.whatsapp);
  const phone = telUrl(store.phone);
  const email = mailtoUrl(store.email);
  const extraLinks = wa ? [{ key: "whatsapp", label: "WhatsApp", href: wa }] : [];

  return (
    <footer className="sf-pf-foot">
      <div className="sf-pf-foot-i">
        <div className="sf-pf-foot-brand">
          <p className="sf-pf-foot-name">{store.name}</p>
          <p className="sf-pf-foot-tag">
            {str(settings.tagline, store.tagline || "Fine fragrance, composed to be remembered.")}
          </p>
        </div>

        <div className="sf-pf-foot-col">
          <h2>Explore</h2>
          <ul>
            {links.map((l, i) => (
              <li key={i}><a href={l.url}>{l.label}</a></li>
            ))}
            <li><a href="/account">Account &amp; orders</a></li>
          </ul>
        </div>

        <div className="sf-pf-foot-col sf-pf-foot-contact">
          <h2>Contact us</h2>
          <ul>
            {phone && (
              <li><a href={phone}><HugeiconsIcon icon={Call02Icon} size={13} /> {store.phone}</a></li>
            )}
            {email && (
              <li><a href={email}><HugeiconsIcon icon={Mail01Icon} size={13} /> {store.email}</a></li>
            )}
            {wa && (
              <li><a href={wa} target="_blank" rel="noopener noreferrer"><HugeiconsIcon icon={Call02Icon} size={13} /> WhatsApp</a></li>
            )}
            {!phone && !email && !wa && (
              <li><p>Message us on WhatsApp for orders and advice.</p></li>
            )}
          </ul>
        </div>

        <div className="sf-pf-foot-col">
          <h2>Socials</h2>
          <SocialLinks
            store={store}
            settings={siteSettings}
            className="sf-pf-social"
            extraLinks={extraLinks}
          />
          {!store.instagram && !store.facebook && !siteSettings.social_x && !siteSettings.social_tiktok && !siteSettings.social_youtube && !siteSettings.social_pinterest && !siteSettings.social_linkedin && !wa && (
            <p>Follow the maison for new arrivals.</p>
          )}
        </div>
      </div>

      <div className="sf-pf-foot-bottom">
        <div className="sf-pf-foot-bottom-i">
          <span>© {new Date().getFullYear()} {store.name}. All rights reserved.</span>
          <span>Secure checkout · Nationwide delivery</span>
        </div>
      </div>
    </footer>
  );
}

function PerfumeHero({ s, store }: SectionProps) {
  const show = useHeroSlides(s.settings);
  if (!s.enabled) return null;
  const cur = show.current;
  const animated = show.slides.length > 1;
  const enter = animated ? { "data-sf-slide-enter": "" } : {};
  const image = cur.image;

  return (
    <section className="sf-pf-hero" data-sf-transition={show.transition} {...show.pauseHandlers}>
      {image
        ? <img key={animated ? show.index : undefined} {...enter} src={image} alt="" className="sf-pf-hero-img" />
        : <div key={animated ? show.index : undefined} {...enter} className="sf-pf-hero-ph" />}
      <span className="sf-pf-hero-scrim" aria-hidden="true" />
      <div className="sf-pf-hero-c">
        <div className="sf-pf-hero-copy" key={animated ? `copy-${show.index}` : undefined} {...enter}>
          <span className="sf-pf-hero-eyebrow">{store.name} · Fine fragrance</span>
          <h1 className="sf-pf-h sf-d">{cur.title || `Welcome to ${store.name}`}</h1>
          <p className="sf-pf-sub">
            {cur.subtitle || store.tagline || "Rare extraits, eaux de parfum and home scents composed for lasting impressions."}
          </p>
          <Link href={cur.button_url || "/shop"} className="sf-pf-hero-cta">
            {cur.button_text || "Shop the collection"}
            <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
          </Link>
        </div>
      </div>
      <HeroSlideshowControls show={show} />
    </section>
  );
}

function PerfumeCategories({ s }: SectionProps) {
  const { products } = useStorefront();
  const { active, setActive } = useFacet();
  if (!s.enabled) return null;

  const raw = deriveFacets(products || []);
  const categories = raw.filter(f => f.id.startsWith("cat:"));
  const all = raw.find(f => f.id === "all");
  const facets = bool(s.settings.show_all, true) && all
    ? [{ id: "all", label: "All fragrances", count: all.count }, ...categories]
    : categories;
  if (facets.length < 2) return null;

  return (
    <section className="sf-pf-sec sf-pf-cats-sec">
      <header className="sf-pf-head-row">
        <div>
          <span className="sf-pf-eyebrow">Explore the wardrobe</span>
          <h2 className="sf-d">{str(s.settings.title, "Shop by fragrance family")}</h2>
        </div>
      </header>
      <div className="sf-pf-cats">
        {facets.map(f => {
          const img = applyFacet(products || [], f.id).find(p => p.image)?.image;
          const on = active === f.id;
          return (
            <button
              key={f.id}
              type="button"
              className={`sf-pf-family${on ? " is-on" : ""}`}
              onClick={() => setActive(on ? "all" : f.id)}
              aria-pressed={on}
            >
              <span className="sf-pf-family-img">
                {img
                  ? <img src={img} alt="" />
                  : <span className="sf-pf-family-ph"><HugeiconsIcon icon={PerfumeIcon} size={34} /></span>}
              </span>
              <span className="sf-pf-family-cb">
                <span className="sf-pf-family-name sf-d">{f.label}</span>
                <span className="sf-pf-family-count">
                  {f.count} {f.count === 1 ? "scent" : "scents"}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function PerfumeCard({
  p,
  store,
  compact = false,
}: {
  p: StorefrontProduct;
  store: SectionProps["store"];
  compact?: boolean;
}) {
  const action = useCardAction();
  const act = action(p, { cart: "Add to bag", soldOut: "Sold out", digital: "Buy & download" });
  const trigger = useQuickViewTrigger(p);

  return (
    <article className="sf-pf-card sf-card-tap" {...trigger}>
      <div className="sf-pf-card-i">
        <ProductMedia
          product={p}
          placeholder={<span className="sf-pf-noimg"><HugeiconsIcon icon={PerfumeIcon} size={30} /></span>}
        />
        {p.is_on_sale && <span className="sf-pf-sale">Deal</span>}
        <PinSaveButton product={p} store={store} />
      </div>
      <div className="sf-pf-card-cb">
        {p.category && <span className="sf-pf-cat">{p.category.name}</span>}
        <h3>{p.name}</h3>
        <StockNote p={p} />
        <div className="sf-pf-card-foot">
          <span className="sf-pf-price">{formatPrice(store, p.base_price)}</span>
          {act.kind !== "none" && (
            <button className="sf-pf-add" disabled={act.disabled} onClick={act.run} aria-label={act.label} title={act.label}>
              {act.kind === "enquire"
                ? <HugeiconsIcon icon={Mail01Icon} size={13} />
                : <HugeiconsIcon icon={ShoppingBag03Icon} size={13} />}
              {compact ? "Add" : act.label}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function PerfumeRails({ s, store }: SectionProps) {
  const { products } = useStorefront();
  const all = products || [];

  const rails = useMemo(() => {
    if (all.length === 0) return [];
    const featured = all.filter(p => p.is_featured).slice(0, 8);
    const deals = all.filter(p => p.is_on_sale).slice(0, 8);
    return [
      { key: "new", title: "New In", items: all.slice(0, 8) },
      { key: "featured", title: "Featured", items: featured.length > 0 ? featured : all.slice(0, 8) },
      { key: "best", title: "Best Sellers", items: [...all].reverse().slice(0, 8) },
      { key: "deals", title: "Deals", items: deals.length > 0 ? deals : all.slice(0, 8) },
    ].filter(r => r.items.length > 0);
  }, [all]);

  if (!s.enabled) return null;
  const title = str(s.settings.title);

  return (
    <section className="sf-pf-rails">
      {title && <h2 className="sf-pf-rails-title sf-d">{title}</h2>}
      {rails.length === 0 ? (
        <EmptyCatalog />
      ) : (
        rails.map(rail => (
          <div key={rail.key} className="sf-pf-rail">
            <div className="sf-pf-rail-head">
              <h3 className="sf-d">{rail.title}</h3>
              <span className="sf-pf-rail-rule" aria-hidden="true" />
              <Link href="/shop" className="sf-pf-rail-link">View all</Link>
            </div>
            <div className="sf-pf-rail-track">
              {rail.items.map(p => (
                <PerfumeCard key={`${rail.key}-${p.id}`} p={p} store={store} compact />
              ))}
            </div>
          </div>
        ))
      )}
    </section>
  );
}

function PerfumeCatalog({ s, store }: SectionProps) {
  const { products } = useStorefront();
  const { active, setActive } = useFacet();
  const [sort, setSort] = useState<"featured" | "price-asc" | "price-desc">("featured");
  const all = products || [];
  const toShow = useMemo(() => {
    let list = applyFacet(all, active);
    if (sort !== "featured") {
      const price = (p: StorefrontProduct) => {
        const n = parseFloat(p.base_price);
        return Number.isFinite(n) ? n : 0;
      };
      list = [...list].sort((a, b) => (sort === "price-asc" ? price(a) - price(b) : price(b) - price(a)));
    }
    return list;
  }, [all, active, sort]);
  if (!s.enabled) return null;

  const raw = deriveFacets(all);
  const tabs = bool(s.settings.show_all, true) ? raw : raw.filter(f => f.id !== "all");
  const activeLabel = raw.find(f => f.id === active)?.label;

  return (
    <section className="sf-pf-collection">
      <div className="sf-pf-gh">
        <div>
          <span className="sf-pf-eyebrow">The collection</span>
          <h2 className="sf-d">{str(s.settings.title, "All fragrances")}</h2>
        </div>
        <div className="sf-pf-gh-meta">
          <span className="sf-pf-count">
            {toShow.length} {toShow.length === 1 ? "fragrance" : "fragrances"}
          </span>
          <select value={sort} onChange={e => setSort(e.target.value as typeof sort)} aria-label="Sort products">
            <option value="featured">Featured</option>
            <option value="price-asc">Price: Low–High</option>
            <option value="price-desc">Price: High–Low</option>
          </select>
        </div>
      </div>

      {tabs.length > 1 && (
        <div className="sf-pf-tabs" role="tablist" aria-label="Filter by fragrance family">
          {tabs.map(f => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={active === f.id}
              className={`sf-pf-tab${active === f.id ? " is-on" : ""}`}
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
        <div className="sf-pf-grid">
          {toShow.map(p => (
            <PerfumeCard key={p.id} p={p} store={store} />
          ))}
        </div>
      )}
    </section>
  );
}

function PerfumeAbout({ s, store }: SectionProps) {
  if (!s.enabled) return null;
  const image = str(s.settings.image);
  const wa = whatsappUrl(store.whatsapp, `Hello ${store.name}, I'd like help finding my signature scent.`);
  const email = mailtoUrl(store.email);

  return (
    <section className="sf-pf-about">
      <div className="sf-pf-about-i">
        <div className="sf-pf-about-media">
          {image
            ? <img src={image} alt="" />
            : <div className="sf-pf-about-ph" />}
        </div>
        <div className="sf-pf-about-copy">
          <span className="sf-pf-eyebrow">The maison</span>
          <h2 className="sf-d">{str(s.settings.title, "Composed with intention")}</h2>
          <p>
            {str(s.settings.content, "Each fragrance is built slowly around a clear idea, with generous concentrations and ingredients chosen to unfold over hours rather than minutes. Made to be worn, remembered and returned to.")}
          </p>
          <div className="sf-pf-about-actions">
            <Link href="/shop" className="sf-pf-hero-cta" style={{ background: "var(--sf-primary)", color: "#fff", borderColor: "var(--sf-primary)" }}>
              Explore the collection <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
            </Link>
            {wa && (
              <Link href={wa} className="sf-pf-hero-cta" style={{ background: "transparent", color: "var(--sf-text)", borderColor: "var(--sf-pf-line)" }}>
                Ask for a recommendation
              </Link>
            )}
            {email && (
              <a href={email} style={{ display: "inline-flex", alignItems: "center", fontSize: 12, fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--sf-primary)", textDecoration: "none" }}>
                Email the maison
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="sf-pf-notes">
        <div className="sf-pf-note">
          <strong>Top notes</strong>
          <span>First impressions — bright citrus, spice and dew that lift the moment you spray.</span>
        </div>
        <div className="sf-pf-note">
          <strong>Heart notes</strong>
          <span>The character — florals, resins and woods that unfold over the first hours.</span>
        </div>
        <div className="sf-pf-note">
          <strong>Base notes</strong>
          <span>The memory — warm amber, musk and vanilla that linger on skin and fabric.</span>
        </div>
      </div>
    </section>
  );
}

function PerfumePromo({ s }: SectionProps) {
  if (!s.enabled) return null;
  return (
    <section className="sf-pf-promo">
      <div className="sf-pf-promo-i">
        <div className="sf-pf-promo-copy">
          <h3 className="sf-d">{str(s.settings.title, "Find your signature")}</h3>
          <p>
            {str(s.settings.subtitle, "Layer a floral extrait with a warm woody base, or let one note speak on its own.")}
          </p>
        </div>
        <Link href={str(s.settings.button_url, "/shop")} className="sf-pf-promo-btn">
          {str(s.settings.button_text, "Explore the wardrobe")}
          <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
        </Link>
      </div>
    </section>
  );
}

const perfume: LayoutModule = {
  styles,
  navbar: PerfumeNavbar,
  footer: PerfumeFooter,
  sections: {
    hero: PerfumeHero,
    categories: PerfumeCategories,
    featured_products: PerfumeRails,
    catalog: PerfumeCatalog,
    about: PerfumeAbout,
    promo_banner: PerfumePromo,
  },
};

export default perfume;
