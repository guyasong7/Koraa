"use client";

import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  CreditCardIcon,
  File01Icon,
  ReceiptTextIcon,
  RefreshIcon,
  Wallet01Icon,
} from "@hugeicons/core-free-icons";
import { adsApi } from "@/lib/adsApi";
import type { AdsAdminWallet } from "@/lib/adsTypes";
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
  Panel,
  SpinIcon,
  StatCard,
  ToneBadge,
  formatDateTime,
  formatMoney,
  formatNumber,
  invoiceStatusMeta,
  topupStatusMeta,
  transactionStatusMeta,
} from "../AdsUi";
import {
  INVOICE_KIND_FILTERS,
  TOPUP_STATUS_FILTERS,
  TRANSACTION_KIND_FILTERS,
  TRANSACTION_STATUS_FILTERS,
  isValidWholeAmount,
  newIdempotencyKey,
  parseFormError,
  useDebouncedValue,
} from "../helpers";

const PAGE_SIZE = 10;

type FinanceTab = "wallets" | "transactions" | "invoices" | "topups";

const FINANCE_TABS: Array<{
  value: FinanceTab;
  label: string;
  icon: React.ComponentProps<typeof HugeiconsIcon>["icon"];
}> = [
  { value: "wallets", label: "Wallets & refunds", icon: Wallet01Icon },
  { value: "transactions", label: "Transactions", icon: ReceiptTextIcon },
  { value: "invoices", label: "Invoices", icon: File01Icon },
  { value: "topups", label: "Top-ups", icon: CreditCardIcon },
];

function transactionKindLabel(kind: string): string {
  return (
    TRANSACTION_KIND_FILTERS.find((option) => option.value === kind)?.label ??
    kind.replace(/_/g, " ")
  );
}

function hasMetadata(value: Record<string, unknown> | null | undefined): boolean {
  return Boolean(value && Object.keys(value).length > 0);
}

function MetadataDetails({ value }: { value: Record<string, unknown> | null | undefined }) {
  if (!hasMetadata(value)) return <span className="ads-hint">—</span>;
  return (
    <details>
      <summary className="ads-hint" style={{ cursor: "pointer" }}>
        View details
      </summary>
      <pre
        className="ads-code"
        style={{
          margin: "6px 0 0",
          maxWidth: 340,
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          fontSize: 11.5,
        }}
      >
        {JSON.stringify(value, null, 2)}
      </pre>
    </details>
  );
}

export default function AdminFinance() {
  const queryClient = useQueryClient();
  const [subTab, setSubTab] = useState<FinanceTab>("wallets");

  // Wallets
  const [walletSearchInput, setWalletSearchInput] = useState("");
  const walletSearch = useDebouncedValue(walletSearchInput.trim(), 350);
  const [walletPage, setWalletPage] = useState(1);

  // Transactions
  const [txnKind, setTxnKind] = useState("");
  const [txnStatus, setTxnStatus] = useState("");
  const [txnSearchInput, setTxnSearchInput] = useState("");
  const txnSearch = useDebouncedValue(txnSearchInput.trim(), 350);
  const [txnPage, setTxnPage] = useState(1);

  // Invoices
  const [invoiceKind, setInvoiceKind] = useState("");
  const [invoiceSearchInput, setInvoiceSearchInput] = useState("");
  const invoiceSearch = useDebouncedValue(invoiceSearchInput.trim(), 350);
  const [invoicePage, setInvoicePage] = useState(1);

  // Top-ups
  const [topupStatus, setTopupStatus] = useState("");
  const [topupSearchInput, setTopupSearchInput] = useState("");
  const topupSearch = useDebouncedValue(topupSearchInput.trim(), 350);
  const [topupPage, setTopupPage] = useState(1);

  // Refund modal
  const [refundWallet, setRefundWallet] = useState<AdsAdminWallet | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundPhone, setRefundPhone] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [refundKey, setRefundKey] = useState("");
  const [refundErrors, setRefundErrors] = useState<Record<string, string>>({});
  const [refundError, setRefundError] = useState("");
  const [refunding, setRefunding] = useState(false);

  const financeQuery = useQuery({
    queryKey: ["ads-admin", "finance"],
    queryFn: () => adsApi.admin.finance().then((r) => r.data),
  });

  const walletsQuery = useQuery({
    queryKey: ["ads-admin", "wallets", { search: walletSearch, page: walletPage }],
    queryFn: () =>
      adsApi.admin
        .wallets({
          search: walletSearch || undefined,
          page: walletPage,
          page_size: PAGE_SIZE,
        })
        .then((r) => r.data),
    enabled: subTab === "wallets",
  });

  const transactionsQuery = useQuery({
    queryKey: [
      "ads-admin",
      "transactions",
      { kind: txnKind, status: txnStatus, search: txnSearch, page: txnPage },
    ],
    queryFn: () =>
      adsApi.admin
        .transactions({
          kind: txnKind || undefined,
          status: txnStatus || undefined,
          search: txnSearch || undefined,
          page: txnPage,
          page_size: PAGE_SIZE,
        })
        .then((r) => r.data),
    enabled: subTab === "transactions",
  });

  const invoicesQuery = useQuery({
    queryKey: [
      "ads-admin",
      "invoices",
      { kind: invoiceKind, search: invoiceSearch, page: invoicePage },
    ],
    queryFn: () =>
      adsApi.admin
        .invoices({
          kind: invoiceKind || undefined,
          search: invoiceSearch || undefined,
          page: invoicePage,
          page_size: PAGE_SIZE,
        })
        .then((r) => r.data),
    enabled: subTab === "invoices",
  });

  const topupsQuery = useQuery({
    queryKey: ["ads-admin", "topups", { status: topupStatus, search: topupSearch, page: topupPage }],
    queryFn: () =>
      adsApi.admin
        .topups({
          status: topupStatus || undefined,
          search: topupSearch || undefined,
          page: topupPage,
          page_size: PAGE_SIZE,
        })
        .then((r) => r.data),
    enabled: subTab === "topups",
  });

  const finance = financeQuery.data;
  const currency = finance?.currency ?? "XAF";
  const refundsEnabled = Boolean(finance?.refunds_enabled);

  const activeFetching =
    subTab === "wallets"
      ? walletsQuery.isFetching
      : subTab === "transactions"
        ? transactionsQuery.isFetching
        : subTab === "invoices"
          ? invoicesQuery.isFetching
          : topupsQuery.isFetching;

  async function refreshAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["ads-admin", "finance"] }),
      queryClient.invalidateQueries({ queryKey: ["ads-admin", "wallets"] }),
      queryClient.invalidateQueries({ queryKey: ["ads-admin", "transactions"] }),
      queryClient.invalidateQueries({ queryKey: ["ads-admin", "invoices"] }),
      queryClient.invalidateQueries({ queryKey: ["ads-admin", "topups"] }),
      queryClient.invalidateQueries({ queryKey: ["ads-admin", "overview"] }),
    ]);
  }

  function openRefund(wallet: AdsAdminWallet) {
    setRefundWallet(wallet);
    setRefundAmount("");
    setRefundPhone("");
    setRefundReason("");
    setRefundKey(newIdempotencyKey());
    setRefundErrors({});
    setRefundError("");
  }

  function closeRefund() {
    if (refunding) return;
    setRefundWallet(null);
    setRefundErrors({});
    setRefundError("");
  }

  async function submitRefund(event: FormEvent) {
    event.preventDefault();
    if (!refundWallet) return;
    const errors: Record<string, string> = {};
    const amount = refundAmount.trim();
    if (!isValidWholeAmount(amount)) {
      errors.amount = "Enter a whole XAF amount greater than zero.";
    } else if (Number(amount) > Number(refundWallet.balance)) {
      errors.amount = `Refund cannot exceed the seller's available wallet balance of ${formatMoney(
        refundWallet.balance,
        refundWallet.currency,
      )}.`;
    }
    const phone = refundPhone.trim();
    if (!phone) errors.phone = "Mobile Money number is required.";
    if (refundReason.trim().length > 300) {
      errors.reason = "Keep the reason below 300 characters.";
    }
    if (Object.keys(errors).length > 0) {
      setRefundErrors(errors);
      return;
    }

    setRefunding(true);
    setRefundError("");
    setRefundErrors({});
    try {
      const response = await adsApi.admin.refundWallet(
        refundWallet.id,
        { amount, phone, reason: refundReason.trim() },
        refundKey,
      );
      const result = response.data.refund ?? {};
      const amountValue = String(result.amount ?? amount);
      if (result.unresolved) {
        toast.warning(
          `Refund of ${formatMoney(amountValue, refundWallet.currency)} is awaiting confirmation from the payment service.`,
        );
      } else if (result.reused) {
        toast(
          `This refund request was already recorded (${String(
            result.status ?? "unknown",
          )}).`,
          { duration: 4000 },
        );
      } else {
        toast.success(
          `Refund of ${formatMoney(amountValue, refundWallet.currency)} sent to Mobile Money.`,
        );
      }
      setRefundWallet(null);
      setRefundAmount("");
      setRefundPhone("");
      setRefundReason("");
      setRefundErrors({});
      await Promise.all([
        refreshAll(),
        queryClient.invalidateQueries({ queryKey: ["ads-admin", "audit-logs"] }),
      ]);
    } catch (err) {
      const parsed = parseFormError(err, "Could not send this refund.");
      setRefundErrors(parsed.fields);
      setRefundError(parsed.message);
      // A server response means the attempt was recorded and failed; a fresh
      // key allows a deliberate retry. Network errors keep the key so a retry
      // cannot create a duplicate payout.
      const hasServerResponse = Boolean(
        (err as { response?: unknown } | null)?.response,
      );
      if (hasServerResponse) setRefundKey(newIdempotencyKey());
    } finally {
      setRefunding(false);
    }
  }

  function selectSubTab(next: FinanceTab) {
    setSubTab(next);
    setRefundWallet(null);
  }

  const wallets = walletsQuery.data?.results ?? [];
  const walletCount = walletsQuery.data?.count ?? 0;
  const transactions = transactionsQuery.data?.results ?? [];
  const transactionCount = transactionsQuery.data?.count ?? 0;
  const invoices = invoicesQuery.data?.results ?? [];
  const invoiceCount = invoicesQuery.data?.count ?? 0;
  const topups = topupsQuery.data?.results ?? [];
  const topupCount = topupsQuery.data?.count ?? 0;

  const walletBalance = refundWallet ? Number(refundWallet.balance) : 0;

  return (
    <div className="ads-stack">
      <div className="ads-section-head">
        <div>
          <h2>Finance</h2>
          <p>
            Seller wallets, campaign budgets, Mobile Money top-ups, platform fee revenue,
            refunds, ledger transactions and receipts. Deposits are held as wallet balance
            and only become spend when Meta reports delivery.
          </p>
        </div>
        <div className="ads-actions">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void refreshAll()}
            disabled={activeFetching || financeQuery.isFetching}
          >
            {activeFetching || financeQuery.isFetching ? (
              <SpinIcon />
            ) : (
              <HugeiconsIcon icon={RefreshIcon} size={14} />
            )}
            Refresh
          </button>
        </div>
      </div>

      {financeQuery.isLoading && !finance ? (
        <LoadingBlock label="Loading finance summary…" />
      ) : financeQuery.isError && !finance ? (
        <InlineAlert
          tone="danger"
          action={
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => void financeQuery.refetch()}
            >
              Try again
            </button>
          }
        >
          {apiErrorMessage(financeQuery.error, "Could not load the finance summary.")}
        </InlineAlert>
      ) : finance ? (
        <>
          <div className="ads-grid ads-grid--4">
            <StatCard
              label="Seller wallet balance"
              value={formatMoney(finance.wallets.total_balance, currency)}
              sub="Unallocated funds available to launch campaigns or refund"
              icon={Wallet01Icon}
            />
            <StatCard
              label="Reserved for campaigns"
              value={formatMoney(finance.wallets.total_reserved, currency)}
              sub="Held against approved and live campaign budgets"
            />
            <StatCard
              label="Total deposited"
              value={formatMoney(finance.wallets.total_deposited, currency)}
              sub="Confirmed Mobile Money top-ups"
            />
            <StatCard
              label="Total ad spend"
              value={formatMoney(finance.wallets.total_spent, currency)}
              sub="Meta-reported spend reconciled to budgets"
            />
            <StatCard
              label="Koraa service fees"
              value={formatMoney(finance.wallets.total_fees, currency)}
              sub="Platform fee revenue from launches"
            />
            <StatCard
              label="Total refunded"
              value={formatMoney(finance.wallets.total_refunded, currency)}
              sub="Completed Mobile Money payouts"
            />
            <StatCard
              label="Pending top-ups"
              value={formatMoney(finance.pending_topups.amount, currency)}
              sub={`${formatNumber(finance.pending_topups.count)} awaiting confirmation or review`}
            />
            <StatCard
              label="Refund control"
              value={refundsEnabled ? "Enabled" : "Disabled"}
              sub={
                refundsEnabled
                  ? "Operators can refund available wallet balances"
                  : "Set ADS_ENABLE_REFUNDS to allow Mobile Money refunds"
              }
            />
          </div>

          <div className="ads-grid ads-grid--finance">
            <Panel title="Top-ups by status" subtle>
              {finance.topups.length === 0 ? (
                <span className="ads-hint">No top-up attempts recorded yet.</span>
              ) : (
                <div className="ads-table-wrap">
                  <table className="ads-table ads-table--compact">
                    <thead>
                      <tr>
                        <th>Status</th>
                        <th className="ads-num">Count</th>
                        <th className="ads-num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {finance.topups.map((row) => {
                        const meta = topupStatusMeta(row.status);
                        return (
                          <tr key={row.status}>
                            <td>
                              <ToneBadge tone={meta.tone}>{meta.label}</ToneBadge>
                            </td>
                            <td className="ads-num">{formatNumber(row.count)}</td>
                            <td className="ads-num">{formatMoney(row.amount, currency)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <Panel title="Budget allocations" subtle>
              {finance.budgets.length === 0 ? (
                <span className="ads-hint">No campaign budgets allocated yet.</span>
              ) : (
                <div className="ads-table-wrap">
                  <table className="ads-table ads-table--compact">
                    <thead>
                      <tr>
                        <th>Status</th>
                        <th className="ads-num">Count</th>
                        <th className="ads-num">Allocated</th>
                        <th className="ads-num">Spent</th>
                        <th className="ads-num">Released</th>
                      </tr>
                    </thead>
                    <tbody>
                      {finance.budgets.map((row) => (
                        <tr key={row.status}>
                          <td>{row.status.replace(/_/g, " ")}</td>
                          <td className="ads-num">{formatNumber(row.count)}</td>
                          <td className="ads-num">{formatMoney(row.allocated, currency)}</td>
                          <td className="ads-num">{formatMoney(row.spent, currency)}</td>
                          <td className="ads-num">{formatMoney(row.released, currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <Panel title="Completed ledger by kind" subtle>
              {finance.transactions.length === 0 ? (
                <span className="ads-hint">No completed wallet transactions yet.</span>
              ) : (
                <div className="ads-table-wrap">
                  <table className="ads-table ads-table--compact">
                    <thead>
                      <tr>
                        <th>Kind</th>
                        <th className="ads-num">Count</th>
                        <th className="ads-num">Total amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {finance.transactions.map((row) => (
                        <tr key={row.kind}>
                          <td>{transactionKindLabel(row.kind)}</td>
                          <td className="ads-num">{formatNumber(row.count)}</td>
                          <td className="ads-num">{formatMoney(row.amount, currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>
        </>
      ) : null}

      <nav className="ads-tabs" role="tablist" aria-label="Finance sections">
        {FINANCE_TABS.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            id={`ads-finance-tab-${item.value}`}
            aria-selected={subTab === item.value}
            aria-controls={`ads-finance-panel-${item.value}`}
            className="ads-tab"
            onClick={() => selectSubTab(item.value)}
          >
            <HugeiconsIcon icon={item.icon} size={15} />
            {item.label}
          </button>
        ))}
      </nav>

      <div
        role="tabpanel"
        id={`ads-finance-panel-${subTab}`}
        aria-labelledby={`ads-finance-tab-${subTab}`}
      >
        {subTab === "wallets" && (
          <div className="ads-stack">
            <div className="ads-toolbar">
              <label className="ads-field">
                <span className="ads-label">Search wallets</span>
                <input
                  type="search"
                  className="ads-input"
                  placeholder="Seller name or email"
                  value={walletSearchInput}
                  onChange={(event) => {
                    setWalletSearchInput(event.target.value);
                    setWalletPage(1);
                  }}
                />
              </label>
            </div>

            {!finance ? null : !refundsEnabled ? (
              <InlineAlert tone="neutral">
                Mobile Money refunds are currently disabled for this environment.
                Unused balances stay in seller wallets and can be used for other campaigns.
              </InlineAlert>
            ) : null}

            {walletsQuery.isLoading && !walletsQuery.data ? (
              <LoadingBlock label="Loading seller wallets…" />
            ) : walletsQuery.isError && !walletsQuery.data ? (
              <InlineAlert
                tone="danger"
                action={
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => void walletsQuery.refetch()}
                  >
                    Try again
                  </button>
                }
              >
                {apiErrorMessage(walletsQuery.error, "Could not load seller wallets.")}
              </InlineAlert>
            ) : wallets.length === 0 ? (
              <EmptyState
                icon={Wallet01Icon}
                title={walletSearch ? "No wallets match this search" : "No seller wallets yet"}
                description={
                  walletSearch
                    ? "Try a different seller name or email address."
                    : "Seller Ads wallets appear here after their first top-up."
                }
              />
            ) : (
              <>
                <div className="ads-table-wrap">
                  <table className="ads-table">
                    <thead>
                      <tr>
                        <th>Seller</th>
                        <th className="ads-num">Balance</th>
                        <th className="ads-num">Reserved</th>
                        <th className="ads-num">Deposited</th>
                        <th className="ads-num">Spent</th>
                        <th className="ads-num">Fees</th>
                        <th className="ads-num">Refunded</th>
                        <th>Updated</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {wallets.map((wallet) => (
                        <tr key={wallet.id}>
                          <td>
                            <strong>{wallet.user.full_name || "Unnamed seller"}</strong>
                            <span className="ads-hint" style={{ display: "block" }}>
                              {wallet.user.email}
                            </span>
                            {wallet.user.phone && (
                              <span className="ads-hint" style={{ display: "block" }}>
                                {wallet.user.phone}
                              </span>
                            )}
                          </td>
                          <td className="ads-num">
                            <strong>{formatMoney(wallet.balance, wallet.currency)}</strong>
                            <span className="ads-hint" style={{ display: "block" }}>
                              Available{" "}
                              {formatMoney(wallet.available_balance, wallet.currency)}
                            </span>
                          </td>
                          <td className="ads-num">
                            {formatMoney(wallet.reserved_balance, wallet.currency)}
                          </td>
                          <td className="ads-num">
                            {formatMoney(wallet.total_deposited, wallet.currency)}
                          </td>
                          <td className="ads-num">
                            {formatMoney(wallet.total_spent, wallet.currency)}
                          </td>
                          <td className="ads-num">
                            {formatMoney(wallet.total_fees, wallet.currency)}
                          </td>
                          <td className="ads-num">
                            {formatMoney(wallet.total_refunded, wallet.currency)}
                          </td>
                          <td>{formatDateTime(wallet.updated_at)}</td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => openRefund(wallet)}
                              disabled={!refundsEnabled || Number(wallet.balance) <= 0}
                              title={
                                !refundsEnabled
                                  ? "Refunds are disabled (ADS_ENABLE_REFUNDS)"
                                  : Number(wallet.balance) <= 0
                                    ? "No available wallet balance to refund"
                                    : undefined
                              }
                            >
                              <HugeiconsIcon icon={CreditCardIcon} size={14} />
                              Refund
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  page={walletPage}
                  count={walletCount}
                  pageSize={PAGE_SIZE}
                  onPage={setWalletPage}
                />
              </>
            )}
          </div>
        )}

        {subTab === "transactions" && (
          <div className="ads-stack">
            <div className="ads-toolbar">
              <label className="ads-field ads-field--narrow">
                <span className="ads-label">Kind</span>
                <select
                  className="ads-select"
                  value={txnKind}
                  onChange={(event) => {
                    setTxnKind(event.target.value);
                    setTxnPage(1);
                  }}
                >
                  {TRANSACTION_KIND_FILTERS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ads-field ads-field--narrow">
                <span className="ads-label">Status</span>
                <select
                  className="ads-select"
                  value={txnStatus}
                  onChange={(event) => {
                    setTxnStatus(event.target.value);
                    setTxnPage(1);
                  }}
                >
                  {TRANSACTION_STATUS_FILTERS.map((option) => (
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
                  placeholder="Seller email"
                  value={txnSearchInput}
                  onChange={(event) => {
                    setTxnSearchInput(event.target.value);
                    setTxnPage(1);
                  }}
                />
              </label>
            </div>

            {transactionsQuery.isLoading && !transactionsQuery.data ? (
              <LoadingBlock label="Loading wallet transactions…" />
            ) : transactionsQuery.isError && !transactionsQuery.data ? (
              <InlineAlert
                tone="danger"
                action={
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => void transactionsQuery.refetch()}
                  >
                    Try again
                  </button>
                }
              >
                {apiErrorMessage(
                  transactionsQuery.error,
                  "Could not load wallet transactions.",
                )}
              </InlineAlert>
            ) : transactions.length === 0 ? (
              <EmptyState
                icon={ReceiptTextIcon}
                title={
                  txnKind || txnStatus || txnSearch
                    ? "No transactions match these filters"
                    : "No transactions yet"
                }
                description={
                  txnKind || txnStatus || txnSearch
                    ? "Try another kind, status or seller email."
                    : "Top-ups, allocations, spend, fees, releases and refunds will appear here."
                }
              />
            ) : (
              <>
                <div className="ads-table-wrap">
                  <table className="ads-table">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>Seller</th>
                        <th>Kind</th>
                        <th className="ads-num">Amount</th>
                        <th className="ads-num">Balance after</th>
                        <th>Status</th>
                        <th>Campaign / description</th>
                        <th>Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {transactions.map((txn) => {
                        const statusMeta = transactionStatusMeta(txn.status);
                        return (
                          <tr key={txn.id}>
                            <td>{formatDateTime(txn.created_at)}</td>
                            <td>
                              <strong>{txn.user.full_name || "Seller"}</strong>
                              <span className="ads-hint" style={{ display: "block" }}>
                                {txn.user.email}
                              </span>
                            </td>
                            <td>{txn.kind_display || transactionKindLabel(txn.kind)}</td>
                            <td className="ads-num">
                              <strong>{formatMoney(txn.amount, txn.currency)}</strong>
                            </td>
                            <td className="ads-num">
                              {formatMoney(txn.balance_after, txn.currency)}
                              <span className="ads-hint" style={{ display: "block" }}>
                                Reserved {formatMoney(txn.reserved_after, txn.currency)}
                              </span>
                            </td>
                            <td>
                              <ToneBadge tone={statusMeta.tone}>
                                {statusMeta.label}
                              </ToneBadge>
                            </td>
                            <td>
                              {txn.campaign ? (
                                <span className="ads-code">Campaign {txn.campaign}</span>
                              ) : (
                                "—"
                              )}
                              {txn.description && (
                                <span className="ads-hint" style={{ display: "block" }}>
                                  {txn.description}
                                </span>
                              )}
                              {txn.reference && (
                                <span className="ads-hint" style={{ display: "block" }}>
                                  Ref: {txn.reference}
                                </span>
                              )}
                            </td>
                            <td>
                              <MetadataDetails value={txn.metadata} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  page={txnPage}
                  count={transactionCount}
                  pageSize={PAGE_SIZE}
                  onPage={setTxnPage}
                />
              </>
            )}
          </div>
        )}

        {subTab === "invoices" && (
          <div className="ads-stack">
            <div className="ads-toolbar">
              <label className="ads-field ads-field--narrow">
                <span className="ads-label">Document kind</span>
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
              <label className="ads-field">
                <span className="ads-label">Search</span>
                <input
                  type="search"
                  className="ads-input"
                  placeholder="Invoice number or seller email"
                  value={invoiceSearchInput}
                  onChange={(event) => {
                    setInvoiceSearchInput(event.target.value);
                    setInvoicePage(1);
                  }}
                />
              </label>
            </div>

            {invoicesQuery.isLoading && !invoicesQuery.data ? (
              <LoadingBlock label="Loading invoices and receipts…" />
            ) : invoicesQuery.isError && !invoicesQuery.data ? (
              <InlineAlert
                tone="danger"
                action={
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => void invoicesQuery.refetch()}
                  >
                    Try again
                  </button>
                }
              >
                {apiErrorMessage(invoicesQuery.error, "Could not load invoices.")}
              </InlineAlert>
            ) : invoices.length === 0 ? (
              <EmptyState
                icon={File01Icon}
                title={
                  invoiceKind || invoiceSearch
                    ? "No documents match these filters"
                    : "No invoices or receipts yet"
                }
                description={
                  invoiceKind || invoiceSearch
                    ? "Try another document kind or search term."
                    : "Top-up receipts, campaign invoices and refund receipts will appear here."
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
                        <th>Seller</th>
                        <th>Kind</th>
                        <th className="ads-num">Amount</th>
                        <th>Status</th>
                        <th>Request / campaign</th>
                        <th>Line items</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoices.map((invoice) => {
                        const statusMeta = invoiceStatusMeta(invoice.status);
                        return (
                          <tr key={invoice.id}>
                            <td>
                              <strong>{invoice.number}</strong>
                            </td>
                            <td>{formatDateTime(invoice.issued_at)}</td>
                            <td>
                              <strong>{invoice.user.full_name || "Seller"}</strong>
                              <span className="ads-hint" style={{ display: "block" }}>
                                {invoice.user.email}
                              </span>
                            </td>
                            <td>{invoice.kind_display || invoice.kind.replace(/_/g, " ")}</td>
                            <td className="ads-num">
                              <strong>{formatMoney(invoice.amount, invoice.currency)}</strong>
                            </td>
                            <td>
                              <ToneBadge tone={statusMeta.tone}>
                                {statusMeta.label}
                              </ToneBadge>
                            </td>
                            <td>
                              {invoice.campaign && (
                                <span className="ads-code" style={{ display: "block" }}>
                                  Campaign {invoice.campaign}
                                </span>
                              )}
                              {invoice.request && (
                                <span className="ads-hint" style={{ display: "block" }}>
                                  Request {invoice.request}
                                </span>
                              )}
                              {!invoice.campaign && !invoice.request && "—"}
                            </td>
                            <td>
                              {invoice.line_items.length === 0 ? (
                                <span className="ads-hint">—</span>
                              ) : (
                                <details>
                                  <summary className="ads-hint" style={{ cursor: "pointer" }}>
                                    {invoice.line_items.length} item
                                    {invoice.line_items.length === 1 ? "" : "s"}
                                  </summary>
                                  <pre
                                    className="ads-code"
                                    style={{
                                      margin: "6px 0 0",
                                      maxWidth: 340,
                                      whiteSpace: "pre-wrap",
                                      overflowWrap: "anywhere",
                                      fontSize: 11.5,
                                    }}
                                  >
                                    {JSON.stringify(invoice.line_items, null, 2)}
                                  </pre>
                                </details>
                              )}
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
          </div>
        )}

        {subTab === "topups" && (
          <div className="ads-stack">
            <div className="ads-toolbar">
              <label className="ads-field ads-field--narrow">
                <span className="ads-label">Status</span>
                <select
                  className="ads-select"
                  value={topupStatus}
                  onChange={(event) => {
                    setTopupStatus(event.target.value);
                    setTopupPage(1);
                  }}
                >
                  {TOPUP_STATUS_FILTERS.map((option) => (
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
                  placeholder="Seller email"
                  value={topupSearchInput}
                  onChange={(event) => {
                    setTopupSearchInput(event.target.value);
                    setTopupPage(1);
                  }}
                />
              </label>
            </div>

            {topupsQuery.isLoading && !topupsQuery.data ? (
              <LoadingBlock label="Loading Mobile Money top-ups…" />
            ) : topupsQuery.isError && !topupsQuery.data ? (
              <InlineAlert
                tone="danger"
                action={
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => void topupsQuery.refetch()}
                  >
                    Try again
                  </button>
                }
              >
                {apiErrorMessage(topupsQuery.error, "Could not load top-ups.")}
              </InlineAlert>
            ) : topups.length === 0 ? (
              <EmptyState
                icon={CreditCardIcon}
                title={
                  topupStatus || topupSearch
                    ? "No top-ups match these filters"
                    : "No top-ups yet"
                }
                description={
                  topupStatus || topupSearch
                    ? "Try another status or seller email."
                    : "Seller Mobile Money wallet top-up attempts will appear here."
                }
              />
            ) : (
              <>
                <div className="ads-table-wrap">
                  <table className="ads-table">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>Seller</th>
                        <th className="ads-num">Amount</th>
                        <th>Status</th>
                        <th>Phone</th>
                        <th>Settled</th>
                        <th>Message</th>
                      </tr>
                    </thead>
                    <tbody>
                      {topups.map((topup) => {
                        const statusMeta = topupStatusMeta(topup.status);
                        return (
                          <tr key={topup.id}>
                            <td>{formatDateTime(topup.created_at)}</td>
                            <td>
                              <strong>{topup.user.full_name || "Seller"}</strong>
                              <span className="ads-hint" style={{ display: "block" }}>
                                {topup.user.email}
                              </span>
                            </td>
                            <td className="ads-num">
                              <strong>{formatMoney(topup.amount, topup.currency)}</strong>
                            </td>
                            <td>
                              <ToneBadge tone={statusMeta.tone}>
                                {statusMeta.label}
                              </ToneBadge>
                            </td>
                            <td>{topup.phone_masked || "—"}</td>
                            <td>
                              {topup.settled_at ? formatDateTime(topup.settled_at) : "—"}
                            </td>
                            <td>{topup.error_message || "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  page={topupPage}
                  count={topupCount}
                  pageSize={PAGE_SIZE}
                  onPage={setTopupPage}
                />
              </>
            )}
          </div>
        )}
      </div>

      <Modal
        open={Boolean(refundWallet)}
        title="Refund seller wallet"
        subtitle={
          refundWallet
            ? `${refundWallet.user.full_name || "Seller"} · ${refundWallet.user.email}`
            : undefined
        }
        onClose={closeRefund}
      >
        {refundWallet ? (
          <form className="ads-form" onSubmit={(event) => void submitRefund(event)} noValidate>
            {refundError && <InlineAlert tone="danger">{refundError}</InlineAlert>}
            <InlineAlert tone="neutral">
              Refunds pay unused wallet balance back to Mobile Money. The amount is held
              from the wallet while the payment provider processes it; if the payout is
              rejected the funds return to the wallet with an adjustment entry. Reserved
              campaign budgets cannot be refunded until the campaign is stopped or
              completed.
            </InlineAlert>
            <KeyValue
              items={[
                { label: "Seller", value: refundWallet.user.full_name || "Seller" },
                { label: "Email", value: refundWallet.user.email },
                {
                  label: "Available balance",
                  value: formatMoney(refundWallet.balance, refundWallet.currency),
                },
                {
                  label: "Reserved for campaigns",
                  value: formatMoney(refundWallet.reserved_balance, refundWallet.currency),
                },
                {
                  label: "Total refunded",
                  value: formatMoney(refundWallet.total_refunded, refundWallet.currency),
                },
              ]}
            />
            <div className="ads-form-grid">
              <FormField
                label={`Refund amount (${refundWallet.currency})`}
                error={refundErrors.amount}
                hint={`Maximum ${formatMoney(walletBalance, refundWallet.currency)} — whole XAF amount only.`}
              >
                <input
                  type="number"
                  min={1}
                  max={walletBalance}
                  step={1}
                  inputMode="numeric"
                  className={`ads-input${refundErrors.amount ? " ads-input--error" : ""}`}
                  value={refundAmount}
                  onChange={(event) => {
                    setRefundAmount(event.target.value);
                    setRefundError("");
                    setRefundErrors((prev) => {
                      if (!prev.amount) return prev;
                      const next = { ...prev };
                      delete next.amount;
                      return next;
                    });
                  }}
                  disabled={refunding}
                />
              </FormField>
              <FormField
                label="Mobile Money number"
                error={refundErrors.phone}
                hint="Number that should receive the Mobile Money payout."
              >
                <input
                  type="tel"
                  autoComplete="off"
                  placeholder="2376XXXXXXXX"
                  className={`ads-input${refundErrors.phone ? " ads-input--error" : ""}`}
                  value={refundPhone}
                  onChange={(event) => {
                    setRefundPhone(event.target.value);
                    setRefundError("");
                    setRefundErrors((prev) => {
                      if (!prev.phone) return prev;
                      const next = { ...prev };
                      delete next.phone;
                      return next;
                    });
                  }}
                  disabled={refunding}
                />
              </FormField>
              <FormField
                label="Reason"
                optional
                error={refundErrors.reason}
                full
              >
                <textarea
                  className="ads-textarea"
                  rows={2}
                  maxLength={300}
                  placeholder="Optional note for the audit trail and seller receipt"
                  value={refundReason}
                  onChange={(event) => setRefundReason(event.target.value)}
                  disabled={refunding}
                />
              </FormField>
            </div>
            {!refundsEnabled && (
              <InlineAlert tone="warning">
                Refunds are disabled in this environment. Enable ADS_ENABLE_REFUNDS to
                send payouts.
              </InlineAlert>
            )}
            <div className="ads-actions">
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={refunding || !refundsEnabled}
              >
                {refunding ? <SpinIcon /> : <HugeiconsIcon icon={CreditCardIcon} size={14} />}
                {refunding ? "Sending refund…" : "Send refund"}
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setRefundWallet(null);
                  setRefundErrors({});
                  setRefundError("");
                }}
                disabled={refunding}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
