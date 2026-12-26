"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  ChartLineData01Icon,
  Megaphone01Icon,
  PauseCircleIcon,
  PlayCircleIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons";
import { adsApi } from "@/lib/adsApi";
import type { AdsSellerCampaign } from "@/lib/adsTypes";
import { apiErrorMessage } from "@/lib/apiErrors";
import { toast } from "@/lib/toast";
import {
  EmptyState,
  InlineAlert,
  KeyValue,
  LoadingBlock,
  Modal,
  Pagination,
  SpinIcon,
  ToneBadge,
  callToActionLabel,
  campaignStatusMeta,
  formatDate,
  formatDateTime,
  formatMoney,
  formatNumber,
  formatPercent,
} from "./AdsUi";
import { CAMPAIGN_STATUS_FILTERS, parseFormError } from "./helpers";

const PAGE_SIZE = 10;

function pauseReasonCopy(campaign: AdsSellerCampaign): string {
  if (campaign.status === "paused_daily_limit") {
    return "This campaign reached its daily spending limit and was paused automatically. It resumes on the next day — Koraa can also override the limit for today.";
  }
  if (campaign.status === "paused") {
    if (campaign.pause_reason === "seller") {
      return "You paused this campaign. Resume it whenever you are ready.";
    }
    return "Koraa support paused this campaign. Your ad will not spend until Koraa resumes it.";
  }
  return "";
}

export default function SellerCampaigns({
  initialCampaignId,
  onInitialCampaignHandled,
  onCreate,
}: {
  initialCampaignId?: string | null;
  onInitialCampaignHandled?: () => void;
  onCreate?: () => void;
}) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState<string | null>(
    initialCampaignId ?? null,
  );
  const [acting, setActing] = useState<string>("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    if (initialCampaignId) {
      setDetailId(initialCampaignId);
      onInitialCampaignHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCampaignId]);

  const listQuery = useQuery({
    queryKey: ["ads", "campaigns", { status, page }],
    queryFn: () =>
      adsApi
        .campaigns({
          status: status || undefined,
          page,
          page_size: PAGE_SIZE,
        })
        .then((r) => r.data),
  });

  const detailQuery = useQuery({
    queryKey: ["ads", "campaign", detailId],
    queryFn: () => adsApi.campaign(detailId as string).then((r) => r.data),
    enabled: Boolean(detailId),
  });

  const campaigns = listQuery.data?.results ?? [];
  const count = listQuery.data?.count ?? 0;
  const detail = detailQuery.data;

  function openDetail(id: string) {
    setDetailId(id);
    setActionError("");
  }

  function closeDetail() {
    setDetailId(null);
    setActionError("");
  }

  async function runAction(id: string, action: "pause" | "resume") {
    setActing(`${id}:${action}`);
    setActionError("");
    try {
      const response =
        action === "pause"
          ? await adsApi.pauseCampaign(id)
          : await adsApi.resumeCampaign(id);
      toast.success(action === "pause" ? "Campaign paused" : "Campaign resumed");
      queryClient.setQueryData(["ads", "campaign", id], response.data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["ads", "campaigns"] }),
        queryClient.invalidateQueries({ queryKey: ["ads", "overview"] }),
      ]);
    } catch (err) {
      const message = parseFormError(
        err,
        action === "pause"
          ? "Could not pause this campaign."
          : "Could not resume this campaign.",
      ).message;
      if (detailId === id) setActionError(message);
      else toast.error(message);
    } finally {
      setActing("");
    }
  }

  const spentPct = detail
    ? Math.max(
        0,
        Math.min(
          100,
          (Number(detail.spent) / Math.max(1, Number(detail.budget_total))) * 100,
        ),
      )
    : 0;
  const remainingPct = detail
    ? Math.max(
        0,
        Math.min(
          100,
          (Number(detail.remaining_budget) / Math.max(1, Number(detail.budget_total))) *
            100,
        ),
      )
    : 0;

  return (
    <div className="ads-stack">
      <div className="ads-section-head">
        <div>
          <h2>Your campaigns</h2>
          <p>
            Track delivery, spend and results for campaigns Koraa has launched. Pause or
            resume a campaign when it is safe to do so.
          </p>
        </div>
        {onCreate && (
          <div className="ads-actions">
            <button type="button" className="btn btn-outline btn-sm" onClick={onCreate}>
              <HugeiconsIcon icon={Megaphone01Icon} size={15} />
              New ad request
            </button>
          </div>
        )}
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
            {CAMPAIGN_STATUS_FILTERS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {listQuery.isLoading && !listQuery.data ? (
        <LoadingBlock label="Loading your campaigns…" />
      ) : listQuery.isError && !listQuery.data ? (
        <InlineAlert
          tone="danger"
          action={
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => void listQuery.refetch()}
            >
              Retry
            </button>
          }
        >
          {apiErrorMessage(listQuery.error, "Could not load your campaigns.")}
        </InlineAlert>
      ) : campaigns.length === 0 ? (
        <EmptyState
          icon={ChartLineData01Icon}
          title={status ? "No campaigns with this status" : "No campaigns yet"}
          description={
            status
              ? "Try another status filter."
              : "Once Koraa approves and launches one of your ad requests, its campaign appears here with delivery and spend reporting."
          }
          action={
            onCreate ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={onCreate}>
                Create an ad request
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="ads-list">
            {campaigns.map((campaign) => {
              const meta = campaignStatusMeta(campaign.status);
              const pauseBusy = acting === `${campaign.id}:pause`;
              const resumeBusy = acting === `${campaign.id}:resume`;
              return (
                <div className="ads-item-card" key={campaign.id}>
                  <div className="ads-item-card__head">
                    <div style={{ minWidth: 0 }}>
                      <h3 className="ads-item-card__title">{campaign.name}</h3>
                      <p className="ads-item-card__sub">
                        {campaign.published_at
                          ? `Published ${formatDate(campaign.published_at)}`
                          : `Created ${formatDate(campaign.created_at)}`}
                        {campaign.delivery_status
                          ? ` · Delivery: ${campaign.delivery_status}`
                          : ""}
                      </p>
                    </div>
                    <ToneBadge tone={meta.tone}>{meta.label}</ToneBadge>
                  </div>
                  <div className="ads-item-card__meta">
                    <span>
                      Budget: <strong>{formatMoney(campaign.budget_total, campaign.currency)}</strong>
                    </span>
                    <span>
                      Spent: <strong>{formatMoney(campaign.spent, campaign.currency)}</strong>
                    </span>
                    <span>
                      Remaining: <strong>{formatMoney(campaign.remaining_budget, campaign.currency)}</strong>
                    </span>
                    <span>
                      Impressions: <strong>{formatNumber(campaign.impressions)}</strong>
                    </span>
                    <span>
                      Clicks: <strong>{formatNumber(campaign.clicks)}</strong>
                    </span>
                  </div>
                  <div className="ads-item-card__actions">
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => openDetail(campaign.id)}
                    >
                      View campaign
                      <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
                    </button>
                    {campaign.can_pause && (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => void runAction(campaign.id, "pause")}
                        disabled={Boolean(acting)}
                      >
                        {pauseBusy ? (
                          <SpinIcon />
                        ) : (
                          <HugeiconsIcon icon={PauseCircleIcon} size={14} />
                        )}
                        Pause
                      </button>
                    )}
                    {campaign.can_resume && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void runAction(campaign.id, "resume")}
                        disabled={Boolean(acting)}
                      >
                        {resumeBusy ? (
                          <SpinIcon />
                        ) : (
                          <HugeiconsIcon icon={PlayCircleIcon} size={14} />
                        )}
                        Resume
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
        title={detail?.name ?? "Campaign"}
        subtitle={detail ? campaignsSubtitle(detail) : undefined}
        onClose={closeDetail}
        wide
        footer={
          detail ? (
            <div
              className="ads-actions"
              style={{ width: "100%", justifyContent: "space-between" }}
            >
              <div className="ads-actions">
                {detail.can_pause && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => void runAction(detail.id, "pause")}
                    disabled={Boolean(acting)}
                  >
                    {acting === `${detail.id}:pause` ? (
                      <SpinIcon />
                    ) : (
                      <HugeiconsIcon icon={PauseCircleIcon} size={14} />
                    )}
                    Pause campaign
                  </button>
                )}
                {detail.can_resume && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void runAction(detail.id, "resume")}
                    disabled={Boolean(acting)}
                  >
                    {acting === `${detail.id}:resume` ? (
                      <SpinIcon />
                    ) : (
                      <HugeiconsIcon icon={PlayCircleIcon} size={14} />
                    )}
                    Resume campaign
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
          <LoadingBlock label="Loading campaign…" />
        ) : detailQuery.isError ? (
          <InlineAlert tone="danger">
            {apiErrorMessage(detailQuery.error, "Could not load this campaign.")}
          </InlineAlert>
        ) : detail ? (
          <div className="ads-stack">
            {detail.last_error && (
              <InlineAlert tone="danger">
                <strong>Campaign needs attention:</strong> {detail.last_error}
              </InlineAlert>
            )}
            {pauseReasonCopy(detail) && (
              <InlineAlert
                tone={
                  detail.status === "paused" && detail.pause_reason !== "seller"
                    ? "warning"
                    : "neutral"
                }
                role="status"
              >
                {pauseReasonCopy(detail)}
              </InlineAlert>
            )}
            {actionError && <InlineAlert tone="danger">{actionError}</InlineAlert>}

            <div className="ads-grid ads-grid--4">
              <div className="ads-stat">
                <span className="ads-stat__label">Impressions</span>
                <span className="ads-stat__value">{formatNumber(detail.impressions)}</span>
              </div>
              <div className="ads-stat">
                <span className="ads-stat__label">Clicks</span>
                <span className="ads-stat__value">{formatNumber(detail.clicks)}</span>
                <span className="ads-stat__sub">
                  {formatNumber(detail.link_clicks)} link clicks · CTR{" "}
                  {formatPercent(detail.ctr)}
                </span>
              </div>
              <div className="ads-stat">
                <span className="ads-stat__label">Spent</span>
                <span className="ads-stat__value">
                  {formatMoney(detail.spent, detail.currency)}
                </span>
                <span className="ads-stat__sub">
                  CPC {formatMoney(detail.cpc, detail.currency)}
                </span>
              </div>
              <div className="ads-stat">
                <span className="ads-stat__label">Remaining budget</span>
                <span className="ads-stat__value">
                  {formatMoney(detail.remaining_budget, detail.currency)}
                </span>
                <span className="ads-stat__sub">
                  of {formatMoney(detail.budget_total, detail.currency)}
                </span>
              </div>
            </div>

            <div className="ads-review-block">
              <h4>Budget usage</h4>
              <div className="ads-progress" aria-hidden="true">
                <div className="ads-progress__bar" style={{ width: `${spentPct}%` }} />
              </div>
              <div className="ads-item-card__meta">
                <span>
                  Spent: <strong>{formatMoney(detail.spent, detail.currency)}</strong>
                </span>
                <span>
                  Remaining:{" "}
                  <strong>{formatMoney(detail.remaining_budget, detail.currency)}</strong> (
                  {remainingPct.toFixed(0)}%)
                </span>
                <span>
                  Daily limit:{" "}
                  <strong>
                    {detail.daily_limit
                      ? formatMoney(detail.daily_limit, detail.currency)
                      : "No daily limit"}
                  </strong>
                </span>
              </div>
              {detail.budget && (
                <div className="ads-kv">
                  <div className="ads-kv__item">
                    <span className="ads-kv__label">Allocated</span>
                    <span className="ads-kv__value">
                      {formatMoney(detail.budget.allocated_amount, detail.budget.currency)}
                    </span>
                  </div>
                  <div className="ads-kv__item">
                    <span className="ads-kv__label">Spent</span>
                    <span className="ads-kv__value">
                      {formatMoney(detail.budget.spent_amount, detail.budget.currency)}
                    </span>
                  </div>
                  <div className="ads-kv__item">
                    <span className="ads-kv__label">Released</span>
                    <span className="ads-kv__value">
                      {formatMoney(detail.budget.released_amount, detail.budget.currency)}
                    </span>
                  </div>
                  <div className="ads-kv__item">
                    <span className="ads-kv__label">Budget status</span>
                    <span className="ads-kv__value">{detail.budget.status}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="ads-grid ads-grid--2">
              <div className="ads-review-block">
                <h4>Schedule &amp; delivery</h4>
                <KeyValue
                  items={[
                    { label: "Status", value: detail.status_display },
                    { label: "Meta status", value: detail.meta_status || "—" },
                    { label: "Delivery", value: detail.delivery_status || "—" },
                    {
                      label: "Meta account currency",
                      value: detail.meta_currency || detail.currency,
                    },
                    ...(detail.meta_currency && detail.meta_currency !== detail.currency
                      ? [
                          {
                            label: "FX rate (locked at launch)",
                            value: detail.fx_rate
                              ? `1 ${detail.fx_base_currency} = ${Number(
                                  detail.fx_rate,
                                ).toLocaleString("en-GB", {
                                  maximumFractionDigits: 8,
                                })} ${detail.fx_quote_currency}`
                              : "Not available",
                          },
                        ]
                      : []),
                    {
                      label: "Start",
                      value: detail.start_time ? formatDateTime(detail.start_time) : "—",
                    },
                    {
                      label: "End",
                      value: detail.end_time ? formatDateTime(detail.end_time) : "—",
                    },
                    {
                      label: "Published",
                      value: detail.published_at
                        ? formatDateTime(detail.published_at)
                        : "—",
                    },
                    {
                      label: "Last synced",
                      value: detail.last_synced_at
                        ? formatDateTime(detail.last_synced_at)
                        : "Not synced yet",
                    },
                    {
                      label: "Completed",
                      value: detail.completed_at
                        ? formatDateTime(detail.completed_at)
                        : "—",
                    },
                  ]}
                />
              </div>

              <div className="ads-review-block">
                <h4>Ad &amp; destination</h4>
                <KeyValue
                  items={[
                    ...(detail.request
                      ? [
                          { label: "Request", value: detail.request.name },
                          { label: "Headline", value: detail.request.headline },
                          {
                            label: "Destination URL",
                            value: (
                              <span className="ads-code">
                                {detail.request.destination_url}
                              </span>
                            ),
                            full: true,
                          },
                        ]
                      : []),
                    ...(detail.creative
                      ? [
                          {
                            label: "Creative",
                            value: `${detail.creative.kind === "video" ? "Video" : "Image"} · ${callToActionLabel(
                              detail.creative.call_to_action,
                            )}`,
                          },
                        ]
                      : []),
                  ]}
                />
              </div>
            </div>

            {detail.ad_set && (
              <div className="ads-review-block">
                <h4>Targeting &amp; optimization</h4>
                <KeyValue
                  items={[
                    { label: "Ad set status", value: detail.ad_set.effective_status || detail.ad_set.status },
                    { label: "Optimization goal", value: detail.ad_set.optimization_goal },
                    { label: "Billing event", value: detail.ad_set.billing_event },
                    {
                      label: "Auto-paused daily limit",
                      value: detail.ad_set.auto_paused_for_daily_limit ? "Yes" : "No",
                    },
                    {
                      label: "Lifetime budget",
                      value: formatMoney(
                        detail.ad_set.lifetime_budget_amount,
                        detail.ad_set.currency,
                      ),
                    },
                    {
                      label: "Targeting",
                      value: (
                        <span className="ads-code">
                          {JSON.stringify(detail.ad_set.targeting)}
                        </span>
                      ),
                      full: true,
                    },
                  ]}
                />
              </div>
            )}

            {detail.ad && (
              <div className="ads-review-block">
                <h4>Ad status</h4>
                <div className="ads-item-card__meta">
                  <span>
                    Status: <strong>{detail.ad.status}</strong>
                  </span>
                  <span>
                    Effective: <strong>{detail.ad.effective_status || "—"}</strong>
                  </span>
                  <span>
                    Review: <strong>{detail.ad.review_status || "—"}</strong>
                  </span>
                  <span>
                    Delivery: <strong>{detail.ad.delivery_status || "—"}</strong>
                  </span>
                </div>
                {detail.ad.last_synced_at && (
                  <span className="ads-hint">
                    Last updated {formatDateTime(detail.ad.last_synced_at)}
                  </span>
                )}
              </div>
            )}

            <div className="ads-review-block">
              <h4>
                <HugeiconsIcon
                  icon={RefreshIcon}
                  size={14}
                  style={{ verticalAlign: "-2px", marginRight: 5 }}
                />
                Daily reports
              </h4>
              {detail.reports && detail.reports.length > 0 ? (
                <div className="ads-table-wrap">
                  <table className="ads-table ads-table--compact">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th className="ads-num">Impressions</th>
                        <th className="ads-num">Clicks</th>
                        <th className="ads-num">Spend</th>
                        <th className="ads-num">Meta spend</th>
                        <th className="ads-num">Billable</th>
                        <th className="ads-num">CTR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.reports.map((report) => (
                        <tr key={report.date}>
                          <td>{report.date}</td>
                          <td className="ads-num">{formatNumber(report.impressions)}</td>
                          <td className="ads-num">{formatNumber(report.clicks)}</td>
                          <td className="ads-num">
                            {formatMoney(report.spend, report.currency)}
                          </td>
                          <td className="ads-num">
                            {report.meta_currency
                              ? formatMoney(report.meta_spend, report.meta_currency)
                              : "—"}
                            {report.fx_rate &&
                              report.meta_currency &&
                              report.meta_currency !== report.currency && (
                                <span className="ads-hint" style={{ display: "block" }}>
                                  @{" "}
                                  {Number(report.fx_rate).toLocaleString("en-GB", {
                                    maximumFractionDigits: 8,
                                  })}
                                </span>
                              )}
                          </td>
                          <td className="ads-num">
                            {formatMoney(report.billable_spend, report.currency)}
                          </td>
                          <td className="ads-num">{formatPercent(report.ctr)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <span className="ads-hint">
                  No daily results yet. Meta reporting appears after the campaign starts
                  delivering — Koraa syncs reports regularly.
                </span>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function campaignsSubtitle(campaign: AdsSellerCampaign): string {
  const parts = [campaign.status_display];
  if (campaign.start_time) parts.push(`Starts ${formatDateTime(campaign.start_time)}`);
  if (campaign.end_time) parts.push(`Ends ${formatDateTime(campaign.end_time)}`);
  return parts.join(" · ");
}
