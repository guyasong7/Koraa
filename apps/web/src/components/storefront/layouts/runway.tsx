"use client";
/**
 * Runway — a luxury fashion campaign, inspired by dosclothing.co.
 *
 * Two-tier sticky cream chrome with a centred wordmark and dense uppercase
 * nav; a scrolling announcement marquee; a full-bleed campaign hero; product
 * rails with quick-add and read-only size chips; a dark Wanted Edit band;
 * editorial collection tiles; a philosophy block; a burgundy newsletter; and
 * a dark closing footer with an oversized inverse wordmark.
 */
import React, { useMemo, useState } from "react";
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
  initials,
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
import { toast } from "@/lib/toast";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  ArrowRight01Icon,
  ArrowUp01Icon,
  Call02Icon,
  Cancel01Icon,
  Mail01Icon,
  Menu01Icon,
  Search01Icon,
  UserIcon,
} from "@hugeicons/core-free-icons";
import { runwayStyles } from "./runwayStyles";

const FALLBACK_NAV = [
  { label: "Home", url: "/" },
  { label: "New Arrivals", url: "/shop" },
  { label: "Best Sellers", url: "/shop" },
  { label: "Zukis", url: "/shop" },
  { label: "Kimonos", url: "/shop" },
  { label: "Mesh Edit", url: "/shop" },
  { label: "Co-ord Sets", url: "/shop" },
  { label: "Kaftans", url: "/shop" },
  { label: "Dresses", url: "/shop" },
  { label: "Tank Tops", url: "/shop" },
  { label: "Tops", url: "/shop" },
  { label: "The Lovers Edit", url: "/shop" },
];

const FALLBACK_FOOTER_LINKS = [
  { label: "Contact Us", url: "#contact" },
  { label: "Shipping", url: "/shop" },
  { label: "Terms of Service", url: "/shop" },
  { label: "Refund and Return policy", url: "/shop" },
  { label: "About Us", url: "#about" },
  { label: "Size Chart", url: "/shop" },
];

type Sort = "featured" | "price-asc" | "price-desc";

function sortProducts(products: StorefrontProduct[], sort: Sort): StorefrontProduct[] {
  if (sort === "featured") return products;
  const price = (p: StorefrontProduct) => {
    const n = Number.parseFloat(String(p.base_price));
    return Number.isFinite(n) ? n : 0;
  };
  return [...products].sort((a, b) =>
    sort === "price-asc" ? price(a) - price(b) : price(b) - price(a),
  );
}

function RunwayNavbar({ store, cfg }: NavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const links = linkList(cfg?.navigation?.links, FALLBACK_NAV);

  return (
    <header className="sf-rw-head">
      <div className="sf-rw-head-top">
        <form action="/shop" method="GET" className="sf-rw-search" role="search">
          <HugeiconsIcon icon={Search01Icon} size={14} className="sf-rw-search-ic" />
          <input name="q" placeholder="Search the collection" aria-label="Search products" />
        </form>

        <button
          type="button"
          className="sf-rw-icon-btn sf-rw-menu-btn"
          onClick={() => setMenuOpen(open => !open)}
          aria-expanded={menuOpen}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
        >
          {menuOpen
            ? <HugeiconsIcon icon={Cancel01Icon} size={20} />
            : <HugeiconsIcon icon={Menu01Icon} size={20} />}
        </button>

        <a href="/" className="sf-rw-brand" aria-label={`${store.name} home`}>
          {store.logo
            ? <img src={store.logo} alt={store.name} />
            : <span>{store.name}</span>}
        </a>

        <div className="sf-rw-head-actions">
          <a href="/account" className="sf-rw-icon-btn" aria-label="Your account" title="Account">
            <HugeiconsIcon icon={UserIcon} size={19} />
          </a>
          <CartButton
            className="sf-rw-icon-btn"
            badgeClassName="sf-rw-badge"
            size={19}
            label="Open cart"
          />
        </div>
      </div>

      <nav className="sf-rw-nav" aria-label="Primary">
        <div className="sf-rw-nav-links">
          {links.map((l, i) => (
            <a key={`${l.url}-${i}`} href={l.url} className="sf-rw-nav-link">{l.label}</a>
          ))}
        </div>
      </nav>

      {menuOpen && (
        <div className="sf-rw-mobile-nav">
          <form action="/shop" method="GET" className="sf-rw-mobile-search" role="search">
            <HugeiconsIcon icon={Search01Icon} size={14} className="sf-rw-search-ic" />
            <input name="q" placeholder="Search the collection" aria-label="Search products" />
          </form>
          <div className="sf-rw-mobile-links">
            {links.map((l, i) => (
              <a key={`${l.url}-${i}`} href={l.url} onClick={() => setMenuOpen(false)}>
                {l.label}
              </a>
            ))}
            <a href="/account" onClick={() => setMenuOpen(false)}>Account &amp; orders</a>
          </div>
        </div>
      )}
    </header>
  );
}

function RunwayAnnouncement({ s }: SectionProps) {
  if (!s.enabled) return null;
  const text = str(s.settings.text, "New season arrivals — discover the collection.");
  const bg = str(s.settings.bg_color, "var(--sf-primary)");
  const color = str(s.settings.text_color, "#f7f2ec");
  const group = (hidden: boolean) => (
    <div className="sf-rw-mq-group" aria-hidden={hidden || undefined}>
      {Array.from({ length: 4 }).map((_, i) => (
        <React.Fragment key={i}>
          <span className="sf-rw-mq-item">{text}</span>
          <span className="sf-rw-mq-sep" aria-hidden="true">✦</span>
        </React.Fragment>
      ))}
    </div>
  );

  return (
    <section
      className="sf-rw-ann"
      aria-label="Announcement"
      style={{ "--rw-mq-bg": bg, "--rw-mq-fg": color } as React.CSSProperties}
    >
      <div className="sf-rw-mq">
        <div className="sf-rw-mq-track">
          {group(false)}
          {group(true)}
        </div>
      </div>
    </section>
  );
}

function RunwayHero({ s, store }: SectionProps) {
  const show = useHeroSlides(s.settings);
  if (!s.enabled) return null;
  const cur = show.current;
  const animated = show.slides.length > 1;
  const enter = animated ? { "data-sf-slide-enter": "" } : {};

  return (
    <section
      className="sf-rw-hero"
      data-sf-transition={show.transition}
      {...show.pauseHandlers}
    >
      {cur.image
        ? (
          <img
            key={animated ? show.index : undefined}
            {...enter}
            src={cur.image}
            alt=""
            className="sf-rw-hero-img"
          />
        )
        : (
          <div
            key={animated ? show.index : undefined}
            {...enter}
            className="sf-rw-hero-ph"
            aria-hidden="true"
          />
        )}
      {cur.overlay !== false && <span className="sf-rw-hero-scrim" aria-hidden="true" />}
      <div className="sf-rw-hero-c">
        <div key={animated ? `copy-${show.index}` : undefined} {...enter}>
          <span className="sf-rw-hero-eyebrow">{store.name} · New season</span>
          <h1 className="sf-rw-hero-title">
            {cur.title || `Welcome to ${store.name}`}
          </h1>
          <p className="sf-rw-hero-sub">
            {cur.subtitle || store.tagline || "Sculptural silhouettes and heritage cloth, cut with intention."}
          </p>
          <a href={cur.button_url || "/shop"} className="sf-rw-hero-cta">
            {cur.button_text || "Shop the new arrivals"}
            <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
          </a>
        </div>
      </div>
      <HeroSlideshowControls show={show} />
    </section>
  );
}

function RunwayCard({
  p,
  store,
  dark = false,
}: {
  p: StorefrontProduct;
  store: SectionProps["store"];
  dark?: boolean;
}) {
  const action = useCardAction();
  const act = action(p, {
    cart: "Quick Add",
    soldOut: "Sold Out",
    digital: "Buy & Download",
    enquire: "Enquire",
  });
  const trigger = useQuickViewTrigger(p);
  const price = Number.parseFloat(String(p.base_price));
  const compare = p.compare_at_price
    ? Number.parseFloat(String(p.compare_at_price))
    : null;
  const showCompare =
    compare !== null && Number.isFinite(compare) && Number.isFinite(price) && compare > price;
  const sizes = (p.sizes ?? []).filter(Boolean).slice(0, 6);

  return (
    <article
      className={`sf-rw-card sf-card-tap${dark ? " sf-rw-card--dark" : ""}`}
      {...trigger}
    >
      <div className="sf-rw-card-i">
        <ProductMedia
          product={p}
          placeholder={<span className="sf-rw-noimg">No image</span>}
        />
        {p.is_on_sale && <span className="sf-rw-tag">Sale</span>}
        <PinSaveButton product={p} store={store} />
        {act.kind !== "none" && (
          <button
            type="button"
            className="sf-rw-add"
            disabled={act.disabled}
            onClick={act.run}
            aria-label={`${act.label}: ${p.name}`}
          >
            {act.label}
          </button>
        )}
      </div>
      <div className="sf-rw-card-cb">
        {p.category && <span className="sf-rw-cat">{p.category.name}</span>}
        <h3>{p.name}</h3>
        <div className="sf-rw-price-row">
          <span className="sf-rw-price">{formatPrice(store, p.base_price)}</span>
          {showCompare && (
            <span className="sf-rw-was">
              {formatPrice(store, p.compare_at_price!)}
            </span>
          )}
        </div>
        <StockNote p={p} />
        {sizes.length > 0 && (
          <div className="sf-rw-sizes" aria-label="Available sizes">
            {sizes.map((size, i) => (
              <span key={`${size}-${i}`} className="sf-rw-size">{size}</span>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

function RunwayFeatured({ s, store }: SectionProps) {
  const { products } = useStorefront();
  const all = products || [];
  if (!s.enabled) return null;

  const title = str(s.settings.title, "Shop the new arrivals");
  const arrivals = all.slice(0, 8);
  const onSale = all.filter(p => p.is_on_sale);
  const wantedPool = onSale.length >= 3 ? onSale : [...all].reverse();
  const wanted = wantedPool.slice(0, 3);
  const lovers = all.slice(8, 16);

  return (
    <>
      <section className="sf-rw-feat">
        <div className="sf-rw-sec-head sf-rw-sec-head--center">
          <div>
            <span className="sf-rw-eyebrow">Just in</span>
            <h2 className="sf-rw-sec-title">{title}</h2>
          </div>
        </div>
        {all.length === 0 ? (
          <EmptyCatalog />
        ) : (
          <div className="sf-rw-rail">
            {arrivals.map(p => (
              <RunwayCard key={p.id} p={p} store={store} />
            ))}
          </div>
        )}
      </section>

      {wanted.length > 0 && (
        <section className="sf-rw-wanted">
          <div className="sf-rw-wanted-i">
            <div className="sf-rw-sec-head">
              <div>
                <span className="sf-rw-eyebrow">Most coveted</span>
                <h2 className="sf-rw-sec-title">The Wanted Edit</h2>
              </div>
              <a href="/shop" className="sf-rw-sec-link">
                Shop best sellers
                <HugeiconsIcon icon={ArrowRight01Icon} size={13} />
              </a>
            </div>
            <div className="sf-rw-wanted-grid">
              {wanted.map(p => (
                <RunwayCard key={p.id} p={p} store={store} dark />
              ))}
            </div>
          </div>
        </section>
      )}

      {all.length > 8 && lovers.length > 0 && (
        <section className="sf-rw-feat sf-rw-lovers">
          <div className="sf-rw-sec-head">
            <div>
              <span className="sf-rw-eyebrow">Limited release</span>
              <h2 className="sf-rw-sec-title">The Lovers Edit</h2>
            </div>
            <a href="/shop" className="sf-rw-sec-link">
              View all
              <HugeiconsIcon icon={ArrowRight01Icon} size={13} />
            </a>
          </div>
          <div className="sf-rw-rail">
            {lovers.map(p => (
              <RunwayCard key={p.id} p={p} store={store} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function RunwayCategories({ s }: SectionProps) {
  const { products } = useStorefront();
  const { active, setActive } = useFacet();
  if (!s.enabled) return null;
  const all = products || [];
  const categories = deriveFacets(all).filter(f => f.id.startsWith("cat:"));
  if (categories.length === 0) return null;
  const showAll = bool(s.settings.show_all, true);

  const go = (id: string) => {
    setActive(id);
    if (typeof document !== "undefined") {
      document.getElementById("collections")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  };

  return (
    <section className="sf-rw-cats">
      <div className="sf-rw-cats-head">
        <span className="sf-rw-eyebrow">The collections</span>
        <h2 className="sf-rw-sec-title">
          {str(s.settings.title, "Find the perfect piece")}
        </h2>
      </div>
      <div className="sf-rw-cat-grid">
        {categories.map(f => {
          const image = applyFacet(all, f.id).find(p => p.image)?.image;
          const on = active === f.id;
          return (
            <button
              key={f.id}
              type="button"
              className={`sf-rw-tile${on ? " is-on" : ""}`}
              onClick={() => go(f.id)}
              aria-pressed={on}
            >
              {image
                ? <img className="sf-rw-tile-img" src={image} alt="" />
                : (
                  <span className="sf-rw-tile-ph" aria-hidden="true">
                    {f.label.slice(0, 1).toUpperCase()}
                  </span>
                )}
              <span className="sf-rw-tile-scrim" aria-hidden="true" />
              <span className="sf-rw-tile-copy">
                <span className="sf-rw-tile-name">{f.label}</span>
                <span className="sf-rw-tile-meta">
                  {f.count} {f.count === 1 ? "piece" : "pieces"}
                </span>
              </span>
            </button>
          );
        })}
        {showAll && (
          <button
            type="button"
            className={`sf-rw-tile sf-rw-tile--view${active === "all" ? " is-on" : ""}`}
            onClick={() => go("all")}
            aria-pressed={active === "all"}
          >
            <span className="sf-rw-tile-copy">
              <span className="sf-rw-tile-meta">Explore the full collection</span>
              <span className="sf-rw-tile-view-foot">
                <span className="sf-rw-tile-name">View all</span>
                <span className="sf-rw-tile-arrow">
                  <HugeiconsIcon icon={ArrowRight01Icon} size={17} />
                </span>
              </span>
            </span>
          </button>
        )}
      </div>
    </section>
  );
}

function RunwayCatalog({ s, store }: SectionProps) {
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
  const tabs = bool(s.settings.show_all, true)
    ? facets
    : facets.filter(f => f.id !== "all");
  const activeLabel = facets.find(f => f.id === active)?.label;

  return (
    <section id="collections" className="sf-rw-catalog">
      <div className="sf-rw-catalog-head">
        <span className="sf-rw-eyebrow">The collection</span>
        <h2 className="sf-rw-sec-title">
          {str(s.settings.title, "The full collection")}
        </h2>
      </div>

      <div className="sf-rw-cat-bar">
        {tabs.length > 1 && (
          <div className="sf-rw-tabs" role="tablist" aria-label="Filter products">
            {tabs.map(f => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active === f.id}
                className={`sf-rw-tab${active === f.id ? " is-on" : ""}`}
                onClick={() => setActive(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
        <div className="sf-rw-cat-meta">
          <span className="sf-rw-count">
            {toShow.length} {toShow.length === 1 ? "piece" : "pieces"}
          </span>
          <select
            className="sf-rw-sort"
            value={sort}
            onChange={e => setSort(e.target.value as Sort)}
            aria-label="Sort products"
          >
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
          <div className="sf-rw-empty sf-none">
            <p>Nothing in {activeLabel} right now.</p>
            <button className="sf-none-btn" onClick={() => setActive("all")}>
              Show everything
            </button>
          </div>
        )
      ) : (
        <div className="sf-rw-grid">
          {toShow.map(p => (
            <RunwayCard key={p.id} p={p} store={store} />
          ))}
        </div>
      )}
    </section>
  );
}

function RunwayAbout({ s, store }: SectionProps) {
  const [expanded, setExpanded] = useState(false);
  if (!s.enabled) return null;
  const image = str(s.settings.image);
  const content = str(
    s.settings.content,
    "We blend the sculptural with the soulful, drawing on heritage textiles and modern silhouettes to make pieces that feel like a second skin.",
  );

  return (
    <section id="about" className="sf-rw-about">
      <div className="sf-rw-about-i">
        <div className="sf-rw-about-media">
          {image
            ? <img src={image} alt="" />
            : (
              <div className="sf-rw-about-ph">
                <span className="sf-rw-about-mono">{initials(store.name)}</span>
                <span className="sf-rw-about-mono-sub">{store.name}</span>
              </div>
            )}
        </div>
        <div className="sf-rw-about-copy">
          <span className="sf-rw-eyebrow">The house</span>
          <h2>{str(s.settings.title, "Our philosophy")}</h2>
          <p className={`sf-rw-about-text${expanded ? "" : " is-clamped"}`}>
            {content}
          </p>
          <button
            type="button"
            className="sf-rw-readmore"
            onClick={() => setExpanded(v => !v)}
            aria-expanded={expanded}
          >
            {expanded ? "Read Less" : "Read More"}
            <HugeiconsIcon
              icon={expanded ? ArrowUp01Icon : ArrowDown01Icon}
              size={13}
            />
          </button>
        </div>
      </div>
    </section>
  );
}

function RunwayPromo({ s }: SectionProps) {
  if (!s.enabled) return null;
  const image = str(s.settings.image);

  return (
    <section className="sf-rw-promo">
      <div className="sf-rw-promo-i">
        {image
          ? <img className="sf-rw-promo-img" src={image} alt="" />
          : <div className="sf-rw-promo-ph" aria-hidden="true" />}
        <span className="sf-rw-promo-ov" aria-hidden="true" />
        <div className="sf-rw-promo-copy">
          <span className="sf-rw-eyebrow">The campaign</span>
          <h3>{str(s.settings.title, "The Lovers Edit")}</h3>
          <p>
            {str(
              s.settings.subtitle,
              "Considered pieces for slow mornings and long evenings. Limited runs, made to be kept.",
            )}
          </p>
          <a
            href={str(s.settings.button_url, "/shop")}
            className="sf-rw-promo-btn"
          >
            {str(s.settings.button_text, "Explore the edit")}
            <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
          </a>
        </div>
      </div>
    </section>
  );
}

function RunwayNewsletter({ s, store }: SectionProps) {
  if (!s.enabled) return null;

  const handleSubscribe = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const email = (form.elements.namedItem("email") as HTMLInputElement | null)?.value;
    if (!email) return;
    toast.success("Thanks for subscribing!");
    form.reset();
  };

  return (
    <section className="sf-rw-news">
      <div className="sf-rw-news-i">
        <div>
          <span className="sf-rw-eyebrow">The list</span>
          <h2>{str(s.settings.title, "Sign up for our newsletter")}</h2>
          <p>
            {str(
              s.settings.subtitle,
              "First access to new arrivals, private edits and studio stories — straight to your inbox.",
            )}
          </p>
        </div>
        <div>
          <form className="sf-rw-news-form" onSubmit={handleSubscribe}>
            <input
              type="email"
              name="email"
              required
              placeholder={str(s.settings.placeholder, "Email address")}
              aria-label="Email address"
            />
            <button type="submit">
              {str(s.settings.button_text, "Subscribe")}
              <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
            </button>
          </form>
          <p className="sf-rw-news-note">
            New arrivals, private edits and studio stories from {store.name}.
          </p>
        </div>
      </div>
    </section>
  );
}

function RunwayFooter({ settings, store }: FooterProps) {
  const siteSettings = useSiteSettings();
  const links = linkList(settings.links, FALLBACK_FOOTER_LINKS);
  const wa = whatsappUrl(store.whatsapp);
  const phone = telUrl(store.phone);
  const email = mailtoUrl(store.email);
  const extraLinks = wa ? [{ key: "whatsapp", label: "WhatsApp", href: wa }] : [];
  const hasSocial = Boolean(
    store.instagram ||
    store.facebook ||
    siteSettings.social_x ||
    siteSettings.social_tiktok ||
    siteSettings.social_youtube ||
    siteSettings.social_pinterest ||
    siteSettings.social_linkedin ||
    wa,
  );

  return (
    <footer id="contact" className="sf-rw-foot">
      <div className="sf-rw-foot-i">
        <div className="sf-rw-foot-brand">
          <p className="sf-rw-foot-logo">{store.name}</p>
          <p className="sf-rw-foot-tag">
            {str(
              settings.tagline,
              store.tagline || "Sculptural silhouettes and heritage cloth, cut with intention.",
            )}
          </p>
        </div>

        <div className="sf-rw-foot-col">
          <h2>Information</h2>
          <ul>
            {links.map((l, i) => (
              <li key={`${l.url}-${i}`}><a href={l.url}>{l.label}</a></li>
            ))}
            <li><a href="/account">Account &amp; orders</a></li>
          </ul>
        </div>

        <div className="sf-rw-foot-col sf-rw-foot-contact">
          <h2>Contact us</h2>
          <ul>
            {phone && (
              <li>
                <a href={phone}>
                  <HugeiconsIcon icon={Call02Icon} size={13} />
                  {store.phone}
                </a>
              </li>
            )}
            {email && (
              <li>
                <a href={email}>
                  <HugeiconsIcon icon={Mail01Icon} size={13} />
                  {store.email}
                </a>
              </li>
            )}
            {wa && (
              <li>
                <a href={wa} target="_blank" rel="noopener noreferrer">
                  <HugeiconsIcon icon={Call02Icon} size={13} />
                  WhatsApp
                </a>
              </li>
            )}
            {!phone && !email && !wa && (
              <li><p>Message us on WhatsApp for orders and styling advice.</p></li>
            )}
          </ul>
        </div>

        <div className="sf-rw-foot-col">
          <h2>Follow</h2>
          <SocialLinks
            store={store}
            settings={siteSettings}
            className="sf-rw-social"
            extraLinks={extraLinks}
          />
          {!hasSocial && (
            <p>Follow our journey for new arrivals and studio stories.</p>
          )}
        </div>
      </div>

      <div className="sf-rw-foot-bottom">
        <span>© {new Date().getFullYear()} {store.name}. All rights reserved.</span>
        <span>Secure checkout · Nationwide delivery</span>
      </div>

      <div className="sf-rw-wordmark" aria-hidden="true">{store.name}</div>
    </footer>
  );
}

const runway: LayoutModule = {
  styles: runwayStyles,
  navbar: RunwayNavbar,
  footer: RunwayFooter,
  sections: {
    announcement_bar: RunwayAnnouncement,
    hero: RunwayHero,
    featured_products: RunwayFeatured,
    categories: RunwayCategories,
    catalog: RunwayCatalog,
    about: RunwayAbout,
    promo_banner: RunwayPromo,
    newsletter: RunwayNewsletter,
  },
};

export default runway;
