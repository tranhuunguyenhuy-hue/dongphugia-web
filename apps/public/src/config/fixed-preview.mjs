export const FIXED_PREVIEW_WORKER = 'dongphugia-v1-public-production'
export const FIXED_PREVIEW_NAME = 'staging'
export const FIXED_PREVIEW_ORIGIN = 'https://staging-dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev'
// Cloudflare Preview deployment IDs are UUIDs; routable deployment URLs use
// their short identifier (documented example), compact identifier, or full UUID.
const DEPLOYMENT_HOST = /^(?:[a-f0-9]{8}|[a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})-dongphugia-v1-public-production\.tranhuunguyenhuy\.workers\.dev$/
/** @param {string} hostname */
export function isFixedPreviewDeploymentHost(hostname) { return DEPLOYMENT_HOST.test(hostname) }

// Owner decision (#670, 2026-12-08): Combined Staging is published to the existing staging-only Worker `dongphugia-public-staging`
// (TEST bindings only, no Cloudflare Access). The parent Worker's `staging` preview stays valid only for the legacy lane and keeps its Access protection.
export const STAGING_WORKER = 'dongphugia-public-staging'
export const STAGING_WORKER_ORIGIN = 'https://dongphugia-public-staging.tranhuunguyenhuy.workers.dev'
export const STAGING_ORIGINS = Object.freeze([FIXED_PREVIEW_ORIGIN, STAGING_WORKER_ORIGIN])
/** @param {string} origin */
export function isStagingOrigin(origin) { return STAGING_ORIGINS.includes(origin) }
