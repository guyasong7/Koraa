"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  ArrowRight01Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  File01Icon,
  Megaphone01Icon,
  RefreshIcon,
  Settings01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { adsApi } from "@/lib/adsApi";
import type { AdsAdminRequest, AdsRequestUpdatePayload } from "@/lib/adsTypes";
import { apiErrorMessage } from "@/lib/apiErrors";
import { toast } from "@/lib/toast";
import {
  EmptyState,
  FormField,
  InlineAlert,
  KeyValue,
  LoadingBlock,
  MediaPreview,
  Modal,
  Pagination,
  SpinIcon,
  ToneBadge,
  approvalStatusMeta,
  callToActionLabel,
  campaignStatusMeta,
  destinationTypeLabel,
  formatDateTime,
  formatMoney,
  fromLocalInput,
  placementLabel,
  requestStatusMeta,
  toLocalInput,
} from "../AdsUi";
import {
  ALL_PLACEMENT_KEYS,
  CALL_TO_ACTION_OPTIONS,
  REQUEST_STATUS_FILTERS,
  countryName,
  parseCountryInput,
  parseFormError,
  useDebouncedValue,
} from "../helpers";

const PAGE_SIZE = 10;

interface EditForm {
  name: string;
  headline: string;
  description: string;
  primary_text: string;
  call_to_action: string;
  country_codes: string;
  age_min: string;
  age_max: string;
  gender: string;
  placements: string[];
  duration_days: string;
  start_at: string;
  daily_limit: string;
  ad_budget: string;
  destination_url: string;
  identity_mode: string;
  seller_page_id: string;
  seller_instagram_user_id: string;
  seller_whatsapp_identity_id: string;
  seller_note: string;
  admin_note: string;
}

function editFormFrom(detail: AdsAdminRequest): EditForm {
  return {
    name: detail.name ?? "",
    headline: detail.headline ?? "",
    description: detail.description ?? "",
    primary_text: detail.primary_text ?? "",
    call_to_action: detail.call_to_action ?? "LEARN_MORE",
    country_codes: (detail.country_codes ?? []).join(", "),
    age_min: String(detail.age_min ?? 18),
    age_max: String(detail.age_max ?? 65),
    gender: detail.gender ?? "all",
    placements: [...(detail.placements ?? [])],
    duration_days: String(detail.duration_days ?? 7),
    start_at: toLocalInput(detail.start_at),
    daily_limit: detail.daily_limit ?? "",
    ad_budget: detail.ad_budget ?? "",
    destination_url: detail.destination_url ?? "",
    identity_mode: detail.identity_mode ?? "koraa_managed",
    seller_page_id: detail.seller_page_id ?? "",
    seller_instagram_user_id: detail.seller_instagram_user_id ?? "",
    seller_whatsapp_identity_id: detail.seller_whatsapp_identity_id ?? "",
    seller_note: detail.seller_note ?? "",
    admin_note: detail.admin_note ?? "",
  };
}

export default function AdminRequests({
  initialRequestId,
  onInitialRequestHandled,
  onOpenCampaign,
}: {
  initialRequestId?: string | null;
  onInitialRequestHandled?: () => void;
  onOpenCampaign?: (campaignId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const search = useDebouncedValue(searchInput.trim(), 350);
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState<string | null>(initialRequestId ?? null);
  const [acting, setActing] = useState("");
  const [actionError, setActionError] = useState("");
  const [decisionReason, setDecisionReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [confirmLaunch, setConfirmLaunch] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [editTopError, setEditTopError] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    if (initialRequestId) {
      setDetailId(initialRequestId);
      onInitialRequestHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRequestId]);

  const listQuery = useQuery({
    queryKey: ["ads-admin", "requests", { status, search, page }],
    queryFn: () =>
      adsApi.admin
        .requests({
          status: status || undefined,
          search: search || undefined,
          page,
          page_size: PAGE_SIZE,
        })
        .then((r) => r.data),
  });

  const detailQuery = useQuery({
    queryKey: ["ads-admin", "request", detailId],
    queryFn: () => adsApi.admin.request(detailId as string).then((r) => r.data),
    enabled: Boolean(detailId),
  });

  const requests = listQuery.data?.results ?? [];
  const count = listQuery.data?.count ?? 0;
  const detail = detailQuery.data;

  async function refreshAll(id?: string | null) {
    const tasks = [
      queryClient.invalidateQueries({ queryKey: ["ads-admin", "requests"] }),
      queryClient.invalidateQueries({ queryKey: ["ads-admin", "overview"] }),
    ];
    if (id) {
      tasks.push(
        queryClient.invalidateQueries({ queryKey: ["ads-admin", "request", id] }),
      );
    }
    await Promise.all(tasks);
  }

  function openDetail(id: string) {
    setDetailId(id);
    setActionError("");
    setDecisionReason("");
    setReasonError("");
    setConfirmLaunch(false);
    setEditing(false);
    setEditForm(null);
    setEditErrors({});
    setEditTopError("");
  }

  function closeDetail() {
    setDetailId(null);
    setActionError("");
    setConfirmLaunch(false);
    setEditing(false);
    setEditForm(null);
    setEditErrors({});
    setEditTopError("");
  }

  async function decide(decision: "approve" | "request_changes" | "reject") {
    if (!detailId) return;
    if (decision !== "approve" && !decisionReason.trim()) {
      setReasonError(
        decision === "reject"
          ? "Tell the seller why this request was rejected."
          : "Tell the seller what needs to change.",
      );
      return;
    }
    setActing(decision);
    setActionError("");
    setReasonError("");
    try {
      await adsApi.admin.decideRequest(detailId, decision, decisionReason.trim());
      toast.success(
        decision === "approve"
          ? "Request approved"
          : decision === "reject"
            ? "Request rejected"
            : "Changes requested from seller",
      );
      setDecisionReason("");
      await refreshAll(detailId);
    } catch (err) {
      const parsed = parseFormError(err, "Could not save this decision.");
      setActionError(parsed.message);
    } finally {
      setActing("");
    }
  }

  async function handleLaunch() {
    if (!detailId) return;
    setActing("launch");
    setActionError("");
    try {
      const response = await adsApi.admin.launchRequest(detailId);
      const campaign = response.data;
      toast.success("Campaign created on Meta (paused) — resume it when ready");
      setConfirmLaunch(false);
      await refreshAll(detailId);
      void queryClient.invalidateQueries({ queryKey: ["ads-admin", "campaigns"] });
      onOpenCampaign?.(campaign.id);
    } catch (err) {
      const parsed = parseFormError(err, "Could not launch this request.");
      setActionError(parsed.message);
    } finally {
      setActing("");
    }
  }

  function startEditing() {
    if (!detail) return;
    setEditForm(editFormFrom(detail));
    setEditErrors({});
    setEditTopError("");
    setEditing(true);
  }

  function updateEdit<K extends keyof EditForm>(key: K, value: EditForm[K]) {
    setEditTopError("");
    setEditErrors((prev) => {
      if (!prev[key as string]) return prev;
      const next = { ...prev };
      delete next[key as string];
      return next;
    });
    setEditForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function toggleEditPlacement(key: string) {
    if (!editForm) return;
    const has = editForm.placements.includes(key);
    updateEdit(
      "placements",
      has
        ? editForm.placements.filter((item) => item !== key)
        : [...editForm.placements, key],
    );
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!detailId || !editForm) return;
    const errors: Record<string, string> = {};
    if (!editForm.headline.trim()) errors.headline = "Headline is required.";
    const countries = parseCountryInput(editForm.country_codes);
    if (countries.length === 0) errors.country_codes = "Add at least one country code.";
    if (editForm.placements.length === 0) {
      errors.placements = "Select at least one placement.";
    }
    const ageMin = Number(editForm.age_min);
    const ageMax = Number(editForm.age_max);
    if (!Number.isFinite(ageMin) || ageMin < 18 || ageMin > 65) {
      errors.age_min = "Minimum age must be between 18 and 65.";
    }
    if (!Number.isFinite(ageMax) || ageMax < 18 || ageMax > 65) {
      errors.age_max = "Maximum age must be between 18 and 65.";
    }
    if (!errors.age_min && !errors.age_max && ageMin > ageMax) {
      errors.age_max = "Maximum age cannot be lower than minimum age.";
    }
    const duration = Number(editForm.duration_days);
    if (!Number.isFinite(duration) || duration < 1 || duration > 90) {
      errors.duration_days = "Duration must be between 1 and 90 days.";
    }
    if (!editForm.ad_budget.trim() || !isValidNumber(editForm.ad_budget)) {
      errors.ad_budget = "Enter a valid ad budget.";
    }
    if (editForm.daily_limit.trim() && !isValidNumber(editForm.daily_limit)) {
      errors.daily_limit = "Enter a valid daily limit or leave it blank.";
    }
    if (!editForm.destination_url.trim()) {
      errors.destination_url = "Destination URL is required.";
    }
    if (Object.keys(errors).length > 0) {
      setEditErrors(errors);
      return;
    }

    const payload: AdsRequestUpdatePayload = {
      headline: editForm.headline.trim(),
      description: editForm.description.trim(),
      primary_text: editForm.primary_text.trim(),
      call_to_action: editForm.call_to_action,
      country_codes: countries,
      age_min: ageMin,
      age_max: ageMax,
      gender: editForm.gender as "all" | "men" | "women",
      placements: editForm.placements,
      duration_days: duration,
      start_at: fromLocalInput(editForm.start_at),
      daily_limit: editForm.daily_limit.trim() ? editForm.daily_limit.trim() : null,
      ad_budget: editForm.ad_budget.trim(),
      destination_url: editForm.destination_url.trim(),
      identity_mode: editForm.identity_mode as "koraa_managed" | "seller_owned",
      seller_page_id: editForm.seller_page_id.trim(),
      seller_instagram_user_id: editForm.seller_instagram_user_id.trim(),
      seller_whatsapp_identity_id: editForm.seller_whatsapp_identity_id.trim(),
      seller_note: editForm.seller_note.trim(),
      admin_note: editForm.admin_note.trim(),
    };
    if (editForm.name.trim()) payload.name = editForm.name.trim();

    setSavingEdit(true);
    setEditTopError("");
    setEditErrors({});
    try {
      await adsApi.admin.updateRequestSettings(detailId, payload);
      toast.success("Request settings updated");
      setEditing(false);
      setEditForm(null);
      await refreshAll(detailId);
    } catch (err) {
      const parsed = parseFormError(err, "Could not update this request.");
      setEditErrors(parsed.fields);
      setEditTopError(parsed.message);
    } finally {
      setSavingEdit(false);
    }
  }

  const busy = Boolean(acting);
  const canDecide =
    detail?.status === "pending_review" || detail?.status === "changes_requested";

  return (
    <div className="ads-stack">
      <div className="ads-section-head">
        <div>
          <h2>Ad requests</h2>
          <p>
            Review seller submissions, request changes, approve or reject, edit settings
            before launch, then publish to Meta as a paused campaign.
          </p>
        </div>
        <div className="ads-actions">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => {
              void listQuery.refetch();
              if (detailId) void detailQuery.refetch();
            }}
            disabled={listQuery.isFetching}
          >
            {listQuery.isFetching ? (
              <SpinIcon />
            ) : (
              <HugeiconsIcon icon={RefreshIcon} size={14} />
            )}
            Refresh
          </button>
        </div>
      </div>

      <div className="ads-toolbar">
        <label className="ads-field ads-field--narrow">
          <span className="ads-label">Status</span>
          <select
            className="ads-select"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            {REQUEST_STATUS_FILTERS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="ads-field">
          <span className="ads-label">Search</span>
          <input
            type="search"
            className="ads-input"
            placeholder="Request, headline, seller email or name"
            value={searchInput}
            onChange={(event) => {
              setSearchInput(event.target.value);
              setPage(1);
            }}
          />
        </label>
      </div>

      {listQuery.isLoading && !listQuery.data ? (
        <LoadingBlock label="Loading ad requests…" />
      ) : listQuery.isError && !listQuery.data ? (
        <InlineAlert
          tone="danger"
          action={
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => void listQuery.refetch()}
            >
              Try again
            </button>
          }
        >
          {apiErrorMessage(listQuery.error, "Could not load ad requests.")}
        </InlineAlert>
      ) : requests.length === 0 ? (
        <EmptyState
          icon={File01Icon}
          title={status || search ? "No requests match these filters" : "No ad requests yet"}
          description={
            status || search
              ? "Try another status or search term."
              : "Seller ad requests will appear here for review as soon as they are submitted."
          }
        />
      ) : (
        <>
          <div className="ads-list">
            {requests.map((request) => {
              const statusMeta = requestStatusMeta(request.status);
              return (
                <div className="ads-item-card" key={request.id}>
                  <div className="ads-item-card__head">
                    <div className="ads-media-row" style={{ minWidth: 0 }}>
                      <MediaPreview
                        mediaId={request.media?.id}
                        kind={request.media?.kind ?? "image"}
                        thumb
                      />
                      <div style={{ minWidth: 0 }}>
                        <h3 className="ads-item-card__title">
                          {request.name || request.headline}
                        </h3>
                        <p className="ads-item-card__sub">
                          {request.user.full_name} · {request.user.email}
                        </p>
                        <p className="ads-item-card__sub">{request.headline}</p>
                      </div>
                    </div>
                    <ToneBadge tone={statusMeta.tone}>{statusMeta.label}</ToneBadge>
                  </div>
                  <div className="ads-item-card__meta">
                    <span>
                      Destination:{" "}
                      <strong>{destinationTypeLabel(request.destination_type)}</strong>
                    </span>
                    <span>
                      Budget:{" "}
                      <strong>{formatMoney(request.ad_budget, request.currency)}</strong>
                    </span>
                    <span>
                      Total:{" "}
                      <strong>{formatMoney(request.total_cost, request.currency)}</strong>
                    </span>
                    <span>
                      Submitted:{" "}
                      <strong>
                        {formatDateTime(request.submitted_at ?? request.created_at)}
                      </strong>
                    </span>
                    {request.campaign_summary && (
                      <span>
                        Campaign:{" "}
                        <strong>
                          {campaignStatusMeta(request.campaign_summary.status).label}
                        </strong>
                      </span>
                    )}
                  </div>
                  <div className="ads-item-card__actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => openDetail(request.id)}
                    >
                      Review request
                      <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
                    </button>
                    {request.campaign_summary && onOpenCampaign && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => onOpenCampaign(request.campaign_summary!.id)}
                      >
                        Open campaign
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <Pagination
            page={page}
            count={count}
            pageSize={PAGE_SIZE}
            onPage={setPage}
          />
        </>
      )}

      <Modal
        open={Boolean(detailId)}
        title={detail?.name || detail?.headline || "Ad request"}
        subtitle={
          detail
            ? `${detail.user.full_name} · ${detail.user.email} · ${requestStatusMeta(detail.status).label}`
            : undefined
        }
        onClose={closeDetail}
        wide
        footer={
          detail ? (
            <div
              className="ads-actions"
              style={{ width: "100%", justifyContent: "space-between" }}
            >
              <div className="ads-actions">
                {detail.campaign && onOpenCampaign && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => {
                      const campaignId = detail.campaign!.id;
                      closeDetail();
                      onOpenCampaign(campaignId);
                    }}
                  >
                    Open campaign
                  </button>
                )}
              </div>
              <button type="button" className="btn btn-outline btn-sm" onClick={closeDetail}>
                Close
              </button>
            </div>
          ) : undefined
        }
      >
        {detailQuery.isLoading || (!detail && detailQuery.isFetching) ? (
          <LoadingBlock label="Loading request…" />
        ) : detailQuery.isError ? (
          <InlineAlert
            tone="danger"
            action={
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => void detailQuery.refetch()}
              >
                Retry
              </button>
            }
          >
            {apiErrorMessage(detailQuery.error, "Could not load this request.")}
          </InlineAlert>
        ) : detail ? (
          <div className="ads-stack">
            {detail.status === "rejected" && detail.latest_approval?.reason && (
              <InlineAlert tone="danger">
                <strong>Rejected:</strong> {detail.latest_approval.reason}
              </InlineAlert>
            )}
            {detail.status === "changes_requested" && detail.latest_approval?.reason && (
              <InlineAlert tone="warning">
                <strong>Changes requested:</strong> {detail.latest_approval.reason}
              </InlineAlert>
            )}
            {detail.latest_approval?.reviewer && (
              <span className="ads-hint">
                Last reviewed by {detail.latest_approval.reviewer.full_name} on{" "}
                {formatDateTime(detail.latest_approval.decided_at)}
              </span>
            )}
            {actionError && <InlineAlert tone="danger">{actionError}</InlineAlert>}

            {detail.campaign && (
              <div className="ads-review-block">
                <h4>Campaign</h4>
                <div className="ads-health-row">
                  <div>
                    <strong>{detail.campaign.name}</strong>
                    <span className="ads-hint" style={{ display: "block" }}>
                      Budget {formatMoney(detail.campaign.budget_total, detail.campaign.currency)} ·{" "}
                      Spent {formatMoney(detail.campaign.spent, detail.campaign.currency)} ·
                      Meta {detail.campaign.meta_campaign_id || "not created yet"}
                    </span>
                  </div>
                  <div className="ads-actions">
                    <ToneBadge tone={campaignStatusMeta(detail.campaign.status).tone}>
                      {campaignStatusMeta(detail.campaign.status).label}
                    </ToneBadge>
                    {onOpenCampaign && (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => {
                          const campaignId = detail.campaign!.id;
                          closeDetail();
                          onOpenCampaign(campaignId);
                        }}
                      >
                        Manage campaign
                        <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="ads-grid ads-grid--2">
              <div className="ads-review-block">
                <h4>Seller &amp; wallet</h4>
                <KeyValue
                  items={[
                    { label: "Seller", value: detail.user.full_name },
                    { label: "Email", value: detail.user.email },
                    { label: "Phone", value: detail.user.phone || "—" },
                    ...(detail.wallet_summary
                      ? [
                          {
                            label: "Available wallet",
                            value: formatMoney(
                              detail.wallet_summary.balance,
                              detail.wallet_summary.currency,
                            ),
                          },
                          {
                            label: "Reserved for campaigns",
                            value: formatMoney(
                              detail.wallet_summary.reserved_balance,
                              detail.wallet_summary.currency,
                            ),
                          },
                          {
                            label: "Total deposited",
                            value: formatMoney(
                              detail.wallet_summary.total_deposited,
                              detail.wallet_summary.currency,
                            ),
                          },
                          {
                            label: "Total spent",
                            value: formatMoney(
                              detail.wallet_summary.total_spent,
                              detail.wallet_summary.currency,
                            ),
                          },
                        ]
                      : [{ label: "Wallet", value: "No wallet yet" }]),
                  ]}
                />
                {detail.wallet_summary &&
                  Number(detail.wallet_summary.balance) < Number(detail.total_cost) && (
                    <InlineAlert tone="warning">
                      Seller&apos;s available balance (
                      {formatMoney(
                        detail.wallet_summary.balance,
                        detail.wallet_summary.currency,
                      )}
                      ) is below the total cost (
                      {formatMoney(detail.total_cost, detail.currency)}) — launching will be
                      refused until the wallet is topped up.
                    </InlineAlert>
                  )}
              </div>

              <div className="ads-review-block">
                <h4>Creative</h4>
                {detail.media ? (
                  <>
                    <MediaPreview
                      mediaId={detail.media.id}
                      kind={detail.media.kind}
                      controls
                    />
                    <span className="ads-hint">
                      {detail.media.original_name} ·{" "}
                      {detail.media.kind === "video" ? "Video" : "Image"} ·{" "}
                      {detail.media.width && detail.media.height
                        ? `${detail.media.width}×${detail.media.height}`
                        : ""}
                    </span>
                  </>
                ) : (
                  <span className="ads-hint">No creative attached.</span>
                )}
                <KeyValue
                  items={[
                    { label: "Headline", value: detail.headline, full: true },
                    { label: "Primary text", value: detail.primary_text || "—", full: true },
                    { label: "Description", value: detail.description || "—", full: true },
                    { label: "Call to action", value: callToActionLabel(detail.call_to_action) },
                  ]}
                />
              </div>

              <div className="ads-review-block">
                <h4>Destination</h4>
                <KeyValue
                  items={[
                    {
                      label: "Type",
                      value: destinationTypeLabel(detail.destination_type),
                    },
                    ...(detail.store
                      ? [{ label: "Store", value: detail.store.name }]
                      : []),
                    ...(detail.product
                      ? [{ label: "Product", value: detail.product.name }]
                      : []),
                    {
                      label: "URL",
                      value: <span className="ads-code">{detail.destination_url}</span>,
                      full: true,
                    },
                  ]}
                />
              </div>

              <div className="ads-review-block">
                <h4>Audience &amp; placements</h4>
                <KeyValue
                  items={[
                    {
                      label: "Countries",
                      value: detail.country_codes.length
                        ? detail.country_codes
                            .map((code) => `${code} (${countryName(code)})`)
                            .join(", ")
                        : "—",
                      full: true,
                    },
                    { label: "Age", value: `${detail.age_min}–${detail.age_max}` },
                    {
                      label: "Gender",
                      value:
                        detail.gender === "all"
                          ? "All genders"
                          : detail.gender === "men"
                            ? "Men"
                            : "Women",
                    },
                    {
                      label: "Placements",
                      value: detail.placements.length
                        ? detail.placements.map(placementLabel).join(", ")
                        : "—",
                      full: true,
                    },
                  ]}
                />
                {detail.placement_rows.length > 0 && (
                  <div className="ads-health-list">
                    {detail.placement_rows.map((row) => (
                      <div className="ads-health-row" key={row.id ?? row.key}>
                        <span>{row.label}</span>
                        <ToneBadge tone={row.is_available ? "success" : "warning"}>
                          {row.is_available ? "Available" : "Unavailable"}
                        </ToneBadge>
                        {!row.is_available && row.unavailable_reason && (
                          <span className="ads-hint" style={{ flexBasis: "100%" }}>
                            {row.unavailable_reason}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="ads-review-block">
                <h4>Identity &amp; compliance</h4>
                <KeyValue
                  items={[
                    {
                      label: "Identity mode",
                      value:
                        detail.identity_mode === "koraa_managed"
                          ? "Koraa-managed identity"
                          : "Seller-owned Meta assets",
                    },
                    {
                      label: "Rights confirmed",
                      value: detail.rights_confirmed ? "Yes" : "No",
                    },
                    {
                      label: "Policy confirmed",
                      value: detail.policy_confirmed ? "Yes" : "No",
                    },
                    ...(detail.identity_mode === "seller_owned"
                      ? [
                          {
                            label: "Seller Page ID",
                            value: detail.seller_page_id || "—",
                          },
                          {
                            label: "Seller Instagram ID",
                            value: detail.seller_instagram_user_id || "—",
                          },
                          {
                            label: "Seller WhatsApp ID",
                            value: detail.seller_whatsapp_identity_id || "—",
                          },
                        ]
                      : []),
                    { label: "Seller note", value: detail.seller_note || "—", full: true },
                    { label: "Admin note", value: detail.admin_note || "—", full: true },
                  ]}
                />
                {detail.meta_status && (
                  <div className="ads-badge-row">
                    <ToneBadge tone={detail.meta_status.configured ? "success" : "warning"}>
                      Meta {detail.meta_status.configured ? "configured" : "incomplete"}
                    </ToneBadge>
                    <ToneBadge tone={detail.meta_status.token_valid ? "success" : "danger"}>
                      Token {detail.meta_status.token_valid ? "valid" : "not validated"}
                    </ToneBadge>
                    <ToneBadge tone={detail.meta_status.page_ready ? "success" : "warning"}>
                      Page {detail.meta_status.page_ready ? "ready" : "missing"}
                    </ToneBadge>
                    <ToneBadge
                      tone={detail.meta_status.instagram_ready ? "success" : "neutral"}
                    >
                      Instagram {detail.meta_status.instagram_ready ? "ready" : "not set"}
                    </ToneBadge>
                    <ToneBadge
                      tone={detail.meta_status.whatsapp_flag_enabled ? "brand" : "neutral"}
                    >
                      WhatsApp Status{" "}
                      {detail.meta_status.whatsapp_flag_enabled ? "enabled" : "off"}
                    </ToneBadge>
                  </div>
                )}
              </div>

              <div className="ads-review-block">
                <h4>Budget &amp; schedule</h4>
                <KeyValue
                  items={[
                    {
                      label: "Ad budget",
                      value: formatMoney(detail.ad_budget, detail.currency),
                    },
                    {
                      label: "Service fee",
                      value: `${formatMoney(
                        detail.service_fee_amount,
                        detail.currency,
                      )} (${detail.service_fee_percent}%)`,
                    },
                    {
                      label: "Total cost",
                      value: formatMoney(detail.total_cost, detail.currency),
                    },
                    { label: "Duration", value: `${detail.duration_days} days` },
                    {
                      label: "Start",
                      value: detail.start_at
                        ? formatDateTime(detail.start_at)
                        : "Shortly after launch",
                    },
                    {
                      label: "Daily limit",
                      value: detail.daily_limit
                        ? formatMoney(detail.daily_limit, detail.currency)
                        : "No daily limit",
                    },
                  ]}
                />
              </div>
            </div>

            {detail.latest_approval && (
              <div className="ads-review-block">
                <h4>Latest review</h4>
                <div className="ads-health-row">
                  <div>
                    <strong>
                      {approvalStatusMeta(detail.latest_approval.status).label}
                    </strong>
                    {detail.latest_approval.reason && (
                      <span className="ads-hint" style={{ display: "block", marginTop: 3 }}>
                        {detail.latest_approval.reason}
                      </span>
                    )}
                  </div>
                  <span className="ads-hint">
                    {formatDateTime(detail.latest_approval.decided_at)}
                  </span>
                </div>
              </div>
            )}

            {canDecide && (
              <div className="ads-review-block">
                <h4>Review decision</h4>
                <FormField
                  label="Reason (required for changes requested or rejection)"
                  error={reasonError}
                  hint="Shown to the seller for changes requested and rejection."
                >
                  <textarea
                    className={`ads-textarea${reasonError ? " ads-textarea--error" : ""}`}
                    rows={3}
                    placeholder="What should the seller change, or why is this rejected?"
                    value={decisionReason}
                    onChange={(event) => {
                      setDecisionReason(event.target.value);
                      setReasonError("");
                    }}
                  />
                </FormField>
                <div className="ads-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void decide("approve")}
                    disabled={busy}
                  >
                    {acting === "approve" ? (
                      <SpinIcon />
                    ) : (
                      <HugeiconsIcon icon={CheckmarkCircle02Icon} size={14} />
                    )}
                    Approve
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => void decide("request_changes")}
                    disabled={busy}
                  >
                    {acting === "request_changes" ? <SpinIcon /> : null}
                    Request changes
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => void decide("reject")}
                    disabled={busy}
                  >
                    {acting === "reject" ? <SpinIcon /> : null}
                    <HugeiconsIcon icon={Cancel01Icon} size={14} />
                    Reject
                  </button>
                </div>
                <span className="ads-hint">
                  Approving does not publish the ad. After approval you can edit settings and
                  publish the campaign to Meta.
                </span>
              </div>
            )}

            <div className="ads-review-block">
              <h4>Settings</h4>
              {!editing ? (
                <>
                  <span className="ads-hint">
                    Edit copy, destination, audience, placements, identity settings, budget
                    or schedule before launch. Placements can be staged while Meta setup is
                    still being completed, but launch revalidates availability.
                  </span>
                  <div className="ads-actions">
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={startEditing}
                      disabled={detail.status === "rejected" || detail.status === "cancelled"}
                    >
                      <HugeiconsIcon icon={Settings01Icon} size={14} />
                      Edit settings
                    </button>
                  </div>
                </>
              ) : editForm ? (
                <form className="ads-form" onSubmit={(event) => void saveEdit(event)} noValidate>
                  {editTopError && <InlineAlert tone="danger">{editTopError}</InlineAlert>}
                  <div className="ads-form-grid">
                    <FormField label="Request name" error={editErrors.name}>
                      <input
                        className={`ads-input${editErrors.name ? " ads-input--error" : ""}`}
                        value={editForm.name}
                        onChange={(event) => updateEdit("name", event.target.value)}
                      />
                    </FormField>
                    <FormField label="Headline" error={editErrors.headline}>
                      <input
                        className={`ads-input${editErrors.headline ? " ads-input--error" : ""}`}
                        value={editForm.headline}
                        onChange={(event) => updateEdit("headline", event.target.value)}
                      />
                    </FormField>
                    <FormField label="Primary text" error={editErrors.primary_text} full>
                      <textarea
                        className={`ads-textarea${
                          editErrors.primary_text ? " ads-textarea--error" : ""
                        }`}
                        rows={3}
                        value={editForm.primary_text}
                        onChange={(event) => updateEdit("primary_text", event.target.value)}
                      />
                    </FormField>
                    <FormField label="Description" error={editErrors.description} full>
                      <textarea
                        className={`ads-textarea${
                          editErrors.description ? " ads-textarea--error" : ""
                        }`}
                        rows={2}
                        value={editForm.description}
                        onChange={(event) => updateEdit("description", event.target.value)}
                      />
                    </FormField>
                    <FormField label="Call to action" error={editErrors.call_to_action}>
                      <select
                        className={`ads-select${
                          editErrors.call_to_action ? " ads-select--error" : ""
                        }`}
                        value={editForm.call_to_action}
                        onChange={(event) => updateEdit("call_to_action", event.target.value)}
                      >
                        {CALL_TO_ACTION_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label="Destination URL" error={editErrors.destination_url}>
                      <input
                        className={`ads-input${
                          editErrors.destination_url ? " ads-input--error" : ""
                        }`}
                        value={editForm.destination_url}
                        onChange={(event) => updateEdit("destination_url", event.target.value)}
                      />
                    </FormField>
                    <FormField
                      label="Country codes"
                      error={editErrors.country_codes}
                      hint="Comma-separated 2-letter codes, e.g. CM, CI"
                    >
                      <input
                        className={`ads-input${
                          editErrors.country_codes ? " ads-input--error" : ""
                        }`}
                        value={editForm.country_codes}
                        onChange={(event) => updateEdit("country_codes", event.target.value)}
                      />
                    </FormField>
                    <FormField label="Gender" error={editErrors.gender}>
                      <select
                        className="ads-select"
                        value={editForm.gender}
                        onChange={(event) => updateEdit("gender", event.target.value)}
                      >
                        <option value="all">All genders</option>
                        <option value="men">Men</option>
                        <option value="women">Women</option>
                      </select>
                    </FormField>
                    <FormField label="Minimum age" error={editErrors.age_min}>
                      <input
                        type="number"
                        min={18}
                        max={65}
                        className={`ads-input${
                          editErrors.age_min ? " ads-input--error" : ""
                        }`}
                        value={editForm.age_min}
                        onChange={(event) => updateEdit("age_min", event.target.value)}
                      />
                    </FormField>
                    <FormField label="Maximum age" error={editErrors.age_max}>
                      <input
                        type="number"
                        min={18}
                        max={65}
                        className={`ads-input${
                          editErrors.age_max ? " ads-input--error" : ""
                        }`}
                        value={editForm.age_max}
                        onChange={(event) => updateEdit("age_max", event.target.value)}
                      />
                    </FormField>
                    <FormField label="Duration (days)" error={editErrors.duration_days}>
                      <input
                        type="number"
                        min={1}
                        max={90}
                        className={`ads-input${
                          editErrors.duration_days ? " ads-input--error" : ""
                        }`}
                        value={editForm.duration_days}
                        onChange={(event) => updateEdit("duration_days", event.target.value)}
                      />
                    </FormField>
                    <FormField label="Start time (optional)" optional error={editErrors.start_at}>
                      <input
                        type="datetime-local"
                        className="ads-input"
                        value={editForm.start_at}
                        onChange={(event) => updateEdit("start_at", event.target.value)}
                      />
                    </FormField>
                    <FormField label="Ad budget (XAF)" error={editErrors.ad_budget}>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        className={`ads-input${
                          editErrors.ad_budget ? " ads-input--error" : ""
                        }`}
                        value={editForm.ad_budget}
                        onChange={(event) => updateEdit("ad_budget", event.target.value)}
                      />
                    </FormField>
                    <FormField
                      label="Daily limit (XAF)"
                      optional
                      error={editErrors.daily_limit}
                      hint="Leave blank for no daily limit."
                    >
                      <input
                        type="number"
                        min={1}
                        step={1}
                        className={`ads-input${
                          editErrors.daily_limit ? " ads-input--error" : ""
                        }`}
                        value={editForm.daily_limit}
                        onChange={(event) => updateEdit("daily_limit", event.target.value)}
                      />
                    </FormField>
                    <FormField label="Identity mode">
                      <select
                        className="ads-select"
                        value={editForm.identity_mode}
                        onChange={(event) => updateEdit("identity_mode", event.target.value)}
                      >
                        <option value="koraa_managed">Koraa-managed identity</option>
                        <option value="seller_owned">Seller-owned Meta assets</option>
                      </select>
                    </FormField>
                    <FormField label="Seller Page ID" optional error={editErrors.seller_page_id}>
                      <input
                        className="ads-input"
                        value={editForm.seller_page_id}
                        onChange={(event) => updateEdit("seller_page_id", event.target.value)}
                      />
                    </FormField>
                    <FormField
                      label="Seller Instagram user ID"
                      optional
                      error={editErrors.seller_instagram_user_id}
                    >
                      <input
                        className="ads-input"
                        value={editForm.seller_instagram_user_id}
                        onChange={(event) =>
                          updateEdit("seller_instagram_user_id", event.target.value)
                        }
                      />
                    </FormField>
                    <FormField
                      label="Seller WhatsApp identity ID"
                      optional
                      error={editErrors.seller_whatsapp_identity_id}
                    >
                      <input
                        className="ads-input"
                        value={editForm.seller_whatsapp_identity_id}
                        onChange={(event) =>
                          updateEdit("seller_whatsapp_identity_id", event.target.value)
                        }
                      />
                    </FormField>
                    <div className="ads-field ads-span-full">
                      <span className="ads-label">Placements</span>
                      <div className="ads-chip-grid">
                        {ALL_PLACEMENT_KEYS.map((option) => {
                          const checked = editForm.placements.includes(option.key);
                          return (
                            <label className="ads-check" key={option.key}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleEditPlacement(option.key)}
                              />
                              <span>{option.label}</span>
                            </label>
                          );
                        })}
                      </div>
                      <span className="ads-hint">
                        Placements can be staged while Meta setup is still being completed.
                      </span>
                      {editErrors.placements && (
                        <p className="ads-field-error">{editErrors.placements}</p>
                      )}
                    </div>
                    <FormField label="Seller note" optional error={editErrors.seller_note} full>
                      <textarea
                        className="ads-textarea"
                        rows={2}
                        value={editForm.seller_note}
                        onChange={(event) => updateEdit("seller_note", event.target.value)}
                      />
                    </FormField>
                    <FormField label="Admin note" optional error={editErrors.admin_note} full>
                      <textarea
                        className="ads-textarea"
                        rows={2}
                        value={editForm.admin_note}
                        onChange={(event) => updateEdit("admin_note", event.target.value)}
                      />
                    </FormField>
                  </div>
                  <div className="ads-actions">
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      disabled={savingEdit}
                    >
                      {savingEdit ? <SpinIcon /> : null}
                      {savingEdit ? "Saving…" : "Save settings"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => {
                        setEditing(false);
                        setEditForm(null);
                        setEditErrors({});
                        setEditTopError("");
                      }}
                      disabled={savingEdit}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : null}
            </div>

            {detail.can_launch && (
              <div className="ads-review-block">
                <h4>Publish to Meta</h4>
                {!confirmLaunch ? (
                  <>
                    <span className="ads-hint">
                      Publishing reserves{" "}
                      <strong>
                        {formatMoney(
                          Number(detail.ad_budget) + Number(detail.service_fee_amount),
                          detail.currency,
                        )}
                      </strong>{" "}
                      from the seller&apos;s wallet, creates the campaign hierarchy on Meta as
                      PAUSED, and queues activation. The campaign will not spend until you
                      resume it.
                    </span>
                    <div className="ads-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => setConfirmLaunch(true)}
                        disabled={busy}
                      >
                        <HugeiconsIcon icon={Megaphone01Icon} size={14} />
                        Publish campaign to Meta
                      </button>
                    </div>
                  </>
                ) : (
                  <InlineAlert
                    tone="warning"
                    action={
                      <div className="ads-actions">
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => setConfirmLaunch(false)}
                          disabled={busy}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => void handleLaunch()}
                          disabled={busy}
                        >
                          {acting === "launch" ? (
                            <SpinIcon />
                          ) : (
                            <HugeiconsIcon icon={Tick02Icon} size={14} />
                          )}
                          {acting === "launch"
                            ? "Publishing…"
                            : "Confirm and reserve budget"}
                        </button>
                      </div>
                    }
                  >
                    Reserve the campaign budget and service fee now? The Meta campaign, ad
                    set, creative and ad are created PAUSED, and you must resume the campaign
                    before it can deliver.
                  </InlineAlert>
                )}
              </div>
            )}

            {detail.status === "launched" && !detail.campaign && (
              <InlineAlert tone="neutral">
                <HugeiconsIcon
                  icon={Alert02Icon}
                  size={15}
                  style={{ verticalAlign: "-2px", marginRight: 6 }}
                />
                This request is marked launched, but no campaign record was found.
              </InlineAlert>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function isValidNumber(value: string): boolean {
  const num = Number(value.trim());
  return Number.isFinite(num) && num > 0;
}
