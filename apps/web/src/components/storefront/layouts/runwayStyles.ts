/**
 * Scoped styles for the Runway layout.
 *
 * Kept beside the layout rather than in the global renderer stylesheet so a
 * storefront on another layout never downloads them. Every selector is scoped
 * to `.sf-l-runway`, including the shared dialog, cart and `/shop` views that
 * render inside the same root.
 */
export const runwayStyles = `
.sf-l-runway {
  --rw-cream: #f7f2ec;
  --rw-cream-dim: rgba(247, 242, 236, .68);
  --rw-dark: color-mix(in srgb, var(--sf-primary) 20%, #12080c);
  --rw-line: color-mix(in srgb, var(--sf-text) 12%, transparent);
  --rw-dark-line: rgba(247, 242, 236, .16);
  --rw-soft: color-mix(in srgb, var(--sf-secondary) 56%, var(--sf-bg));
  background: var(--sf-bg);
  color: var(--sf-text);
}
.sf-l-runway .sf-rw-serif { font-family: var(--sf-heading-font, Newsreader), Georgia, serif; font-weight: 400; letter-spacing: -.02em; }
.sf-l-runway .sf-rw-eyebrow { display: block; font-size: 10.5px; font-weight: 600; letter-spacing: .24em; text-transform: uppercase; opacity: .56; margin-bottom: 13px; }
.sf-l-runway .sf-rw-icon-btn { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; border: none; background: transparent; color: var(--sf-text); cursor: pointer; text-decoration: none; transition: background .15s, color .15s; }
.sf-l-runway .sf-rw-icon-btn:hover { background: color-mix(in srgb, var(--sf-text) 6%, transparent); }

/* ── Marquee announcement ─────────────────────────────────────────────── */
.sf-l-runway .sf-rw-ann { overflow: hidden; background: var(--rw-mq-bg, var(--sf-primary)); color: var(--rw-mq-fg, var(--rw-cream)); }
.sf-l-runway .sf-rw-mq { display: flex; overflow: hidden; }
.sf-l-runway .sf-rw-mq-track { display: flex; width: max-content; animation: sf-rw-marquee 42s linear infinite; }
.sf-l-runway .sf-rw-mq:hover .sf-rw-mq-track { animation-play-state: paused; }
.sf-l-runway .sf-rw-mq-group { display: flex; align-items: center; flex-shrink: 0; }
.sf-l-runway .sf-rw-mq-item { padding: 10px 0; font-size: 11px; font-weight: 500; letter-spacing: .17em; text-transform: uppercase; white-space: nowrap; }
.sf-l-runway .sf-rw-mq-sep { padding: 0 28px; font-size: 9px; opacity: .72; }
@keyframes sf-rw-marquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }
@media (prefers-reduced-motion: reduce) {
  .sf-l-runway .sf-rw-mq-track { animation: none; }
  .sf-l-runway .sf-rw-mq-group[aria-hidden="true"] { display: none; }
}

/* ── Two-tier campaign chrome ─────────────────────────────────────────── */
.sf-l-runway .sf-rw-head { position: sticky; top: 0; z-index: 120; background: color-mix(in srgb, var(--sf-bg) 96%, transparent); backdrop-filter: blur(14px); border-bottom: 1px solid var(--rw-line); }
.sf-l-runway .sf-rw-head-top { max-width: 1480px; margin: 0 auto; padding: 0 32px; height: 80px; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 20px; }
.sf-l-runway .sf-rw-search { position: relative; max-width: 240px; width: 100%; }
.sf-l-runway .sf-rw-search input { width: 100%; padding: 9px 10px 9px 31px; border: none; border-bottom: 1px solid var(--rw-line); background: transparent; color: var(--sf-text); font-family: inherit; font-size: 12px; outline: none; transition: border-color .15s; }
.sf-l-runway .sf-rw-search input::placeholder { color: color-mix(in srgb, var(--sf-text) 44%, transparent); letter-spacing: .04em; }
.sf-l-runway .sf-rw-search input:focus { border-bottom-color: var(--sf-primary); }
.sf-l-runway .sf-rw-search-ic { position: absolute; left: 2px; top: 50%; transform: translateY(-50%); opacity: .58; pointer-events: none; }
.sf-l-runway .sf-rw-brand { display: inline-flex; align-items: center; justify-content: center; justify-self: center; color: var(--sf-text); text-decoration: none; }
.sf-l-runway .sf-rw-brand img { display: block; height: 40px; max-width: 180px; object-fit: contain; }
.sf-l-runway .sf-rw-brand span { font-family: var(--sf-heading-font, Newsreader), Georgia, serif; font-size: clamp(24px, 2.4vw, 34px); font-weight: 500; letter-spacing: .1em; text-transform: uppercase; white-space: nowrap; line-height: 1; }
.sf-l-runway .sf-rw-head-actions { display: flex; align-items: center; justify-content: flex-end; gap: 2px; }
.sf-l-runway .sf-rw-menu-btn { display: none; }
.sf-l-runway .sf-rw-badge { position: absolute; top: 5px; right: 4px; min-width: 15px; height: 15px; padding: 0 4px; background: var(--sf-primary); color: var(--rw-cream); font-size: 9px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
.sf-l-runway .sf-rw-nav { border-top: 1px solid var(--rw-line); }
.sf-l-runway .sf-rw-nav-links { max-width: 1480px; margin: 0 auto; padding: 0 32px; height: 42px; display: flex; align-items: center; justify-content: center; gap: clamp(14px, 1.8vw, 28px); overflow-x: auto; scrollbar-width: none; -ms-overflow-style: none; }
.sf-l-runway .sf-rw-nav-links::-webkit-scrollbar { display: none; }
.sf-l-runway .sf-rw-nav-link { position: relative; flex-shrink: 0; padding: 5px 0; color: var(--sf-text); text-decoration: none; font-size: 10.5px; font-weight: 500; letter-spacing: .15em; text-transform: uppercase; opacity: .78; white-space: nowrap; transition: opacity .15s, color .15s; }
.sf-l-runway .sf-rw-nav-link::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 1px; background: var(--sf-text); transform: scaleX(0); transform-origin: left; transition: transform .2s ease; }
.sf-l-runway .sf-rw-nav-link:hover { opacity: 1; color: var(--sf-primary); }
.sf-l-runway .sf-rw-nav-link:hover::after { transform: scaleX(1); background: var(--sf-primary); }
.sf-l-runway .sf-rw-mobile-nav { display: none; }

/* ── Full-bleed campaign hero ─────────────────────────────────────────── */
.sf-l-runway .sf-rw-hero { position: relative; min-height: clamp(560px, 86vh, 820px); display: flex; align-items: center; overflow: hidden; background: var(--sf-primary); }
.sf-l-runway .sf-rw-hero-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sf-l-runway .sf-rw-hero-ph { position: absolute; inset: 0; background: linear-gradient(140deg, var(--sf-primary) 0%, var(--sf-accent) 52%, #1b0b10 100%); }
.sf-l-runway .sf-rw-hero-scrim { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(14, 6, 9, .26) 0%, rgba(14, 6, 9, .34) 38%, rgba(14, 6, 9, .62) 100%); }
.sf-l-runway .sf-rw-hero-c { position: relative; z-index: 1; width: 100%; max-width: 1060px; margin: 0 auto; padding: 128px 28px 122px; text-align: center; color: #fff; }
.sf-l-runway .sf-rw-hero-eyebrow { display: inline-block; margin-bottom: 20px; font-size: 10.5px; font-weight: 600; letter-spacing: .3em; text-transform: uppercase; color: rgba(255, 255, 255, .82); }
.sf-l-runway .sf-rw-hero-title { font-family: var(--sf-heading-font, Newsreader), Georgia, serif; font-size: clamp(46px, 6.8vw, 96px); font-weight: 400; line-height: .98; letter-spacing: -.025em; text-wrap: balance; text-shadow: 0 2px 30px rgba(0, 0, 0, .18); }
.sf-l-runway .sf-rw-hero-sub { max-width: 60ch; margin: 24px auto 34px; font-size: 15.5px; line-height: 1.78; color: rgba(255, 255, 255, .88); text-wrap: pretty; }
.sf-l-runway .sf-rw-hero-cta { display: inline-flex; align-items: center; justify-content: center; gap: 10px; padding: 15px 34px; border: 1px solid var(--rw-cream); background: var(--rw-cream); color: var(--sf-text); font-family: inherit; font-size: 11px; font-weight: 600; letter-spacing: .18em; text-transform: uppercase; text-decoration: none; transition: background .18s, color .18s, transform .18s; }
.sf-l-runway .sf-rw-hero-cta:hover { background: transparent; color: #fff; transform: translateY(-1px); }
.sf-l-runway .sf-rw-hero .sf-hs { bottom: 26px; }
.sf-l-runway .sf-rw-hero .sf-hs-arrow { border-radius: 0; background: rgba(247, 242, 236, .88); color: #1c1517; box-shadow: none; }
.sf-l-runway .sf-rw-hero .sf-hs-dots { border-radius: 0; background: rgba(18, 8, 12, .32); }

/* ── Section framing ──────────────────────────────────────────────────── */
.sf-l-runway .sf-rw-feat { max-width: 1480px; margin: 0 auto; padding: 82px 32px 10px; }
.sf-l-runway .sf-rw-sec-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; margin-bottom: 30px; }
.sf-l-runway .sf-rw-sec-head--center { flex-direction: column; align-items: center; text-align: center; }
.sf-l-runway .sf-rw-sec-title { font-family: var(--sf-heading-font, Newsreader), Georgia, serif; font-size: clamp(32px, 4vw, 54px); font-weight: 400; line-height: 1.02; letter-spacing: -.02em; }
.sf-l-runway .sf-rw-sec-link { display: inline-flex; align-items: center; gap: 7px; padding-bottom: 4px; border-bottom: 1px solid currentColor; color: var(--sf-text); text-decoration: none; font-size: 10.5px; font-weight: 600; letter-spacing: .16em; text-transform: uppercase; transition: color .15s; }
.sf-l-runway .sf-rw-sec-link:hover { color: var(--sf-primary); }
.sf-l-runway .sf-rw-sec-head--center .sf-rw-sec-link { margin-top: 4px; }

/* ── Product cards & rails ────────────────────────────────────────────── */
.sf-l-runway .sf-rw-rail { display: grid; grid-auto-flow: column; grid-auto-columns: calc((100% - 60px) / 4); gap: 20px; overflow-x: auto; padding-bottom: 14px; scroll-snap-type: x mandatory; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--sf-primary) 35%, transparent) transparent; }
.sf-l-runway .sf-rw-rail > * { scroll-snap-align: start; }
.sf-l-runway .sf-rw-rail::-webkit-scrollbar { height: 5px; }
.sf-l-runway .sf-rw-rail::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--sf-primary) 35%, transparent); }
.sf-l-runway .sf-rw-card { display: flex; flex-direction: column; min-width: 0; cursor: pointer; background: transparent; }
.sf-l-runway .sf-rw-card:focus-visible { outline: 1.5px solid var(--sf-primary); outline-offset: 4px; }
.sf-l-runway .sf-rw-card-i { position: relative; aspect-ratio: 3 / 4; overflow: hidden; background: var(--rw-soft); display: flex; align-items: center; justify-content: center; margin-bottom: 13px; }
.sf-l-runway .sf-rw-card-i img { width: 100%; height: 100%; object-fit: var(--sf-img-fit, cover); transition: transform .65s cubic-bezier(.2, .8, .2, 1); }
.sf-l-runway .sf-rw-card:hover .sf-rw-card-i img { transform: scale(1.035); }
.sf-l-runway .sf-rw-noimg { display: inline-flex; flex-direction: column; align-items: center; gap: 8px; color: color-mix(in srgb, var(--sf-text) 42%, transparent); font-size: 9.5px; letter-spacing: .18em; text-transform: uppercase; }
.sf-l-runway .sf-rw-tag { position: absolute; top: 10px; left: 10px; z-index: 2; padding: 4px 8px; background: var(--rw-cream); color: var(--sf-text); font-size: 9px; font-weight: 600; letter-spacing: .12em; text-transform: uppercase; }
.sf-l-runway .sf-rw-add { position: absolute; left: 10px; right: 10px; bottom: 10px; z-index: 2; display: inline-flex; align-items: center; justify-content: center; gap: 7px; padding: 11px 12px; border: 1px solid var(--rw-cream); background: color-mix(in srgb, var(--rw-cream) 94%, transparent); color: var(--sf-text); backdrop-filter: blur(6px); font-family: inherit; font-size: 10px; font-weight: 600; letter-spacing: .16em; text-transform: uppercase; cursor: pointer; opacity: 0; transform: translateY(6px); transition: opacity .22s ease, transform .22s ease, background .15s, color .15s; }
.sf-l-runway .sf-rw-card:hover .sf-rw-add, .sf-l-runway .sf-rw-card:focus-within .sf-rw-add { opacity: 1; transform: none; }
.sf-l-runway .sf-rw-add:hover:not(:disabled) { background: var(--sf-primary); border-color: var(--sf-primary); color: var(--rw-cream); }
.sf-l-runway .sf-rw-add:disabled { cursor: default; opacity: .74; }
.sf-l-runway .sf-rw-card-cb { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1; }
.sf-l-runway .sf-rw-cat { font-size: 9.5px; font-weight: 500; letter-spacing: .16em; text-transform: uppercase; opacity: .46; }
.sf-l-runway .sf-rw-card h3 { margin: 0; font-family: inherit; font-size: 11.5px; font-weight: 500; line-height: 1.5; letter-spacing: .07em; text-transform: uppercase; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sf-l-runway .sf-rw-price-row { display: flex; align-items: baseline; gap: 7px; flex-wrap: wrap; padding-top: 2px; }
.sf-l-runway .sf-rw-price { font-size: 12.5px; font-weight: 500; letter-spacing: .02em; }
.sf-l-runway .sf-rw-was { font-size: 11px; opacity: .45; text-decoration: line-through; }
.sf-l-runway .sf-rw-sizes { display: flex; flex-wrap: wrap; gap: 4px; padding-top: 4px; }
.sf-l-runway .sf-rw-size { display: inline-flex; align-items: center; justify-content: center; min-width: 24px; padding: 2px 5px; border: 1px solid var(--rw-line); color: color-mix(in srgb, var(--sf-text) 72%, transparent); font-size: 9px; font-weight: 500; line-height: 1.4; letter-spacing: .05em; text-transform: uppercase; }

/* Dark edit band inside the featured section */
.sf-l-runway .sf-rw-wanted { padding: 68px 32px 76px; background: var(--rw-dark); color: var(--rw-cream); }
.sf-l-runway .sf-rw-wanted-i { max-width: 1416px; margin: 0 auto; }
.sf-l-runway .sf-rw-wanted .sf-rw-sec-head { margin-bottom: 30px; }
.sf-l-runway .sf-rw-wanted .sf-rw-eyebrow { opacity: .58; }
.sf-l-runway .sf-rw-wanted .sf-rw-sec-link { color: var(--rw-cream); }
.sf-l-runway .sf-rw-wanted .sf-rw-sec-link:hover { color: #fff; opacity: .8; }
.sf-l-runway .sf-rw-wanted-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px; }
.sf-l-runway .sf-rw-card--dark .sf-rw-card-i { background: rgba(247, 242, 236, .08); }
.sf-l-runway .sf-rw-card--dark .sf-rw-cat { opacity: .56; }
.sf-l-runway .sf-rw-card--dark .sf-rw-size { border-color: rgba(247, 242, 236, .25); color: rgba(247, 242, 236, .76); }
.sf-l-runway .sf-rw-card--dark .sf-rw-tag { background: var(--rw-cream); color: var(--rw-dark); }
.sf-l-runway .sf-rw-card--dark .sf-rw-add { background: var(--rw-cream); color: var(--rw-dark); border-color: var(--rw-cream); }
.sf-l-runway .sf-rw-card--dark .sf-rw-add:hover:not(:disabled) { background: transparent; color: var(--rw-cream); }
.sf-l-runway .sf-rw-card--dark .sf-rw-noimg { color: rgba(247, 242, 236, .46); }

/* Second rail — only rendered past eight products */
.sf-l-runway .sf-rw-lovers { margin-top: 64px; padding-top: 50px; border-top: 1px solid var(--rw-line); }

/* ── Collection tiles ─────────────────────────────────────────────────── */
.sf-l-runway .sf-rw-cats { max-width: 1480px; margin: 0 auto; padding: 84px 32px 28px; }
.sf-l-runway .sf-rw-cats-head { text-align: center; margin-bottom: 34px; }
.sf-l-runway .sf-rw-cat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 14px; }
.sf-l-runway .sf-rw-tile { position: relative; display: block; width: 100%; aspect-ratio: 3 / 4; padding: 0; border: none; overflow: hidden; background: var(--sf-accent); color: var(--rw-cream); font-family: inherit; text-align: left; cursor: pointer; }
.sf-l-runway .sf-rw-tile-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: transform .7s cubic-bezier(.2, .8, .2, 1); }
.sf-l-runway .sf-rw-tile:hover .sf-rw-tile-img { transform: scale(1.045); }
.sf-l-runway .sf-rw-tile-ph { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: linear-gradient(150deg, var(--sf-primary), var(--sf-accent) 60%, #1d0b11); font-family: var(--sf-heading-font, Newsreader), Georgia, serif; font-size: clamp(52px, 6vw, 94px); opacity: .82; }
.sf-l-runway .sf-rw-tile-scrim { position: absolute; inset: 0; background: linear-gradient(to top, rgba(15, 6, 10, .74) 0%, rgba(15, 6, 10, .14) 52%, transparent 78%); }
.sf-l-runway .sf-rw-tile-copy { position: absolute; left: 18px; right: 18px; bottom: 18px; z-index: 1; display: flex; flex-direction: column; gap: 4px; }
.sf-l-runway .sf-rw-tile-name { font-family: var(--sf-heading-font, Newsreader), Georgia, serif; font-size: clamp(21px, 2vw, 29px); line-height: 1.08; letter-spacing: -.01em; text-transform: none; }
.sf-l-runway .sf-rw-tile-meta { font-size: 9.5px; font-weight: 500; letter-spacing: .16em; text-transform: uppercase; color: rgba(247, 242, 236, .74); }
.sf-l-runway .sf-rw-tile--view { background: linear-gradient(155deg, color-mix(in srgb, var(--sf-primary) 88%, #000), var(--sf-primary) 58%, var(--sf-accent)); }
.sf-l-runway .sf-rw-tile--view .sf-rw-tile-copy { top: 20px; bottom: 20px; left: 20px; right: 20px; justify-content: space-between; }
.sf-l-runway .sf-rw-tile--view .sf-rw-tile-name { font-size: clamp(25px, 2.6vw, 38px); }
.sf-l-runway .sf-rw-tile-view-foot { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; }
.sf-l-runway .sf-rw-tile-arrow { display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; flex-shrink: 0; border: 1px solid rgba(247, 242, 236, .55); transition: background .15s, color .15s, border-color .15s; }
.sf-l-runway .sf-rw-tile--view:hover .sf-rw-tile-arrow { background: var(--rw-cream); color: var(--sf-text); border-color: var(--rw-cream); }
.sf-l-runway .sf-rw-tile.is-on { outline: 2px solid var(--rw-cream); outline-offset: -8px; }

/* ── Filterable catalogue ─────────────────────────────────────────────── */
.sf-l-runway .sf-rw-catalog { max-width: 1480px; margin: 0 auto; padding: 78px 32px 100px; scroll-margin-top: 132px; }
.sf-l-runway .sf-rw-catalog-head { text-align: center; margin-bottom: 26px; }
.sf-l-runway .sf-rw-cat-bar { display: flex; align-items: center; justify-content: space-between; gap: 20px; flex-wrap: wrap; margin-bottom: 34px; padding-bottom: 12px; border-bottom: 1px solid var(--rw-line); }
.sf-l-runway .sf-rw-tabs { display: flex; align-items: center; gap: 22px; flex-wrap: wrap; flex: 1; }
.sf-l-runway .sf-rw-tab { padding: 0 0 10px; margin-bottom: -13px; border: none; border-bottom: 1.5px solid transparent; background: transparent; color: var(--sf-text); font-family: inherit; font-size: 10.5px; font-weight: 500; letter-spacing: .15em; text-transform: uppercase; cursor: pointer; opacity: .56; transition: opacity .15s, color .15s, border-color .15s; }
.sf-l-runway .sf-rw-tab:hover { opacity: 1; }
.sf-l-runway .sf-rw-tab.is-on { opacity: 1; color: var(--sf-primary); border-bottom-color: var(--sf-primary); }
.sf-l-runway .sf-rw-cat-meta { display: flex; align-items: center; gap: 16px; }
.sf-l-runway .sf-rw-count { font-size: 10px; font-weight: 500; letter-spacing: .12em; text-transform: uppercase; opacity: .52; white-space: nowrap; }
.sf-l-runway .sf-rw-sort { padding: 4px 0; border: none; border-bottom: 1px solid var(--rw-line); border-radius: 0; background: transparent; color: var(--sf-text); font-family: inherit; font-size: 10.5px; letter-spacing: .08em; text-transform: uppercase; cursor: pointer; outline: none; }
.sf-l-runway .sf-rw-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 42px 22px; }
.sf-l-runway .sf-rw-empty { padding: 36px 0 10px; text-align: center; }
.sf-l-runway .sf-rw-empty .sf-none-btn { border-radius: 0; text-transform: uppercase; letter-spacing: .14em; font-size: 11px; padding: 11px 20px; }

/* ── Philosophy ───────────────────────────────────────────────────────── */
.sf-l-runway .sf-rw-about { margin-top: 10px; padding: 94px 32px; background: var(--rw-soft); scroll-margin-top: 130px; }
.sf-l-runway .sf-rw-about-i { max-width: 1320px; margin: 0 auto; display: grid; grid-template-columns: minmax(0, .92fr) minmax(0, 1.08fr); gap: clamp(36px, 6vw, 82px); align-items: center; }
.sf-l-runway .sf-rw-about-media { position: relative; }
.sf-l-runway .sf-rw-about-media::before { content: ""; position: absolute; inset: 16px -16px -16px 16px; border: 1px solid color-mix(in srgb, var(--sf-primary) 32%, transparent); pointer-events: none; }
.sf-l-runway .sf-rw-about-media img, .sf-l-runway .sf-rw-about-ph { position: relative; width: 100%; aspect-ratio: 4 / 5; object-fit: cover; display: block; background: linear-gradient(150deg, var(--sf-primary), var(--sf-accent) 68%, #1b0b10); }
.sf-l-runway .sf-rw-about-ph { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; color: var(--rw-cream); }
.sf-l-runway .sf-rw-about-mono { font-family: var(--sf-heading-font, Newsreader), Georgia, serif; font-size: clamp(80px, 10vw, 150px); line-height: .85; opacity: .9; }
.sf-l-runway .sf-rw-about-mono-sub { font-size: 9.5px; letter-spacing: .28em; text-transform: uppercase; opacity: .62; }
.sf-l-runway .sf-rw-about-copy h2 { font-family: var(--sf-heading-font, Newsreader), Georgia, serif; font-size: clamp(36px, 4.6vw, 66px); font-weight: 400; line-height: 1; letter-spacing: -.025em; margin-bottom: 22px; text-wrap: balance; }
.sf-l-runway .sf-rw-about-text { max-width: 53ch; margin: 0 0 26px; font-size: 15px; line-height: 1.86; opacity: .74; white-space: pre-line; }
.sf-l-runway .sf-rw-about-text.is-clamped { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.sf-l-runway .sf-rw-readmore { display: inline-flex; align-items: center; gap: 7px; padding: 0 0 5px; border: none; border-bottom: 1px solid currentColor; background: transparent; color: var(--sf-text); font-family: inherit; font-size: 10.5px; font-weight: 600; letter-spacing: .17em; text-transform: uppercase; cursor: pointer; transition: color .15s; }
.sf-l-runway .sf-rw-readmore:hover { color: var(--sf-primary); }

/* ── Campaign band ────────────────────────────────────────────────────── */
.sf-l-runway .sf-rw-promo { max-width: 1480px; margin: 0 auto; padding: 22px 32px 88px; }
.sf-l-runway .sf-rw-promo-i { position: relative; min-height: clamp(380px, 44vw, 560px); overflow: hidden; display: flex; align-items: flex-end; background: var(--sf-accent); color: var(--rw-cream); }
.sf-l-runway .sf-rw-promo-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sf-l-runway .sf-rw-promo-ph { position: absolute; inset: 0; background: linear-gradient(125deg, #1b0b10 0%, var(--sf-primary) 46%, var(--sf-accent) 100%); }
.sf-l-runway .sf-rw-promo-ov { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(15, 6, 10, .72) 0%, rgba(15, 6, 10, .34) 54%, rgba(15, 6, 10, .05) 100%); }
.sf-l-runway .sf-rw-promo-copy { position: relative; z-index: 1; max-width: 620px; padding: clamp(30px, 5vw, 66px); }
.sf-l-runway .sf-rw-promo-copy .sf-rw-eyebrow { color: rgba(247, 242, 236, .72); opacity: 1; }
.sf-l-runway .sf-rw-promo h3 { font-family: var(--sf-heading-font, Newsreader), Georgia, serif; font-size: clamp(38px, 5vw, 72px); font-weight: 400; line-height: .98; letter-spacing: -.02em; margin-bottom: 16px; }
.sf-l-runway .sf-rw-promo p { max-width: 46ch; margin-bottom: 28px; font-size: 14.5px; line-height: 1.76; color: rgba(247, 242, 236, .84); }
.sf-l-runway .sf-rw-promo-btn { display: inline-flex; align-items: center; gap: 9px; padding: 13px 26px; border: 1px solid var(--rw-cream); background: transparent; color: var(--rw-cream); font-family: inherit; font-size: 10.5px; font-weight: 600; letter-spacing: .17em; text-transform: uppercase; text-decoration: none; transition: background .16s, color .16s; }
.sf-l-runway .sf-rw-promo-btn:hover { background: var(--rw-cream); color: var(--sf-text); }

/* ── Newsletter ───────────────────────────────────────────────────────── */
.sf-l-runway .sf-rw-news { background: var(--sf-primary); color: var(--rw-cream); padding: 76px 32px; }
.sf-l-runway .sf-rw-news-i { max-width: 1280px; margin: 0 auto; display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, .95fr); gap: clamp(30px, 6vw, 80px); align-items: center; }
.sf-l-runway .sf-rw-news .sf-rw-eyebrow { color: rgba(247, 242, 236, .64); opacity: 1; }
.sf-l-runway .sf-rw-news h2 { font-family: var(--sf-heading-font, Newsreader), Georgia, serif; font-size: clamp(34px, 4.2vw, 58px); font-weight: 400; line-height: 1.02; letter-spacing: -.02em; margin-bottom: 12px; }
.sf-l-runway .sf-rw-news p { max-width: 48ch; font-size: 14px; line-height: 1.75; color: rgba(247, 242, 236, .74); }
.sf-l-runway .sf-rw-news-form { display: flex; align-items: center; gap: 14px; border-bottom: 1px solid rgba(247, 242, 236, .42); transition: border-color .15s; }
.sf-l-runway .sf-rw-news-form:focus-within { border-bottom-color: var(--rw-cream); }
.sf-l-runway .sf-rw-news-form input { flex: 1; min-width: 0; padding: 13px 0; border: none; background: transparent; color: var(--rw-cream); font-family: inherit; font-size: 14px; outline: none; }
.sf-l-runway .sf-rw-news-form input::placeholder { color: rgba(247, 242, 236, .56); }
.sf-l-runway .sf-rw-news-form button { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; padding: 13px 0 13px 8px; border: none; background: transparent; color: var(--rw-cream); font-family: inherit; font-size: 10.5px; font-weight: 600; letter-spacing: .18em; text-transform: uppercase; cursor: pointer; transition: opacity .15s; }
.sf-l-runway .sf-rw-news-form button:hover { opacity: .72; }
.sf-l-runway .sf-rw-news-note { margin-top: 14px; font-size: 10px; letter-spacing: .08em; color: rgba(247, 242, 236, .48); }

/* ── Dark closing footer ──────────────────────────────────────────────── */
.sf-l-runway .sf-rw-foot { background: var(--rw-dark); color: var(--rw-cream); padding: 72px 32px 0; scroll-margin-top: 130px; }
.sf-l-runway .sf-rw-foot-i { max-width: 1480px; margin: 0 auto; display: grid; grid-template-columns: 1.45fr .85fr .95fr .85fr; gap: 44px; padding-bottom: 58px; }
.sf-l-runway .sf-rw-foot-brand { min-width: 0; }
.sf-l-runway .sf-rw-foot-logo { font-family: var(--sf-heading-font, Newsreader), Georgia, serif; font-size: 27px; font-weight: 500; letter-spacing: .08em; text-transform: uppercase; line-height: 1.05; margin-bottom: 13px; }
.sf-l-runway .sf-rw-foot-tag { max-width: 34ch; font-size: 13px; line-height: 1.74; color: rgba(247, 242, 236, .66); margin-bottom: 22px; }
.sf-l-runway .sf-rw-social { display: flex; flex-wrap: wrap; gap: 8px; }
.sf-l-runway .sf-rw-social a { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; border: 1px solid rgba(247, 242, 236, .22); color: var(--rw-cream); text-decoration: none; opacity: .82; transition: background .15s, color .15s, border-color .15s, opacity .15s; }
.sf-l-runway .sf-rw-social a:hover { background: var(--rw-cream); border-color: var(--rw-cream); color: var(--rw-dark); opacity: 1; }
.sf-l-runway .sf-rw-foot-col h2 { margin-bottom: 17px; font-family: inherit; font-size: 10px; font-weight: 600; letter-spacing: .21em; text-transform: uppercase; color: rgba(247, 242, 236, .48); }
.sf-l-runway .sf-rw-foot-col ul { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 10px; }
.sf-l-runway .sf-rw-foot-col a, .sf-l-runway .sf-rw-foot-col p { color: rgba(247, 242, 236, .78); font-size: 13px; line-height: 1.55; text-decoration: none; transition: color .15s, opacity .15s; }
.sf-l-runway .sf-rw-foot-col a:hover { color: #fff; }
.sf-l-runway .sf-rw-foot-contact a { display: inline-flex; align-items: flex-start; gap: 9px; }
.sf-l-runway .sf-rw-foot-contact svg { flex-shrink: 0; margin-top: 2px; opacity: .64; }
.sf-l-runway .sf-rw-foot-bottom { max-width: 1480px; margin: 0 auto; padding: 20px 0 22px; border-top: 1px solid var(--rw-dark-line); display: flex; align-items: center; justify-content: space-between; gap: 18px; flex-wrap: wrap; font-size: 10px; letter-spacing: .11em; text-transform: uppercase; color: rgba(247, 242, 236, .46); }
.sf-l-runway .sf-rw-wordmark { max-width: 1480px; margin: 0 auto; padding: 6px 0 14px; overflow: hidden; text-align: center; font-family: var(--sf-heading-font, Newsreader), Georgia, serif; font-size: clamp(68px, 16.4vw, 244px); font-weight: 400; line-height: .78; letter-spacing: -.045em; text-transform: uppercase; white-space: nowrap; color: rgba(247, 242, 236, .09); user-select: none; pointer-events: none; }
.sf-l-runway .sf-koraa { background: var(--rw-dark); border-top-color: var(--rw-dark-line); }
.sf-l-runway .sf-koraa a { color: rgba(247, 242, 236, .55); }
.sf-l-runway .sf-koraa a:hover { color: var(--rw-cream); }

/* ── Shared dialog & cart, restyled square and editorial ──────────────── */
.sf-l-runway .sf-pd { border-radius: 0; background: var(--sf-bg); box-shadow: 0 30px 80px rgba(10, 5, 7, .45); }
.sf-l-runway .sf-pd-x { border-radius: 0; background: var(--rw-cream); color: var(--sf-text); box-shadow: none; }
.sf-l-runway .sf-pd-media { padding: 18px 0 18px 18px; }
.sf-l-runway .sf-pd-main, .sf-l-runway .sf-pd-thumb { border-radius: 0; background: var(--rw-soft); }
.sf-l-runway .sf-pd-thumb-on { border-color: var(--sf-primary); }
.sf-l-runway .sf-pd-body { padding: 34px 32px 28px; }
.sf-l-runway .sf-pd-cat, .sf-l-runway .sf-pd-flag { border-radius: 0; letter-spacing: .12em; }
.sf-l-runway .sf-pd-name { font-family: var(--sf-heading-font, Newsreader), Georgia, serif; font-size: clamp(28px, 3vw, 36px); font-weight: 400; line-height: 1.08; letter-spacing: -.01em; }
.sf-l-runway .sf-pd-price { font-weight: 500; }
.sf-l-runway .sf-pd-desc { opacity: .72; }
.sf-l-runway .sf-pd-add { border-radius: 0; background: var(--sf-primary); color: var(--rw-cream); font-size: 11px; letter-spacing: .17em; text-transform: uppercase; padding: 16px; }
.sf-l-runway .sf-pd-back { letter-spacing: .06em; }
.sf-l-runway .sf-cart { background: var(--sf-bg); }
.sf-l-runway .sf-cart-h-t { font-family: var(--sf-heading-font, Newsreader), Georgia, serif; font-size: 28px; font-weight: 400; }
.sf-l-runway .sf-cart-go { border-radius: 0; background: var(--sf-primary); color: var(--rw-cream); letter-spacing: .14em; text-transform: uppercase; font-size: 11px; }

/* ── Shop page coherence — classic cards under Runway chrome ──────────── */
.sf-l-runway .sf-shop-page { max-width: 1480px !important; padding: 48px clamp(20px, 4vw, 54px) 92px !important; gap: clamp(28px, 4vw, 56px) !important; }
.sf-l-runway .sf-shop-page .sf-sidebar { width: 210px !important; top: 150px; }
.sf-l-runway .sf-shop-page .sf-sidebar > h3 { font-family: var(--sf-heading-font, Newsreader), Georgia, serif !important; font-size: 28px !important; font-weight: 400 !important; letter-spacing: -.01em; margin-bottom: 18px !important; }
.sf-l-runway .sf-shop-page .sf-cats { gap: 0 !important; border-top: 1px solid var(--rw-line); }
.sf-l-runway .sf-shop-page .sf-cat { padding: 11px 0 !important; border-bottom: 1px solid var(--rw-line); background: transparent !important; border-radius: 0 !important; font-size: 10.5px !important; letter-spacing: .13em; text-transform: uppercase; }
.sf-l-runway .sf-shop-page .sf-cat:hover { background: transparent !important; color: var(--sf-primary) !important; }
.sf-l-runway .sf-shop-page .sf-gh { border-bottom: 1px solid var(--rw-line); padding-bottom: 14px; margin-bottom: 30px !important; }
.sf-l-runway .sf-shop-page .sf-gh h2 { font-family: var(--sf-heading-font, Newsreader), Georgia, serif !important; font-size: clamp(30px, 3.3vw, 46px) !important; font-weight: 400 !important; letter-spacing: -.02em; }
.sf-l-runway .sf-shop-page .sf-gh select { border-radius: 0 !important; border: none !important; border-bottom: 1px solid var(--rw-line) !important; font-size: 10.5px; letter-spacing: .08em; text-transform: uppercase; }
.sf-l-runway .sf-shop-page .sf-grid { grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)) !important; gap: 40px 22px !important; }
.sf-l-runway .sf-shop-page .sf-card { border: none; border-radius: 0; background: transparent; box-shadow: none; transition: none; }
.sf-l-runway .sf-shop-page .sf-card:hover { box-shadow: none; transform: none; }
.sf-l-runway .sf-shop-page .sf-ci { aspect-ratio: 3 / 4; border-radius: 0; background: var(--rw-soft); }
.sf-l-runway .sf-shop-page .sf-ci img { transition: transform .65s cubic-bezier(.2, .8, .2, 1); }
.sf-l-runway .sf-shop-page .sf-cb { padding: 14px 0 12px !important; }
.sf-l-runway .sf-shop-page .sf-cb p { margin-bottom: 7px; font-size: 11.5px; font-weight: 500; letter-spacing: .08em; text-transform: uppercase; }
.sf-l-runway .sf-shop-page .sf-price { color: var(--sf-text); font-size: 12.5px; font-weight: 500; }
.sf-l-runway .sf-shop-page .sf-cbadge { border-radius: 0; background: var(--rw-cream); color: var(--sf-text); letter-spacing: .12em; }
.sf-l-runway .sf-shop-page .sf-add { padding: 11px; border-radius: 0; background: var(--sf-text); color: var(--rw-cream); font-size: 10px; letter-spacing: .16em; text-transform: uppercase; font-weight: 600; }
.sf-l-runway .sf-shop-page .sf-add:hover { filter: none; background: var(--sf-primary); }

/* ── Responsive ───────────────────────────────────────────────────────── */
@media (max-width: 1120px) {
  .sf-l-runway .sf-rw-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .sf-l-runway .sf-rw-cat-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .sf-l-runway .sf-rw-foot-i { grid-template-columns: 1.3fr 1fr 1fr; }
  .sf-l-runway .sf-rw-foot-brand { grid-column: 1 / -1; }
  .sf-l-runway .sf-rw-rail { grid-auto-columns: calc((100% - 40px) / 3); }
}
@media (max-width: 900px) {
  .sf-l-runway .sf-rw-head-top { height: 64px; padding: 0 12px; grid-template-columns: 40px minmax(0, 1fr) 80px; gap: 6px; }
  .sf-l-runway .sf-rw-search { display: none; }
  .sf-l-runway .sf-rw-menu-btn { display: inline-flex; justify-self: start; }
  .sf-l-runway .sf-rw-brand { justify-self: center; min-width: 0; max-width: 100%; }
  .sf-l-runway .sf-rw-brand span { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-size: clamp(15px, 4.9vw, 24px); letter-spacing: .06em; }
  .sf-l-runway .sf-rw-head-actions { justify-self: end; gap: 0; }
  .sf-l-runway .sf-rw-icon-btn { width: 38px; height: 38px; }
  .sf-l-runway .sf-rw-nav { display: none; }
  .sf-l-runway .sf-rw-mobile-nav { display: block; padding: 14px 20px 20px; border-top: 1px solid var(--rw-line); background: var(--sf-bg); max-height: calc(100vh - 64px); overflow-y: auto; }
  .sf-l-runway .sf-rw-mobile-search { position: relative; margin-bottom: 12px; }
  .sf-l-runway .sf-rw-mobile-search input { width: 100%; padding: 11px 12px 11px 36px; border: 1px solid var(--rw-line); background: transparent; color: var(--sf-text); font-family: inherit; font-size: 14px; outline: none; }
  .sf-l-runway .sf-rw-mobile-search .sf-rw-search-ic { left: 11px; }
  .sf-l-runway .sf-rw-mobile-links { display: flex; flex-direction: column; }
  .sf-l-runway .sf-rw-mobile-links a { padding: 12px 2px; border-bottom: 1px solid var(--rw-line); color: var(--sf-text); text-decoration: none; font-size: 11px; font-weight: 500; letter-spacing: .15em; text-transform: uppercase; }
  .sf-l-runway .sf-rw-hero { min-height: 600px; }
  .sf-l-runway .sf-rw-hero-c { padding: 92px 22px 108px; }
  .sf-l-runway .sf-rw-feat { padding: 64px 20px 8px; }
  .sf-l-runway .sf-rw-rail { grid-auto-columns: calc((100% - 21px) / 2.5); gap: 14px; }
  .sf-l-runway .sf-rw-wanted { padding: 56px 20px 62px; }
  .sf-l-runway .sf-rw-cats { padding: 66px 20px 22px; }
  .sf-l-runway .sf-rw-catalog { padding: 62px 20px 82px; }
  .sf-l-runway .sf-rw-cat-bar { align-items: flex-start; }
  .sf-l-runway .sf-rw-tabs { flex-wrap: nowrap; overflow-x: auto; width: 100%; padding-bottom: 2px; scrollbar-width: none; }
  .sf-l-runway .sf-rw-tabs::-webkit-scrollbar { display: none; }
  .sf-l-runway .sf-rw-tab { flex-shrink: 0; }
  .sf-l-runway .sf-rw-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 34px 16px; }
  .sf-l-runway .sf-rw-about { padding: 68px 20px; }
  .sf-l-runway .sf-rw-about-i { grid-template-columns: 1fr; gap: 42px; }
  .sf-l-runway .sf-rw-about-media { max-width: 480px; }
  .sf-l-runway .sf-rw-promo { padding: 10px 20px 68px; }
  .sf-l-runway .sf-rw-promo-copy { padding: 34px 22px; }
  .sf-l-runway .sf-rw-news { padding: 58px 20px; }
  .sf-l-runway .sf-rw-news-i { grid-template-columns: 1fr; gap: 30px; }
  .sf-l-runway .sf-rw-foot { padding: 54px 20px 0; }
  .sf-l-runway .sf-rw-foot-i { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 34px; padding-bottom: 42px; }
  .sf-l-runway .sf-rw-foot-brand { grid-column: 1 / -1; }
  .sf-l-runway .sf-shop-page { flex-direction: column; }
  .sf-l-runway .sf-shop-page .sf-sidebar { width: 100% !important; position: static; margin-bottom: 0 !important; border-bottom: 1px solid var(--rw-line); padding-bottom: 16px; }
  .sf-l-runway .sf-shop-page .sf-cats { flex-direction: row !important; overflow-x: auto; white-space: nowrap; border-top: none; gap: 18px !important; padding-bottom: 2px; }
  .sf-l-runway .sf-shop-page .sf-cat { padding: 4px 0 !important; border-bottom: none !important; }
  .sf-l-runway .sf-shop-page .sf-grid { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 32px 16px !important; }
}
@media (max-width: 640px) {
  .sf-l-runway .sf-rw-mq-item { font-size: 10px; letter-spacing: .14em; }
  .sf-l-runway .sf-rw-mq-sep { padding: 0 18px; }
  .sf-l-runway .sf-rw-hero { min-height: 560px; }
  .sf-l-runway .sf-rw-hero-title { font-size: clamp(40px, 12.5vw, 60px); }
  .sf-l-runway .sf-rw-hero-sub { font-size: 14px; line-height: 1.72; }
  .sf-l-runway .sf-rw-hero-cta { padding: 13px 24px; font-size: 10px; }
  .sf-l-runway .sf-rw-hero-c { padding: 82px 18px 104px; }
  .sf-l-runway .sf-rw-sec-title { font-size: clamp(30px, 8.6vw, 42px); }
  .sf-l-runway .sf-rw-rail { grid-auto-columns: calc((100% - 12px) / 2); gap: 12px; }
  .sf-l-runway .sf-rw-wanted-grid { grid-auto-flow: column; grid-auto-columns: 72%; grid-template-columns: none; overflow-x: auto; padding-bottom: 10px; gap: 12px; scroll-snap-type: x mandatory; }
  .sf-l-runway .sf-rw-wanted-grid > * { scroll-snap-align: start; }
  .sf-l-runway .sf-rw-cat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; }
  .sf-l-runway .sf-rw-tile--view { grid-column: 1 / -1; aspect-ratio: auto; min-height: 190px; }
  .sf-l-runway .sf-rw-tile-copy { left: 12px; right: 12px; bottom: 12px; }
  .sf-l-runway .sf-rw-tile-name { font-size: 21px; }
  .sf-l-runway .sf-rw-tile--view .sf-rw-tile-copy { top: 14px; bottom: 14px; left: 14px; right: 14px; }
  .sf-l-runway .sf-rw-tile--view .sf-rw-tile-name { font-size: 25px; }
  .sf-l-runway .sf-rw-tile-arrow { width: 32px; height: 32px; }
  .sf-l-runway .sf-rw-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 28px 12px; }
  .sf-l-runway .sf-rw-card h3 { font-size: 10.5px; letter-spacing: .06em; }
  .sf-l-runway .sf-rw-card-i { margin-bottom: 10px; }
  .sf-l-runway .sf-rw-add { left: 7px; right: 7px; bottom: 7px; padding: 9px 8px; font-size: 9px; }
  .sf-l-runway .sf-rw-about-media::before { inset: 10px -10px -10px 10px; }
  .sf-l-runway .sf-rw-promo-i { min-height: 380px; }
  .sf-l-runway .sf-rw-news-form { gap: 8px; }
  .sf-l-runway .sf-rw-news-form button { font-size: 9.5px; }
  .sf-l-runway .sf-rw-foot-i { grid-template-columns: 1fr; gap: 28px; }
  .sf-l-runway .sf-rw-foot-brand { grid-column: auto; }
  .sf-l-runway .sf-rw-wordmark { font-size: clamp(58px, 18vw, 120px); }
  .sf-l-runway .sf-shop-page .sf-grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 28px 12px !important; }
  .sf-l-runway .sf-pd { grid-template-columns: 1fr; max-height: 90vh; }
  .sf-l-runway .sf-pd-media { padding: 14px 14px 0; }
  .sf-l-runway .sf-pd-body { padding: 22px 18px 22px; }
}
@media (hover: none) {
  .sf-l-runway .sf-rw-add { opacity: 1; transform: none; }
}
`;
