"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import {
  Megaphone01Icon,
  Target01Icon,
  Wallet01Icon,
  Shield01Icon,
  ChartLineData01Icon,
  SparklesIcon,
} from "@hugeicons/core-free-icons";
import type { AdsSellerOverview } from "@/lib/adsTypes";
import {
  InlineAlert,
  LoadingBlock,
  Panel,
  StatCard,
  ToneBadge,
  formatMoney,
} from "./AdsUi";

export default function SellerOverview({
  overview,
  loading,
  error,
  onRetry,
  onCreate,
  onWallet,
}: {
  overview: AdsSellerOverview | undefined;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onCreate: () => void;
  onWallet: () => void;
}) {
  if (loading && !overview) {
    return <LoadingBlock label="Loading your Ads overview…" />;
  }
  if (error && !overview) {
    return (
      <InlineAlert
        tone="danger"
        action={
          <button type="button" className="btn btn-outline btn-sm" onClick={onRetry}>
            Try again
          </button>
        }
      >
        {error}
      </InlineAlert>
    );
  }
  if (!overview) return null;

  const wallet = overview.wallet;
  const availablePlacements = overview.placements.filter((p) => p.available);
  const meta = overview.meta;

  return (
    <div className="ads-stack">
      {!meta.configured ? (
        <InlineAlert tone="warning" role="status">
          <strong>Meta advertising setup is in progress.</strong> You can prepare an ad
          request now, but placements stay unavailable to submit until Koraa completes
          the Meta connection. We never promise a placement that is not ready.
        </InlineAlert>
      ) : !meta.token_valid ? (
        <InlineAlert tone="warning" role="status">
          The Meta connection needs attention. Koraa support has been notified — existing
          campaigns may keep running, but new requests cannot be submitted until it is
          restored.
        </InlineAlert>
      ) : (
        <InlineAlert tone="success" role="status">
          <strong>Meta Ads is connected.</strong> Every campaign starts paused for Koraa
          review, then goes live from your wallet balance.
        </InlineAlert>
      )}

      <div className="ads-grid ads-grid--4">
        <StatCard
          label="Available balance"
          value={formatMoney(wallet.balance, wallet.currency)}
          sub="Ready to fund new campaigns or top-up budget"
          icon={Wallet01Icon}
        />
        <StatCard
          label="Reserved for ads"
          value={formatMoney(wallet.reserved_balance, wallet.currency)}
          sub="Budget committed to running campaigns"
          icon={Target01Icon}
        />
        <StatCard
          label="Total ad spend"
          value={formatMoney(wallet.total_spent, wallet.currency)}
          sub={`${formatMoney(wallet.total_deposited, wallet.currency)} deposited so far`}
          icon={ChartLineData01Icon}
        />
        <StatCard
          label="Service fee"
          value={`${overview.service_fee_percent}%`}
          sub={`Added when a campaign launches · min budget ${formatMoney(
            overview.min_budget,
            overview.currency,
          )}`}
          icon={Megaphone01Icon}
        />
      </div>

      <div className="ads-grid ads-grid--wide-left">
        <Panel
          title="Launch a campaign in minutes"
          description="Inside Ads Manager you handle the creative and audience; Koraa handles Meta setup, policy checks, publishing and spend reporting."
          action={
            <button type="button" className="btn btn-primary btn-sm" onClick={onCreate}>
              <HugeiconsIcon icon={Megaphone01Icon} size={15} />
              Create an ad
            </button>
          }
        >
          <div className="ads-grid ads-grid--2">
            <button type="button" className="ads-choice" onClick={onCreate}>
              <span className="ads-choice__title">
                <HugeiconsIcon icon={SparklesIcon} size={16} color="var(--brand-text)" />
                Describe your ad
              </span>
              <span className="ads-choice__desc">
                Pick a product, storefront or external URL, upload an image or video and
                set a budget. No Meta account required.
              </span>
            </button>
            <button type="button" className="ads-choice" onClick={onWallet}>
              <span className="ads-choice__title">
                <HugeiconsIcon icon={Wallet01Icon} size={16} color="var(--brand-text)" />
                Fund your wallet
              </span>
              <span className="ads-choice__desc">
                Top up with Mobile Money. Your deposit stays in your wallet until a
                campaign launches — it is never counted as spent.
              </span>
            </button>
          </div>
          <div className="ads-kv">
            <div className="ads-kv__item">
              <span className="ads-kv__label">Minimum ad budget</span>
              <span className="ads-kv__value">
                {formatMoney(overview.min_budget, overview.currency)}
              </span>
            </div>
            <div className="ads-kv__item">
              <span className="ads-kv__label">Maximum ad budget</span>
              <span className="ads-kv__value">
                {formatMoney(overview.max_budget, overview.currency, { compact: true })}
              </span>
            </div>
            <div className="ads-kv__item">
              <span className="ads-kv__label">Duration</span>
              <span className="ads-kv__value">
                {overview.min_duration_days} – {overview.max_duration_days} days
              </span>
            </div>
            <div className="ads-kv__item">
              <span className="ads-kv__label">Top-up range</span>
              <span className="ads-kv__value">
                From {formatMoney(overview.min_topup, overview.currency)}
              </span>
            </div>
          </div>
        </Panel>

        <Panel
          title="Where your ads can run"
          description="Availability comes from Koraa's live Meta configuration. WhatsApp Status stays off unless Meta eligibility and the needed identity are in place."
        >
          <div className="ads-stack--sm">
            <div className="ads-badge-row">
              <ToneBadge tone={meta.configured ? "success" : "warning"}>
                {meta.configured ? "Meta connected" : "Meta setup pending"}
              </ToneBadge>
              <ToneBadge tone={meta.whatsapp_status_enabled ? "brand" : "neutral"}>
                WhatsApp Status {meta.whatsapp_status_enabled ? "enabled" : "not enabled"}
              </ToneBadge>
            </div>
            <div className="ads-stack--sm">
              {overview.placements.map((placement) => (
                <div className="ads-health-row" key={placement.key}>
                  <div>
                    <strong>{placement.label}</strong>
                    {placement.recommended && placement.available && (
                      <span
                        className="ads-hint"
                        style={{ display: "block", marginTop: 2 }}
                      >
                        Recommended starting placement
                      </span>
                    )}
                  </div>
                  <ToneBadge tone={placement.available ? "success" : "neutral"}>
                    {placement.available ? "Available" : "Unavailable"}
                  </ToneBadge>
                </div>
              ))}
            </div>
            <p className="ads-hint">
              {availablePlacements.length > 0
                ? `${availablePlacements.length} placement${
                    availablePlacements.length === 1 ? "" : "s"
                  } ready for new requests.`
                : "No placements are available yet. Contact Koraa Ads support once Meta setup is complete."}
            </p>
          </div>
        </Panel>
      </div>

      <Panel
        title="How Koraa Ads works"
        description="Every campaign follows the same controlled path from request to reporting."
      >
        <div className="ads-grid ads-grid--4">
          <div className="ads-review-block">
            <span className="ads-kv__label">Step 1</span>
            <h4>Submit your request</h4>
            <p className="ads-note">
              Choose the destination, upload your creative, describe the offer, then pick
              audience, placements and budget with a clear cost estimate.
            </p>
          </div>
          <div className="ads-review-block">
            <span className="ads-kv__label">Step 2</span>
            <h4>Koraa reviews it</h4>
            <p className="ads-note">
              Our team checks policy, ownership rights and Meta readiness. We may approve,
              request changes, or reject with a reason.
            </p>
          </div>
          <div className="ads-review-block">
            <span className="ads-kv__label">Step 3</span>
            <h4>We publish &amp; activate</h4>
            <p className="ads-note">
              On approval, the campaign is built on Meta in a paused state and only
              activated after confirmation. Budget plus service fee is reserved from
              your wallet.
            </p>
          </div>
          <div className="ads-review-block">
            <span className="ads-kv__label">Step 4</span>
            <h4>Track &amp; manage</h4>
            <p className="ads-note">
              Follow delivery, spend and results from your dashboard. Pause or resume
              anytime; unused budget returns to your available balance at the end.
            </p>
          </div>
        </div>
        <div className="ads-actions">
          <HugeiconsIcon icon={Shield01Icon} size={16} color="var(--brand-text)" />
          <span className="ads-hint">
            Only advertise products or brands you own or have permission to use. Ads must
            not mislead or promote prohibited content. Koraa does not use your Meta
            account or store your card details.
          </span>
        </div>
      </Panel>
    </div>
  );
}
