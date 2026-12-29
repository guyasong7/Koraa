/**
 * Storefront font name → self-hosted CSS variable.
 *
 * The config stores human names ("Poppins", "Red Hat Text"), while
 * `next/font/google` in `app/layout.tsx` renames every family to a hashed
 * local face and exposes the only reliable handle: a CSS custom property.
 * Handing the stored name straight to `font-family` only worked for fonts
 * the visitor happened to have installed; this table is the bridge between
 * the two. Keep it in step with `StorefrontConfig.Font` in the backend and
 * the declarations in `app/layout.tsx`.
 */
export const FONT_VAR: Record<string, string> = {
  Inter: "var(--font-inter)",
  Outfit: "var(--font-outfit)",
  Poppins: "var(--font-poppins)",
  Lato: "var(--font-lato)",
  Raleway: "var(--font-raleway)",
  Nunito: "var(--font-nunito)",
  Newsreader: "var(--font-newsreader)",
  "Red Hat Text": "var(--font-red-hat-text)",
};

/**
 * Resolve a configured font name to its self-hosted stack, falling back to
 * a caller-chosen face and then Inter rather than the browser default.
 */
export function fontStack(name: string | undefined, fallback: string): string {
  return FONT_VAR[name ?? ""] ?? FONT_VAR[fallback] ?? FONT_VAR.Inter;
}
