import { api } from "./api";
import type {
  AdsAdminCampaign,
  AdsAdminFinance,
  AdsAdminInvoice,
  AdsAdminMetaResponse,
  AdsAdminOverview,
  AdsAdminReports,
  AdsAdminRequest,
  AdsAdminTopUp,
  AdsAdminTransaction,
  AdsAdminWallet,
  AdsAuditLog,
  AdsDestinationsResponse,
  AdsFxRate,
  AdsFxRateCreatePayload,
  AdsFxRatesResponse,
  AdsInvoice,
  AdsMedia,
  AdsMetaAdAccount,
  AdsMetaConfigUpdate,
  AdsMetaConfiguration,
  AdsMetaLog,
  AdsMetaSyncResponse,
  AdsMetaValidateResponse,
  AdsPaginated,
  AdsPlacementsResponse,
  AdsQuote,
  AdsRefundResponse,
  AdsRequest,
  AdsRequestCreatePayload,
  AdsRequestUpdatePayload,
  AdsSellerCampaign,
  AdsSellerOverview,
  AdsTopUp,
  AdsTopUpSummary,
  AdsTransaction,
  AdsWalletOverview,
  AdsWalletResponse,
} from "./adsTypes";

const BASE = "/ads";
const ADMIN = `${BASE}/admin`;

type Query = Record<string, string | number | boolean | undefined | null>;

function clean(params?: Query): Query | undefined {
  if (!params) return undefined;
  const out: Query = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") out[key] = value;
  }
  return out;
}

export const adsApi = {
  // ── Seller ──────────────────────────────────────────────────────────────
  overview: () => api.get<AdsSellerOverview>(`${BASE}/overview/`),
  placements: () => api.get<AdsPlacementsResponse>(`${BASE}/placements/`),
  destinations: () => api.get<AdsDestinationsResponse>(`${BASE}/destinations/`),

  uploadMedia: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.post<AdsMedia>(`${BASE}/media/`, form);
  },
  mediaBlob: (id: string) =>
    api.get<Blob>(`${BASE}/media/${id}/file/`, { responseType: "blob" }),

  quote: (ad_budget: string | number) =>
    api.post<AdsQuote>(`${BASE}/quote/`, { ad_budget }),

  requests: (params?: Query) =>
    api.get<AdsPaginated<AdsRequest>>(`${BASE}/requests/`, { params: clean(params) }),
  request: (id: string) => api.get<AdsRequest>(`${BASE}/requests/${id}/`),
  createRequest: (payload: AdsRequestCreatePayload) => {
    const headers: Record<string, string> = {};
    if (payload.idempotency_key) headers["Idempotency-Key"] = payload.idempotency_key;
    return api.post<AdsRequest>(`${BASE}/requests/`, payload, { headers });
  },
  cancelRequest: (id: string) => api.post<AdsRequest>(`${BASE}/requests/${id}/cancel/`),

  campaigns: (params?: Query) =>
    api.get<AdsPaginated<AdsSellerCampaign>>(`${BASE}/campaigns/`, { params: clean(params) }),
  campaign: (id: string) => api.get<AdsSellerCampaign>(`${BASE}/campaigns/${id}/`),
  pauseCampaign: (id: string) => api.post<AdsSellerCampaign>(`${BASE}/campaigns/${id}/pause/`),
  resumeCampaign: (id: string) => api.post<AdsSellerCampaign>(`${BASE}/campaigns/${id}/resume/`),

  wallet: () => api.get<AdsWalletOverview>(`${BASE}/wallet/`),
  transactions: (params?: Query) =>
    api.get<AdsPaginated<AdsTransaction>>(`${BASE}/wallet/transactions/`, {
      params: clean(params),
    }),
  invoices: (params?: Query) =>
    api.get<AdsPaginated<AdsInvoice>>(`${BASE}/wallet/invoices/`, { params: clean(params) }),
  createTopup: (amount: string | number, phone: string) =>
    api.post<AdsTopUpSummary>(`${BASE}/wallet/topups/`, { amount, phone }),
  topup: (id: string) => api.get<AdsTopUpSummary>(`${BASE}/wallet/topups/${id}/`),

  // ── Admin ───────────────────────────────────────────────────────────────
  admin: {
    overview: () => api.get<AdsAdminOverview>(`${ADMIN}/overview/`),

    requests: (params?: Query) =>
      api.get<AdsPaginated<AdsAdminRequest>>(`${ADMIN}/requests/`, { params: clean(params) }),
    request: (id: string) => api.get<AdsAdminRequest>(`${ADMIN}/requests/${id}/`),
    decideRequest: (id: string, decision: string, reason: string) =>
      api.post<AdsAdminRequest>(`${ADMIN}/requests/${id}/decision/`, { decision, reason }),
    updateRequestSettings: (id: string, payload: AdsRequestUpdatePayload) =>
      api.patch<AdsAdminRequest>(`${ADMIN}/requests/${id}/settings/`, payload),
    launchRequest: (id: string) =>
      api.post<AdsAdminCampaign>(`${ADMIN}/requests/${id}/launch/`, { confirm: true }),

    campaigns: (params?: Query) =>
      api.get<AdsPaginated<AdsAdminCampaign>>(`${ADMIN}/campaigns/`, {
        params: clean(params),
      }),
    campaign: (id: string) => api.get<AdsAdminCampaign>(`${ADMIN}/campaigns/${id}/`),
    campaignAction: (id: string, action: string, payload: Record<string, unknown> = {}) =>
      api.post<AdsAdminCampaign | { outcome: unknown; campaign: AdsAdminCampaign }>(
        `${ADMIN}/campaigns/${id}/actions/${action}/`,
        payload,
      ),
    updateCampaignSettings: (id: string, daily_limit: string | null) =>
      api.patch<AdsAdminCampaign>(`${ADMIN}/campaigns/${id}/settings/`, { daily_limit }),

    meta: () => api.get<AdsAdminMetaResponse>(`${ADMIN}/meta/`),
    updateMetaConfig: (payload: AdsMetaConfigUpdate) =>
      api.patch<AdsMetaConfiguration>(`${ADMIN}/meta/config/`, payload),
    validateMeta: () => api.post<AdsMetaValidateResponse>(`${ADMIN}/meta/validate/`),
    syncMetaAccounts: () => api.post<AdsMetaSyncResponse>(`${ADMIN}/meta/sync-accounts/`),
    setDefaultAccount: (accountId: string) =>
      api.post<AdsMetaAdAccount>(`${ADMIN}/meta/accounts/${accountId}/default/`),
    fxRates: () => api.get<AdsFxRatesResponse>(`${ADMIN}/meta/fx-rates/`),
    createFxRate: (payload: AdsFxRateCreatePayload) =>
      api.post<AdsFxRate>(`${ADMIN}/meta/fx-rates/`, payload),
    setFxRateActive: (rateId: string, isActive: boolean) =>
      api.patch<AdsFxRate>(`${ADMIN}/meta/fx-rates/${rateId}/`, { is_active: isActive }),
    metaLogs: (params?: Query) =>
      api.get<AdsPaginated<AdsMetaLog>>(`${ADMIN}/meta/logs/`, { params: clean(params) }),

    wallets: (params?: Query) =>
      api.get<AdsPaginated<AdsAdminWallet>>(`${ADMIN}/wallets/`, { params: clean(params) }),
    refundWallet: (
      walletId: string,
      payload: { amount: string | number; phone: string; reason?: string },
      idempotencyKey?: string,
    ) =>
      api.post<AdsRefundResponse>(
        `${ADMIN}/wallets/${walletId}/refund/`,
        payload,
        idempotencyKey ? { headers: { "Idempotency-Key": idempotencyKey } } : undefined,
      ),
    finance: () => api.get<AdsAdminFinance>(`${ADMIN}/finance/`),
    transactions: (params?: Query) =>
      api.get<AdsPaginated<AdsAdminTransaction>>(`${ADMIN}/transactions/`, {
        params: clean(params),
      }),
    invoices: (params?: Query) =>
      api.get<AdsPaginated<AdsAdminInvoice>>(`${ADMIN}/invoices/`, {
        params: clean(params),
      }),
    topups: (params?: Query) =>
      api.get<AdsPaginated<AdsAdminTopUp>>(`${ADMIN}/topups/`, { params: clean(params) }),
    reports: (params?: Query) =>
      api.get<AdsAdminReports>(`${ADMIN}/reports/`, { params: clean(params) }),
    auditLogs: (params?: Query) =>
      api.get<AdsPaginated<AdsAuditLog>>(`${ADMIN}/audit-logs/`, { params: clean(params) }),
  },
};

export type { AdsWalletResponse, AdsTopUp };
