import axios from "axios";
import type { ServiceFormField, StorefrontLayout } from "@/types/storefront";

import { API_BASE_URL } from "./apiUrl";

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { "Content-Type": "application/json" },
});

// Attach access token and handle FormData Content-Type
api.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("koraa_access");
    if (token) config.headers.Authorization = `Bearer ${token}`;
  }
  
  // Let Axios auto-set multipart/form-data with boundary
  if (config.data instanceof FormData) {
    delete config.headers["Content-Type"];
  }
  
  return config;
});

// Auto-refresh on 401
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && !original._retry) {
      original._retry = true;
      const refreshToken = localStorage.getItem("koraa_refresh");
      if (!refreshToken) {
        window.location.href = "/auth/login";
        return Promise.reject(error);
      }
      try {
        const { data } = await axios.post(`${API_BASE_URL}/auth/token/refresh/`, {
          refresh: refreshToken,
        });
        localStorage.setItem("koraa_access", data.access);
        // The backend rotates refresh tokens and blacklists the old one after
        // use (ROTATE_REFRESH_TOKENS + BLACKLIST_AFTER_ROTATION), so keeping
        // the token we just spent meant the *second* refresh always failed and
        // logged the user out mid-session.
        if (data.refresh) localStorage.setItem("koraa_refresh", data.refresh);
        original.headers.Authorization = `Bearer ${data.access}`;
        return api(original);
      } catch {
        localStorage.removeItem("koraa_access");
        localStorage.removeItem("koraa_refresh");
        window.location.href = "/auth/login";
      }
    }
    return Promise.reject(error);
  }
);

// ─── Auth ─────────────────────────────────────────────────────────────────

export const authApi = {
  register: (data: RegisterData) => api.post("/auth/register/", data),
  login: (data: LoginData) => api.post("/auth/login/", data),
  socialLogin: (data: { provider: string; id_token: string; full_name?: string; referral_code?: string }) => api.post("/auth/social/", data),
  logout: (refresh: string) => api.post("/auth/logout/", { refresh }),
  me: () => api.get("/auth/me/"),
  updateMe: (data: Partial<UserProfile> | FormData) => api.patch("/auth/me/", data),
  verifyEmail: (email: string, otp: string) =>
    api.post("/auth/verify-email/confirm/", { email, otp }),
  requestOTP: (email: string) =>
    api.post("/auth/verify-email/request/", { email }),
  requestPasswordReset: (email: string) =>
    api.post("/auth/password-reset/request/", { email }),
  confirmPasswordReset: (token: string, password: string, password_confirm: string) =>
    api.post("/auth/password-reset/confirm/", { token, password, password_confirm }),
  changePassword: (data: any) => api.post("/auth/change-password/", data),
  getReferrals: () => api.get("/auth/referrals/"),
};

// ─── Merchants ────────────────────────────────────────────────────────────

export const merchantApi = {
  onboard: (data: MerchantOnboardData) => api.post("/merchants/onboard/", data),
  getProfile: () => api.get("/merchants/me/"),
  updateProfile: (data: Partial<MerchantProfile> | FormData) => api.patch("/merchants/me/", data),
  getStats: () => api.get("/merchants/stats/"),
  uploadIdentity: (data: FormData) => api.patch("/merchants/identity/", data),
  getIdentity: () => api.get("/merchants/identity/"),
  startVerification: (payload?: FormData | { verification_mode?: string }) =>
    api.post<{
      success?: boolean;
      verification_id?: string;
      verification_url?: string;
      status: string;
      verification_status: string;
      message?: string;
      current_step?: number;
      total_steps?: number;
    }>("/merchants/identity/verify/", payload ?? {}),
  /** Send a 6-digit OTP via Camoo SMS to the given E.164 number. */
  sendPhoneOTP: (phone: string) =>
    api.post<{ message: string }>("/merchants/phone/send-otp/", { phone }),
  /** Confirm the OTP. On success sets MerchantIdentity.phone_verified = true. */
  verifyPhoneOTP: (phone: string, otp: string) =>
    api.post<{ message: string }>("/merchants/phone/verify-otp/", { phone, otp }),
  payouts: {
    list: () => api.get("/merchants/payouts/"),
    add: (data: { provider: string; name: string; phone: string }) => api.post("/merchants/payouts/", data),
    update: (id: string, data: { provider?: string; name?: string; phone?: string }) => api.patch(`/merchants/payouts/${id}/`, data),
    remove: (id: string) => api.delete(`/merchants/payouts/${id}/`),
  }
};

export const teamApi = {
  list: () => api.get("/merchants/team/"),
  /** Share one store. The backend requires a store — access is per store, not per account. */
  invite: (email: string, role: string, storeId: string) =>
    api.post("/merchants/team/", { email, role, store_id: storeId }),
  remove: (id: string) => api.delete(`/merchants/team/${id}/`),
};

export const notificationsApi = {
  list: () => api.get("/notifications/"),
  markAllRead: () => api.post("/notifications/mark-all-read/"),
  markOneRead: (id: string) => api.patch(`/notifications/${id}/read/`),
  respond: (id: string, action: "accept" | "reject") =>
    api.post(`/notifications/${id}/respond/`, { action }),
};

// ─── Stores ───────────────────────────────────────────────────────────────

export const storeApi = {
  list: () => api.get("/stores/"),
  create: (data: StoreCreateData) => api.post("/stores/", data),
  get: (id: string) => api.get(`/stores/${id}/`),
  update: (id: string, data: Partial<StoreUpdateData>) => api.patch(`/stores/${id}/`, data),
  delete: (id: string) => api.delete(`/stores/${id}/`),
  publish: (id: string) => api.post(`/stores/${id}/publish/`),
  unpublish: (id: string) => api.post(`/stores/${id}/unpublish/`),
  checkSlug: (slug: string) => api.get(`/stores/check-slug/?slug=${slug}`),
  /** Run this store's SEO audit. Computed on request — nothing is stored. */
  seoAudit: (id: string) => api.get<SeoReport>(`/stores/${id}/seo/`),
  /**
   * Site settings: availability, languages, privacy, crawlers, images and the
   * rest. Returns the panel declarations as well as the values, so the settings
   * screen is rendered from the backend schema rather than a second copy of it
   * written in TypeScript.
   */
  siteSettings: (id: string) =>
    api.get<SiteSettingsResponse>(`/stores/${id}/site-settings/`),
  /** Partial by key — send only what changed. */
  updateSiteSettings: (id: string, settings: Record<string, unknown>) =>
    api.patch<SiteSettingsResponse>(`/stores/${id}/site-settings/`, { settings }),
  aiChat: (message: string, history: any[]) => api.post("/stores/ai-chat/", { message, history }),
  // Discount codes
  listDiscounts: (storeId: string) => api.get<DiscountCode[]>(`/stores/${storeId}/discounts/`),
  createDiscount: (storeId: string, data: DiscountCodeCreate) =>
    api.post<DiscountCode>(`/stores/${storeId}/discounts/`, data),
  getDiscount: (storeId: string, discountId: string) =>
    api.get<DiscountCode>(`/stores/${storeId}/discounts/${discountId}/`),
  updateDiscount: (storeId: string, discountId: string, data: Partial<DiscountCodeCreate>) =>
    api.patch<DiscountCode>(`/stores/${storeId}/discounts/${discountId}/`, data),
  deleteDiscount: (storeId: string, discountId: string) =>
    api.delete(`/stores/${storeId}/discounts/${discountId}/`),
};

// ─── Products ─────────────────────────────────────────────────────────────

export const productApi = {
  list: (storeId: string, params?: Record<string, string>) =>
    api.get(`/stores/${storeId}/products/`, { params }),
  create: (storeId: string, data: ProductCreateData) =>
    api.post(`/stores/${storeId}/products/`, data),
  get: (storeId: string, productId: string) =>
    api.get(`/stores/${storeId}/products/${productId}/`),
  update: (storeId: string, productId: string, data: Partial<ProductCreateData>) =>
    api.patch(`/stores/${storeId}/products/${productId}/`, data),
  delete: (storeId: string, productId: string) =>
    api.delete(`/stores/${storeId}/products/${productId}/`),
  uploadImage: (storeId: string, productId: string, file: File, removeBg = true) => {
    const fd = new FormData();
    fd.append("image", file);
    return api.post(
      `/stores/${storeId}/products/${productId}/images/upload/?remove_bg=${removeBg ? 1 : 0}`,
      fd,
      { headers: { "Content-Type": "multipart/form-data" } }
    );
  },
  deleteImage: (storeId: string, productId: string, imageId: string) =>
    api.delete(`/stores/${storeId}/products/${productId}/images/${imageId}/`),
  // ── Digital delivery ───────────────────────────────────────────────────
  //
  // The bytes are never handed back: `file` is write-only on the backend, so
  // these calls return a name, a size and an id, and a buyer reaches the file
  // through a download token instead. Uploading the first file to a `simple`
  // product promotes it to `digital` server-side — a product with files and no
  // delivery would take money and send nothing.
  listFiles: (storeId: string, productId: string) =>
    api.get<ProductFile[]>(`/stores/${storeId}/products/${productId}/files/`),
  uploadFile: (storeId: string, productId: string, file: File, label = "") => {
    const fd = new FormData();
    fd.append("file", file);
    if (label) fd.append("label", label);
    return api.post<ProductFile>(
      `/stores/${storeId}/products/${productId}/files/`,
      fd,
      { headers: { "Content-Type": "multipart/form-data" } },
    );
  },
  updateFile: (
    storeId: string,
    productId: string,
    fileId: string,
    data: { label?: string; sort_order?: number },
  ) => api.patch<ProductFile>(`/stores/${storeId}/products/${productId}/files/${fileId}/`, data),
  deleteFile: (storeId: string, productId: string, fileId: string) =>
    api.delete(`/stores/${storeId}/products/${productId}/files/${fileId}/`),
  aiSuggest: (storeId: string, file: File) => {
    const fd = new FormData();
    fd.append("image", file);
    return api.post(
      `/stores/${storeId}/products/ai-suggest/`,
      fd,
      { headers: { "Content-Type": "multipart/form-data" } }
    );
  },
  /**
   * The catalogue as a CSV, in the column order `importCsv` accepts — so the
   * file that comes out is the file that can go back in. `template: true`
   * returns a one-row example instead, for a shop with nothing in it yet.
   */
  exportCsv: (storeId: string, template = false) =>
    api.get<Blob>(`/stores/${storeId}/products/export/`, {
      params: template ? { template: 1 } : undefined,
      responseType: "blob",
    }),
  /**
   * Import a CSV. Call it once with `commit: false` to see what would happen,
   * then again with `commit: true` to apply it — the backend writes nothing on
   * the first call.
   */
  importCsv: (storeId: string, file: File, commit: boolean) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("commit", commit ? "true" : "false");
    return api.post<ImportReport>(`/stores/${storeId}/products/import/`, fd, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
};

// ─── Categories ───────────────────────────────────────────────────────────

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  image: string | null;
  parent: string | null;
  children: Category[];
  sort_order: number;
  is_visible: boolean;
  created_at: string;
  updated_at: string;
}

export const categoryApi = {
  list: (storeId: string) => api.get<Category[]>(`/stores/${storeId}/categories/`),
  get: (storeId: string, id: string) => api.get<Category>(`/stores/${storeId}/categories/${id}/`),
  create: (storeId: string, data: Partial<Category>) =>
    api.post<Category>(`/stores/${storeId}/categories/`, data),
  update: (storeId: string, id: string, data: Partial<Category>) =>
    api.patch<Category>(`/stores/${storeId}/categories/${id}/`, data),
  delete: (storeId: string, id: string) =>
    api.delete(`/stores/${storeId}/categories/${id}/`),
};


// ─── Orders ───────────────────────────────────────────────────────────────
//
// Not nested under a store, unlike products: the endpoint returns orders from
// every shop the merchant can reach, with `store` as a filter, because a
// merchant with three shops wants one order book rather than three.

export const orderApi = {
  list: (params?: OrderListParams) => api.get<Paginated<MerchantOrder>>("/orders/", { params }),
  get: (id: string) => api.get<MerchantOrder>(`/orders/${id}/`),
  /** Re-send the shopper their invoice. The paid callback already sent one. */
  resendInvoice: (id: string) => api.post<{ sent: boolean; to: string }>(`/orders/${id}/invoice/`),
  /**
   * The same list, as a CSV. `responseType: "blob"` matters — without it Axios
   * parses the body as text and a file saved from it is subtly wrong.
   */
  exportCsv: (params?: OrderListParams) =>
    api.get<Blob>("/orders/export/", { params, responseType: "blob" }),
  /**
   * Re-send the download links for a paid order's digital products.
   *
   * Needed more often than a re-sent invoice: a lost download email is a lost
   * purchase, because the buyer has no account to sign into and find it again.
   * It emails the existing links rather than minting new ones, so someone who
   * has used up their downloads is not quietly given more.
   */
  resendDownloads: (id: string) =>
    api.post<{ sent: boolean; to: string }>(`/orders/${id}/downloads/`),
};

// ─── Customers ────────────────────────────────────────────────────────────
//
// The merchant's customer book. Shop-scoped on the server through the same
// accessible_stores helper as orders and products; one list with a `store`
// filter rather than a nested endpoint.

export const customerApi = {
  list: (params?: CustomerListParams) =>
    api.get<Paginated<MerchantCustomer>>("/customers/", { params }),
  get: (id: string) => api.get<MerchantCustomerDetail>(`/customers/${id}/`),
};


// ─── Analytics ────────────────────────────────────────────────────────────
//
// Three endpoints for three tabs rather than one for all three, so switching
// back to a tab you have already opened is instant instead of recomputing every
// report. `store` omitted means every shop the account can reach.

export const analyticsApi = {
  traffic: (params?: AnalyticsParams) =>
    api.get<TrafficReport>("/analytics/traffic/", { params }),
  engagement: (params?: AnalyticsParams) =>
    api.get<EngagementReport>("/analytics/engagement/", { params }),
  sales: (params?: AnalyticsParams) => api.get<SalesReport>("/analytics/sales/", { params }),
};

export const storefrontApi = {
  getConfig: (storeId: string) => api.get(`/storefront/config/?store_id=${storeId}`),
  updateConfig: (storeId: string, data: Partial<StorefrontConfig>) => api.patch(`/storefront/config/?store_id=${storeId}`, data),
  getSections: (storeId: string) => api.get(`/storefront/sections/?store_id=${storeId}`),
  createSection: (storeId: string, data: Partial<StorefrontSection>) => api.post(`/storefront/sections/?store_id=${storeId}`, data),
  updateSection: (storeId: string, id: string, data: Partial<StorefrontSection>) => api.patch(`/storefront/sections/${id}/?store_id=${storeId}`, data),
  deleteSection: (storeId: string, id: string) => api.delete(`/storefront/sections/${id}/?store_id=${storeId}`),
  reorderSections: (storeId: string, sections: Array<{ id: string; order: number }>) =>
    api.post(`/storefront/sections/reorder/?store_id=${storeId}`, { sections }),
  publish: (storeId: string) => api.post(`/storefront/publish/?store_id=${storeId}`),
  uploadSectionImage: (storeId: string, sectionId: string, file: File, slideIndex?: number) => {
    const fd = new FormData();
    fd.append("image", file);
    if (typeof slideIndex === "number") fd.append("slide_index", String(slideIndex));
    return api.post(`/storefront/sections/${sectionId}/upload-image/?store_id=${storeId}`, fd, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
  uploadStoreAssets: (
    storeId: string,
    assets: { logo?: File; favicon?: File; social_image?: File },
  ) => {
    const fd = new FormData();
    if (assets.logo) fd.append("logo", assets.logo);
    if (assets.favicon) fd.append("favicon", assets.favicon);
    if (assets.social_image) fd.append("social_image", assets.social_image);
    return api.post<{ logo: string | null; favicon: string | null; social_image: string | null }>(
      `/storefront/store-assets/?store_id=${storeId}`,
      fd,
      { headers: { "Content-Type": "multipart/form-data" } },
    );
  },
  // ── Enquiry form (service businesses) ──────────────────────────────────
  //
  // GET creates the row on first read, so the builder never has to do a POST
  // for the first save and a PATCH for every one after it. `field_types` rides
  // along on the response — the palette of field types comes from the backend
  // so adding one is a backend-only change.
  getServiceForm: (storeId: string) =>
    api.get<ServiceFormConfig>(`/storefront/service-form/?store_id=${storeId}`),
  updateServiceForm: (storeId: string, data: Partial<ServiceFormConfig>) =>
    api.patch<ServiceFormConfig>(`/storefront/service-form/?store_id=${storeId}`, data),
  listEnquiries: (storeId: string, params?: { page?: number }) =>
    api.get<Paginated<FormSubmission>>(`/storefront/enquiries/?store_id=${storeId}`, { params }),
  markEnquiryRead: (storeId: string, id: string, isRead: boolean) =>
    api.patch<FormSubmission>(`/storefront/enquiries/${id}/?store_id=${storeId}`, {
      is_read: isRead,
    }),
  deleteEnquiry: (storeId: string, id: string) =>
    api.delete(`/storefront/enquiries/${id}/?store_id=${storeId}`),
};

// ─── Blueprint (guided storefront setup) ──────────────────────────────────

export const blueprintApi = {
  /** Every option the wizard can offer, plus defaults for this merchant. */
  getCatalogue: (storeId: string) =>
    api.get<BlueprintCatalogue>(`/storefront/blueprint/?store_id=${storeId}`),
  apply: (storeId: string, answers: BlueprintAnswers) =>
    api.post(`/storefront/blueprint/apply/?store_id=${storeId}`, answers),
};

// ─── Public Storefront (no auth) ──────────────────────────────────────────

/**
 * Base URL for fetches that run in the Next.js server, not the browser.
 *
 * In production the browser must use the public API origin, but the server
 * sits on the same private network as the backend — going out through the
 * public hostname would hairpin through nginx and TLS for nothing, and fails
 * outright when the public DNS name is not resolvable from inside the network.
 * INTERNAL_API_URL (e.g. http://backend:8000/api/v1) is server-only: it is not
 * declared in next.config.ts's `env`, so it is never inlined into the client
 * bundle and stays a runtime lookup on the server.
 */
function serverApiBase(): string {
  return (
    process.env.INTERNAL_API_URL ||
    process.env.KORAA_PUBLIC_API_URL ||
    "http://localhost:8000/api/v1"
  );
}

/**
 * The origin the *browser* must prefix onto an API path.
 *
 * Needed where the backend hands back a path rather than a whole URL. The
 * download endpoints do, because the token in the path is the credential and
 * assembling that path a second time in TypeScript would be a second place to
 * get it wrong. A relative `KORAA_PUBLIC_API_URL` means the API is served from
 * the page's own origin, so an empty prefix is already right.
 *
 * Deliberately not `serverApiBase()`: this value ends up in an `href` a person
 * clicks, and `INTERNAL_API_URL` is only resolvable from inside the network.
 */
export function apiOrigin(): string {
  try {
    return new URL(API_BASE_URL).origin;
  } catch {
    return "";
  }
}

/**
 * The shop's robots.txt, as the backend writes it.
 *
 * Proxied rather than assembled here: the Crawlers panel's rules, the
 * published/private override and the merchant's own extra lines all live in
 * `apps/storefront/views._robots_txt`, and a second copy of that logic in
 * TypeScript would be a second thing to keep in step.
 *
 * `null` when the shop cannot be resolved, so the route can answer with a
 * blanket Disallow rather than an empty file that reads as "crawl everything".
 */
export async function getStorefrontRobots(slug: string): Promise<string | null> {
  try {
    const res = await fetch(`${serverApiBase()}/public/storefront/${encodeURIComponent(slug)}/robots.txt`, {
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;
    return res.text();
  } catch {
    return null;
  }
}

export async function getStorefrontByDomain(domain: string) {
  try {
    const API = serverApiBase();
    const res = await fetch(`${API}/public/storefront/by-domain/?domain=${encodeURIComponent(domain)}`, {
      next: { revalidate: 60 },
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export async function getStorefrontPreview(storeId: string, accessToken: string) {
  try {
    const API = serverApiBase();
    const res = await fetch(`${API}/public/storefront/preview/${storeId}/`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      cache: "no-store", // Never cache preview
    });
    
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

// Separate unauthenticated instance for public storefront APIs
// This avoids the JWT interceptor triggering redirects on public endpoints
const publicApi = axios.create({
  baseURL: API_BASE_URL,
  headers: { "Content-Type": "application/json" },
});

export const publicStorefrontApi = {
  getShowcase: () => publicApi.get<ShowcaseStore[]>("/public/storefront/showcase/"),
  getStorefront: (domain: string) => publicApi.get(`/public/storefront/by-domain/?domain=${domain}`),
  /**
   * Price a cart, hold the stock and record the order. **Charges nothing.**
   *
   * The response's `total_amount` is the authoritative figure — priced from the
   * default variant's `effective_price`, where the cart in the browser sums
   * `base_price`. Show it before calling `chargeOrder`; when the charge lived in
   * this same request, a disagreement between the two could only ever surface
   * after the shopper's money had gone.
   */
  checkout: (domain: string, data: CheckoutData) =>
    publicApi.post<CreatedOrder>(`/public/storefront/${domain}/orders/`, data),
  /**
   * Charge a mobile money number for an order that already exists.
   *
   * Three outcomes, and the third is the one that needs care:
   *
   * - **201** — accepted. Poll `getOrderStatus` while the shopper approves the
   *   prompt on their handset.
   * - **4xx/503** — refused, or a charge is already in flight. Nothing new was
   *   charged. A 400 is usually a mistyped number and is retryable against this
   *   same order.
   * - **202 with `charge_accepted: false`** — Fapshi never answered, so the
   *   charge **may or may not exist**. Do not present it as a failure and do not
   *   resend it; resending is the one way to take the money twice.
   */
  chargeOrder: (orderId: string, data: ChargeRequest) =>
    publicApi.post<ChargedOrder>(`/public/storefront/orders/${orderId}/pay/`, data),
  /**
   * Where a payment has got to. Safe to poll; the backend paces its own calls to
   * Fapshi, which allows only six a minute per transaction.
   *
   * Branch on `settled`, not on `payment_status === "paid"` — a *failed* payment
   * is also settled and also final, and polling until "paid" would keep polling
   * a dead payment until the timeout.
   */
  getOrderStatus: (orderId: string) =>
    publicApi.get<OrderStatus>(`/public/storefront/orders/${orderId}/status/`),
  /**
   * Send an enquiry from a storefront's form.
   *
   * A 400 carries `{ errors: { field_key: "message" } }` keyed by the merchant's
   * own field names, so the form can show each message under the input it
   * belongs to instead of one banner at the top.
   */
  submitEnquiry: (slug: string, answers: Record<string, unknown>) =>
    publicApi.post<EnquiryResult>(`/public/storefront/${slug}/enquiries/`, { answers }),
  /**
   * What a download link resolves to. Unauthenticated: the token in the URL is
   * the credential.
   */
  getDownload: (token: string) =>
    publicApi.get<DownloadManifest>(`/public/download/${token}/`),
};

// ─── Shopper account ──────────────────────────────────────────────────────
//
// A shopper account belongs to one storefront, not to the merchant dashboard.
// Its tokens live under their own storage keys and its axios instance has its
// own refresh handler: reusing the merchant `api` client here would attach a
// merchant token, redirect to the merchant login on 401, and mix the two
// sessions on the same origin. The keys are deliberately not `koraa_access`.
//
// Every storefront lives on its own hostname (subdomain or custom domain), so
// browser storage is already scoped per shop. The backend still scopes every
// account query by store as well; this is a convenience, not the boundary.

const SHOPPER_ACCESS_KEY = "koraa_shopper_access";
const SHOPPER_REFRESH_KEY = "koraa_shopper_refresh";

export const shopperTokens = {
  access(): string | null {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(SHOPPER_ACCESS_KEY);
  },
  refresh(): string | null {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(SHOPPER_REFRESH_KEY);
  },
  set(tokens: { access: string; refresh?: string }): void {
    if (typeof window === "undefined") return;
    localStorage.setItem(SHOPPER_ACCESS_KEY, tokens.access);
    if (tokens.refresh) localStorage.setItem(SHOPPER_REFRESH_KEY, tokens.refresh);
  },
  clear(): void {
    if (typeof window === "undefined") return;
    localStorage.removeItem(SHOPPER_ACCESS_KEY);
    localStorage.removeItem(SHOPPER_REFRESH_KEY);
  },
  hasSession(): boolean {
    return Boolean(this.access());
  },
};

const shopperApi = axios.create({
  baseURL: API_BASE_URL,
  headers: { "Content-Type": "application/json" },
});

shopperApi.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    const token = localStorage.getItem(SHOPPER_ACCESS_KEY);
    if (token) config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let shopperRefreshPromise: Promise<string> | null = null;

async function refreshShopperAccess(): Promise<string> {
  if (shopperRefreshPromise) return shopperRefreshPromise;
  shopperRefreshPromise = (async () => {
    if (typeof window === "undefined") {
      throw new Error("Shopper refresh is browser-only");
    }
    const refresh = localStorage.getItem(SHOPPER_REFRESH_KEY);
    if (!refresh) throw new Error("No shopper refresh token");
    const { data } = await axios.post(`${API_BASE_URL}/auth/token/refresh/`, {
      refresh,
    });
    localStorage.setItem(SHOPPER_ACCESS_KEY, data.access);
    // The backend rotates and blacklists refresh tokens on use, so persist the
    // new refresh token or the second refresh in a session would fail.
    if (data.refresh) localStorage.setItem(SHOPPER_REFRESH_KEY, data.refresh);
    return data.access as string;
  })().finally(() => {
    shopperRefreshPromise = null;
  });
  return shopperRefreshPromise;
}

shopperApi.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && !original._retry) {
      original._retry = true;
      if (!shopperTokens.refresh()) {
        shopperTokens.clear();
        return Promise.reject(error);
      }
      try {
        const access = await refreshShopperAccess();
        original.headers.Authorization = `Bearer ${access}`;
        return shopperApi(original);
      } catch {
        shopperTokens.clear();
      }
    }
    return Promise.reject(error);
  },
);

/**
 * Shopper account endpoints.
 *
 * ``register`` and ``login`` use the unauthenticated client: a stale token in
 * storage must not leak into a sign-in request. Everything else uses the
 * shopper client, and ``checkout`` is the same order-creation endpoint the
 * guest uses, sent with the shopper token so the backend can attach the order
 * to the signed-in account when the emails match.
 */
export const shopperAccountApi = {
  register: (domain: string, data: ShopperRegisterData) =>
    publicApi.post<ShopperAuthResponse>(
      `/public/storefront/${domain}/account/register/`,
      data,
    ),
  login: (domain: string, data: LoginData) =>
    publicApi.post<ShopperAuthResponse>(
      `/public/storefront/${domain}/account/login/`,
      data,
    ),
  me: (domain: string) =>
    shopperApi.get<ShopperAccount>(`/public/storefront/${domain}/account/me/`),
  orders: (domain: string, params?: { page?: number }) =>
    shopperApi.get<Paginated<ShopperOrder>>(
      `/public/storefront/${domain}/account/orders/`,
      { params },
    ),
  order: (domain: string, id: string) =>
    shopperApi.get<ShopperOrder>(
      `/public/storefront/${domain}/account/orders/${id}/`,
    ),
  checkout: (domain: string, data: CheckoutData) =>
    shopperApi.post<CreatedOrder>(`/public/storefront/${domain}/orders/`, data),
};

// ─── Types ────────────────────────────────────────────────────────────────

export interface RegisterData {
  email: string;
  full_name: string;
  phone?: string;
  password: string;
  password_confirm: string;
  referral_code?: string;
}

export interface LoginData {
  email: string;
  password: string;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  avatar: string | null;
  /** Photo from the identity provider. `avatar` wins when both are set. */
  avatar_url?: string;
  role: "merchant" | "shopper" | "staff" | "admin";
  is_verified: boolean;
  is_staff?: boolean;
  is_superuser?: boolean;
  is_pro?: boolean;
  has_merchant?: boolean;
  merchant_tier?: string;
  merchant_is_verified?: boolean;
  date_joined: string;
  date_of_birth?: string | null;
  gender?: string;
  id_card_number?: string;
  city?: string;
}

export interface MerchantOnboardData {
  business_name: string;
  business_type: string;
  country: string;
  city?: string;
  phone?: string;
}

export interface MerchantProfile {
  id: string;
  business_name: string;
  business_type: string;
  description: string;
  logo: string | null;
  email: string;
  phone: string;
  country: string;
  tier: string;
  is_pro: boolean;
  store_count: number;
}

export interface StoreCreateData {
  name: string;
  tagline?: string;
  currency: string;
  country: string;
  language?: string;
  is_registered?: boolean;
  /** Storefront preset to seed with; defaults to the merchant's business type. */
  business_type?: string;
}

export interface StoreUpdateData {
  name?: string;
  tagline?: string;
  description?: string;
  currency?: string;
  country?: string;
  email?: string;
  phone?: string;
  whatsapp?: string;
  instagram?: string;
  facebook?: string;
  custom_domain?: string;
  seo_title?: string;
  seo_description?: string;
}

export interface Store {
  id: string;
  name: string;
  slug: string;
  tagline: string;
  logo: string | null;
  favicon: string | null;
  status: "draft" | "preview" | "published" | "suspended";
  currency: string;
  storefront_url: string;
  created_at: string;
  /** False when this store was shared with you rather than created by you. */
  is_owner?: boolean;
  /** "owner", or the label the owner picked when inviting you. */
  access_role?: string;
  /** The owner's business name. Empty on your own stores. */
  shared_by?: string;
  /** Marketplace template currently applied to this store. */
  template_applied?: string | null;
  template_applied_name?: string | null;
  template_applied_slug?: string | null;
}

export interface ProductCreateData {
  name: string;
  description?: string;
  product_type: "simple" | "variable" | "digital" | "service";
  base_price: string;
  status?: "draft" | "active";
  category?: string;
  /** Digital only. 0 means unlimited. */
  download_limit?: number;
  /** Digital only. 0 means the link never expires. */
  download_window_days?: number;
  /** Services only: show an enquiry button rather than add-to-cart. */
  accepts_enquiries?: boolean;
}

/**
 * One file behind a digital product.
 *
 * There is no URL on it. The stored path lives under MEDIA_ROOT, which is
 * served publicly, so the backend keeps `file` write-only and buyers fetch the
 * bytes through a download token instead.
 */
export interface ProductFile {
  id: string;
  /** The label, or the uploaded file's own name when no label was given. */
  name: string;
  label: string;
  size_bytes: number;
  sort_order: number;
  created_at: string;
}

// ─── Enquiry form types ───────────────────────────────────────────────────
//
// Mirrors `backend/apps/storefront/models.ServiceForm`. The field-type palette
// is not restated here: it arrives on the response as `field_types`, so the
// builder renders whatever the backend offers.

/** One entry in the builder's palette, straight from `ServiceForm.FIELD_TYPES`. */
export interface ServiceFormFieldType {
  type: string;
  label: string;
  /** True for the types that need a list of choices (select, radio, checkboxes). */
  options?: boolean;
  multiline?: boolean;
}

export interface ServiceFormConfig {
  id: string;
  is_enabled: boolean;
  title: string;
  description: string;
  submit_label: string;
  success_message: string;
  fields: ServiceFormField[];
  /** Where leads are emailed. Empty falls back to the shop's own address. */
  notify_emails: string[];
  send_copy_to_sender: boolean;
  // Read-only.
  field_types?: ServiceFormFieldType[];
  submission_count?: number;
  updated_at?: string;
}

export interface FormSubmissionAnswer {
  key: string;
  label: string;
  value: string;
}

export interface FormSubmission {
  id: string;
  answers: FormSubmissionAnswer[];
  /** The longest answer, trimmed — enough to recognise a lead in a list. */
  summary: string;
  sender_name: string;
  sender_email: string;
  sender_phone: string;
  is_read: boolean;
  /** Null when the notification email could not be sent. */
  emailed_at: string | null;
  created_at: string;
}

export interface EnquiryResult {
  received: boolean;
  /** The merchant's own success message, so the confirmation is in their voice. */
  message: string;
  /** False when the lead was stored but the email did not go out. */
  emailed: boolean;
}

// ─── Digital download types ───────────────────────────────────────────────

export interface DownloadFile {
  id: string;
  name: string;
  size_bytes: number;
  /** Absolute path on the API, already tokenised. Not a media URL. */
  url: string;
}

export interface DownloadManifest {
  /** `ready`, or why not: the page shows the shop's contact details either way. */
  state: "ready" | "expired" | "exhausted";
  product_name: string;
  reference: string;
  purchased_at: string;
  /** Null when the grant is unlimited. */
  downloads_remaining: number | null;
  /** Null when the link never expires. */
  expires_at: string | null;
  store: {
    name: string;
    slug: string;
    url: string;
    email: string;
    phone: string;
    logo: string | null;
    primary_color: string;
  };
  files: DownloadFile[];
}

export interface StorefrontConfig {
  id?: string;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  background_color: string;
  text_color: string;
  font: string;
  heading_font?: string;
  button_style: string;
  product_card_style: string;
  /** Page structure. Absent on storefronts published before layouts existed. */
  layout?: StorefrontLayout;
  navigation: any;
  footer: any;
  announcement_bar: any;
  published_at?: string | null;
}

export interface StorefrontSection {
  id: string;
  type: string;
  order: number;
  enabled: boolean;
  settings: any;
}

// ─── Order types ──────────────────────────────────────────────────────────
/** DRF's PageNumberPagination envelope. */
export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface MerchantOrderItem {
  id: string;
  /** Null once the product has been deleted; the snapshot fields survive it. */
  product: string | null;
  product_name: string;
  quantity: number;
  price: string;
  line_total: string;
}

export interface MerchantOrder {
  id: string;
  /** The eight characters the invoice, the payment message and this list share. */
  reference: string;
  store: string;
  store_name: string;
  store_slug: string;
  currency: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  city: string;
  total_amount: string;
  payment_status: "pending" | "paid" | "failed";
  item_count: number;
  created_at: string;
  // Detail only.
  shipping_address?: string;
  postal_code?: string;
  payment_link?: string;
  fapshi_trans_id?: string;
  items?: MerchantOrderItem[];
  updated_at?: string;
}

export interface OrderListParams {
  store?: string;
  customer?: string;
  payment_status?: string;
  search?: string;
  ordering?: string;
  page?: number;
  created_at__gte?: string;
  created_at__lte?: string;
}

// ─── Customer types ───────────────────────────────────────────────────────

export interface MerchantCustomer {
  id: string;
  store: string;
  store_name: string;
  store_slug: string;
  currency: string;
  email: string;
  full_name: string;
  phone: string;
  city: string;
  /** True once the buyer has a storefront shopper account at this shop. */
  has_account: boolean;
  order_count: number;
  total_spent: string;
  last_order_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MerchantCustomerRecentOrder {
  id: string;
  reference: string;
  total_amount: string;
  currency: string;
  payment_status: PaymentState;
  item_count: number;
  created_at: string;
}

export interface MerchantCustomerDetail extends MerchantCustomer {
  recent_orders: MerchantCustomerRecentOrder[];
}

export interface CustomerListParams {
  store?: string;
  search?: string;
  has_account?: "true" | "false";
  ordering?: string;
  page?: number;
}

// ─── Shopper account types ────────────────────────────────────────────────

export interface ShopperAccount {
  id: string;
  store: string;
  store_name: string;
  currency: string;
  email: string;
  full_name: string;
  phone: string;
  city: string;
  has_account: boolean;
  order_count: number;
  total_spent: string;
  last_order_at: string | null;
  created_at: string;
}

export interface ShopperAuthResponse {
  account: ShopperAccount;
  access: string;
  refresh: string;
}

export interface ShopperRegisterData {
  full_name: string;
  email: string;
  phone?: string;
  city?: string;
  password: string;
  password_confirm: string;
}

export interface ShopperOrderItem {
  id: string;
  product: string | null;
  product_name: string;
  quantity: number;
  price: string;
}

export interface ShopperOrder {
  id: string;
  reference: string;
  store: string;
  currency: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  shipping_address: string;
  city: string;
  postal_code: string;
  notes: string;
  total_amount: string;
  delivery_fee: string;
  discount_code: string;
  discount_amount: string;
  payment_status: PaymentState;
  payment_status_display: string;
  payment_link: string | null;
  settled: boolean;
  paid_at: string | null;
  items: ShopperOrderItem[];
  created_at: string;
  updated_at: string;
}

// ─── Analytics types ──────────────────────────────────────────────────────
//
// Mirrors `backend/apps/analytics/reports.py`. Two things to carry in mind when
// rendering these:
//
// * Traffic and engagement counts come from collected events, which a visitor
//   can decline. They are a floor, not a census, and the page says so.
// * Money arrives as a *string*, because a decimal parsed into a JavaScript
//   number is a decimal that can be rounded. Format it; do not add to it.

export interface AnalyticsParams {
  /** A store id, or omitted for every shop the account can reach. */
  store?: string;
  days?: number;
}

export interface AnalyticsRange {
  days: number;
  start: string;
  end: string;
}

/** Every shop the report could have covered, for the picker. */
export interface AnalyticsStoreOption {
  id: string;
  name: string;
  slug: string;
  status: string;
}

export interface TrafficReport {
  range: AnalyticsRange;
  totals: {
    views: number;
    visitors: number;
    views_per_visitor: number;
    bounce_rate: number;
  };
  previous: { views: number; visitors: number };
  series: Array<{ date: string; views: number; visitors: number }>;
  top_pages: Array<{ path: string; views: number }>;
  referrers: Array<{ source: string; views: number }>;
  devices: Array<{ device: string; views: number }>;
  stores: Array<{ id: string; name: string; slug: string; views: number }>;
  available_stores: AnalyticsStoreOption[];
}

export interface EngagementReport {
  range: AnalyticsRange;
  totals: {
    product_views: number;
    add_to_cart: number;
    checkout_started: number;
    searches: number;
    enquiries: number;
    orders_paid: number;
  };
  /** `rate` is null where the step is measured differently from the one above. */
  funnel: Array<{ step: string; count: number; rate: number | null }>;
  series: Array<{
    date: string;
    product_views: number;
    add_to_cart: number;
    checkout_start: number;
  }>;
  top_products: Array<{
    id: string;
    name: string;
    views: number;
    carted: number;
    cart_rate: number;
  }>;
  searches: Array<{ term: string; count: number }>;
  stores: Array<{ id: string; name: string; slug: string; events: number }>;
  available_stores: AnalyticsStoreOption[];
}

export interface SalesReport {
  range: AnalyticsRange;
  /** Null when the selected shops bill in different currencies. */
  currency: string | null;
  totals: {
    orders: number;
    orders_all: number;
    /** Null when the shops selected bill in different currencies. */
    revenue: string | null;
    average_order: string | null;
    units: number;
    /** Null when there was no measured traffic to divide by. */
    conversion_rate: number | null;
  };
  previous: { orders: number; revenue: string | null };
  series: Array<{ date: string; orders: number; revenue: string | null }>;
  by_status: Array<{ status: string; orders: number; revenue: string | null }>;
  top_products: Array<{ name: string; units: number; revenue: string | null }>;
  stores: Array<{
    id: string;
    name: string;
    slug: string;
    currency: string;
    orders: number;
    revenue: string;
  }>;
  available_stores: AnalyticsStoreOption[];
}

// ─── SEO types ────────────────────────────────────────────────────────────
//
// Mirrors `backend/apps/stores/seo.py`, which owns every threshold and every
// piece of advice. Nothing here restates a rule — the page renders whatever
// checks the audit returns, so adding a check is a backend-only change.

export type SeoStatus = "pass" | "warn" | "fail";

export interface SeoCheck {
  key: string;
  label: string;
  status: SeoStatus;
  weight: number;
  detail: string;
  fix: string;
  /** False when the check cannot apply yet; shown, but not scored. */
  applicable: boolean;
  action: { label: string; href: string } | null;
}

export interface SeoGroup {
  key: string;
  title: string;
  blurb: string;
  checks: SeoCheck[];
}

export interface SeoReport {
  store: { id: string; name: string; slug: string; url: string };
  generated_at: string;
  score: number;
  grade: string;
  summary: { passed: number; warnings: number; problems: number; total: number };
  preview: {
    title: string;
    url: string;
    description: string;
    truncated_title: boolean;
    truncated_description: boolean;
  };
  /** The five worst, worst first — "do this next" rather than an inventory. */
  priorities: SeoCheck[];
  groups: SeoGroup[];
}

// ─── Site settings types ──────────────────────────────────────────────────
//
// Mirrors `backend/apps/stores/site_settings.py`, which declares the fourteen
// panels, their fields, their choices and their help text. Nothing here
// restates a choice list: the settings page renders whatever `panels` contains,
// so a new setting is a backend-only change.

export type SettingKind =
  | "bool"
  | "string"
  | "text"
  | "url"
  | "int"
  | "choice"
  | "multi"
  | "tags"
  | "image";

export interface SettingField {
  key: string;
  label: string;
  kind: SettingKind;
  help: string;
  choices: Array<{ value: string; label: string }>;
  max_length: number | null;
  min: number | null;
  max: number | null;
  /** "settings" lives in the JSON blob; "store" is a column on the store. */
  source: "settings" | "store";
  /** Render only when another field holds a given value. */
  depends_on: { key: string; value: string | boolean } | null;
  secret: boolean;
}

export interface SettingPanel {
  key: string;
  title: string;
  blurb: string;
  /** Non-empty when the panel needs a bespoke widget rather than plain fields. */
  component: "" | "favicon" | "social_sharing" | "import_export";
  fields: SettingField[];
}

export type SettingValue = string | number | boolean | string[];

export interface SiteSettingsResponse {
  panels: SettingPanel[];
  values: Record<string, SettingValue>;
  /** Whether a passcode is set. The passcode itself never leaves the server. */
  has_access_password: boolean;
  store: {
    id: string;
    name: string;
    favicon: string | null;
    social_image: string | null;
    email: string;
    phone: string;
    instagram: string;
    facebook: string;
    whatsapp: string;
    seo_title: string;
    seo_description: string;
  };
}

/** The result of a catalogue CSV import — dry run and commit share this shape. */
export interface ImportReport {
  committed: boolean;
  errors: string[];
  create: number;
  update: number;
  create_sample?: string[];
  update_sample?: string[];
  created?: number;
  updated?: number;
}

// ─── Blueprint types ──────────────────────────────────────────────────────
//
// These mirror `backend/apps/storefront/blueprint.py`, which is the only
// place the actual palettes, pairings and kits are written down. Nothing
// here restates a colour or a font name — the wizard renders whatever the
// catalogue endpoint sends, so a palette added on the backend shows up
// without a frontend change.

export interface BlueprintCategory {
  key: string;
  name: string;
  blurb: string;
  /** What this category starts you on, so changing the answer re-recommends. */
  recommends: {
    palette: string;
    pairing: string;
    style_kit: string;
    sections: string[];
  };
}

export interface BlueprintPalette {
  key: string;
  name: string;
  mood: string;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  background_color: string;
  text_color: string;
}

export interface BlueprintPairing {
  key: string;
  name: string;
  mood: string;
  heading_font: string;
  font: string;
}

export interface BlueprintStyleKit {
  key: string;
  name: string;
  mood: string;
  button_style: string;
  product_card_style: string;
}

export interface BlueprintSectionOption {
  type: string;
  name: string;
  blurb: string;
  required: boolean;
  /** Placeholder copy, so the preview can show a section the store has no row for yet. */
  default_settings: Record<string, unknown>;
}

export interface BlueprintAnswers {
  category: string;
  palette: string;
  pairing: string;
  style_kit: string;
  sections: string[];
}

export interface BlueprintCatalogue {
  categories: BlueprintCategory[];
  palettes: BlueprintPalette[];
  pairings: BlueprintPairing[];
  style_kits: BlueprintStyleKit[];
  sections: BlueprintSectionOption[];
  defaults: BlueprintAnswers;
  current: {
    font: string;
    heading_font: string;
    button_style: string;
    product_card_style: string;
    primary_color: string;
    sections: string[];
  };
  store: { id: string; name: string; tagline: string };
}

/** A cycle a plan can be bought on — `merchants.plans.CYCLES`. */
export type BillingCycle = "monthly" | "yearly";

/** One tier as served by `/payments/plans/`, derived from `merchants.plans`. */
export interface PlanCatalogueEntry {
  key: string;
  name: string;
  tagline: string;
  price_yearly: number;
  /**
   * A tenth of `price_yearly`, so a year costs ten months rather than twelve.
   *
   * Sent by the server rather than divided down here. The frontend used to
   * derive it, which put a pricing rule in two languages — and `merchants.plans`
   * exists precisely because the same pricing fact written in two places drifts.
   */
  price_monthly: number;
  order: number;
  /** Null means unlimited — the backend cannot send Infinity as JSON. */
  limits: Record<string, number | null>;
  features: Record<string, boolean>;
}

/** `/payments/subscription/` — see `payments.lifecycle.subscription_state`. */
export interface SubscriptionState {
  /** The tier actually enforced right now; free once a paid term lapses. */
  plan: string;
  /** The tier they bought, which outlives the term until the sweep runs. */
  purchased_plan: string;
  status: "active" | "expired";
  billing_cycle: string;
  /** Null on free. */
  expires_at: string | null;
  /** End of the paid term, kept even after the drop to free. */
  term_ends_at: string | null;
  is_expired: boolean;
  days_remaining: number;
  /** True inside the last week of a paid term. */
  expiring_soon: boolean;
  amount_paid: number;
  renewal_price: number;
  /** The plan they were last on, once a term has been retired. */
  previous_plan: string | null;
  previous_plan_ended_at: string | null;
  usage: Record<string, unknown> | null;
}

/** The whole `/payments/plans/` payload. */
export interface PlanCatalogue {
  currency: string;
  /** The cycles on sale. Both, since `PURCHASABLE_CYCLES` reopened monthly. */
  billing_cycles: BillingCycle[];
  /** What to lead with, and what a client offering no choice should post. */
  default_billing_cycle: BillingCycle;
  plans: PlanCatalogueEntry[];
}

/**
 * Plan catalogue for the marketing pricing table, fetched on the server.
 *
 * `PlanCatalogueView` is `AllowAny` with no authentication classes, so this
 * needs no token. Revalidated hourly: a price change has to reach the
 * pricing page, but not at the cost of a backend round trip per visitor.
 *
 * Returns null when the backend is unreachable — `npm run build` runs with
 * nothing listening on :8000, and a marketing page must not fail the build
 * over a pricing fetch. The caller renders a link to the dashboard instead
 * of inventing numbers, and the next revalidation fills the table in.
 */
export async function getPlanCatalogue(): Promise<PlanCatalogue | null> {
  try {
    const res = await fetch(`${serverApiBase()}/payments/plans/`, {
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

/**
 * What `/payments/initiate/` returns on the paid path.
 */
export interface ChargedPlan {
  payment_url?: string;
  trans_id?: string;
  subscription_id?: string;
  plan?: string;
  amount?: number;
  settled: boolean;
  payment_status?: PaymentState;
  charge_accepted?: boolean;
  message?: string;
}

/** `/payments/callback/?transId=` — one poll of a plan payment. */
export interface PlanChargeStatus {
  /** `settlement`'s own verdict. `unknown` means an outage, never a failure. */
  status: "activated" | "failed" | "pending" | "unknown";
  /** Final either way. A failed payment is settled too. */
  settled: boolean;
  payment_status: PaymentState;
  plan: string;
  amount: number;
  reference: string;
}

export const paymentApi = {
  /**
   * Start a plan payment via Fapshi's hosted checkout page.
   *
   * The merchant is redirected to a Fapshi-hosted payment page. On success,
   * Fapshi redirects back to `/dashboard/billing/success?transId=XXX`.
   *
   * - **201** — accepted. Redirect to `payment_url`.
   * - **400/409/503** — refused or already in progress.
   * - **202 with no `payment_url`** — Fapshi unreachable.
   *
   * Passing `plan: "free"` is a downgrade, not a purchase.
   */
  initiate: (plan: string, billing_cycle: BillingCycle) =>
    api.post<ChargedPlan>("/payments/initiate/", { plan, billing_cycle }),
  /**
   * Where a plan payment has got to. Safe to poll; the backend paces its own
   * calls to Fapshi, which allows only six a minute per transaction.
   *
   * Branch on `settled`, not on `payment_status === "paid"` — a *failed* payment
   * is settled too, and waiting for "paid" would poll a dead payment until the
   * timeout.
   */
  getChargeStatus: (transId: string) =>
    api.get<PlanChargeStatus>(
      `/payments/callback/?transId=${encodeURIComponent(transId)}`,
    ),
  getSubscription: () =>
    api.get<SubscriptionState>("/payments/subscription/"),
  /** Public plan table. Prices live in `merchants.plans`, never in the UI. */
  getPlans: () =>
    api.get<PlanCatalogue>("/payments/plans/"),
};

export interface CheckoutData {
  customer_name: string;
  customer_email: string;
  customer_phone?: string;
  shipping_address: string;
  city: string;
  postal_code?: string;
  notes?: string;
  discount_code?: string;
  items: Array<{
    product_id: string;
    quantity: number;
  }>;
}

/** What `checkout` returns: an order that exists and is priced, but unpaid. */
export interface CreatedOrder {
  id: string;
  total_amount: string;
  delivery_fee: string;
  discount_code: string;
  discount_amount: string;
  payment_status: PaymentState;
  items: Array<{
    id: string;
    product: string | null;
    product_name: string;
    quantity: number;
    price: string;
  }>;
  created_at: string;
}

/** Fapshi's two mobile money networks, as the backend names them. */
export type PaymentMedium = "mobile money" | "orange money";

export interface ChargeRequest {
  phone?: string;
  medium?: PaymentMedium;
}

/** Koraa's own payment vocabulary. Fapshi's status strings never cross the API. */
export type PaymentState = "pending" | "paid" | "failed" | "refunded";

export interface ChargedOrder {
  id: string;
  reference: string;
  total_amount: string;
  currency: string;
  payment_status: PaymentState;
  charge_accepted: boolean;
  payment_link?: string;
}

export interface OrderStatus {
  id: string;
  reference: string;
  total_amount: string;
  currency: string;
  payment_status: PaymentState;
  /** Final either way. A failed payment is settled too — see `getOrderStatus`. */
  settled: boolean;
}

// ─── Discount code types ─────────────────────────────────────────────────

export type DiscountType = "percentage" | "fixed";

export interface DiscountCode {
  id: string;
  code: string;
  discount_type: DiscountType;
  discount_value: string;
  min_order_amount: string | null;
  max_uses: number | null;
  used_count: number;
  is_active: boolean;
  valid_from: string | null;
  valid_until: string | null;
  created_at: string;
  updated_at: string;
}

export interface DiscountCodeCreate {
  code: string;
  discount_type: DiscountType;
  discount_value: number;
  min_order_amount?: number | null;
  max_uses?: number | null;
  is_active?: boolean;
  valid_from?: string | null;
  valid_until?: string | null;
}

export interface ShowcaseStore {
  id: string;
  name: string;
  slug: string;
  tagline: string | null;
  logo: string | null;
  url: string;
}

// ─── Templates ────────────────────────────────────────────────────────────

export type TemplateType = "full_site" | "landing_page" | "product_page" | "checkout";
export type TemplateStatus =
  | "draft"
  | "pending_review"
  | "approved"
  | "rejected"
  | "archived";
export type TemplateScanStatus = "pending" | "clean" | "rejected";

export interface TemplateAuthor {
  id: string;
  email: string;
  full_name: string;
  first_name: string;
  last_name: string;
}

export interface Template {
  id: string;
  slug: string;
  name: string;
  description: string;
  author: TemplateAuthor;
  template_type: TemplateType;
  category: string;
  tags: string[];
  thumbnail: string | null;
  demo_url: string;
  version: string;
  is_free: boolean;
  /** Decimal string from DRF, e.g. "5000.00". */
  price: string;
  currency: string;
  status: TemplateStatus;
  scan_status: TemplateScanStatus;
  is_featured: boolean;
  is_verified: boolean;
  downloads: number;
  installations: number;
  rating_average: number;
  rating_count: number;
  features: string[];
  is_purchased: boolean;
  is_author: boolean;
  created_at: string;
  published_at: string | null;
}

export interface TemplateScanFile {
  path?: string;
  name?: string;
  size?: number;
  kind?: string;
  status?: string;
  sha256?: string;
}

export interface TemplateScanReport {
  status?: string;
  errors?: string[];
  warnings?: string[];
  files?: TemplateScanFile[];
  checks?: Record<string, string>;
  manifest?: Record<string, unknown>;
  scanner_version?: string;
  scanned_at?: string;
}

export interface TemplateSectionPreset {
  type: string;
  order: number;
  enabled: boolean;
  settings: Record<string, unknown>;
}

export interface TemplateDetail extends Template {
  screenshots: string[];
  scan_report: TemplateScanReport | null;
  scanned_at: string | null;
  config_schema: Record<string, unknown>;
  default_config: Record<string, unknown>;
  section_presets: TemplateSectionPreset[];
  requirements: Record<string, unknown>;
  repository_url: string;
  homepage_url: string;
  documentation_url: string;
  latest_version: {
    version: string;
    changelog: string;
    created_at: string;
  } | null;
  review_summary: {
    total: number;
    average: number;
    breakdown: Record<string, number>;
  };
  updated_at: string;
}

export interface TemplatePurchase {
  id: string;
  template: Template;
  store: string | null;
  /** Decimal string from DRF. */
  amount_paid: string;
  currency: string;
  status: "pending" | "completed" | "failed";
  license_key: string;
  purchased_at: string;
}

export interface TemplateAcquireResult {
  detail: string;
  status: string;
  purchase_id?: string;
  purchase?: TemplatePurchase;
  transaction_id?: string | null;
  external_id?: string | null;
  amount?: number;
  currency?: string;
  message?: string;
  unavailable?: boolean;
  reused?: boolean;
  license_key?: string;
}

export interface TemplateVerifyResult {
  purchase_id: string;
  status: "pending" | "completed" | "failed";
  template_id: string;
  template: string;
  template_slug: string;
  amount: number;
  currency: string;
  license_key: string;
  store_id: string | null;
  message?: string;
  payment_status?: string;
}

export interface TemplateDownload {
  download_url: string;
  expires_in: number;
  version: string;
  package_hash: string;
  size: number | null;
  filename: string;
}

export interface ApplyTemplateResult {
  message: string;
  status: "applied";
  template: Template;
  template_id: string;
  template_name: string;
  template_slug: string;
  store_id: string;
  storefront_url: string;
  preview_url: string;
  config: Record<string, unknown>;
  sections: Array<Record<string, unknown>>;
  published: boolean;
}

export interface TemplateReview {
  id: string;
  user: TemplateAuthor;
  rating: number;
  title: string;
  comment: string;
  is_verified_purchase: boolean;
  created_at: string;
  updated_at: string;
}

export interface TemplateCreateData {
  source_files: File;
  name?: string;
  description?: string;
  price?: number;
  currency?: string;
  is_free?: boolean;
  template_type?: TemplateType;
  category?: string;
  tags?: string[];
  features?: string[];
  version?: string;
  demo_url?: string;
  homepage_url?: string;
  documentation_url?: string;
  repository_url?: string;
  thumbnail?: File;
  preview_images?: File[];
}

export const templateApi = {
  list: (params?: Record<string, string | undefined>) =>
    api.get<Paginated<Template>>("/templates/", { params }),
  get: (slug: string) => api.get<TemplateDetail>(`/templates/${slug}/`),
  create: (data: FormData) => api.post<TemplateDetail>("/templates/", data),
  /** Obtain a free template or start a paid Fapshi purchase. */
  purchase: (
    slug: string,
    payload: { phone?: string; store_id?: string } = {}
  ) => api.post<TemplateAcquireResult>(`/templates/${slug}/purchase/`, payload),
  /** Ask Fapshi whether a pending purchase settled. */
  verifyPurchase: (purchaseId: string) =>
    api.get<TemplateVerifyResult>(
      `/templates/purchases/${purchaseId}/verify/`
    ),
  /** Issue a short-lived signed URL for the sanitised package. */
  download: (slug: string) =>
    api.get<TemplateDownload>(`/templates/${slug}/download/`),
  myTemplates: () => api.get<TemplatePurchase[]>("/templates/my_templates/"),
  myUploads: () =>
    api.get<Paginated<Template> | Template[]>("/templates/my_uploads/"),
  reviews: (slug: string) =>
    api.get<TemplateReview[]>(`/templates/${slug}/reviews/`),
  apply: (storeId: string, templateId: string) =>
    api.post<ApplyTemplateResult>(`/stores/${storeId}/apply-template/`, {
      template_id: templateId,
    }),
};

// ─── Domains (registrar reselling) ──────────────────────────────────────────

export interface DomainPriceRow {
  tld: string;
  domain_suffix: string;
  price: number;
  register_price: number;
  renew_price: number;
  transfer_price: number;
  currency: string;
  hidden: boolean;
}

export interface DomainPriceList {
  currency: string;
  markup_percent: string;
  stale: boolean;
  tlds: DomainPriceRow[];
}

export interface DomainAvailabilityRow {
  domain: string;
  label: string;
  tld: string;
  available: boolean;
  status: "available" | "taken";
  antic: boolean;
  promo: unknown[];
  price: number | null;
  register_price: number | null;
  renew_price: number | null;
  transfer_price: number | null;
  currency: string;
}

export interface DomainAvailabilityResult {
  query: string;
  tlds: string[];
  currency: string;
  results: DomainAvailabilityRow[];
}

export interface DomainTransferCheck {
  domain: string;
  transferable: boolean;
  status: unknown;
  message: string;
}

export interface DomainContact {
  id: number;
  is_default: boolean;
  name: string;
  company: string;
  email: string;
  address_1: string;
  address_2: string;
  address_3: string;
  city: string;
  state: string;
  ccode: string;
  zipcode: string;
  phone_cc: string;
  phone: string;
  fax_cc: string;
  fax: string;
  created_at: string;
  updated_at: string;
}

export interface DomainContactPayload {
  is_default?: boolean;
  name: string;
  company?: string;
  email: string;
  address_1: string;
  address_2?: string;
  address_3?: string;
  city: string;
  state: string;
  ccode?: string;
  zipcode?: string;
  phone_cc?: string;
  phone: string;
  fax_cc?: string;
  fax?: string;
}

export type DomainOrderKind = "register" | "transfer" | "renew";

export type DomainOrderStatus =
  | "pending"
  | "awaiting_payment"
  | "paid"
  | "provisioning"
  | "completed"
  | "failed"
  | "provisioning_failed";

export interface DomainOrder {
  id: string;
  kind: DomainOrderKind;
  domain: string;
  tld: string;
  years: number;
  status: DomainOrderStatus;
  amount: string;
  currency: string;
  nameservers: string[];
  auto_renew: boolean;
  error_message: string;
  store: string | null;
  registered_domain: string | null;
  contact: number | null;
  transaction_id: string | null;
  provisioned_at: string | null;
  completed_at: string | null;
  provisioning_attempts: number;
  can_retry: boolean;
  created_at: string;
  updated_at: string;
}

export interface DomainOrderCreateData {
  kind: DomainOrderKind;
  domain: string;
  years?: number;
  contact_id?: number | null;
  nameservers?: string[] | string;
  auto_renew?: boolean;
  auth_code?: string;
  store_id?: string | null;
  connect_to_store?: boolean;
  registered_domain_id?: string | null;
}

export interface DomainPayResult {
  order_id: string;
  domain: string;
  kind: DomainOrderKind;
  years: number;
  status: DomainOrderStatus;
  amount: number;
  currency: string;
  transaction_id: string | null;
  external_id: string | null;
  payment_status: string | null;
  settled: boolean;
  provisioned: boolean;
  registered_domain_id: string | null;
  unavailable: boolean;
  reused: boolean;
  message: string;
  error: string | null;
}

export interface RegisteredDomain {
  id: string;
  domain: string;
  tld: string;
  status: "active" | "pending" | "transferring" | "suspended" | "expired" | "cancelled";
  registered_at: string | null;
  expires_at: string | null;
  auto_renew: boolean;
  theft_protection: boolean;
  whois_privacy: boolean;
  nameservers: string[];
  dns_activated: boolean;
  dns_zone_id: string;
  store: string | null;
  store_name: string | null;
  contact: number | null;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DomainDnsRecord {
  id: string;
  type: string;
  host: string;
  value: string;
  ttl: number;
  priority: number | null;
  port: number | null;
  weight: number | null;
  created_at: string;
  updated_at: string;
}

export interface DomainDnsRecordCreate {
  type: string;
  host?: string;
  value: string;
  ttl?: number;
  priority?: number | null;
  port?: number | null;
  weight?: number | null;
}

export interface DomainDnsState {
  activated: boolean;
  zone_id: string | null;
  records: DomainDnsRecord[];
}

export interface DomainDnssecState {
  list: Record<string, unknown>;
  status: Record<string, unknown>;
}

export interface DomainActivity {
  id: number;
  action: string;
  success: boolean;
  message: string;
  detail: Record<string, unknown>;
  domain: string | null;
  order: string | null;
  created_at: string;
}

export interface DomainContactUpdateData {
  contact_id?: number | null;
  name?: string;
  company?: string;
  email?: string;
  address_1?: string;
  address_2?: string;
  address_3?: string;
  city?: string;
  state?: string;
  ccode?: string;
  zipcode?: string;
  phone_cc?: string;
  phone?: string;
  fax_cc?: string;
  fax?: string;
}

export interface DomainWhoisResult {
  domain: string;
  whois: unknown;
}

/**
 * Live domain price list for server-rendered marketing pages.
 *
 * Like `getPlanCatalogue`, this returns `null` when the backend is unreachable
 * so a build without a running API still succeeds; the client-side fetch on
 * mount fills the table in.
 */
export async function getDomainPrices(): Promise<DomainPriceList | null> {
  try {
    const res = await fetch(`${serverApiBase()}/domains/prices/`, {
      next: { revalidate: 900 },
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

/**
 * Published, approved marketplace templates, for `/sitemap.xml`.
 *
 * The public endpoint already filters out drafts, pending reviews, rejected
 * uploads and unscanned packages in `TemplateViewSet.get_queryset`, so this
 * only has to page through the result. Returns `null` when the API cannot be
 * reached: the sitemap still lists every static page rather than failing a
 * build with no backend running.
 */
export async function getSitemapTemplates(): Promise<
  Pick<Template, "slug" | "created_at" | "published_at">[] | null
> {
  try {
    const API = serverApiBase();
    const templates: Pick<Template, "slug" | "created_at" | "published_at">[] =
      [];

    // The endpoint paginates at 48 items max; 20 pages is plenty for now and
    // stops a runaway response from hanging the sitemap forever.
    for (let page = 1; page <= 20; page += 1) {
      const res = await fetch(`${API}/templates/?page=${page}&page_size=48`, {
        next: { revalidate: 3600 },
      });
      if (!res.ok) break;

      const data = await res.json();
      const batch = Array.isArray(data) ? data : data?.results ?? [];
      templates.push(...batch);

      if (Array.isArray(data) || !data?.next || batch.length === 0) break;
    }

    return templates;
  } catch {
    return null;
  }
}

export const domainApi = {
  // Public (no auth interceptor — a 401 here should surface, not redirect).
  prices: () => publicApi.get<DomainPriceList>("/domains/prices/"),
  availability: (domain: string, tlds?: string[]) =>
    publicApi.get<DomainAvailabilityResult>("/domains/availability/", {
      params: {
        domain,
        ...(tlds && tlds.length ? { tlds: tlds.join(",") } : {}),
      },
    }),
  validateTransfer: (domain: string) =>
    publicApi.post<DomainTransferCheck>("/domains/transfer/validate/", { domain }),
  whois: (domain: string) =>
    publicApi.get<DomainWhoisResult>("/domains/whois/", { params: { domain } }),

  // Registrant contacts
  contacts: () => api.get<DomainContact[]>("/domains/contact/"),
  createContact: (data: DomainContactPayload) =>
    api.post<DomainContact>("/domains/contact/", data),
  updateContact: (id: number, data: Partial<DomainContactPayload>) =>
    api.patch<DomainContact>(`/domains/contact/${id}/`, data),
  deleteContact: (id: number) => api.delete(`/domains/contact/${id}/`),

  // Orders
  orders: (params?: { kind?: DomainOrderKind; status?: DomainOrderStatus }) =>
    api.get<DomainOrder[]>("/domains/orders/", { params }),
  createOrder: (data: DomainOrderCreateData) =>
    api.post<DomainOrder>("/domains/orders/", data),
  order: (id: string) => api.get<DomainOrder>(`/domains/orders/${id}/`),
  payOrder: (id: string, phone: string) =>
    api.post<DomainPayResult>(`/domains/orders/${id}/pay/`, { phone }),
  verifyOrder: (id: string) =>
    api.get<DomainPayResult>(`/domains/orders/${id}/verify/`),
  retryOrder: (id: string) => api.post<DomainOrder>(`/domains/orders/${id}/retry/`),

  // Owned domains
  list: (refresh = false) =>
    api.get<RegisteredDomain[]>("/domains/", {
      params: refresh ? { refresh: "1" } : undefined,
    }),
  get: (id: string, refresh = false) =>
    api.get<RegisteredDomain>(`/domains/${id}/`, {
      params: refresh ? { refresh: "1" } : undefined,
    }),
  refresh: (id: string) =>
    api.post<RegisteredDomain>(`/domains/${id}/refresh/`),
  renew: (id: string, data: { years?: number; contact_id?: number | null } = {}) =>
    api.post<DomainOrder>(`/domains/${id}/renew/`, data),
  setAutoRenew: (id: string, enabled: boolean) =>
    api.post<RegisteredDomain>(`/domains/${id}/auto-renew/`, { enabled }),
  setNameservers: (id: string, nameservers: string[]) =>
    api.put<RegisteredDomain>(`/domains/${id}/nameservers/`, { nameservers }),
  setTheftProtection: (id: string, enabled: boolean) =>
    api.post<RegisteredDomain>(`/domains/${id}/theft-protection/`, { enabled }),
  setWhoisPrivacy: (id: string, enabled: boolean) =>
    api.post<RegisteredDomain>(`/domains/${id}/whois-privacy/`, { enabled }),
  suspend: (id: string) =>
    api.post<RegisteredDomain>(`/domains/${id}/suspend/`),
  unsuspend: (id: string) =>
    api.post<RegisteredDomain>(`/domains/${id}/unsuspend/`),
  resendVerification: (id: string) =>
    api.post<{ detail: string; result: unknown }>(
      `/domains/${id}/resend-verification/`
    ),
  updateDomainContact: (id: string, data: DomainContactUpdateData) =>
    api.patch<RegisteredDomain>(`/domains/${id}/contact/`, data),
  dnssec: (id: string) => api.get<DomainDnssecState>(`/domains/${id}/dnssec/`),
  dnssecAction: (
    id: string,
    data: {
      action: "generate" | "apply" | "add" | "delete";
      key_tag?: number;
      algorithm?: number;
      digest_type?: number;
      digest?: string;
      ds_id?: number;
    }
  ) => api.post<Record<string, unknown>>(`/domains/${id}/dnssec/`, data),
  dns: (id: string) => api.get<DomainDnsState>(`/domains/${id}/dns/`),
  activateDns: (id: string) =>
    api.post<{ activated: boolean; zone_id: string }>(`/domains/${id}/dns/`, {
      action: "activate",
    }),
  addDnsRecord: (id: string, data: DomainDnsRecordCreate) =>
    api.post<DomainDnsRecord>(`/domains/${id}/dns/`, data),
  deleteDnsRecord: (id: string, recordId: string) =>
    api.delete(`/domains/${id}/dns/${recordId}/`),
  connectToStore: (id: string, storeId: string) =>
    api.post<{
      detail: string;
      domain: string;
      store: string;
      storefront_url: string;
    }>(`/domains/${id}/connect-to-store/`, { store_id: storeId }),
  activity: (id: string) =>
    api.get<DomainActivity[]>(`/domains/${id}/activity/`),
  accountActivity: () => api.get<DomainActivity[]>("/domains/activity/"),
};
