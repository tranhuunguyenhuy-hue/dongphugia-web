import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * Builds the vendored Clean Public (apps/public-clean, pinned upstream commit) for the Combined Worker:
 *  - static design files are emitted to an assets tree (served by the platform assets binding, not embedded in the bundle);
 *  - the Worker (pages, APIs, adapted scripts, data layer) is bundled by Wrangler's own bundler (`--dry-run`, no network, no
 *    credentials) into one ES module whose default export has `fetch`.
 * Fails closed when the vendored tree differs from its recorded digests.
 */
export const CLEAN_PUBLIC_ROOT = 'apps/public-clean'

function run(command: string, args: string[], cwd: string, environment: NodeJS.ProcessEnv) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: environment, stdio: 'inherit' })
    child.on('error', reject)
    child.on('close', (code) => code === 0 ? resolve() : reject(new Error(`CLEAN_PUBLIC_BUILD_COMMAND_FAILED:${code}`)))
  })
}

async function listFiles(root: string, relative = ''): Promise<string[]> {
  const files: string[] = []
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const child = path.posix.join(relative.split(path.sep).join('/'), entry.name)
    if (entry.isSymbolicLink()) throw new Error('CLEAN_PUBLIC_SYMLINK_FORBIDDEN')
    if (entry.isDirectory()) files.push(...await listFiles(root, child))
    else if (entry.isFile()) files.push(child)
  }
  return files
}

/** Every vendored source file must match PROVENANCE.json, and nothing may be added beside it (generated output is gitignored). */
export async function verifyCleanPublicProvenance(repositoryRoot: string) {
  const root = path.join(repositoryRoot, CLEAN_PUBLIC_ROOT)
  const provenance = JSON.parse(await readFile(path.join(root, 'PROVENANCE.json'), 'utf8')) as {
    commit: string; treeSha256: string; fileCount: number; files: Record<string, string>
  }
  if (!/^[0-9a-f]{40}$/.test(provenance.commit)) throw new Error('CLEAN_PUBLIC_PROVENANCE_COMMIT_INVALID')
  const recorded = Object.keys(provenance.files)
  const onDisk = (await listFiles(root)).filter((file) => /^(?:src|scripts|design|public)\//.test(file) && !file.startsWith('src/generated/'))
  if (recorded.length !== provenance.fileCount
    || onDisk.length !== recorded.length
    || onDisk.some((file) => !(file in provenance.files))) throw new Error('CLEAN_PUBLIC_FILE_SET_MISMATCH')
  for (const file of recorded) {
    const digest = createHash('sha256').update(await readFile(path.join(root, file))).digest('hex')
    if (digest !== provenance.files[file]) throw new Error('CLEAN_PUBLIC_FILE_DIGEST_MISMATCH')
  }
  const tree = createHash('sha256').update(recorded.map((file) => `${provenance.files[file]}  ${file}\n`).join('')).digest('hex')
  if (tree !== provenance.treeSha256) throw new Error('CLEAN_PUBLIC_TREE_DIGEST_MISMATCH')
  return provenance
}

export async function buildCleanPublic(repositoryRoot: string, environment: NodeJS.ProcessEnv, sourceSha: string) {
  const provenance = await verifyCleanPublicProvenance(repositoryRoot)
  const root = path.join(repositoryRoot, CLEAN_PUBLIC_ROOT)
  const out = path.join(root, 'dist')
  await rm(out, { recursive: true, force: true })
  const buildEnvironment = { ...environment, DPG_EXTERNAL_ASSETS: '1', WRANGLER_SEND_METRICS: 'false', CI: '1' }
  await run(process.execPath, ['scripts/build.mjs'], root, buildEnvironment)
  const wrangler = path.join(repositoryRoot, 'apps/public/node_modules/wrangler/bin/wrangler.js')
  if (!await stat(wrangler).then((entry) => entry.isFile()).catch(() => false)) throw new Error('CLEAN_PUBLIC_WRANGLER_MISSING')
  // Build-only Wrangler config (name/entry/compat only: no bindings, no account, no routes). Generated, never vendored. Same compatibility
  // date and flags as the combined Worker (m3-fixed-preview-config.mjs).
  const buildConfig = path.join(out, 'clean-public.build.jsonc')
  await writeFile(buildConfig, JSON.stringify({ name: 'dongphugia-clean-public-build', main: '../src/worker.ts', compatibility_date: '2026-08-30', compatibility_flags: ['nodejs_compat'] }, null, 2))
  await run(process.execPath, [wrangler, 'deploy', '--dry-run', '--config', buildConfig, '--outdir', path.join(out, 'bundle')], root, buildEnvironment)
  const serverRoot = path.join(out, 'server')
  await mkdir(serverRoot, { recursive: true })
  const bundle = path.join(out, 'bundle')
  const emitted = (await readdir(bundle)).filter((name) => !name.endsWith('.map') && name !== 'README.md')
  if (emitted.length !== 1 || emitted[0] !== 'worker.js') throw new Error('CLEAN_PUBLIC_BUNDLE_SHAPE_INVALID')
  await cp(path.join(bundle, 'worker.js'), path.join(serverRoot, 'index.js'))
  const entry = await readFile(path.join(serverRoot, 'index.js'), 'utf8')
  // The generated build identity is the web repository HEAD (vendored tree has no git root of its own).
  if (!entry.includes(sourceSha) || !entry.includes('DPG_CONTEXTS') || !/export\s*\{[^}]*as default/.test(entry)) throw new Error('CLEAN_PUBLIC_WORKER_REQUIRED')
  // No file may be embedded: every design file is an asset.
  if (entry.length > 3_000_000) throw new Error('CLEAN_PUBLIC_BUNDLE_TOO_LARGE')
  return { provenance, serverRoot, assetsRoot: path.join(out, 'assets') }
}
