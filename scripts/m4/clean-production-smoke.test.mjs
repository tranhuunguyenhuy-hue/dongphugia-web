import { describe, expect, it } from 'vitest'
import { runCleanProductionSmoke } from './clean-production-smoke.mjs'
import { waitPublicProductionIdentity } from '../app-foundation/wait-public-production-identity.mjs'

const SHA = 'a'.repeat(40)
const page = (status = 200, body = '<html><body>ok</body></html>', headers = {}) => new Response(body, { status, headers })
function site(over = {}) {
  return async (url, init = {}) => {
    const path = new URL(url).pathname + new URL(url).search
    if (new URL(url).hostname === 'dongphugia.vn') return over.apex ? over.apex(init) : new Response(null, { status: 301, headers: { location: `https://www.dongphugia.vn${path}` } })
    if (over[path]) return over[path](init)
    if (path === '/api/health') return Response.json({ ok: true, sha: `${SHA}+wip`, env: 'production', source: 'production' }, { headers: { 'x-dpg-source-sha': SHA } })
    if (path === '/api/search?q=toto') return Response.json({ items: [{ sku: 'TOTO-CW425J#W' }] })
    if (path === '/robots.txt') return page(200, 'User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: https://www.dongphugia.vn/sitemap.xml\n')
    if (path === '/api/commerce/orders') return page(404, 'no')
    if (init.method === 'POST') return page(405, 'no')
    return page()
  }
}
const run = (fetchImpl, mode = 'production') => runCleanProductionSmoke({ origin: 'https://www.dongphugia.vn', sha: SHA, mode, fetchImpl, record: () => {} })

describe('#670 clean Production smoke', () => {
  it('passes on a correct Clean Production site', async () => { expect(await run(site())).toEqual({ ok: true }) })
  it('fails closed on the wrong identity, a legacy health shape, a broken page, no search results, noindex robots or an open mutation', async () => {
    const bad = (over, mode) => expect(run(site(over), mode)).rejects.toThrow(/SMOKE_/)
    await bad({ '/api/health': () => Response.json({ ok: true, sha: SHA, env: 'production', source: 'production' }, { headers: { 'x-dpg-source-sha': 'b'.repeat(40) } }) })
    await bad({ '/api/health': () => Response.json({ ok: true, catalogueMode: 'postgresql' }) })
    await bad({ '/bai-viet': () => page(503, 'Service unavailable') })
    await bad({ '/': () => page(200, '<html>PUBLIC_RENDER_FAILURE</html>') })
    await bad({ '/api/search?q=toto': () => Response.json({ items: [] }) })
    await bad({ '/robots.txt': () => page(200, 'User-agent: *\nDisallow: /\n') })
    await bad({ '/api/commerce/orders': () => page(200, 'accepted') })
    await bad({ '/': (init) => init.method === 'POST' ? page(200, '<html>ok</html>') : page() })
    await bad({ '/uudaicuoinam2026/': () => page(404, 'Not found') })
    await bad({ apex: () => page(200) })
  })
  it('the identity waiter accepts the Clean health shape (and still the legacy one)', async () => {
    const mk = (body) => async () => Response.json(body, { headers: { 'x-dpg-source-sha': SHA } })
    await expect(waitPublicProductionIdentity(SHA, { fetchImpl: mk({ ok: true, source: 'production', sha: SHA }), record: () => {} })).resolves.toBeUndefined()
    await expect(waitPublicProductionIdentity(SHA, { fetchImpl: mk({ catalogueMode: 'postgresql' }), record: () => {} })).resolves.toBeUndefined()
  })
})
