/** Types for Koraa Ads — seller dashboard and operator console. */

export interface AdsPaginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface AdsUserBrief {
  id: string;
  email: string;
  full_name: string;
  phone: string;
}

export interface AdsStoreSummary {
  id: string;
  name: string;
  slug: string;
  status: string;
  storefront_url: string;
}

export interface AdsProductSummary {
  id: string;
  name: string;
  slug: string;
  status: string;
  base_price: string;
}

export interface AdsDestinationProduct extends AdsProductSummary {
  destination_url: string;
}

export interface AdsDestinationStore extends AdsStoreSummary {
  products: AdsDestinationProduct[];
}

export interface AdsMedia {
  id: string;
  kind: "image" | "video";
  original_name: string;
  content_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  preview_url: string;
  created_at: string;
}

export interface AdsPlacementSnapshot {
  id?: string;
  key: string;
  label: string;
  platform: string;
  position: string;
  is_available: boolean;
  unavailable_reason: string;
  created_at?: string;
  selected?: boolean;
}

export interface AdsPlacement extends AdsPlacementSnapshot {
  description: string;
  publisher: string;
  recommended: boolean;
  requires_instagram_user: boolean;
  requires_whatsapp_identity: boolean;
  requires_instagram_story: boolean;
  available: boolean;
  unavailable_reason: string;
  selected: boolean;
}

export interface AdsMetaConfigStatus {
  configured: boolean;
  token_ready: boolean;
  token_valid: boolean;
  page_ready: boolean;
  instagram_ready: boolean;
  whatsapp_identity_ready: boolean;
  whatsapp_flag_enabled: boolean;
  page_id: string;
  instagram_user_id: string;
  whatsapp_identity_id: string;
}

export interface AdsSellerMetaStatus {
  configured: boolean;
  token_valid: boolean;
  whatsapp_status_enabled: boolean;
}

export interface AdsApproval {
  id: string;
  status: string;
  reason: string;
  reviewer: { id: string; full_name: string } | null;
  policy_checks: Record<string, unknown>;
  created_at: string;
  decided_at: string | null;
}

export interface AdsCampaignSummary {
  id: string;
  status: string;
  status_display: string;
  delivery_status: string;
  created_at: string;
  published_at: string | null;
}

export interface AdsRequest {
  id: string;
  name: string;
  status: string;
  status_display: string;
  destination_type: "product" | "storefront" | "external_url";
  destination_url: string;
  store: AdsStoreSummary | null;
  product: AdsProductSummary | null;
  media: AdsMedia | null;
  headline: string;
  description: string;
  primary_text: string;
  call_to_action: string;
  country_codes: string[];
  age_min: number;
  age_max: number;
  gender: string;
  placements: string[];
  placement_rows: AdsPlacementSnapshot[];
  duration_days: number;
  start_at: string | null;
  daily_limit: string | null;
  ad_budget: string;
  service_fee_percent: string;
  service_fee_amount: string;
  total_cost: string;
  currency: string;
  rights_confirmed: boolean;
  policy_confirmed: boolean;
  identity_mode: "koraa_managed" | "seller_owned";
  seller_note: string;
  admin_note: string;
  latest_approval: AdsApproval | null;
  campaign_summary: AdsCampaignSummary | null;
  can_cancel: boolean;
  submitted_at: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdsAdminRequest extends AdsRequest {
  user: AdsUserBrief;
  seller_page_id: string;
  seller_instagram_user_id: string;
  seller_whatsapp_identity_id: string;
  wallet_summary: AdsWallet | null;
  can_launch: boolean;
  campaign?: AdsAdminCampaign | null;
  meta_status?: AdsMetaConfigStatus;
}

export interface AdsWallet {
  id: string;
  balance: string;
  reserved_balance: string;
  available_balance: string;
  total_assets: string;
  total_deposited: string;
  total_spent: string;
  total_fees: string;
  total_refunded: string;
  currency: string;
  last_topup_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdsAdminWallet extends AdsWallet {
  user: AdsUserBrief;
}

export interface AdsBudget {
  id: string;
  allocated_amount: string;
  spent_amount: string;
  released_amount: string;
  remaining_amount: string;
  daily_limit: string | null;
  currency: string;
  period_start: string | null;
  period_end: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface AdsAdSet {
  id: string;
  name: string;
  optimization_goal: string;
  billing_event: string;
  destination_type: string;
  lifetime_budget_amount: string;
  currency: string;
  targeting: Record<string, unknown>;
  status: string;
  effective_status: string;
  auto_paused_for_daily_limit: boolean;
  delivery_status: string;
  last_synced_at: string | null;
  created_at: string;
  meta_ad_set_id?: string;
  lifetime_budget_minor?: number;
}

export interface AdsCreative {
  id: string;
  kind: "image" | "video";
  headline: string;
  description: string;
  primary_text: string;
  destination_url: string;
  call_to_action: string;
  status: string;
  created_at: string;
  updated_at: string;
  page_id?: string;
  instagram_user_id?: string;
  whatsapp_identity_id?: string;
  image_hash?: string;
  video_id?: string;
  meta_creative_id?: string;
  last_error?: string;
}

export interface AdsAd {
  id: string;
  name: string;
  status: string;
  effective_status: string;
  review_status: string;
  delivery_status: string;
  last_synced_at: string | null;
  created_at: string;
  meta_ad_id?: string;
}

export interface AdsReport {
  date: string;
  impressions: number;
  reach: number;
  clicks: number;
  link_clicks: number;
  spend: string;
  meta_spend: string;
  meta_currency: string;
  fx_rate: string | null;
  fx_base_currency: string;
  fx_quote_currency: string;
  billable_spend: string;
  overage_amount: string;
  currency: string;
  ctr: number;
  cpc: number;
  synced_at: string;
}

export interface AdsSellerCampaign {
  id: string;
  name: string;
  objective: string;
  status: string;
  status_display: string;
  meta_status: string;
  delivery_status: string;
  pause_reason: string;
  start_time: string | null;
  end_time: string | null;
  daily_limit: string | null;
  currency: string;
  meta_currency: string;
  fx_base_currency: string;
  fx_quote_currency: string;
  fx_rate: string | null;
  fx_source: string;
  fx_fetched_at: string | null;
  fx_expires_at: string | null;
  meta_budget_amount: string;
  meta_budget_minor: number;
  budget_total: string;
  spent: string;
  remaining_budget: number;
  impressions: number;
  reach: number;
  clicks: number;
  link_clicks: number;
  ctr: number;
  cpc: number;
  budget: AdsBudget | null;
  ad_set: AdsAdSet | null;
  creative: AdsCreative | null;
  ad: AdsAd | null;
  can_pause: boolean;
  can_resume: boolean;
  last_error: string;
  published_at: string | null;
  completed_at: string | null;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
  request?: {
    id: string;
    name: string;
    headline: string;
    destination_url: string;
  };
  reports?: AdsReport[];
}

export interface AdsAdminCampaign extends Omit<AdsSellerCampaign, "can_pause" | "can_resume"> {
  can_pause?: boolean;
  can_resume?: boolean;
  user: AdsUserBrief;
  request_id: string;
  store: AdsStoreSummary | null;
  meta_account: string | null;
  meta_campaign_id: string;
  daily_limit_override_date: string | null;
  publish_attempts: number;
  report_count: number;
  can_retry_publish: boolean;
  transactions?: AdsAdminTransaction[];
  integration_logs?: AdsMetaLog[];
  audit_logs?: AdsAuditLog[];
  invoices?: AdsAdminInvoice[];
}

export interface AdsTransaction {
  id: string;
  kind: string;
  kind_display: string;
  amount: string;
  balance_after: string;
  reserved_after: string;
  currency: string;
  status: string;
  status_display: string;
  description: string;
  reference: string;
  request: string | null;
  campaign: string | null;
  created_at: string;
}

export interface AdsAdminTransaction extends AdsTransaction {
  user: AdsUserBrief;
  wallet: string;
  budget: string | null;
  idempotency_key: string | null;
  metadata: Record<string, unknown>;
}

export interface AdsInvoice {
  id: string;
  number: string;
  kind: string;
  kind_display: string;
  amount: string;
  currency: string;
  status: string;
  status_display: string;
  line_items: Array<Record<string, unknown>>;
  request: string | null;
  campaign: string | null;
  issued_at: string;
}

export interface AdsAdminInvoice extends AdsInvoice {
  user: AdsUserBrief;
  wallet: string;
  transaction: string | null;
  metadata: Record<string, unknown>;
}

export interface AdsTopUp {
  id: string;
  amount: string;
  currency: string;
  status: string;
  status_display: string;
  phone_masked: string;
  error_message: string;
  created_at: string;
  settled_at: string | null;
}

export interface AdsAdminTopUp extends AdsTopUp {
  user: { id: string; email: string; full_name: string };
  wallet_id: string;
}

export interface AdsTopUpSummary {
  topup_id: string;
  amount: number;
  currency: string;
  status: string;
  settled: boolean;
  successful: boolean;
  transaction_id: string | null;
  phone_masked: string;
  message: string;
  error: string | null;
  unavailable: boolean;
  reused: boolean;
  created_at: string;
  settled_at: string | null;
}

export interface AdsQuote {
  ad_budget: number;
  service_fee_percent: number;
  service_fee_amount: number;
  total_cost: number;
  currency: string;
}

export interface AdsPricing {
  currency: string;
  service_fee_percent: number;
  min_budget: number;
  max_budget: number;
  min_topup: number;
  min_duration_days: number;
  max_duration_days: number;
  default_country: string;
  refunds_enabled: boolean;
}

export interface AdsSellerOverview extends AdsPricing {
  placements: AdsPlacement[];
  default_placements: string[];
  meta: AdsSellerMetaStatus;
  wallet: AdsWallet;
}

export interface AdsPlacementsResponse {
  placements: AdsPlacement[];
  default_placements: string[];
  meta: AdsSellerMetaStatus;
}

export interface AdsDestinationsResponse {
  stores: AdsDestinationStore[];
}

export interface AdsWalletResponse {
  wallet: AdsWallet;
  recent_transactions: AdsTransaction[];
  recent_topups: AdsTopUp[];
}

export interface AdsWalletOverview extends AdsWalletResponse, AdsPricing {}

export interface AdsRequestCreatePayload {
  name?: string;
  destination_type: "product" | "storefront" | "external_url";
  store_id?: string | null;
  product_id?: string | null;
  destination_url?: string;
  media_id: string;
  headline: string;
  description?: string;
  primary_text?: string;
  call_to_action: string;
  country_codes: string[];
  age_min: number;
  age_max: number;
  gender: "all" | "men" | "women";
  placements: string[];
  duration_days: number;
  start_at?: string | null;
  daily_limit?: string | null;
  ad_budget: string;
  rights_confirmed: boolean;
  policy_confirmed: boolean;
  identity_mode: "koraa_managed" | "seller_owned";
  seller_page_id?: string;
  seller_instagram_user_id?: string;
  seller_whatsapp_identity_id?: string;
  seller_note?: string;
  idempotency_key?: string;
}

export interface AdsRequestUpdatePayload {
  name?: string;
  headline?: string;
  description?: string;
  primary_text?: string;
  call_to_action?: string;
  country_codes?: string[];
  age_min?: number;
  age_max?: number;
  gender?: "all" | "men" | "women";
  placements?: string[];
  duration_days?: number;
  start_at?: string | null;
  daily_limit?: string | null;
  ad_budget?: string;
  destination_url?: string;
  identity_mode?: "koraa_managed" | "seller_owned";
  seller_page_id?: string;
  seller_instagram_user_id?: string;
  seller_whatsapp_identity_id?: string;
  seller_note?: string;
  admin_note?: string;
}

export interface AdsFxRate {
  id: string;
  base_currency: string;
  quote_currency: string;
  rate: string;
  source: string;
  fetched_at: string;
  expires_at: string;
  is_active: boolean;
  is_expired: boolean;
  is_valid: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdsFxRateCreatePayload {
  base_currency: string;
  quote_currency: string;
  rate: string;
  source?: string;
  expires_at: string;
  fetched_at?: string;
}

export interface AdsFxRatesResponse {
  rates: AdsFxRate[];
  wallet_currency: string;
}

export interface AdsMetaAdAccount {
  id: string;
  configuration: string;
  ad_account_id: string;
  name: string;
  currency: string;
  timezone: string;
  account_status: string;
  is_active: boolean;
  is_default: boolean;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdsMetaConfiguration {
  id: string;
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
  is_active: boolean;
  is_token_valid: boolean;
  has_access_token: boolean;
  has_app_secret: boolean;
  token_ready: boolean;
  token_expires_at: string | null;
  last_checked_at: string | null;
  last_error: string;
  resolved_page_id: string;
  resolved_instagram_user_id: string;
  resolved_whatsapp_identity_id: string;
  resolved_whatsapp_phone_number: string;
  effective_status: AdsMetaConfigStatus;
  created_at: string;
  updated_at: string;
}

export interface AdsMetaConfigUpdate {
  name?: string;
  business_id?: string;
  business_name?: string;
  app_id?: string;
  access_token?: string;
  app_secret?: string;
  token_expires_at?: string | null;
  graph_api_version?: string;
  default_page_id?: string;
  default_page_name?: string;
  default_instagram_user_id?: string;
  default_instagram_username?: string;
  default_whatsapp_identity_id?: string;
  default_whatsapp_phone_number?: string;
  is_active?: boolean;
}

export interface AdsMetaLog {
  id: number;
  configuration: string | null;
  ad_account: string | null;
  campaign: string | null;
  action: string;
  method: string;
  endpoint: string;
  status_code: number | null;
  ok: boolean;
  error_code: string;
  error_subcode: string;
  error_message: string;
  duration_ms: number;
  created_at: string;
}

export interface AdsAuditLog {
  id: number;
  actor: string | null;
  actor_email: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  summary: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AdsAdminOverview {
  requests: {
    pending_review: number;
    changes_requested: number;
    approved: number;
    launched: number;
    rejected: number;
    cancelled: number;
    total: number;
  };
  campaigns: {
    live: number;
    paused: number;
    publishing: number;
    failed: number;
    completed: number;
    stopped: number;
    total: number;
  };
  finance: {
    wallet_balance: string;
    reserved: string;
    total_deposited: string;
    total_spent: string;
    service_fee_revenue: string;
    total_refunded: string;
  };
  topups: Record<string, { count: number; amount: string }>;
  meta: {
    configuration: AdsMetaConfiguration | null;
    status: AdsMetaConfigStatus | null;
    configured_accounts: AdsMetaAdAccount[];
    recent_logs: AdsMetaLog[];
  };
}

export interface AdsAdminMetaResponse {
  configuration: AdsMetaConfiguration | null;
  configuration_exists: boolean;
  environment: {
    has_access_token: boolean;
    has_app_secret: boolean;
    page_id_set: boolean;
    instagram_user_id_set: boolean;
    whatsapp_identity_set: boolean;
    graph_api_version: string;
  };
  meta: {
    status: AdsMetaConfigStatus;
    accounts: Array<{
      id: string;
      ad_account_id: string;
      name: string;
      currency: string;
      timezone: string;
      account_status: string;
      is_default: boolean;
      is_active: boolean;
      last_synced_at: string | null;
    }>;
  };
  status: AdsMetaConfigStatus | null;
  wallet_currency: string;
  accounts: AdsMetaAdAccount[];
  fx_rates: AdsFxRate[];
  placements: AdsPlacement[];
  integration_logs: AdsMetaLog[];
}

export interface AdsAdminFinance {
  wallets: {
    total_balance: string;
    total_reserved: string;
    total_deposited: string;
    total_spent: string;
    total_fees: string;
    total_refunded: string;
  };
  topups: Array<{ status: string; count: number; amount: string }>;
  pending_topups: { count: number; amount: string };
  budgets: Array<{
    status: string;
    count: number;
    allocated: string;
    spent: string;
    released: string;
  }>;
  transactions: Array<{ kind: string; count: number; amount: string }>;
  currency: string;
  refunds_enabled: boolean;
}

export interface AdsAdminReports {
  summary: {
    impressions: number;
    reach_sum: number;
    clicks: number;
    link_clicks: number;
    spend: string;
    billable_spend: string;
    overage_amount: string;
    ctr: number;
    cpc: number;
  };
  daily: Array<{
    date: string;
    impressions: number;
    clicks: number;
    spend: string;
    billable_spend: string;
  }>;
  campaigns: Array<{
    campaign_id: string;
    campaign_name: string;
    user_email: string;
    impressions: number;
    clicks: number;
    spend: string;
    billable_spend: string;
    overage_amount: string;
  }>;
}

export interface AdsHealthResult {
  ok: boolean;
  status: string;
  error?: string;
  code?: string;
}

export interface AdsMetaValidateResponse {
  result: AdsHealthResult;
  configuration: AdsMetaConfiguration | null;
}

export interface AdsMetaSyncResponse {
  result: { created: number; updated: number; total: number };
  accounts: AdsMetaAdAccount[];
}

export interface AdsRefundResponse {
  refund: {
    transaction_id?: string;
    status?: string;
    amount?: number;
    message?: string;
    reused?: boolean;
    unresolved?: boolean;
    [key: string]: unknown;
  };
  wallet: AdsWallet;
}
