"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  CheckmarkCircle02Icon,
  InformationCircleIcon,
  RefreshIcon,
  Settings01Icon,
} from "@hugeicons/core-free-icons";
import { adsApi } from "@/lib/adsApi";
import type {
  AdsFxRate,
  AdsFxRateCreatePayload,
  AdsHealthResult,
  AdsMetaAdAccount,
  AdsMetaConfiguration,
  AdsMetaConfigUpdate,
} from "@/lib/adsTypes";
import { apiErrorMessage } from "@/lib/apiErrors";
import { toast } from "@/lib/toast";
import {
  EmptyState,
  FormField,
  InlineAlert,
  KeyValue,
  LoadingBlock,
  Pagination,
  Panel,
  SpinIcon,
  ToneBadge,
  formatDateTime,
  formatNumber,
  fromLocalInput,
  toLocalInput,
} from "../AdsUi";
import { parseFormError } from "../helpers";

const LOG_PAGE_SIZE = 10;

interface ConfigForm {
  name: string;
  business_id: string;
  business_name: string;
  app_id: string;
  graph_api_version: string;
  default_page_id: string;
  default_page_name: string;
  default_instagram_user_id: string;
  default_instagram_username: string;
  default_whatsapp_identity_id: string;
  default_whatsapp_phone_number: string;
  token_expires_at: string;
  access_token: string;
  app_secret: string;
  is_active: boolean;
}

function formFrom(config: AdsMetaConfiguration | null): ConfigForm {
  return {
    name: config?.name ?? "",
    business_id: config?.business_id ?? "",
    business_name: config?.business_name ?? "",
    app_id: config?.app_id ?? "",
    graph_api_version: config?.graph_api_version || "v27.0",
    default_page_id: config?.default_page_id ?? "",
    default_page_name: config?.default_page_name ?? "",
    default_instagram_user_id: config?.default_instagram_user_id ?? "",
    default_instagram_username: config?.default_instagram_username ?? "",
    default_whatsapp_identity_id: config?.default_whatsapp_identity_id ?? "",
    default_whatsapp_phone_number: config?.default_whatsapp_phone_number ?? "",
    token_expires_at: toLocalInput(config?.token_expires_at),
    access_token: "",
    app_secret: "",
    is_active: config?.is_active ?? true,
  };
}

function yesNoBadge(value: boolean, yes: string, no: string) {
  return (
    <ToneBadge tone={value ? "success" : "warning"}>{value ? yes : no}</ToneBadge>
  );
}

export default function AdminMeta() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<ConfigForm>(() => formFrom(null));
  const [formKey, setFormKey] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);

  const [validating, setValidating] = useState(false);
  const [validateResult, setValidateResult] = useState<AdsHealthResult | null>(null);
  const [validateNote, setValidateNote] = useState("");

  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [syncError, setSyncError] = useState("");
  const [accountError, setAccountError] = useState("");
  const [defaultBusy, setDefaultBusy] = useState("");

  const [fxBusy, setFxBusy] = useState("");
  const [fxCreating, setFxCreating] = useState(false);
  const [fxError, setFxError] = useState("");
  const [fxErrors, setFxErrors] = useState<Record<string, string>>({});
  const [fxBase, setFxBase] = useState("USD");
  const [fxQuote, setFxQuote] = useState("XAF");
  const [fxRateValue, setFxRateValue] = useState("");
  const [fxSource, setFxSource] = useState("manual");
  const [fxExpiresAt, setFxExpiresAt] = useState(() =>
    toLocalInput(new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()),
  );

  const [logOk, setLogOk] = useState("");
  const [logPage, setLogPage] = useState(1);

  const metaQuery = useQuery({
    queryKey: ["ads-admin", "meta"],
    queryFn: () => adsApi.admin.meta().then((r) => r.data),
  });

  const logsQuery = useQuery({
    queryKey: ["ads-admin", "meta-logs", { ok: logOk, page: logPage }],
    queryFn: () =>
      adsApi.admin
        .metaLogs({
          ok: logOk || undefined,
          page: logPage,
          page_size: LOG_PAGE_SIZE,
        })
        .then((r) => r.data),
  });

  const data = metaQuery.data;
  const config = data?.configuration ?? null;

  // Re-seed the form when the saved configuration changes (first load, save,
  // validation). Never while the admin is editing because the key is stable.
  useEffect(() => {
    if (!data) return;
    const cfg = data.configuration ?? null;
    const nextKey = `${cfg?.id ?? "new"}:${cfg?.updated_at ?? ""}`;
    if (nextKey !== formKey) {
      setForm(formFrom(cfg));
      setFormKey(nextKey);
      setErrors({});
    }
  }, [data, formKey]);

  async function refreshMeta() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["ads-admin", "meta"] }),
      queryClient.invalidateQueries({ queryKey: ["ads-admin", "overview"] }),
    ]);
  }

  function updateForm<K extends keyof ConfigForm>(key: K, value: ConfigForm[K]) {
    setSaveError("");
    setErrors((prev) => {
      if (!prev[key as string]) return prev;
      const next = { ...prev };
      delete next[key as string];
      return next;
    });
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setSaveError("");
    setErrors({});
    const payload: AdsMetaConfigUpdate = {
      name: form.name.trim(),
      business_id: form.business_id.trim(),
      business_name: form.business_name.trim(),
      app_id: form.app_id.trim(),
      graph_api_version: form.graph_api_version.trim(),
      default_page_id: form.default_page_id.trim(),
      default_page_name: form.default_page_name.trim(),
      default_instagram_user_id: form.default_instagram_user_id.trim(),
      default_instagram_username: form.default_instagram_username.trim(),
      default_whatsapp_identity_id: form.default_whatsapp_identity_id.trim(),
      default_whatsapp_phone_number: form.default_whatsapp_phone_number.trim(),
      token_expires_at: fromLocalInput(form.token_expires_at),
      is_active: form.is_active,
    };
    if (form.access_token.trim()) payload.access_token = form.access_token.trim();
    if (form.app_secret.trim()) payload.app_secret = form.app_secret.trim();
    try {
      await adsApi.admin.updateMetaConfig(payload);
      setForm((prev) => ({ ...prev, access_token: "", app_secret: "" }));
      toast.success("Meta configuration saved");
      await refreshMeta();
    } catch (err) {
      const parsed = parseFormError(err, "Could not save the Meta configuration.");
      setErrors(parsed.fields);
      setSaveError(parsed.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleValidate() {
    setValidating(true);
    setValidateNote("");
    setValidateResult(null);
    try {
      const response = await adsApi.admin.validateMeta();
      setValidateResult(response.data.result);
      toast.success("Meta connection is healthy");
      await refreshMeta();
    } catch (err) {
      const axiosErr = err as {
        response?: {
          data?: { result?: AdsHealthResult; error?: string };
        };
      };
      const result = axiosErr.response?.data?.result;
      if (result && typeof result === "object") {
        setValidateResult(result);
        toast.error("Meta validation failed");
        await refreshMeta();
      } else {
        setValidateNote(
          apiErrorMessage(err, "Could not validate the Meta connection."),
        );
      }
    } finally {
      setValidating(false);
    }
  }

  async function handleSync() {
    setSyncing(true);
    setSyncMessage("");
    setSyncError("");
    try {
      const response = await adsApi.admin.syncMetaAccounts();
      const result = response.data.result;
      setSyncMessage(
        `Synced ${result.total} ad account${result.total === 1 ? "" : "s"} (${result.created} new, ${result.updated} updated).`,
      );
      toast.success("Meta ad accounts synced");
      await refreshMeta();
    } catch (err) {
      setSyncError(parseFormError(err, "Could not sync Meta ad accounts.").message);
    } finally {
      setSyncing(false);
    }
  }

  async function handleSetDefault(account: AdsMetaAdAccount) {
    setDefaultBusy(account.id);
    setAccountError("");
    try {
      await adsApi.admin.setDefaultAccount(account.id);
      toast.success(`${account.name || account.ad_account_id} is now the default ad account`);
      await refreshMeta();
    } catch (err) {
      setAccountError(
        parseFormError(err, "Could not set the default ad account.").message,
      );
    } finally {
      setDefaultBusy("");
    }
  }

  async function handleCreateFx(event: FormEvent) {
    event.preventDefault();
    setFxError("");
    setFxErrors({});
    const base = fxBase.trim().toUpperCase();
    const quote = fxQuote.trim().toUpperCase();
    const expiresAt = fromLocalInput(fxExpiresAt);
    const nextErrors: Record<string, string> = {};
    if (!/^[A-Z]{3}$/.test(base)) {
      nextErrors.base_currency = "Enter a 3-letter currency code.";
    }
    if (!/^[A-Z]{3}$/.test(quote)) {
      nextErrors.quote_currency = "Enter a 3-letter currency code.";
    }
    if (base && quote && base === quote) {
      nextErrors.quote_currency = "Base and quote currencies must differ.";
    }
    const rateNumber = Number(fxRateValue);
    if (!fxRateValue.trim() || !Number.isFinite(rateNumber) || rateNumber <= 0) {
      nextErrors.rate = "Enter a positive FX rate.";
    }
    if (!expiresAt) {
      nextErrors.expires_at = "Choose when this quote expires.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setFxErrors(nextErrors);
      return;
    }
    setFxCreating(true);
    try {
      const payload: AdsFxRateCreatePayload = {
        base_currency: base,
        quote_currency: quote,
        rate: fxRateValue.trim(),
        source: fxSource.trim() || "manual",
        expires_at: expiresAt as string,
      };
      await adsApi.admin.createFxRate(payload);
      toast.success(`FX quote saved: 1 ${base} = ${rateNumber} ${quote}`);
      setFxRateValue("");
      setFxSource("manual");
      setFxExpiresAt(
        toLocalInput(new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()),
      );
      await refreshMeta();
    } catch (err) {
      const parsed = parseFormError(err, "Could not save the FX quote.");
      setFxErrors(parsed.fields);
      setFxError(parsed.message);
    } finally {
      setFxCreating(false);
    }
  }

  async function handleToggleFx(rate: AdsFxRate) {
    setFxBusy(rate.id);
    setFxError("");
    try {
      await adsApi.admin.setFxRateActive(rate.id, !rate.is_active);
      toast.success(rate.is_active ? "FX quote deactivated" : "FX quote activated");
      await refreshMeta();
    } catch (err) {
      setFxError(parseFormError(err, "Could not update the FX quote.").message);
    } finally {
      setFxBusy("");
    }
  }

  if (metaQuery.isLoading && !data) {
    return <LoadingBlock label="Loading Meta integration…" />;
  }
  if (metaQuery.isError && !data) {
    return (
      <InlineAlert
        tone="danger"
        action={
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void metaQuery.refetch()}
          >
            Try again
          </button>
        }
      >
        {apiErrorMessage(metaQuery.error, "Could not load the Meta integration.")}
      </InlineAlert>
    );
  }
  if (!data) return null;

  const status =
    config?.effective_status ?? data.status ?? data.meta.status;
  const accounts = data.accounts ?? [];
  const walletCurrency = data.wallet_currency || "XAF";
  const fxRates = data.fx_rates ?? [];
  const defaultAccount = accounts.find((account) => account.is_default) ?? null;
  const defaultNeedsFx = Boolean(
    defaultAccount && defaultAccount.currency !== walletCurrency,
  );
  const defaultHasValidFx = Boolean(
    defaultAccount &&
      fxRates.some(
        (rate) =>
          rate.is_valid &&
          ((rate.base_currency === defaultAccount.currency &&
            rate.quote_currency === walletCurrency) ||
            (rate.quote_currency === defaultAccount.currency &&
              rate.base_currency === walletCurrency)),
      ),
  );
  const logs = logsQuery.data?.results ?? [];
  const logCount = logsQuery.data?.count ?? 0;

  return (
    <div className="ads-stack">
      <div className="ads-section-head">
        <div>
          <h2>Meta integration</h2>
          <p>
            Configure the Meta Business portfolio, encrypted access token, default Page,
            Instagram and WhatsApp identities, and ad accounts used to publish Koraa Ads
            campaigns.
          </p>
        </div>
        <div className="ads-actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void handleValidate()}
            disabled={validating}
          >
            {validating ? (
              <SpinIcon />
            ) : (
              <HugeiconsIcon icon={CheckmarkCircle02Icon} size={14} />
            )}
            {validating ? "Validating…" : "Validate connection"}
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void handleSync()}
            disabled={syncing}
          >
            {syncing ? (
              <SpinIcon />
            ) : (
              <HugeiconsIcon icon={RefreshIcon} size={14} />
            )}
            {syncing ? "Syncing accounts…" : "Sync ad accounts"}
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void metaQuery.refetch()}
            disabled={metaQuery.isFetching}
          >
            {metaQuery.isFetching ? (
              <SpinIcon />
            ) : (
              <HugeiconsIcon icon={RefreshIcon} size={14} />
            )}
            Refresh
          </button>
        </div>
      </div>

      {!data.configuration_exists && (
        <InlineAlert tone="warning">
          <strong>No saved Meta configuration yet.</strong> Environment variables may
          provide read-only fallback values, but a saved active configuration and a default
          ad account are required to publish campaigns. Save the form below to create it.
        </InlineAlert>
      )}
      {validateNote && <InlineAlert tone="danger">{validateNote}</InlineAlert>}
      {validateResult && (
        <InlineAlert
          tone={validateResult.ok ? "success" : "danger"}
          role="status"
        >
          <strong>
            {validateResult.ok ? "Meta connection healthy" : "Meta validation failed"}
          </strong>{" "}
          — {validateResult.status?.replace(/_/g, " ") || "unknown status"}
          {validateResult.error ? `. ${validateResult.error}` : ""}
        </InlineAlert>
      )}
      {syncMessage && (
        <InlineAlert tone="success" role="status">
          {syncMessage}
        </InlineAlert>
      )}
      {syncError && <InlineAlert tone="danger">{syncError}</InlineAlert>}
      {accountError && <InlineAlert tone="danger">{accountError}</InlineAlert>}

      <div className="ads-grid ads-grid--2">
        <Panel
          title="Connection health"
          description="Effective readiness across the saved configuration and environment fallbacks."
        >
          <div className="ads-badge-row">
            <ToneBadge tone={status.configured ? "success" : "warning"}>
              {status.configured ? "Configured" : "Not configured"}
            </ToneBadge>
            <ToneBadge tone={status.token_ready ? "success" : "danger"}>
              {status.token_ready ? "Token saved" : "Token missing"}
            </ToneBadge>
            <ToneBadge tone={status.token_valid ? "success" : "danger"}>
              {status.token_valid ? "Token valid" : "Not validated"}
            </ToneBadge>
            <ToneBadge tone={status.page_ready ? "success" : "warning"}>
              {status.page_ready ? "Page ready" : "Page missing"}
            </ToneBadge>
            <ToneBadge tone={status.instagram_ready ? "success" : "neutral"}>
              {status.instagram_ready ? "Instagram ready" : "Instagram not set"}
            </ToneBadge>
            <ToneBadge tone={status.whatsapp_identity_ready ? "success" : "neutral"}>
              {status.whatsapp_identity_ready
                ? "WhatsApp identity ready"
                : "WhatsApp identity not set"}
            </ToneBadge>
            <ToneBadge tone={status.whatsapp_flag_enabled ? "brand" : "neutral"}>
              WhatsApp Status {status.whatsapp_flag_enabled ? "enabled" : "off"}
            </ToneBadge>
          </div>
          <KeyValue
            items={[
              { label: "Resolved Page ID", value: status.page_id || "—" },
              {
                label: "Resolved Instagram user ID",
                value: status.instagram_user_id || "—",
              },
              {
                label: "Resolved WhatsApp identity ID",
                value: status.whatsapp_identity_id || "—",
              },
              {
                label: "Token expires",
                value: config?.token_expires_at
                  ? formatDateTime(config.token_expires_at)
                  : "Not set",
              },
              {
                label: "Last checked",
                value: config?.last_checked_at
                  ? formatDateTime(config.last_checked_at)
                  : "Never",
              },
              {
                label: "Environment fallback",
                value: (
                  <span className="ads-badge-row">
                    <ToneBadge tone={data.environment.has_access_token ? "success" : "neutral"}>
                      Token {data.environment.has_access_token ? "set" : "unset"}
                    </ToneBadge>
                    <ToneBadge tone={data.environment.has_app_secret ? "success" : "neutral"}>
                      App secret {data.environment.has_app_secret ? "set" : "unset"}
                    </ToneBadge>
                    <ToneBadge tone={data.environment.page_id_set ? "success" : "neutral"}>
                      Page {data.environment.page_id_set ? "set" : "unset"}
                    </ToneBadge>
                    <ToneBadge
                      tone={data.environment.instagram_user_id_set ? "success" : "neutral"}
                    >
                      Instagram {data.environment.instagram_user_id_set ? "set" : "unset"}
                    </ToneBadge>
                    <ToneBadge
                      tone={data.environment.whatsapp_identity_set ? "success" : "neutral"}
                    >
                      WhatsApp {data.environment.whatsapp_identity_set ? "set" : "unset"}
                    </ToneBadge>
                  </span>
                ),
                full: true,
              },
              {
                label: "Environment Graph API version",
                value: data.environment.graph_api_version || "—",
              },
              {
                label: "Effective Graph API version",
                value: config?.graph_api_version || "—",
              },
            ]}
          />
          {config?.last_error && (
            <InlineAlert tone="danger">{config.last_error}</InlineAlert>
          )}
          <span className="ads-hint">
            {status.token_ready ? "A token is stored." : "No token is stored yet."}{" "}
            Secrets are encrypted at rest and never returned to the dashboard.
          </span>
        </Panel>

        <Panel
          title="Saved configuration details"
          description="Non-secret identity values currently effective for publishing."
        >
          <KeyValue
            items={[
              { label: "Configuration name", value: config?.name || "—" },
              { label: "Business portfolio", value: config?.business_name || "—" },
              { label: "Business ID", value: config?.business_id || "—" },
              { label: "Meta app ID", value: config?.app_id || "—" },
              {
                label: "Default Page",
                value: config?.resolved_page_id
                  ? `${config.default_page_name || "Page"} (${config.resolved_page_id})`
                  : "Not configured",
              },
              {
                label: "Instagram user",
                value:
                  config?.resolved_instagram_user_id || config?.default_instagram_username
                    ? `${config?.default_instagram_username || "Instagram"} (${
                        config?.resolved_instagram_user_id || "—"
                      })`
                    : "Not configured",
              },
              {
                label: "WhatsApp identity ID",
                value: config?.resolved_whatsapp_identity_id || "Not configured",
              },
              {
                label: "WhatsApp phone number",
                value: config?.resolved_whatsapp_phone_number || "Not configured",
              },
              {
                label: "Active",
                value: yesNoBadge(Boolean(config?.is_active), "Active", "Inactive"),
              },
              {
                label: "Updated",
                value: config ? formatDateTime(config.updated_at) : "—",
              },
            ]}
          />
        </Panel>
      </div>

      <Panel
        title="Meta Business configuration"
        description="Access token and app secret are write-only. Leave them blank to keep the saved value."
      >
        <form className="ads-form" onSubmit={(event) => void handleSave(event)} noValidate>
          {saveError && <InlineAlert tone="danger">{saveError}</InlineAlert>}
          <div className="ads-form-grid">
            <FormField label="Configuration name" error={errors.name}>
              <input
                className={`ads-input${errors.name ? " ads-input--error" : ""}`}
                placeholder="Koraa Meta Business"
                value={form.name}
                onChange={(event) => updateForm("name", event.target.value)}
              />
            </FormField>
            <FormField label="Business portfolio ID" error={errors.business_id}>
              <input
                className={`ads-input${errors.business_id ? " ads-input--error" : ""}`}
                inputMode="numeric"
                value={form.business_id}
                onChange={(event) => updateForm("business_id", event.target.value)}
              />
            </FormField>
            <FormField label="Business portfolio name" error={errors.business_name}>
              <input
                className={`ads-input${errors.business_name ? " ads-input--error" : ""}`}
                value={form.business_name}
                onChange={(event) => updateForm("business_name", event.target.value)}
              />
            </FormField>
            <FormField label="Meta app ID" error={errors.app_id}>
              <input
                className={`ads-input${errors.app_id ? " ads-input--error" : ""}`}
                inputMode="numeric"
                value={form.app_id}
                onChange={(event) => updateForm("app_id", event.target.value)}
              />
            </FormField>
            <FormField
              label="Graph API version"
              error={errors.graph_api_version}
              hint="Format v27.0"
            >
              <input
                className={`ads-input${
                  errors.graph_api_version ? " ads-input--error" : ""
                }`}
                placeholder="v27.0"
                value={form.graph_api_version}
                onChange={(event) => updateForm("graph_api_version", event.target.value)}
              />
            </FormField>
            <FormField
              label="Token expiry"
              optional
              error={errors.token_expires_at}
              hint="Used for reminders; validation checks the live token."
            >
              <input
                type="datetime-local"
                className="ads-input"
                value={form.token_expires_at}
                onChange={(event) => updateForm("token_expires_at", event.target.value)}
              />
            </FormField>
            <FormField label="Default Page ID" error={errors.default_page_id}>
              <input
                className={`ads-input${errors.default_page_id ? " ads-input--error" : ""}`}
                inputMode="numeric"
                value={form.default_page_id}
                onChange={(event) => updateForm("default_page_id", event.target.value)}
              />
            </FormField>
            <FormField label="Default Page name" optional error={errors.default_page_name}>
              <input
                className="ads-input"
                value={form.default_page_name}
                onChange={(event) => updateForm("default_page_name", event.target.value)}
              />
            </FormField>
            <FormField
              label="Default Instagram user ID"
              optional
              error={errors.default_instagram_user_id}
            >
              <input
                className={`ads-input${
                  errors.default_instagram_user_id ? " ads-input--error" : ""
                }`}
                inputMode="numeric"
                value={form.default_instagram_user_id}
                onChange={(event) =>
                  updateForm("default_instagram_user_id", event.target.value)
                }
              />
            </FormField>
            <FormField
              label="Default Instagram username"
              optional
              error={errors.default_instagram_username}
            >
              <input
                className="ads-input"
                placeholder="@koraa"
                value={form.default_instagram_username}
                onChange={(event) =>
                  updateForm("default_instagram_username", event.target.value)
                }
              />
            </FormField>
            <FormField
              label="Default WhatsApp identity ID"
              optional
              error={errors.default_whatsapp_identity_id}
            >
              <input
                className={`ads-input${
                  errors.default_whatsapp_identity_id ? " ads-input--error" : ""
                }`}
                inputMode="numeric"
                value={form.default_whatsapp_identity_id}
                onChange={(event) =>
                  updateForm("default_whatsapp_identity_id", event.target.value)
                }
              />
            </FormField>
            <FormField
              label="Default WhatsApp phone number"
              optional
              error={errors.default_whatsapp_phone_number}
              hint="Used as a fallback when no WhatsApp identity ID is set."
            >
              <input
                className="ads-input"
                placeholder="2376XXXXXXXX"
                value={form.default_whatsapp_phone_number}
                onChange={(event) =>
                  updateForm("default_whatsapp_phone_number", event.target.value)
                }
              />
            </FormField>
            <FormField
              label="Access token"
              optional
              error={errors.access_token}
              hint={
                config?.has_access_token
                  ? "A token is saved. Leave blank to keep it."
                  : "Paste a long-lived system-user token with ads_management and ads_read."
              }
            >
              <input
                type="password"
                autoComplete="new-password"
                className={`ads-input${errors.access_token ? " ads-input--error" : ""}`}
                placeholder={config?.has_access_token ? "•••••••• (saved)" : "Access token"}
                value={form.access_token}
                onChange={(event) => updateForm("access_token", event.target.value)}
              />
            </FormField>
            <FormField
              label="App secret"
              optional
              error={errors.app_secret}
              hint={
                config?.has_app_secret
                  ? "An app secret is saved. Leave blank to keep it."
                  : "Optional; used only for appsecret_proof signing."
              }
            >
              <input
                type="password"
                autoComplete="new-password"
                className={`ads-input${errors.app_secret ? " ads-input--error" : ""}`}
                placeholder={config?.has_app_secret ? "•••••••• (saved)" : "App secret"}
                value={form.app_secret}
                onChange={(event) => updateForm("app_secret", event.target.value)}
              />
            </FormField>
            <div className="ads-field ads-span-full">
              <label className="ads-check">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(event) => updateForm("is_active", event.target.checked)}
                />
                <span>
                  Active configuration
                  <span className="ads-hint" style={{ display: "block" }}>
                    Only an active configuration with a valid token can publish campaigns.
                  </span>
                </span>
              </label>
            </div>
          </div>
          <div className="ads-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? (
                <SpinIcon />
              ) : (
                <HugeiconsIcon icon={Settings01Icon} size={14} />
              )}
              {saving ? "Saving…" : "Save configuration"}
            </button>
            <span className="ads-hint">
              Changes are audited. Replacing the token marks it unvalidated until you run
              Validate connection.
            </span>
          </div>
        </form>
      </Panel>

      <Panel
        title="Ad accounts"
        description={`Ad accounts available to Koraa Ads. Accounts may settle in any currency; the wallet settles in ${walletCurrency}. Campaigns on a different currency require an unexpired FX quote at launch.`}
        action={
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void handleSync()}
            disabled={syncing}
          >
            {syncing ? <SpinIcon /> : <HugeiconsIcon icon={RefreshIcon} size={14} />}
            Sync accounts
          </button>
        }
      >
        {accounts.length === 0 ? (
          <EmptyState
            icon={InformationCircleIcon}
            title="No ad accounts synced"
            description="Save the Meta configuration and run Sync accounts to load the ad accounts available to the token."
          />
        ) : (
          <div className="ads-table-wrap">
            <table className="ads-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Ad account ID</th>
                  <th>Currency</th>
                  <th>Timezone</th>
                  <th>Status</th>
                  <th>Synced</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => (
                  <tr key={account.id}>
                    <td>
                      <strong>{account.name || account.ad_account_id}</strong>
                      {account.is_default && (
                        <span style={{ display: "block", marginTop: 4 }}>
                          <ToneBadge tone="success">Default</ToneBadge>
                        </span>
                      )}
                    </td>
                    <td>
                      <span className="ads-code">{account.ad_account_id}</span>
                    </td>
                    <td>
                      {account.currency}
                      {account.currency !== walletCurrency && (
                        <span style={{ display: "block", marginTop: 4 }}>
                          <ToneBadge tone="warning">FX required</ToneBadge>
                        </span>
                      )}
                    </td>
                    <td>{account.timezone || "—"}</td>
                    <td>
                      <ToneBadge tone={account.is_active ? "success" : "neutral"}>
                        {account.account_status || (account.is_active ? "Active" : "Inactive")}
                      </ToneBadge>
                    </td>
                    <td>
                      {account.last_synced_at
                        ? formatDateTime(account.last_synced_at)
                        : "—"}
                    </td>
                    <td>
                      {account.is_default ? (
                        <span className="ads-hint">Current default</span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => void handleSetDefault(account)}
                          disabled={defaultBusy === account.id}
                        >
                          {defaultBusy === account.id ? <SpinIcon /> : null}
                          Set default
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel
        title="FX rates"
        description={`The Ads wallet settles in ${walletCurrency}. Meta ad accounts may settle in another currency (for example USD); every launch freezes an unexpired quote below and uses it for all campaign spend reconciliation.`}
      >
        {defaultNeedsFx && !defaultHasValidFx && (
          <InlineAlert tone="warning">
            <strong>Default ad account needs an FX quote.</strong> The default account
            settles in {defaultAccount?.currency}, but there is no active unexpired{" "}
            {defaultAccount?.currency}/{walletCurrency} quote. Campaign launches will be
            rejected until you add one below.
          </InlineAlert>
        )}
        {fxError && <InlineAlert tone="danger">{fxError}</InlineAlert>}
        <form className="ads-form" onSubmit={(event) => void handleCreateFx(event)} noValidate>
          <div className="ads-form-grid">
            <FormField
              label="Base currency"
              error={fxErrors.base_currency}
              hint="For example USD"
            >
              <input
                className={`ads-input${fxErrors.base_currency ? " ads-input--error" : ""}`}
                maxLength={3}
                placeholder="USD"
                value={fxBase}
                onChange={(event) => {
                  setFxBase(event.target.value);
                  setFxErrors((prev) => ({ ...prev, base_currency: "" }));
                }}
              />
            </FormField>
            <FormField
              label="Quote currency"
              error={fxErrors.quote_currency}
              hint={`Wallet currency is ${walletCurrency}`}
            >
              <input
                className={`ads-input${fxErrors.quote_currency ? " ads-input--error" : ""}`}
                maxLength={3}
                placeholder={walletCurrency}
                value={fxQuote}
                onChange={(event) => {
                  setFxQuote(event.target.value);
                  setFxErrors((prev) => ({ ...prev, quote_currency: "" }));
                }}
              />
            </FormField>
            <FormField
              label="Rate (1 base = quote)"
              error={fxErrors.rate}
              hint="Example: 600 means 1 USD = 600 XAF"
            >
              <input
                className={`ads-input${fxErrors.rate ? " ads-input--error" : ""}`}
                inputMode="decimal"
                placeholder="600"
                value={fxRateValue}
                onChange={(event) => {
                  setFxRateValue(event.target.value);
                  setFxErrors((prev) => ({ ...prev, rate: "" }));
                }}
              />
            </FormField>
            <FormField label="Source" optional error={fxErrors.source}>
              <input
                className="ads-input"
                placeholder="manual"
                value={fxSource}
                onChange={(event) => setFxSource(event.target.value)}
              />
            </FormField>
            <FormField
              label="Expires at"
              error={fxErrors.expires_at}
              hint="Launches require an unexpired quote. Existing campaigns keep their frozen launch rate."
            >
              <input
                type="datetime-local"
                className={`ads-input${fxErrors.expires_at ? " ads-input--error" : ""}`}
                value={fxExpiresAt}
                onChange={(event) => {
                  setFxExpiresAt(event.target.value);
                  setFxErrors((prev) => ({ ...prev, expires_at: "" }));
                }}
              />
            </FormField>
          </div>
          <div className="ads-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={fxCreating}>
              {fxCreating ? <SpinIcon /> : null}
              {fxCreating ? "Saving FX quote…" : "Add FX quote"}
            </button>
            <span className="ads-hint">
              Saved quotes are immutable so past launches stay auditable. Add a new quote
              to update pricing; campaigns already launched keep their snapshot.
            </span>
          </div>
        </form>
        {fxRates.length === 0 ? (
          <EmptyState
            icon={InformationCircleIcon}
            title="No FX quotes yet"
            description={`Add an active quote whenever the default Meta ad account settles in a currency other than ${walletCurrency}.`}
          />
        ) : (
          <div className="ads-table-wrap" style={{ marginTop: 16 }}>
            <table className="ads-table ads-table--compact">
              <thead>
                <tr>
                  <th>Pair</th>
                  <th className="ads-num">Rate</th>
                  <th>Source</th>
                  <th>Fetched</th>
                  <th>Expires</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {fxRates.map((rate) => (
                  <tr key={rate.id}>
                    <td>
                      <strong>
                        {rate.base_currency}/{rate.quote_currency}
                      </strong>
                    </td>
                    <td className="ads-num">
                      1 {rate.base_currency} ={" "}
                      {Number(rate.rate).toLocaleString("en-GB", {
                        maximumFractionDigits: 8,
                      })}{" "}
                      {rate.quote_currency}
                    </td>
                    <td>{rate.source || "—"}</td>
                    <td>{formatDateTime(rate.fetched_at)}</td>
                    <td>{formatDateTime(rate.expires_at)}</td>
                    <td>
                      {rate.is_expired ? (
                        <ToneBadge tone="neutral">Expired</ToneBadge>
                      ) : rate.is_active ? (
                        <ToneBadge tone="success">Active</ToneBadge>
                      ) : (
                        <ToneBadge tone="warning">Inactive</ToneBadge>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={fxBusy === rate.id || (rate.is_expired && !rate.is_active)}
                        onClick={() => void handleToggleFx(rate)}
                      >
                        {fxBusy === rate.id ? <SpinIcon /> : null}
                        {rate.is_active ? "Deactivate" : "Activate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel
        title="Placement availability"
        description="What sellers can select right now. WhatsApp Status requires Meta eligibility, the platform flag and linked identities."
      >
        <div className="ads-table-wrap">
          <table className="ads-table ads-table--compact">
            <thead>
              <tr>
                <th>Placement</th>
                <th>Platform</th>
                <th>Position</th>
                <th>Availability</th>
                <th>Reason when unavailable</th>
              </tr>
            </thead>
            <tbody>
              {data.placements.map((placement) => (
                <tr key={placement.key}>
                  <td>
                    <strong>{placement.label}</strong>
                  </td>
                  <td>{placement.platform}</td>
                  <td>{placement.position}</td>
                  <td>
                    <ToneBadge tone={placement.available ? "success" : "warning"}>
                      {placement.available ? "Available" : "Unavailable"}
                    </ToneBadge>
                  </td>
                  <td>{placement.available ? "—" : placement.unavailable_reason || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Meta API logs"
        description="Sanitized outbound Graph API calls. Tokens, secrets and raw payloads are never logged."
        action={
          <label className="ads-field ads-field--narrow">
            <span className="ads-label">Result</span>
            <select
              className="ads-select"
              value={logOk}
              onChange={(event) => {
                setLogOk(event.target.value);
                setLogPage(1);
              }}
            >
              <option value="">All results</option>
              <option value="true">Successful</option>
              <option value="false">Failed</option>
            </select>
          </label>
        }
      >
        {logsQuery.isLoading && !logsQuery.data ? (
          <LoadingBlock label="Loading Meta API logs…" />
        ) : logsQuery.isError && !logsQuery.data ? (
          <InlineAlert
            tone="danger"
            action={
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => void logsQuery.refetch()}
              >
                Retry
              </button>
            }
          >
            {apiErrorMessage(logsQuery.error, "Could not load Meta API logs.")}
          </InlineAlert>
        ) : logs.length === 0 ? (
          <EmptyState
            icon={InformationCircleIcon}
            description={
              logOk
                ? "No Meta API calls match this result filter."
                : "No Meta API calls have been recorded yet."
            }
          />
        ) : (
          <>
            <div className="ads-table-wrap">
              <table className="ads-table ads-table--compact">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Action</th>
                    <th>Request</th>
                    <th>Result</th>
                    <th>Error</th>
                    <th className="ads-num">Duration</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td>{formatDateTime(log.created_at)}</td>
                      <td>
                        {log.action}
                        {log.campaign && (
                          <span className="ads-hint" style={{ display: "block" }}>
                            Campaign {log.campaign}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className="ads-code">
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
                      <td className="ads-num">
                        {log.duration_ms ? `${formatNumber(log.duration_ms)} ms` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={logPage}
              count={logCount}
              pageSize={LOG_PAGE_SIZE}
              onPage={setLogPage}
            />
          </>
        )}
      </Panel>
    </div>
  );
}

