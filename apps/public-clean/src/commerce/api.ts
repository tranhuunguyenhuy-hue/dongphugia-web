// /api/v2/* — Commerce v2: COM-01 cart check, COM-02 session, COM-03 order submit, COM-04 RFQ submit, COM-05 private order read, COM-06 self-recovery, COM-07 private RFQ read.
// Fail-closed controls on every route: flag, Origin, content type, 16 KiB, generic errors, redacted logs, no-store + noindex, no shared cache.
import type { Env } from '../env'
import { BUILD_SHA } from '../generated/build'
import { cartCheck } from './check'
import { callTxn, commerceReady, type Call, type TxnResult } from './txn'

const MAX_BODY = 16 * 1024
export const COOKIE = '__Host-dpg_sid'
const TOKEN = /^[A-Za-z0-9_-]{43}$/
const KEY = /^[A-Za-z0-9._:-]{8,100}$/
const CODE = /^BG-[0-9A-F]{10}$/
const ORDER_CODE = /^DH-[0-9A-F]{10}$/
const REF = /^CR-[0-9A-F]{8}$/
const DIGEST = /^[0-9a-f]{64}$/
/** Strict request shape for an RFQ: unknown fields (a client-supplied price, voucher or total, say) are refused rather than silently ignored. Values are validated by the database function. */
const only = (o: unknown, keys: string[]) => typeof o === 'object' && o !== null && !Array.isArray(o) && Object.keys(o).every(k => keys.includes(k))
const rfqShapeOk = (b: unknown) => {
  if (!only(b, ['attemptId', 'contact', 'lines'])) return false
  const x = b as Record<string, unknown>
  if (x.contact !== undefined && !only(x.contact, ['name', 'phone', 'email', 'note'])) return false
  return x.lines === undefined || (Array.isArray(x.lines) && x.lines.every(l => only(l, ['sku', 'qty', 'desired'])))
}
/** Strict request shape for an order: no price, voucher, fee or total field exists; unknown fields are refused. Values are validated (and every amount recomputed) by the database function. */
const orderShapeOk = (b: unknown) => {
  if (!only(b, ['attemptId', 'origin', 'contact', 'lines', 'expected'])) return false
  const x = b as Record<string, unknown>
  if (x.contact !== undefined && !only(x.contact, ['name', 'phone', 'email', 'address', 'note'])) return false
  if (x.expected !== undefined && !only(x.expected, ['termsDigest'])) return false
  return x.lines === undefined || (Array.isArray(x.lines) && x.lines.every(l => only(l, ['sku', 'qty'])))
}
const STATUS: Record<string, [number, string]> = {
  PRICE_CHANGED: [409, 'new_attempt'], ITEMS_NOT_ORDERABLE: [409, 'after_reload'], MIXED_SELECTION: [409, 'after_reload'],
  UNAVAILABLE: [503, 'safe'], SESSION_REQUIRED: [403, 'after_session'], NOT_FOUND_OR_DENIED: [404, 'never'], ATTEMPT_RECOVERY_REQUIRED: [409, 'staff_assisted'],
  IDEMPOTENCY_KEY_REUSED: [409, 'new_attempt'], ATTEMPT_KEY_MISMATCH: [409, 'after_reload'], RATE_LIMITED: [429, 'safe'], PRODUCT_UNAVAILABLE: [409, 'after_reload'],
  ITEMS_NOT_RFQ_ELIGIBLE: [409, 'after_reload'], VALIDATION_FAILED: [400, 'never'], INVALID_ITEMS: [400, 'never'], INVALID_QUANTITY: [400, 'never'], DUPLICATE_LINE: [400, 'never'],
  INVALID_SELECTION: [400, 'never'], INVALID_IDEMPOTENCY_KEY: [400, 'never'], VOUCHER_NOT_ELIGIBLE: [409, 'after_reload'], VOUCHER_EXCEEDS_ELIGIBLE_SUBTOTAL: [409, 'after_reload'],
  OFFER_EXPIRED: [409, 'after_reload'], OFFER_ACCEPTED: [409, 'after_reload'], OFFER_REPLACED: [409, 'after_reload'], OFFER_WITHDRAWN: [409, 'after_reload'], OFFER_DECLINED: [409, 'after_reload'], RFQ_CLOSED: [409, 'after_reload'], NOT_CONVERTED: [404, 'never'], CONSENT_STALE: [409, 'after_reload'],
  STATE_NOT_ALLOWED: [409, 'after_reload'], COSTS_NOT_CONFIRMED: [409, 'after_reload'], VERSION_CONFLICT: [409, 'after_reload'], ORDER_CANCELLED: [409, 'never'], FRESH_ACCEPTANCE_REQUIRED: [409, 'after_reload'],
  ORIGIN_FORBIDDEN: [403, 'never'], PAYLOAD_TOO_LARGE: [413, 'never'], UNSUPPORTED_MEDIA_TYPE: [415, 'never'], METHOD_NOT_ALLOWED: [405, 'never'], COMMERCE_DISABLED: [404, 'never'], INTERNAL_ERROR: [500, 'resolve_first'],
}

const requestId = () => crypto.randomUUID()
/** Every commerce response: private, never cached, never indexed, never sniffed. Set-Cookie is carried only by the two routes that issue the session. */
function reply(status: number, body: unknown, rid: string, extra: Record<string, string> = {}, cookie?: string): Response {
  const h = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin, Cookie', 'X-DPG-Source-SHA': BUILD_SHA, ...extra })
  if (cookie) h.append('Set-Cookie', cookie)
  return new Response(JSON.stringify(body), { status, headers: h })
}
const fail = (code: string, rid: string, details?: Record<string, unknown>, cookie?: string): Response => {
  const [status, retry] = STATUS[code] ?? STATUS.INTERNAL_ERROR
  const extra: Record<string, string> = {}
  const after = Number((details as { retryAfter?: unknown } | undefined)?.retryAfter)
  if (code === 'RATE_LIMITED' && Number.isFinite(after) && after > 0) extra['Retry-After'] = String(Math.floor(after))
  if (status === 405) extra.Allow = 'POST'
  return reply(status, { error: { code, retry, ...(details ? { details } : {}) }, meta: { requestId: rid } }, rid, extra, cookie)
}
const ok = (data: unknown, rid: string, cookie?: string, meta: Record<string, unknown> = {}) => reply(200, { data, meta: { requestId: rid, ...meta } }, rid, {}, cookie)

/** Same-origin only: a browser POST must carry an Origin equal to this deployment's origin (cross-site or missing Origin is refused). */
function originOk(request: Request, env: Env, url: URL): boolean {
  const origin = request.headers.get('Origin')
  if (!origin) return false
  const site = request.headers.get('Sec-Fetch-Site')
  if (site && site !== 'same-origin') return false
  const allowed = new Set([url.origin, env.APP_ORIGIN?.replace(/\/$/, '')].filter(Boolean))
  return allowed.has(origin)
}

async function readJson(request: Request, rid: string): Promise<{ body: unknown } | Response> {
  if (!/^application\/json(\s*;.*)?$/i.test(request.headers.get('Content-Type') ?? '')) return fail('UNSUPPORTED_MEDIA_TYPE', rid)
  const declared = Number(request.headers.get('Content-Length') ?? 0)
  if (declared > MAX_BODY) return fail('PAYLOAD_TOO_LARGE', rid)
  const bytes = new Uint8Array(await request.arrayBuffer())
  if (bytes.byteLength > MAX_BODY) return fail('PAYLOAD_TOO_LARGE', rid)
  try { return { body: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes) as string) } } catch { return fail('VALIDATION_FAILED', rid) }
}

// Best-effort, isolate-local limiter for the stateless read (COM-01). The durable limits (IP 8/10 min, phone 5/hour) live in the database for writes.
const hits = new Map<string, { n: number; reset: number }>()
function readLimited(ip: string, now = Date.now()): boolean {
  if (hits.size > 5000) hits.clear()
  const h = hits.get(ip)
  if (!h || h.reset <= now) { hits.set(ip, { n: 1, reset: now + 60_000 }); return false }
  return ++h.n > 120
}

const sha256 = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
const hex = (b: Uint8Array) => [...b].map(x => x.toString(16).padStart(2, '0')).join('')
const tokenHash = (token: string) => sha256(token)
async function ipHash(request: Request, env: Env): Promise<string> {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  return hex(await sha256(`dpg-ip-v1|${env.COMMERCE_PEPPER ?? ''}|${ip}`))
}
const newToken = () => { const b = crypto.getRandomValues(new Uint8Array(32)); return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }
const cookieOf = (request: Request): string | null => {
  for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
    const i = part.indexOf('='); if (i < 0) continue
    if (part.slice(0, i).trim() === COOKIE) { const v = part.slice(i + 1).trim(); return TOKEN.test(v) ? v : null }
  }
  return null
}
const setCookie = (token: string) => `${COOKIE}=${token}; Max-Age=2592000; Path=/; Secure; HttpOnly; SameSite=Lax` // lifetime is an Owner decision (D-10); it never bounds the idempotency ledger

/** An error is reported only as our own constant (COMMERCE_*) or a 5-char SQLSTATE; a driver message can echo a value, so it is never logged. */
const errorClass = (e: unknown) => {
  const m = String((e as Error)?.message ?? ''), c = String((e as { code?: unknown })?.code ?? '')
  return /^COMMERCE_[A-Z_]{1,40}$/.test(m) ? m : /^[0-9A-Z]{5}$/.test(c) ? `SQLSTATE_${c}` : 'ERROR'
}
function log(event: string, rid: string, extra: Record<string, unknown> = {}) {
  // Redacted by construction: event name, request id and an error class only. Never a body, a cookie, a key, a phone, an email or an IP.
  console.log(JSON.stringify({ event, rid, ...extra }))
}

function txnReply(r: TxnResult, rid: string, shape: (r: Extract<TxnResult, { ok: true }>) => unknown, cookie?: string): Response {
  if (r.ok) return ok(shape(r), rid, cookie)
  return fail(r.code in STATUS ? r.code : 'INTERNAL_ERROR', rid, r.details, cookie)
}
async function run(env: Env, call: Call, rid: string): Promise<TxnResult | Response> {
  try { return await callTxn(env, call) } catch (error) {
    log('COMMERCE_TXN_FAILURE', rid, { fn: call.fn, error: errorClass(error) })
    return fail('UNAVAILABLE', rid)
  }
}

/** Returns a Response for any /api/v2/* path, or null for paths outside the contract. */
export async function commerceRoute(request: Request, env: Env, url: URL): Promise<Response | null> {
  const p = url.pathname.replace(/\/+$/, '')
  if (!p.startsWith('/api/v2/') && p !== '/api/v2') return null
  const rid = requestId()
  if (!commerceReady(env)) return fail('COMMERCE_DISABLED', rid) // indistinguishable from an unknown route
  const rfqCode = /^\/api\/v2\/rfqs\/([^/]{1,40})$/.exec(p)?.[1], orderCode = /^\/api\/v2\/orders\/([^/]{1,40})$/.exec(p)?.[1]
  const decideM = /^\/api\/v2\/rfqs\/([^/]{1,40})\/versions\/([0-9]{1,5})\/(accept|decline)$/.exec(p), rfqOrderM = /^\/api\/v2\/rfqs\/([^/]{1,40})\/order$/.exec(p)
  const adjustM = /^\/api\/v2\/rfqs\/([^/]{1,40})\/adjustments$/.exec(p), changeM = /^\/api\/v2\/orders\/([^/]{1,40})\/change-requests$/.exec(p)
  const decisionM = /^\/api\/v2\/orders\/([^/]{1,40})\/change-requests\/([^/]{1,20})\/decision$/.exec(p)
  const route = p === '/api/v2/cart/check' ? 'check' : p === '/api/v2/session' ? 'session' : p === '/api/v2/rfqs' ? 'rfqs' : p === '/api/v2/orders' ? 'orders' : p === '/api/v2/submissions' ? 'submissions' : rfqCode ? 'rfq' : orderCode ? 'order'
    : decideM ? 'decide' : rfqOrderM ? 'rfqOrder' : adjustM ? 'adjust' : changeM ? 'change' : decisionM ? 'decision' : null
  if (!route) return fail('COMMERCE_DISABLED', rid)
  const reads = route === 'submissions' || route === 'rfq' || route === 'order' || route === 'rfqOrder'
  if (request.method !== (reads ? 'GET' : 'POST')) return fail('METHOD_NOT_ALLOWED', rid, undefined)
  if (!reads && !originOk(request, env, url)) return fail('ORIGIN_FORBIDDEN', rid)
  if (reads && request.headers.get('Sec-Fetch-Site') && !['same-origin', 'none'].includes(request.headers.get('Sec-Fetch-Site')!)) return fail('ORIGIN_FORBIDDEN', rid)
  try {
    if (route === 'check') {
      if (readLimited(request.headers.get('CF-Connecting-IP') ?? 'unknown')) return fail('RATE_LIMITED', rid, { retryAfter: 60 })
      const parsed = await readJson(request, rid); if (parsed instanceof Response) return parsed
      const out = await cartCheck(env, parsed.body)
      if ('status' in out) return fail(out.code, rid, out.details)
      return ok(out.result, rid, undefined, { priceAt: out.priceAt })
    }
    if (route === 'session') {
      const parsed = await readJson(request, rid); if (parsed instanceof Response) return parsed
      if (typeof parsed.body !== 'object' || parsed.body === null || Array.isArray(parsed.body) || Object.keys(parsed.body).length) return fail('VALIDATION_FAILED', rid)
      const existing = cookieOf(request), token = existing ?? newToken() // a valid cookie is never rotated
      const r = await run(env, { fn: 'session_bootstrap', token: await tokenHash(token) }, rid)
      if (r instanceof Response) return r
      return txnReply(r, rid, x => ({ session: x.session }), r.ok && !existing ? setCookie(token) : undefined)
    }
    if (route === 'rfqs') {
      const key = request.headers.get('Idempotency-Key') ?? ''
      if (!KEY.test(key)) return fail('INVALID_IDEMPOTENCY_KEY', rid)
      const parsed = await readJson(request, rid); if (parsed instanceof Response) return parsed
      if (!rfqShapeOk(parsed.body)) return fail('VALIDATION_FAILED', rid)
      const token = cookieOf(request)
      if (!token) { // NOTHING is written for the request; the response itself issues the session so one repeat suffices (COM-02)
        const fresh = newToken()
        const boot = await run(env, { fn: 'session_bootstrap', token: await tokenHash(fresh) }, rid)
        if (boot instanceof Response) return boot
        return fail('SESSION_REQUIRED', rid, undefined, boot.ok ? setCookie(fresh) : undefined)
      }
      const r = await run(env, { fn: 'rfq_submit', token: await tokenHash(token), key, ipHash: await ipHash(request, env), input: parsed.body }, rid)
      if (r instanceof Response) return r
      return txnReply(r, rid, x => ({ rfq: x.rfq, submittedLines: x.submittedLines, replayed: x.replayed }))
    }
    if (route === 'orders') {
      const key = request.headers.get('Idempotency-Key') ?? ''
      if (!KEY.test(key)) return fail('INVALID_IDEMPOTENCY_KEY', rid)
      const parsed = await readJson(request, rid); if (parsed instanceof Response) return parsed
      if (!orderShapeOk(parsed.body)) return fail('VALIDATION_FAILED', rid)
      const token = cookieOf(request)
      if (!token) { // as for the RFQ: nothing is written, the response issues the session, one repeat suffices
        const fresh = newToken()
        const boot = await run(env, { fn: 'session_bootstrap', token: await tokenHash(fresh) }, rid)
        if (boot instanceof Response) return boot
        return fail('SESSION_REQUIRED', rid, undefined, boot.ok ? setCookie(fresh) : undefined)
      }
      const r = await run(env, { fn: 'order_submit', token: await tokenHash(token), key, ipHash: await ipHash(request, env), input: parsed.body }, rid)
      if (r instanceof Response) return r
      if (!r.ok) return fail(r.code in STATUS ? r.code : 'INTERNAL_ERROR', rid, r.details)
      return reply(r.replayed ? 200 : 201, { data: { order: r.order, submittedLines: r.submittedLines, replayed: r.replayed }, meta: { requestId: rid } }, rid)
    }
    if (route === 'decide' || route === 'adjust' || route === 'change' || route === 'decision') {
      const key = request.headers.get('Idempotency-Key') ?? ''
      if (!KEY.test(key)) return fail('INVALID_IDEMPOTENCY_KEY', rid)
      const parsed = await readJson(request, rid); if (parsed instanceof Response) return parsed
      const b = parsed.body as Record<string, unknown>
      const token = cookieOf(request)
      if (!token) return fail('SESSION_REQUIRED', rid)   // these act on something that already exists, so there is nothing to recover by issuing a session here
      const th = await tokenHash(token)
      let call: Call
      if (route === 'decide') { // accept/decline of ONE quote version: no body at all (no price or total can be supplied)
        if (!only(b, [])) return fail('VALIDATION_FAILED', rid)
        if (!CODE.test(decideM![1])) return fail('NOT_FOUND_OR_DENIED', rid)
        call = { fn: 'quote_decide', token: th, key, code: decideM![1], version: Number(decideM![2]), accept: decideM![3] === 'accept' }
      } else if (route === 'adjust') {
        if (!only(b, ['message']) || typeof b.message !== 'string') return fail('VALIDATION_FAILED', rid)
        if (!CODE.test(adjustM![1])) return fail('NOT_FOUND_OR_DENIED', rid)
        call = { fn: 'rfq_adjust', token: th, key, ipHash: await ipHash(request, env), code: adjustM![1], message: b.message }
      } else if (route === 'change') {
        if (!only(b, ['kind', 'message']) || typeof b.kind !== 'string' || (b.message !== undefined && typeof b.message !== 'string')) return fail('VALIDATION_FAILED', rid)
        if (!ORDER_CODE.test(changeM![1])) return fail('NOT_FOUND_OR_DENIED', rid)
        call = { fn: 'order_change_request', token: th, key, ipHash: await ipHash(request, env), code: changeM![1], kind: b.kind, message: (b.message as string | undefined) ?? '' }
      } else { // consent is bound to the EXACT terms digest the customer saw; no amount is accepted from the client
        if (!only(b, ['decision', 'termsDigest']) || typeof b.decision !== 'string' || (b.termsDigest !== undefined && (typeof b.termsDigest !== 'string' || !DIGEST.test(b.termsDigest)))) return fail('VALIDATION_FAILED', rid)
        if (!ORDER_CODE.test(decisionM![1]) || !REF.test(decisionM![2])) return fail('NOT_FOUND_OR_DENIED', rid)
        call = { fn: 'order_change_decision', token: th, key, code: decisionM![1], ref: decisionM![2], decision: b.decision, digest: (b.termsDigest as string | undefined) ?? null }
      }
      const r = await run(env, call, rid)
      if (r instanceof Response) return r
      if (!r.ok) return fail(r.code in STATUS ? r.code : 'INTERNAL_ERROR', rid, r.details)
      return reply(r.replayed ? 200 : 201, { data: { rfq: r.rfq, order: r.order, changeRequest: r.changeRequest, replayed: r.replayed === true }, meta: { requestId: rid } }, rid)
    }
    const token = cookieOf(request)
    if (!token) return fail('SESSION_REQUIRED', rid)
    if (route === 'submissions') {
      const r = await run(env, { fn: 'submissions_list', token: await tokenHash(token) }, rid)
      return r instanceof Response ? r : txnReply(r, rid, x => ({ items: x.items }))
    }
    if (route === 'rfqOrder') {
      if (!CODE.test(rfqOrderM![1])) return fail('NOT_FOUND_OR_DENIED', rid)
      const o = await run(env, { fn: 'order_for_rfq', token: await tokenHash(token), code: rfqOrderM![1] }, rid)
      return o instanceof Response ? o : txnReply(o, rid, x => ({ order: x.order }))
    }
    if (route === 'order') {
      if (!ORDER_CODE.test(orderCode ?? '')) return fail('NOT_FOUND_OR_DENIED', rid)
      const o = await run(env, { fn: 'order_read', token: await tokenHash(token), code: orderCode! }, rid)
      return o instanceof Response ? o : txnReply(o, rid, x => ({ order: x.order }))
    }
    if (!CODE.test(rfqCode ?? '')) return fail('NOT_FOUND_OR_DENIED', rid) // one body for unknown, malformed and foreign
    const r = await run(env, { fn: 'rfq_read', token: await tokenHash(token), code: rfqCode! }, rid)
    return r instanceof Response ? r : txnReply(r, rid, x => ({ rfq: x.rfq }))
  } catch (error) {
    log('COMMERCE_FAILURE', rid, { route, error: errorClass(error) })
    return fail(route === 'check' ? 'UNAVAILABLE' : 'INTERNAL_ERROR', rid)
  }
}
