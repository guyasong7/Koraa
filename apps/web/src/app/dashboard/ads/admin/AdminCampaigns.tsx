"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  ChartLineData01Icon,
  PauseCircleIcon,
  PlayCircleIcon,
  RefreshIcon,
  StopCircleIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { adsApi } from "@/lib/adsApi";
import type { AdsAdminCampaign } from "@/lib/adsTypes";
import { apiErrorMessage } from "@/lib/apiErrors";
import { toast } from "@/lib/toast";
import {
  EmptyState,
  FormField,
  InlineAlert,
  KeyValue,
  LoadingBlock,
  Modal,
  Pagination,
  SpinIcon,
  ToneBadge,
  callToActionLabel,
  campaignStatusMeta,
  formatDateTime,
  formatMoney,
  formatNumber,
  formatPercent,
  invoiceStatusMeta,
  transactionStatusMeta,
} from "../AdsUi";
import { CAMPAIGN_STATUS_FILTERS, parseFormError, useDebouncedValue } from "../helpers";

const PAGE_SIZE = 10;

type CampaignAction =
  | "pause"
  | "resume"
  | "stop"
  | "complete"
  | "retry-publish"
  | "sync"
  | "refresh-review";

function pauseInfo(campaign: AdsAdminCampaign): string {
  if (campaign.status === "paused_daily_limit") {
    return campaign.daily_limit
      ? `Paused automatically after reaching the daily limit of ${formatMoney(
          campaign.daily_limit,
          campaign.currency,
        )}. It resumes the next day, or resume now with a daily limit override.`
      : "Paused automatically after reaching its daily limit.";
  }
  if (campaign.status === "paused") {
    if (campaign.pause_reason === "seller") {
      return "Paused by the seller. The seller can resume it from their Ads dashboard.";
    }
    if (campaign.pause_reason === "admin") {
      return "Paused by a Koraa operator. The seller cannot resume it until you do.";
    }
    return "This campaign is paused on Meta. It will not spend until resumed.";
  }
  return "";
}

export default function AdminCampaigns({
  initialCampaignId,
  onInitialCampaignHandled,
}: {
  initialCampaignId?: string | null;
  onInitialCampaignHandled?: () => void;
}) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const search = useDebouncedValue(searchInput.trim(), 350);
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState<string | null>(initialCampaignId ?? null);
  const [acting, setActing] = useState("");
  const [actionError, setActionError] = useState("");
  const [confirmAction, setConfirmAction] = useState<"stop" | "complete" | null>(null);
  const [overrideDailyLimit, setOverrideDailyLimit] = useState(false);
  const [dailyLimitInput, setDailyLimitInput] = useState("");
  const [dailyLimitError, setDailyLimitError] = useState("");
  const [savingDailyLimit, setSavingDailyLimit] = useState(false);

  useEffect(() => {
    if (initialCampaignId) {
      setDetailId(initialCampaignId);
      onInitialCampaignHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCampaignId]);

  const listQuery = useQuery({
    queryKey: ["ads-admin", "campaigns", { status, search, page }],
    queryFn: () =>
      adsApi.admin
        .campaigns({
          status: status || undefined,
          search: search || undefined,
          page,
          page_size: PAGE_SIZE,
        })
        .then((r) => r.data),
  });

  const detailQuery = useQuery({
    queryKey: ["ads-admin", "campaign", detailId],
    queryFn: () => adsApi.admin.campaign(detailId as string).then((r) => r.data),
    enabled: Boolean(detailId),
  });

  const campaigns = listQuery.data?.results ?? [];
  const count = listQuery.data?.count ?? 0;
  const detail = detailQuery.data;

  useEffect(() => {
    if (!detail) return;
    setDailyLimitInput(detail.daily_limit ?? "");
    setDailyLimitError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail?.id, detail?.daily_limit]);

  function openDetail(id: string) {
    setDetailId(id);
    setActionError("");
    setConfirmAction(null);
    setOverrideDailyLimit(false);
  }

  function closeDetail() {
    setDetailId(null);
    setActionError("");
    setConfirmAction(null);
    setOverrideDailyLimit(false);
  }

  function applyCampaignToCache(campaign: AdsAdminCampaign) {
    queryClient.setQueryData<AdsAdminCampaign>(
      ["ads-admin", "campaign", campaign.id],
      (previous) => (previous ? { ...previous, ...campaign } : campaign),
    );
  }

  async function refreshAfterAction(id: string) {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["ads-admin", "campaign", id] }),
      queryClient.invalidateQueries({ queryKey: ["ads-admin", "campaigns"] }),
      queryClient.invalidateQueries({ queryKey: ["ads-admin", "overview"] }),
    ]);
  }

  async function runAction(id: string, action: CampaignAction) {
    setActing(`${id}:${action}`);
    setActionError("");
    try {
      const payload: Record<string, unknown> =
        action === "resume" ? { override_daily_limit: overrideDailyLimit } : {};
      const response = await adsApi.admin.campaignAction(id, action, payload);
      const raw = response.data;
      const campaign = "campaign" in raw ? raw.campaign : raw;
      const outcome =
        "outcome" in raw && raw.outcome && typeof raw.outcome === "object"
          ? (raw.outcome as Record<string, unknown>)
          : null;

      applyCampaignToCache(campaign);

      if (action === "pause") {
        toast.success("Campaign paused");
      } else if (action === "resume") {
        toast.success(
          overrideDailyLimit
            ? "Campaign resumed with today's daily limit overridden"
            : "Campaign resumed",
        );
      } else if (action === "stop") {
        toast.success("Campaign stopped and unused budget released");
      } else if (action === "complete") {
        toast.success("Campaign marked completed");
      } else if (action === "retry-publish") {
        toast.success("Publishing to Meta queued again");
      } else if (action === "sync") {
        const ok = outcome?.ok !== false;
        const outcomeStatus = String(outcome?.status ?? "");
        if (ok) {
          toast.success(
            `Delivery synced${outcomeStatus ? ` (${outcomeStatus.replace(/_/g, " ")})` : ""}`,
          );
        } else {
          toast.error(
            String(
              outcome?.error ||
                `Sync could not complete${outcomeStatus ? ` (${outcomeStatus.replace(/_/g, " ")})` : ""}.`,
            ),
          );
        }
      } else if (action === "refresh-review") {
        const effective = String(outcome?.effective_status ?? "");
        toast.success(
          `Meta review refreshed${effective ? ` — ${effective.replace(/_/g, " ")}` : ""}`,
        );
      }

      setConfirmAction(null);
      if (action === "resume") setOverrideDailyLimit(false);
      await refreshAfterAction(id);
      void queryClient.invalidateQueries({ queryKey: ["ads-admin", "requests"] });
    } catch (err) {
      const parsed = parseFormError(err, "Could not perform this campaign action.");
      setActionError(parsed.message);
      if (!detailId || detailId !== id) toast.error(parsed.message);
    } finally {
      setActing("");
    }
  }

  async function saveDailyLimit(event: FormEvent) {
    event.preventDefault();
    if (!detailId) return;
    const raw = dailyLimitInput.trim();
    let value: string | null = null;
    if (raw) {
      if (!/^\d+$/.test(raw) || Number(raw) <= 0) {
        setDailyLimitError("Enter a whole XAF amount greater than zero, or leave blank.");
        return;
      }
      value = raw;
    }
    setSavingDailyLimit(true);
    setDailyLimitError("");
    try {
      const response = await adsApi.admin.updateCampaignSettings(detailId, value);
      applyCampaignToCache(response.data);
      toast.success(value ? "Campaign daily limit updated" : "Campaign daily limit cleared");
      await refreshAfterAction(detailId);
    } catch (err) {
      const parsed = parseFormError(err, "Could not update the daily limit.");
      setDailyLimitError(parsed.fields.daily_limit || parsed.message);
    } finally {
      setSavingDailyLimit(false);
    }
  }

  const busy = Boolean(acting);
  const canPause =
    detail?.status === "active" || detail?.status === "paused_daily_limit";
  const canResume =
    detail?.status === "paused" || detail?.status === "paused_daily_limit";
  const canStop =
    Boolean(detail) && detail?.status !== "stopped" && detail?.status !== "completed";
  const canComplete =
    Boolean(detail) && detail?.status !== "stopped" && detail?.status !== "completed";
  const hasMeta = Boolean(detail?.meta_campaign_id);

  return (
    <div className="ads-stack">
      <div className="ads-section-head">
        <div>
          <h2>Campaigns</h2>
          <p>
            Manage campaigns across all sellers: publish retries, pause or resume, override
            daily limits, sync delivery, stop or complete and release unused budget.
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
            {CAMPAIGN_STATUS_FILTERS.map((option) => (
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
            placeholder="Campaign name, seller email or Meta campaign ID"
            value={searchInput}
            onChange={(event) => {
              setSearchInput(event.target.value);
              setPage(1);
            }}
          />
        </label>
      </div>

      {listQuery.isLoading && !listQuery.data ? (
        <LoadingBlock label="Loading campaigns…" />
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
          {apiErrorMessage(listQuery.error, "Could not load campaigns.")}
        </InlineAlert>
      ) : campaigns.length === 0 ? (
        <EmptyState
          icon={ChartLineData01Icon}
          title={status || search ? "No campaigns match these filters" : "No campaigns yet"}
          description={
            status || search
              ? "Try another status or search term."
              : "Published campaigns from approved ad requests will appear here."
          }
        />
      ) : (
        <>
          <div className="ads-list">
            {campaigns.map((campaign) => {
              const meta = campaignStatusMeta(campaign.status);
              return (
                <div className="ads-item-card" key={campaign.id}>
                  <div className="ads-item-card__head">
                    <div style={{ minWidth: 0 }}>
                      <h3 className="ads-item-card__title">{campaign.name}</h3>
                      <p className="ads-item-card__sub">
                        {campaign.user.full_name} · {campaign.user.email}
                      </p>
                      <p className="ads-item-card__sub">
                        {campaign.published_at
                          ? `Published ${formatDateTime(campaign.published_at)}`
                          : `Created ${formatDateTime(campaign.created_at)}`}
                        {campaign.meta_campaign_id
                          ? ` · Meta ${campaign.meta_campaign_id}`
                          : " · Not on Meta yet"}
                      </p>
                    </div>
                    <ToneBadge tone={meta.tone}>{meta.label}</ToneBadge>
                  </div>
                  {campaign.last_error && (
                    <InlineAlert tone="danger">{campaign.last_error}</InlineAlert>
                  )}
                  <div className="ads-item-card__meta">
                    <span>
                      Budget:{" "}
                      <strong>{formatMoney(campaign.budget_total, campaign.currency)}</strong>
                    </span>
                    <span>
                      Spent: <strong>{formatMoney(campaign.spent, campaign.currency)}</strong>
                    </span>
                    <span>
                      Remaining:{" "}
                      <strong>
                        {formatMoney(campaign.remaining_budget, campaign.currency)}
                      </strong>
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
                      className="btn btn-primary btn-sm"
                      onClick={() => openDetail(campaign.id)}
                    >
                      Manage campaign
                      <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
                    </button>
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
        subtitle={
          detail
            ? `${detail.user.full_name} · ${detail.user.email} · ${campaignStatusMeta(detail.status).label}`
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
              <span className="ads-hint">
                Meta campaign: {detail.meta_campaign_id || "not created yet"}
              </span>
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
            {apiErrorMessage(detailQuery.error, "Could not load this campaign.")}
          </InlineAlert>
        ) : detail ? (
          <div className="ads-stack">
            {detail.last_error && (
              <InlineAlert tone="danger">
                <strong>Needs attention:</strong> {detail.last_error}
              </InlineAlert>
            )}
            {pauseInfo(detail) && (
              <InlineAlert tone="warning" role="status">
                {pauseInfo(detail)}
                {detail.daily_limit_override_date && (
                  <span className="ads-hint" style={{ display: "block", marginTop: 4 }}>
                    Daily limit override recorded for {detail.daily_limit_override_date}.
                  </span>
                )}
              </InlineAlert>
            )}
            {actionError && <InlineAlert tone="danger">{actionError}</InlineAlert>}
            {confirmAction && (
              <InlineAlert
                tone={confirmAction === "complete" ? "warning" : "danger"}
                action={
                  <div className="ads-actions">
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setConfirmAction(null)}
                      disabled={busy}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => void runAction(detail.id, confirmAction)}
                      disabled={busy}
                    >
                      {acting === `${detail.id}:${confirmAction}` ? <SpinIcon /> : null}
                      {confirmAction === "stop"
                        ? "Yes, stop campaign"
                        : "Yes, mark completed"}
                    </button>
                  </div>
                }
              >
                {confirmAction === "stop"
                  ? "Stop this campaign on Meta and release any unused budget back to the seller's wallet? The seller can no longer resume it."
                  : "Mark this campaign completed and release any unused budget back to the seller's wallet?"}
              </InlineAlert>
            )}

            <div className="ads-review-block">
              <h4>Campaign actions</h4>
              <div className="ads-actions">
                {canPause && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => void runAction(detail.id, "pause")}
                    disabled={busy}
                  >
                    {acting === `${detail.id}:pause` ? (
                      <SpinIcon />
                    ) : (
                      <HugeiconsIcon icon={PauseCircleIcon} size={14} />
                    )}
                    Pause campaign
                  </button>
                )}
                {canResume && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void runAction(detail.id, "resume")}
                    disabled={busy}
                  >
                    {acting === `${detail.id}:resume` ? (
                      <SpinIcon />
                    ) : (
                      <HugeiconsIcon icon={PlayCircleIcon} size={14} />
                    )}
                    {overrideDailyLimit ? "Resume with override" : "Resume campaign"}
                  </button>
                )}
                {detail.can_retry_publish && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => void runAction(detail.id, "retry-publish")}
                    disabled={busy}
                  >
                    {acting === `${detail.id}:retry-publish` ? (
                      <SpinIcon />
                    ) : (
                      <HugeiconsIcon icon={RefreshIcon} size={14} />
                    )}
                    Retry publish
                  </button>
                )}
                {hasMeta && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => void runAction(detail.id, "sync")}
                    disabled={busy}
                  >
                    {acting === `${detail.id}:sync` ? (
                      <SpinIcon />
                    ) : (
                      <HugeiconsIcon icon={ChartLineData01Icon} size={14} />
                    )}
                    Sync delivery &amp; reports
                  </button>
                )}
                {hasMeta && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => void runAction(detail.id, "refresh-review")}
                    disabled={busy}
                  >
                    {acting === `${detail.id}:refresh-review` ? (
                      <SpinIcon />
                    ) : (
                      <HugeiconsIcon icon={RefreshIcon} size={14} />
                    )}
                    Refresh Meta review
                  </button>
                )}
                {canComplete && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setConfirmAction("complete")}
                    disabled={busy}
                  >
                    <HugeiconsIcon icon={Tick02Icon} size={14} />
                    Mark completed
                  </button>
                )}
                {canStop && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => setConfirmAction("stop")}
                    disabled={busy}
                  >
                    <HugeiconsIcon icon={StopCircleIcon} size={14} />
                    Stop campaign
                  </button>
                )}
              </div>
              {canResume && (
                <label className="ads-check">
                  <input
                    type="checkbox"
                    checked={overrideDailyLimit}
                    onChange={(event) => setOverrideDailyLimit(event.target.checked)}
                    disabled={busy}
                  />
                  <span>
                    Override the daily limit for today when resuming
                    <span className="ads-hint" style={{ display: "block" }}>
                      Use when the campaign paused at its daily limit and should resume now.
                      This bypasses the daily cap for the local date on Meta and records the
                      override date.
                    </span>
                  </span>
                </label>
              )}
              {!canPause && !canResume && !detail.can_retry_publish && !hasMeta && (
                <span className="ads-hint">
                  No campaign actions are available in this state.
                </span>
              )}
            </div>

            <div className="ads-grid ads-grid--4">
              <div className="ads-stat">
                <span className="ads-stat__label">Impressions</span>
                <span className="ads-stat__value">{formatNumber(detail.impressions)}</span>
                <span className="ads-stat__sub">Reach {formatNumber(detail.reach)}</span>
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
                <div
                  className="ads-progress__bar"
                  style={{
                    width: `${Math.max(
                      0,
                      Math.min(
                        100,
                        (Number(detail.spent) / Math.max(1, Number(detail.budget_total))) *
                          100,
                      ),
                    )}%`,
                  }}
                />
              </div>
              <div className="ads-item-card__meta">
                <span>
                  Spent: <strong>{formatMoney(detail.spent, detail.currency)}</strong>
                </span>
                <span>
                  Remaining:{" "}
                  <strong>
                    {formatMoney(detail.remaining_budget, detail.currency)}
                  </strong>
                </span>
                <span>
                  Daily limit:{" "}
                  <strong>
                    {detail.daily_limit
                      ? formatMoney(detail.daily_limit, detail.currency)
                      : "No daily limit"}
                  </strong>
                </span>
                <span>
                  Override date:{" "}
                  <strong>{detail.daily_limit_override_date || "—"}</strong>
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

            <div className="ads-review-block">
              <h4>Daily limit</h4>
              <form
                className="ads-form"
                onSubmit={(event) => void saveDailyLimit(event)}
                noValidate
              >
                <div className="ads-form-grid">
                  <FormField
                    label="Daily limit (XAF)"
                    optional
                    error={dailyLimitError}
                    hint="Leave blank to remove the daily limit. It cannot exceed the campaign's total budget."
                  >
                    <input
                      type="number"
                      min={1}
                      step={1}
                      className={`ads-input${dailyLimitError ? " ads-input--error" : ""}`}
                      placeholder="No daily limit"
                      value={dailyLimitInput}
                      onChange={(event) => {
                        setDailyLimitInput(event.target.value);
                        setDailyLimitError("");
                      }}
                      disabled={savingDailyLimit}
                    />
                  </FormField>
                </div>
                <div className="ads-actions">
                  <button
                    type="submit"
                    className="btn btn-outline btn-sm"
                    disabled={savingDailyLimit}
                  >
                    {savingDailyLimit ? <SpinIcon /> : null}
                    {savingDailyLimit ? "Saving…" : "Save daily limit"}
                  </button>
                  <span className="ads-hint">
                    Applies locally immediately and is enforced by the delivery sync task.
                  </span>
                </div>
              </form>
            </div>

            <div className="ads-grid ads-grid--2">
              <div className="ads-review-block">
                <h4>Campaign &amp; seller</h4>
                <KeyValue
                  items={[
                    { label: "Seller", value: detail.user.full_name },
                    { label: "Email", value: detail.user.email },
                    { label: "Phone", value: detail.user.phone || "—" },
                    { label: "Store", value: detail.store?.name || "—" },
                    { label: "Status", value: detail.status_display },
                    { label: "Meta status", value: detail.meta_status || "—" },
                    { label: "Delivery", value: detail.delivery_status || "—" },
                    { label: "Pause reason", value: detail.pause_reason || "—" },
                    { label: "Request ID", value: detail.request_id },
                    { label: "Meta account", value: detail.meta_account || "—" },
                    {
                      label: "Meta account currency",
                      value: detail.meta_currency || detail.currency,
                    },
                    {
                      label: "Meta budget snapshot",
                      value: `${formatMoney(
                        detail.meta_budget_amount,
                        detail.meta_currency || detail.currency,
                      )} (${formatNumber(detail.meta_budget_minor)} minor units)`,
                    },
                    {
                      label: "FX snapshot",
                      value:
                        detail.meta_currency && detail.meta_currency !== detail.currency
                          ? detail.fx_rate
                            ? `1 ${detail.fx_base_currency} = ${Number(
                                detail.fx_rate,
                              ).toLocaleString("en-GB", {
                                maximumFractionDigits: 8,
                              })} ${detail.fx_quote_currency}${
                                detail.fx_expires_at
                                  ? ` · expires ${formatDateTime(detail.fx_expires_at)}`
                                  : ""
                              }`
                            : "Missing launch snapshot"
                          : "Same as wallet (1:1)",
                    },
                    { label: "Meta campaign ID", value: detail.meta_campaign_id || "—" },
                    { label: "Publish attempts", value: formatNumber(detail.publish_attempts) },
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
                      label: "Completed",
                      value: detail.completed_at
                        ? formatDateTime(detail.completed_at)
                        : "—",
                    },
                    {
                      label: "Last synced",
                      value: detail.last_synced_at
                        ? formatDateTime(detail.last_synced_at)
                        : "Not synced yet",
                    },
                    { label: "Created", value: formatDateTime(detail.created_at) },
                  ]}
                />
              </div>

              <div className="ads-review-block">
                <h4>Ad set</h4>
                {detail.ad_set ? (
                  <KeyValue
                    items={[
                      { label: "Name", value: detail.ad_set.name },
                      {
                        label: "Optimization goal",
                        value: detail.ad_set.optimization_goal,
                      },
                      { label: "Billing event", value: detail.ad_set.billing_event },
                      { label: "Destination type", value: detail.ad_set.destination_type },
                      {
                        label: "Lifetime budget",
                        value: formatMoney(
                          detail.ad_set.lifetime_budget_amount,
                          detail.ad_set.currency,
                        ),
                      },
                      { label: "Status", value: detail.ad_set.status },
                      { label: "Effective status", value: detail.ad_set.effective_status },
                      {
                        label: "Auto-paused daily limit",
                        value: detail.ad_set.auto_paused_for_daily_limit ? "Yes" : "No",
                      },
                      { label: "Meta ad set ID", value: detail.ad_set.meta_ad_set_id || "—" },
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
                ) : (
                  <span className="ads-hint">No ad set record yet.</span>
                )}
              </div>

              <div className="ads-review-block">
                <h4>Creative</h4>
                {detail.creative ? (
                  <KeyValue
                    items={[
                      {
                        label: "Kind",
                        value: detail.creative.kind === "video" ? "Video" : "Image",
                      },
                      { label: "Status", value: detail.creative.status },
                      { label: "Headline", value: detail.creative.headline, full: true },
                      {
                        label: "Primary text",
                        value: detail.creative.primary_text || "—",
                        full: true,
                      },
                      {
                        label: "Description",
                        value: detail.creative.description || "—",
                        full: true,
                      },
                      {
                        label: "Call to action",
                        value: callToActionLabel(detail.creative.call_to_action),
                      },
                      {
                        label: "Destination URL",
                        value: (
                          <span className="ads-code">{detail.creative.destination_url}</span>
                        ),
                        full: true,
                      },
                      { label: "Page ID", value: detail.creative.page_id || "—" },
                      {
                        label: "Instagram user ID",
                        value: detail.creative.instagram_user_id || "—",
                      },
                      {
                        label: "WhatsApp identity ID",
                        value: detail.creative.whatsapp_identity_id || "—",
                      },
                      { label: "Image hash", value: detail.creative.image_hash || "—" },
                      { label: "Video ID", value: detail.creative.video_id || "—" },
                      {
                        label: "Meta creative ID",
                        value: detail.creative.meta_creative_id || "—",
                      },
                      ...(detail.creative.last_error
                        ? [
                            {
                              label: "Last error",
                              value: detail.creative.last_error,
                              full: true,
                            },
                          ]
                        : []),
                    ]}
                  />
                ) : (
                  <span className="ads-hint">No creative record yet.</span>
                )}
              </div>

              <div className="ads-review-block">
                <h4>Ad</h4>
                {detail.ad ? (
                  <KeyValue
                    items={[
                      { label: "Name", value: detail.ad.name },
                      { label: "Status", value: detail.ad.status },
                      { label: "Effective status", value: detail.ad.effective_status || "—" },
                      { label: "Review status", value: detail.ad.review_status || "—" },
                      { label: "Delivery", value: detail.ad.delivery_status || "—" },
                      { label: "Meta ad ID", value: detail.ad.meta_ad_id || "—" },
                      {
                        label: "Last synced",
                        value: detail.ad.last_synced_at
                          ? formatDateTime(detail.ad.last_synced_at)
                          : "—",
                      },
                    ]}
                  />
                ) : (
                  <span className="ads-hint">No ad record yet.</span>
                )}
              </div>
            </div>

            <div className="ads-review-block">
              <h4>Daily reports</h4>
              {(detail.reports ?? []).length === 0 ? (
                <span className="ads-hint">No daily reports synced yet.</span>
              ) : (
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
                        <th className="ads-num">Overage</th>
                        <th className="ads-num">CTR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail.reports ?? []).map((report) => (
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
                          <td className="ads-num">
                            {formatMoney(report.overage_amount, report.currency)}
                          </td>
                          <td className="ads-num">{formatPercent(report.ctr)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="ads-review-block">
              <h4>Transactions</h4>
              {(detail.transactions ?? []).length === 0 ? (
                <span className="ads-hint">No wallet transactions for this campaign.</span>
              ) : (
                <div className="ads-table-wrap">
                  <table className="ads-table ads-table--compact">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>Kind</th>
                        <th className="ads-num">Amount</th>
                        <th className="ads-num">Balance after</th>
                        <th>Status</th>
                        <th>Description</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail.transactions ?? []).map((txn) => {
                        const statusMeta = transactionStatusMeta(txn.status);
                        return (
                          <tr key={txn.id}>
                            <td>{formatDateTime(txn.created_at)}</td>
                            <td>{txn.kind_display}</td>
                            <td className="ads-num">
                              {formatMoney(txn.amount, txn.currency)}
                            </td>
                            <td className="ads-num">
                              {formatMoney(txn.balance_after, txn.currency)}
                            </td>
                            <td>
                              <ToneBadge tone={statusMeta.tone}>
                                {statusMeta.label}
                              </ToneBadge>
                            </td>
                            <td>
                              {txn.description || "—"}
                              {txn.reference && (
                                <span className="ads-hint" style={{ display: "block" }}>
                                  Ref: {txn.reference}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="ads-review-block">
              <h4>Invoices</h4>
              {(detail.invoices ?? []).length === 0 ? (
                <span className="ads-hint">No invoices for this campaign yet.</span>
              ) : (
                <div className="ads-table-wrap">
                  <table className="ads-table ads-table--compact">
                    <thead>
                      <tr>
                        <th>Number</th>
                        <th>Issued</th>
                        <th>Kind</th>
                        <th className="ads-num">Amount</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail.invoices ?? []).map((invoice) => {
                        const statusMeta = invoiceStatusMeta(invoice.status);
                        return (
                          <tr key={invoice.id}>
                            <td>{invoice.number}</td>
                            <td>{formatDateTime(invoice.issued_at)}</td>
                            <td>{invoice.kind_display}</td>
                            <td className="ads-num">
                              {formatMoney(invoice.amount, invoice.currency)}
                            </td>
                            <td>
                              <ToneBadge tone={statusMeta.tone}>
                                {statusMeta.label}
                              </ToneBadge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="ads-grid ads-grid--2">
              <div className="ads-review-block">
                <h4>Meta API logs</h4>
                {(detail.integration_logs ?? []).length === 0 ? (
                  <span className="ads-hint">No Meta API calls recorded for this campaign.</span>
                ) : (
                  <div className="ads-table-wrap">
                    <table className="ads-table ads-table--compact">
                      <thead>
                        <tr>
                          <th>When</th>
                          <th>Action</th>
                          <th>Result</th>
                          <th>Error</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(detail.integration_logs ?? []).map((log) => (
                          <tr key={log.id}>
                            <td>{formatDateTime(log.created_at)}</td>
                            <td>
                              {log.action}
                              <span className="ads-hint" style={{ display: "block" }}>
                                {log.method} {log.endpoint}
                              </span>
                            </td>
                            <td>
                              <ToneBadge tone={log.ok ? "success" : "danger"}>
                                {log.status_code ?? (log.ok ? "OK" : "Failed")}
                              </ToneBadge>
                            </td>
                            <td>
                              {log.error_code
                                ? `${log.error_code}${
                                    log.error_subcode ? `/${log.error_subcode}` : ""
                                  }`
                                : "—"}
                              {log.error_message && (
                                <span className="ads-hint" style={{ display: "block" }}>
                                  {log.error_message}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="ads-review-block">
                <h4>Audit trail</h4>
                {(detail.audit_logs ?? []).length === 0 ? (
                  <span className="ads-hint">No audit entries for this campaign yet.</span>
                ) : (
                  <div className="ads-table-wrap">
                    <table className="ads-table ads-table--compact">
                      <thead>
                        <tr>
                          <th>When</th>
                          <th>Actor</th>
                          <th>Action</th>
                          <th>Summary</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(detail.audit_logs ?? []).map((log) => (
                          <tr key={log.id}>
                            <td>{formatDateTime(log.created_at)}</td>
                            <td>{log.actor_email || "System"}</td>
                            <td>{log.action}</td>
                            <td>{log.summary || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
