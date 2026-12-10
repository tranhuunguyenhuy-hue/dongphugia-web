import { loadFlags, PRODUCTION_COMMERCE_HYPERDRIVE_ID } from '../release/flags.mjs'
// #670 Production cutover (release flag public_renderer=clean): builds the Production release that serves the vendored Clean Public (apps/public-clean, pinned) together with
// the accepted Admin, in the SAME Worker `dongphugia-v1-public-production`. The Production dispatch (m4-production-dispatch.mjs) stays the entry; only its Public handler
// is the Clean Public bundle and its Public environment additionally carries DATA_SOURCE=production. Secrets are never written here: the publisher passes them with
// --secrets-file. Nothing is deployed by this script; the Production lane (m4-production-admin-release.yml) does that, behind its GO-PROD gates.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runWranglerDryRun } from '../app-foundation/public-worker-artifact.mts'
import { buildCleanPublic } from '../app-foundation/build-clean-public.mts'
import { composeProductionEntry, PRODUCTION_ADMIN_API_URL, PRODUCTION_MEDIA_CDN_HOST, PRODUCTION_ORIGIN } from './build-production-admin-worker.mts'

const SOURCE_SHA = /^[0-9a-f]{40}$/
const HYPERDRIVE_ID = /^[0-9a-f]{32}$/
export const PRODUCTION_WORKER = 'dongphugia-v1-public-production'
export const PRODUCTION_PUBLIC_HYPERDRIVE_ID = '905f5791e9d84cf285f7533b92d03f49'
const TEST_REF = 'uybumsnyqpwcidjxmfsv'
const SECRET_ENVIRONMENT_NAME = /(?:^|_)(?:TOKEN|SECRET|PASSWORD|API_KEY)(?:_|$)|DATABASE_URL|DIRECT_URL|PRIVATE_KEY/i
// Same Worker-first list as the legacy Production release: Admin surfaces and the campaign landing never fall through to static assets.
const RUN_WORKER_FIRST = ['/uudaicuoinam2026', '/uudaicuoinam2026/*', '/admin-next', '/admin-next/', '/admin-next/api/*', '/admin', '/admin/*', '/api/upload-image', '/api/v2/*', '/gio-hang', '/bao-gia', '/bao-gia/*', '/thanh-toan', '/tra-cuu-don-hang', '/tra-cuu-don-hang/*']

const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')
const run = (command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) => new Promise<void>((resolve, reject) => {
  const child = spawn(command, args, { cwd, env, stdio: 'inherit' })
  child.on('error', reject)
  child.on('close', (code) => code === 0 ? resolve() : reject(new Error(`M4_CLEAN_BUILD_COMMAND_FAILED:${code}`)))
})
async function walk(root: string, relative = ''): Promise<string[]> {
  const files: string[] = []
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const child = path.join(relative, entry.name)
    if (entry.isSymbolicLink()) throw new Error('M4_ARTIFACT_SYMLINK_FORBIDDEN')
    if (entry.isDirectory()) files.push(...await walk(root, child)); else files.push(child)
  }
  return files
}

/**
 * Production wrangler config of the Clean release. Pure: unit-tested. It is complete on its own (no legacy build output is involved) and is shaped so the
 * workflow's exact-target check applies unchanged: same Worker, same origin, PUBLIC_DB = the existing read-only Hyperdrive, Images binding, preview URLs as today.
 * The legacy flags are structurally absent: no PUBLIC_CANONICAL_PRICING/BRANDS, no PUBLIC_COMMERCE, no ORDER_INTAKE_DB binding (flags.mjs requires them `off`).
 */
export function productionCleanConfig(input: { hyperdriveId: string; commerceV2?: boolean; media: { zone: string; storageHost: string } }) {
  if (!HYPERDRIVE_ID.test(input.hyperdriveId) || input.hyperdriveId !== PRODUCTION_PUBLIC_HYPERDRIVE_ID) throw new Error('M4_CLEAN_HYPERDRIVE_INVALID')
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(input.media.zone)) throw new Error('M4_MEDIA_ZONE_INVALID')
  if (!/^(?:[a-z]{2,3}\.)?storage\.bunnycdn\.com$/.test(input.media.storageHost)) throw new Error('M4_MEDIA_STORAGE_HOST_INVALID')
  return {
    name: PRODUCTION_WORKER,
    main: 'worker/m4-entry.mjs',
    compatibility_date: '2026-08-30',
    compatibility_flags: ['nodejs_compat'],
    no_bundle: true,
    rules: [{ type: 'ESModule', globs: ['**/*.js', '**/*.mjs'] }],
    workers_dev: true,
    preview_urls: true,
    assets: { directory: 'assets', not_found_handling: 'none', binding: 'ASSETS', run_worker_first: RUN_WORKER_FIRST },
    images: { binding: 'IMAGES' },
    hyperdrive: [{ binding: 'PUBLIC_DB', id: input.hyperdriveId }, ...(input.commerceV2 ? [{ binding: 'COMMERCE_DB', id: PRODUCTION_COMMERCE_HYPERDRIVE_ID }] : [])],
    vars: {
      APP_ENV: 'production',
      APP_BUILD_TARGET: 'public',
      APP_ORIGIN: PRODUCTION_ORIGIN,
      PUBLIC_CATALOGUE_SOURCE: 'postgresql',
      DATA_SOURCE: 'production',
      ...(input.commerceV2 ? { COMMERCE_V2: 'on' } : {}),
      ADMIN_API_URL: PRODUCTION_ADMIN_API_URL,
      BUNNY_STORAGE_ZONE_NAME: input.media.zone,
      BUNNY_STORAGE_HOSTNAME: input.media.storageHost,
      BUNNY_CDN_HOSTNAME: PRODUCTION_MEDIA_CDN_HOST,
    },
  }
}

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).reduce<string[][]>((pairs, token, index, all) => token.startsWith('--') ? [...pairs, [token.slice(2), all[index + 1] ?? '']] : pairs, []))
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const releaseDir = path.resolve(args['release-dir'] ?? '')
  const sourceSha = args['source-sha'] ?? ''
  if (!SOURCE_SHA.test(sourceSha)) throw new Error('M4_SOURCE_SHA_REQUIRED')
  if (execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repositoryRoot, encoding: 'utf8' }).trim() !== sourceSha) throw new Error('M4_SOURCE_SHA_MISMATCH')
  if (Object.keys(process.env).some((name) => process.env[name] && SECRET_ENVIRONMENT_NAME.test(name) && !/^(?:GITHUB_TOKEN|ACTIONS_.*|RUNNER_.*)$/.test(name))) throw new Error('M4_BUILD_CREDENTIAL_ENV_FORBIDDEN')
  if (await stat(releaseDir).then(() => true).catch(() => false)) await rm(releaseDir, { recursive: true, force: true })
  const config = productionCleanConfig({ commerceV2: loadFlags(path.join(repositoryRoot, 'release/production-flags.json')).commerce_v2 === 'on', hyperdriveId: args['public-hyperdrive-id'] ?? '', media: { zone: args['media-zone'] ?? '', storageHost: args['media-storage-host'] ?? '' } })

  // Clean Public: Worker bundle + externalised static assets (fails closed when the vendored tree differs from PROVENANCE.json).
  const buildEnvironment: NodeJS.ProcessEnv = { ...process.env, APP_ENV: 'production', APP_ORIGIN: PRODUCTION_ORIGIN, APP_BUILD_TARGET: 'public', BUILD_SOURCE_SHA: sourceSha, WRANGLER_SEND_METRICS: 'false' }
  delete buildEnvironment.PREVIEW_NOINDEX
  const clean = await buildCleanPublic(repositoryRoot, buildEnvironment, sourceSha)

  await mkdir(path.join(releaseDir, 'worker'), { recursive: true })
  await cp(clean.assetsRoot, path.join(releaseDir, 'assets'), { recursive: true })
  await cp(path.join(clean.serverRoot, 'index.js'), path.join(releaseDir, 'worker/public.js'))

  // Static Admin SPA under /admin-next (same Vite as the legacy release).
  const spaRoot = path.join(repositoryRoot, 'apps/admin-spa')
  const target = path.join(releaseDir, 'assets/admin-next')
  if (await stat(target).then(() => true).catch(() => false)) throw new Error('M4_ADMIN_NEXT_ASSET_PATH_COLLISION')
  await run(process.execPath, [path.join(repositoryRoot, 'apps/public/node_modules/vite/bin/vite.js'), 'build'], spaRoot, { ...process.env, WRANGLER_SEND_METRICS: 'false' })
  await cp(path.join(spaRoot, 'dist'), target, { recursive: true })
  if (!await stat(path.join(target, 'index.html')).then((entry) => entry.isFile()).catch(() => false)) throw new Error('M4_ADMIN_NEXT_INDEX_REQUIRED')

  const read = (file: string) => readFile(path.join(repositoryRoot, file), 'utf8')
  const [template, envelope, gateway, upload, dispatch] = await Promise.all([
    read('apps/public/worker.m4-production-clean.template.mjs'), read('apps/public/m3-admin-envelope.mjs'), read('apps/public/m3-admin-gateway.mjs'),
    read('apps/public/m4-admin-upload.mjs'), read('apps/public/m4-production-dispatch.mjs'),
  ])
  const entry = composeProductionEntry({
    template, envelope, gateway, upload, dispatch, sourceSha,
    importLine: "import { createProductionAdminWorker, CLEAN_PUBLIC_ENV_KEYS } from './m4-production-dispatch.mjs'\n", publicModule: './public.js',
  })
  await writeFile(path.join(releaseDir, 'worker/m4-entry.mjs'), entry, 'utf8')
  await writeFile(path.join(releaseDir, 'wrangler.json'), `${JSON.stringify(config, null, 2)}\n`, 'utf8')

  // No secret or Production function coordinates may ship in client assets, and none may leak into the Public bundle.
  const forbidden = [/ADMIN_API_HMAC/, new RegExp(PRODUCTION_ADMIN_API_URL.split('//')[1]!.split('/')[0]!.replace(/\./g, '\\.')), /ADMIN_PRODUCTION_MEDIA_KEY/, new RegExp(TEST_REF)]
  for (const file of await walk(path.join(releaseDir, 'assets'))) {
    if (/\.(?:wasm|avif|gif|ico|jpe?g|png|webp|woff2?|ttf|otf)$/i.test(file)) continue
    const text = (await readFile(path.join(releaseDir, 'assets', file))).toString('latin1')
    if (forbidden.some((pattern) => pattern.test(text))) throw new Error('M4_ASSET_LEAK')
  }
  const publicBundle = (await readFile(path.join(releaseDir, 'worker/public.js'))).toString('utf8')
  if (/ADMIN_API_HMAC|ADMIN_PRODUCTION_MEDIA_KEY/.test(publicBundle) || new RegExp(TEST_REF).test(publicBundle)) throw new Error('M4_PUBLIC_BUNDLE_LEAK')
  if (/local-only-spike-pass|127\.0\.0\.1:55439/.test(publicBundle)) throw new Error('M4_PUBLIC_BUNDLE_LOCAL_BINDING')

  const dryRun = await runWranglerDryRun(repositoryRoot, releaseDir)
  if (dryRun.gzipKiB > 3 * 1024) throw new Error('M4_WORKER_FREE_GZIP_LIMIT_EXCEEDED')
  const evidence = {
    contract: 'dpg:m4-production-clean-worker:v1', sourceSha, workerName: PRODUCTION_WORKER, origin: PRODUCTION_ORIGIN, renderer: 'clean',
    cleanPublic: { commit: clean.provenance.commit, treeSha256: clean.provenance.treeSha256 },
    entrySha256: sha256(entry), publicBundleSha256: sha256(publicBundle), assetFiles: (await walk(path.join(releaseDir, 'assets'))).length,
    wranglerGzipKiB: dryRun.gzipKiB, bindings: ['ASSETS', ...config.hyperdrive.map(h => h.binding), 'IMAGES'], secretsAtPublish: ['ADMIN_API_HMAC_SECRET', 'ADMIN_PRODUCTION_MEDIA_KEY(optional)'],
  }
  await writeFile(path.join(releaseDir, 'm4-clean-evidence.json'), `${JSON.stringify(evidence, null, 2)}\n`, 'utf8')
  process.stdout.write(`${JSON.stringify({ status: 'PASS', stage: 'M4_PRODUCTION_CLEAN_ARTIFACT', ...evidence })}\n`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { process.stderr.write(`M4_PRODUCTION_CLEAN_BUILD_FAILED:${error instanceof Error ? error.message : 'UNKNOWN'}\n`); process.exitCode = 1 })
}
