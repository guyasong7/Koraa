"use client";
import React from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { WhatsappIcon } from "@hugeicons/core-free-icons";
import { whatsappUrl } from "./contact";

const CSS = `
.koraa-wa-fab {
  position: fixed;
  right: max(20px, env(safe-area-inset-right));
  bottom: max(20px, env(safe-area-inset-bottom));
  z-index: 800;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 11px 18px 11px 11px;
  border-radius: 9999px;
  background: #25d366;
  color: #fff;
  text-decoration: none;
  font-family: var(--sf-font, Inter), Inter, system-ui, -apple-system, sans-serif;
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
  box-shadow: 0 10px 28px rgba(0, 0, 0, .22), 0 2px 8px rgba(37, 211, 102, .35);
  transition: transform .18s ease, box-shadow .18s ease, filter .18s ease;
}
.koraa-wa-fab:hover {
  transform: translateY(-2px);
  filter: brightness(1.04);
  box-shadow: 0 14px 34px rgba(0, 0, 0, .26), 0 2px 10px rgba(37, 211, 102, .4);
}
.koraa-wa-fab:focus-visible {
  outline: 3px solid color-mix(in srgb, #25d366 45%, #fff);
  outline-offset: 3px;
}
.koraa-wa-fab-ic {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  flex-shrink: 0;
}
@media (max-width: 560px) {
  .koraa-wa-fab {
    right: max(14px, env(safe-area-inset-right));
    bottom: max(14px, env(safe-area-inset-bottom));
    padding: 12px;
  }
  .koraa-wa-fab-t { display: none; }
}
`;

/**
 * Floating WhatsApp chat button.
 *
 * Fixed to the viewport so every layout gets it without reserving page flow.
 * Renders nothing when the shop has no WhatsApp number; the public payload
 * resolves the store number first and falls back to the merchant's account
 * number, so configuring either one lights this up everywhere.
 */
export function FloatingWhatsApp({
  phone,
  message,
  label = "Chat on WhatsApp",
}: {
  phone?: string | null;
  message?: string;
  label?: string;
}) {
  const href = whatsappUrl(phone, message);
  if (!href) return null;

  return (
    <>
      <style>{CSS}</style>
      <a
        className="koraa-wa-fab"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
        title={label}
      >
        <span className="koraa-wa-fab-ic">
          <HugeiconsIcon icon={WhatsappIcon} size={22} />
        </span>
        <span className="koraa-wa-fab-t">{label}</span>
      </a>
    </>
  );
}
