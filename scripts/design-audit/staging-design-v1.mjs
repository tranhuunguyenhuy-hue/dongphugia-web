import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { load } from 'cheerio'
import ts from 'typescript'

export const DESIGN = 'a1db4ad6eb7a0ac0a8cec1d3894bd5fd6a1a8b96'
export const HANDOFF = '0596498809ee449c8316762ea2f9ed03729341cf'
const screens = {
  header: ['unified-header-uh02-r02', 'd27bcba67b4f06e8d1d5f9eac29347c049efb56b'],
  listing: ['unified-listing-uh02-r02', '00320e003c0931b9b31a32d9cc2b5ed0604a3c55'],
  pdp: ['product-detail', '0c21ddcaef8b6e07f8d192a00af75a89c0b28a08'],
  cart: ['shopping-cart', 'dd0b21e3cbf34aebbbc63a36fe9c8edc22cf6b04'],
  checkout: ['checkout', 'db87fee3081bc09e29b79371bd7d1accc91c231d'],
  quotation: ['quotation', '130fd1c8580f51f963baae2e3440d528e3e02e33'],
  tracking: ['order-tracking', 'ae21ed3d0b2b73528e8417154cc5c0c7018c1e21'],
  home: ['home', '17e22ddb596735d2200c7bca784103c080835316'],
  brand: ['brand', '2150b1fe5b67dc19edec7450097a6646f704a75e'],
  articles: ['articles', '804dbfe6713226045971a3c34ef25604d80580cd'],
  admin: ['admin', '87a577c2f0be8f6c4499155a8a23d2ce95319882'],
}

const digest = value => createHash('sha256').update(value).digest('hex')
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trimEnd()
function walk(root) {
  if (!existsSync(root)) return []
  return readdirSync(root, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(root, entry.name)
    return entry.isDirectory() ? walk(file) : entry.isFile() ? [file] : []
  })
}
export const cssImports = source => [...source.matchAll(/@import\s+(?:url\(\s*)?["']([^"']+)["']/g)].map(match => match[1])
export const cssAssets = source => [...source.matchAll(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^\s)]+))\s*\)/g)].map(match => match[1] ?? match[2] ?? match[3])

export function approvedReferences(designRoot) {
  git(designRoot, 'cat-file', '-e', HANDOFF + '^{commit}')
  const paths = new Set(git(designRoot, 'ls-tree', '-r', '--name-only', DESIGN, 'site').split('\n'))
  const exists = target => paths.has(target)
  const read = target => git(designRoot, 'show', DESIGN + ':' + target)
  return Object.entries(screens).map(([name, [directory, expected]]) => {
    const file = `site/patterns/${directory}/index.html`
    const blob = git(designRoot, 'rev-parse', DESIGN + ':' + file)
    if (blob !== expected) throw new Error(`Unapproved design blob: ${name}`)
    const $ = load(read(file))
    const assets = new Set()
    const external = new Set()
    const missing = new Set()
    const visit = (value, base) => {
      if (!value || value.startsWith('data:') || value.startsWith('#')) return
      if (/^(?:[a-z]+:)?\/\//i.test(value)) {
        external.add(new URL(value, 'https://design.dongphugia.vn').hostname)
        return
      }
      const clean = value.split(/[?#]/, 1)[0]
      const target = clean.startsWith('/') ? 'site' + clean : path.posix.normalize(path.posix.join(path.posix.dirname(base), clean))
      if (assets.has(target)) return
      if (!exists(target)) { missing.add(target); return }
      assets.add(target)
      if (target.endsWith('.css')) {
        for (const next of [...cssImports(read(target)), ...cssAssets(read(target))]) visit(next, target)
      }
    }
    $('link[rel=stylesheet]').each((_, node) => visit($(node).attr('href'), file))
    $('script[src], img[src], img[data-ed-fallback], img[srcset], source[srcset]').each((_, node) => {
      for (const attr of ['src', 'data-ed-fallback']) visit($(node).attr(attr), file)
      for (const choice of ($(node).attr('srcset') ?? '').split(',')) visit(choice.trim().split(/\s+/, 1)[0], file)
    })
    $('style').each((_, node) => {
      const source = $(node).html()
      for (const next of [...cssImports(source), ...cssAssets(source)]) visit(next, file)
    })
    return {
      name, file, blob, styles: [...assets].filter(item => item.endsWith('.css')).sort(),
      scripts: [...assets].filter(item => item.endsWith('.js')).sort(),
      assetCount: assets.size, externalHosts: [...external].sort(), missing: [...missing].sort(),
    }
  })
}

function tsImports(source, file) {
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const imports = new Set()
  function visit(node) {
    if (((ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) || (ts.isExportDeclaration(node) && !node.isTypeOnly))
      && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) imports.add(node.moduleSpecifier.text)
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) imports.add(node.arguments[0].text)
    ts.forEachChild(node, visit)
  }
  visit(parsed)
  return [...imports]
}

function inspectGraph(root, entries, configPath, paths) {
  const config = ts.readConfigFile(configPath, ts.sys.readFile)
  if (config.error) throw new Error('INVALID_APPLICATION_TSCONFIG')
  const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, path.dirname(configPath))
  if (paths) { options.baseUrl = root; options.paths = paths }
  const files = new Map()
  const packages = new Set()
  const unknown = new Set()
  const relative = file => path.relative(root, file)
  const validFile = candidate => existsSync(candidate) && statSync(candidate).isFile()
  function visit(file) {
    if (files.has(file)) return
    const source = readFileSync(file, 'utf8')
    const imports = file.endsWith('.css') ? cssImports(source) : tsImports(source, file)
    const edge = []
    files.set(file, { source, edge })
    for (const spec of imports) {
      const direct = spec.startsWith('.') && path.resolve(path.dirname(file), spec)
      const resolved = direct && validFile(direct) ? direct : ts.resolveModuleName(spec, file, options, ts.sys).resolvedModule?.resolvedFileName
      if (resolved && !resolved.includes('/node_modules/') && !resolved.endsWith('.d.ts') && validFile(resolved)) {
        edge.push(relative(resolved))
        if (/\.(?:[cm]?[jt]sx?|css)$/.test(resolved)) visit(resolved)
      } else if (direct || spec.startsWith('@/')) unknown.add(`${relative(file)} → ${spec}`)
      else packages.add(spec)
    }
  }
  for (const entry of entries) visit(entry)
  const markers = ['CanonicalPublicLayout', 'MegaSaleLink', 'HomepageContentSections', 'legacy.css', 'tailwindcss/preflight.css', '@theme', '--font-sans']
  const findings = []
  for (const [file, { source }] of files) {
    const matches = markers.filter(marker => source.includes(marker))
    if (matches.length) findings.push({ file: relative(file), matches })
  }
  return {
    entries: entries.map(relative), files: files.size, packages: [...packages].sort(),
    unresolved: [...unknown].sort(), findings, graph: Object.fromEntries([...files].map(([file, data]) => [relative(file), data.edge.sort()])),
  }
}

export function audit(root, designRoot, artifactRoot) {
  const publicPages = walk(path.join(root, 'apps/public/app')).filter(file => /\/(page|layout|loading|error|not-found|route)\.tsx?$/.test(file))
  const adminEntry = path.join(root, 'apps/admin-spa/src/main.tsx')
  const publicGraph = inspectGraph(root, publicPages, path.join(root, 'apps/public/tsconfig.json'))
  const adminGraph = inspectGraph(root, [adminEntry], path.join(root, 'apps/admin-spa/tsconfig.json'), { '@/*': ['src/*'] })
  const sourceSha = git(root, 'rev-parse', 'HEAD')
  const manifestPath = artifactRoot && path.resolve(artifactRoot, '../..', 'manifest.json')
  const artifactSha = manifestPath && existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')).sourceSha : null
  if (artifactSha && artifactSha !== sourceSha) throw new Error('AUDIT_ARTIFACT_SOURCE_MISMATCH')
  const builtFiles = artifactRoot ? walk(artifactRoot) : []
  const oldCampaignFiles = artifactRoot ? builtFiles.filter(file => path.relative(artifactRoot, file).startsWith('uudaicuoinam2026' + path.sep)).length : null
  const css = builtFiles.filter(file => file.endsWith('.css')).map(file => {
    const bytes = readFileSync(file)
    const content = bytes.toString()
    return { file: path.relative(artifactRoot, file), sha256: digest(bytes), bytes: bytes.length,
      tailwind: /tailwindcss|--tw-/.test(content), oldProductTheme: /--color-brand-\d+\s*:/.test(content),
      zincAdmin: /--color-sidebar-foreground\s*:\s*oklch/.test(content), approvedDpgTokens: /--dpg-semantic-color-/.test(content) }
  })
  return {
    status: publicGraph.findings.length || adminGraph.findings.length || oldCampaignFiles || css.some(item => item.tailwind || item.oldProductTheme || item.zincAdmin) ? 'FAIL' : 'UNVERIFIED',
    sourceSha, artifactSha, design: DESIGN, handoff: HANDOFF,
    references: approvedReferences(designRoot),
    public: publicGraph, admin: adminGraph, generatedStylesheets: css, oldCampaignFiles,
    limitations: ['Static graph includes reachable route entrypoints and literal imports. Runtime stylesheets, computed styles and generated assets require live or built-artifact corroboration.',
      'The source audit cannot declare PASS. Browser checks and Owner visual acceptance are independent.'],
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [designRoot, artifactRoot] = process.argv.slice(2)
  if (!designRoot) throw new Error('Usage: node scripts/design-audit/staging-design-v1.mjs <design-checkout> [artifact-assets]')
  console.log(JSON.stringify(audit(process.cwd(), designRoot, artifactRoot), null, 2))
}
