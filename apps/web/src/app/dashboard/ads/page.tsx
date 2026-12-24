"use client";

import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  ChartLineData01Icon,
  EyeIcon,
  File01Icon,
  Megaphone01Icon,
  RefreshIcon,
  Wallet01Icon,
} from "@hugeicons/core-free-icons";
import { adsApi } from "@/lib/adsApi";
import type { AdsRequest, AdsSellerOverview } from "@/lib/adsTypes";
import { apiErrorMessage } from "@/lib/apiErrors";
import {
  InlineAlert,
  LoadingBlock,
  SpinIcon,
} from "./AdsUi";
import SellerOverview from "./SellerOverview";
import CreateAdWizard from "./CreateAdWizard";
import SellerRequests from "./SellerRequests";
import SellerCampaigns from "./SellerCampaigns";
import SellerWallet from "./SellerWallet";
import "./ads.css";

type Tab = "overview" | "create" | "requests" | "campaigns" | "wallet";

const TABS: Array<{
  value: Tab;
  label: string;
  icon: React.ComponentProps<typeof HugeiconsIcon>["icon"];
}> = [
  { value: "overview", label: "Overview", icon: EyeIcon },
  { value: "create", label: "Create an ad", icon: Megaphone01Icon },
  { value: "requests", label: "Requests", icon: File01Icon },
  { value: "campaigns", label: "Campaigns", icon: ChartLineData01Icon },
  { value: "wallet", label: "Wallet", icon: Wallet01Icon },
];

function isTab(value: string | null): value is Tab {
  return Boolean(value && TABS.some((tab) => tab.value === value));
}

export default function AdsSellerPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("overview");
  const [openRequestId, setOpenRequestId] = useState<string | null>(null);
  const [openCampaignId, setOpenCampaignId] = useState<string | null>(null);

  const updateUrl = useCallback(
    (nextTab: Tab, extra?: { request?: string; campaign?: string }) => {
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

  // Deep links: /dashboard/ads?tab=wallet, ?tab=requests&request=<id>,
  // ?tab=campaigns&campaign=<id>. Read on mount and on browser navigation.
  useEffect(() => {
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
      } else if (isTab(requestedTab)) {
        setTab(requestedTab);
      }
    };
    apply();
    window.addEventListener("popstate", apply);
    return () => window.removeEventListener("popstate", apply);
  }, []);

  const overviewQuery = useQuery({
    queryKey: ["ads", "overview"],
    queryFn: () => adsApi.overview().then((r) => r.data),
    staleTime: 15_000,
  });
  const overview: AdsSellerOverview | undefined = overviewQuery.data;

  function selectTab(next: Tab) {
    setTab(next);
    setOpenRequestId(null);
    setOpenCampaignId(null);
    updateUrl(next);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleSubmitted(request: AdsRequest) {
    void queryClient.invalidateQueries({ queryKey: ["ads", "requests"] });
    void queryClient.invalidateQueries({ queryKey: ["ads", "overview"] });
    setOpenRequestId(request.id);
    setOpenCampaignId(null);
    setTab("requests");
    updateUrl("requests", { request: request.id });
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleOpenCampaign(campaignId: string) {
    setOpenCampaignId(campaignId);
    setOpenRequestId(null);
    setTab("campaigns");
    updateUrl("campaigns", { campaign: campaignId });
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const wallet = overview?.wallet;
  const availableCount = overview?.placements.filter((p) => p.available).length ?? 0;

  return (
    <div className="ads-page">
      <header className="ads-hero">
        <p className="ads-eyebrow">Koraa Ads</p>
        <h1>Put your offers in front of the right shoppers.</h1>
        <p>
          Pick a product, storefront or website, upload your creative and set a budget.
          Koraa handles Meta setup, review, publishing and spend reporting — no Facebook
          account, Business portfolio or Ads Manager needed.
        </p>
        <div className="ads-hero__stats">
          <span className="ads-hero__stat">
            <strong>{availableCount}</strong>{" "}
            {availableCount === 1 ? "placement" : "placements"} ready
          </span>
          {overview && (
            <>
              <span className="ads-hero__stat">
                Service fee <strong>{overview.service_fee_percent}%</strong>
              </span>
              <span className="ads-hero__stat">
                Wallet balance <strong>{wallet?.balance ?? "0"} {wallet?.currency ?? "XAF"}</strong>
              </span>
            </>
          )}
        </div>
        <div className="ads-hero__actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => selectTab("create")}
          >
            <HugeiconsIcon icon={Megaphone01Icon} size={15} />
            Create an ad
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => selectTab("wallet")}
          >
            <HugeiconsIcon icon={Wallet01Icon} size={15} />
            Top up wallet
          </button>
          {tab !== "overview" && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => selectTab("overview")}
            >
              View overview
              <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
            </button>
          )}
        </div>
      </header>

      <nav className="ads-tabs" role="tablist" aria-label="Koraa Ads sections">
        {TABS.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            id={`ads-tab-${item.value}`}
            aria-selected={tab === item.value}
            aria-controls={`ads-panel-${item.value}`}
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
        id={`ads-panel-${tab}`}
        aria-labelledby={`ads-tab-${tab}`}
      >
        {tab === "overview" && (
          <SellerOverview
            overview={overview}
            loading={overviewQuery.isLoading}
            error={
              overviewQuery.isError
                ? apiErrorMessage(overviewQuery.error, "Could not load your Ads overview.")
                : null
            }
            onRetry={() => void overviewQuery.refetch()}
            onCreate={() => selectTab("create")}
            onWallet={() => selectTab("wallet")}
          />
        )}

        {tab === "create" && (
          <div className="ads-stack">
            <div className="ads-section-head">
              <div>
                <h2>Create an ad request</h2>
                <p>
                  Six short steps. Nothing is published or charged until Koraa reviews and
                  launches your request.
                </p>
              </div>
            </div>
            {overview ? (
              <CreateAdWizard
                overview={overview}
                onSubmitted={handleSubmitted}
                onGoWallet={() => selectTab("wallet")}
              />
            ) : overviewQuery.isLoading ? (
              <LoadingBlock label="Preparing the ad wizard…" />
            ) : overviewQuery.isError ? (
              <InlineAlert
                tone="danger"
                action={
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => void overviewQuery.refetch()}
                  >
                    {overviewQuery.isFetching ? <SpinIcon /> : <HugeiconsIcon icon={RefreshIcon} size={14} />}
                    Try again
                  </button>
                }
              >
                {apiErrorMessage(
                  overviewQuery.error,
                  "Could not load the details needed to create an ad.",
                )}
              </InlineAlert>
            ) : null}
          </div>
        )}

        {tab === "requests" && (
          <SellerRequests
            initialRequestId={openRequestId}
            onInitialRequestHandled={() => {
              setOpenRequestId(null);
              updateUrl("requests");
            }}
            onCreate={() => selectTab("create")}
            onOpenCampaign={handleOpenCampaign}
          />
        )}

        {tab === "campaigns" && (
          <SellerCampaigns
            initialCampaignId={openCampaignId}
            onInitialCampaignHandled={() => {
              setOpenCampaignId(null);
              updateUrl("campaigns");
            }}
            onCreate={() => selectTab("create")}
          />
        )}

        {tab === "wallet" && <SellerWallet onCreate={() => selectTab("create")} />}
      </div>
    </div>
  );
}
