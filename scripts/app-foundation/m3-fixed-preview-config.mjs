import assert from 'node:assert/strict'
import {
  FIXED_PREVIEW_NAME,
  FIXED_PREVIEW_ORIGIN,
  FIXED_PREVIEW_WORKER,
  STAGING_WORKER,
  STAGING_WORKER_ORIGIN,
} from '../../apps/public/src/config/fixed-preview.mjs'

const SOURCE_SHA = /^[a-f0-9]{40}$/
const HYPERDRIVE_ID = /^[a-f0-9]{32}$/i
// The Admin media key uses a non-`BUNNY_*` binding name: the combined Worker's process.env is populated from
// every binding, and the shared Public guard rejects a `BUNNY_STORAGE_API_KEY` there at module init (CF 10021).
const PREVIEW_SECRETS = ['ADMIN_PREVIEW_MEDIA_KEY', 'REVALIDATE_SECRET', 'ADMIN_API_HMAC_SECRET']
// Edge Function of the isolated TEST project ONLY (ref uybumsnyqpwcidjxmfsv). The Production ref must never appear.
export const APPROVED_ADMIN_API_URL = 'https://uybumsnyqpwcidjxmfsv.supabase.co/functions/v1/admin-api'
const PRODUCTION_MEDIA_HOSTS = new Set([
  'cdn.dongphugia.com.vn', 'cdn.dongphugia.vn', 'media.dongphugia.vn', 'dpg-products.b-cdn.net',
  'dpg-publishing-production.b-cdn.net', 'dpg-publishing-staging.b-cdn.net', 'sg.storage.bunnycdn.com.production',
])
// Approved isolated Preview media target (Owner-created, Standard tier, 1 region, no replication).
const APPROVED_PREVIEW_ZONE_NAME = 'dpg-media-staging'
const APPROVED_STORAGE_HOSTNAME = 'sg.storage.bunnycdn.com'
const APPROVED_PREVIEW_CDN = /^dpg-media-staging(?:-[a-z0-9]+)*\.b-cdn\.net$/
// Known Production Bunny Storage Zone IDs/names (historical verified inventory). Storage Zone IDs only: never Pull Zone IDs.
const PRODUCTION_STORAGE_ZONE_IDS = new Set(['1454608', '1741127', '1741228'])
const LEGACY_PRODUCTION_MEDIA_ZONE_ID = '1454608'
const PRODUCTION_STORAGE_ZONE_NAMES = new Set(['dpg-products', 'dpg-publishing-production', 'dpg-publishing-staging', 'production-r2'])

function assertHostname(value, code) {
  assert.equal(typeof value, 'string', code)
  assert.match(value, /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i, code)
  return value.toLowerCase()
}

export function createM3FixedPreviewConfig({
  sourceSha,
  publicHyperdriveId,
  adminHyperdriveId,
  orderIntakeHyperdriveId,
  commerceHyperdriveId,
  productionHyperdriveIds = [],
  productionHyperdriveInventoryVerified = false,
  mediaTarget,
}) {
  assert.match(sourceSha || '', SOURCE_SHA, 'M3_SOURCE_SHA_REQUIRED')
  assert.match(publicHyperdriveId || '', HYPERDRIVE_ID, 'M3_PUBLIC_TEST_HYPERDRIVE_REQUIRED')
  assert.match(adminHyperdriveId || '', HYPERDRIVE_ID, 'M3_ADMIN_TEST_HYPERDRIVE_REQUIRED')
  assert.notEqual(publicHyperdriveId.toLowerCase(), adminHyperdriveId.toLowerCase(), 'M3_HYPERDRIVE_BINDINGS_MUST_BE_DISTINCT')
  // #446: optional dedicated TEST order-intake Hyperdrive (role dpg_order_intake_login, cache disabled, EXECUTE on the guest order RPC only).
  if (orderIntakeHyperdriveId !== undefined) {
    assert.match(orderIntakeHyperdriveId || '', HYPERDRIVE_ID, 'M3_ORDER_INTAKE_TEST_HYPERDRIVE_REQUIRED')
    const intake = orderIntakeHyperdriveId.toLowerCase()
    assert.ok(intake !== publicHyperdriveId.toLowerCase() && intake !== adminHyperdriveId.toLowerCase(), 'M3_HYPERDRIVE_BINDINGS_MUST_BE_DISTINCT')
  }
  // #703 Commerce v2: optional dedicated TEST commerce Hyperdrive (login can only SET ROLE dpg_txn_intake, cache disabled, EXECUTE on four functions). Never the legacy intake binding.
  if (commerceHyperdriveId !== undefined) {
    assert.match(commerceHyperdriveId || '', HYPERDRIVE_ID, 'M3_COMMERCE_TEST_HYPERDRIVE_REQUIRED')
    const commerce = commerceHyperdriveId.toLowerCase()
    assert.ok(commerce !== publicHyperdriveId.toLowerCase() && commerce !== adminHyperdriveId.toLowerCase() && commerce !== (orderIntakeHyperdriveId ?? '').toLowerCase(), 'M3_HYPERDRIVE_BINDINGS_MUST_BE_DISTINCT')
  }
  assert.ok(Array.isArray(productionHyperdriveIds), 'M3_PRODUCTION_HYPERDRIVE_INVENTORY_REQUIRED')
  assert.equal(productionHyperdriveInventoryVerified, true, 'M3_PRODUCTION_HYPERDRIVE_INVENTORY_REQUIRED')
  for (const id of productionHyperdriveIds) {
    assert.match(id || '', HYPERDRIVE_ID, 'M3_PRODUCTION_HYPERDRIVE_INVENTORY_INVALID')
  }
  const productionIds = new Set(productionHyperdriveIds.map((id) => id.toLowerCase()))
  assert.ok(!productionIds.has(publicHyperdriveId.toLowerCase()), 'M3_PUBLIC_HYPERDRIVE_MUST_BE_TEST_ONLY')
  assert.ok(!productionIds.has(adminHyperdriveId.toLowerCase()), 'M3_ADMIN_HYPERDRIVE_MUST_BE_TEST_ONLY')
  if (orderIntakeHyperdriveId !== undefined) assert.ok(!productionIds.has(orderIntakeHyperdriveId.toLowerCase()), 'M3_ORDER_INTAKE_HYPERDRIVE_MUST_BE_TEST_ONLY')
  if (commerceHyperdriveId !== undefined) assert.ok(!productionIds.has(commerceHyperdriveId.toLowerCase()), 'M3_COMMERCE_HYPERDRIVE_MUST_BE_TEST_ONLY')

  assert.ok(mediaTarget && typeof mediaTarget === 'object', 'M3_PREVIEW_MEDIA_TARGET_REQUIRED')
  assert.match(String(mediaTarget.zoneId ?? ''), /^[1-9][0-9]*$/, 'M3_PREVIEW_MEDIA_ZONE_ID_REQUIRED')
  assert.match(String(mediaTarget.productionZoneId ?? ''), /^[1-9][0-9]*$/, 'M3_PRODUCTION_MEDIA_ZONE_ID_REQUIRED')
  assert.notEqual(String(mediaTarget.zoneId), String(mediaTarget.productionZoneId), 'M3_PREVIEW_MEDIA_ZONE_MUST_BE_ISOLATED')
  assert.equal(String(mediaTarget.productionZoneId), LEGACY_PRODUCTION_MEDIA_ZONE_ID, 'M3_PRODUCTION_MEDIA_ZONE_ID_MISMATCH')
  assert.ok(!PRODUCTION_STORAGE_ZONE_IDS.has(String(mediaTarget.zoneId)), 'M3_PREVIEW_MEDIA_ZONE_MUST_BE_ISOLATED')
  assert.ok(typeof mediaTarget.storageZoneName === 'string' && mediaTarget.storageZoneName.length > 0, 'M3_PREVIEW_MEDIA_ZONE_NAME_REQUIRED')
  assert.ok(!PRODUCTION_STORAGE_ZONE_NAMES.has(mediaTarget.storageZoneName), 'M3_PRODUCTION_MEDIA_ZONE_FORBIDDEN')
  assert.equal(mediaTarget.storageZoneName, APPROVED_PREVIEW_ZONE_NAME, 'M3_PREVIEW_MEDIA_ZONE_NAME_NOT_APPROVED')
  const storageHostname = assertHostname(mediaTarget.storageHostname, 'M3_PREVIEW_MEDIA_STORAGE_HOST_REQUIRED')
  assert.equal(storageHostname, APPROVED_STORAGE_HOSTNAME, 'M3_PREVIEW_MEDIA_STORAGE_HOST_NOT_APPROVED')
  const cdnHostname = assertHostname(mediaTarget.cdnHostname, 'M3_PREVIEW_MEDIA_CDN_HOST_REQUIRED')
  assert.ok(!PRODUCTION_MEDIA_HOSTS.has(cdnHostname), 'M3_PRODUCTION_MEDIA_CDN_FORBIDDEN')
  assert.match(cdnHostname, APPROVED_PREVIEW_CDN, 'M3_PREVIEW_MEDIA_CDN_NOT_APPROVED')

  const previewVars = {
    APP_ENV: 'staging',
    APP_BUILD_TARGET: 'public',
    APP_ORIGIN: FIXED_PREVIEW_ORIGIN,
    PREVIEW_NOINDEX: 'true',
    BUILD_SOURCE_SHA: sourceSha,
    PUBLIC_CATALOGUE_SOURCE: 'postgresql',
    RUNTIME_ROLE: 'staging',
    WRITE_FREEZE_MODE: 'false',
    ALLOW_ISOLATED_TEST_WRITES: 'true',
    ADMIN_TEST_DB_ROLE: 'dpg_admin_m3_test',
    PREVIEW_MEDIA_TARGET_ISOLATED: 'true',
    PREVIEW_TEST_DATABASE_ISOLATED: 'true',
    // #470 commerce v1: the TEST Preview takes guest carts/orders/quotes only when the dedicated intake binding is configured.
    ...(orderIntakeHyperdriveId !== undefined ? { PUBLIC_COMMERCE: 'on' } : {}),
    // #703 Commerce v2 on TEST/Staging only: COM-01 (read-only) needs no new binding; writes answer UNAVAILABLE until COMMERCE_DB is bound.
    COMMERCE_V2: 'on',
    ADMIN_API_URL: APPROVED_ADMIN_API_URL,
    BUNNY_STORAGE_ZONE_NAME: mediaTarget.storageZoneName,
    BUNNY_STORAGE_HOSTNAME: storageHostname,
    BUNNY_CDN_HOSTNAME: cdnHostname,
  }

  return {
    name: FIXED_PREVIEW_WORKER,
    compatibility_date: '2026-08-30',
    compatibility_flags: ['nodejs_compat'],
    main: 'combined/worker.mjs',
    workers_dev: true,
    preview_urls: true,
    no_bundle: true,
    rules: [{ type: 'ESModule', globs: ['**/*.js', '**/*.mjs'] }],
    assets: { directory: 'combined/assets', binding: 'ASSETS', not_found_handling: 'none' },
    previews: {
      vars: previewVars,
      secrets: { required: [...PREVIEW_SECRETS] },
      hyperdrive: [
        { binding: 'PUBLIC_DB', id: publicHyperdriveId },
        { binding: 'HYPERDRIVE_ADMIN_NO_CACHE', id: adminHyperdriveId },
        ...(orderIntakeHyperdriveId !== undefined ? [{ binding: 'ORDER_INTAKE_DB', id: orderIntakeHyperdriveId }] : []),
        ...(commerceHyperdriveId !== undefined ? [{ binding: 'COMMERCE_DB', id: commerceHyperdriveId }] : []),
      ],
      images: { binding: 'IMAGES' },
      services: [],
      durable_objects: { bindings: [] },
      observability: {
        enabled: true,
        redact_query_string: true,
        logs: { enabled: true, persist: false, invocation_logs: true },
        traces: { enabled: false, persist: false },
      },
    },
  }
}

export function validateM3FixedPreviewConfig(config, expected) {
  assert.equal(config.name, FIXED_PREVIEW_WORKER)
  assert.equal(config.main, 'combined/worker.mjs')
  assert.equal(config.preview_urls, true)
  assert.deepEqual(config.previews.hyperdrive, [
    { binding: 'PUBLIC_DB', id: expected.publicHyperdriveId },
    { binding: 'HYPERDRIVE_ADMIN_NO_CACHE', id: expected.adminHyperdriveId },
    ...(expected.orderIntakeHyperdriveId !== undefined ? [{ binding: 'ORDER_INTAKE_DB', id: expected.orderIntakeHyperdriveId }] : []),
    ...(expected.commerceHyperdriveId !== undefined ? [{ binding: 'COMMERCE_DB', id: expected.commerceHyperdriveId }] : []),
  ])
  assert.equal(config.previews.vars.APP_ORIGIN, FIXED_PREVIEW_ORIGIN)
  assert.equal(config.previews.vars.BUILD_SOURCE_SHA, expected.sourceSha)
  assert.equal(config.previews.vars.PREVIEW_NOINDEX, 'true')
  assert.equal(config.previews.vars.COMMERCE_V2, 'on', 'M3_COMMERCE_V2_FLAG_REQUIRED')
  assert.equal(config.previews.vars.PUBLIC_CATALOGUE_SOURCE, 'postgresql')
  assert.equal(config.previews.vars.ADMIN_TEST_DB_ROLE, 'dpg_admin_m3_test')
  assert.equal(config.previews.vars.PREVIEW_MEDIA_TARGET_ISOLATED, 'true')
  assert.equal(config.previews.vars.ADMIN_API_URL, APPROVED_ADMIN_API_URL, 'M3_ADMIN_API_URL_NOT_APPROVED')
  assert.ok(!config.previews.vars.ADMIN_API_URL.includes('bonxyxluzlxfkdetryoo'), 'M3_ADMIN_API_PRODUCTION_REF_FORBIDDEN')
  assert.equal(config.previews.vars.PREVIEW_TEST_DATABASE_ISOLATED, 'true', 'M3_PREVIEW_TEST_DATABASE_FLAG_REQUIRED')
  assert.equal(config.previews.vars.BUNNY_STORAGE_ZONE_NAME, APPROVED_PREVIEW_ZONE_NAME, 'M3_PREVIEW_MEDIA_ZONE_NAME_NOT_APPROVED')
  assert.equal(config.previews.vars.BUNNY_STORAGE_HOSTNAME, APPROVED_STORAGE_HOSTNAME, 'M3_PREVIEW_MEDIA_STORAGE_HOST_NOT_APPROVED')
  assert.match(config.previews.vars.BUNNY_CDN_HOSTNAME, APPROVED_PREVIEW_CDN, 'M3_PREVIEW_MEDIA_CDN_NOT_APPROVED')
  assert.ok(!PRODUCTION_MEDIA_HOSTS.has(config.previews.vars.BUNNY_CDN_HOSTNAME), 'M3_PRODUCTION_MEDIA_CDN_FORBIDDEN')
  assert.deepEqual(config.previews.images, { binding: 'IMAGES' }, 'M3_PREVIEW_IMAGES_BINDING_REQUIRED')
  assert.equal(config.previews.observability.redact_query_string, true)
  assert.equal(config.previews.observability.logs.persist, false)

  const productionProperties = ['vars', 'secrets', 'hyperdrive', 'services', 'durable_objects', 'observability']
  for (const property of productionProperties) assert.equal(property in config, false, `M3_PREVIEW_ONLY_CONFIG_REQUIRED:${property}`)
  return true
}

/** Hyperdrive bindings an assembled artifact declares (ids come from `m3-artifact.json`). The order-intake binding exists only
 * when the artifact carries it; publication and read-back must expect exactly this set (issue #446). */
export function expectedHyperdriveBindings(meta) {
  const h = meta?.hyperdrive ?? {}
  return [
    { name: 'PUBLIC_DB', id: h.public?.id },
    { name: 'HYPERDRIVE_ADMIN_NO_CACHE', id: h.admin?.id },
    ...(h.orderIntake?.id ? [{ name: 'ORDER_INTAKE_DB', id: h.orderIntake.id }] : []),
    ...(h.commerce?.id ? [{ name: 'COMMERCE_DB', id: h.commerce.id }] : []),
  ]
}

/**
 * Runtime (non-Preview) wrangler config for the staging-only Worker that carries Combined Staging (#670, Owner decision 2026-12-08).
 * Derived ONLY from a validated Preview config, so the TEST bindings, vars and media isolation are exactly the reviewed ones; the sole
 * differences are the Worker name and APP_ORIGIN. It can never name the Production Worker, and it is validated again before every use.
 */
export function stagingWorkerConfigFromPreview(previewConfig) {
  assert.equal(previewConfig.name, FIXED_PREVIEW_WORKER, 'M3_PREVIEW_CONFIG_REQUIRED')
  const preview = previewConfig.previews
  return {
    name: STAGING_WORKER,
    compatibility_date: previewConfig.compatibility_date,
    compatibility_flags: previewConfig.compatibility_flags,
    main: previewConfig.main,
    workers_dev: true,
    preview_urls: false,
    no_bundle: true,
    rules: previewConfig.rules,
    assets: previewConfig.assets,
    vars: { ...preview.vars, APP_ORIGIN: STAGING_WORKER_ORIGIN },
    hyperdrive: preview.hyperdrive.map(({ binding, id }) => ({ binding, id })),
    images: preview.images,
    observability: preview.observability,
  }
}

export function validateStagingWorkerConfig(config, expected) {
  assert.equal(config.name, STAGING_WORKER, 'M3_STAGING_WORKER_NAME_REQUIRED')
  assert.notEqual(config.name, FIXED_PREVIEW_WORKER, 'M3_STAGING_WORKER_MUST_NOT_BE_PRODUCTION')
  assert.equal(config.main, 'combined/worker.mjs')
  assert.equal(config.workers_dev, true)
  assert.equal(config.preview_urls, false)
  assert.deepEqual(config.hyperdrive, [
    { binding: 'PUBLIC_DB', id: expected.publicHyperdriveId },
    { binding: 'HYPERDRIVE_ADMIN_NO_CACHE', id: expected.adminHyperdriveId },
    ...(expected.orderIntakeHyperdriveId !== undefined ? [{ binding: 'ORDER_INTAKE_DB', id: expected.orderIntakeHyperdriveId }] : []),
    ...(expected.commerceHyperdriveId !== undefined ? [{ binding: 'COMMERCE_DB', id: expected.commerceHyperdriveId }] : []),
  ])
  for (const hd of config.hyperdrive) assert.ok(!(expected.productionHyperdriveIds ?? []).map((id) => id.toLowerCase()).includes(hd.id.toLowerCase()), 'M3_PRODUCTION_HYPERDRIVE_REUSE_FORBIDDEN')
  assert.equal(config.vars.APP_ORIGIN, STAGING_WORKER_ORIGIN)
  assert.equal(config.vars.APP_ENV, 'staging')
  assert.equal(config.vars.BUILD_SOURCE_SHA, expected.sourceSha)
  assert.equal(config.vars.PREVIEW_NOINDEX, 'true')
  assert.equal(config.vars.PUBLIC_CATALOGUE_SOURCE, 'postgresql')
  assert.equal(config.vars.ADMIN_TEST_DB_ROLE, 'dpg_admin_m3_test')
  assert.equal(config.vars.PREVIEW_MEDIA_TARGET_ISOLATED, 'true')
  assert.equal(config.vars.PREVIEW_TEST_DATABASE_ISOLATED, 'true')
  assert.equal(config.vars.ADMIN_API_URL, APPROVED_ADMIN_API_URL, 'M3_ADMIN_API_URL_NOT_APPROVED')
  assert.ok(!config.vars.ADMIN_API_URL.includes('bonxyxluzlxfkdetryoo'), 'M3_ADMIN_API_PRODUCTION_REF_FORBIDDEN')
  assert.equal(config.vars.BUNNY_STORAGE_ZONE_NAME, APPROVED_PREVIEW_ZONE_NAME, 'M3_PREVIEW_MEDIA_ZONE_NAME_NOT_APPROVED')
  assert.equal(config.vars.BUNNY_STORAGE_HOSTNAME, APPROVED_STORAGE_HOSTNAME, 'M3_PREVIEW_MEDIA_STORAGE_HOST_NOT_APPROVED')
  assert.match(config.vars.BUNNY_CDN_HOSTNAME, APPROVED_PREVIEW_CDN, 'M3_PREVIEW_MEDIA_CDN_NOT_APPROVED')
  assert.ok(!PRODUCTION_MEDIA_HOSTS.has(config.vars.BUNNY_CDN_HOSTNAME), 'M3_PRODUCTION_MEDIA_CDN_FORBIDDEN')
  assert.deepEqual(config.images, { binding: 'IMAGES' })
  assert.deepEqual(config.assets, { directory: 'combined/assets', binding: 'ASSETS', not_found_handling: 'none' })
  assert.equal(config.observability.redact_query_string, true)
  assert.equal(config.observability.logs.persist, false)
  for (const forbidden of ['previews', 'routes', 'route', 'services', 'durable_objects', 'kv_namespaces', 'd1_databases', 'r2_buckets', 'queues', 'triggers']) assert.equal(forbidden in config, false, `M3_STAGING_WORKER_CONFIG_FORBIDS:${forbidden}`)
  return true
}
