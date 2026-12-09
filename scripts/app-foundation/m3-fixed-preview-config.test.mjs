import { describe, expect, it } from 'vitest'
import {
  createM3FixedPreviewConfig,
  expectedHyperdriveBindings,
  validateM3FixedPreviewConfig,
} from './m3-fixed-preview-config.mjs'

const sourceSha = 'a'.repeat(40)
const publicId = '1'.repeat(32)
const adminId = '2'.repeat(32)
const productionId = '3'.repeat(32)
const intakeId = '4'.repeat(32)
const mediaTarget = {
  zoneId: 1900001,
  productionZoneId: 1454608,
  storageZoneName: 'dpg-media-staging',
  storageHostname: 'sg.storage.bunnycdn.com',
  cdnHostname: 'dpg-media-staging.b-cdn.net',
}

function create(overrides = {}) {
  return createM3FixedPreviewConfig({
    sourceSha,
    publicHyperdriveId: publicId,
    adminHyperdriveId: adminId,
    productionHyperdriveIds: [productionId],
    productionHyperdriveInventoryVerified: true,
    mediaTarget,
    ...overrides,
  })
}

describe('M3 fixed Preview configuration', () => {
  it('configures two distinct TEST Hyperdrives and Preview-only secrets, vars, and redaction', () => {
    const config = create()

    expect(validateM3FixedPreviewConfig(config, { sourceSha, publicHyperdriveId: publicId, adminHyperdriveId: adminId })).toBe(true)
    expect(config.previews.secrets.required).toEqual(['ADMIN_PREVIEW_MEDIA_KEY', 'REVALIDATE_SECRET', 'ADMIN_API_HMAC_SECRET'])
    expect(config.previews.observability).toMatchObject({
      enabled: true,
      redact_query_string: true,
      logs: { enabled: true, invocation_logs: true, persist: false },
      traces: { enabled: false, persist: false },
    })
    expect(config.previews.images).toEqual({ binding: 'IMAGES' })
    expect(config).not.toHaveProperty('images')
    expect(config.previews.vars).not.toHaveProperty('PUBLIC_CATALOGUE_CHECKPOINT')
    expect(config).not.toHaveProperty('vars')
    expect(config).not.toHaveProperty('hyperdrive')
  })

  it('the legacy order-intake binding and PUBLIC_COMMERCE flag are retired: the transport Hyperdrive is bound once, as COMMERCE_DB (#703)', () => {
    const without = create()
    expect(without.previews.hyperdrive.map((h) => h.binding)).toEqual(['PUBLIC_DB', 'HYPERDRIVE_ADMIN_NO_CACHE'])
    expect(without.previews.vars.PUBLIC_COMMERCE).toBeUndefined()
    // a stale caller still passing the old option cannot re-introduce the binding: it is ignored, never emitted
    const stale = create({ orderIntakeHyperdriveId: intakeId, commerceHyperdriveId: intakeId })
    expect(stale.previews.hyperdrive.map((h) => h.binding)).toEqual(['PUBLIC_DB', 'HYPERDRIVE_ADMIN_NO_CACHE', 'COMMERCE_DB'])
    expect(stale.previews.vars.PUBLIC_COMMERCE).toBeUndefined()
    expect(JSON.stringify(stale)).not.toContain('ORDER_INTAKE_DB')
    expect(stale.previews.hyperdrive.filter((h) => h.id === intakeId)).toHaveLength(1)   // no duplicate binding of the same Hyperdrive
    expect(stale).not.toHaveProperty('hyperdrive')
  })

  it.each([
    ['same Public and Admin Hyperdrive', { adminHyperdriveId: publicId }, 'M3_HYPERDRIVE_BINDINGS_MUST_BE_DISTINCT'],
    ['Production Public Hyperdrive', { publicHyperdriveId: productionId }, 'M3_PUBLIC_HYPERDRIVE_MUST_BE_TEST_ONLY'],
    ['Production Admin Hyperdrive', { adminHyperdriveId: productionId }, 'M3_ADMIN_HYPERDRIVE_MUST_BE_TEST_ONLY'],
    ['unverified Production binding inventory', { productionHyperdriveIds: [], productionHyperdriveInventoryVerified: false }, 'M3_PRODUCTION_HYPERDRIVE_INVENTORY_REQUIRED'],
    ['shared Bunny zone', { mediaTarget: { ...mediaTarget, zoneId: mediaTarget.productionZoneId } }, 'M3_PREVIEW_MEDIA_ZONE_MUST_BE_ISOLATED'],
    ['Production Bunny CDN', { mediaTarget: { ...mediaTarget, cdnHostname: 'cdn.dongphugia.vn' } }, 'M3_PRODUCTION_MEDIA_CDN_FORBIDDEN'],
    ['Production product pull zone host', { mediaTarget: { ...mediaTarget, cdnHostname: 'dpg-products.b-cdn.net' } }, 'M3_PRODUCTION_MEDIA_CDN_FORBIDDEN'],
    ['unapproved CDN host', { mediaTarget: { ...mediaTarget, cdnHostname: 'attacker.example.test' } }, 'M3_PREVIEW_MEDIA_CDN_NOT_APPROVED'],
    ['unapproved storage hostname', { mediaTarget: { ...mediaTarget, storageHostname: 'ny.storage.bunnycdn.com' } }, 'M3_PREVIEW_MEDIA_STORAGE_HOST_NOT_APPROVED'],
    ['Production storage zone name', { mediaTarget: { ...mediaTarget, storageZoneName: 'dpg-products' } }, 'M3_PRODUCTION_MEDIA_ZONE_FORBIDDEN'],
    ['arbitrary storage zone name', { mediaTarget: { ...mediaTarget, storageZoneName: 'other-zone' } }, 'M3_PREVIEW_MEDIA_ZONE_NAME_NOT_APPROVED'],
    ['known Production zone ID reused', { mediaTarget: { ...mediaTarget, zoneId: 1741127 } }, 'M3_PREVIEW_MEDIA_ZONE_MUST_BE_ISOLATED'],
    ['wrong declared Production zone ID', { mediaTarget: { ...mediaTarget, productionZoneId: 402 } }, 'M3_PRODUCTION_MEDIA_ZONE_ID_MISMATCH'],
  ])('rejects %s', (_label, overrides, message) => {
    expect(() => create(overrides)).toThrow(message)
  })

  it('Commerce v2 (#703): the Staging flag is always on; the dedicated COMMERCE_DB Hyperdrive is optional, distinct and TEST-only', () => {
    const commerceId = 'c0ffee00c0ffee00c0ffee00c0ffee00'
    expect(create().previews.vars.COMMERCE_V2).toBe('on')
    expect(create().previews.hyperdrive.map((h) => h.binding)).not.toContain('COMMERCE_DB')
    const withCommerce = create({ commerceHyperdriveId: commerceId })
    expect(withCommerce.previews.hyperdrive.at(-1)).toEqual({ binding: 'COMMERCE_DB', id: commerceId })
    expect(validateM3FixedPreviewConfig(withCommerce, { sourceSha, publicHyperdriveId: publicId, adminHyperdriveId: adminId, commerceHyperdriveId: commerceId })).toBe(true)
    expect(() => validateM3FixedPreviewConfig(withCommerce, { sourceSha, publicHyperdriveId: publicId, adminHyperdriveId: adminId })).toThrow()
    expect(() => create({ commerceHyperdriveId: publicId })).toThrow('M3_HYPERDRIVE_BINDINGS_MUST_BE_DISTINCT')
    expect(() => create({ commerceHyperdriveId: adminId })).toThrow('M3_HYPERDRIVE_BINDINGS_MUST_BE_DISTINCT')
    expect(() => create({ commerceHyperdriveId: productionId })).toThrow('M3_COMMERCE_HYPERDRIVE_MUST_BE_TEST_ONLY')
    expect(() => create({ commerceHyperdriveId: 'xyz' })).toThrow('M3_COMMERCE_TEST_HYPERDRIVE_REQUIRED')
    expect(expectedHyperdriveBindings({ hyperdrive: { public: { id: publicId }, admin: { id: adminId }, commerce: { id: commerceId } } }).map((b) => b.name)).toEqual(['PUBLIC_DB', 'HYPERDRIVE_ADMIN_NO_CACHE', 'COMMERCE_DB'])
  })

  it('derives the expected deployed Hyperdrive set from the artifact metadata (publisher parity)', () => {
    const meta = { hyperdrive: { public: { id: publicId }, admin: { id: adminId } } }
    expect(expectedHyperdriveBindings(meta)).toEqual([{ name: 'PUBLIC_DB', id: publicId }, { name: 'HYPERDRIVE_ADMIN_NO_CACHE', id: adminId }])
    // old artifact metadata that still carries an orderIntake entry never yields an ORDER_INTAKE_DB expectation
    expect(expectedHyperdriveBindings({ hyperdrive: { ...meta.hyperdrive, orderIntake: { id: intakeId } } }).map((b) => b.name)).toEqual(['PUBLIC_DB', 'HYPERDRIVE_ADMIN_NO_CACHE'])
    // The publisher validates the same config the assembler emitted: bindings in the config and in the metadata must agree.
    const withCommerce = { hyperdrive: { ...meta.hyperdrive, commerce: { id: intakeId } } }
    const config = create({ commerceHyperdriveId: intakeId })
    expect(config.previews.hyperdrive.map((b) => ({ name: b.binding, id: b.id }))).toEqual(expectedHyperdriveBindings(withCommerce))
  })
})
