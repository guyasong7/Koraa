"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  Link01Icon,
  Loading03Icon,
  Megaphone01Icon,
  Shield01Icon,
  SparklesIcon,
  Store01Icon,
  Tick02Icon,
  Upload01Icon,
  UserIcon,
  Wallet01Icon,
} from "@hugeicons/core-free-icons";
import { adsApi } from "@/lib/adsApi";
import type {
  AdsDestinationsResponse,
  AdsMedia,
  AdsRequest,
  AdsSellerOverview,
} from "@/lib/adsTypes";
import { toast } from "@/lib/toast";
import posthog from "posthog-js";
import {
  FieldError,
  FormField,
  InlineAlert,
  KeyValue,
  LoadingBlock,
  MediaPreview,
  Panel,
  SpinIcon,
  ToneBadge,
  callToActionLabel,
  formatBytes,
  formatDateTime,
  formatMoney,
  fromLocalInput,
  placementLabel,
} from "./AdsUi";
import {
  CALL_TO_ACTION_OPTIONS,
  QUICK_COUNTRIES,
  countryName,
  isValidWholeAmount,
  mapBackendFieldErrors,
  newIdempotencyKey,
  parseCountryInput,
  parseFormError,
  useDebouncedValue,
} from "./helpers";

const STEPS = [
  "Destination",
  "Creative",
  "Ad copy",
  "Audience",
  "Budget",
  "Review",
] as const;

type DestinationType = "product" | "storefront" | "external_url";
type IdentityMode = "koraa_managed" | "seller_owned";
type Gender = "all" | "men" | "women";

export default function CreateAdWizard({
  overview,
  onSubmitted,
  onGoWallet,
}: {
  overview: AdsSellerOverview;
  onSubmitted: (request: AdsRequest) => void;
  onGoWallet: () => void;
}) {
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [topError, setTopError] = useState("");

  // Destination
  const [destinationType, setDestinationType] = useState<DestinationType>("product");
  const [storeId, setStoreId] = useState("");
  const [productId, setProductId] = useState("");
  const [destinationUrl, setDestinationUrl] = useState("");

  // Creative
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [media, setMedia] = useState<AdsMedia | null>(null);
  const [uploading, setUploading] = useState(false);

  // Copy
  const [headline, setHeadline] = useState("");
  const [description, setDescription] = useState("");
  const [primaryText, setPrimaryText] = useState("");
  const [callToAction, setCallToAction] = useState("LEARN_MORE");

  // Audience
  const countriesInitialized = useRef(false);
  const [countryCodes, setCountryCodes] = useState<string[]>([]);
  const [countryInput, setCountryInput] = useState("");
  const [ageMin, setAgeMin] = useState("18");
  const [ageMax, setAgeMax] = useState("65");
  const [gender, setGender] = useState<Gender>("all");
  const placementsInitialized = useRef(false);
  const [placements, setPlacements] = useState<string[]>([]);
  const [identityMode, setIdentityMode] = useState<IdentityMode>("koraa_managed");
  const [sellerPageId, setSellerPageId] = useState("");
  const [sellerInstagramId, setSellerInstagramId] = useState("");
  const [sellerWhatsappId, setSellerWhatsappId] = useState("");

  // Budget & schedule
  const budgetInitialized = useRef(false);
  const [adBudget, setAdBudget] = useState("");
  const [durationDays, setDurationDays] = useState("7");
  const [startAt, setStartAt] = useState("");
  const [dailyLimit, setDailyLimit] = useState("");

  // Review
  const [name, setName] = useState("");
  const [sellerNote, setSellerNote] = useState("");
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [policyConfirmed, setPolicyConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => newIdempotencyKey());

  const destinationsQuery = useQuery({
    queryKey: ["ads", "destinations"],
    queryFn: () => adsApi.destinations().then((r) => r.data),
    staleTime: 60_000,
  });
  const destinations: AdsDestinationsResponse | undefined = destinationsQuery.data;
  const stores = useMemo(
    () => (destinations?.stores ?? []).filter((store) => store.status === "published"),
    [destinations],
  );
  const allStoreCount = destinations?.stores?.length ?? 0;
  const selectedStore = stores.find((store) => store.id === storeId);
  const products = selectedStore?.products ?? [];
  const selectedProduct = products.find((product) => product.id === productId);

  // Apply seller-friendly defaults once.
  useEffect(() => {
    if (countriesInitialized.current) return;
    countriesInitialized.current = true;
    setCountryCodes([overview.default_country || "CM"]);
  }, [overview.default_country]);

  useEffect(() => {
    if (placementsInitialized.current) return;
    if (!overview.placements.length) return;
    placementsInitialized.current = true;
    const availableRecommended = overview.default_placements.filter((key) =>
      overview.placements.some((p) => p.key === key && p.available),
    );
    setPlacements(availableRecommended);
  }, [overview.default_placements, overview.placements]);

  useEffect(() => {
    if (budgetInitialized.current) return;
    budgetInitialized.current = true;
    const suggested = Math.min(
      overview.max_budget,
      Math.max(overview.min_budget, 5000),
    );
    setAdBudget(String(suggested));
    setDurationDays(
      String(
        Math.min(
          overview.max_duration_days,
          Math.max(overview.min_duration_days, 7),
        ),
      ),
    );
  }, [overview.max_budget, overview.max_duration_days, overview.min_budget, overview.min_duration_days]);

  // Preselect the first published store (and first active product) once.
  const autoSelected = useRef(false);
  useEffect(() => {
    if (autoSelected.current) return;
    if (!destinations) return;
    autoSelected.current = true;
    if (stores.length > 0) {
      const preferred =
        stores.find((store) => store.products.length > 0) ?? stores[0];
      setStoreId(preferred.id);
      if (preferred.products.length > 0) {
        setProductId(preferred.products[0].id);
      }
    }
  }, [destinations, stores]);

  const budgetNumber = isValidWholeAmount(adBudget) ? Number(adBudget) : 0;
  const debouncedBudget = useDebouncedValue(budgetNumber, 350);
  const budgetInRange =
    debouncedBudget >= overview.min_budget && debouncedBudget <= overview.max_budget;
  const quoteQuery = useQuery({
    queryKey: ["ads", "quote", debouncedBudget],
    queryFn: () => adsApi.quote(debouncedBudget).then((r) => r.data),
    enabled: budgetInRange,
    staleTime: 60_000,
    retry: false,
  });
  const quoteMatches =
    quoteQuery.data !== undefined && Number(quoteQuery.data.ad_budget) === budgetNumber;
  const quote = budgetInRange && quoteMatches ? quoteQuery.data : null;
  const quoteLoading = budgetInRange && !quote && !quoteQuery.isError;
  const walletBalance = Number(overview.wallet.balance);
  const insufficientWallet = quote !== null && quote.total_cost > walletBalance;

  const clearError = (key: string) => {
    setTopError("");
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const availablePlacements = overview.placements.filter((p) => p.available);

  // ── Countries ───────────────────────────────────────────────────────────
  function addCountry(code: string) {
    const normalized = code.toUpperCase();
    if (!/^[A-Z]{2}$/.test(normalized)) return;
    clearError("countries");
    if (countryCodes.includes(normalized)) return;
    if (countryCodes.length >= 10) {
      setErrors((prev) => ({
        ...prev,
        countries: "Choose up to 10 countries.",
      }));
      return;
    }
    setCountryCodes((prev) => [...prev, normalized]);
  }

  function removeCountry(code: string) {
    clearError("countries");
    setCountryCodes((prev) => prev.filter((item) => item !== code));
  }

  function addCountryInput() {
    const tokens = parseCountryInput(countryInput);
    if (!tokens.length) return;
    const invalid = tokens.find((code) => !/^[A-Z]{2}$/.test(code));
    if (invalid) {
      setErrors((prev) => ({
        ...prev,
        countries: "Use 2-letter country codes like CM or FR.",
      }));
      return;
    }
    const merged = Array.from(new Set([...countryCodes, ...tokens]));
    if (merged.length > 10) {
      setErrors((prev) => ({ ...prev, countries: "Choose up to 10 countries." }));
      return;
    }
    clearError("countries");
    setCountryCodes(merged);
    setCountryInput("");
  }

  // ── Placements ──────────────────────────────────────────────────────────
  function togglePlacement(key: string) {
    const placement = overview.placements.find((p) => p.key === key);
    if (!placement || !placement.available) return;
    clearError("placements");
    setPlacements((prev) => {
      if (prev.includes(key)) {
        return prev.filter((item) => item !== key);
      }
      const next = [...prev, key];
      // Meta requires Instagram Stories alongside WhatsApp Status; stage the
      // companion automatically when it is available.
      if (key === "whatsapp_status" && !next.includes("instagram_stories")) {
        const stories = overview.placements.find(
          (p) => p.key === "instagram_stories",
        );
        if (stories?.available) next.push("instagram_stories");
      }
      return next;
    });
  }

  // ── Creative upload ─────────────────────────────────────────────────────
  async function handleFile(file: File | undefined) {
    if (!file) return;
    clearError("media");
    const lower = file.name.toLowerCase();
    const isImage =
      ["image/jpeg", "image/jpg", "image/png"].includes(file.type) ||
      /\.(jpe?g|png)$/.test(lower);
    const isVideo =
      ["video/mp4", "video/quicktime"].includes(file.type) ||
      /\.(mp4|mov)$/.test(lower);
    if (!isImage && !isVideo) {
      setErrors((prev) => ({
        ...prev,
        media: "Upload a JPG or PNG image, or an MP4/MOV video.",
      }));
      return;
    }
    if (isImage && file.size > 10 * 1024 * 1024) {
      setErrors((prev) => ({ ...prev, media: "Images must be 10 MB or smaller." }));
      return;
    }
    if (isVideo && file.size > 100 * 1024 * 1024) {
      setErrors((prev) => ({ ...prev, media: "Videos must be 100 MB or smaller." }));
      return;
    }
    setUploading(true);
    try {
      const response = await adsApi.uploadMedia(file);
      setMedia(response.data);
      toast.success("Creative uploaded");
    } catch (err) {
      const parsed = parseFormError(err, "Could not upload this file.");
      setErrors((prev) => ({
        ...prev,
        media: parsed.message || "Could not upload this file.",
      }));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  // ── Validation ──────────────────────────────────────────────────────────
  function validateStep(index: number): Record<string, string> {
    const e: Record<string, string> = {};
    if (index === 0) {
      if (destinationType === "product" || destinationType === "storefront") {
        if (!storeId || !selectedStore) {
          e.store = "Choose a published store.";
        } else if (selectedStore.status !== "published") {
          e.store = "Publish this storefront before advertising it.";
        } else if (destinationType === "product" && !selectedProduct) {
          e.product = "Choose an active product from this store.";
        }
      } else {
        const url = destinationUrl.trim();
        if (!url) {
          e.destination_url = "Enter the website URL you want to send clicks to.";
        } else {
          try {
            const parsed = new URL(url);
            if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname.includes(".")) {
              throw new Error("bad");
            }
          } catch {
            e.destination_url = "Enter a full public URL starting with https://.";
          }
        }
      }
    }
    if (index === 1) {
      if (!media) e.media = "Upload an image or video for your ad.";
    }
    if (index === 2) {
      const heading = headline.trim();
      if (!heading) e.headline = "Enter a headline for your ad.";
      else if (heading.length > 150) e.headline = "Keep the headline to 150 characters or fewer.";
      if (description.trim().length > 300) {
        e.description = "Keep the description to 300 characters or fewer.";
      }
      if (primaryText.trim().length > 1000) {
        e.primary_text = "Keep the primary text to 1,000 characters or fewer.";
      }
    }
    if (index === 3) {
      if (countryCodes.length === 0) {
        e.countries = "Choose at least one country.";
      } else if (countryCodes.length > 10) {
        e.countries = "Choose up to 10 countries.";
      }
      const minAge = Number(ageMin);
      const maxAge = Number(ageMax);
      if (
        !Number.isInteger(minAge) ||
        !Number.isInteger(maxAge) ||
        minAge < 18 ||
        maxAge > 65 ||
        minAge > maxAge
      ) {
        e.age = "Choose an age range between 18 and 65 with a minimum no higher than maximum.";
      }
      if (placements.length === 0) {
        e.placements = "Select at least one available placement.";
      } else if (
        placements.some(
          (key) => !overview.placements.some((p) => p.key === key && p.available),
        )
      ) {
        e.placements =
          "One of your selected placements is not available right now. Remove it or choose another.";
      } else if (
        placements.includes("whatsapp_status") &&
        !placements.includes("instagram_stories")
      ) {
        e.placements =
          "WhatsApp Status also requires the Instagram Stories placement.";
      }
      if (identityMode === "seller_owned") {
        if (!sellerPageId.trim()) {
          e.seller_page_id = "Enter the Facebook Page ID you own or manage.";
        }
        if (
          placements.some(
            (key) => key.startsWith("instagram_") || key === "whatsapp_status",
          ) &&
          !sellerInstagramId.trim()
        ) {
          e.seller_instagram_user_id =
            "Enter your Instagram Business user ID for Instagram or WhatsApp placements.";
        }
        if (placements.includes("whatsapp_status") && !sellerWhatsappId.trim()) {
          e.seller_whatsapp_identity_id =
            "Enter your WhatsApp Business identity ID for WhatsApp Status.";
        }
      }
    }
    if (index === 4) {
      if (!isValidWholeAmount(adBudget)) {
        e.ad_budget = "Enter your ad budget as a whole XAF amount.";
      } else {
        const budget = Number(adBudget);
        if (budget < overview.min_budget) {
          e.ad_budget = `The minimum ad budget is ${formatMoney(
            overview.min_budget,
            overview.currency,
          )}.`;
        } else if (budget > overview.max_budget) {
          e.ad_budget = `The maximum ad budget is ${formatMoney(
            overview.max_budget,
            overview.currency,
          )}.`;
        }
      }
      const duration = Number(durationDays);
      if (
        !Number.isInteger(duration) ||
        duration < overview.min_duration_days ||
        duration > overview.max_duration_days
      ) {
        e.duration_days = `Choose a whole number of days between ${overview.min_duration_days} and ${overview.max_duration_days}.`;
      }
      if (dailyLimit.trim()) {
        if (!isValidWholeAmount(dailyLimit)) {
          e.daily_limit = "Enter the daily limit as a whole XAF amount.";
        } else {
          const limit = Number(dailyLimit);
          const budget = Number(adBudget);
          if (limit <= 0) {
            e.daily_limit = "Daily limit must be greater than zero.";
          } else if (isValidWholeAmount(adBudget) && limit > budget) {
            e.daily_limit = "Daily limit cannot exceed the total ad budget.";
          }
        }
      }
      if (startAt) {
        const iso = fromLocalInput(startAt);
        if (!iso) {
          e.start_at = "Choose a valid start date and time.";
        } else if (new Date(iso).getTime() <= Date.now()) {
          e.start_at = "Choose a start time in the future, or leave it blank to start after approval.";
        }
      }
    }
    if (index === 5) {
      if (!rightsConfirmed) {
        e.rights_confirmed =
          "Confirm that you own or have permission to use the product, brand, media and destination.";
      }
      if (!policyConfirmed) {
        e.policy_confirmed =
          "Confirm that this ad does not promote prohibited or misleading content.";
      }
    }
    return e;
  }

  function goNext() {
    const stepErrors = validateStep(step);
    if (Object.keys(stepErrors).length > 0) {
      setErrors((prev) => ({ ...prev, ...stepErrors }));
      return;
    }
    setErrors({});
    setTopError("");
    setStep((prev) => Math.min(prev + 1, STEPS.length - 1));
  }

  function goBack() {
    setTopError("");
    setErrors({});
    setStep((prev) => Math.max(prev - 1, 0));
  }

  // ── Submit ──────────────────────────────────────────────────────────────
  async function handleSubmit() {
    setTopError("");
    const allErrors: Record<string, string> = {};
    let firstInvalidStep = -1;
    for (let i = 0; i < STEPS.length; i++) {
      const stepErrors = validateStep(i);
      const keys = Object.keys(stepErrors);
      if (keys.length > 0) {
        if (firstInvalidStep === -1) firstInvalidStep = i;
        Object.assign(allErrors, stepErrors);
      }
    }
    if (firstInvalidStep !== -1) {
      setErrors(allErrors);
      setStep(firstInvalidStep);
      setTopError("Please fix the highlighted fields before submitting.");
      return;
    }
    if (!media) {
      setStep(1);
      setErrors({ media: "Upload an image or video for your ad." });
      return;
    }
    if (!quote) {
      setStep(4);
      setTopError("Wait for the cost estimate to finish calculating, then try again.");
      return;
    }
    if (quote.total_cost > walletBalance) {
      setStep(5);
      setErrors({
        wallet: `Top up at least ${formatMoney(
          Math.ceil(quote.total_cost - walletBalance),
          overview.currency,
        )} before submitting this request.`,
      });
      return;
    }
    setSubmitting(true);
    try {
      const response = await adsApi.createRequest({
        name: name.trim() || undefined,
        destination_type: destinationType,
        store_id:
          destinationType === "external_url" ? null : storeId || null,
        product_id:
          destinationType === "product" ? productId || null : null,
        destination_url:
          destinationType === "external_url" ? destinationUrl.trim() : undefined,
        media_id: media.id,
        headline: headline.trim(),
        description: description.trim(),
        primary_text: primaryText.trim(),
        call_to_action: callToAction,
        country_codes: countryCodes,
        age_min: Number(ageMin),
        age_max: Number(ageMax),
        gender,
        placements,
        duration_days: Number(durationDays),
        start_at: startAt ? fromLocalInput(startAt) : null,
        daily_limit: dailyLimit.trim() ? dailyLimit.trim() : null,
        ad_budget: adBudget.trim(),
        rights_confirmed: rightsConfirmed,
        policy_confirmed: policyConfirmed,
        identity_mode: identityMode,
        seller_page_id:
          identityMode === "seller_owned" ? sellerPageId.trim() : "",
        seller_instagram_user_id:
          identityMode === "seller_owned" ? sellerInstagramId.trim() : "",
        seller_whatsapp_identity_id:
          identityMode === "seller_owned" ? sellerWhatsappId.trim() : "",
        seller_note: sellerNote.trim(),
        idempotency_key: idempotencyKey,
      });
      posthog.capture("ad_request_submitted", {
        destination_type: destinationType,
        duration_days: Number(durationDays),
        ad_budget: Number(adBudget) || null,
        country_count: countryCodes.length,
        identity_mode: identityMode,
      });
      toast.success("Ad request submitted for review");
      setIdempotencyKey(newIdempotencyKey());
      onSubmitted(response.data);
    } catch (err) {
      const parsed = parseFormError(err, "Could not submit your ad request.");
      const mapped = mapBackendFieldErrors(parsed.fields);
      // Some errors arrive with code-specific keys that map to step fields.
      if (!mapped.placements && parsed.fields.placement_unavailable) {
        mapped.placements = parsed.fields.placement_unavailable;
      }
      setErrors(mapped);
      setTopError(parsed.message || "Could not submit your ad request.");
      const firstKey = Object.keys(mapped)[0];
      if (firstKey) {
        const keyStep: Record<string, number> = {
          store: 0,
          product: 0,
          destination_url: 0,
          destination_type: 0,
          media: 1,
          headline: 2,
          description: 2,
          primary_text: 2,
          call_to_action: 2,
          countries: 3,
          age: 3,
          placements: 3,
          seller_page_id: 3,
          seller_instagram_user_id: 3,
          seller_whatsapp_identity_id: 3,
          identity_mode: 3,
          ad_budget: 4,
          duration_days: 4,
          daily_limit: 4,
          start_at: 4,
          rights_confirmed: 5,
          policy_confirmed: 5,
          wallet: 5,
        };
        if (firstKey in keyStep) setStep(keyStep[firstKey]);
      }
    } finally {
      setSubmitting(false);
    }
  }

  // ── Derived display values ──────────────────────────────────────────────
  const destinationPreview =
    destinationType === "product"
      ? selectedProduct?.destination_url ?? ""
      : destinationType === "storefront"
        ? selectedStore?.storefront_url ?? ""
        : destinationUrl.trim();
  const hasWhatsapp = placements.includes("whatsapp_status");
  const selectedIgOrWa = placements.some(
    (key) => key.startsWith("instagram_") || key === "whatsapp_status",
  );
  const genderLabel =
    gender === "all" ? "All genders" : gender === "men" ? "Men" : "Women";
  const durationPresets = Array.from(
    new Set(
      [3, 7, 14, 30].filter(
        (days) =>
          days >= overview.min_duration_days && days <= overview.max_duration_days,
      ),
    ),
  );

  return (
    <div className="ads-stack">
      <div className="ads-stepper" role="list" aria-label="Ad request steps">
        {STEPS.map((label, index) => (
          <button
            key={label}
            type="button"
            role="listitem"
            className={`ads-step${index < step ? " ads-step--done" : ""}`}
            aria-current={index === step ? "step" : undefined}
            onClick={() => {
              setTopError("");
              setStep(index);
            }}
          >
            <span className="ads-step__index">
              {index < step ? (
                <HugeiconsIcon icon={Tick02Icon} size={12} />
              ) : (
                index + 1
              )}
            </span>
            <span className="ads-step__label">{label}</span>
          </button>
        ))}
      </div>

      {topError && <InlineAlert tone="danger">{topError}</InlineAlert>}

      {/* ── Step 0: Destination ─────────────────────────────────────────── */}
      {step === 0 && (
        <Panel
          title="Where should your ad send people?"
          description="Choose a product from your storefront, your whole storefront, or any external website you control."
        >
          <div className="ads-stack">
            <div className="ads-choice-grid" role="group" aria-label="Destination type">
              {(
                [
                  {
                    value: "product" as const,
                    title: "Product page",
                    desc: "Opens your storefront with the product ready to buy.",
                    icon: Store01Icon,
                  },
                  {
                    value: "storefront" as const,
                    title: "Storefront",
                    desc: "Sends visitors to the home page of one of your shops.",
                    icon: Megaphone01Icon,
                  },
                  {
                    value: "external_url" as const,
                    title: "External website",
                    desc: "Any public page or landing page you have rights to use.",
                    icon: Link01Icon,
                  },
                ] as const
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="ads-choice"
                  data-selected={destinationType === option.value}
                  aria-pressed={destinationType === option.value}
                  onClick={() => {
                    setDestinationType(option.value);
                    clearError("destination_url");
                    clearError("store");
                    clearError("product");
                  }}
                >
                  <span className="ads-choice__title">
                    <HugeiconsIcon
                      icon={option.icon}
                      size={16}
                      color="var(--brand-text)"
                    />
                    {option.title}
                  </span>
                  <span className="ads-choice__desc">{option.desc}</span>
                </button>
              ))}
            </div>

            {destinationsQuery.isLoading && <LoadingBlock label="Loading your stores…" />}
            {destinationsQuery.isError && (
              <InlineAlert tone="danger">
                Could not load your stores. Check your connection and try again.
              </InlineAlert>
            )}

            {destinationType !== "external_url" && (
              <>
                {!destinationsQuery.isLoading &&
                  !destinationsQuery.isError &&
                  stores.length === 0 && (
                    <InlineAlert tone="warning">
                      {allStoreCount > 0
                        ? "None of your stores are published yet. Publish a storefront to advertise its products, or choose an external website."
                        : "You do not have a store yet. Create and publish a store to advertise products, or choose an external website."}{" "}
                      <Link href="/dashboard/stores" className="ads-link">
                        Go to Stores
                      </Link>
                    </InlineAlert>
                  )}
                {stores.length > 0 && (
                  <div className="ads-form-grid">
                    <FormField label="Store" error={errors.store}>
                      <select
                        className={`ads-select${errors.store ? " ads-select--error" : ""}`}
                        value={storeId}
                        onChange={(event) => {
                          setStoreId(event.target.value);
                          setProductId("");
                          clearError("store");
                          clearError("product");
                        }}
                      >
                        <option value="">Select a store</option>
                        {stores.map((store) => (
                          <option key={store.id} value={store.id}>
                            {store.name} — {store.status}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    {destinationType === "product" && (
                      <FormField
                        label="Product"
                        error={errors.product}
                        hint={
                          selectedStore && products.length === 0
                            ? "This store has no active products yet. Add an active product, or advertise the whole storefront."
                            : "Only active products from published stores can be advertised."
                        }
                      >
                        <select
                          className={`ads-select${errors.product ? " ads-select--error" : ""}`}
                          value={productId}
                          onChange={(event) => {
                            setProductId(event.target.value);
                            clearError("product");
                          }}
                          disabled={!selectedStore || products.length === 0}
                        >
                          <option value="">
                            {products.length === 0
                              ? "No active products"
                              : "Select a product"}
                          </option>
                          {products.map((product) => (
                            <option key={product.id} value={product.id}>
                              {product.name} — {formatMoney(product.base_price)}
                            </option>
                          ))}
                        </select>
                      </FormField>
                    )}
                  </div>
                )}
              </>
            )}

            {destinationType === "external_url" && (
              <FormField
                label="Website URL"
                error={errors.destination_url}
                hint="Use a public page with https:// that you own or have permission to promote."
              >
                <input
                  type="url"
                  className={`ads-input${errors.destination_url ? " ads-input--error" : ""}`}
                  placeholder="https://example.com/landing-page"
                  value={destinationUrl}
                  onChange={(event) => {
                    setDestinationUrl(event.target.value);
                    clearError("destination_url");
                  }}
                />
              </FormField>
            )}

            {destinationPreview && (
              <div className="ads-review-block">
                <span className="ads-kv__label">Destination preview</span>
                <span className="ads-kv__value">
                  {destinationType === "product" ? selectedProduct?.name : null}
                  {destinationType === "product" && selectedProduct ? " · " : null}
                  {destinationType !== "external_url" ? selectedStore?.name : null}
                  {destinationType !== "external_url" && selectedStore ? " · " : null}
                  <span className="ads-code">{destinationPreview}</span>
                </span>
              </div>
            )}
          </div>
        </Panel>
      )}

      {/* ── Step 1: Creative ────────────────────────────────────────────── */}
      {step === 1 && (
        <Panel
          title="Add your image or video"
          description="JPG or PNG images up to 10 MB, or MP4/MOV videos up to 100 MB. Use media you own or have permission to use."
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,video/mp4,video/quicktime,.jpg,.jpeg,.png,.mp4,.mov"
            style={{ display: "none" }}
            onChange={(event) => {
              const file = event.target.files?.[0];
              void handleFile(file);
            }}
          />
          {!media && (
            <button
              type="button"
              className="ads-upload"
              style={{ width: "100%" }}
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
            >
              {uploading ? (
                <HugeiconsIcon icon={Loading03Icon} size={26} className="spin" color="var(--brand-text)" />
              ) : (
                <HugeiconsIcon icon={Upload01Icon} size={26} color="var(--brand-text)" />
              )}
              <span className="ads-upload__title">
                {uploading ? "Uploading…" : "Choose an image or video"}
              </span>
              <span className="ads-upload__hint">
                Square or vertical media works best on Facebook and Instagram.
              </span>
            </button>
          )}
          {media && (
            <div className="ads-stack--sm">
              <MediaPreview mediaId={media.id} kind={media.kind} controls />
              <div className="ads-media-meta">
                <div className="ads-media-row">
                  <span className="ads-badge-row">
                    <ToneBadge tone="brand">
                      {media.kind === "video" ? "Video" : "Image"}
                    </ToneBadge>
                  </span>
                  <span>
                    {media.original_name || "Creative"} · {formatBytes(media.size_bytes)}
                    {media.width && media.height
                      ? ` · ${media.width}×${media.height}`
                      : ""}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                >
                  {uploading ? <SpinIcon /> : <HugeiconsIcon icon={Upload01Icon} size={14} />}
                  Replace media
                </button>
              </div>
            </div>
          )}
          <FieldError message={errors.media} />
          <div className="ads-actions">
            <HugeiconsIcon icon={Shield01Icon} size={15} color="var(--brand-text)" />
            <span className="ads-hint">
              Koraa uses this file only to build and publish your Meta ad. Only you
              and Koraa reviewers can preview it.
            </span>
          </div>
        </Panel>
      )}

      {/* ── Step 2: Ad copy ─────────────────────────────────────────────── */}
      {step === 2 && (
        <Panel
          title="Write your ad"
          description="Keep it clear and honest — say what you offer and where the click goes. Avoid unverifiable claims and prohibited content."
        >
          <div className="ads-form-grid">
            <FormField
              label="Headline"
              error={errors.headline}
              hint={`${headline.trim().length}/150 characters · shown in bold next to your button.`}
              full
            >
              <input
                type="text"
                className={`ads-input${errors.headline ? " ads-input--error" : ""}`}
                maxLength={150}
                placeholder="e.g. Fresh sneakers, delivered in Douala"
                value={headline}
                onChange={(event) => {
                  setHeadline(event.target.value);
                  clearError("headline");
                }}
              />
            </FormField>
            <FormField
              label="Primary text"
              optional
              error={errors.primary_text}
              hint={`${primaryText.trim().length}/1000 characters · the main text above your creative.`}
              full
            >
              <textarea
                className={`ads-textarea${errors.primary_text ? " ads-textarea--error" : ""}`}
                maxLength={1000}
                placeholder="Tell shoppers what makes this product or offer worth clicking."
                value={primaryText}
                onChange={(event) => {
                  setPrimaryText(event.target.value);
                  clearError("primary_text");
                }}
              />
            </FormField>
            <FormField
              label="Description"
              optional
              error={errors.description}
              hint={`${description.trim().length}/300 characters · a short line under the headline.`}
            >
              <input
                type="text"
                className={`ads-input${errors.description ? " ads-input--error" : ""}`}
                maxLength={300}
                placeholder="e.g. Free delivery in Cameroon"
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                  clearError("description");
                }}
              />
            </FormField>
            <FormField
              label="Call-to-action button"
              error={errors.call_to_action}
              hint="Closest to your goal — Shop now for products, Learn more for websites."
            >
              <select
                className="ads-select"
                value={callToAction}
                onChange={(event) => {
                  setCallToAction(event.target.value);
                  clearError("call_to_action");
                }}
              >
                {CALL_TO_ACTION_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <div className="ads-review-block">
            <span className="ads-kv__label">Preview copy</span>
            <strong style={{ fontSize: 16 }}>{headline.trim() || "Your headline"}</strong>
            <span className="ads-note">
              {primaryText.trim() || "Your primary text will appear here."}
            </span>
            <span className="ads-badge-row">
              <span className="btn btn-outline btn-sm" style={{ pointerEvents: "none" }}>
                {callToActionLabel(callToAction)}
              </span>
            </span>
            {description.trim() && (
              <span className="ads-hint">{description.trim()}</span>
            )}
          </div>
        </Panel>
      )}

      {/* ── Step 3: Audience & placements ───────────────────────────────── */}
      {step === 3 && (
        <div className="ads-stack">
          <Panel
            title="Who should see your ad?"
            description="Start broad in the countries you sell to. Age and gender stay optional refinements."
          >
            <div className="ads-stack">
              <div className="ads-field">
                <span className="ads-label">Countries</span>
                <span className="ads-hint">
                  Choose up to 10. Defaults to your main market.
                </span>
                <div className="ads-chip-grid">
                  {countryCodes.map((code) => (
                    <button
                      key={code}
                      type="button"
                      className="ads-chip"
                      aria-pressed="true"
                      onClick={() => removeCountry(code)}
                      title="Remove country"
                    >
                      {code} · {countryName(code)}
                      <span aria-hidden="true">×</span>
                    </button>
                  ))}
                  {QUICK_COUNTRIES.filter((c) => !countryCodes.includes(c.code)).map(
                    (country) => (
                      <button
                        key={country.code}
                        type="button"
                        className="ads-chip"
                        aria-pressed="false"
                        onClick={() => addCountry(country.code)}
                      >
                        + {country.code} · {country.name}
                      </button>
                    ),
                  )}
                </div>
                <div className="ads-actions">
                  <input
                    type="text"
                    className={`ads-input${errors.countries ? " ads-input--error" : ""}`}
                    style={{ maxWidth: 220 }}
                    placeholder="Other code, e.g. BE"
                    value={countryInput}
                    onChange={(event) => setCountryInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addCountryInput();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={addCountryInput}
                  >
                    Add code
                  </button>
                </div>
                <FieldError message={errors.countries} />
              </div>

              <hr className="ads-divider" />

              <div className="ads-form-grid">
                <FormField label="Minimum age" error={errors.age}>
                  <select
                    className="ads-select"
                    value={ageMin}
                    onChange={(event) => {
                      setAgeMin(event.target.value);
                      clearError("age");
                    }}
                  >
                    {Array.from({ length: 48 }, (_, i) => 18 + i).map((age) => (
                      <option key={age} value={String(age)}>
                        {age}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Maximum age" error={errors.age}>
                  <select
                    className="ads-select"
                    value={ageMax}
                    onChange={(event) => {
                      setAgeMax(event.target.value);
                      clearError("age");
                    }}
                  >
                    {Array.from({ length: 48 }, (_, i) => 18 + i).map((age) => (
                      <option key={age} value={String(age)}>
                        {age}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Gender" hint="Choose all unless your offer is specific.">
                  <select
                    className="ads-select"
                    value={gender}
                    onChange={(event) => setGender(event.target.value as Gender)}
                  >
                    <option value="all">All genders</option>
                    <option value="men">Men</option>
                    <option value="women">Women</option>
                  </select>
                </FormField>
              </div>
            </div>
          </Panel>

          <Panel
            title="Placements"
            description="Recommended placements are preselected. Unavailable placements explain what Meta or Koraa still needs — we never promise a placement that is not ready."
          >
            <div className="ads-stack">
              {availablePlacements.length === 0 && (
                <InlineAlert tone="warning">
                  No placements are available yet while Koraa completes the Meta
                  connection. You can prepare the rest of your request, but it cannot
                  be submitted until at least one placement is available.
                </InlineAlert>
              )}
              <div className="ads-placement-list" role="group" aria-label="Placements">
                {overview.placements.map((placement) => {
                  const selected = placements.includes(placement.key);
                  const disabled = !placement.available;
                  return (
                    <label
                      key={placement.key}
                      className={`ads-placement${
                        selected ? " ads-placement--selected" : ""
                      }${disabled ? " ads-placement--disabled" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        disabled={disabled}
                        onChange={() => togglePlacement(placement.key)}
                      />
                      <span className="ads-placement__body">
                        <span className="ads-placement__title">
                          {placement.label}
                          {placement.recommended && placement.available && (
                            <ToneBadge tone="brand">Recommended</ToneBadge>
                          )}
                          {!placement.available && (
                            <ToneBadge tone="neutral">Unavailable</ToneBadge>
                          )}
                          {placement.key === "whatsapp_status" && (
                            <ToneBadge
                              tone={
                                overview.meta.whatsapp_status_enabled
                                  ? "brand"
                                  : "neutral"
                              }
                            >
                              Meta eligibility required
                            </ToneBadge>
                          )}
                        </span>
                        <span className="ads-placement__desc">
                          {placement.description}
                        </span>
                        {!placement.available && placement.unavailable_reason && (
                          <span className="ads-placement__reason">
                            {placement.unavailable_reason}
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
              <FieldError message={errors.placements} />
              {hasWhatsapp && (
                <InlineAlert tone="warning" role="status">
                  WhatsApp Status is website-traffic only and requires Instagram
                  Stories alongside it. We added Instagram Stories automatically if it
                  was available. Meta may still reject a Status ad if the ad account
                  lacks WhatsApp eligibility or click-to-WhatsApp settings.
                </InlineAlert>
              )}
            </div>
          </Panel>

          <Panel
            title="Advertising identity"
            description="Choose which Meta Page and profiles appear as the advertiser. You must have rights to any identity or brand you use."
          >
            <div className="ads-stack">
              <div
                className="ads-choice-grid"
                role="group"
                aria-label="Advertising identity"
              >
                <button
                  type="button"
                  className="ads-choice"
                  data-selected={identityMode === "koraa_managed"}
                  aria-pressed={identityMode === "koraa_managed"}
                  onClick={() => {
                    setIdentityMode("koraa_managed");
                    clearError("seller_page_id");
                    clearError("seller_instagram_user_id");
                    clearError("seller_whatsapp_identity_id");
                  }}
                >
                  <span className="ads-choice__title">
                    <HugeiconsIcon icon={SparklesIcon} size={16} color="var(--brand-text)" />
                    Koraa-managed identity (Recommended)
                  </span>
                  <span className="ads-choice__desc">
                    Koraa publishes from its verified Meta assets. No Facebook
                    account, Meta Business portfolio or Ads Manager needed.
                  </span>
                </button>
                <button
                  type="button"
                  className="ads-choice"
                  data-selected={identityMode === "seller_owned"}
                  aria-pressed={identityMode === "seller_owned"}
                  onClick={() => setIdentityMode("seller_owned")}
                >
                  <span className="ads-choice__title">
                    <HugeiconsIcon icon={UserIcon} size={16} color="var(--brand-text)" />
                    My own Meta assets
                  </span>
                  <span className="ads-choice__desc">
                    Use your own Facebook Page, Instagram Business account or
                    WhatsApp identity. You confirm you own or manage them.
                  </span>
                </button>
              </div>

              {identityMode === "seller_owned" && (
                <div className="ads-stack--sm">
                  <div className="ads-form-grid">
                    <FormField
                      label="Facebook Page ID"
                      error={errors.seller_page_id}
                      hint="Required. Your Page must be able to run ads with Koraa's app access."
                    >
                      <input
                        type="text"
                        inputMode="numeric"
                        className={`ads-input${errors.seller_page_id ? " ads-input--error" : ""}`}
                        placeholder="e.g. 123456789012345"
                        value={sellerPageId}
                        onChange={(event) => {
                          setSellerPageId(event.target.value);
                          clearError("seller_page_id");
                        }}
                      />
                    </FormField>
                    <FormField
                      label="Instagram Business user ID"
                      optional={!selectedIgOrWa}
                      error={errors.seller_instagram_user_id}
                      hint={
                        selectedIgOrWa
                          ? "Required for your selected Instagram or WhatsApp placements."
                          : "Needed only if you add Instagram or WhatsApp placements."
                      }
                    >
                      <input
                        type="text"
                        inputMode="numeric"
                        className={`ads-input${errors.seller_instagram_user_id ? " ads-input--error" : ""}`}
                        placeholder="e.g. 17841400000000000"
                        value={sellerInstagramId}
                        onChange={(event) => {
                          setSellerInstagramId(event.target.value);
                          clearError("seller_instagram_user_id");
                        }}
                      />
                    </FormField>
                    <FormField
                      label="WhatsApp Business identity ID"
                      optional={!hasWhatsapp}
                      error={errors.seller_whatsapp_identity_id}
                      hint={
                        hasWhatsapp
                          ? "Required for WhatsApp Status ads."
                          : "Needed only if you add WhatsApp Status."
                      }
                    >
                      <input
                        type="text"
                        inputMode="numeric"
                        className={`ads-input${errors.seller_whatsapp_identity_id ? " ads-input--error" : ""}`}
                        placeholder="e.g. 123456789012345"
                        value={sellerWhatsappId}
                        onChange={(event) => {
                          setSellerWhatsappId(event.target.value);
                          clearError("seller_whatsapp_identity_id");
                        }}
                      />
                    </FormField>
                  </div>
                  <InlineAlert tone="neutral" role="status">
                    Seller-owned assets need Koraa's Meta app to have access to your
                    Page/Instagram/WhatsApp assets. If access is missing, Koraa will
                    contact you before launch.
                  </InlineAlert>
                </div>
              )}
            </div>
          </Panel>
        </div>
      )}

      {/* ── Step 4: Budget & schedule ───────────────────────────────────── */}
      {step === 4 && (
        <div className="ads-stack">
          <Panel
            title="Budget & schedule"
            description="Your ad budget is reserved from your wallet when Koraa launches the campaign. The Koraa service fee is added and shown before you submit."
          >
            <div className="ads-form-grid">
              <FormField
                label={`Ad budget (${overview.currency})`}
                error={errors.ad_budget}
                hint={`Whole ${overview.currency} between ${formatMoney(
                  overview.min_budget,
                  overview.currency,
                )} and ${formatMoney(overview.max_budget, overview.currency, {
                  compact: true,
                })}.`}
              >
                <input
                  type="number"
                  inputMode="numeric"
                  min={overview.min_budget}
                  max={overview.max_budget}
                  step={1}
                  className={`ads-input${errors.ad_budget ? " ads-input--error" : ""}`}
                  value={adBudget}
                  onChange={(event) => {
                    setAdBudget(event.target.value);
                    clearError("ad_budget");
                  }}
                />
              </FormField>
              <FormField
                label="Duration (days)"
                error={errors.duration_days}
                hint={`Between ${overview.min_duration_days} and ${overview.max_duration_days} days.`}
              >
                <input
                  type="number"
                  inputMode="numeric"
                  min={overview.min_duration_days}
                  max={overview.max_duration_days}
                  step={1}
                  className={`ads-input${errors.duration_days ? " ads-input--error" : ""}`}
                  value={durationDays}
                  onChange={(event) => {
                    setDurationDays(event.target.value);
                    clearError("duration_days");
                  }}
                />
              </FormField>
              <FormField
                label={`Daily spending limit (${overview.currency})`}
                optional
                error={errors.daily_limit}
                hint="Optional safeguard. Koraa auto-pauses the campaign when a day reaches this limit and resumes the next day."
              >
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  className={`ads-input${errors.daily_limit ? " ads-input--error" : ""}`}
                  placeholder="No daily limit"
                  value={dailyLimit}
                  onChange={(event) => {
                    setDailyLimit(event.target.value);
                    clearError("daily_limit");
                  }}
                />
              </FormField>
              <FormField
                label="Start date & time"
                optional
                error={errors.start_at}
                hint="Leave blank and Koraa starts the campaign shortly after approval. Times are in your local timezone."
              >
                <input
                  type="datetime-local"
                  className={`ads-input${errors.start_at ? " ads-input--error" : ""}`}
                  value={startAt}
                  onChange={(event) => {
                    setStartAt(event.target.value);
                    clearError("start_at");
                  }}
                />
              </FormField>
            </div>

            {durationPresets.length > 0 && (
              <div className="ads-actions">
                <span className="ads-hint">Quick duration:</span>
                {durationPresets.map((days) => (
                  <button
                    key={days}
                    type="button"
                    className="ads-chip"
                    aria-pressed={durationDays === String(days)}
                    onClick={() => {
                      setDurationDays(String(days));
                      clearError("duration_days");
                    }}
                  >
                    {days} days
                  </button>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="Estimated cost" subtle>
            {quote ? (
              <div className="ads-fee-box">
                <div className="ads-fee-row">
                  <span>Ad budget</span>
                  <strong>{formatMoney(quote.ad_budget, quote.currency)}</strong>
                </div>
                <div className="ads-fee-row">
                  <span>Koraa service fee ({quote.service_fee_percent}%)</span>
                  <strong>
                    {formatMoney(quote.service_fee_amount, quote.currency)}
                  </strong>
                </div>
                <div className="ads-fee-row ads-fee-row--total">
                  <span>Total reserved at launch</span>
                  <strong>{formatMoney(quote.total_cost, quote.currency)}</strong>
                </div>
                <div className="ads-fee-row">
                  <span>Wallet available balance</span>
                  <strong>{formatMoney(walletBalance, overview.currency)}</strong>
                </div>
              </div>
            ) : quoteLoading ? (
              <LoadingBlock label="Calculating estimate…" />
            ) : (
              <p className="ads-hint">
                Enter an ad budget within the allowed range to see the estimated total
                including the {overview.service_fee_percent}% Koraa service fee.
              </p>
            )}
            {quoteQuery.isError && budgetInRange && debouncedBudget === budgetNumber && (
              <InlineAlert tone="danger">
                Could not calculate an estimate for that budget. Check the amount and try
                again.
              </InlineAlert>
            )}
            {insufficientWallet && quote && (
              <InlineAlert tone="warning">
                <strong>Your wallet is short by {formatMoney(
                  Math.ceil(quote.total_cost - walletBalance),
                  overview.currency,
                )}.</strong>{" "}
                Funds are only reserved at launch, but you need enough available balance
                when you submit.{" "}
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={onGoWallet}
                >
                  <HugeiconsIcon icon={Wallet01Icon} size={14} />
                  Add funds
                </button>
              </InlineAlert>
            )}
            <p className="ads-hint">
              Nothing is deducted yet. Budget and fee are reserved only when Koraa
              launches the approved campaign. Spend is reconciled against Meta
              reporting, and unused budget returns to your wallet when the campaign
              ends.
            </p>
          </Panel>
        </div>
      )}

      {/* ── Step 5: Review ──────────────────────────────────────────────── */}
      {step === 5 && (
        <div className="ads-stack">
          <Panel
            title="Review your request"
            description="Koraa reviews every request before anything is published. Campaigns start paused and only run after approval."
          >
            <div className="ads-grid ads-grid--2">
              <div className="ads-review-block">
                <h4>Destination</h4>
                <KeyValue
                  items={[
                    {
                      label: "Type",
                      value:
                        destinationType === "product"
                          ? "Product page"
                          : destinationType === "storefront"
                            ? "Storefront"
                            : "External website",
                    },
                    {
                      label: "Store",
                      value:
                        destinationType === "external_url"
                          ? "Not applicable"
                          : selectedStore?.name ?? "—",
                    },
                    ...(destinationType === "product"
                      ? [{ label: "Product", value: selectedProduct?.name ?? "—" }]
                      : []),
                    {
                      label: "Destination URL",
                      value: (
                        <span className="ads-code">{destinationPreview || "—"}</span>
                      ),
                      full: true,
                    },
                  ]}
                />
              </div>

              <div className="ads-review-block">
                <h4>Creative</h4>
                {media ? (
                  <>
                    <MediaPreview mediaId={media.id} kind={media.kind} controls />
                    <span className="ads-hint">
                      {media.original_name || "Creative"} ·{" "}
                      {media.kind === "video" ? "Video" : "Image"} ·{" "}
                      {formatBytes(media.size_bytes)}
                    </span>
                  </>
                ) : (
                  <span className="ads-hint">No creative uploaded.</span>
                )}
              </div>

              <div className="ads-review-block">
                <h4>Ad copy</h4>
                <KeyValue
                  items={[
                    { label: "Headline", value: headline.trim() || "—", full: true },
                    {
                      label: "Primary text",
                      value: primaryText.trim() || "—",
                      full: true,
                    },
                    {
                      label: "Description",
                      value: description.trim() || "—",
                      full: true,
                    },
                    {
                      label: "Call to action",
                      value: callToActionLabel(callToAction),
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
                        countryCodes.length > 0
                          ? countryCodes
                              .map((code) => `${code} (${countryName(code)})`)
                              .join(", ")
                          : "—",
                      full: true,
                    },
                    {
                      label: "Age",
                      value: `${ageMin}–${ageMax}`,
                    },
                    { label: "Gender", value: genderLabel },
                    {
                      label: "Placements",
                      value:
                        placements.length > 0
                          ? placements.map(placementLabel).join(", ")
                          : "—",
                      full: true,
                    },
                  ]}
                />
              </div>

              <div className="ads-review-block">
                <h4>Identity</h4>
                <KeyValue
                  items={[
                    {
                      label: "Advertiser identity",
                      value:
                        identityMode === "koraa_managed"
                          ? "Koraa-managed"
                          : "Seller-owned Meta assets",
                    },
                    ...(identityMode === "seller_owned"
                      ? [
                          { label: "Page ID", value: sellerPageId.trim() || "—" },
                          {
                            label: "Instagram user ID",
                            value: sellerInstagramId.trim() || "—",
                          },
                          {
                            label: "WhatsApp identity ID",
                            value: sellerWhatsappId.trim() || "—",
                          },
                        ]
                      : []),
                  ]}
                />
              </div>

              <div className="ads-review-block">
                <h4>Budget &amp; schedule</h4>
                <KeyValue
                  items={[
                    {
                      label: "Ad budget",
                      value: formatMoney(adBudget || 0, overview.currency),
                    },
                    { label: "Duration", value: `${durationDays} days` },
                    {
                      label: "Starts",
                      value: startAt
                        ? formatDateTime(fromLocalInput(startAt))
                        : "Shortly after Koraa approval",
                    },
                    {
                      label: "Daily limit",
                      value: dailyLimit.trim()
                        ? formatMoney(dailyLimit, overview.currency)
                        : "No daily limit",
                    },
                    {
                      label: "Advertiser Page",
                      value: "Selected at launch by Koraa",
                      full: true,
                    },
                  ]}
                />
              </div>
            </div>

            <hr className="ads-divider" />

            <div className="ads-form-grid">
              <FormField
                label="Request name"
                optional
                hint="Internal label for you and Koraa reviewers. We will use the headline if left blank."
              >
                <input
                  type="text"
                  className="ads-input"
                  maxLength={255}
                  placeholder="e.g. Weekend sneaker promo"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </FormField>
              <FormField
                label="Note for Koraa"
                optional
                hint="Anything reviewers should know about the product, timing or assets."
              >
                <textarea
                  className="ads-textarea"
                  maxLength={1000}
                  placeholder="Optional note for the Koraa Ads team"
                  value={sellerNote}
                  onChange={(event) => setSellerNote(event.target.value)}
                />
              </FormField>
            </div>

            {quote ? (
              <div className="ads-fee-box">
                <div className="ads-fee-row">
                  <span>Ad budget</span>
                  <strong>{formatMoney(quote.ad_budget, quote.currency)}</strong>
                </div>
                <div className="ads-fee-row">
                  <span>Koraa service fee ({quote.service_fee_percent}%)</span>
                  <strong>
                    {formatMoney(quote.service_fee_amount, quote.currency)}
                  </strong>
                </div>
                <div className="ads-fee-row ads-fee-row--total">
                  <span>Total reserved at launch</span>
                  <strong>{formatMoney(quote.total_cost, quote.currency)}</strong>
                </div>
                <div className="ads-fee-row">
                  <span>Wallet balance after launch</span>
                  <strong>
                    {insufficientWallet
                      ? "Insufficient balance"
                      : formatMoney(walletBalance - quote.total_cost, overview.currency)}
                  </strong>
                </div>
              </div>
            ) : quoteLoading ? (
              <LoadingBlock label="Calculating estimate…" />
            ) : (
              <InlineAlert tone="warning">
                The cost estimate is not available for this budget. Go back to Budget
                and check the amount.
              </InlineAlert>
            )}

            {insufficientWallet && quote && (
              <InlineAlert
                tone="warning"
                action={
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={onGoWallet}
                  >
                    Add funds
                  </button>
                }
              >
                Your wallet needs {formatMoney(
                  Math.ceil(quote.total_cost - walletBalance),
                  overview.currency,
                )}{" "}
                more to cover this request. You can submit now only after topping up.
              </InlineAlert>
            )}
            <FieldError message={errors.wallet} />

            <div className="ads-stack--sm">
              <label className="ads-check">
                <input
                  type="checkbox"
                  checked={rightsConfirmed}
                  onChange={(event) => {
                    setRightsConfirmed(event.target.checked);
                    clearError("rights_confirmed");
                  }}
                />
                <span>
                  I own or have permission to use the product, brand, media, Page
                  identity and destination in this ad.
                </span>
              </label>
              <FieldError message={errors.rights_confirmed} />
              <label className="ads-check">
                <input
                  type="checkbox"
                  checked={policyConfirmed}
                  onChange={(event) => {
                    setPolicyConfirmed(event.target.checked);
                    clearError("policy_confirmed");
                  }}
                />
                <span>
                  This ad does not promote prohibited, misleading or deceptive content,
                  and I understand Koraa may reject or request changes before launch.
                </span>
              </label>
              <FieldError message={errors.policy_confirmed} />
            </div>
          </Panel>
        </div>
      )}

      {/* ── Footer controls ─────────────────────────────────────────────── */}
      <div className="ads-wizard-footer">
        <button
          type="button"
          className="btn btn-outline"
          onClick={goBack}
          disabled={step === 0 || submitting}
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} size={15} />
          Back
        </button>
        <div className="ads-actions">
          <span className="ads-hint">
            Step {step + 1} of {STEPS.length}
          </span>
          {step < STEPS.length - 1 ? (
            <button type="button" className="btn btn-primary" onClick={goNext}>
              Continue
              <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleSubmit()}
              disabled={submitting || !quote || insufficientWallet}
            >
              {submitting ? (
                <HugeiconsIcon icon={Loading03Icon} size={15} className="spin" />
              ) : (
                <HugeiconsIcon icon={CheckmarkCircle02Icon} size={15} />
              )}
              {submitting ? "Submitting…" : "Submit for review"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
