import assert from 'node:assert/strict'
import { readFile, writeFile, rm, mkdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { sanitizeM2CloudflareApiFailure, sanitizeM2CommandFailure } from './m2-public-diagnostics.mjs'
import { digestEnvironmentWorkerArtifact } from './environment-worker-artifact-digest.mjs'
import { cleanPublicApiSmoke, publicNavigationEvidence, smokeCleanPublic } from './clean-public-hosted-smoke.mjs'
import { probeAdminShell } from './m3-admin-shell-probe.mjs'
import { expectedHyperdriveBindings, stagingWorkerConfigFromPreview, validateM3FixedPreviewConfig, validateStagingWorkerConfig } from './m3-fixed-preview-config.mjs'
import { FIXED_PREVIEW_WORKER, STAGING_WORKER, STAGING_WORKER_ORIGIN } from '../../apps/public/src/config/fixed-preview.mjs'
import { isAllowedRepository, isAllowedWorkflowRef, currentRepository } from '../lib/repository-identity.mjs'
import { assertNoProductionWorkerRelease } from './production-release-busy.mjs'
import { isAllowedReleaseActor, loadPolicy } from '../release/governance-policy.mjs'

// Combined Staging publisher (#670, Owner decision 2026-12-08): ONE combined Public+Admin Worker artifact to the staging-only Worker
// `dongphugia-public-staging` (TEST bindings only, reachable without Cloudflare Access). Main-only, exact SHA, release actor (Owner, or an
// agent App under the autonomous policy). It never deploys or alters the Production Worker, never touches any Access application, policy
// or token, and rolls the staging Worker back to its previous version if anything after the deploy fails.
const ACCOUNT = 'd54f3402b9d112ab64d6135e0e3f1fb1'
const CF = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}`
let phase = 'SOURCE_PIN', secretsFile, before, previousVersionId, deployedVersionId, evidencePath
const maskedValues = []
let expectedProduction, mutationsStopped = false
const evidence = { contract: 'dpg:m3-staging-worker-publication:v1', status: 'UNKNOWN', rollbackPerformed: false, target: STAGING_WORKER, origin: STAGING_WORKER_ORIGIN }

async function cf(path, method = 'GET', body) {
  const response = await fetch(CF + path, { method, redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}) })
  if (method === 'DELETE' && response.status === 204) return null
  const value = await response.json()
  if (!response.ok || value.success !== true) {
    evidence.cloudflareApiFailure = sanitizeM2CloudflareApiFailure(method, path, response.status, value.errors)
    throw new Error(`M3_CF_API_${response.status}_${Number(value.errors?.[0]?.code) || 0}`)
  }
  return value.result
}
async function gh(path) {
  const response = await fetch(`https://api.github.com/repos/${currentRepository()}/${path}`, {
    headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(20000), redirect: 'error' })
  if (!response.ok) throw new Error('M3_GITHUB_READ_REQUIRED')
  return response.json()
}
async function assertNoProductionRelease() { await assertNoProductionWorkerRelease(gh, 'M3', evidence) }
async function health() {
  const origins = ['https://www.dongphugia.vn', 'https://dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev']
  const values = []
  for (const origin of origins) {
    const response = await fetch(origin + '/api/health', { redirect: 'manual', signal: AbortSignal.timeout(20000) })
    if (response.status !== 200) throw new Error('M3_PRODUCTION_HEALTH_REQUIRED')
    values.push({ sourceSha: response.headers.get('x-dpg-source-sha'), body: await response.json() })
  }
  assert.deepEqual(values[0], values[1], 'M3_PRODUCTION_ORIGINS_MISMATCH')
  return values[0]
}
const signature = value => JSON.stringify(value)
// Production is only READ here, before and after: any difference stops everything (the staging Worker is rolled back).
async function productionState() {
  const [deployments, settings, subdomain, state] = await Promise.all([
    cf(`/workers/scripts/${FIXED_PREVIEW_WORKER}/deployments`), cf(`/workers/scripts/${FIXED_PREVIEW_WORKER}/settings`),
    cf(`/workers/scripts/${FIXED_PREVIEW_WORKER}/subdomain`), health(),
  ])
  const active = deployments.deployments[0]
  return { deploymentId: active.id, versions: active.versions, bindingsSignature: createHash('sha256').update(signature(settings.bindings)).digest('hex'),
    settingsSignature: createHash('sha256').update(signature(settings)).digest('hex'), subdomain, ...state }
}
async function ensureProductionUnchanged() {
  const after = await productionState()
  evidence.productionAfter = after
  if (signature(after) !== signature(expectedProduction || before)) { mutationsStopped = true; throw new Error('M3_PRODUCTION_CHANGED_STOP') }
}
async function run(command, args, env) {
  return new Promise((accept, reject) => {
    const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    child.stdout.resume()
    child.stderr.on('data', chunk => { if (stderr.length < 100_000) stderr += chunk })
    child.on('error', reject)
    child.on('close', async code => {
      if (code === 0) return accept()
      if (evidencePath) await writeFile(join(resolve(evidencePath, '..'), 'command-failure.txt'), sanitizeM2CommandFailure(stderr, [...maskedValues, process.env.CLOUDFLARE_API_TOKEN]), { mode: 0o600 }).catch(() => {})
      reject(new Error('M3_CHILD_COMMAND_FAILED'))
    })
  })
}
const activeDeployment = async () => {
  const list = (await cf(`/workers/scripts/${STAGING_WORKER}/deployments`)).deployments ?? []
  const latest = list.reduce((a, d) => (!a || d.created_on > a.created_on ? d : a), null)
  assert.ok(latest && (latest.versions ?? []).length === 1 && latest.versions[0].percentage === 100, 'M3_STAGING_DEPLOYMENT_UNKNOWN')
  return { id: latest.id, versionId: latest.versions[0].version_id }
}
// Anonymous fetch: the staging Worker has no Cloudflare Access, so the smoke sees exactly what any visitor sees. A freshly deployed
// version can answer 503 while the first isolated-database connection warms: retried for a bounded time, final status still asserted.
async function plainFetch(path, _unused, init = {}) {
  const clean = (value, max) => String(value ?? '').replace(/[^A-Za-z0-9_]/g, '').slice(0, max)
  let response
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      response = await fetch(STAGING_WORKER_ORIGIN + path, { redirect: 'manual', signal: AbortSignal.timeout(20000), ...init })
    } catch (error) {
      const cause = error?.cause ?? {}
      const errors = (evidence.fetchErrors ??= [])
      if (errors.length < 30) errors.push({ path: clean(path, 80), attempt: attempt + 1, name: clean(error?.name, 40), cause: clean(cause.code ?? cause.name, 40) })
      if (attempt >= 5) throw error
      await new Promise(resolve => setTimeout(resolve, 5000))
      continue
    }
    if (response.status !== 503) break
    await new Promise(resolve => setTimeout(resolve, 5000))
  }
  return response
}
async function adminSmoke(sourceSha) {
  // Keep completed probes even when one of the later assertions fails.
  const out = evidence.adminSmoke = {}
  const shellProbe = await probeAdminShell(() => plainFetch('/admin-next/'))
  evidence.adminShellAttempts = shellProbe.attempts
  const shell = shellProbe.attempts.at(-1)
  out.shell = { status: shell.status, noindexMeta: shell.noindexMeta, attempts: shellProbe.attempts.length }
  assert.equal(shell.status, 200, 'M3_ADMIN_SHELL_REQUIRED'); assert.ok(out.shell.noindexMeta, 'M3_ADMIN_NOINDEX_REQUIRED')
  for (const path of ['/admin/login', '/admin/products', '/admin/users', '/admin/orders', '/admin/brands']) {
    const response = await plainFetch(path)
    out[path] = response.status
    assert.ok([302, 303, 307].includes(response.status) && /^\/admin-next\/?$/.test(response.headers.get('location') || ''), 'M3_LEGACY_ADMIN_REDIRECT_REQUIRED')
  }
  const forged = await plainFetch('/admin/products', null, { headers: { cookie: 'dpg-admin-session=forged' } })
  out.forgedCookie = forged.status
  assert.ok([302, 303, 307].includes(forged.status), 'M3_LEGACY_ADMIN_REDIRECT_REQUIRED')
  // Without Access the application's own authentication is the only gate: every Admin API must deny an anonymous caller.
  const me = await plainFetch('/admin-next/api/me')
  out.apiMe = me.status
  assert.equal(me.status, 401, 'M3_ADMIN_API_UNAUTHENTICATED_REQUIRED')
  const master = await plainFetch('/admin-next/api/r/brands')
  out.masterDataRoute = master.status
  assert.equal(master.status, 403, 'M3_ADMIN_MASTER_DATA_DENIED_REQUIRED')
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const write = await plainFetch('/admin-next/api/r/brands', null, { method, headers: { 'Content-Type': 'application/json' }, body: '{}' })
    out[`anonymous${method}`] = write.status
    assert.ok([401, 403, 404, 405].includes(write.status), 'M3_ADMIN_ANONYMOUS_WRITE_DENIED_REQUIRED')
  }
  const health = await plainFetch('/healthz')
  const healthSourceSha = health.headers.get('x-dpg-source-sha')
  out.health = { status: health.status, sourceSha: /^[a-f0-9]{40}$/.test(healthSourceSha ?? '') ? healthSourceSha : null }
  assert.equal(health.status, 200, 'M3_PREVIEW_HEALTH_REQUIRED')
  assert.equal(healthSourceSha, sourceSha, 'M3_PREVIEW_SOURCE_SHA_REQUIRED')
  out.healthBody = await health.json()
  // Unauthenticated Public: 200 and noindex, on every page type a visitor or crawler can reach.
  out.publicNoindex = {}
  for (const path of ['/', '/danh-muc/T01', '/bai-viet', '/robots.txt']) {
    const response = await plainFetch(path)
    out.publicNoindex[path] = { status: response.status, robots: response.headers.get('x-robots-tag') }
    assert.equal(response.status, 200, 'M3_PUBLIC_ANONYMOUS_200_REQUIRED')
    assert.match(response.headers.get('x-robots-tag') ?? '', /noindex/i, 'M3_PUBLIC_NOINDEX_REQUIRED')
  }
}
async function rollbackStaging(reason) {
  if (!previousVersionId || !deployedVersionId || previousVersionId === deployedVersionId) return
  try {
    await cf(`/workers/scripts/${STAGING_WORKER}/deployments`, 'POST', { strategy: 'percentage', versions: [{ version_id: previousVersionId, percentage: 100 }], annotations: { 'workers/message': `rollback after ${reason}` } })
    evidence.rollbackPerformed = true
  } catch { evidence.rollbackFailed = true; process.exitCode = 1 }
}
async function main() {
  assert.equal(process.env.GITHUB_ACTIONS, 'true')
  assert.equal(process.env.GITHUB_REF, 'refs/heads/main')
  assert.ok(isAllowedRepository(process.env.GITHUB_REPOSITORY), 'REPOSITORY_IDENTITY_INVALID')
  assert.ok(isAllowedWorkflowRef(process.env.GITHUB_WORKFLOW_REF, 'v1-fixed-preview.yml'), 'WORKFLOW_REF_INVALID')
  assert.ok(isAllowedReleaseActor(process.env.GITHUB_ACTOR, loadPolicy()), 'RELEASE_ACTOR_NOT_ALLOWED')
  assert.equal(process.env.CLOUDFLARE_ACCOUNT_ID, ACCOUNT)
  assert.ok(process.env.CLOUDFLARE_API_TOKEN, 'M3_PREVIEW_PUBLISHER_TOKEN_REQUIRED')
  assert.ok(process.env.M3_PREVIEW_BUNNY_STORAGE_API_KEY, 'M3_PREVIEW_BUNNY_KEY_REQUIRED')
  const [artifact, sourceSha] = process.argv.slice(2)
  assert.match(sourceSha || '', /^[a-f0-9]{40}$/)
  assert.equal(sourceSha, process.env.GITHUB_SHA)
  const root = resolve(artifact), output = resolve(process.env.RUNNER_TEMP, 'm3-hosted-evidence')
  await mkdir(output, { recursive: true, mode: 0o700 })
  evidencePath = join(output, 'publication.json')
  const ref = await gh('git/ref/heads/main')
  assert.equal(ref.object.sha, sourceSha, 'M3_MAIN_ADVANCED')
  const checks = await gh(`commits/${sourceSha}/check-runs?per_page=100`)
  assert.ok(checks.check_runs.some(c => c.name === 'quality' && c.conclusion === 'success'), 'M3_REQUIRED_QUALITY_PASS')
  phase = 'ARTIFACT'
  const meta = JSON.parse(await readFile(join(root, 'm3-artifact.json'), 'utf8'))
  assert.equal(meta.contract, 'dpg:m3-fixed-preview-artifact:v1')
  assert.equal(meta.sourceSha, sourceSha)
  const configText = await readFile(join(root, 'wrangler.m3-fixed-preview.json'), 'utf8')
  assert.equal(createHash('sha256').update(configText).digest('hex'), meta.configSha256)
  const previewConfig = JSON.parse(configText)
  const expected = { sourceSha, publicHyperdriveId: meta.hyperdrive.public.id, adminHyperdriveId: meta.hyperdrive.admin.id, commerceHyperdriveId: meta.hyperdrive.commerce?.id, productionHyperdriveIds: [] }
  validateM3FixedPreviewConfig(previewConfig, expected)
  const config = stagingWorkerConfigFromPreview(previewConfig)
  validateStagingWorkerConfig(config, expected)
  assert.deepEqual(await digestEnvironmentWorkerArtifact(join(root, 'combined/public/server')), meta.hashes.publicServer)
  assert.deepEqual(await digestEnvironmentWorkerArtifact(join(root, 'combined/admin/server')), meta.hashes.adminServer)
  assert.deepEqual(await digestEnvironmentWorkerArtifact(join(root, 'combined/assets')), meta.hashes.assets)
  assert.equal(createHash('sha256').update(await readFile(join(root, 'combined/worker.mjs'))).digest('hex'), meta.hashes.worker)
  Object.assign(evidence, { sourceSha, artifact: meta })
  phase = 'BEFORE'
  await assertNoProductionRelease()
  before = await productionState(); evidence.productionBefore = before
  // Production health is read-only evidence: the legacy shape reports catalogueMode, the Clean cutover (#692) reports ok/env/source. Either must be healthy Production at the deployed SHA.
  assert.ok(before.body.catalogueMode === 'postgresql' || (before.body.ok === true && before.body.env === 'production' && before.body.source === 'production' && before.body.sha === before.sourceSha), 'M3_PRODUCTION_HEALTH_CONTRACT_REQUIRED')
  const productionHyperdrives = (await cf(`/workers/scripts/${FIXED_PREVIEW_WORKER}/settings`)).bindings.filter(b => b.type === 'hyperdrive').map(b => String(b.id || b.config_id || '').toLowerCase())
  for (const { id } of expectedHyperdriveBindings(meta)) assert.ok(!productionHyperdrives.includes(id.toLowerCase()), 'M3_PRODUCTION_HYPERDRIVE_REUSE_FORBIDDEN')
  // The target must be the existing staging-only Worker: it exists, serves from workers.dev only (no route or custom domain) and carries no Production resource.
  const stagingSettings = await cf(`/workers/scripts/${STAGING_WORKER}/settings`)
  const stagingHyperdrives = (stagingSettings.bindings ?? []).filter(b => b.type === 'hyperdrive').map(b => String(b.id || b.config_id || '').toLowerCase())
  for (const id of stagingHyperdrives) assert.ok(!productionHyperdrives.includes(id), 'M3_STAGING_WORKER_HAS_PRODUCTION_BINDING')
  const stagingSubdomain = await cf(`/workers/scripts/${STAGING_WORKER}/subdomain`)
  assert.equal(stagingSubdomain.enabled, true, 'M3_STAGING_WORKER_SUBDOMAIN_REQUIRED')
  const stagingDomains = await cf(`/workers/domains?service=${STAGING_WORKER}`).catch(() => [])
  assert.deepEqual(stagingDomains, [], 'M3_STAGING_WORKER_MUST_HAVE_NO_CUSTOM_DOMAIN')
  const stagingRoutes = await cf(`/workers/scripts/${STAGING_WORKER}/routes`).catch(() => [])
  assert.deepEqual(stagingRoutes ?? [], [], 'M3_STAGING_WORKER_MUST_HAVE_NO_ROUTE')
  const previous = await activeDeployment(); previousVersionId = previous.versionId
  evidence.previousStagingVersion = previous
  phase = 'PUBLISH'
  await assertNoProductionRelease()
  await ensureProductionUnchanged()
  const revalidate = randomBytes(32).toString('hex')
  const adminApiHmac = process.env.M3_ADMIN_API_HMAC_SECRET?.trim() || randomBytes(32).toString('hex')
  if (!process.env.M3_ADMIN_API_HMAC_SECRET?.trim()) console.log('M3_ADMIN_API_HMAC_SECRET not provisioned: Admin shell API will be rejected by admin-api')
  maskedValues.push(revalidate, process.env.M3_PREVIEW_BUNNY_STORAGE_API_KEY, adminApiHmac)
  console.log(`::add-mask::${adminApiHmac}`); console.log(`::add-mask::${revalidate}`)
  secretsFile = resolve(process.env.RUNNER_TEMP, 'm3-staging-secrets.json')
  const secrets = { ADMIN_PREVIEW_MEDIA_KEY: process.env.M3_PREVIEW_BUNNY_STORAGE_API_KEY, REVALIDATE_SECRET: revalidate, ADMIN_API_HMAC_SECRET: adminApiHmac }
  await writeFile(secretsFile, JSON.stringify(secrets), { mode: 0o600, flag: 'wx' })
  const runtimeConfigPath = join(root, 'wrangler.m3-staging-worker.json')
  await writeFile(runtimeConfigPath, JSON.stringify(config, null, 2), { mode: 0o600 })
  const wrangler = resolve('tools/m2-preview/node_modules/wrangler/bin/wrangler.js')
  const cliOutput = resolve(process.env.RUNNER_TEMP, 'm3-wrangler-output.jsonl')
  await run(process.execPath, [wrangler, 'deploy', '--config', runtimeConfigPath, '--name', STAGING_WORKER, '--secrets-file', secretsFile, '--tag', sourceSha, '--message', `M3 Admin ${sourceSha}`],
    { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_OUTPUT_FILE_PATH: cliOutput })
  await rm(secretsFile, { force: true })
  const records = (await readFile(cliOutput, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  const deployRecord = records.filter(record => record.type === 'deploy').at(-1)
  assert.match(deployRecord?.version_id || '', /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/, 'M3_CLI_DEPLOY_OUTPUT_REQUIRED')
  deployedVersionId = deployRecord.version_id
  phase = 'READBACK'
  const live = await activeDeployment()
  assert.equal(live.versionId, deployedVersionId, 'M3_STAGING_ACTIVE_VERSION_MISMATCH')
  const version = await cf(`/workers/scripts/${STAGING_WORKER}/versions/${deployedVersionId}`)
  assert.equal(version.annotations?.['workers/tag'], sourceSha, 'M3_STAGING_TAG_MISMATCH')
  assert.equal(version.annotations?.['workers/message'], `M3 Admin ${sourceSha}`, 'M3_STAGING_MESSAGE_MISMATCH')
  const settings = await cf(`/workers/scripts/${STAGING_WORKER}/settings`)
  const deployedEnv = Object.fromEntries((settings.bindings || []).map(binding => [binding.name, binding]))
  assert.equal(deployedEnv.ASSETS?.type, 'assets', 'M3_ASSETS_BINDING_REQUIRED')
  assert.equal(deployedEnv.IMAGES?.type, 'images', 'M3_IMAGES_BINDING_REQUIRED')
  assert.deepEqual(Object.keys(deployedEnv).sort(), ['ASSETS', ...expectedHyperdriveBindings(meta).map(b => b.name), 'IMAGES', ...Object.keys(secrets), ...Object.keys(config.vars)].sort(), 'M3_STAGING_BINDING_SET_MISMATCH')
  for (const { name, id: expectedId } of expectedHyperdriveBindings(meta)) {
    assert.equal(deployedEnv[name]?.type, 'hyperdrive')
    const actual = deployedEnv[name]?.id ?? deployedEnv[name]?.config_id ?? deployedEnv[name]?.hyperdrive_id
    if (actual !== undefined) assert.equal(String(actual).toLowerCase(), expectedId.toLowerCase(), 'M3_HYPERDRIVE_ID_READBACK_MISMATCH')
    assert.ok(!productionHyperdrives.includes(expectedId.toLowerCase()), 'M3_PRODUCTION_HYPERDRIVE_REUSE_FORBIDDEN')
  }
  for (const [name, value] of Object.entries(config.vars)) { assert.equal(deployedEnv[name]?.type, 'plain_text'); assert.equal(deployedEnv[name]?.text, value) }
  evidence.deploymentId = live.id; evidence.versionId = deployedVersionId; evidence.stableUrl = STAGING_WORKER_ORIGIN
  phase = 'AFTER'
  await ensureProductionUnchanged()
  phase = 'SMOKE'
  await adminSmoke(sourceSha)
  evidence.publicProjectionSmoke = await cleanPublicApiSmoke(plainFetch, null, sourceSha)
  try {
    evidence.p06bHostedSmoke = await smokeCleanPublic(sourceSha, undefined, output, STAGING_WORKER_ORIGIN)
  } catch {
    throw new Error('M3_P06B_HOSTED_SMOKE_FAILED')
  }
  const navigation = publicNavigationEvidence(evidence.p06bHostedSmoke)
  evidence.publicNavigation = navigation.status
  evidence.publicNavigationCoverage = navigation
  if (navigation.status !== 'PASS') throw new Error('M3_PUBLIC_NAVIGATION_COVERAGE_INCOMPLETE')
  await ensureProductionUnchanged()
  evidence.status = 'PASS'; evidence.gateC = 'AWAITING_HOSTED_UAT_AND_OWNER_ACCEPTANCE'
}
if (process.argv[1]?.endsWith('/publish-m3-staging-worker.mjs')) main().catch(async error => {
  // Node can append actual/expected values to a named assertion's first line.
  const message = error instanceof Error ? error.message.split('\n', 1)[0] : ''
  evidence.status = 'FAIL'; evidence.phase = phase
  evidence.reason = /^M3_[A-Z0-9_]{1,100}$/.test(message) ? message : 'M3_VALIDATION_FAILED'
  if (error instanceof Error) {
    evidence.errorClass = String(error.name).replace(/[^A-Za-z0-9_]/g, '').slice(0, 60)
    const frame = error.stack?.split('\n').find(line => /^\s+at .+\/publish-m3-staging-worker\.mjs:\d+:\d+\)?$/.test(line))
    if (frame) evidence.errorSite = frame.match(/publish-m3-staging-worker\.mjs:\d+:\d+/)[0]
  }
  if (deployedVersionId) await rollbackStaging(evidence.reason)
  process.exitCode = 1
}).finally(async () => {
  if (secretsFile) await rm(secretsFile, { force: true }).catch(() => {})
  if (before && !mutationsStopped) await ensureProductionUnchanged().catch(() => { evidence.status = 'FAIL'; evidence.reason = 'M3_PRODUCTION_CHANGED_STOP'; process.exitCode = 1 })
  if (evidencePath) await writeFile(evidencePath, JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 })
  console.log(JSON.stringify({ status: evidence.status, phase: evidence.phase || phase, reason: evidence.reason, errorClass: evidence.errorClass, errorSite: evidence.errorSite, rollbackPerformed: evidence.rollbackPerformed, origin: STAGING_WORKER_ORIGIN }))
})
