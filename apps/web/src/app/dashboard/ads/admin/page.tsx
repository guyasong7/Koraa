"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  ArrowLeft01Icon,
  ChartLineData01Icon,
  CheckmarkCircle02Icon,
  EyeIcon,
  File01Icon,
  Megaphone01Icon,
  Settings02Icon,
  Wallet01Icon,
} from "@hugeicons/core-free-icons";
import { useAuthStore } from "@/stores/auth";
import { adsApi } from "@/lib/adsApi";
import {
  EmptyState,
  LoadingBlock,
  formatMoney,
  formatNumber,
} from "../AdsUi";
import AdminOverview from "./AdminOverview";
import AdminRequests from "./AdminRequests";
import AdminCampaigns from "./AdminCampaigns";
import AdminMeta from "./AdminMeta";
import AdminFinance from "./AdminFinance";
import AdminReports from "./AdminReports";
import AdminAudit from "./AdminAudit";
import type { AdminTab } from "./types";
import "../ads.css";

const TABS: Array<{
  value: AdminTab;
  label: string;
  icon: React.ComponentProps<typeof HugeiconsIcon>["icon"];
}> = [
  { value: "overview", label: "Overview", icon: EyeIcon },
  { value: "requests", label: "Requests", icon: File01Icon },
  { value: "campaigns", label: "Campaigns", icon: Megaphone01Icon },
  { value: "meta", label: "Meta setup", icon: Settings02Icon },
  { value: "finance", label: "Finance", icon: Wallet01Icon },
  { value: "reports", label: "Reports", icon: ChartLineData01Icon },
  { value: "audit", label: "Audit", icon: CheckmarkCircle02Icon },
];

function isAdminTab(value: string | null): value is AdminTab {
  return Boolean(value && TABS.some((tab) => tab.value === value));
}

export default function AdsAdminPage() {
  const user = useAuthStore((state) => state.user);
  const isPlatformOwner = Boolean(
    user &&
      (user.is_superuser ||
        user.is_staff ||
        user.role === "admin" ||
        user.role === "staff"),
  );

  const [tab, setTab] = useState<AdminTab>("overview");
  const [openRequestId, setOpenRequestId] = useState<string | null>(null);
  const [openCampaignId, setOpenCampaignId] = useState<string | null>(null);

  const updateUrl = useCallback(
    (nextTab: AdminTab, extra?: { request?: string; campaign?: string }) => {
      if (typeof window === "undefined") return;
      const params = new URLSearchParams();
      if (nextTab !== "overview") params.set("tab", nextTab);
      if (extra?.request) params.set("request", extra.request);
      if (extra?.campaign) params.set("campaign", extra.campaign);
      const query = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${query ? `?${query}` : ""}`,
      );
    },
    [],
  );

  // Deep links: /dashboard/ads/admin?tab=finance, ?tab=requests&request=<id>,
  // ?tab=campaigns&campaign=<id>. Read on mount and on browser navigation.
  useEffect(() => {
    if (!isPlatformOwner) return;
    const apply = () => {
      const params = new URLSearchParams(window.location.search);
      const requestedTab = params.get("tab");
      const requestParam = params.get("request");
      const campaignParam = params.get("campaign");
      if (requestParam) {
        setOpenRequestId(requestParam);
        setTab("requests");
      } else if (campaignParam) {
        setOpenCampaignId(campaignParam);
        setTab("campaigns");
      } else if (isAdminTab(requestedTab)) {
        setTab(requestedTab);
      }
    };
    apply();
    window.addEventListener("popstate", apply);
    return () => window.removeEventListener("popstate", apply);
  }, [isPlatformOwner]);

  const overviewQuery = useQuery({
    queryKey: ["ads-admin", "overview"],
    queryFn: () => adsApi.admin.overview().then((r) => r.data),
    enabled: isPlatformOwner,
    staleTime: 10_000,
  });

  function selectTab(next: AdminTab) {
    setTab(next);
    setOpenRequestId(null);
    setOpenCampaignId(null);
    updateUrl(next);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleOpenCampaign(campaignId: string) {
    setOpenCampaignId(campaignId);
    setOpenRequestId(null);
    setTab("campaigns");
    updateUrl("campaigns", { campaign: campaignId });
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (!user) {
    return (
      <div className="ads-page">
        <LoadingBlock label="Checking operator access…" />
      </div>
    );
  }

  if (!isPlatformOwner) {
    return (
      <div className="ads-page">
        <div className="ads-panel">
          <EmptyState
            icon={Alert02Icon}
            title="Operator access required"
            description="The Koraa Ads admin console is restricted to platform operators. You can still create and manage your own ads from the seller Ads dashboard."
            action={
              <Link href="/dashboard/ads" className="btn btn-primary btn-sm">
                <HugeiconsIcon icon={ArrowLeft01Icon} size={14} />
                Back to Ads
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  const overview = overviewQuery.data;
  const currency = "XAF";

  return (
    <div className="ads-page">
      <header className="ads-hero">
        <p className="ads-eyebrow">Koraa Ads · Operations</p>
        <h1>Ads Admin Console</h1>
        <p>
          Review seller ad requests, publish and manage campaigns on Meta, configure the
          Meta integration, monitor wallets, fees and refunds, inspect delivery reports
          and audit every operator action.
        </p>
        <div className="ads-hero__stats">
          {overview ? (
            <>
              <span className="ads-hero__stat">
                <strong>{formatNumber(overview.requests.pending_review)}</strong> pending
                review
              </span>
              <span className="ads-hero__stat">
                <strong>{formatNumber(overview.campaigns.live)}</strong> live campaigns
              </span>
              <span className="ads-hero__stat">
                Wallet float{" "}
                <strong>{formatMoney(overview.finance.wallet_balance, currency)}</strong>
              </span>
              <span className="ads-hero__stat">
                <strong>{formatNumber(overview.campaigns.failed)}</strong> needing
                attention
              </span>
            </>
          ) : (
            <span className="ads-hero__stat">Platform operator workspace</span>
          )}
        </div>
        <div className="ads-hero__actions">
          <Link href="/dashboard/ads" className="btn btn-outline btn-sm">
            <HugeiconsIcon icon={ArrowLeft01Icon} size={14} />
            Back to seller Ads
          </Link>
        </div>
      </header>

      <nav className="ads-tabs" role="tablist" aria-label="Ads admin sections">
        {TABS.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            id={`ads-admin-tab-${item.value}`}
            aria-selected={tab === item.value}
            aria-controls={`ads-admin-panel-${item.value}`}
            className="ads-tab"
            onClick={() => selectTab(item.value)}
          >
            <HugeiconsIcon icon={item.icon} size={15} />
            {item.label}
          </button>
        ))}
      </nav>

      <div
        role="tabpanel"
        id={`ads-admin-panel-${tab}`}
        aria-labelledby={`ads-admin-tab-${tab}`}
      >
        {tab === "overview" && <AdminOverview onNavigate={selectTab} />}

        {tab === "requests" && (
          <AdminRequests
            initialRequestId={openRequestId}
            onInitialRequestHandled={() => {
              setOpenRequestId(null);
              updateUrl("requests");
            }}
            onOpenCampaign={handleOpenCampaign}
          />
        )}

        {tab === "campaigns" && (
          <AdminCampaigns
            initialCampaignId={openCampaignId}
            onInitialCampaignHandled={() => {
              setOpenCampaignId(null);
              updateUrl("campaigns");
            }}
          />
        )}

        {tab === "meta" && <AdminMeta />}

        {tab === "finance" && <AdminFinance />}

        {tab === "reports" && <AdminReports onOpenCampaign={handleOpenCampaign} />}

        {tab === "audit" && <AdminAudit />}
      </div>
    </div>
  );
}
