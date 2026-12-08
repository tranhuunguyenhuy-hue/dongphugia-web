// #670 cutover: smoke for the Clean Public renderer on the Production Worker (public_renderer=clean). Read-only: GET/HEAD plus one POST that must be refused.
// Usage: node scripts/m4/clean-production-smoke.mjs <origin> <40-hex-sha> <local|production>
//   local      = packaged Worker on loopback (wrangler dev --remote): indexability is not asserted (host is not the canonical origin)
//   production = https://www.dongphugia.vn after the deploy: indexable robots, exact identity
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

export async function runCleanProductionSmoke({ origin, sha, mode, fetchImpl = fetch, pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), paceMs = 0, record = (value) => console.log(JSON.stringify(value)) }) {
  assert.match(sha ?? '', /^[a-f0-9]{40}$/, 'SMOKE_SHA_INVALID')
  assert.ok(['local', 'production'].includes(mode), 'SMOKE_MODE_INVALID')
  const get = async (path, init = {}) => {
    if (paceMs) await pause(paceMs)
    return fetchImpl(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(20000), ...init })
  }
  const step = (name, ok, extra = {}) => { record({ event: 'CLEAN_PRODUCTION_SMOKE', name, ok, ...extra }); assert.ok(ok, `SMOKE_${name.toUpperCase()}_FAILED`) }

  const health = await get('/api/health')
  const healthBody = await health.json().catch(() => ({}))
  step('health', health.status === 200 && healthBody.ok === true && healthBody.source === 'production' && healthBody.env === 'production')
  step('identity', health.headers.get('x-dpg-source-sha') === sha && String(healthBody.sha ?? '').startsWith(sha))

  for (const [name, path] of [['home', '/'], ['listing', '/danh-muc/T01'], ['blog', '/bai-viet']]) {
    const response = await get(path)
    const html = await response.text()
    step(name, response.status === 200 && /<html/i.test(html) && !/PUBLIC_RENDER_FAILURE|IDENTITY_REJECTED/.test(html))
  }

  const search = await get('/api/search?q=toto')
  const found = await search.json().catch(() => ({ items: [] }))
  step('search', search.status === 200 && Array.isArray(found.items) && found.items.length > 0, { items: found.items?.length ?? 0 })
  const sku = found.items?.[0]?.sku
  step('pdp', typeof sku === 'string' && (await get(`/san-pham/${encodeURIComponent(sku)}`)).status === 200)

  // Active campaign landing (approved R05) stays served by the Clean renderer.
  const campaign = await get('/uudaicuoinam2026/')
  step('campaign', campaign.status === 200 && /<html/i.test(await campaign.text()))
  if (mode === 'production') {
    // Apex keeps its permanent redirect to www (existing SEO), path kept.
    const apex = await fetchImpl('https://dongphugia.vn/danh-muc/T01', { redirect: 'manual', signal: AbortSignal.timeout(20000) })
    step('apex-redirect', apex.status === 301 && apex.headers.get('location') === 'https://www.dongphugia.vn/danh-muc/T01')
  }

  const robots = await get('/robots.txt')
  const robotsText = await robots.text()
  step('robots', robots.status === 200 && /Disallow: \/api\//.test(robotsText) && (mode === 'local' || (/^Allow: \//m.test(robotsText) && /Sitemap: https:\/\/www\.dongphugia\.vn\/sitemap\.xml/.test(robotsText))))

  // Clean Public is read-only: any mutation is refused, and the legacy commerce API no longer exists on this renderer.
  const post = await get('/', { method: 'POST', body: '{}' })
  step('mutation-refused', post.status === 405 || post.status === 403)
  const intake = await get('/api/commerce/orders', { method: 'POST', body: '{}' })
  step('legacy-commerce-closed', intake.status >= 400 && intake.status !== 500)
  return { ok: true }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [origin, sha, mode] = process.argv.slice(2)
  runCleanProductionSmoke({ origin, sha, mode, paceMs: Number(process.env.SMOKE_PACE_MS ?? 0) })
    .then(() => console.log('CLEAN_PRODUCTION_SMOKE status=PASS'))
    .catch((error) => { console.error(`CLEAN_PRODUCTION_SMOKE status=FAIL reason=${error.message}`); process.exit(1) })
}
