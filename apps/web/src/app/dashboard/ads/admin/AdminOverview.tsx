"use client";

import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  ArrowRight01Icon,
  ChartLineData01Icon,
  CheckmarkCircle02Icon,
  File01Icon,
  Megaphone01Icon,
  RefreshIcon,
  Settings02Icon,
  Wallet01Icon,
} from "@hugeicons/core-free-icons";
import { adsApi } from "@/lib/adsApi";
import { apiErrorMessage } from "@/lib/apiErrors";
import {
  InlineAlert,
  KeyValue,
  LoadingBlock,
  Panel,
  SpinIcon,
  StatCard,
  ToneBadge,
  formatDateTime,
  formatMoney,
  formatNumber,
} from "../AdsUi";
import type { AdminTab } from "./types";

export default function AdminOverview({
  onNavigate,
}: {
  onNavigate: (tab: AdminTab) => void;
}) {
  const overviewQuery = useQuery({
    queryKey: ["ads-admin", "overview"],
    queryFn: () => adsApi.admin.overview().then((r) => r.data),
    staleTime: 10_000,
  });

  if (overviewQuery.isLoading && !overviewQuery.data) {
    return <LoadingBlock label="Loading the Ads operations overview…" />;
  }
  if (overviewQuery.isError && !overviewQuery.data) {
    return (
      <InlineAlert
        tone="danger"
        action={
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void overviewQuery.refetch()}
          >
            <HugeiconsIcon icon={RefreshIcon} size={14} />
            Try again
          </button>
        }
      >
        {apiErrorMessage(
          overviewQuery.error,
          "Could not load the Ads operations overview.",
        )}
      </InlineAlert>
    );
  }
  if (!overviewQuery.data) return null;
  const data = overviewQuery.data;
  const meta = data.meta;
  const status = meta.status;
  const config = meta.configuration;
  const currency = "XAF";
  const pendingTopups = Object.entries(data.topups ?? {})
    .filter(([key]) => ["initiated", "pending", "unresolved"].includes(key))
    .reduce(
      (acc, [, row]) => ({
        count: acc.count + row.count,
        amount: acc.amount + Number(row.amount || 0),
      }),
      { count: 0, amount: 0 },
    );
  const needsMetaSetup =
    !config || !status?.token_valid || !status?.page_ready || !status?.configured;

  return (
    <div className="ads-stack">
      <div className="ads-section-head">
        <div>
          <h2>Operations overview</h2>
          <p>
            Everything that needs an operator: requests waiting for a decision, campaigns
            needing attention, Meta readiness and platform-wide wallet totals.
          </p>
        </div>
        <div className="ads-actions">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void overviewQuery.refetch()}
            disabled={overviewQuery.isFetching}
          >
            {overviewQuery.isFetching ? (
              <SpinIcon />
            ) : (
              <HugeiconsIcon icon={RefreshIcon} size={14} />
            )}
            Refresh
          </button>
        </div>
      </div>

      {needsMetaSetup && (
        <InlineAlert
          tone="warning"
          action={
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => onNavigate("meta")}
            >
              Open Meta setup
              <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
            </button>
          }
        >
          <strong>Meta setup needs attention.</strong>{" "}
          {!config
            ? "No Meta Business configuration is stored yet."
            : !status?.configured
              ? "The Meta configuration is incomplete."
              : !status?.token_valid
                ? "The Meta access token is not marked valid. Validate the connection before launching."
                : "A default Page, Instagram account or WhatsApp identity is still missing."}{" "}
          New requests cannot be submitted or launched until Meta is ready.
        </InlineAlert>
      )}

      <div className="ads-grid ads-grid--4">
        <StatCard
          label="Pending review"
          value={formatNumber(data.requests.pending_review)}
          sub={`${data.requests.changes_requested} awaiting seller changes`}
          icon={File01Icon}
        />
        <StatCard
          label="Approved — ready to launch"
          value={formatNumber(data.requests.approved)}
          sub={`${data.requests.launched} request${data.requests.launched === 1 ? "" : "s"} launched in total`}
          icon={Megaphone01Icon}
        />
        <StatCard
          label="Live campaigns"
          value={formatNumber(data.campaigns.live)}
          sub={`${data.campaigns.paused} paused · ${data.campaigns.publishing} publishing`}
          icon={ChartLineData01Icon}
        />
        <StatCard
          label="Campaigns needing attention"
          value={formatNumber(data.campaigns.failed)}
          sub={`${data.campaigns.completed} completed · ${data.campaigns.stopped} stopped`}
          icon={Alert02Icon}
        />
      </div>

      <div className="ads-grid ads-grid--2">
        <Panel
          title="Request queue"
          description="Review submissions, request changes, approve, edit settings before launch or reject."
          action={
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onNavigate("requests")}
            >
              Review requests
              <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
            </button>
          }
        >
          <div className="ads-kv">
            <div className="ads-kv__item">
              <span className="ads-kv__label">Pending review</span>
              <span className="ads-kv__value">
                <ToneBadge tone={data.requests.pending_review > 0 ? "warning" : "neutral"}>
                  {data.requests.pending_review}
                </ToneBadge>
              </span>
            </div>
            <div className="ads-kv__item">
              <span className="ads-kv__label">Changes requested</span>
              <span className="ads-kv__value">{data.requests.changes_requested}</span>
            </div>
            <div className="ads-kv__item">
              <span className="ads-kv__label">Approved</span>
              <span className="ads-kv__value">{data.requests.approved}</span>
            </div>
            <div className="ads-kv__item">
              <span className="ads-kv__label">Launched</span>
              <span className="ads-kv__value">{data.requests.launched}</span>
            </div>
            <div className="ads-kv__item">
              <span className="ads-kv__label">Rejected</span>
              <span className="ads-kv__value">{data.requests.rejected}</span>
            </div>
            <div className="ads-kv__item">
              <span className="ads-kv__label">Cancelled</span>
              <span className="ads-kv__value">{data.requests.cancelled}</span>
            </div>
          </div>
        </Panel>

        <Panel
          title="Campaign operations"
          description="Publish approved campaigns to Meta, activate them, pause or resume, sync delivery and reporting, stop or complete."
          action={
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => onNavigate("campaigns")}
            >
              Manage campaigns
              <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
            </button>
          }
        >
          <div className="ads-kv">
            <div className="ads-kv__item">
              <span className="ads-kv__label">Live</span>
              <span className="ads-kv__value">
                <ToneBadge tone={data.campaigns.live > 0 ? "success" : "neutral"}>
                  {data.campaigns.live}
                </ToneBadge>
              </span>
            </div>
            <div className="ads-kv__item">
              <span className="ads-kv__label">Paused</span>
              <span className="ads-kv__value">{data.campaigns.paused}</span>
            </div>
            <div className="ads-kv__item">
              <span className="ads-kv__label">Publishing</span>
              <span className="ads-kv__value">{data.campaigns.publishing}</span>
            </div>
            <div className="ads-kv__item">
              <span className="ads-kv__label">Failed / needs attention</span>
              <span className="ads-kv__value">
                <ToneBadge tone={data.campaigns.failed > 0 ? "danger" : "neutral"}>
                  {data.campaigns.failed}
                </ToneBadge>
              </span>
            </div>
            <div className="ads-kv__item">
              <span className="ads-kv__label">Completed</span>
              <span className="ads-kv__value">{data.campaigns.completed}</span>
            </div>
            <div className="ads-kv__item">
              <span className="ads-kv__label">Stopped</span>
              <span className="ads-kv__value">{data.campaigns.stopped}</span>
            </div>
          </div>
        </Panel>
      </div>

      <Panel
        title="Platform finance"
        description="Aggregate seller wallets. Deposits are never treated as spend; fees and refunds are tracked separately."
        action={
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => onNavigate("finance")}
          >
            Open finance
            <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
          </button>
        }
      >
        <div className="ads-grid ads-grid--4">
          <StatCard
            label="Seller wallet balance"
            value={formatMoney(data.finance.wallet_balance, currency)}
            sub="Unallocated seller funds"
            icon={Wallet01Icon}
          />
          <StatCard
            label="Reserved for campaigns"
            value={formatMoney(data.finance.reserved, currency)}
            sub="Unspent campaign budgets"
          />
          <StatCard
            label="Total deposited"
            value={formatMoney(data.finance.total_deposited, currency)}
            sub="All confirmed Mobile Money top-ups"
          />
          <StatCard
            label="Total ad spend"
            value={formatMoney(data.finance.total_spent, currency)}
            sub="Reconciled Meta-reported spend"
          />
          <StatCard
            label="Koraa fee revenue"
            value={formatMoney(data.finance.service_fee_revenue, currency)}
            sub="Service fees charged on launches"
          />
          <StatCard
            label="Total refunded"
            value={formatMoney(data.finance.total_refunded, currency)}
            sub="Mobile Money payouts to sellers"
          />
          <StatCard
            label="Pending top-ups"
            value={formatMoney(pendingTopups.amount, currency)}
            sub={`${pendingTopups.count} awaiting confirmation or review`}
          />
          <StatCard
            label="Total fee-free float"
            value={formatMoney(
              Number(data.finance.wallet_balance) + Number(data.finance.reserved),
              currency,
            )}
            sub="Wallet balance plus reserved budget"
          />
        </div>
      </Panel>

      <div className="ads-grid ads-grid--2">
        <Panel
          title="Meta integration"
          description="Configuration, token health and linked ad accounts used for publishing."
          action={
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => onNavigate("meta")}
            >
              <HugeiconsIcon icon={Settings02Icon} size={14} />
              Meta setup
            </button>
          }
        >
          {config ? (
            <>
              <div className="ads-badge-row">
                <ToneBadge tone={status?.configured ? "success" : "warning"}>
                  {status?.configured ? "Configured" : "Incomplete"}
                </ToneBadge>
                <ToneBadge tone={config.is_token_valid ? "success" : "danger"}>
                  {config.is_token_valid ? "Token valid" : "Token not validated"}
                </ToneBadge>
                <ToneBadge tone={config.has_access_token ? "success" : "danger"}>
                  {config.has_access_token ? "Access token saved" : "No access token"}
                </ToneBadge>
                <ToneBadge tone={status?.whatsapp_flag_enabled ? "brand" : "neutral"}>
                  WhatsApp Status {status?.whatsapp_flag_enabled ? "enabled" : "off"}
                </ToneBadge>
              </div>
              <KeyValue
                items={[
                  { label: "Configuration", value: config.name || "Unnamed" },
                  { label: "Business portfolio", value: config.business_name || config.business_id || "—" },
                  { label: "App ID", value: config.app_id || "—" },
                  { label: "Graph API", value: config.graph_api_version || "—" },
                  {
                    label: "Default Page",
                    value: config.resolved_page_id
                      ? `${config.default_page_name || "Page"} (${config.resolved_page_id})`
                      : "Not configured",
                  },
                  {
                    label: "Instagram user",
                    value: config.resolved_instagram_user_id || "Not configured",
                  },
                  {
                    label: "WhatsApp identity",
                    value:
                      config.resolved_whatsapp_identity_id ||
                      config.resolved_whatsapp_phone_number ||
                      "Not configured",
                  },
                  {
                    label: "Last checked",
                    value: config.last_checked_at
                      ? formatDateTime(config.last_checked_at)
                      : "Never",
                  },
                ]}
              />
              {config.last_error && (
                <InlineAlert tone="danger">{config.last_error}</InlineAlert>
              )}
              <div className="ads-stack--sm">
                <span className="ads-kv__label">Configured ad accounts</span>
                {meta.configured_accounts.length === 0 ? (
                  <span className="ads-hint">
                    No ad accounts have been synced yet. Open Meta setup to sync accounts.
                  </span>
                ) : (
                  meta.configured_accounts.map((account) => (
                    <div className="ads-health-row" key={account.id}>
                      <div>
                        <strong>{account.name || account.ad_account_id}</strong>
                        <span className="ads-hint" style={{ display: "block" }}>
                          {account.ad_account_id} · {account.currency} ·{" "}
                          {account.timezone || "timezone unknown"}
                        </span>
                      </div>
                      <ToneBadge tone={account.is_default ? "success" : "neutral"}>
                        {account.is_default ? "Default" : "Active"}
                      </ToneBadge>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <InlineAlert tone="warning">
              No Meta Business configuration is stored in the database yet. Environment
              variables may provide a fallback for reading status, but a saved active
              configuration and default ad account are required to launch campaigns.
            </InlineAlert>
          )}
        </Panel>

        <Panel
          title="Recent Meta API activity"
          description="Sanitized log of outbound Graph API calls (no tokens or payload secrets)."
          action={
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onNavigate("meta")}
            >
              All logs
            </button>
          }
        >
          {meta.recent_logs.length === 0 ? (
            <span className="ads-hint">No Meta API calls have been recorded yet.</span>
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
                  {meta.recent_logs.map((log) => (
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
                          ? `${log.error_code}${log.error_subcode ? `/${log.error_subcode}` : ""}`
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
        </Panel>
      </div>

      <Panel title="Quick links" subtle>
        <div className="ads-actions">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => onNavigate("reports")}
          >
            <HugeiconsIcon icon={ChartLineData01Icon} size={14} />
            Delivery reports
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => onNavigate("finance")}
          >
            <HugeiconsIcon icon={Wallet01Icon} size={14} />
            Wallets, refunds & invoices
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => onNavigate("audit")}
          >
            <HugeiconsIcon icon={CheckmarkCircle02Icon} size={14} />
            Audit logs
          </button>
        </div>
      </Panel>
    </div>
  );
}
