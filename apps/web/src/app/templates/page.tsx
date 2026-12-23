"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  ArrowLeft02Icon,
  ArrowRight02Icon,
  Download01Icon,
  FilterIcon,
  Loading03Icon,
  PaintBoardIcon,
  Search01Icon,
  SparklesIcon,
  StarIcon,
  Tick02Icon,
  Upload04Icon,
} from "@hugeicons/core-free-icons";
import { templateApi, type Template } from "@/lib/api";
import {
  TEMPLATE_CATEGORIES,
  TEMPLATE_CATEGORY_LABELS,
  TEMPLATE_TYPE_LABELS,
  formatTemplatePrice,
  templateAuthorName,
} from "@/components/templates/templateUtils";

const SORT_OPTIONS = [
  { value: "", label: "Recommended" },
  { value: "-downloads", label: "Most downloaded" },
  { value: "-rating_average", label: "Highest rated" },
  { value: "-created_at", label: "Newest" },
];

export default function TemplatesPage() {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [priceFilter, setPriceFilter] = useState("");
  const [ordering, setOrdering] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const params: Record<string, string | undefined> = { page: String(page) };
  if (search) params.search = search;
  if (category) params.category = category;
  if (priceFilter) params.is_free = priceFilter;
  if (ordering) params.ordering = ordering;

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["templates", { search, category, priceFilter, ordering, page }],
    queryFn: () => templateApi.list(params).then((r) => r.data),
  });

  const templates = data?.results ?? [];
  const total = data?.count ?? 0;
  const hasNext = Boolean(data?.next);
  const hasPrev = Boolean(data?.previous) || page > 1;

  const resetToFirstPage = (fn: () => void) => {
    fn();
    setPage(1);
  };

  return (
    <div>
      {/* Hero */}
      <section
        style={{
          borderBottom: "1px solid var(--border)",
          background:
            "linear-gradient(150deg, color-mix(in srgb, var(--brand-tint) 85%, var(--surface-900)), var(--surface-900) 62%)",
        }}
      >
        <div
          style={{
            maxWidth: 1280,
            margin: "0 auto",
            padding: "clamp(44px, 7vw, 76px) clamp(16px, 4vw, 32px) clamp(36px, 5vw, 56px)",
          }}
        >
          <div style={{ maxWidth: 780, margin: "0 auto", textAlign: "center" }}>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                padding: "6px 14px",
                background: "var(--surface-900)",
                border: "1px solid var(--brand-tint-border)",
                borderRadius: 999,
                fontSize: 12.5,
                fontWeight: 650,
                color: "var(--brand-text)",
                marginBottom: 20,
              }}
            >
              <HugeiconsIcon icon={SparklesIcon} size={14} />
              Template marketplace
            </div>
            <h1
              style={{
                fontSize: "clamp(32px, 5.5vw, 52px)",
                fontWeight: 850,
                lineHeight: 1.08,
                letterSpacing: "-0.03em",
                margin: "0 0 16px",
                fontFamily: "var(--font-display)",
                color: "var(--text-primary)",
              }}
            >
              Change how your shop looks in a few clicks
            </h1>
            <p
              style={{
                fontSize: "clamp(15px, 2vw, 18px)",
                color: "var(--text-secondary)",
                lineHeight: 1.65,
                margin: "0 auto 28px",
                maxWidth: 620,
              }}
            >
              Browse free and premium storefront designs. Apply one to your store and
              keep your products, navigation and copy. Or upload your own template to
              share with other merchants.
            </p>

            <div
              style={{
                position: "relative",
                maxWidth: 620,
                margin: "0 auto 18px",
              }}
            >
              <HugeiconsIcon
                icon={Search01Icon}
                size={19}
                color="var(--text-muted)"
                style={{
                  position: "absolute",
                  left: 16,
                  top: "50%",
                  transform: "translateY(-50%)",
                  pointerEvents: "none",
                }}
              />
              <input
                type="search"
                placeholder="Search templates by name, style or tag…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                aria-label="Search templates"
                className="input"
                style={{ paddingLeft: 46, minHeight: 50, fontSize: 15.5 }}
              />
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "center",
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              <Link
                href="/dashboard/templates/new"
                className="btn btn-secondary"
                style={{ textDecoration: "none" }}
              >
                <HugeiconsIcon icon={Upload04Icon} size={16} /> Upload a template
              </Link>
              <Link
                href="/dashboard/stores"
                className="btn btn-ghost"
                style={{ textDecoration: "none" }}
              >
                Go to my stores
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div
        style={{
          maxWidth: 1280,
          margin: "0 auto",
          padding: "clamp(24px, 4vw, 40px) clamp(16px, 4vw, 32px) 64px",
        }}
      >
        {/* Category chips */}
        <div
          style={{
            display: "flex",
            gap: 8,
            flexWrap: "wrap",
            marginBottom: 16,
          }}
        >
          {TEMPLATE_CATEGORIES.map((cat) => {
            const active = category === cat.value;
            return (
              <button
                key={cat.value || "all"}
                type="button"
                onClick={() => resetToFirstPage(() => setCategory(cat.value))}
                style={{
                  padding: "8px 14px",
                  borderRadius: 999,
                  border: active
                    ? "1px solid var(--brand-solid)"
                    : "1px solid var(--border)",
                  background: active ? "var(--brand-solid)" : "var(--surface-900)",
                  color: active ? "var(--on-brand-solid)" : "var(--text-secondary)",
                  fontSize: 13.5,
                  fontWeight: 600,
                  cursor: "pointer",
                  transition: "background 0.15s, border-color 0.15s, color 0.15s",
                }}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Filters row */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
            marginBottom: 24,
            paddingBottom: 18,
            borderBottom: "1px solid var(--border)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                color: "var(--text-muted)",
                fontSize: 13.5,
                fontWeight: 600,
              }}
            >
              <HugeiconsIcon icon={FilterIcon} size={16} /> Filters
            </span>
            <select
              aria-label="Filter by price"
              className="input"
              value={priceFilter}
              onChange={(e) =>
                resetToFirstPage(() => setPriceFilter(e.target.value))
              }
              style={{ width: "auto", minHeight: 38, padding: "6px 30px 6px 12px", fontSize: 13.5 }}
            >
              <option value="">All prices</option>
              <option value="true">Free</option>
              <option value="false">Premium</option>
            </select>
            <select
              aria-label="Sort templates"
              className="input"
              value={ordering}
              onChange={(e) => resetToFirstPage(() => setOrdering(e.target.value))}
              style={{ width: "auto", minHeight: 38, padding: "6px 30px 6px 12px", fontSize: 13.5 }}
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              fontSize: 13.5,
              color: "var(--text-muted)",
            }}
          >
            {isFetching && !isLoading && (
              <HugeiconsIcon icon={Loading03Icon} size={14} className="spin" />
            )}
            {!isLoading && !isError && (
              <span>
                {total} {total === 1 ? "template" : "templates"}
                {search ? ` for “${search}”` : ""}
              </span>
            )}
          </div>
        </div>

        {/* Content */}
        {isLoading ? (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 290px), 1fr))",
              gap: 24,
            }}
          >
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                style={{
                  borderRadius: 16,
                  border: "1px solid var(--border)",
                  background: "var(--surface-900)",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    height: 190,
                    background: "var(--surface-850)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <HugeiconsIcon icon={Loading03Icon} size={24} className="spin" color="var(--text-muted)" />
                </div>
                <div style={{ padding: 18, display: "grid", gap: 10 }}>
                  <div style={{ height: 14, width: "65%", background: "var(--surface-850)", borderRadius: 6 }} />
                  <div style={{ height: 12, width: "90%", background: "var(--surface-850)", borderRadius: 6 }} />
                  <div style={{ height: 12, width: "45%", background: "var(--surface-850)", borderRadius: 6 }} />
                </div>
              </div>
            ))}
          </div>
        ) : isError ? (
          <div
            style={{
              textAlign: "center",
              padding: "64px 20px",
              background: "var(--surface-900)",
              borderRadius: 16,
              border: "1px solid var(--border)",
            }}
          >
            <HugeiconsIcon icon={AlertCircleIcon} size={40} color="var(--text-muted)" />
            <h2 style={{ fontSize: 19, fontWeight: 700, margin: "14px 0 6px" }}>
              Could not load templates
            </h2>
            <p style={{ color: "var(--text-muted)", fontSize: 14, margin: "0 0 18px" }}>
              Check your connection and try again.
            </p>
            <button type="button" className="btn btn-secondary" onClick={() => refetch()}>
              Try again
            </button>
          </div>
        ) : templates.length === 0 ? (
          <div
            style={{
              textAlign: "center",
              padding: "72px 20px",
              background: "var(--surface-900)",
              borderRadius: 16,
              border: "1px solid var(--border)",
            }}
          >
            <div
              style={{
                width: 72,
                height: 72,
                margin: "0 auto 16px",
                borderRadius: "50%",
                background: "var(--surface-850)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <HugeiconsIcon icon={PaintBoardIcon} size={34} color="var(--text-muted)" />
            </div>
            <h2 style={{ fontSize: 20, fontWeight: 750, margin: "0 0 8px" }}>
              No templates found
            </h2>
            <p style={{ color: "var(--text-muted)", fontSize: 14, margin: "0 0 18px" }}>
              Try a different search, category or price filter.
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setSearchInput("");
                setSearch("");
                setCategory("");
                setPriceFilter("");
                setOrdering("");
                setPage(1);
              }}
            >
              Clear filters
            </button>
          </div>
        ) : (
          <>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 290px), 1fr))",
                gap: 24,
              }}
            >
              {templates.map((template) => (
                <TemplateCard key={template.id} template={template} />
              ))}
            </div>

            {(hasPrev || hasNext) && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 12,
                  marginTop: 36,
                }}
              >
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!hasPrev || page <= 1}
                  onClick={() => {
                    setPage((p) => Math.max(1, p - 1));
                    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                >
                  <HugeiconsIcon icon={ArrowLeft02Icon} size={15} /> Previous
                </button>
                <span style={{ fontSize: 13.5, color: "var(--text-muted)", fontWeight: 550 }}>
                  Page {page}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!hasNext}
                  onClick={() => {
                    setPage((p) => p + 1);
                    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                >
                  Next <HugeiconsIcon icon={ArrowRight02Icon} size={15} />
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function TemplateCard({ template }: { template: Template }) {
  const owned = template.is_purchased || template.is_author;
  const priceLabel = formatTemplatePrice(template.price, template.currency);

  return (
    <Link
      href={`/templates/${template.slug}`}
      style={{
        display: "flex",
        flexDirection: "column",
        background: "var(--surface-900)",
        border: "1px solid var(--border)",
        borderRadius: 16,
        overflow: "hidden",
        textDecoration: "none",
        color: "inherit",
        transition: "transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease",
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.transform = "translateY(-3px)";
        e.currentTarget.style.boxShadow = "0 16px 36px rgba(16, 22, 31, 0.12)";
        e.currentTarget.style.borderColor = "var(--border-strong)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = "translateY(0)";
        e.currentTarget.style.boxShadow = "none";
        e.currentTarget.style.borderColor = "var(--border)";
      }}
    >
      <div
        style={{
          position: "relative",
          width: "100%",
          aspectRatio: "16 / 10",
          background:
            "linear-gradient(135deg, color-mix(in srgb, var(--brand-tint) 70%, var(--surface-850)), var(--surface-850))",
          overflow: "hidden",
        }}
      >
        {template.thumbnail ? (
          <img
            src={template.thumbnail}
            alt={template.name}
            loading="lazy"
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
        ) : (
          <div
            style={{
              width: "100%",
              height: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--brand-text)",
            }}
          >
            <HugeiconsIcon icon={PaintBoardIcon} size={42} />
          </div>
        )}

        <div
          style={{
            position: "absolute",
            top: 10,
            left: 10,
            display: "flex",
            gap: 6,
            flexWrap: "wrap",
          }}
        >
          {template.is_featured && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "4px 9px",
                borderRadius: 7,
                background: "rgba(16, 22, 31, 0.82)",
                color: "#fff",
                fontSize: 11.5,
                fontWeight: 650,
                backdropFilter: "blur(6px)",
              }}
            >
              <HugeiconsIcon icon={SparklesIcon} size={12} /> Featured
            </span>
          )}
          {template.is_author && (
            <span
              style={{
                padding: "4px 9px",
                borderRadius: 7,
                background: "rgba(16, 22, 31, 0.82)",
                color: "#fff",
                fontSize: 11.5,
                fontWeight: 650,
              }}
            >
              Yours
            </span>
          )}
          {!template.is_author && template.is_purchased && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "4px 9px",
                borderRadius: 7,
                background: "var(--brand-solid)",
                color: "var(--on-brand-solid)",
                fontSize: 11.5,
                fontWeight: 650,
              }}
            >
              <HugeiconsIcon icon={Tick02Icon} size={12} /> Owned
            </span>
          )}
        </div>

        {template.is_verified && (
          <span
            style={{
              position: "absolute",
              top: 10,
              right: 10,
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "4px 9px",
              borderRadius: 7,
              background: "rgba(63, 158, 82, 0.94)",
              color: "#fff",
              fontSize: 11.5,
              fontWeight: 650,
            }}
          >
            <HugeiconsIcon icon={Tick02Icon} size={12} /> Verified
          </span>
        )}
      </div>

      <div style={{ padding: 18, display: "flex", flexDirection: "column", flex: 1 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontSize: 11.5,
            fontWeight: 650,
            textTransform: "uppercase",
            letterSpacing: "0.05em",
            color: "var(--text-muted)",
            marginBottom: 8,
          }}
        >
          <span>{TEMPLATE_CATEGORY_LABELS[template.category] ?? template.category}</span>
          <span aria-hidden="true">·</span>
          <span>{TEMPLATE_TYPE_LABELS[template.template_type] ?? template.template_type}</span>
        </div>

        <h3
          style={{
            fontSize: 18,
            fontWeight: 750,
            lineHeight: 1.3,
            margin: "0 0 6px",
            fontFamily: "var(--font-display)",
            color: "var(--text-primary)",
          }}
        >
          {template.name}
        </h3>
        <p
          style={{
            fontSize: 13.5,
            lineHeight: 1.55,
            color: "var(--text-secondary)",
            margin: "0 0 14px",
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            minHeight: 42,
          }}
        >
          {template.description || "A storefront template for Koraa."}
        </p>

        <p style={{ fontSize: 12.5, color: "var(--text-muted)", margin: "0 0 14px" }}>
          by {templateAuthorName(template)}
        </p>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            fontSize: 12.5,
            color: "var(--text-muted)",
            marginBottom: 14,
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <HugeiconsIcon icon={Download01Icon} size={14} />
            {template.downloads}
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <HugeiconsIcon icon={StarIcon} size={14} />
            {Number(template.rating_average || 0).toFixed(1)}
            {template.rating_count > 0 ? ` (${template.rating_count})` : ""}
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <HugeiconsIcon icon={PaintBoardIcon} size={14} />
            {template.installations} active
          </span>
        </div>

        <div
          style={{
            marginTop: "auto",
            paddingTop: 14,
            borderTop: "1px solid var(--border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <span
            style={{
              fontSize: 16,
              fontWeight: 750,
              color: template.is_free
                ? "var(--success-text)"
                : "var(--brand-text)",
            }}
          >
            {priceLabel}
          </span>
          <span
            style={{
              fontSize: 13.5,
              fontWeight: 650,
              color: "var(--brand-text)",
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
            }}
          >
            View details <HugeiconsIcon icon={ArrowRight02Icon} size={14} />
          </span>
        </div>
      </div>
    </Link>
  );
}
