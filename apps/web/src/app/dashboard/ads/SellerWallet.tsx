"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ChartLineData01Icon,
  CreditCardIcon,
  InformationCircleIcon,
  ReceiptTextIcon,
  RefreshIcon,
  Target01Icon,
  Wallet01Icon,
} from "@hugeicons/core-free-icons";
import { adsApi } from "@/lib/adsApi";
import type { AdsTopUpSummary } from "@/lib/adsTypes";
import { apiErrorMessage } from "@/lib/apiErrors";
import { toast } from "@/lib/toast";
import posthog from "posthog-js";
import {
  EmptyState,
  FormField,
  InlineAlert,
  KeyValue,
  LoadingBlock,
  Pagination,
  Panel,
  SpinIcon,
  StatCard,
  ToneBadge,
  formatDateTime,
  formatMoney,
  invoiceStatusMeta,
  topupStatusMeta,
  transactionStatusMeta,
} from "./AdsUi";
import {
  INVOICE_KIND_FILTERS,
  TRANSACTION_KIND_FILTERS,
  isValidWholeAmount,
  parseFormError,
} from "./helpers";

const PAGE_SIZE = 10;

export default function SellerWallet({ onCreate }: { onCreate?: () => void }) {
  const queryClient = useQueryClient();

  const walletQuery = useQuery({
    queryKey: ["ads", "wallet"],
    queryFn: () => adsApi.wallet().then((r) => r.data),
  });
  const walletData = walletQuery.data;
  const wallet = walletData?.wallet;
  const currency = wallet?.currency ?? walletData?.currency ?? "XAF";
  const minTopup = walletData?.min_topup ?? 500;

  // Top-up form state
  const [amount, setAmount] = useState("");
  const [phone, setPhone] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [topError, setTopError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [topupSummary, setTopupSummary] = useState<AdsTopUpSummary | null>(null);
  const [activeTopupId, setActiveTopupId] = useState<string | null>(null);
  const handledRef = useRef("");

  // Transactions & invoices state
  const [txKind, setTxKind] = useState("");
  const [txPage, setTxPage] = useState(1);
  const [invoiceKind, setInvoiceKind] = useState("");
  const [invoicePage, setInvoicePage] = useState(1);

  const txQuery = useQuery({
    queryKey: ["ads", "wallet", "transactions", { kind: txKind, page: txPage }],
    queryFn: () =>
      adsApi
        .transactions({
          kind: txKind || undefined,
          page: txPage,
          page_size: PAGE_SIZE,
        })
        .then((r) => r.data),
  });

  const invoiceQuery = useQuery({
    queryKey: ["ads", "wallet", "invoices", { kind: invoiceKind, page: invoicePage }],
    queryFn: () =>
      adsApi
        .invoices({
          kind: invoiceKind || undefined,
          page: invoicePage,
          page_size: PAGE_SIZE,
        })
        .then((r) => r.data),
  });

  const pollQuery = useQuery({
    queryKey: ["ads", "topup", activeTopupId],
    queryFn: () => adsApi.topup(activeTopupId as string).then((r) => r.data),
    enabled: Boolean(activeTopupId),
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return 2500;
      if (
        data.settled ||
        data.successful ||
        data.status === "failed" ||
        data.status === "expired" ||
        data.unavailable
      ) {
        return false;
      }
      return 2500;
    },
  });

  useEffect(() => {
    const data = pollQuery.data;
    if (!data || !activeTopupId) return;
    const stamp = `${data.topup_id}:${data.status}:${data.unavailable ? "unavailable" : "ok"}`;
    if (handledRef.current === stamp) return;
    const good = Boolean(data.successful) || data.status === "successful";
    const bad = data.status === "failed" || data.status === "expired";
    if (!good && !bad && !data.unavailable) return;
    handledRef.current = stamp;
    setTopupSummary(data);
    if (good) {
      toast.success("Wallet topped up successfully");
    } else if (bad) {
      toast.error(data.error || "The top-up was not completed.");
    }
    void queryClient.invalidateQueries({ queryKey: ["ads", "wallet"] });
    void queryClient.invalidateQueries({ queryKey: ["ads", "overview"] });
    setActiveTopupId(null);
  }, [pollQuery.data, activeTopupId, queryClient]);

  function clearError(key: string) {
    setTopError("");
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function refreshAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["ads", "wallet"] }),
      queryClient.invalidateQueries({ queryKey: ["ads", "overview"] }),
    ]);
  }

  async function handleTopup(event: FormEvent) {
    event.preventDefault();
    setTopError("");
    const nextErrors: Record<string, string> = {};
    const cleanAmount = amount.trim();
    if (!isValidWholeAmount(cleanAmount)) {
      nextErrors.amount = "Enter a whole XAF amount, for example 5000.";
    } else if (Number(cleanAmount) < Number(minTopup)) {
      nextErrors.amount = `The minimum top-up is ${formatMoney(minTopup, currency)}.`;
    }
    const cleanPhone = phone.replace(/[\s-]/g, "");
    if (!/^\+?\d{8,15}$/.test(cleanPhone)) {
      nextErrors.phone = "Enter the Mobile Money number, for example 6XXXXXXXX.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }
    setErrors({});
    setSubmitting(true);
    setTopupSummary(null);
    try {
      const response = await adsApi.createTopup(cleanAmount, cleanPhone);
      const summary = response.data;
      posthog.capture("ads_wallet_topup_started", {
        amount: Number(cleanAmount) || null,
        status: summary.status,
      });
      setTopupSummary(summary);
      handledRef.current = "";
      if (summary.successful || summary.settled) {
        toast.success("Wallet topped up successfully");
      } else if (summary.status === "failed" || summary.status === "expired") {
        toast.error(summary.error || "The top-up was not completed.");
      } else if (!summary.unavailable) {
        setActiveTopupId(summary.topup_id);
        setAmount("");
      }
      await refreshAll();
    } catch (err) {
      const parsed = parseFormError(err, "Could not start the Mobile Money top-up.");
      setErrors(parsed.fields);
      setTopError(parsed.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (walletQuery.isLoading && !walletData) {
    return <LoadingBlock label="Loading your Ads wallet…" />;
  }
  if (walletQuery.isError && !walletData) {
    return (
      <InlineAlert
        tone="danger"
        action={
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void walletQuery.refetch()}
          >
            Try again
          </button>
        }
      >
        {apiErrorMessage(walletQuery.error, "Could not load your Ads wallet.")}
      </InlineAlert>
    );
  }
  if (!walletData || !wallet) return null;

  const recentTopups = walletData.recent_topups ?? [];
  const transactions = txQuery.data?.results ?? [];
  const txCount = txQuery.data?.count ?? 0;
  const invoices = invoiceQuery.data?.results ?? [];
  const invoiceCount = invoiceQuery.data?.count ?? 0;

  const pollStatus = pollQuery.data?.status;
  const topupBusy =
    Boolean(activeTopupId) &&
    !topupSummary?.settled &&
    (pollStatus === undefined ||
      pollStatus === "initiated" ||
      pollStatus === "pending");

  return (
    <div className="ads-stack">
      <div className="ads-section-head">
        <div>
          <h2>Ads wallet</h2>
          <p>
            Fund ads with Mobile Money, follow every ledger entry, and download receipts.
            Deposits stay in your wallet until a campaign launches — they are never
            counted as spent up front.
          </p>
        </div>
        <div className="ads-actions">
          {onCreate && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onCreate}>
              <HugeiconsIcon icon={Wallet01Icon} size={15} />
              Create an ad
            </button>
          )}
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void refreshAll()}
            disabled={walletQuery.isFetching}
          >
            {walletQuery.isFetching ? (
              <SpinIcon />
            ) : (
              <HugeiconsIcon icon={RefreshIcon} size={14} />
            )}
            Refresh
          </button>
        </div>
      </div>

      <div className="ads-grid ads-grid--4">
        <StatCard
          label="Available balance"
          value={formatMoney(wallet.balance, wallet.currency)}
          sub="Ready to reserve for new campaigns"
          icon={Wallet01Icon}
        />
        <StatCard
          label="Reserved for campaigns"
          value={formatMoney(wallet.reserved_balance, wallet.currency)}
          sub="Unspent budget committed to campaigns"
          icon={Target01Icon}
        />
        <StatCard
          label="Total wallet assets"
          value={formatMoney(wallet.total_assets, wallet.currency)}
          sub="Available balance plus reserved budget"
          icon={CreditCardIcon}
        />
        <StatCard
          label="Total deposited"
          value={formatMoney(wallet.total_deposited, wallet.currency)}
          sub={
            wallet.last_topup_at
              ? `Last top-up ${formatDateTime(wallet.last_topup_at)}`
              : "No top-ups yet"
          }
          icon={ChartLineData01Icon}
        />
        <StatCard
          label="Total ad spend"
          value={formatMoney(wallet.total_spent, wallet.currency)}
          sub="Reconciled against Meta reporting"
        />
        <StatCard
          label="Koraa service fees"
          value={formatMoney(wallet.total_fees, wallet.currency)}
          sub="Charged when campaigns are launched"
        />
        <StatCard
          label="Total refunded"
          value={formatMoney(wallet.total_refunded, wallet.currency)}
          sub="Mobile Money refunds sent back to you"
        />
      </div>

      <div className="ads-grid ads-grid--wide-left">
        <Panel
          title="Add funds with Mobile Money"
          description={`Top up from ${formatMoney(minTopup, currency)}. You will approve the payment on your phone — the wallet is credited once the payment service confirms it.`}
        >
          <form className="ads-form" onSubmit={(event) => void handleTopup(event)} noValidate>
            {topError && <InlineAlert tone="danger">{topError}</InlineAlert>}
            <div className="ads-form-grid">
              <FormField
                label={`Amount (${currency})`}
                error={errors.amount}
                hint="Whole XAF amount."
              >
                <input
                  type="number"
                  inputMode="numeric"
                  min={minTopup}
                  step={1}
                  className={`ads-input${errors.amount ? " ads-input--error" : ""}`}
                  placeholder={String(minTopup)}
                  value={amount}
                  onChange={(event) => {
                    setAmount(event.target.value);
                    clearError("amount");
                  }}
                />
              </FormField>
              <FormField
                label="Mobile Money number"
                error={errors.phone}
                hint="The number that will approve the payment (MTN or Orange Money)."
              >
                <input
                  type="tel"
                  autoComplete="tel"
                  className={`ads-input${errors.phone ? " ads-input--error" : ""}`}
                  placeholder="e.g. 6 90 00 00 00"
                  value={phone}
                  onChange={(event) => {
                    setPhone(event.target.value);
                    clearError("phone");
                  }}
                />
              </FormField>
            </div>
            <div className="ads-actions">
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={submitting || topupBusy}
              >
                {submitting ? (
                  <SpinIcon />
                ) : (
                  <HugeiconsIcon icon={CreditCardIcon} size={15} />
                )}
                {submitting ? "Starting top-up…" : "Top up wallet"}
              </button>
              <span className="ads-hint">
                Koraa never stores your Mobile Money PIN or bank card details.
              </span>
            </div>
          </form>

          {topupSummary && (
            <InlineAlert
              tone={
                topupSummary.successful || topupSummary.settled
                  ? "success"
                  : topupSummary.status === "failed" || topupSummary.status === "expired"
                    ? "danger"
                    : topupSummary.unavailable
                      ? "warning"
                      : "neutral"
              }
              role="status"
            >
              <div className="ads-badge-row" style={{ marginBottom: 6 }}>
                <ToneBadge tone={topupStatusMeta(topupSummary.status).tone}>
                  {topupStatusMeta(topupSummary.status).label}
                </ToneBadge>
                <strong>{formatMoney(topupSummary.amount, topupSummary.currency)}</strong>
                {topupBusy && <SpinIcon size={13} />}
              </div>
              {topupSummary.unavailable
                ? topupSummary.message ||
                  "Mobile Money top-ups are temporarily unavailable. Your wallet was not charged. Please try again later or contact Koraa support."
                : topupSummary.successful || topupSummary.settled
                  ? "Payment confirmed — your wallet balance has been updated."
                  : topupSummary.status === "failed" || topupSummary.status === "expired"
                    ? topupSummary.error ||
                      topupSummary.message ||
                      "The payment was not completed. You can start a new top-up."
                    : `Approve the payment on ${topupSummary.phone_masked || "your phone"}. We are checking automatically and will credit your wallet as soon as it is confirmed.`}
              {topupSummary.reused && topupBusy && (
                <span className="ads-hint" style={{ display: "block", marginTop: 4 }}>
                  An existing top-up is still pending — we reused it instead of charging
                  you twice.
                </span>
              )}
            </InlineAlert>
          )}
        </Panel>

        <Panel
          title="How your Ads wallet works"
          description="A clear separation between deposits, reserved budgets, spend and fees."
        >
          <KeyValue
            items={[
              {
                label: "Top-ups",
                value: "Credited only after Mobile Money confirmation. A failed or expired payment is never counted.",
                full: true,
              },
              {
                label: "Launching a campaign",
                value: "Your ad budget moves from available balance to reserved budget; the Koraa service fee is charged once.",
                full: true,
              },
              {
                label: "Daily spend",
                value: "Meta-reported spend reduces the reserved budget and is recorded in your transaction history.",
                full: true,
              },
              {
                label: "Ending a campaign",
                value: "Any unused reserved budget is released back to your available wallet balance automatically.",
                full: true,
              },
              {
                label: "Refunds",
                value:
                  walletData.refunds_enabled
                    ? "Unused available balance can be refunded to Mobile Money by Koraa support."
                    : "Mobile Money refunds are currently arranged through Koraa support. Unused balance stays available for future campaigns.",
                full: true,
              },
            ]}
          />
          <div className="ads-actions">
            <HugeiconsIcon icon={InformationCircleIcon} size={15} color="var(--brand-text)" />
            <span className="ads-hint">
              Need a receipt for accounting? Receipts and campaign invoices appear below as
              soon as a payment or launch completes.
            </span>
          </div>
        </Panel>
      </div>

      <Panel
        title="Recent top-ups"
        description="Your latest Mobile Money top-up attempts and their current status."
      >
        {recentTopups.length === 0 ? (
          <EmptyState
            icon={CreditCardIcon}
            title="No top-ups yet"
            description="Use the form above to add funds to your Ads wallet."
          />
        ) : (
          <div className="ads-table-wrap">
            <table className="ads-table">
              <thead>
                <tr>
                  <th>Started</th>
                  <th>Amount</th>
                  <th>Phone</th>
                  <th>Status</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {recentTopups.map((topup) => {
                  const meta = topupStatusMeta(topup.status);
                  return (
                    <tr key={topup.id}>
                      <td>{formatDateTime(topup.created_at)}</td>
                      <td>{formatMoney(topup.amount, topup.currency)}</td>
                      <td>{topup.phone_masked || "—"}</td>
                      <td>
                        <ToneBadge tone={meta.tone}>{meta.label}</ToneBadge>
                      </td>
                      <td>{topup.error_message || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel
        title="Transactions"
        description="Every wallet movement: top-ups, budget allocations, spend, fees, releases and refunds."
        action={
          <label className="ads-field ads-field--narrow">
            <span className="ads-label">Kind</span>
            <select
              className="ads-select"
              value={txKind}
              onChange={(event) => {
                setTxKind(event.target.value);
                setTxPage(1);
              }}
            >
              {TRANSACTION_KIND_FILTERS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        }
      >
        {txQuery.isLoading && !txQuery.data ? (
          <LoadingBlock label="Loading transactions…" />
        ) : txQuery.isError && !txQuery.data ? (
          <InlineAlert
            tone="danger"
            action={
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => void txQuery.refetch()}
              >
                Retry
              </button>
            }
          >
            {apiErrorMessage(txQuery.error, "Could not load your transactions.")}
          </InlineAlert>
        ) : transactions.length === 0 ? (
          <EmptyState
            icon={ReceiptTextIcon}
            description={
              txKind
                ? "No transactions of this kind yet."
                : "Your wallet transactions will appear here after your first top-up."
            }
          />
        ) : (
          <>
            <div className="ads-table-wrap">
              <table className="ads-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Kind</th>
                    <th>Description</th>
                    <th className="ads-num">Amount</th>
                    <th className="ads-num">Balance after</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((txn) => {
                    const statusMeta = transactionStatusMeta(txn.status);
                    const negative = Number(txn.amount) < 0;
                    return (
                      <tr key={txn.id}>
                        <td>{formatDateTime(txn.created_at)}</td>
                        <td>{txn.kind_display}</td>
                        <td>
                          {txn.description || "—"}
                          {txn.reference && (
                            <span className="ads-hint" style={{ display: "block" }}>
                              Ref: {txn.reference}
                            </span>
                          )}
                        </td>
                        <td
                          className="ads-num"
                          style={{ color: negative ? "var(--danger)" : "var(--success)" }}
                        >
                          {negative ? "" : "+"}
                          {formatMoney(txn.amount, txn.currency)}
                        </td>
                        <td className="ads-num">
                          {formatMoney(txn.balance_after, txn.currency)}
                        </td>
                        <td>
                          <ToneBadge tone={statusMeta.tone}>{statusMeta.label}</ToneBadge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              page={txPage}
              count={txCount}
              pageSize={PAGE_SIZE}
              onPage={setTxPage}
            />
          </>
        )}
      </Panel>

      <Panel
        title="Receipts & invoices"
        description="Top-up receipts, campaign launch invoices and refund receipts."
        action={
          <label className="ads-field ads-field--narrow">
            <span className="ads-label">Document type</span>
            <select
              className="ads-select"
              value={invoiceKind}
              onChange={(event) => {
                setInvoiceKind(event.target.value);
                setInvoicePage(1);
              }}
            >
              {INVOICE_KIND_FILTERS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        }
      >
        {invoiceQuery.isLoading && !invoiceQuery.data ? (
          <LoadingBlock label="Loading documents…" />
        ) : invoiceQuery.isError && !invoiceQuery.data ? (
          <InlineAlert
            tone="danger"
            action={
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => void invoiceQuery.refetch()}
              >
                Retry
              </button>
            }
          >
            {apiErrorMessage(invoiceQuery.error, "Could not load your invoices.")}
          </InlineAlert>
        ) : invoices.length === 0 ? (
          <EmptyState
            icon={ReceiptTextIcon}
            description={
              invoiceKind
                ? "No documents of this type yet."
                : "Receipts appear here after a top-up or campaign launch."
            }
          />
        ) : (
          <>
            <div className="ads-table-wrap">
              <table className="ads-table">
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
                  {invoices.map((invoice) => {
                    const statusMeta = invoiceStatusMeta(invoice.status);
                    return (
                      <tr key={invoice.id}>
                        <td>
                          <strong>{invoice.number}</strong>
                          {invoice.line_items?.length > 0 && (
                            <span className="ads-hint" style={{ display: "block" }}>
                              {invoice.line_items
                                .map((item) => String(item.description ?? ""))
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          )}
                        </td>
                        <td>{formatDateTime(invoice.issued_at)}</td>
                        <td>{invoice.kind_display}</td>
                        <td className="ads-num">
                          {formatMoney(invoice.amount, invoice.currency)}
                        </td>
                        <td>
                          <ToneBadge tone={statusMeta.tone}>{statusMeta.label}</ToneBadge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              page={invoicePage}
              count={invoiceCount}
              pageSize={PAGE_SIZE}
              onPage={setInvoicePage}
            />
          </>
        )}
      </Panel>
    </div>
  );
}
