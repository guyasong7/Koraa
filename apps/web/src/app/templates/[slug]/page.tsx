"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  ArrowLeft02Icon,
  Download01Icon,
  EyeIcon,
  InformationCircleIcon,
  LinkSquare02Icon,
  Loading03Icon,
  PaintBoardIcon,
  ShieldIcon,
  SparklesIcon,
  StarIcon,
  Tick02Icon,
  UserIcon,
} from "@hugeicons/core-free-icons";
import {
  storeApi,
  templateApi,
  type Store,
  type TemplateDetail,
  type TemplateReview,
} from "@/lib/api";
import { useIsSignedIn } from "@/hooks/useIsSignedIn";
import TemplatePurchasePanel from "@/components/templates/TemplatePurchasePanel";
import TemplateApplyPanel from "@/components/templates/TemplateApplyPanel";
import {
  SCAN_STATUS_LABELS,
  TEMPLATE_CATEGORY_LABELS,
  TEMPLATE_STATUS_LABELS,
  TEMPLATE_TYPE_LABELS,
  formatTemplatePrice,
  parseStoresList,
  templateAuthorName,
  templatePalette,
} from "@/components/templates/templateUtils";

const SECTION_LABELS: Record<string, string> = {
  announcement_bar: "Announcement bar",
  navbar: "Navigation",
  hero: "Hero",
  categories: "Categories",
  featured_products: "Featured products",
  product_grid: "Product grid",
  catalog: "Catalogue",
  promo_banner: "Promo banner",
  about: "About",
  testimonials: "Testimonials",
  newsletter: "Newsletter",
  contact_form: "Enquiry form",
  footer: "Footer",
};

const CONFIG_LABELS: Array<[string, string]> = [
  ["layout", "Layout"],
  ["font", "Body font"],
  ["heading_font", "Heading font"],
  ["button_style", "Buttons"],
  ["product_card_style", "Product cards"],
];

function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function TemplateDetailPage() {
  const params = useParams();
  const slug = String(params?.slug ?? "");
  const queryClient = useQueryClient();
  const signedIn = useIsSignedIn();
  const [activeShot, setActiveShot] = useState(0);

  useEffect(() => {
    setActiveShot(0);
  }, [slug]);

  const {
    data: template,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["template", slug],
    queryFn: () => templateApi.get(slug).then((r) => r.data),
    enabled: !!slug,
    retry: false,
  });

  const { data: reviewsData } = useQuery({
    queryKey: ["template-reviews", slug],
    queryFn: () => templateApi.reviews(slug).then((r) => r.data),
    enabled: !!slug,
    retry: false,
  });
  const reviews: TemplateReview[] = Array.isArray(reviewsData) ? reviewsData : [];

  const { data: storesData } = useQuery({
    queryKey: ["stores"],
    queryFn: () => storeApi.list().then((r) => r.data),
    enabled: signedIn,
  });
  const stores: Store[] = useMemo(
    () => parseStoresList(storesData),
    [storesData]
  );

  const refreshTemplate = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["template", slug] });
    queryClient.invalidateQueries({ queryKey: ["template-reviews", slug] });
    queryClient.invalidateQueries({ queryKey: ["stores"] });
    queryClient.invalidateQueries({ queryKey: ["templates"] });
  }, [queryClient, slug]);

  useEffect(() => {
    if (template) {
      document.title = `${template.name} | Templates | Koraa`;
    }
    return () => {
      document.title = "Storefront Templates | Koraa";
    };
  }, [template]);

  if (isLoading) {
    return (
      <div
        style={{
          minHeight: "50vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <HugeiconsIcon
          icon={Loading03Icon}
          size={32}
          className="spin"
          color="var(--brand-solid)"
        />
      </div>
    );
  }

  if (isError || !template) {
    const status = (error as any)?.response?.status;
    return (
      <div
        style={{
          maxWidth: 640,
          margin: "0 auto",
          padding: "80px 20px",
          textAlign: "center",
        }}
      >
        <div
          style={{
            width: 72,
            height: 72,
            margin: "0 auto 18px",
            borderRadius: "50%",
            background: "var(--surface-900)",
            border: "1px solid var(--border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <HugeiconsIcon icon={PaintBoardIcon} size={32} color="var(--text-muted)" />
        </div>
        <h1
          style={{
            fontSize: 26,
            fontWeight: 800,
            margin: "0 0 8px",
            fontFamily: "var(--font-display)",
          }}
        >
          {status === 404 ? "Template not found" : "Could not load this template"}
        </h1>
        <p style={{ color: "var(--text-secondary)", fontSize: 15, margin: "0 0 22px" }}>
          {status === 404
            ? "It may have been removed, or it is still awaiting review and is only visible to its author."
            : "Please check your connection and try again."}
        </p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
          <Link href="/templates" className="btn btn-primary" style={{ textDecoration: "none" }}>
            <HugeiconsIcon icon={ArrowLeft02Icon} size={15} /> Back to templates
          </Link>
          {status !== 404 && (
            <button type="button" className="btn btn-secondary" onClick={() => refetch()}>
              Try again
            </button>
          )}
        </div>
      </div>
    );
  }

  const t = template as TemplateDetail;
  const screenshots = t.screenshots?.length
    ? t.screenshots
    : t.thumbnail
      ? [t.thumbnail]
      : [];
  const activeImage = screenshots[Math.min(activeShot, screenshots.length - 1)];
  const palette = templatePalette(t);
  const config = t.default_config ?? {};
  const configEntries = CONFIG_LABELS.filter(
    ([key]) => typeof config[key] === "string" && String(config[key]).trim()
  );
  const sectionPresets = (t.section_presets ?? []).filter((s) => s.enabled !== false);
  const authorName = templateAuthorName(t);
  const priceLabel = formatTemplatePrice(t.price, t.currency);
  const showPendingBanner = t.status === "pending_review";
  const showRejectedBanner = t.status === "rejected";
  const scanWarning = t.scan_status !== "clean";

  return (
    <div
      style={{
        maxWidth: 1280,
        margin: "0 auto",
        padding: "clamp(20px, 4vw, 36px) clamp(16px, 4vw, 32px) 72px",
      }}
    >
      <Link
        href="/templates"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          color: "var(--text-muted)",
          fontSize: 13.5,
          textDecoration: "none",
          marginBottom: 20,
        }}
      >
        <HugeiconsIcon icon={ArrowLeft02Icon} size={15} /> Back to marketplace
      </Link>

      {showPendingBanner && (
        <div
          style={{
            display: "flex",
            gap: 10,
            alignItems: "flex-start",
            padding: "12px 16px",
            borderRadius: 12,
            border: "1px solid var(--brand-tint-border)",
            background: "var(--brand-tint)",
            color: "var(--text-primary)",
            fontSize: 13.5,
            lineHeight: 1.55,
            marginBottom: 20,
          }}
        >
          <HugeiconsIcon
            icon={InformationCircleIcon}
            size={18}
            style={{ flexShrink: 0, marginTop: 1, color: "var(--brand-text)" }}
          />
          <span>
            <strong>Pending review.</strong> This template passed the security scan and
            is waiting for Koraa approval. Only you can see it for now, but you can
            already apply it to your own stores.
          </span>
        </div>
      )}

      {showRejectedBanner && (
        <div
          style={{
            display: "flex",
            gap: 10,
            alignItems: "flex-start",
            padding: "12px 16px",
            borderRadius: 12,
            border: "1px solid color-mix(in srgb, var(--danger) 35%, var(--border))",
            background: "color-mix(in srgb, var(--danger) 8%, var(--surface-900))",
            color: "var(--danger-text)",
            fontSize: 13.5,
            lineHeight: 1.55,
            marginBottom: 20,
          }}
        >
          <HugeiconsIcon icon={AlertCircleIcon} size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            This template was not approved for the public marketplace. You can still
            download the package if it passed the security scan.
          </span>
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr)",
          gap: 32,
          alignItems: "start",
        }}
        className="lg:grid-cols-[minmax(0,1fr)_380px]"
      >
        {/* Main column */}
        <div style={{ minWidth: 0 }}>
          {/* Gallery */}
          <div
            style={{
              background: "var(--surface-900)",
              border: "1px solid var(--border)",
              borderRadius: 16,
              overflow: "hidden",
              marginBottom: 24,
            }}
          >
            <div
              style={{
                width: "100%",
                aspectRatio: "16 / 10",
                background:
                  "linear-gradient(135deg, color-mix(in srgb, var(--brand-tint) 70%, var(--surface-850)), var(--surface-850))",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
              }}
            >
              {activeImage ? (
                <img
                  src={activeImage}
                  alt={`${t.name} preview`}
                  style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                />
              ) : (
                <HugeiconsIcon icon={PaintBoardIcon} size={64} color="var(--brand-text)" />
              )}
            </div>

            {screenshots.length > 1 && (
              <div
                style={{
                  display: "flex",
                  gap: 8,
                  padding: 12,
                  background: "var(--surface-850)",
                  overflowX: "auto",
                }}
              >
                {screenshots.map((shot, index) => (
                  <button
                    key={`${shot}-${index}`}
                    type="button"
                    onClick={() => setActiveShot(index)}
                    aria-label={`Show screenshot ${index + 1}`}
                    style={{
                      width: 86,
                      height: 58,
                      flexShrink: 0,
                      borderRadius: 8,
                      overflow: "hidden",
                      padding: 0,
                      cursor: "pointer",
                      border:
                        index === activeShot
                          ? "2px solid var(--brand-solid)"
                          : "2px solid transparent",
                      background: "var(--surface-700)",
                    }}
                  >
                    <img
                      src={shot}
                      alt=""
                      style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Title & meta */}
          <div style={{ marginBottom: 24 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
                marginBottom: 10,
              }}
            >
              <span
                style={{
                  padding: "4px 10px",
                  borderRadius: 999,
                  background: "var(--surface-850)",
                  border: "1px solid var(--border)",
                  fontSize: 12,
                  fontWeight: 600,
                  color: "var(--text-secondary)",
                }}
              >
                {TEMPLATE_CATEGORY_LABELS[t.category] ?? t.category}
              </span>
              <span
                style={{
                  padding: "4px 10px",
                  borderRadius: 999,
                  background: "var(--surface-850)",
                  border: "1px solid var(--border)",
                  fontSize: 12,
                  fontWeight: 600,
                  color: "var(--text-secondary)",
                }}
              >
                {TEMPLATE_TYPE_LABELS[t.template_type] ?? t.template_type}
              </span>
              <span
                style={{
                  padding: "4px 10px",
                  borderRadius: 999,
                  background: "var(--surface-850)",
                  border: "1px solid var(--border)",
                  fontSize: 12,
                  fontWeight: 600,
                  color: "var(--text-secondary)",
                }}
              >
                v{t.version}
              </span>
              {t.is_verified && (
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "4px 10px",
                    borderRadius: 999,
                    background: "color-mix(in srgb, var(--success) 14%, var(--surface-900))",
                    border: "1px solid color-mix(in srgb, var(--success) 40%, var(--border))",
                    fontSize: 12,
                    fontWeight: 650,
                    color: "var(--success-text)",
                  }}
                >
                  <HugeiconsIcon icon={Tick02Icon} size={12} /> Verified
                </span>
              )}
              {t.is_featured && (
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "4px 10px",
                    borderRadius: 999,
                    background: "var(--brand-tint)",
                    border: "1px solid var(--brand-tint-border)",
                    fontSize: 12,
                    fontWeight: 650,
                    color: "var(--brand-text)",
                  }}
                >
                  <HugeiconsIcon icon={SparklesIcon} size={12} /> Featured
                </span>
              )}
              {t.is_author && t.status !== "approved" && (
                <span
                  style={{
                    padding: "4px 10px",
                    borderRadius: 999,
                    background: "var(--surface-850)",
                    border: "1px solid var(--border)",
                    fontSize: 12,
                    fontWeight: 650,
                    color: "var(--text-secondary)",
                  }}
                >
                  {TEMPLATE_STATUS_LABELS[t.status] ?? t.status}
                </span>
              )}
            </div>

            <h1
              style={{
                fontSize: "clamp(28px, 4vw, 38px)",
                fontWeight: 850,
                lineHeight: 1.12,
                letterSpacing: "-0.025em",
                margin: "0 0 10px",
                fontFamily: "var(--font-display)",
              }}
            >
              {t.name}
            </h1>
            <p
              style={{
                fontSize: 15.5,
                color: "var(--text-secondary)",
                lineHeight: 1.6,
                margin: "0 0 16px",
                whiteSpace: "pre-line",
              }}
            >
              {t.description || "A storefront template for Koraa."}
            </p>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 18,
                flexWrap: "wrap",
                fontSize: 13.5,
                color: "var(--text-muted)",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <div
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: "50%",
                    background: "var(--brand-solid)",
                    color: "var(--on-brand-solid)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                >
                  {authorName.slice(0, 1).toUpperCase()}
                </div>
                by <strong style={{ color: "var(--text-secondary)" }}>{authorName}</strong>
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <HugeiconsIcon icon={Download01Icon} size={15} />
                {t.downloads} downloads
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <HugeiconsIcon icon={PaintBoardIcon} size={15} />
                {t.installations} active stores
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <HugeiconsIcon icon={StarIcon} size={15} />
                {Number(t.rating_average || 0).toFixed(1)}
                {t.rating_count > 0 ? ` (${t.rating_count} reviews)` : " (no reviews yet)"}
              </span>
            </div>
          </div>

          {/* Scan status */}
          <div
            style={{
              display: "flex",
              gap: 10,
              alignItems: "flex-start",
              padding: 14,
              borderRadius: 12,
              border: scanWarning
                ? "1px solid color-mix(in srgb, var(--warning) 40%, var(--border))"
                : "1px solid var(--border)",
              background: scanWarning
                ? "color-mix(in srgb, var(--warning) 10%, var(--surface-900))"
                : "var(--surface-900)",
              marginBottom: 24,
            }}
          >
            <HugeiconsIcon
              icon={scanWarning ? AlertCircleIcon : ShieldIcon}
              size={19}
              color={scanWarning ? "var(--warning-text)" : "var(--success-text)"}
              style={{ flexShrink: 0, marginTop: 1 }}
            />
            <div style={{ fontSize: 13.5, lineHeight: 1.55 }}>
              <div style={{ fontWeight: 650, color: "var(--text-primary)" }}>
                {SCAN_STATUS_LABELS[t.scan_status] ?? t.scan_status}
              </div>
              <p style={{ margin: "2px 0 0", color: "var(--text-secondary)" }}>
                Every uploaded package is scanned for unsafe files, hidden payloads
                and injection patterns, then rebuilt from validated bytes before it is
                stored. Templates are data only and never execute code on your shop.
              </p>
            </div>
          </div>

          {/* Design details */}
          {(palette.length > 0 || configEntries.length > 0 || sectionPresets.length > 0) && (
            <section style={{ marginBottom: 28 }}>
              <h2
                style={{
                  fontSize: 19,
                  fontWeight: 750,
                  fontFamily: "var(--font-display)",
                  margin: "0 0 12px",
                }}
              >
                What this template changes
              </h2>
              <div
                style={{
                  background: "var(--surface-900)",
                  border: "1px solid var(--border)",
                  borderRadius: 14,
                  padding: 18,
                  display: "grid",
                  gap: 18,
                }}
              >
                {palette.length > 0 && (
                  <div>
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 650,
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        color: "var(--text-muted)",
                        marginBottom: 8,
                      }}
                    >
                      Palette
                    </div>
                    <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                      {palette.map((swatch) => (
                        <div
                          key={swatch.label}
                          style={{ display: "flex", alignItems: "center", gap: 8 }}
                        >
                          <span
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: 8,
                              background: swatch.value,
                              border: "1px solid var(--border-strong)",
                              display: "inline-block",
                            }}
                          />
                          <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                            {swatch.label}
                            <br />
                            <span style={{ color: "var(--text-muted)", fontSize: 11.5 }}>
                              {swatch.value}
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {configEntries.length > 0 && (
                  <div>
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 650,
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        color: "var(--text-muted)",
                        marginBottom: 8,
                      }}
                    >
                      Style
                    </div>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 130px), 1fr))",
                        gap: 10,
                      }}
                    >
                      {configEntries.map(([key, label]) => (
                        <div
                          key={key}
                          style={{
                            padding: "10px 12px",
                            borderRadius: 10,
                            background: "var(--surface-850)",
                            border: "1px solid var(--border)",
                          }}
                        >
                          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 2 }}>
                            {label}
                          </div>
                          <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--text-primary)" }}>
                            {titleCase(String(config[key]))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {sectionPresets.length > 0 && (
                  <div>
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 650,
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        color: "var(--text-muted)",
                        marginBottom: 8,
                      }}
                    >
                      Homepage sections
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {sectionPresets.map((section) => (
                        <span
                          key={section.type}
                          style={{
                            padding: "6px 11px",
                            borderRadius: 8,
                            background: "var(--surface-850)",
                            border: "1px solid var(--border)",
                            fontSize: 12.5,
                            fontWeight: 550,
                            color: "var(--text-secondary)",
                          }}
                        >
                          {SECTION_LABELS[section.type] ?? titleCase(section.type)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Features */}
          {t.features?.length > 0 && (
            <section style={{ marginBottom: 28 }}>
              <h2
                style={{
                  fontSize: 19,
                  fontWeight: 750,
                  fontFamily: "var(--font-display)",
                  margin: "0 0 12px",
                }}
              >
                Features
              </h2>
              <ul
                style={{
                  listStyle: "none",
                  padding: 0,
                  margin: 0,
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
                  gap: 10,
                }}
              >
                {t.features.map((feature, index) => (
                  <li
                    key={`${feature}-${index}`}
                    style={{
                      display: "flex",
                      gap: 9,
                      alignItems: "flex-start",
                      padding: "11px 13px",
                      borderRadius: 10,
                      background: "var(--surface-900)",
                      border: "1px solid var(--border)",
                      fontSize: 13.5,
                      lineHeight: 1.5,
                      color: "var(--text-secondary)",
                    }}
                  >
                    <HugeiconsIcon
                      icon={Tick02Icon}
                      size={15}
                      color="var(--success-text)"
                      style={{ flexShrink: 0, marginTop: 2 }}
                    />
                    {feature}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Tags */}
          {t.tags?.length > 0 && (
            <section style={{ marginBottom: 28 }}>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {t.tags.map((tag) => (
                  <span
                    key={tag}
                    style={{
                      padding: "5px 10px",
                      borderRadius: 999,
                      background: "var(--surface-900)",
                      border: "1px solid var(--border)",
                      fontSize: 12.5,
                      color: "var(--text-secondary)",
                    }}
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            </section>
          )}

          {/* Reviews */}
          <section>
            <h2
              style={{
                fontSize: 19,
                fontWeight: 750,
                fontFamily: "var(--font-display)",
                margin: "0 0 12px",
              }}
            >
              Reviews
            </h2>
            {reviews.length === 0 ? (
              <div
                style={{
                  padding: 20,
                  borderRadius: 12,
                  background: "var(--surface-900)",
                  border: "1px solid var(--border)",
                  color: "var(--text-muted)",
                  fontSize: 14,
                }}
              >
                No reviews yet.
              </div>
            ) : (
              <div style={{ display: "grid", gap: 12 }}>
                {reviews.map((review) => {
                  const reviewer =
                    review.user?.full_name?.trim() ||
                    review.user?.first_name ||
                    "Koraa merchant";
                  return (
                    <div
                      key={review.id}
                      style={{
                        padding: 16,
                        borderRadius: 12,
                        background: "var(--surface-900)",
                        border: "1px solid var(--border)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 12,
                          marginBottom: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <strong style={{ fontSize: 14 }}>{reviewer}</strong>
                          <span style={{ color: "var(--warning)", fontSize: 13 }}>
                            {"★".repeat(review.rating)}
                            {"☆".repeat(Math.max(0, 5 - review.rating))}
                          </span>
                          {review.is_verified_purchase && (
                            <span
                              style={{
                                fontSize: 11.5,
                                fontWeight: 600,
                                color: "var(--success-text)",
                              }}
                            >
                              Verified owner
                            </span>
                          )}
                        </div>
                        <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                          {new Date(review.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      {review.title && (
                        <div style={{ fontSize: 14, fontWeight: 650, marginBottom: 4 }}>
                          {review.title}
                        </div>
                      )}
                      {review.comment && (
                        <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)", lineHeight: 1.55 }}>
                          {review.comment}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Sidebar */}
        <aside style={{ position: "sticky", top: 84, display: "grid", gap: 16 }}>
          <div
            style={{
              background: "var(--surface-900)",
              border: "1px solid var(--border)",
              borderRadius: 16,
              padding: 20,
              boxShadow: "0 8px 28px rgba(16, 22, 31, 0.06)",
            }}
          >
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 12.5, color: "var(--text-muted)", marginBottom: 2 }}>
                Price
              </div>
              <div
                style={{
                  fontSize: 28,
                  fontWeight: 800,
                  fontFamily: "var(--font-display)",
                  letterSpacing: "-0.02em",
                  color: t.is_free ? "var(--success-text)" : "var(--brand-text)",
                }}
              >
                {priceLabel}
              </div>
            </div>

            <TemplatePurchasePanel
              template={t}
              onChanged={refreshTemplate}
            />

            <div
              style={{
                height: 1,
                background: "var(--border)",
                margin: "18px 0",
              }}
            />

            <div style={{ marginBottom: 12 }}>
              <div
                style={{
                  fontSize: 12.5,
                  fontWeight: 650,
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                  color: "var(--text-muted)",
                  marginBottom: 8,
                }}
              >
                Use this template
              </div>
              <TemplateApplyPanel
                template={t}
                stores={stores}
                onApplied={refreshTemplate}
              />
            </div>

            {(t.demo_url || t.documentation_url || t.repository_url || t.homepage_url) && (
              <div
                style={{
                  borderTop: "1px solid var(--border)",
                  marginTop: 18,
                  paddingTop: 14,
                  display: "grid",
                  gap: 8,
                }}
              >
                {t.demo_url && (
                  <a
                    href={t.demo_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 7,
                      fontSize: 13.5,
                      color: "var(--brand-text)",
                      textDecoration: "none",
                      fontWeight: 550,
                    }}
                  >
                    <HugeiconsIcon icon={EyeIcon} size={15} /> View live demo
                  </a>
                )}
                {t.documentation_url && (
                  <a
                    href={t.documentation_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 7,
                      fontSize: 13.5,
                      color: "var(--text-secondary)",
                      textDecoration: "none",
                    }}
                  >
                    <HugeiconsIcon icon={LinkSquare02Icon} size={15} /> Documentation
                  </a>
                )}
                {t.homepage_url && (
                  <a
                    href={t.homepage_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 7,
                      fontSize: 13.5,
                      color: "var(--text-secondary)",
                      textDecoration: "none",
                    }}
                  >
                    <HugeiconsIcon icon={LinkSquare02Icon} size={15} /> Creator homepage
                  </a>
                )}
                {t.repository_url && (
                  <a
                    href={t.repository_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 7,
                      fontSize: 13.5,
                      color: "var(--text-secondary)",
                      textDecoration: "none",
                    }}
                  >
                    <HugeiconsIcon icon={LinkSquare02Icon} size={15} /> Repository
                  </a>
                )}
              </div>
            )}
          </div>

          <div
            style={{
              display: "flex",
              gap: 10,
              alignItems: "flex-start",
              padding: 14,
              borderRadius: 12,
              background: "var(--surface-900)",
              border: "1px solid var(--border)",
              fontSize: 12.5,
              lineHeight: 1.55,
              color: "var(--text-muted)",
            }}
          >
            <HugeiconsIcon icon={UserIcon} size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              Applying a template keeps your products, navigation and existing copy.
              Sections you already filled in stay as you wrote them.
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
