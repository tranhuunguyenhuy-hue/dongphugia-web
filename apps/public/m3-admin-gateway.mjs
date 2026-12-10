// Same-origin gateway for the static Admin shell (M3 G4 pilot). Runs inside the combined staging Worker:
// it does NO rendering and NO database access; it validates the browser request, signs it and forwards it to the
// Supabase Edge Function `admin-api` (TEST project only). Source is concatenated into worker.mjs by the builder, so
// this file may only import ./m3-admin-envelope.mjs (a byte-identical copy of the function's envelope, enforced by a test).
import { routeOf, signEnvelope } from './m3-admin-envelope.mjs' // inline-import

export const ADMIN_NEXT_BASE = '/admin-next'
const API_PREFIX = `${ADMIN_NEXT_BASE}/api`
const SESSION_COOKIE = 'dpg-admin-session'
// Default (staging) target is the isolated TEST project. A caller (the Production dispatch) may pass its own exact pattern;
// the function URL and the signing secret are always validated against the pattern of the deployment that owns them.
const APPROVED_FUNCTION_URL = /^https:\/\/uybumsnyqpwcidjxmfsv\.supabase\.co\/functions\/v1\/admin-api$/
const ROUTES = [
  { method: 'POST', pattern: /^\/login$/ }, { method: 'POST', pattern: /^\/logout$/ }, { method: 'GET', pattern: /^\/me$/ },
  // Generic resources (blog, banners, ...): the function owns the resource registry and RBAC; the gateway only checks shape.
  { method: 'GET', pattern: /^\/schema$/ },
  { method: 'GET', pattern: /^\/r\/[a-z][a-z0-9-]{1,40}$/ }, { method: 'POST', pattern: /^\/r\/[a-z][a-z0-9-]{1,40}$/ },
  { method: 'GET', pattern: /^\/r\/[a-z][a-z0-9-]{1,40}\/options$/ },
  { method: 'GET', pattern: /^\/r\/[a-z][a-z0-9-]{1,40}\/\d{1,9}$/ }, { method: 'PATCH', pattern: /^\/r\/[a-z][a-z0-9-]{1,40}\/\d{1,9}$/ },
  { method: 'DELETE', pattern: /^\/r\/[a-z][a-z0-9-]{1,40}\/\d{1,9}$/ },
  // Commerce v1 inbox (dpg_commerce), assignees, dashboard (dedicated handlers in the function). The legacy /orders and /quotes routes are retired.
  { method: 'GET', pattern: /^\/(dashboard|assignees)$/ }, { method: 'GET', pattern: /^\/sales\/summary$/ },
  { method: 'POST', pattern: /^\/sales\/(orders|quotes)\/list$/ }, { method: 'GET', pattern: /^\/sales\/(orders|quotes)\/\d{1,9}$/ },
  { method: 'POST', pattern: /^\/sales\/(orders|quotes)\/\d{1,9}\/(status|note|assign)$/ },
  { method: 'POST', pattern: /^\/products\/bulk$/ },
  { method: 'GET', pattern: /^\/products\/\d{1,9}\/variants$/ }, { method: 'POST', pattern: /^\/products\/\d{1,9}\/variants$/ }, { method: 'DELETE', pattern: /^\/products\/\d{1,9}\/variants\/\d{1,9}$/ },
]
// Owner scope decision (#309): shared catalogue master data is Dev-managed. The Admin may only read id/label options for the
// product forms; the gateway refuses everything else for these keys before contacting the function (which enforces it too).
const MASTER_DATA_ROUTE = /^\/r\/(categories|subcategories|brands|catalog-taxons|product-types|product-sub-types|spec-definitions|spec-options|origins|colors|materials)(\/|$)/
const MASTER_DATA_OPTIONS = /^\/r\/[a-z-]+\/options$/
// Owner decision (#310): the Partners and Projects pages are hidden from the Admin until the M5 review. The function keeps its
// resource definitions; the gateway simply does not route them, so neither the UI nor a direct API call can reach them.
const HIDDEN_RESOURCE_ROUTE = /^\/r\/(partners|projects)(\/|$)/
// Project CA (#618): the manufacturer-first catalogue routes exist ONLY on the isolated TEST function (the default approved pattern); a deployment that passes
// its own pattern (Production) does not route them. Batch stages touch thousands of rows, so they get a longer upstream budget (the Edge Function wall limit is 150 s).
const CATALOGUE_ROUTES = [
  { method: 'GET', pattern: /^\/catalogue\/(summary|options|exceptions|eligibility)$/ },
  { method: 'POST', pattern: /^\/catalogue\/(exceptions\/state|eligibility|eligibility\/revoke|uploads|uploads\/discard|batches\/run|batches\/rollback)$/ },
]
// #703/#704: transaction operations on the isolated dpg_txn schema (RFQ inbox, orders, quote versions, change requests) are available on TEST and on an explicitly configured Production gateway.
// Codes are matched exactly (BG-/DH-/CR- + hex), so no free text, search term or query string can ever be part of a route.
const TXN_ROUTES = [
  { method: 'POST', pattern: /^\/rfqs\/list$/ }, { method: 'GET', pattern: /^\/rfqs\/BG-[0-9A-F]{10}$/ }, { method: 'POST', pattern: /^\/rfqs\/BG-[0-9A-F]{10}\/(status|note)$/ },
  { method: 'POST', pattern: /^\/txn\/orders\/list$/ }, { method: 'GET', pattern: /^\/txn\/orders\/DH-[0-9A-F]{10}$/ },
  { method: 'POST', pattern: /^\/txn\/orders\/DH-[0-9A-F]{10}\/(status|note|details|fees|instruction|payments|fulfilments|events)$/ },
  { method: 'POST', pattern: /^\/txn\/orders\/DH-[0-9A-F]{10}\/change-requests\/CR-[0-9A-F]{8}\/resolve$/ },
  { method: 'POST', pattern: /^\/txn\/rfqs\/BG-[0-9A-F]{10}\/(versions|external-acceptance|events)$/ }, { method: 'POST', pattern: /^\/txn\/rfqs\/BG-[0-9A-F]{10}\/versions\/[0-9]{1,5}\/withdraw$/ },
]
const CATALOGUE_LONG_ROUTE = /^\/catalogue\/batches\/(run|rollback)$/
const MAX_BODY_BYTES = 600_000
const UPSTREAM_TIMEOUT_MS = 8_000
const CATALOGUE_TIMEOUT_MS = 100_000
// The TEST project database lives in Singapore: run the Edge Function next to it instead of next to the caller.
const ADMIN_API_REGION = 'ap-southeast-1'

export function isAdminNextPath(pathname) {
  return pathname === ADMIN_NEXT_BASE || pathname.startsWith(`${ADMIN_NEXT_BASE}/`)
}

const baseHeaders = (sourceSha) => ({
  'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow',
  ...(sourceSha ? { 'x-dpg-source-sha': sourceSha } : {}),
})
const jsonError = (status, code, sourceSha, extra = {}) =>
  new Response(JSON.stringify({ error: { code } }), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...baseHeaders(sourceSha), ...extra } })

function readCookie(request, name) {
  const header = request.headers.get('cookie') ?? ''
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim()
  }
  return ''
}
const sessionCookie = (token, expiresAt) => {
  const maxAge = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000))
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`
}
const clearedCookie = `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`

/** True only for a browser request that provably originates from this Worker's own pages. */
function isSameOriginMutation(request, stagingOrigin) {
  if (request.headers.get('origin') !== stagingOrigin) return false
  const site = request.headers.get('sec-fetch-site')
  return site === null || site === 'same-origin'
}

export async function handleAdminNext(request, environment, { sourceSha, stagingOrigin, approvedFunctionUrl = APPROVED_FUNCTION_URL, productionTransactions = false }) {
  const url = new URL(request.url)
  if (!url.pathname.startsWith(`${API_PREFIX}/`)) {
    // Static shell: real files are served by the assets binding before the Worker runs; this is the SPA fallback.
    if (request.method !== 'GET' && request.method !== 'HEAD') return jsonError(405, 'METHOD_NOT_ALLOWED', sourceSha, { allow: 'GET, HEAD' })
    if (/\.[a-z0-9]{1,8}$/i.test(url.pathname)) return jsonError(404, 'NOT_FOUND', sourceSha)
    const shell = await environment.ASSETS.fetch(new Request(new URL(`${ADMIN_NEXT_BASE}/`, url.origin), { method: 'GET' }))
    if (!shell.ok) return jsonError(404, 'NOT_FOUND', sourceSha)
    const headers = new Headers(shell.headers)
    for (const [name, value] of Object.entries(baseHeaders(sourceSha))) headers.set(name, value)
    return new Response(shell.body, { status: 200, headers })
  }

  const route = url.pathname.slice(API_PREFIX.length) + url.search
  const path = url.pathname.slice(API_PREFIX.length)
  const catalogueEnabled = approvedFunctionUrl === APPROVED_FUNCTION_URL // the TEST function only: Production passes its own pattern
  const routed = ROUTES.some((entry) => entry.method === request.method && entry.pattern.test(path))
    || (catalogueEnabled && CATALOGUE_ROUTES.some((entry) => entry.method === request.method && entry.pattern.test(path)))
    || ((catalogueEnabled || productionTransactions) && TXN_ROUTES.some((entry) => entry.method === request.method && entry.pattern.test(path)))
  if (HIDDEN_RESOURCE_ROUTE.test(path) || !routed) return jsonError(404, 'NOT_FOUND', sourceSha)
  if (MASTER_DATA_ROUTE.test(path) && !(request.method === 'GET' && MASTER_DATA_OPTIONS.test(path))) return jsonError(403, 'DEV_MANAGED', sourceSha)
  const mutation = request.method !== 'GET'
  if (mutation && !isSameOriginMutation(request, stagingOrigin)) return jsonError(403, 'ORIGIN_NOT_ALLOWED', sourceSha)
  const functionUrl = environment.ADMIN_API_URL, secret = environment.ADMIN_API_HMAC_SECRET
  if (typeof functionUrl !== 'string' || !approvedFunctionUrl.test(functionUrl) || typeof secret !== 'string' || secret.length < 32) {
    return jsonError(503, 'ADMIN_API_NOT_CONFIGURED', sourceSha)
  }

  let body = ''
  if (mutation) {
    if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return jsonError(415, 'UNSUPPORTED_MEDIA_TYPE', sourceSha)
    body = await request.text()
    if (body.length > MAX_BODY_BYTES) return jsonError(413, 'BODY_TOO_LARGE', sourceSha)
  }
  const target = `${functionUrl}${route}`
  const sessionToken = readCookie(request, SESSION_COOKIE)
  const headers = await signEnvelope(secret, {
    method: request.method, route: routeOf(target), body,
    clientIp: request.headers.get('cf-connecting-ip') ?? '', origin: mutation ? stagingOrigin : '',
    sessionToken: /^[0-9a-f]{64}$/.test(sessionToken) ? sessionToken : undefined,
  })
  let upstream
  try {
    upstream = await fetch(target, {
      method: request.method, headers: { ...headers, 'x-region': ADMIN_API_REGION, ...(mutation ? { 'content-type': 'application/json' } : {}) },
      body: mutation ? body : undefined, signal: AbortSignal.timeout(CATALOGUE_LONG_ROUTE.test(path) ? CATALOGUE_TIMEOUT_MS : UPSTREAM_TIMEOUT_MS), redirect: 'manual',
    })
  } catch {
    return jsonError(502, 'UPSTREAM_UNAVAILABLE', sourceSha)
  }
  const text = await upstream.text()
  let payload
  try { payload = JSON.parse(text) } catch { return jsonError(502, 'UPSTREAM_INVALID', sourceSha) }
  // Only the admin-api contract is relayed ({data} or {error:{code}}); anything else (platform errors such as a
  // missing function) is replaced by a generic code so no provider message or detail reaches the browser.
  const conforming = payload !== null && typeof payload === 'object'
    && (('data' in payload) || (typeof payload.error?.code === 'string' && /^[A-Z_]{3,40}$/.test(payload.error.code)))
  if (!conforming) return jsonError(502, 'UPSTREAM_INVALID', sourceSha)
  const extra = {}
  if (path === '/login' && upstream.status === 200 && typeof payload?.data?.token === 'string') {
    extra['set-cookie'] = sessionCookie(payload.data.token, payload.data.expires_at)
    delete payload.data.token // the session token only ever travels in the HttpOnly cookie
  } else if (path === '/logout' || (upstream.status === 401 && path === '/me')) {
    extra['set-cookie'] = clearedCookie
  }
  return new Response(JSON.stringify(payload), {
    status: upstream.status, headers: { 'content-type': 'application/json; charset=utf-8', ...baseHeaders(sourceSha), ...extra },
  })
}
