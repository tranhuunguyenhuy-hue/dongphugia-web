// Documentation consolidation (#535), design repository part. Read-only inventory of a checked-out repository's tracked Markdown.
// The design repository is private: the full inventory is committed to the PRIVATE archive repo; the public run log shows only aggregates.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, posix, normalize } from 'node:path'
import { installationToken } from './github-app.mjs'
import { commitFiles } from './jira-export.mjs'
import { STALE, links } from './docs-audit.mjs'

export function guess(path, text) {
  if (/(^|\/)(archive|archived|history|historical|old|superseded)(\/|$)/i.test(path)) return 'archive-candidate'
  if (/(^|\/)(AGENTS|CLAUDE|README)\.md$/i.test(path)) return 'entrypoint'
  if (/(spec|specification|design-system|tokens|contract|decision|accepted|approved)/i.test(path)) return 'normative-candidate'
  if (/(review|handoff|report|evidence|audit|status|draft|wip)/i.test(path)) return 'evidence-candidate'
  return text.length < 40 ? 'empty-or-stub' : 'unclassified'
}

export function inventory({ files, read, lastCommit, exists }) {
  return files.map((path) => {
    const text = read(path)
    const dead = links(text).filter((l) => !exists(normalize(posix.join(posix.dirname(path), l))))
    return {
      path, bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex'),
      heading: (text.split('\n').find((l) => l.startsWith('# ')) ?? '').slice(0, 100),
      last_commit: lastCommit(path), class_guess: guess(path, text),
      stale_markers: STALE.filter(([re]) => re.test(text)).map(([, label]) => label),
      broken_links: dead,
    }
  })
}

/** Markdown across every branch tip: [{ branch, files:[{path, bytes}] }] -> aggregate counts only (names stay in the private output). */
export function summarizeBranches(branches) {
  const withMd = branches.filter((b) => b.files.length)
  return { branches: branches.length, branches_with_markdown: withMd.length, markdown_paths_total: branches.reduce((n, b) => n + b.files.length, 0),
    distinct_markdown_paths: new Set(branches.flatMap((b) => b.files.map((f) => f.path))).size,
    largest_branch_markdown: withMd.reduce((m, b) => Math.max(m, b.files.length), 0) }
}

export function summarize(items) {
  const by = {}
  for (const i of items) by[i.class_guess] = (by[i.class_guess] ?? 0) + 1
  return { files: items.length, bytes: items.reduce((a, i) => a + i.bytes, 0), by_class_guess: by, with_stale_markers: items.filter((i) => i.stale_markers.length).length, with_broken_links: items.filter((i) => i.broken_links.length).length }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const env = process.env
  const say = (l) => { console.log(l); if (env.GITHUB_STEP_SUMMARY) import('node:fs').then((fs) => fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `${l}\n`)) }
  const target = /^[\w.-]+\/[\w.-]+$/.test(env.INVENTORY_REPO || '') ? env.INVENTORY_REPO : 'tranhuunguyenhuy-hue/dongphugia-design'
  const archive = 'tranhuunguyenhuy-hue/dongphugia-governance-archive'
  const dir = mkdtempSync(join(tmpdir(), 'inv-'))
  try {
    const [owner, repo] = target.split('/')
    const { token } = await installationToken({ appId: env.CLAUDE_AGENT_APP_ID, privateKey: env.CLAUDE_AGENT_APP_KEY, owner, repo })
    console.log(`::add-mask::${token}`)
    execFileSync('git', ['clone', '--quiet', '--depth', '200', `https://x-access-token:${token}@github.com/${target}.git`, join(dir, 'r')], { stdio: ['ignore', 'ignore', 'ignore'] })
    const root = join(dir, 'r')
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
    const files = execFileSync('git', ['ls-files', '*.md'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean).sort()
    // Every remote branch tip (shallow), so work that lives on feature/draft branches is not missed.
    execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', '+refs/heads/*:refs/remotes/origin/*'], { cwd: root, stdio: ['ignore', 'ignore', 'ignore'] })
    const tips = execFileSync('git', ['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin'], { cwd: root, encoding: 'utf8' }).split('\n').filter((r) => r && r !== 'origin/HEAD' && r !== 'origin')
    const perBranch = tips.slice(0, 200).map((ref) => ({
      branch: ref.replace(/^origin\//, ''),
      files: execFileSync('git', ['ls-tree', '-r', '-l', ref], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter((l) => /\.md$/i.test(l)).map((l) => { const [meta, path] = l.split('\t'); return { path, bytes: Number(meta.trim().split(/\s+/)[3]) || 0 } }),
    }))
    const items = inventory({
      files, read: (f) => readFileSync(join(root, f), 'utf8'), exists: (p) => existsSync(join(root, p)),
      lastCommit: (f) => execFileSync('git', ['log', '-1', '--format=%cs %h', '--', f], { cwd: root, encoding: 'utf8' }).trim(),
    })
    const summary = summarize(items)
    const branchSummary = summarizeBranches(perBranch)
    say(`DOCS_INVENTORY repo=design head=${head.slice(0, 8)} ${JSON.stringify(summary)}`)
    say(`DOCS_INVENTORY branches ${JSON.stringify(branchSummary)}`)
    if (env.MODE === 'write') {
      const a = await installationToken({ appId: env.CLAUDE_AGENT_APP_ID, privateKey: env.CLAUDE_AGENT_APP_KEY, owner: archive.split('/')[0], repo: archive.split('/')[1] })
      console.log(`::add-mask::${a.token}`)
      const body = JSON.stringify({ schema: 1, repo: target, head, summary, branch_summary: branchSummary, branches: perBranch, documents: items }, null, 2) + '\n'
      const buf = Buffer.from(body)
      const c = await commitFiles({ token: a.token, repo: archive, files: [{ path: `governance/docs-inventory/${repo}-${head.slice(0, 8)}.json`, buf, bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex') }], message: `Docs inventory of ${repo} at ${head.slice(0, 8)} (${items.length} Markdown files)` })
      say(`DOCS_INVENTORY write changed=${c.changed} commit=${c.sha.slice(0, 8)}`)
    } else say('DOCS_INVENTORY mode=dry-run (nothing written)')
  } catch (e) { say(`DOCS_INVENTORY status=FAIL reason=${String(e.message).replace(/[A-Za-z0-9_-]{30,}/g, '[redacted]').replace(/https:\/\/[^ ]+/g, '[url]').slice(0, 60)}`); process.exitCode = 1 }
  finally { rmSync(dir, { recursive: true, force: true }) }
}
