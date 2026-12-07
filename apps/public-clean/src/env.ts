export interface Env {
  PUBLIC_DB: { connectionString: string }
  APP_ENV: string
  PREVIEW_NOINDEX: string
  DATA_SOURCE: string
  /** Canonical origin; only set for a Production deployment (PREVIEW_NOINDEX !== 'true'). */
  APP_ORIGIN?: string
  /** Platform assets binding (Combined Worker): serves the pinned design files under /d/. Absent in the standalone Staging Worker, which embeds them. */
  ASSETS?: { fetch(request: Request): Promise<Response> }
}
