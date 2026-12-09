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

  it('adds the dedicated TEST order-intake Hyperdrive only when supplied (#446)', () => {
    const without = create()
    expect(without.previews.hyperdrive.map((h) => h.binding)).toEqual(['PUBLIC_DB', 'HYPERDRIVE_ADMIN_NO_CACHE'])
    const withIntake = create({ orderIntakeHyperdriveId: intakeId })
    expect(withIntake.previews.hyperdrive.at(-1)).toEqual({ binding: 'ORDER_INTAKE_DB', id: intakeId })
    expect(withIntake.previews.vars.PUBLIC_COMMERCE).toBe('on')                       // #470 commerce v1: the flag exists only together with the intake binding
    expect(create({}).previews.vars.PUBLIC_COMMERCE).toBeUndefined()
    expect(validateM3FixedPreviewConfig(withIntake, { sourceSha, publicHyperdriveId: publicId, adminHyperdriveId: adminId, orderIntakeHyperdriveId: intakeId })).toBe(true)
    expect(() => validateM3FixedPreviewConfig(withIntake, { sourceSha, publicHyperdriveId: publicId, adminHyperdriveId: adminId })).toThrow()
    expect(withIntake).not.toHaveProperty('hyperdrive')
  })

  it.each([
    ['order-intake equal to Public', { orderIntakeHyperdriveId: publicId }, 'M3_HYPERDRIVE_BINDINGS_MUST_BE_DISTINCT'],
    ['order-intake equal to Admin', { orderIntakeHyperdriveId: adminId }, 'M3_HYPERDRIVE_BINDINGS_MUST_BE_DISTINCT'],
    ['Production order-intake Hyperdrive', { orderIntakeHyperdriveId: productionId }, 'M3_ORDER_INTAKE_HYPERDRIVE_MUST_BE_TEST_ONLY'],
    ['malformed order-intake id', { orderIntakeHyperdriveId: 'xyz' }, 'M3_ORDER_INTAKE_TEST_HYPERDRIVE_REQUIRED'],
  ])('rejects %s', (_label, overrides, message) => {
    expect(() => create(overrides)).toThrow(message)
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
    expect(() => create({ orderIntakeHyperdriveId: intakeId, commerceHyperdriveId: intakeId })).toThrow('M3_HYPERDRIVE_BINDINGS_MUST_BE_DISTINCT')
    expect(() => create({ commerceHyperdriveId: productionId })).toThrow('M3_COMMERCE_HYPERDRIVE_MUST_BE_TEST_ONLY')
    expect(() => create({ commerceHyperdriveId: 'xyz' })).toThrow('M3_COMMERCE_TEST_HYPERDRIVE_REQUIRED')
    expect(expectedHyperdriveBindings({ hyperdrive: { public: { id: publicId }, admin: { id: adminId }, commerce: { id: commerceId } } }).map((b) => b.name)).toEqual(['PUBLIC_DB', 'HYPERDRIVE_ADMIN_NO_CACHE', 'COMMERCE_DB'])
  })

  it('derives the expected deployed Hyperdrive set from the artifact metadata (publisher parity, #446)', () => {
    const meta = { hyperdrive: { public: { id: publicId }, admin: { id: adminId } } }
    expect(expectedHyperdriveBindings(meta)).toEqual([{ name: 'PUBLIC_DB', id: publicId }, { name: 'HYPERDRIVE_ADMIN_NO_CACHE', id: adminId }])
    const withIntake = { hyperdrive: { ...meta.hyperdrive, orderIntake: { id: intakeId } } }
    expect(expectedHyperdriveBindings(withIntake).map((b) => b.name)).toEqual(['PUBLIC_DB', 'HYPERDRIVE_ADMIN_NO_CACHE', 'ORDER_INTAKE_DB'])
    // The publisher validates the same config the assembler emitted: bindings in the config and in the metadata must agree.
    const config = create({ orderIntakeHyperdriveId: intakeId })
    expect(config.previews.hyperdrive.map((b) => ({ name: b.binding, id: b.id }))).toEqual(expectedHyperdriveBindings(withIntake))
  })
})
