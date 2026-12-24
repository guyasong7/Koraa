"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Megaphone01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { adsApi } from "@/lib/adsApi";
import type { AdsRequest } from "@/lib/adsTypes";
import { apiErrorMessage } from "@/lib/apiErrors";
import { toast } from "@/lib/toast";
import {
  EmptyState,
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
  destinationTypeLabel,
  formatDateTime,
  formatMoney,
  placementLabel,
  requestStatusMeta,
} from "./AdsUi";
import { REQUEST_STATUS_FILTERS, countryName, parseFormError } from "./helpers";

const PAGE_SIZE = 10;

export default function SellerRequests({
  initialRequestId,
  onInitialRequestHandled,
  onCreate,
  onOpenCampaign,
}: {
  initialRequestId?: string | null;
  onInitialRequestHandled?: () => void;
  onCreate: () => void;
  onOpenCampaign?: (campaignId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState<string | null>(initialRequestId ?? null);
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    if (initialRequestId) {
      setDetailId(initialRequestId);
      onInitialRequestHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRequestId]);

  const listQuery = useQuery({
    queryKey: ["ads", "requests", { status, page }],
    queryFn: () =>
      adsApi
        .requests({
          status: status || undefined,
          page,
          page_size: PAGE_SIZE,
        })
        .then((r) => r.data),
  });

  const detailQuery = useQuery({
    queryKey: ["ads", "request", detailId],
    queryFn: () => adsApi.request(detailId as string).then((r) => r.data),
    enabled: Boolean(detailId),
  });

  const requests = listQuery.data?.results ?? [];
  const count = listQuery.data?.count ?? 0;
  const detail: AdsRequest | undefined = detailQuery.data;

  function openDetail(id: string) {
    setDetailId(id);
    setActionError("");
    setConfirmCancel(false);
  }

  function closeDetail() {
    setDetailId(null);
    setConfirmCancel(false);
    setActionError("");
  }

  async function handleCancel() {
    if (!detailId) return;
    setCancelling(true);
    setActionError("");
    try {
      const response = await adsApi.cancelRequest(detailId);
      toast.success("Ad request cancelled");
      setConfirmCancel(false);
      queryClient.setQueryData(["ads", "request", detailId], response.data);
      await queryClient.invalidateQueries({ queryKey: ["ads", "requests"] });
    } catch (err) {
      const parsed = parseFormError(err, "Could not cancel this request.");
      setActionError(parsed.message);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="ads-stack">
      <div className="ads-section-head">
        <div>
          <h2>Your ad requests</h2>
          <p>
            Follow each request from review to launch. Koraa may approve it, ask for
            changes, or reject it with a reason.
          </p>
        </div>
        <div className="ads-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={onCreate}>
            <HugeiconsIcon icon={Megaphone01Icon} size={15} />
            New ad request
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
      </div>

      {listQuery.isLoading && !listQuery.data ? (
        <LoadingBlock label="Loading your requests…" />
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
          {apiErrorMessage(listQuery.error, "Could not load your ad requests.")}
        </InlineAlert>
      ) : requests.length === 0 ? (
        <EmptyState
          icon={Megaphone01Icon}
          title={status ? "No requests with this status" : "No ad requests yet"}
          description={
            status
              ? "Try another status filter, or create a new ad request."
              : "Create your first ad request. Choose a product or website, add your creative and submit it for review."
          }
          action={
            <button type="button" className="btn btn-primary btn-sm" onClick={onCreate}>
              Create an ad request
            </button>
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
                        <h3 className="ads-item-card__title">{request.name}</h3>
                        <p className="ads-item-card__sub">{request.headline}</p>
                      </div>
                    </div>
                    <ToneBadge tone={statusMeta.tone}>{statusMeta.label}</ToneBadge>
                  </div>
                  <div className="ads-item-card__meta">
                    <span>
                      Destination: <strong>{destinationTypeLabel(request.destination_type)}</strong>
                    </span>
                    <span>
                      Budget: <strong>{formatMoney(request.ad_budget, request.currency)}</strong>
                    </span>
                    <span>
                      Total: <strong>{formatMoney(request.total_cost, request.currency)}</strong>
                    </span>
                    <span>
                      Submitted: <strong>{formatDateTime(request.submitted_at ?? request.created_at)}</strong>
                    </span>
                  </div>
                  <div className="ads-item-card__actions">
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => openDetail(request.id)}
                    >
                      View details
                      <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
                    </button>
                    {request.campaign_summary && onOpenCampaign && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => onOpenCampaign(request.campaign_summary!.id)}
                      >
                        View campaign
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
        title={detail?.name ?? "Ad request"}
        subtitle={
          detail
            ? `${requestStatusMeta(detail.status).label} · submitted ${formatDateTime(
                detail.submitted_at ?? detail.created_at,
              )}`
            : undefined
        }
        onClose={closeDetail}
        wide
        footer={
          detail ? (
            <div className="ads-actions" style={{ width: "100%", justifyContent: "space-between" }}>
              <div className="ads-actions">
                {detail.latest_approval && (
                  <ToneBadge tone={approvalStatusMeta(detail.latest_approval.status).tone}>
                    Review: {approvalStatusMeta(detail.latest_approval.status).label}
                  </ToneBadge>
                )}
              </div>
              <div className="ads-actions">
                {detail.campaign_summary && onOpenCampaign && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => {
                      const campaignId = detail.campaign_summary!.id;
                      closeDetail();
                      onOpenCampaign(campaignId);
                    }}
                  >
                    Open campaign
                  </button>
                )}
                <button type="button" className="btn btn-outline btn-sm" onClick={closeDetail}>
                  Close
                </button>
                {detail.can_cancel && !confirmCancel && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => setConfirmCancel(true)}
                  >
                    <HugeiconsIcon icon={Cancel01Icon} size={14} />
                    Cancel request
                  </button>
                )}
              </div>
            </div>
          ) : undefined
        }
      >
        {detailQuery.isLoading || (!detail && detailQuery.isFetching) ? (
          <LoadingBlock label="Loading request…" />
        ) : detailQuery.isError ? (
          <InlineAlert tone="danger">
            {apiErrorMessage(detailQuery.error, "Could not load this request.")}
          </InlineAlert>
        ) : detail ? (
          <div className="ads-stack">
            {detail.status === "rejected" && detail.latest_approval?.reason && (
              <InlineAlert tone="danger">
                <strong>Rejected:</strong> {detail.latest_approval.reason}
              </InlineAlert>
            )}
            {detail.status === "changes_requested" &&
              detail.latest_approval?.reason && (
                <InlineAlert tone="warning">
                  <strong>Changes requested:</strong>{" "}
                  {detail.latest_approval.reason}
                  <span className="ads-hint" style={{ display: "block", marginTop: 4 }}>
                    Submit a new request with the requested changes. Cancelling this one is
                    optional.
                  </span>
                </InlineAlert>
              )}
            {detail.admin_note && (
              <InlineAlert tone={detail.status === "rejected" ? "danger" : "neutral"}>
                <strong>Note from Koraa:</strong> {detail.admin_note}
              </InlineAlert>
            )}
            {actionError && <InlineAlert tone="danger">{actionError}</InlineAlert>}
            {confirmCancel && (
              <InlineAlert
                tone="warning"
                action={
                  <div className="ads-actions">
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setConfirmCancel(false)}
                      disabled={cancelling}
                    >
                      Keep request
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => void handleCancel()}
                      disabled={cancelling}
                    >
                      {cancelling ? <SpinIcon /> : null}
                      Yes, cancel request
                    </button>
                  </div>
                }
              >
                Cancel this request? You cannot undo this. If Koraa already launched it,
                cancellation will be refused — contact support instead.
              </InlineAlert>
            )}

            <div className="ads-grid ads-grid--2">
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
                    ...(detail.name
                      ? [{ label: "Request name", value: detail.name, full: true }]
                      : []),
                  ]}
                />
              </div>

              <div className="ads-review-block">
                <h4>Ad copy</h4>
                <KeyValue
                  items={[
                    { label: "Headline", value: detail.headline, full: true },
                    {
                      label: "Primary text",
                      value: detail.primary_text || "—",
                      full: true,
                    },
                    {
                      label: "Description",
                      value: detail.description || "—",
                      full: true,
                    },
                    {
                      label: "Call to action",
                      value: callToActionLabel(detail.call_to_action),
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
                      value:
                        detail.country_codes.length > 0
                          ? detail.country_codes
                              .map((code) => `${code} (${countryName(code)})`)
                              .join(", ")
                          : "—",
                      full: true,
                    },
                    {
                      label: "Age",
                      value: `${detail.age_min}–${detail.age_max}`,
                    },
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
                      value:
                        detail.placements.length > 0
                          ? detail.placements.map(placementLabel).join(", ")
                          : "—",
                      full: true,
                    },
                  ]}
                />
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
                    {
                      label: "Seller note",
                      value: detail.seller_note || "—",
                      full: true,
                    },
                  ]}
                />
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
                      value: `${formatMoney(detail.service_fee_amount, detail.currency)} (${detail.service_fee_percent}%)`,
                    },
                    {
                      label: "Total cost",
                      value: formatMoney(detail.total_cost, detail.currency),
                    },
                    {
                      label: "Duration",
                      value: `${detail.duration_days} days`,
                    },
                    {
                      label: "Start",
                      value: detail.start_at
                        ? formatDateTime(detail.start_at)
                        : "Shortly after approval",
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
                <h4>Review history</h4>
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

            {detail.status === "pending_review" && (
              <div className="ads-actions">
                <HugeiconsIcon
                  icon={Tick02Icon}
                  size={16}
                  color="var(--brand-text)"
                />
                <span className="ads-hint">
                  Koraa aims to review requests quickly. You can leave this page — we
                  will keep your request here.
                </span>
              </div>
            )}
            {detail.status === "approved" && !detail.campaign_summary && (
              <div className="ads-actions">
                <HugeiconsIcon
                  icon={CheckmarkCircle02Icon}
                  size={16}
                  color="var(--success)"
                />
                <span className="ads-hint">
                  Approved. Koraa is preparing to launch the campaign — you will see it
                  under Campaigns once it exists.
                </span>
              </div>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
