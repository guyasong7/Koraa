"use client";

import PageTitle from "@/components/PageTitle";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/auth";
import {
  storeApi,
  templateApi,
  type Store,
  type TemplateDetail,
} from "@/lib/api";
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
  Refresh01Icon,
  ShieldIcon,
  SparklesIcon,
  StarIcon,
  Store01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import TemplatePurchasePanel from "@/components/templates/TemplatePurchasePanel";
import TemplateApplyPanel from "@/components/templates/TemplateApplyPanel";
import {
  SCAN_STATUS_LABELS,
  TEMPLATE_CATEGORY_LABELS,
  TEMPLATE_STATUS_LABELS,
  TEMPLATE_TYPE_LABELS,
  previewUrlFor,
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

const STORE_STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  preview: "Preview",
  published: "Published",
  suspended: "Suspended",
};

function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function StoreTemplateDetailPage() {
  const router = useRouter();
  const params = useParams();
  const storeId = String(params?.id ?? "");
  const templateSlug = String(params?.templateSlug ?? "");
  const { isAuthenticated } = useAuthStore();
  const queryClient = useQueryClient();
  const [activeShot, setActiveShot] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) router.replace("/auth/login");
  }, [isAuthenticated, router]);

  useEffect(() => {
    setActiveShot(0);
  }, [templateSlug]);

  const {
    data: storeData,
    isLoading: storeLoading,
    isError: storeError,
    refetch: refetchStore,
  } = useQuery({
    queryKey: ["store", storeId],
    queryFn: () => storeApi.get(storeId).then((response) => response.data as Store),
    enabled: !!storeId && isAuthenticated,
    retry: false,
  });

  const {
    data: template,
    isLoading: templateLoading,
    isError: templateError,
    error: templateQueryError,
    refetch: refetchTemplate,
  } = useQuery({
    queryKey: ["template", templateSlug],
    queryFn: () =>
      templateApi.get(templateSlug).then((response) => response.data),
    enabled: !!templateSlug && isAuthenticated,
    retry: false,
  });

  const refreshTemplate = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["template", templateSlug] });
    queryClient.invalidateQueries({ queryKey: ["template-reviews", templateSlug] });
    queryClient.invalidateQueries({ queryKey: ["stores"] });
    queryClient.invalidateQueries({ queryKey: ["templates"] });
    queryClient.invalidateQueries({ queryKey: ["template-uploads"] });
  }, [queryClient, templateSlug]);

  const store = (storeData ?? null) as Store | null;
  const stores = useMemo<Store[]>(() => (store ? [store] : []), [store]);

  const pageTitle =
    template && store
      ? `${template.name} | ${store.name} | Koraa Dashboard`
      : template
        ? `${template.name} | Templates | Koraa Dashboard`
        : "Template | Koraa Dashboard";

  if (storeLoading || templateLoading) {
    return (
      <>
        <PageTitle title="Template | Koraa Dashboard" />
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            minHeight: "60vh",
          }}
        >
          <HugeiconsIcon
            icon={Loading03Icon}
            size={36}
            className="spin"
            color="var(--brand-500)"
          />
        </div>
      </>
    );
  }

  if (storeError || !store) {
    return (
      <>
        <PageTitle title="Store not found | Koraa Dashboard" />
        <div
          style={{
            maxWidth: 620,
            margin: "0 auto",
            padding: "64px 20px",
            textAlign: "center",
          }}
        >
          <div
            style={{
              width: 64,
              height: 64,
              margin: "0 auto 16px",
              borderRadius: "50%",
              background: "var(--surface-900)",
              border: "1px solid var(--border)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <HugeiconsIcon icon={Store01Icon} size={28} color="var(--text-muted)" />
          </div>
          <h1 className="font-display" style={{ fontSize: 24, fontWeight: 800, margin: "0 0 8px" }}>
            Store not found
          </h1>
          <p style={{ color: "var(--text-secondary)", fontSize: 14.5, margin: "0 0 20px" }}>
            This store may have been removed, or you may not have access to it.
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <Link
              href="/dashboard/stores"
              className="btn btn-primary"
              style={{ textDecoration: "none" }}
            >
              <HugeiconsIcon icon={ArrowLeft02Icon} size={15} /> Back to stores
            </Link>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => refetchStore()}
            >
              <HugeiconsIcon icon={Refresh01Icon} size={15} /> Try again
            </button>
          </div>
        </div>
      </>
    );
  }

  if (templateError || !template) {
    const status = (templateQueryError as any)?.response?.status;
    return (
      <>
        <PageTitle title="Template not found | Koraa Dashboard" />
        <div
          style={{
            maxWidth: 620,
            margin: "0 auto",
            padding: "64px 20px",
            textAlign: "center",
          }}
        >
          <div
            style={{
              width: 64,
              height: 64,
              margin: "0 auto 16px",
              borderRadius: "50%",
              background: "var(--surface-900)",
              border: "1px solid var(--border)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <HugeiconsIcon icon={PaintBoardIcon} size={28} color="var(--text-muted)" />
          </div>
          <h1 className="font-display" style={{ fontSize: 24, fontWeight: 800, margin: "0 0 8px" }}>
            {status === 404 ? "Template not found" : "Could not load this template"}
          </h1>
          <p style={{ color: "var(--text-secondary)", fontSize: 14.5, margin: "0 0 20px" }}>
            {status === 404
              ? "It may have been removed, or it is still awaiting review and is only visible to its author."
              : "Check your connection and try again."}
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <Link
              href={`/dashboard/stores/${storeId}/templates`}
              className="btn btn-primary"
              style={{ textDecoration: "none" }}
            >
              <HugeiconsIcon icon={ArrowLeft02Icon} size={15} /> Back to templates
            </Link>
            {status !== 404 && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => refetchTemplate()}
              >
                <HugeiconsIcon icon={Refresh01Icon} size={15} /> Try again
              </button>
            )}
          </div>
        </div>
      </>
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
  const sectionPresets = (t.section_presets ?? []).filter(
    (section) => section.enabled !== false
  );
  const authorName = templateAuthorName(t);
  const isAppliedToStore =
    store.template_applied === t.id || store.template_applied_slug === t.slug;
  const scanClean = t.scan_status === "clean";
  const previewHref = previewUrlFor(storeId);
  const storeStatusLabel =
    STORE_STATUS_LABELS[store.status] ?? titleCase(store.status);

  return (
    <>
      <PageTitle title={pageTitle} />

      <div
        style={{
          padding: "clamp(16px, 4vw, 32px)",
          maxWidth: 1240,
          margin: "0 auto",
        }}
      >
        <Link
          href={`/dashboard/stores/${storeId}/templates`}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            color: "var(--text-muted)",
            fontSize: 13,
            textDecoration: "none",
            marginBottom: 18,
          }}
        >
          <HugeiconsIcon icon={ArrowLeft02Icon} size={14} /> Back to templates
        </Link>

        {/* Store context */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
            marginBottom: 18,
          }}
        >
          <span className="badge badge-neutral">
            <HugeiconsIcon icon={Store01Icon} size={13} /> {store.name}
          </span>
          <span
            className={
              store.status === "published" ? "badge badge-success" : "badge badge-neutral"
            }
          >
            {storeStatusLabel}
          </span>
          {isAppliedToStore && (
            <span className="badge badge-brand">
              <HugeiconsIcon icon={Tick02Icon} size={12} /> Currently applied
            </span>
          )}
          <a
            href={previewHref}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontSize: 13,
              fontWeight: 550,
              color: "var(--brand-text)",
              textDecoration: "none",
              marginLeft: "auto",
            }}
          >
            <HugeiconsIcon icon={EyeIcon} size={14} /> Preview {store.name}
          </a>
        </div>

        {t.status === "pending_review" && (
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
              <strong>Pending review.</strong> This template passed the security scan
              and is waiting for Koraa approval. Only you can see it for now, but you
              can already apply it to your own stores.
            </span>
          </div>
        )}

        {t.status === "rejected" && (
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
            <HugeiconsIcon
              icon={AlertCircleIcon}
              size={18}
              style={{ flexShrink: 0, marginTop: 1 }}
            />
            <span>
              This template was not approved for the public marketplace. You can still
              apply it to your own stores if it passed the security scan.
            </span>
          </div>
        )}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(0, 1fr)",
            gap: 28,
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
                marginBottom: 22,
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
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      display: "block",
                    }}
                  />
                ) : (
                  <HugeiconsIcon
                    icon={PaintBoardIcon}
                    size={60}
                    color="var(--brand-text)"
                  />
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
                        width: 82,
                        height: 55,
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
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: "cover",
                          display: "block",
                        }}
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Title & meta */}
            <div style={{ marginBottom: 22 }}>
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
                    background: "var(--surface-900)",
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
                    background: "var(--surface-900)",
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
                    background: "var(--surface-900)",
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
                      background:
                        "color-mix(in srgb, var(--success) 14%, var(--surface-900))",
                      border:
                        "1px solid color-mix(in srgb, var(--success) 40%, var(--border))",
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
                      background: "var(--surface-900)",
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
                className="font-display"
                style={{
                  fontSize: "clamp(26px, 4vw, 36px)",
                  fontWeight: 850,
                  lineHeight: 1.12,
                  letterSpacing: "-0.025em",
                  margin: "0 0 10px",
                }}
              >
                {t.name}
              </h1>
              <p
                style={{
                  fontSize: 15,
                  color: "var(--text-secondary)",
                  lineHeight: 1.6,
                  margin: "0 0 14px",
                  whiteSpace: "pre-line",
                }}
              >
                {t.description || "A storefront template for Koraa."}
              </p>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 16,
                  flexWrap: "wrap",
                  fontSize: 13,
                  color: "var(--text-muted)",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <span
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
                  </span>
                  by{" "}
                  <strong style={{ color: "var(--text-secondary)" }}>
                    {authorName}
                  </strong>
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <HugeiconsIcon icon={Download01Icon} size={14} /> {t.downloads}{" "}
                  downloads
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <HugeiconsIcon icon={PaintBoardIcon} size={14} /> {t.installations}{" "}
                  active stores
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <HugeiconsIcon icon={StarIcon} size={14} />
                  {Number(t.rating_average || 0).toFixed(1)}
                  {t.rating_count > 0 ? ` (${t.rating_count})` : ""}
                </span>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    color: scanClean ? "var(--success-text)" : "var(--warning-text)",
                    fontWeight: 600,
                  }}
                >
                  <HugeiconsIcon icon={ShieldIcon} size={14} />
                  {SCAN_STATUS_LABELS[t.scan_status] ?? t.scan_status}
                </span>
              </div>
            </div>

            {/* Design details */}
            {(palette.length > 0 ||
              configEntries.length > 0 ||
              sectionPresets.length > 0) && (
              <section style={{ marginBottom: 26 }}>
                <h2
                  className="font-display"
                  style={{ fontSize: 18, fontWeight: 750, margin: "0 0 10px" }}
                >
                  What this template changes on {store.name}
                </h2>
                <div
                  className="card"
                  style={{ display: "grid", gap: 16 }}
                >
                  {palette.length > 0 && (
                    <div>
                      <div
                        style={{
                          fontSize: 11.5,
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
                          fontSize: 11.5,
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
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 120px), 1fr))",
                          gap: 10,
                        }}
                      >
                        {configEntries.map(([key, label]) => (
                          <div
                            key={key}
                            style={{
                              padding: "9px 11px",
                              borderRadius: 10,
                              background: "var(--surface-850)",
                              border: "1px solid var(--border)",
                            }}
                          >
                            <div
                              style={{
                                fontSize: 11,
                                color: "var(--text-muted)",
                                marginBottom: 2,
                              }}
                            >
                              {label}
                            </div>
                            <div
                              style={{
                                fontSize: 13,
                                fontWeight: 600,
                                color: "var(--text-primary)",
                              }}
                            >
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
                          fontSize: 11.5,
                          fontWeight: 650,
                          textTransform: "uppercase",
                          letterSpacing: "0.05em",
                          color: "var(--text-muted)",
                          marginBottom: 8,
                        }}
                      >
                        Homepage sections
                      </div>
                      <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
                        {sectionPresets.map((section) => (
                          <span
                            key={section.type}
                            style={{
                              padding: "5px 10px",
                              borderRadius: 8,
                              background: "var(--surface-850)",
                              border: "1px solid var(--border)",
                              fontSize: 12,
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
              <section style={{ marginBottom: 26 }}>
                <h2
                  className="font-display"
                  style={{ fontSize: 18, fontWeight: 750, margin: "0 0 10px" }}
                >
                  Features
                </h2>
                <ul
                  style={{
                    listStyle: "none",
                    padding: 0,
                    margin: 0,
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
                    gap: 9,
                  }}
                >
                  {t.features.map((feature, index) => (
                    <li
                      key={`${feature}-${index}`}
                      style={{
                        display: "flex",
                        gap: 8,
                        alignItems: "flex-start",
                        padding: "10px 12px",
                        borderRadius: 10,
                        background: "var(--surface-900)",
                        border: "1px solid var(--border)",
                        fontSize: 13,
                        lineHeight: 1.5,
                        color: "var(--text-secondary)",
                      }}
                    >
                      <HugeiconsIcon
                        icon={Tick02Icon}
                        size={14}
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
              <section style={{ marginBottom: 26 }}>
                <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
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

            {/* External links */}
            {(t.demo_url ||
              t.documentation_url ||
              t.repository_url ||
              t.homepage_url) && (
              <section>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  {t.demo_url && (
                    <a
                      href={t.demo_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary btn-sm"
                      style={{ textDecoration: "none" }}
                    >
                      <HugeiconsIcon icon={EyeIcon} size={14} /> View demo
                    </a>
                  )}
                  {t.documentation_url && (
                    <a
                      href={t.documentation_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary btn-sm"
                      style={{ textDecoration: "none" }}
                    >
                      <HugeiconsIcon icon={LinkSquare02Icon} size={14} /> Documentation
                    </a>
                  )}
                  {t.homepage_url && (
                    <a
                      href={t.homepage_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary btn-sm"
                      style={{ textDecoration: "none" }}
                    >
                      <HugeiconsIcon icon={LinkSquare02Icon} size={14} /> Creator homepage
                    </a>
                  )}
                  {t.repository_url && (
                    <a
                      href={t.repository_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary btn-sm"
                      style={{ textDecoration: "none" }}
                    >
                      <HugeiconsIcon icon={LinkSquare02Icon} size={14} /> Repository
                    </a>
                  )}
                </div>
              </section>
            )}
          </div>

          {/* Sidebar */}
          <aside
            style={{
              position: "sticky",
              top: 84,
              display: "grid",
              gap: 16,
              minWidth: 0,
            }}
          >
            <div
              className="card"
              style={{
                display: "grid",
                gap: 16,
                boxShadow: "0 8px 28px rgba(16, 22, 31, 0.06)",
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    color: "var(--text-muted)",
                    marginBottom: 8,
                  }}
                >
                  Purchase &amp; download
                </div>
              </div>

              <TemplatePurchasePanel
                template={t}
                storeId={storeId}
                onChanged={refreshTemplate}
              />

              <div
                style={{
                  height: 1,
                  background: "var(--border)",
                  margin: "2px 0",
                }}
              />

              <div>
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    color: "var(--text-muted)",
                    marginBottom: 10,
                  }}
                >
                  Apply to {store.name}
                </div>
                <TemplateApplyPanel
                  template={t}
                  stores={stores}
                  initialStoreId={storeId}
                  onApplied={refreshTemplate}
                />
              </div>
            </div>

            <div
              className="card"
              style={{
                display: "flex",
                gap: 10,
                alignItems: "flex-start",
                fontSize: 12.5,
                lineHeight: 1.55,
                color: "var(--text-muted)",
                padding: 14,
              }}
            >
              <HugeiconsIcon
                icon={InformationCircleIcon}
                size={16}
                style={{ flexShrink: 0, marginTop: 1 }}
              />
              <span>
                Applying this template updates {store.name}&apos;s colours,
                typography, layout and homepage sections. Your products, navigation
                and existing section copy are kept, and the catalogue stays visible.
                {store.status === "published"
                  ? " Because the store is published, the new look goes live immediately."
                  : " The change appears in your draft storefront preview until you publish the store."}
              </span>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}
