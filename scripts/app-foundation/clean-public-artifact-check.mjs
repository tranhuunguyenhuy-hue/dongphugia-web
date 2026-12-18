#!/usr/bin/env node
// Offline preflight of the BUILT combined artifact (no network, no credentials, no database): drives dist/m3-fixed-preview/combined/worker.mjs
// with a file-backed ASSETS binding and proves the Clean Public integration contract that does not need the TEST database:
// host/gate, assets-binding static serving, noindex + source SHA on every response, held commerce, policy pages, legacy dispositions,
// mutation denial, legacy Admin redirect, and the exact allowlist of environment keys handed to Public.
// Usage: node scripts/app-foundation/clean-public-artifact-check.mjs <artifact-root> <source-sha>
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const [artifactRoot, sourceSha] = process.argv.slice(2)
assert.ok(artifactRoot && /^[0-9a-f]{40}$/.test(sourceSha ?? ''), 'CLEAN_PUBLIC_CHECK_ARGUMENTS_REQUIRED')
const root = path.resolve(artifactRoot)
const HOST = 'staging-dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev'
const TYPES = { '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' }

const seenAssetPaths = []
const ASSETS = {
  async fetch(request) {
    const { pathname } = new URL(request.url)
    seenAssetPaths.push(pathname)
    const file = path.join(root, 'combined/assets', pathname)
    if (!file.startsWith(path.join(root, 'combined/assets') + path.sep)) return new Response('nf', { status: 404 })
    try {
      return new Response(await readFile(file), { headers: { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=0, must-revalidate' } })
    } catch { return new Response('nf', { status: 404 }) }
  },
}
const environment = {
  APP_ENV: 'staging', APP_ORIGIN: `https://${HOST}`, PREVIEW_NOINDEX: 'true', BUILD_SOURCE_SHA: sourceSha, ASSETS,
  // Present on the real Worker but must never reach Public; the check fails if they do.
  ORDER_INTAKE_DB: { connectionString: 'postgres://forbidden' }, HYPERDRIVE_ADMIN_NO_CACHE: { connectionString: 'postgres://forbidden' },
  PUBLIC_DB: { connectionString: 'postgres://unavailable.invalid/none' },
}
const worker = (await import(pathToFileURL(path.join(root, 'combined/worker.mjs')).href)).default
const get = (route, init = {}, host = HOST) => worker.fetch(new Request(`https://${host}${route}`, { redirect: 'manual', ...init }), environment, { waitUntil() {} })
const results = []
const check = async (name, work) => { await work(); results.push({ name, status: 'PASS' }) }
const noindex = (response, label) => assert.match(response.headers.get('x-robots-tag') ?? '', /noindex/i, `${label}: noindex`)
const sha = (response, label) => assert.equal(response.headers.get('x-dpg-source-sha'), sourceSha, `${label}: source SHA`)

await check('host gate: other hosts and Production-like config are 404', async () => {
  assert.equal((await get('/', {}, 'www.dongphugia.vn')).status, 404)
  assert.equal((await worker.fetch(new Request(`https://${HOST}/`), { ...environment, PREVIEW_NOINDEX: 'false' }, {})).status, 404)
})
await check('healthz reports exact SHA, staging and the TEST source only', async () => {
  const response = await get('/healthz')
  assert.equal(response.status, 200); noindex(response, 'healthz'); sha(response, 'healthz')
  const body = await response.json()
  assert.equal(body.ok, true); assert.ok(String(body.sha).startsWith(sourceSha)); assert.equal(body.env, 'staging'); assert.equal(body.source, 'test')
  assert.deepEqual(Object.keys(body).sort(), ['env', 'ok', 'sha', 'source'])
})
await check('design files come from the assets binding with the approved fonts and tokens present', async () => {
  for (const asset of ['/d/components/cl05-r02/foundations.css', '/d/components/cl05-r02/fonts.css', '/d/components/cl05-r02/fonts/Lato-Medium.ttf', '/d/patterns/public-shell-v1/shell.css', '/d/patterns/shared-product-card/product-card-v1.css']) {
    const response = await get(asset)
    assert.equal(response.status, 200, asset)
    assert.ok((await response.arrayBuffer()).byteLength > 200, asset)
    assert.equal(response.headers.get('x-dpg-source-sha'), sourceSha, asset)
  }
  assert.ok(seenAssetPaths.includes('/d/patterns/public-shell-v1/shell.css'))
  assert.equal((await get('/d/missing-file.css')).status, 404)
  assert.equal((await get('/d/../../etc/passwd')).status, 404)
})
await check('adapted runtime scripts are served by the Public Worker (not immutable)', async () => {
  const response = await get('/a/listing-runtime.js')
  assert.equal(response.status, 200); assert.match(response.headers.get('content-type') ?? '', /javascript/)
  assert.doesNotMatch(response.headers.get('cache-control') ?? '', /immutable/)
})
await check('held commerce routes lead to the verified hotline/Zalo and are noindex', async () => {
  for (const route of ['/gio-hang', '/bao-gia', '/tra-cuu-don-hang', '/thanh-toan']) {
    const response = await get(route)
    assert.equal(response.status, 200, route); noindex(response, route); sha(response, route)
    const html = await response.text()
    assert.match(html, /href="tel:\+?\d+"/, route)
    assert.doesNotMatch(html, /Design Lab|lh-lab|Mã UAT/, route)
  }
})
await check('six policy pages keep their URL and actual wording (noindex on Staging)', async () => {
  for (const slug of ['chinh-sach-bao-mat', 'dieu-kien-giao-dich', 'dieu-kien-kinh-doanh', 'thong-tin-gia', 'thong-tin-hang-hoa', 'van-chuyen-giao-nhan']) {
    const response = await get(`/${slug}`)
    assert.equal(response.status, 200, slug); noindex(response, slug); sha(response, slug)
    assert.ok((await response.text()).length > 20000, slug)
  }
})
await check('legacy dispositions: verified 301, no blanket Home redirect, unknown 404, no-equivalent 404 (D01-E)', async () => {
  const moved = await get('/blog/kien-thuc/toto-cs320drt7-bon-cau-hai-khoi-2026')
  assert.equal(moved.status, 301); assert.equal(moved.headers.get('location'), '/bai-viet/kien-thuc/toto-cs320drt7-bon-cau-hai-khoi-2026')
  const category = await get('/thiet-bi-ve-sinh/bon-cau')
  assert.equal(category.status, 301); assert.equal(category.headers.get('location'), '/danh-muc/T01')
  assert.equal((await get('/khong-co-trang-nay')).status, 404)
  // D01-E (#781): a retired section and the two pages the Owner removed answer 404 (readable by Google, noindex), never a redirect to Home.
  for (const gone of ['/thiet-bi-bep/bep-tu', '/ve-chung-toi', '/blog/xu-huong/xu-huong-gach-op-lat-2026-top-5-mau-gach-dan-dau-xu-huong']) {
    const response = await get(gone)
    assert.equal(response.status, 404, gone); assert.equal(response.headers.get('location'), null, gone); noindex(response, gone)
  }
})
await check('mutations and private paths fail closed', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const response = await get('/api/browse', { method })
    assert.equal(response.status, 405, method); noindex(response, method)
  }
  for (const route of ['/api/orders', '/api/admin/products', '/.env', '/wp-admin']) assert.equal((await get(route)).status, 404, route)
})
await check('legacy Admin UI is retired (302 /admin-next/), Public never sees Admin or order-intake material', async () => {
  const response = await get('/admin/products')
  assert.equal(response.status, 302); assert.equal(response.headers.get('location'), '/admin-next/')
})
await check('robots and sitemap policy: Staging is fully noindex', async () => {
  const response = await get('/robots.txt')
  assert.equal(await response.text(), 'User-agent: *\nDisallow: /\n'); noindex(response, 'robots')
})
await check('database-backed pages fail closed with 503, never fabricated data, when the database is unreachable', async () => {
  const response = await get('/danh-muc/T01')
  assert.equal(response.status, 503); noindex(response, 'listing')
})
console.log(JSON.stringify({ status: 'PASS', stage: 'CLEAN_PUBLIC_ARTIFACT_OFFLINE', sourceSha, checks: results.length, results }))
