// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { CLEAN_PUBLIC_ENV_KEYS, cleanHostDecision, createProductionAdminWorker, productionPublicEnvironment } from '../../apps/public/m4-production-dispatch.mjs'
import { composeProductionEntry } from './build-production-admin-worker.mts'
import { PRODUCTION_PUBLIC_HYPERDRIVE_ID, productionCleanConfig } from './build-production-clean-worker.mts'

const SHA = 'a'.repeat(40)
const read = (file: string) => readFileSync(file, 'utf8')
const media = { zone: 'dpg-products', storageHost: 'sg.storage.bunnycdn.com' }

describe('#670 Production Clean renderer: config', () => {
  it('targets the one Production Worker with the existing read-only Hyperdrive and none of the legacy price/commerce flags', () => {
    const config = productionCleanConfig({ hyperdriveId: PRODUCTION_PUBLIC_HYPERDRIVE_ID, media })
    expect(config.name).toBe('dongphugia-v1-public-production')
    expect(config.main).toBe('worker/m4-entry.mjs')
    expect(config.hyperdrive).toEqual([{ binding: 'PUBLIC_DB', id: '905f5791e9d84cf285f7533b92d03f49' }])
    expect(config.vars).toMatchObject({ APP_ENV: 'production', APP_BUILD_TARGET: 'public', APP_ORIGIN: 'https://www.dongphugia.vn', DATA_SOURCE: 'production', PUBLIC_CATALOGUE_SOURCE: 'postgresql', BUNNY_CDN_HOSTNAME: 'dpg-products.b-cdn.net' })
    expect(Object.keys(config.vars).some((name) => /PUBLIC_CANONICAL|PUBLIC_COMMERCE|PREVIEW_NOINDEX|PUBLIC_SERIES|SECRET|KEY|TOKEN|PASSWORD|DATABASE/i.test(name))).toBe(false)
    expect(config.images).toEqual({ binding: 'IMAGES' })
    expect(config.preview_urls).toBe(true)
    expect(config.assets.run_worker_first).toEqual(expect.arrayContaining(['/uudaicuoinam2026', '/admin-next/api/*', '/api/upload-image']))
  })
  it('refuses any other Hyperdrive, media zone or storage host', () => {
    expect(() => productionCleanConfig({ hyperdriveId: '9f81135c71ef4f74b144e544b62ca67e', media })).toThrow('M4_CLEAN_HYPERDRIVE_INVALID') // the TEST public Hyperdrive id family
    expect(() => productionCleanConfig({ hyperdriveId: 'x', media })).toThrow()
    expect(() => productionCleanConfig({ hyperdriveId: PRODUCTION_PUBLIC_HYPERDRIVE_ID, media: { ...media, zone: 'A b' } })).toThrow('M4_MEDIA_ZONE_INVALID')
    expect(() => productionCleanConfig({ hyperdriveId: PRODUCTION_PUBLIC_HYPERDRIVE_ID, media: { ...media, storageHost: 'evil.example' } })).toThrow('M4_MEDIA_STORAGE_HOST_INVALID')
  })
})

describe('#670 Production Clean renderer: entry and isolation', () => {
  const clean = () => composeProductionEntry({
    template: read('apps/public/worker.m4-production-clean.template.mjs'), envelope: read('apps/public/m3-admin-envelope.mjs'), gateway: read('apps/public/m3-admin-gateway.mjs'),
    upload: read('apps/public/m4-admin-upload.mjs'), dispatch: read('apps/public/m4-production-dispatch.mjs'), sourceSha: SHA,
    importLine: "import { createProductionAdminWorker, CLEAN_PUBLIC_ENV_KEYS } from './m4-production-dispatch.mjs'\n", publicModule: './public.js',
  })
  it('composes one self-contained entry that loads the Clean bundle lazily and exports only the handler', () => {
    const entry = clean()
    expect(entry).toContain("import('./public.js')")
    expect(entry).not.toMatch(/from '\.\.?\//)
    expect(entry).toContain(SHA)
    expect(entry).not.toContain('__M4_BUILD_SOURCE_SHA__')
    expect(entry.match(/^export /gm)).toEqual(['export '])
    expect(entry).toMatch(/export default createProductionAdminWorker\(/)
  })
  it('the legacy template is unaffected by the new options (default whitelist, no stamping)', async () => {
    expect(productionPublicEnvironment({ APP_ENV: 'production', DATA_SOURCE: 'production' })).toEqual({ APP_ENV: 'production' })
    const seen: Record<string, unknown> = {}
    const worker = createProductionAdminWorker({ publicWorker: { fetch: vi.fn(async (_r: Request, env: Record<string, unknown>) => { Object.assign(seen, env); return new Response('p') }) }, sourceSha: SHA })
    const response = await worker.fetch(new Request('https://www.dongphugia.vn/'), { APP_ENV: 'production', DATA_SOURCE: 'production', ADMIN_API_HMAC_SECRET: 'x'.repeat(40) }, {})
    expect(response.headers.get('x-dpg-source-sha')).toBeNull()
    expect(seen).toEqual({ APP_ENV: 'production' })
  })
  it('the clean entry passes DATA_SOURCE (and never an Admin secret) to Public and stamps the exact build SHA', async () => {
    const seen: Record<string, unknown> = {}
    const worker = createProductionAdminWorker({ publicWorker: { fetch: vi.fn(async (_r: Request, env: Record<string, unknown>) => { Object.assign(seen, env); return new Response('p') }) }, sourceSha: SHA, publicEnvKeys: CLEAN_PUBLIC_ENV_KEYS, stampPublicSourceSha: true })
    const response = await worker.fetch(new Request('https://www.dongphugia.vn/'), { APP_ENV: 'production', DATA_SOURCE: 'production', ADMIN_API_HMAC_SECRET: 'x'.repeat(40), ADMIN_PRODUCTION_MEDIA_KEY: 'k'.repeat(20) }, {})
    expect(seen).toEqual({ APP_ENV: 'production', DATA_SOURCE: 'production' })
    expect(response.headers.get('x-dpg-source-sha')).toBe(SHA)
    expect(await response.text()).toBe('p')
  })
  it('the clean entry keeps the Production host policy: apex 301 to www, noindex on workers.dev/loopback, other hosts refused', async () => {
    const seen: Record<string, unknown>[] = []
    const worker = createProductionAdminWorker({ publicWorker: { fetch: vi.fn(async (_r: Request, env: Record<string, unknown>) => { seen.push(env); return new Response('p') }) }, sourceSha: SHA, publicEnvKeys: CLEAN_PUBLIC_ENV_KEYS, stampPublicSourceSha: true, enforceCleanHosts: true })
    const env = { APP_ENV: 'production', DATA_SOURCE: 'production' }
    const apex = await worker.fetch(new Request('http://dongphugia.vn/danh-muc/T01?page=2'), env, {})
    expect(apex.status).toBe(301)
    expect(apex.headers.get('location')).toBe('https://www.dongphugia.vn/danh-muc/T01?page=2')
    expect(seen).toHaveLength(0)
    await worker.fetch(new Request('https://www.dongphugia.vn/'), env, {})
    expect(seen.at(-1)).toEqual(env)
    for (const host of ['dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev', '127.0.0.1:8793', 'localhost']) {
      await worker.fetch(new Request(`http://${host}/`), env, {})
      expect(seen.at(-1)).toEqual({ ...env, PREVIEW_NOINDEX: 'true' })
    }
    const count = seen.length
    const foreign = await worker.fetch(new Request('https://abc123-dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev/'), env, {})
    expect(foreign.status).toBe(404)
    expect(foreign.headers.get('x-robots-tag')).toContain('noindex')
    expect(seen).toHaveLength(count)
    expect(cleanHostDecision(new URL('https://evil.example/'))).toEqual({ kind: 'refuse' })
  })
  it('forwards the isolated commerce binding only to canonical Production after explicit opt-in', async () => {
    const config = productionCleanConfig({ hyperdriveId: PRODUCTION_PUBLIC_HYPERDRIVE_ID, commerceV2: true, media })
    expect(config.hyperdrive).toContainEqual({ binding: 'COMMERCE_DB', id: '8442cc2ae29f4246b7540bd3462d449f' })
    expect(config.vars).toHaveProperty('COMMERCE_V2', 'on')
    const publicFetch = vi.fn(async (_request: Request, _environment: Record<string, unknown>) => new Response('public'))
    const worker = createProductionAdminWorker({ publicWorker: { fetch: publicFetch }, sourceSha: SHA, publicEnvKeys: CLEAN_PUBLIC_ENV_KEYS, enforceCleanHosts: true })
    const env = { ...config.vars, COMMERCE_DB: { connectionString: 'postgres://synthetic.test/db' } }
    for (const [host, overrides, enabled] of [
      ['www.dongphugia.vn', {}, true], ['www.dongphugia.vn', { DATA_SOURCE: 'test' }, false],
      ['www.dongphugia.vn', { COMMERCE_V2: 'off' }, false], ['127.0.0.1', {}, false],
    ] as const) {
      await worker.fetch(new Request(`https://${host}/api/v2/session`), { ...env, ...overrides }, {})
      const forwarded = publicFetch.mock.calls.at(-1)!
      expect(Object.hasOwn(forwarded[1], 'COMMERCE_DB')).toBe(enabled)
    }
  })
  it('the clean template enables the host policy; the legacy template does not', () => {
    expect(read('apps/public/worker.m4-production-clean.template.mjs')).toContain('enforceCleanHosts: true')
    expect(read('apps/public/worker.m4-production.template.mjs')).not.toContain('enforceCleanHosts')
  })
})
