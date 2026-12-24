"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Activity01Icon,
  ArrowRight01Icon,
  ChartLineData01Icon,
  EyeIcon,
  InformationCircleIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons";
import { adsApi } from "@/lib/adsApi";
import { apiErrorMessage } from "@/lib/apiErrors";
import {
  EmptyState,
  InlineAlert,
  LoadingBlock,
  Panel,
  SpinIcon,
  StatCard,
  formatMoney,
  formatNumber,
  formatPercent,
} from "../AdsUi";

const CURRENCY = "XAF";

function isoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function AdminReports({
  onOpenCampaign,
}: {
  onOpenCampaign?: (campaignId: string) => void;
}) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [campaign, setCampaign] = useState("");

  const invalidRange = Boolean(start && end && start > end);

  const campaignsQuery = useQuery({
    queryKey: ["ads-admin", "reports", "campaign-options"],
    queryFn: () => adsApi.admin.campaigns({ page_size: 100 }).then((r) => r.data),
    staleTime: 30_000,
  });

  const reportsQuery = useQuery({
    queryKey: ["ads-admin", "reports", { start, end, campaign }],
    queryFn: () =>
      adsApi.admin
        .reports({
          start: start || undefined,
          end: end || undefined,
          campaign: campaign || undefined,
        })
        .then((r) => r.data),
    enabled: !invalidRange,
  });

  function applyRange(days: number) {
    const today = new Date();
    const from = new Date();
    from.setDate(today.getDate() - (days - 1));
    setStart(isoDate(from));
    setEnd(isoDate(today));
  }

  function clearFilters() {
    setStart("");
    setEnd("");
    setCampaign("");
  }

  const campaignOptions = campaignsQuery.data?.results ?? [];
  const report = reportsQuery.data;
  const summary = report?.summary;
  const daily = report?.daily ?? [];
  const campaigns = report?.campaigns ?? [];
  const hasFilters = Boolean(start || end || campaign);

  return (
    <div className="ads-stack">
      <div className="ads-section-head">
        <div>
          <h2>Delivery reports</h2>
          <p>
            Meta-reported delivery and spend across campaigns, with the budget-capped
            billable amount and any overage tracked separately for reconciliation.
          </p>
        </div>
        <div className="ads-actions">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => applyRange(7)}
          >
            Last 7 days
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => applyRange(30)}
          >
            Last 30 days
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void reportsQuery.refetch()}
            disabled={reportsQuery.isFetching || invalidRange}
          >
            {reportsQuery.isFetching ? (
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
          <span className="ads-label">Start date</span>
          <input
            type="date"
            className={`ads-input${invalidRange ? " ads-input--error" : ""}`}
            value={start}
            onChange={(event) => setStart(event.target.value)}
          />
        </label>
        <label className="ads-field ads-field--narrow">
          <span className="ads-label">End date</span>
          <input
            type="date"
            className={`ads-input${invalidRange ? " ads-input--error" : ""}`}
            value={end}
            onChange={(event) => setEnd(event.target.value)}
          />
        </label>
        <label className="ads-field">
          <span className="ads-label">Campaign</span>
          <select
            className="ads-select"
            value={campaign}
            onChange={(event) => setCampaign(event.target.value)}
          >
            <option value="">All campaigns</option>
            {campaignOptions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} — {item.user.email}
              </option>
            ))}
          </select>
        </label>
        {hasFilters && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={clearFilters}
          >
            Clear filters
          </button>
        )}
      </div>

      {invalidRange && (
        <InlineAlert tone="warning">
          The start date must be on or before the end date. Adjust the range to load
          reports.
        </InlineAlert>
      )}

      {!invalidRange && reportsQuery.isLoading && !report ? (
        <LoadingBlock label="Loading delivery reports…" />
      ) : !invalidRange && reportsQuery.isError && !report ? (
        <InlineAlert
          tone="danger"
          action={
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => void reportsQuery.refetch()}
            >
              Try again
            </button>
          }
        >
          {apiErrorMessage(reportsQuery.error, "Could not load delivery reports.")}
        </InlineAlert>
      ) : !invalidRange && report && summary ? (
        <>
          <div className="ads-grid ads-grid--3">
            <StatCard
              label="Impressions"
              value={formatNumber(summary.impressions)}
              sub={`Reach sum ${formatNumber(summary.reach_sum)}`}
              icon={EyeIcon}
            />
            <StatCard
              label="Clicks"
              value={formatNumber(summary.clicks)}
              sub={`${formatNumber(summary.link_clicks)} link clicks · CTR ${formatPercent(
                summary.ctr,
              )}`}
              icon={Activity01Icon}
            />
            <StatCard
              label="Meta spend"
              value={formatMoney(summary.spend, CURRENCY)}
              sub={`CPC ${formatMoney(summary.cpc, CURRENCY)}`}
              icon={ChartLineData01Icon}
            />
            <StatCard
              label="Billable spend"
              value={formatMoney(summary.billable_spend, CURRENCY)}
              sub="Capped to allocated campaign budgets"
            />
            <StatCard
              label="Overage"
              value={formatMoney(summary.overage_amount, CURRENCY)}
              sub="Meta-reported spend above the billable cap"
            />
            <StatCard
              label="Click-through rate"
              value={formatPercent(summary.ctr)}
              sub={`${formatNumber(summary.link_clicks)} link clicks of ${formatNumber(
                summary.clicks,
              )} clicks`}
            />
          </div>

          <Panel
            title="Daily delivery"
            description="Aggregated per day across the selected campaigns and date range."
          >
            {daily.length === 0 ? (
              <EmptyState
                icon={InformationCircleIcon}
                title="No daily reports in this range"
                description="Reports appear after the reporting task syncs delivery from Meta for the selected dates and campaigns."
              />
            ) : (
              <div className="ads-table-wrap">
                <table className="ads-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th className="ads-num">Impressions</th>
                      <th className="ads-num">Clicks</th>
                      <th className="ads-num">CTR</th>
                      <th className="ads-num">Spend</th>
                      <th className="ads-num">Billable spend</th>
                    </tr>
                  </thead>
                  <tbody>
                    {daily.map((row) => (
                      <tr key={row.date}>
                        <td>
                          <strong>{row.date}</strong>
                        </td>
                        <td className="ads-num">{formatNumber(row.impressions)}</td>
                        <td className="ads-num">{formatNumber(row.clicks)}</td>
                        <td className="ads-num">
                          {formatPercent(
                            row.impressions > 0 ? row.clicks / row.impressions : 0,
                          )}
                        </td>
                        <td className="ads-num">{formatMoney(row.spend, CURRENCY)}</td>
                        <td className="ads-num">
                          {formatMoney(row.billable_spend, CURRENCY)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel
            title="Campaign breakdown"
            description="Totals by campaign for the selected period. Overages are highlighted for reconciliation."
          >
            {campaigns.length === 0 ? (
              <EmptyState
                icon={ChartLineData01Icon}
                title="No campaign reports in this range"
                description="Once campaigns deliver on Meta and the reporting task records daily rows, per-campaign totals appear here."
              />
            ) : (
              <div className="ads-table-wrap">
                <table className="ads-table">
                  <thead>
                    <tr>
                      <th>Campaign</th>
                      <th className="ads-num">Impressions</th>
                      <th className="ads-num">Clicks</th>
                      <th className="ads-num">CTR</th>
                      <th className="ads-num">Spend</th>
                      <th className="ads-num">Billable spend</th>
                      <th className="ads-num">Overage</th>
                      {onOpenCampaign && <th>Action</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {campaigns.map((row) => (
                      <tr key={row.campaign_id}>
                        <td>
                          <strong>{row.campaign_name}</strong>
                          <span className="ads-hint" style={{ display: "block" }}>
                            {row.user_email}
                          </span>
                        </td>
                        <td className="ads-num">{formatNumber(row.impressions)}</td>
                        <td className="ads-num">{formatNumber(row.clicks)}</td>
                        <td className="ads-num">
                          {formatPercent(
                            row.impressions > 0 ? row.clicks / row.impressions : 0,
                          )}
                        </td>
                        <td className="ads-num">{formatMoney(row.spend, CURRENCY)}</td>
                        <td className="ads-num">
                          {formatMoney(row.billable_spend, CURRENCY)}
                        </td>
                        <td className="ads-num">
                          <strong>{formatMoney(row.overage_amount, CURRENCY)}</strong>
                        </td>
                        {onOpenCampaign && (
                          <td>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => onOpenCampaign(row.campaign_id)}
                            >
                              Open campaign
                              <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      ) : null}
    </div>
  );
}
