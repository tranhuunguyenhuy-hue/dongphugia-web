// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleAdminNext, isAdminNextPath } from './m3-admin-gateway.mjs'
import { readFileSync } from 'node:fs'
import { verifyEnvelope, routeOf } from './m3-admin-envelope.mjs'

const ORIGIN = 'https://staging-dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev'
const FN = 'https://uybumsnyqpwcidjxmfsv.supabase.co/functions/v1/admin-api'
const SECRET = 's'.repeat(40)
const TOKEN = 'ab'.repeat(32)
const environment = (extra = {}) => ({
  ADMIN_API_URL: FN, ADMIN_API_HMAC_SECRET: SECRET,
  ASSETS: { fetch: vi.fn(async () => new Response('<!doctype html><title>shell</title>', { status: 200, headers: { 'content-type': 'text/html' } })) },
  ...extra,
})
const ctx = { sourceSha: 'a'.repeat(40), stagingOrigin: ORIGIN }
const browser = (path, init = {}) => new Request(ORIGIN + path, {
  ...init, headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.7', ...(init.headers ?? {}) },
})
let calls
afterEach(() => vi.unstubAllGlobals())
function stubUpstream(response) {
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (url, init) => { calls.push({ url, init }); return typeof response === 'function' ? response(url, init) : response.clone() }))
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('Admin shell gateway', () => {
  it('uses an envelope byte-identical to the function copy (single source of truth)', () => {
    expect(readFileSync('apps/public/m3-admin-envelope.mjs', 'utf8')).toBe(readFileSync('supabase/functions/admin-api/envelope.mjs', 'utf8'))
  })

  it('only owns /admin-next', () => {
    expect(isAdminNextPath('/admin-next')).toBe(true); expect(isAdminNextPath('/admin-next/products/1')).toBe(true)
    expect(isAdminNextPath('/admin')).toBe(false); expect(isAdminNextPath('/admin-nextx')).toBe(false)
  })

  it('serves the SPA shell for deep links, never for files or mutations', async () => {
    const env = environment()
    const page = await handleAdminNext(new Request(ORIGIN + '/admin-next/products/5'), env, ctx)
    expect(page.status).toBe(200); expect(page.headers.get('cache-control')).toBe('private, no-store'); expect(page.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    expect(env.ASSETS.fetch.mock.calls[0][0].url).toBe(ORIGIN + '/admin-next/')
    expect((await handleAdminNext(new Request(ORIGIN + '/admin-next/missing.js'), env, ctx)).status).toBe(404)
    expect((await handleAdminNext(new Request(ORIGIN + '/admin-next/products', { method: 'POST' }), env, ctx)).status).toBe(405)
  })

  it('allows only well-formed generic resource routes and signs them like any other request', async () => {
    stubUpstream(json({ data: { items: [] } }))
    const env = environment()
    for (const [method, path] of [['GET', '/schema'], ['GET', '/r/banners?q=a&page=2'], ['POST', '/r/blog-posts'], ['GET', '/r/blog-categories/options'], ['GET', '/r/blog-posts/12'], ['PATCH', '/r/blog-posts/12'], ['DELETE', '/r/banners/3'], ['GET', '/dashboard?period=week'], ['GET', '/assignees'], ['GET', '/sales/summary'], ['POST', '/sales/orders/list'], ['POST', '/sales/quotes/list'], ['GET', '/sales/orders/4'], ['GET', '/sales/quotes/9'], ['POST', '/sales/orders/4/status'], ['POST', '/sales/quotes/9/note'], ['POST', '/sales/orders/4/assign'], ['POST', '/products/bulk'], ['GET', '/products/5/variants'], ['POST', '/products/5/variants'], ['DELETE', '/products/5/variants/7']]) {
      const init = method === 'GET' ? {} : { method, body: '{}' }
      expect((await handleAdminNext(browser('/admin-next/api' + path, init), env, ctx)).status, `${method} ${path}`).toBe(200)
    }
    expect(calls).toHaveLength(21)
    const { url, init } = calls[6]
    expect(url).toBe(`${FN}/r/banners/3`)
    expect(await verifyEnvelope(SECRET, { method: 'DELETE', route: routeOf(url), body: init.body, headers: new Headers(init.headers) })).toMatchObject({ ok: true, origin: ORIGIN })
    calls.length = 0
    for (const [method, path] of [['GET', '/r/Banners'], ['GET', '/r/banners/abc'], ['GET', '/r/banners/1/2'], ['PUT', '/r/banners/1'], ['DELETE', '/r/banners'], ['POST', '/r/banners/1'], ['PATCH', '/r/banners'], ['GET', '/r/'], ['GET', '/r/a'], ['POST', '/schema'], ['GET', '/r/banners/1234567890'], ['GET', '/sales/orders?q=0912345678'], ['GET', '/sales/orders'], ['GET', '/sales/quotes?status=new'], ['POST', '/sales/orders'], ['PATCH', '/sales/orders/list'], ['POST', '/sales/payments/list'], ['DELETE', '/sales/orders/1'], ['PATCH', '/sales/orders/1'], ['POST', '/sales/orders'], ['PATCH', '/sales/orders/1/status'], ['GET', '/sales/orders/1/status'], ['POST', '/sales/payments/1/status'], ['POST', '/sales/orders/abc/status'], ['POST', '/sales/orders/1/payment'], ['GET', '/orders?status=pending'], ['GET', '/orders/4'], ['PATCH', '/orders/4'], ['PATCH', '/orders/4/status'], ['POST', '/quotes/9/complete'], ['GET', '/quotes/9'], ['POST', '/quotes'], ['PATCH', '/products/bulk'], ['GET', '/products/bulk'], ['PATCH', '/products/5/variants'], ['DELETE', '/products/5/variants'], ['POST', '/products/5/variants/7']]) {
      const init = method === 'GET' ? {} : { method, body: '{}' }
      expect((await handleAdminNext(browser('/admin-next/api' + path, init), env, ctx)).status, `${method} ${path}`).toBe(404)
    }
    expect(calls).toHaveLength(0)
  })

  it('order/quote search travels as a POST body: the phone is never in a URL, the upstream request is signed over the body, responses are no-store, cross-site POST is refused', async () => {
    stubUpstream(json({ data: { items: [], total: 0, counts: {} } }))
    const env = environment(), phone = '0912345678'
    const response = await handleAdminNext(browser('/admin-next/api/sales/orders/list', { method: 'POST', body: JSON.stringify({ q: phone, status: 'new', page: 1, limit: 25 }), headers: { cookie: `dpg-admin-session=${TOKEN}` } }), env, ctx)
    expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe(`${FN}/sales/orders/list`); expect(calls[0].url).not.toContain(phone); expect(calls[0].url).not.toContain('?')   // no query string at all
    expect(calls[0].init.body).toContain(phone)                                                                                        // it is in the signed body only
    expect(await verifyEnvelope(SECRET, { method: 'POST', route: routeOf(calls[0].url), body: calls[0].init.body, headers: new Headers(calls[0].init.headers) })).toMatchObject({ ok: true, origin: ORIGIN })
    calls.length = 0
    const crossSite = await handleAdminNext(new Request(ORIGIN + '/admin-next/api/sales/orders/list', { method: 'POST', body: '{}', headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' } }), env, ctx)
    expect(crossSite.status).toBe(403); expect(calls).toHaveLength(0)
    expect((await handleAdminNext(browser('/admin-next/api/sales/orders/list', { method: 'POST', body: '{}', headers: { 'content-type': 'text/plain' } }), env, ctx)).status).toBe(415)
    for (const url of ['/admin-next/api/sales/orders?q=0912345678', '/admin-next/api/sales/quotes?q=0912345678&status=new']) expect((await handleAdminNext(browser(url), env, ctx)).status, url).toBe(404)   // the old GET search is gone
    expect(calls).toHaveLength(0)
  })

  it('refuses every management route of Dev-managed master data but still relays read-only options', async () => {
    stubUpstream(json({ data: { items: [] } }))
    const env = environment()
    for (const key of ['categories', 'subcategories', 'brands', 'catalog-taxons', 'product-types', 'product-sub-types', 'spec-definitions', 'spec-options', 'origins', 'colors', 'materials']) {
      for (const [method, suffix] of [['GET', ''], ['POST', ''], ['GET', '/7'], ['PATCH', '/7'], ['DELETE', '/7']]) {
        const init = method === 'GET' ? {} : { method, body: '{}' }
        const response = await handleAdminNext(browser(`/admin-next/api/r/${key}${suffix}`, init), env, ctx)
        expect(response.status, `${method} ${key}${suffix}`).toBe(403)
        expect((await response.json()).error.code).toBe('DEV_MANAGED')
      }
      expect((await handleAdminNext(browser(`/admin-next/api/r/${key}/options`), env, ctx)).status, `${key} options`).toBe(200)
    }
  })

  it('rejects unknown routes/methods and cross-site mutations before contacting the function', async () => {
    stubUpstream(json({ data: {} }))
    const env = environment()
    expect((await handleAdminNext(browser('/admin-next/api/customers-export'), env, ctx)).status).toBe(404)
    expect((await handleAdminNext(browser('/admin-next/api/products/1', { method: 'DELETE' }), env, ctx)).status).toBe(404)
    for (const headers of [{ origin: 'https://evil.example' }, { 'sec-fetch-site': 'cross-site' }, { origin: '' }]) {
      const r = await handleAdminNext(browser('/admin-next/api/logout', { method: 'POST', body: '{}', headers }), env, ctx)
      expect(r.status).toBe(403); expect((await r.json()).error.code).toBe('ORIGIN_NOT_ALLOWED')
    }
    expect((await handleAdminNext(browser('/admin-next/api/logout', { method: 'POST', body: '{}', headers: { 'content-type': 'text/plain' } }), env, ctx)).status).toBe(415)
    expect((await handleAdminNext(browser('/admin-next/api/r/products/1', { method: 'PATCH', body: 'x'.repeat(600_001) }), env, ctx)).status).toBe(413)
    expect(calls).toHaveLength(0)
  })

  it('fails closed without configuration or with an unapproved function URL', async () => {
    stubUpstream(json({ data: {} }))
    expect((await handleAdminNext(browser('/admin-next/api/me'), environment({ ADMIN_API_HMAC_SECRET: undefined }), ctx)).status).toBe(503)
    expect((await handleAdminNext(browser('/admin-next/api/me'), environment({ ADMIN_API_HMAC_SECRET: 'short' }), ctx)).status).toBe(503)
    for (const url of ['https://bonxyxluzlxfkdetryoo.supabase.co/functions/v1/admin-api', 'http://uybumsnyqpwcidjxmfsv.supabase.co/functions/v1/admin-api', FN + '/x', 'https://evil.example/functions/v1/admin-api']) {
      expect((await handleAdminNext(browser('/admin-next/api/me'), environment({ ADMIN_API_URL: url }), ctx)).status).toBe(503)
    }
    expect(calls).toHaveLength(0)
  })

  it('signs every forwarded request so the function can verify route, body, ip, origin and session', async () => {
    stubUpstream(json({ data: { ok: true } }))
    const body = JSON.stringify({ expected_version: 1, input: { name: 'A' } })
    const response = await handleAdminNext(browser('/admin-next/api/r/products/7?x=1&q=%27', { method: 'PATCH', body, headers: { cookie: `dpg-admin-session=${TOKEN}; other=1` } }), environment(), ctx)
    expect(response.status).toBe(200)
    const { url, init } = calls[0]
    expect(url).toBe(`${FN}/r/products/7?x=1&q=%27`)
    const verified = await verifyEnvelope(SECRET, { method: 'PATCH', route: routeOf(url), body: init.body, headers: new Headers(init.headers) })
    expect(verified).toMatchObject({ ok: true, clientIp: '203.0.113.7', origin: ORIGIN, sessionToken: TOKEN })
    expect(new Headers(init.headers).get('x-region')).toBe('ap-southeast-1')
    // a GET carries no origin marker and no body
    await handleAdminNext(browser('/admin-next/api/r/products?limit=5'), environment(), ctx)
    const get = calls[1]; const headers = new Headers(get.init.headers)
    expect(headers.get('x-dpg-origin')).toBe(''); expect(get.init.body).toBeUndefined()
    expect(headers.get('x-dpg-session')).toBeNull()
  })

  it('moves the login token into an HttpOnly SameSite=Strict cookie and never returns it', async () => {
    const expires = new Date(Date.now() + 8 * 3600_000).toISOString()
    stubUpstream(json({ data: { token: TOKEN, expires_at: expires, user: { id: 1, role: 'admin' } } }))
    const r = await handleAdminNext(browser('/admin-next/api/login', { method: 'POST', body: JSON.stringify({ email: 'a@b.co', password: 'x' }) }), environment(), ctx)
    const text = await r.text()
    expect(text).not.toContain(TOKEN); expect(JSON.parse(text).data.user.role).toBe('admin')
    const cookie = r.headers.get('set-cookie')
    expect(cookie).toContain(`dpg-admin-session=${TOKEN}`); expect(cookie).toMatch(/HttpOnly/); expect(cookie).toMatch(/Secure/); expect(cookie).toMatch(/SameSite=Strict/); expect(cookie).toMatch(/Path=\//)
    expect(Number(cookie.match(/Max-Age=(\d+)/)[1])).toBeGreaterThan(8 * 3600 - 60)
    // failed login sets no cookie
    stubUpstream(json({ error: { code: 'INVALID_CREDENTIALS' } }, 401))
    const bad = await handleAdminNext(browser('/admin-next/api/login', { method: 'POST', body: '{}' }), environment(), ctx)
    expect(bad.status).toBe(401); expect(bad.headers.get('set-cookie')).toBeNull()
  })

  it('clears the cookie on logout and on an expired session', async () => {
    stubUpstream(json({ data: { ok: true } }))
    const out = await handleAdminNext(browser('/admin-next/api/logout', { method: 'POST', body: '{}' }), environment(), ctx)
    expect(out.headers.get('set-cookie')).toMatch(/Max-Age=0/)
    stubUpstream(json({ error: { code: 'UNAUTHENTICATED' } }, 401))
    expect((await handleAdminNext(browser('/admin-next/api/me'), environment(), ctx)).headers.get('set-cookie')).toMatch(/Max-Age=0/)
  })

  it('maps upstream failures to generic gateway errors without leaking detail', async () => {
    stubUpstream(() => { throw new Error('connect ECONNREFUSED secret-host') })
    const down = await handleAdminNext(browser('/admin-next/api/me'), environment(), ctx)
    expect(down.status).toBe(502); expect(await down.text()).not.toContain('secret-host')
    stubUpstream(new Response('<html>oops</html>', { status: 500 }))
    expect((await handleAdminNext(browser('/admin-next/api/me'), environment(), ctx)).status).toBe(502)
    stubUpstream(json({ code: 'NOT_FOUND', message: 'Requested function was not found' }, 404))
    const platform = await handleAdminNext(browser('/admin-next/api/me'), environment(), ctx)
    expect(platform.status).toBe(502); expect(await platform.text()).not.toContain('Requested function')
  })
})

describe('Transaction operations (#703/#704)', () => {
  it('routes the dpg_txn queues only on the TEST function, with exact codes and no query string; everything else stays 404', async () => {
    stubUpstream(json({ data: {} }))
    const env = environment()
    const O = 'DH-0123456789', R = 'BG-ABCDEF0123', C = 'CR-01234567'
    const allowed = [['POST', '/rfqs/list'], ['GET', `/rfqs/${R}`], ['POST', `/rfqs/${R}/status`], ['POST', `/rfqs/${R}/note`], ['POST', '/txn/orders/list'], ['GET', `/txn/orders/${O}`],
      ...['status', 'note', 'details', 'fees', 'instruction', 'payments', 'fulfilments', 'events'].map((a) => ['POST', `/txn/orders/${O}/${a}`]), ['POST', `/txn/orders/${O}/change-requests/${C}/resolve`],
      ['POST', `/txn/rfqs/${R}/versions`], ['POST', `/txn/rfqs/${R}/external-acceptance`], ['POST', `/txn/rfqs/${R}/events`], ['POST', `/txn/rfqs/${R}/versions/2/withdraw`]]
    for (const [method, path] of allowed) expect((await handleAdminNext(browser('/admin-next/api' + path, method === 'GET' ? {} : { method, body: '{}' }), env, ctx)).status, `${method} ${path}`).toBe(200)
    expect(calls).toHaveLength(allowed.length)
    for (const [method, path] of [['GET', '/rfqs/list'], ['GET', `/txn/orders/${O}/fees`], ['PATCH', `/txn/orders/${O}`], ['DELETE', `/rfqs/${R}`], ['GET', '/txn/orders/list?q=0912345678'], ['GET', '/txn/orders/DH-xyz'], ['POST', '/txn/orders/DH-0123456789/other'], ['POST', `/txn/rfqs/${R}/versions/x/withdraw`], ['GET', `/txn/rfqs/${R}/versions`], ['POST', '/txn/orders']]) {
      expect((await handleAdminNext(browser('/admin-next/api' + path, method === 'GET' ? {} : { method, body: '{}' }), env, ctx)).status, `${method} ${path}`).toBe(404)
    }
    expect(calls).toHaveLength(allowed.length)
    const own = { ...ctx, approvedFunctionUrl: /^https:\/\/other\.supabase\.co\/functions\/v1\/admin-api$/ }
    const prodEnv = environment({ ADMIN_API_URL: 'https://other.supabase.co/functions/v1/admin-api' })
    expect((await handleAdminNext(browser('/admin-next/api/txn/orders/list', { method: 'POST', body: '{}' }), prodEnv, own)).status).toBe(404)
    expect((await handleAdminNext(browser('/admin-next/api/rfqs/list', { method: 'POST', body: '{}' }), prodEnv, own)).status).toBe(404)
  })
})

describe('Hidden Admin resources (Owner decision, M4)', () => {
  it('Project CA: catalogue routes exist only for the TEST function pattern, with a longer budget for batch stages, and a deployment with its own pattern never routes them', async () => {
    stubUpstream(json({ data: {} }))
    const env = environment()
    const allowed = [['GET', '/catalogue/summary'], ['GET', '/catalogue/options?brand=TOTO&code=EXAMPLE%23A'], ['GET', '/catalogue/exceptions?state=open'], ['GET', '/catalogue/eligibility'], ['POST', '/catalogue/uploads'], ['POST', '/catalogue/uploads/discard'], ['POST', '/catalogue/batches/run'],
      ['POST', '/catalogue/batches/rollback'], ['POST', '/catalogue/exceptions/state'], ['POST', '/catalogue/eligibility'], ['POST', '/catalogue/eligibility/revoke']]
    for (const [method, path] of allowed) expect((await handleAdminNext(browser('/admin-next/api' + path, method === 'GET' ? {} : { method, body: '{}' }), env, ctx)).status, `${method} ${path}`).toBe(200)
    expect(calls).toHaveLength(allowed.length)
    for (const [method, path] of [['GET', '/catalogue/batches/run'], ['POST', '/catalogue/summary'], ['DELETE', '/catalogue/eligibility'], ['GET', '/catalogue/other'], ['POST', '/catalogue/batches/run/1'], ['GET', '/catalogue/']]) {
      expect((await handleAdminNext(browser('/admin-next/api' + path, method === 'GET' ? {} : { method, body: '{}' }), env, ctx)).status, `${method} ${path}`).toBe(404)
    }
    expect(calls).toHaveLength(allowed.length)
    // a deployment that passes its own approved pattern (Production) does not route catalogue calls at all
    const own = { ...ctx, approvedFunctionUrl: /^https:\/\/other\.supabase\.co\/functions\/v1\/admin-api$/ }
    const prodEnv = environment({ ADMIN_API_URL: 'https://other.supabase.co/functions/v1/admin-api' })
    expect((await handleAdminNext(browser('/admin-next/api/catalogue/summary'), prodEnv, own)).status).toBe(404)
    expect((await handleAdminNext(browser('/admin-next/api/catalogue/options?brand=TOTO&code=EXAMPLE%23A'), prodEnv, own)).status).toBe(404)
    expect((await handleAdminNext(browser('/admin-next/api/me'), prodEnv, own)).status).toBe(200)
    // the long budget applies to batch stages only
    const budgets = []
    const real = AbortSignal.timeout
    AbortSignal.timeout = (ms) => { budgets.push(ms); return real.call(AbortSignal, ms) }
    try {
      await handleAdminNext(browser('/admin-next/api/catalogue/batches/run', { method: 'POST', body: '{}' }), env, ctx)
      await handleAdminNext(browser('/admin-next/api/catalogue/summary'), env, ctx)
    } finally { AbortSignal.timeout = real }
    expect(budgets).toEqual([100_000, 8_000])
  })

  it('does not route Partners or Projects: every method and sub-path is a 404 before the function is contacted', async () => {
    stubUpstream(json({ data: {} }))
    const env = environment()
    for (const [method, path] of [['GET', '/r/partners'], ['GET', '/r/partners/3'], ['POST', '/r/partners'], ['PATCH', '/r/projects/2'], ['DELETE', '/r/projects/2'], ['GET', '/r/projects/options'], ['GET', '/r/partners?q=a']]) {
      const response = await handleAdminNext(browser('/admin-next/api' + path, { method, body: method === 'GET' || method === 'DELETE' ? undefined : '{}' }), env, ctx)
      expect(response.status, `${method} ${path}`).toBe(404)
    }
    expect(calls).toHaveLength(0)
    // an unrelated generic resource is still routed (to the function, which owns RBAC)
    expect((await handleAdminNext(browser('/admin-next/api/r/banners'), env, ctx)).status).toBe(200)
  })
})
