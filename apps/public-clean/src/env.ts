export interface Env {
  PUBLIC_DB: { connectionString: string }
  APP_ENV: string
  PREVIEW_NOINDEX: string
  DATA_SOURCE: string
  /** Canonical origin; only set for a Production deployment (PREVIEW_NOINDEX !== 'true'). */
  APP_ORIGIN?: string
  /** Commerce v2 (#703): 'on' enables /api/v2/*. Anything else (or APP_ENV=production) answers COMMERCE_DISABLED, indistinguishable from an unknown route. */
  COMMERCE_V2?: string
  /** Separate least-privilege, EXECUTE-only commerce path (login role that can only SET ROLE dpg_txn_intake). Never PUBLIC_DB; absent => intake UNAVAILABLE. */
  COMMERCE_DB?: { connectionString: string }
  /** R04 #697: GA4 measurement id (G-XXXXXXXX, not a secret). Absent or malformed => no analytics script is added to any page. Set a separate id for Staging. */
  GA4_MEASUREMENT_ID?: string
  /** Optional server secret mixed into hashed IP / phone keys. */
  COMMERCE_PEPPER?: string
  /** Platform assets binding (Combined Worker): serves the pinned design files under /d/. Absent in the standalone Staging Worker, which embeds them. */
  ASSETS?: { fetch(request: Request): Promise<Response> }
}
