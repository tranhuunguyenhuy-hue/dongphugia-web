import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain ESM modules
import { createM3FixedPreviewConfig, stagingWorkerConfigFromPreview, validateStagingWorkerConfig } from './m3-fixed-preview-config.mjs'
// @ts-expect-error plain ESM module
import { STAGING_WORKER, STAGING_WORKER_ORIGIN, FIXED_PREVIEW_WORKER, isStagingOrigin } from '../../apps/public/src/config/fixed-preview.mjs'
// @ts-expect-error plain ESM module
import { liveStagingSha, isCombinedStagingIdentity } from '../release/lib.mjs'

const publisher = readFileSync('scripts/app-foundation/publish-m3-staging-worker.mjs', 'utf8')
const workflow = readFileSync('.github/workflows/v1-fixed-preview.yml', 'utf8')
const adminUat = readFileSync('scripts/release/admin-uat.mjs', 'utf8')
const sha = 'a'.repeat(40)
const ids = { publicHyperdriveId: '948e4215eca5477f8f2f026b27e5d165', adminHyperdriveId: '9f81135c71ef4f74b144e544b62ca67e', orderIntakeHyperdriveId: '0f615c39a036418ca9fff2bdcd0d1486' }
const previewConfig = () => createM3FixedPreviewConfig({ sourceSha: sha, ...ids, productionHyperdriveIds: ['905f5791e9d84cf285f7533b92d03f49'], productionHyperdriveInventoryVerified: true,
  mediaTarget: { zoneId: '2222222', productionZoneId: '1454608', storageZoneName: 'dpg-media-staging', storageHostname: 'sg.storage.bunnycdn.com', cdnHostname: 'dpg-media-staging.b-cdn.net' } })

describe('Combined Staging on the staging-only Worker (#670, Owner decision 2026-12-08)', () => {
  it('derives the runtime config from the validated Preview config: same TEST bindings, only name and origin differ', () => {
    const preview = previewConfig(), config = stagingWorkerConfigFromPreview(preview)
    expect(validateStagingWorkerConfig(config, { sourceSha: sha, ...ids, productionHyperdriveIds: ['905f5791e9d84cf285f7533b92d03f49'] })).toBe(true)
    expect(config.name).toBe(STAGING_WORKER)
    expect(config.name).not.toBe(FIXED_PREVIEW_WORKER)
    expect(config.vars.APP_ORIGIN).toBe(STAGING_WORKER_ORIGIN)
    expect(config.vars.PREVIEW_NOINDEX).toBe('true')
    expect(config.hyperdrive).toEqual(preview.previews.hyperdrive)
    expect('previews' in config).toBe(false)
  })
  it('fails closed on a Production name, a Production Hyperdrive, a wrong origin or any route / custom resource', () => {
    const good = () => stagingWorkerConfigFromPreview(previewConfig())
    const expected = { sourceSha: sha, ...ids, productionHyperdriveIds: ['905f5791e9d84cf285f7533b92d03f49'] }
    expect(() => validateStagingWorkerConfig({ ...good(), name: FIXED_PREVIEW_WORKER }, expected)).toThrow()
    expect(() => validateStagingWorkerConfig({ ...good(), vars: { ...good().vars, APP_ORIGIN: 'https://www.dongphugia.vn' } }, expected)).toThrow()
    expect(() => validateStagingWorkerConfig({ ...good(), hyperdrive: [{ binding: 'PUBLIC_DB', id: '905f5791e9d84cf285f7533b92d03f49' }, ...good().hyperdrive.slice(1)] }, expected)).toThrow()
    expect(() => validateStagingWorkerConfig({ ...good(), routes: [{ pattern: 'www.dongphugia.vn/*' }] }, expected)).toThrow('M3_STAGING_WORKER_CONFIG_FORBIDS:routes')
    expect(() => validateStagingWorkerConfig({ ...good(), vars: { ...good().vars, PREVIEW_NOINDEX: 'false' } }, expected)).toThrow()
  })
  it('the publisher never reads or writes Cloudflare Access, never deploys Production, and rolls back on any failure after the deploy', () => {
    expect(publisher).not.toMatch(/access\/(apps|service_tokens|policies)/)
    expect(publisher).not.toMatch(/CF-Access-Client/)
    expect(publisher).toContain("'deploy', '--config', runtimeConfigPath, '--name', STAGING_WORKER")
    expect(publisher).not.toMatch(/cf\(`\/workers\/scripts\/\$\{FIXED_PREVIEW_WORKER\}[^)]*,\s*'(POST|PUT|PATCH|DELETE)'/)
    expect(publisher).not.toContain("'--name', FIXED_PREVIEW_WORKER")
    expect(publisher).toContain('M3_STAGING_WORKER_MUST_HAVE_NO_CUSTOM_DOMAIN')
    expect(publisher).toContain('M3_STAGING_WORKER_HAS_PRODUCTION_BINDING')
    expect(publisher).toContain('M3_PRODUCTION_CHANGED_STOP')
    expect(publisher).toContain('await rollbackStaging(')
    expect(publisher).toContain('M3_STAGING_BINDING_SET_MISMATCH')
    expect(publisher).toContain('M3_ADMIN_API_UNAUTHENTICATED_REQUIRED')
    expect(publisher).toContain('M3_PUBLIC_NOINDEX_REQUIRED')
    expect(publisher).toContain('M3_ADMIN_ANONYMOUS_WRITE_DENIED_REQUIRED')
  })
  it('the workflow publishes Combined Staging with the staging-Worker publisher and the Admin UAT no longer manages Access', () => {
    expect(workflow).toContain('scripts/app-foundation/publish-m3-staging-worker.mjs')
    expect(workflow).not.toContain('scripts/app-foundation/publish-m3-fixed-preview.mjs')
    expect(adminUat).toContain("dongphugia-public-staging.tranhuunguyenhuy.workers.dev")
    expect(adminUat).not.toMatch(/access\/(apps|service_tokens)|CF-Access|cf-access/)
  })
  it('accepts exactly the legacy preview origin and the staging-only Worker origin, nothing else', () => {
    expect(isStagingOrigin(STAGING_WORKER_ORIGIN)).toBe(true)
    expect(isStagingOrigin('https://staging-dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev')).toBe(true)
    for (const o of ['https://www.dongphugia.vn', 'https://dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev', 'https://evil-dongphugia-public-staging.tranhuunguyenhuy.workers.dev', 'http://dongphugia-public-staging.tranhuunguyenhuy.workers.dev']) expect(isStagingOrigin(o)).toBe(false)
  })
  it('live Staging identity is read from the ACTIVE deployment of the staging Worker, and only that Worker', async () => {
    const v = 'b0000000-0000-4000-8000-000000000001'
    const request = async (path: string) => path.endsWith('/deployments')
      ? { deployments: [{ id: 'd1', created_on: '2026-12-08T00:00:00Z', versions: [{ version_id: v, percentage: 100 }] }] }
      : { annotations: { 'workers/tag': sha, 'workers/message': `M3 Admin ${sha}` } }
    const live = await liveStagingSha(request)
    expect(isCombinedStagingIdentity(live, sha)).toBe(true)
    expect(live.deploymentId).toBe('d1')
    await expect(liveStagingSha(request, FIXED_PREVIEW_WORKER)).rejects.toThrow('STAGING_WORKER_IDENTITY_FORBIDDEN')
    await expect(liveStagingSha(async () => ({ deployments: [{ id: 'd', created_on: 'x', versions: [{ version_id: v, percentage: 50 }, { version_id: v, percentage: 50 }] }] }))).rejects.toThrow('STAGING_DEPLOYMENT_UNKNOWN')
  })
})
