"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { CookieIcon } from "@hugeicons/core-free-icons";

import styles from "./CookieConsentDialog.module.css";

export interface CookieDialogLink {
  label: string;
  href: string;
}

interface CookieConsentDialogProps {
  open: boolean;
  eyebrow?: string;
  title: string;
  description: ReactNode;
  links?: CookieDialogLink[];
  acceptLabel?: string;
  declineLabel?: string;
  onAccept: () => void;
  onDecline: () => void;
}

/**
 * The bottom cookie dialog shared by koraa.cm and every storefront.
 *
 * Presented as a non-modal dialog anchored above the bottom edge: the page
 * behind it stays readable, and the two choices carry equal weight — a banner
 * whose only button is "Allow" is not a choice. Portalled to `document.body`
 * so no merchant layout or `overflow: hidden` ancestor can clip it, and only
 * mounted after hydration so the server HTML never includes a dialog the
 * visitor has already answered.
 */
export function CookieConsentDialog({
  open,
  eyebrow = "Cookies & privacy",
  title,
  description,
  links = [],
  acceptLabel = "Allow cookies",
  declineLabel = "Essential only",
  onAccept,
  onDecline,
}: CookieConsentDialogProps) {
  const [mounted, setMounted] = useState(false);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || !open) return null;

  return createPortal(
    <div className={styles.root}>
      <section
        className={styles.card}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <span className={styles.icon} aria-hidden="true">
          <HugeiconsIcon icon={CookieIcon} size={22} />
        </span>

        <div className={styles.content}>
          <p className={styles.eyebrow}>{eyebrow}</p>
          <h2 className={styles.title} id={titleId}>
            {title}
          </h2>
          <p className={styles.description} id={descriptionId}>
            {description}
          </p>

          {links.length > 0 && (
            <div className={styles.links}>
              {links.map((link) => {
                const key = `${link.href}:${link.label}`;
                return link.href.startsWith("/") ? (
                  <Link key={key} href={link.href} className={styles.link}>
                    {link.label}
                  </Link>
                ) : (
                  <a
                    key={key}
                    href={link.href}
                    className={styles.link}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {link.label}
                  </a>
                );
              })}
            </div>
          )}
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={`${styles.button} ${styles.essential}`}
            onClick={onDecline}
          >
            {declineLabel}
          </button>
          <button
            type="button"
            className={`${styles.button} ${styles.accept}`}
            onClick={onAccept}
          >
            {acceptLabel}
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
