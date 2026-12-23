"use client";

import PageTitle from "@/components/PageTitle";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/auth";
import {
  storeApi,
  templateApi,
  type Store,
  type Template,
} from "@/lib/api";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  ArrowLeft02Icon,
  ArrowRight02Icon,
  CheckmarkCircle02Icon,
  Download01Icon,
  EyeIcon,
  FilterIcon,
  InformationCircleIcon,
  Loading03Icon,
  PaintBoardIcon,
  Refresh01Icon,
  Search01Icon,
  ShieldIcon,
  SparklesIcon,
  StarIcon,
  Tick02Icon,
  Upload04Icon,
} from "@hugeicons/core-free-icons";
import {
  SCAN_STATUS_LABELS,
  TEMPLATE_CATEGORIES,
  TEMPLATE_CATEGORY_LABELS,
  TEMPLATE_STATUS_LABELS,
  TEMPLATE_TYPE_LABELS,
  formatTemplatePrice,
  parseTemplatesList,
  previewUrlFor,
  templateAuthorName,
} from "@/components/templates/templateUtils";

const SORT_OPTIONS = [
  { value: "", label: "Recommended" },
  { value: "-downloads", label: "Most downloaded" },
  { value: "-rating_average", label: "Highest rated" },
  { value: "-created_at", label: "Newest" },
];

export default function StoreTemplatesPage() {
  const router = useRouter();
  const params = useParams();
  const storeId = String(params?.id ?? "");
  const { isAuthenticated } = useAuthStore();

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [priceFilter, setPriceFilter] = useState("");
  const [ordering, setOrdering] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!isAuthenticated) router.replace("/auth/login");
  }, [isAuthenticated, router]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const {
    data: store,
    isLoading: storeLoading,
    isError: storeError,
    refetch: refetchStore,
  } = useQuery({
    queryKey: ["store", storeId],
    queryFn: () => storeApi.get(storeId).then((response) => response.data as Store),
    enabled: !!storeId && isAuthenticated,
    retry: false,
  });

  const listParams: Record<string, string | undefined> = { page: String(page) };
  if (search) listParams.search = search;
  if (category) listParams.category = category;
  if (priceFilter) listParams.is_free = priceFilter;
  if (ordering) listParams.ordering = ordering;

  const {
    data: templatesData,
    isLoading: templatesLoading,
    isError: templatesError,
    isFetching: templatesFetching,
    refetch: refetchTemplates,
  } = useQuery({
    queryKey: ["templates", { search, category, priceFilter, ordering, page }],
    queryFn: () => templateApi.list(listParams).then((response) => response.data),
    enabled: isAuthenticated,
    retry: false,
  });

  const { data: uploadsData } = useQuery({
    queryKey: ["template-uploads"],
    queryFn: () => templateApi.myUploads().then((response) => response.data),
    enabled: isAuthenticated,
    retry: false,
  });

  const uploads = useMemo(() => parseTemplatesList(uploadsData), [uploadsData]);
  const privateUploads = useMemo(
    () =>
      uploads.filter(
        (template) =>
          template.status !== "approved" || template.scan_status !== "clean"
      ),
    [uploads]
  );

  const templates = templatesData?.results ?? [];
  const total = templatesData?.count ?? 0;
  const hasNext = Boolean(templatesData?.next);
  const hasPrev = Boolean(templatesData?.previous) || page > 1;

  const resetToFirstPage = (fn: () => void) => {
    fn();
    setPage(1);
  };

  if (storeLoading) {
    return (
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
    );
  }

  if (storeError || !store) {
    return (
      <>
        <PageTitle title="Templates | Koraa Dashboard" />
        <div style={{ maxWidth: 620, margin: "0 auto", padding: "64px 20px", textAlign: "center" }}>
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
          <h1
            className="font-display"
            style={{ fontSize: 24, fontWeight: 800, margin: "0 0 8px" }}
          >
            Store not found
          </h1>
          <p style={{ color: "var(--text-secondary)", fontSize: 14.5, margin: "0 0 20px" }}>
            This store may have been removed, or you may not have access to it.
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <Link href="/dashboard/stores" className="btn btn-primary" style={{ textDecoration: "none" }}>
              <HugeiconsIcon icon={ArrowLeft02Icon} size={15} /> Back to stores
            </Link>
            <button type="button" className="btn btn-secondary" onClick={() => refetchStore()}>
              <HugeiconsIcon icon={Refresh01Icon} size={15} /> Try again
            </button>
          </div>
        </div>
      </>
    );
  }

  const appliedTemplateId = store.template_applied ?? null;
  const appliedTemplateSlug = store.template_applied_slug ?? null;
  const appliedTemplateName = store.template_applied_name ?? null;
  const previewHref = previewUrlFor(storeId);

  return (
    <>
      <PageTitle title={`Templates | ${store.name} | Koraa Dashboard`} />

      <div
        style={{
          padding: "clamp(16px, 4vw, 32px)",
          maxWidth: 1240,
          margin: "0 auto",
        }}
      >
        <Link
          href={`/dashboard/stores/${storeId}`}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            color: "var(--text-muted)",
            fontSize: 13,
            textDecoration: "none",
            marginBottom: 20,
          }}
        >
          <HugeiconsIcon icon={ArrowLeft02Icon} size={14} /> Back to {store.name}
        </Link>

        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 16,
            flexWrap: "wrap",
            marginBottom: 24,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <h1
              className="font-display"
              style={{
                fontSize: "clamp(26px, 4vw, 34px)",
                fontWeight: 800,
                letterSpacing: "-0.02em",
                margin: "0 0 8px",
              }}
            >
              Templates for {store.name}
            </h1>
            <p
              style={{
                color: "var(--text-secondary)",
                fontSize: 15,
                lineHeight: 1.6,
                margin: 0,
                maxWidth: 640,
              }}
            >
              Browse the marketplace, apply a design to this store, or upload your own
              template. Applying a template keeps your products, navigation and
              existing section copy.
            </p>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <a
              href={previewHref}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary btn-sm"
              style={{ textDecoration: "none" }}
            >
              <HugeiconsIcon icon={EyeIcon} size={15} /> Preview storefront
            </a>
            <Link
              href="/dashboard/templates/new"
              className="btn btn-primary btn-sm"
              style={{ textDecoration: "none" }}
            >
              <HugeiconsIcon icon={Upload04Icon} size={15} /> Upload template
            </Link>
          </div>
        </div>

        {/* Applied template banner */}
        {appliedTemplateName ? (
          <div
            className="card"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 16,
              flexWrap: "wrap",
              marginBottom: 24,
              borderLeft: "4px solid var(--brand-solid)",
              background:
                "linear-gradient(120deg, color-mix(in srgb, var(--brand-tint) 70%, var(--surface-900)), var(--surface-900) 70%)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0 }}>
              <div
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 12,
                  background: "var(--surface-900)",
                  border: "1px solid var(--brand-tint-border)",
                  color: "var(--brand-text)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <HugeiconsIcon icon={CheckmarkCircle02Icon} size={22} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    color: "var(--brand-text)",
                    marginBottom: 3,
                  }}
                >
                  Current template
                </div>
                <div
                  style={{
                    fontSize: 17,
                    fontWeight: 750,
                    fontFamily: "var(--font-display)",
                    color: "var(--text-primary)",
                    wordBreak: "break-word",
                  }}
                >
                  {appliedTemplateName}
                </div>
                <div style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 2 }}>
                  {store.status === "published"
                    ? "Live on your storefront. Applying another template replaces it."
                    : "Applied to your draft storefront. Publish the store to make it live."}
                </div>
              </div>
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {appliedTemplateSlug && (
                <Link
                  href={`/dashboard/stores/${storeId}/templates/${appliedTemplateSlug}`}
                  className="btn btn-secondary btn-sm"
                  style={{ textDecoration: "none" }}
                >
                  View template
                </Link>
              )}
              <a
                href={previewHref}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary btn-sm"
                style={{ textDecoration: "none" }}
              >
                <HugeiconsIcon icon={EyeIcon} size={15} /> Preview
              </a>
              {store.status === "published" && store.storefront_url && (
                <a
                  href={store.storefront_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost btn-sm"
                  style={{ textDecoration: "none" }}
                >
                  Live store
                </a>
              )}
            </div>
          </div>
        ) : (
          <div
            style={{
              display: "flex",
              gap: 10,
              alignItems: "flex-start",
              padding: "13px 16px",
              borderRadius: 12,
              border: "1px solid var(--border)",
              background: "var(--surface-900)",
              marginBottom: 24,
              fontSize: 13.5,
              lineHeight: 1.55,
              color: "var(--text-secondary)",
            }}
          >
            <HugeiconsIcon
              icon={InformationCircleIcon}
              size={17}
              color="var(--text-muted)"
              style={{ flexShrink: 0, marginTop: 1 }}
            />
            <span>
              This store is using Koraa&apos;s default design. Choose a template below
              to change its colours, typography, layout and homepage sections.
            </span>
          </div>
        )}

        {/* Author's private uploads */}
        {privateUploads.length > 0 && (
          <section style={{ marginBottom: 28 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
                marginBottom: 10,
              }}
            >
              <div>
                <h2
                  className="font-display"
                  style={{ fontSize: 18, fontWeight: 750, margin: "0 0 2px" }}
                >
                  Your uploads
                </h2>
                <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
                  Templates you uploaded that are not public yet. You can open and apply
                  them to this store right away.
                </p>
              </div>
            </div>

            <div style={{ display: "grid", gap: 10 }}>
              {privateUploads.map((template) => (
                <UploadRow
                  key={template.id}
                  template={template}
                  storeId={storeId}
                  isApplied={
                    appliedTemplateId === template.id ||
                    appliedTemplateSlug === template.slug
                  }
                />
              ))}
            </div>
          </section>
        )}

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
                  fontSize: 13,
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

        {/* Search & filters */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
            marginBottom: 22,
            paddingBottom: 16,
            borderBottom: "1px solid var(--border)",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              flexWrap: "wrap",
              flex: 1,
              minWidth: 0,
            }}
          >
            <div style={{ position: "relative", flex: "1 1 240px", maxWidth: 340, minWidth: 200 }}>
              <HugeiconsIcon
                icon={Search01Icon}
                size={16}
                color="var(--text-muted)"
                style={{
                  position: "absolute",
                  left: 12,
                  top: "50%",
                  transform: "translateY(-50%)",
                  pointerEvents: "none",
                }}
              />
              <input
                type="search"
                className="input"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search templates…"
                aria-label="Search templates"
                style={{ paddingLeft: 36, minHeight: 38, fontSize: 13.5 }}
              />
            </div>

            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                color: "var(--text-muted)",
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              <HugeiconsIcon icon={FilterIcon} size={15} /> Filters
            </span>

            <select
              aria-label="Filter by price"
              className="input"
              value={priceFilter}
              onChange={(event) =>
                resetToFirstPage(() => setPriceFilter(event.target.value))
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
              onChange={(event) => resetToFirstPage(() => setOrdering(event.target.value))}
              style={{ width: "auto", minHeight: 38, padding: "6px 30px 6px 12px", fontSize: 13.5 }}
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              fontSize: 13,
              color: "var(--text-muted)",
            }}
          >
            {templatesFetching && !templatesLoading && (
              <HugeiconsIcon icon={Loading03Icon} size={14} className="spin" />
            )}
            {!templatesLoading && !templatesError && (
              <span>
                {total} {total === 1 ? "template" : "templates"}
                {search ? ` for “${search}”` : ""}
              </span>
            )}
          </div>
        </div>

        {/* Marketplace grid */}
        {templatesLoading ? (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 270px), 1fr))",
              gap: 20,
            }}
          >
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={index}
                style={{
                  borderRadius: 14,
                  border: "1px solid var(--border)",
                  background: "var(--surface-900)",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    height: 160,
                    background: "var(--surface-850)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    size={22}
                    className="spin"
                    color="var(--text-muted)"
                  />
                </div>
                <div style={{ padding: 16, display: "grid", gap: 10 }}>
                  <div style={{ height: 14, width: "65%", background: "var(--surface-850)", borderRadius: 6 }} />
                  <div style={{ height: 12, width: "90%", background: "var(--surface-850)", borderRadius: 6 }} />
                  <div style={{ height: 12, width: "45%", background: "var(--surface-850)", borderRadius: 6 }} />
                </div>
              </div>
            ))}
          </div>
        ) : templatesError ? (
          <div
            style={{
              textAlign: "center",
              padding: "56px 20px",
              background: "var(--surface-900)",
              borderRadius: 14,
              border: "1px solid var(--border)",
            }}
          >
            <HugeiconsIcon icon={AlertCircleIcon} size={36} color="var(--text-muted)" />
            <h2 style={{ fontSize: 18, fontWeight: 700, margin: "12px 0 6px" }}>
              Could not load templates
            </h2>
            <p style={{ color: "var(--text-muted)", fontSize: 14, margin: "0 0 16px" }}>
              Check your connection and try again.
            </p>
            <button type="button" className="btn btn-secondary" onClick={() => refetchTemplates()}>
              <HugeiconsIcon icon={Refresh01Icon} size={15} /> Try again
            </button>
          </div>
        ) : templates.length === 0 ? (
          <div
            style={{
              textAlign: "center",
              padding: "64px 20px",
              background: "var(--surface-900)",
              borderRadius: 14,
              border: "1px solid var(--border)",
            }}
          >
            <div
              style={{
                width: 64,
                height: 64,
                margin: "0 auto 14px",
                borderRadius: "50%",
                background: "var(--surface-850)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <HugeiconsIcon icon={PaintBoardIcon} size={30} color="var(--text-muted)" />
            </div>
            <h2 style={{ fontSize: 18, fontWeight: 750, margin: "0 0 6px" }}>
              No templates found
            </h2>
            <p style={{ color: "var(--text-muted)", fontSize: 14, margin: "0 0 16px" }}>
              Try a different search, category or price filter.
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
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
              <Link
                href="/dashboard/templates/new"
                className="btn btn-primary"
                style={{ textDecoration: "none" }}
              >
                <HugeiconsIcon icon={Upload04Icon} size={15} /> Upload a template
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 270px), 1fr))",
                gap: 20,
              }}
            >
              {templates.map((template) => (
                <StoreTemplateCard
                  key={template.id}
                  template={template}
                  storeId={storeId}
                  isApplied={
                    appliedTemplateId === template.id ||
                    appliedTemplateSlug === template.slug
                  }
                />
              ))}
            </div>

            {(hasPrev || hasNext) && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 12,
                  marginTop: 32,
                }}
              >
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!hasPrev || page <= 1}
                  onClick={() => {
                    setPage((current) => Math.max(1, current - 1));
                    if (typeof window !== "undefined") {
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }
                  }}
                >
                  <HugeiconsIcon icon={ArrowLeft02Icon} size={15} /> Previous
                </button>
                <span style={{ fontSize: 13, color: "var(--text-muted)", fontWeight: 550 }}>
                  Page {page}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!hasNext}
                  onClick={() => {
                    setPage((current) => current + 1);
                    if (typeof window !== "undefined") {
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }
                  }}
                >
                  Next <HugeiconsIcon icon={ArrowRight02Icon} size={15} />
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

function StoreTemplateCard({
  template,
  storeId,
  isApplied,
}: {
  template: Template;
  storeId: string;
  isApplied: boolean;
}) {
  const owned = template.is_purchased && !template.is_author;
  const priceLabel = formatTemplatePrice(template.price, template.currency);

  return (
    <Link
      href={`/dashboard/stores/${storeId}/templates/${template.slug}`}
      style={{
        display: "flex",
        flexDirection: "column",
        background: "var(--surface-900)",
        border: isApplied
          ? "1px solid var(--brand-solid)"
          : "1px solid var(--border)",
        borderRadius: 14,
        overflow: "hidden",
        textDecoration: "none",
        color: "inherit",
        transition: "transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease",
      }}
      onMouseEnter={(event) => {
        event.currentTarget.style.transform = "translateY(-3px)";
        event.currentTarget.style.boxShadow = "0 14px 30px rgba(16, 22, 31, 0.12)";
      }}
      onMouseLeave={(event) => {
        event.currentTarget.style.transform = "translateY(0)";
        event.currentTarget.style.boxShadow = "none";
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
            <HugeiconsIcon icon={PaintBoardIcon} size={38} />
          </div>
        )}

        <div
          style={{
            position: "absolute",
            top: 9,
            left: 9,
            display: "flex",
            gap: 5,
            flexWrap: "wrap",
            maxWidth: "calc(100% - 18px)",
          }}
        >
          {isApplied && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "4px 8px",
                borderRadius: 7,
                background: "var(--brand-solid)",
                color: "var(--on-brand-solid)",
                fontSize: 11,
                fontWeight: 700,
              }}
            >
              <HugeiconsIcon icon={CheckmarkCircle02Icon} size={11} /> Applied
            </span>
          )}
          {template.is_author && (
            <span
              style={{
                padding: "4px 8px",
                borderRadius: 7,
                background: "rgba(16, 22, 31, 0.82)",
                color: "#fff",
                fontSize: 11,
                fontWeight: 650,
              }}
            >
              Yours
            </span>
          )}
          {owned && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "4px 8px",
                borderRadius: 7,
                background: "rgba(16, 22, 31, 0.82)",
                color: "#fff",
                fontSize: 11,
                fontWeight: 650,
              }}
            >
              <HugeiconsIcon icon={Tick02Icon} size={11} /> Owned
            </span>
          )}
          {template.is_featured && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "4px 8px",
                borderRadius: 7,
                background: "rgba(16, 22, 31, 0.82)",
                color: "#fff",
                fontSize: 11,
                fontWeight: 650,
              }}
            >
              <HugeiconsIcon icon={SparklesIcon} size={11} /> Featured
            </span>
          )}
        </div>

        {template.is_verified && (
          <span
            style={{
              position: "absolute",
              top: 9,
              right: 9,
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "4px 8px",
              borderRadius: 7,
              background: "rgba(63, 158, 82, 0.94)",
              color: "#fff",
              fontSize: 11,
              fontWeight: 650,
            }}
          >
            <HugeiconsIcon icon={Tick02Icon} size={11} /> Verified
          </span>
        )}
      </div>

      <div style={{ padding: 16, display: "flex", flexDirection: "column", flex: 1 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontSize: 11,
            fontWeight: 650,
            textTransform: "uppercase",
            letterSpacing: "0.05em",
            color: "var(--text-muted)",
            marginBottom: 6,
          }}
        >
          <span>{TEMPLATE_CATEGORY_LABELS[template.category] ?? template.category}</span>
          <span aria-hidden="true">·</span>
          <span>{TEMPLATE_TYPE_LABELS[template.template_type] ?? template.template_type}</span>
        </div>

        <h3
          className="font-display"
          style={{
            fontSize: 16.5,
            fontWeight: 750,
            lineHeight: 1.3,
            margin: "0 0 5px",
            color: "var(--text-primary)",
          }}
        >
          {template.name}
        </h3>
        <p
          style={{
            fontSize: 13,
            lineHeight: 1.5,
            color: "var(--text-secondary)",
            margin: "0 0 12px",
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            minHeight: 39,
          }}
        >
          {template.description || "A storefront template for Koraa."}
        </p>

        <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "0 0 12px" }}>
          by {templateAuthorName(template)}
        </p>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            fontSize: 12,
            color: "var(--text-muted)",
            marginBottom: 12,
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <HugeiconsIcon icon={Download01Icon} size={13} /> {template.downloads}
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <HugeiconsIcon icon={StarIcon} size={13} />
            {Number(template.rating_average || 0).toFixed(1)}
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <HugeiconsIcon icon={PaintBoardIcon} size={13} />
            {template.installations} active
          </span>
        </div>

        <div
          style={{
            marginTop: "auto",
            paddingTop: 12,
            borderTop: "1px solid var(--border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <span
            style={{
              fontSize: 15,
              fontWeight: 750,
              color: template.is_free ? "var(--success-text)" : "var(--brand-text)",
            }}
          >
            {priceLabel}
          </span>
          <span
            style={{
              fontSize: 13,
              fontWeight: 650,
              color: "var(--brand-text)",
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
            }}
          >
            {isApplied ? "Manage" : "View & apply"}{" "}
            <HugeiconsIcon icon={ArrowRight02Icon} size={13} />
          </span>
        </div>
      </div>
    </Link>
  );
}

function UploadRow({
  template,
  storeId,
  isApplied,
}: {
  template: Template;
  storeId: string;
  isApplied: boolean;
}) {
  const scanOk = template.scan_status === "clean";
  const statusLabel = TEMPLATE_STATUS_LABELS[template.status] ?? template.status;

  return (
    <Link
      href={`/dashboard/stores/${storeId}/templates/${template.slug}`}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: 12,
        borderRadius: 12,
        border: isApplied
          ? "1px solid var(--brand-solid)"
          : "1px solid var(--border)",
        background: "var(--surface-900)",
        textDecoration: "none",
        color: "inherit",
        flexWrap: "wrap",
      }}
    >
      <div
        style={{
          width: 78,
          height: 52,
          borderRadius: 8,
          overflow: "hidden",
          background: "var(--surface-850)",
          border: "1px solid var(--border)",
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {template.thumbnail ? (
          <img
            src={template.thumbnail}
            alt=""
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
        ) : (
          <HugeiconsIcon icon={PaintBoardIcon} size={20} color="var(--text-muted)" />
        )}
      </div>

      <div style={{ flex: 1, minWidth: 180 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontWeight: 700, fontSize: 14.5 }}>{template.name}</span>
          {isApplied && (
            <span className="badge badge-brand">
              <HugeiconsIcon icon={CheckmarkCircle02Icon} size={11} /> Applied
            </span>
          )}
          <span className={scanOk ? "badge badge-success" : "badge badge-danger"}>
            <HugeiconsIcon icon={ShieldIcon} size={11} />
            {SCAN_STATUS_LABELS[template.scan_status] ?? template.scan_status}
          </span>
          <span
            className={
              template.status === "rejected"
                ? "badge badge-danger"
                : "badge badge-warning"
            }
          >
            {statusLabel}
          </span>
        </div>
        <div style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 4 }}>
          {formatTemplatePrice(template.price, template.currency)} ·{" "}
          {template.scan_status === "rejected"
            ? "Fix the package and upload a new version to apply it."
            : "Private until Koraa approves it — you can still apply it to your own stores."}
        </div>
      </div>

      <span
        className="btn btn-secondary btn-sm"
        style={{ textDecoration: "none", flexShrink: 0 }}
      >
        Open <HugeiconsIcon icon={ArrowRight02Icon} size={13} />
      </span>
    </Link>
  );
}
