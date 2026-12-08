// Edge page cache (Release 01 #696). Public pages are anonymous, read-only and carry no cookies, so a short-lived copy per build and path is safe.
// Freshness is enforced here (not by HTTP max-age): FRESH_MS fresh, then up to STALE_MS served while one background refresh replaces it, so price
// and catalogue changes show within FRESH_MS + STALE_MS at most. Only 200 HTML without a query string is stored; anything else is a plain MISS.
// The key carries the build SHA: a new deployment never serves a copy rendered by an older build.
import { BUILD_SHA } from './generated/build'

export const FRESH_MS = 60_000
export const STALE_MS = 120_000
const STORE_SECONDS = 300 // lifetime handed to the Cache API; the real freshness window is the one above
const PATHS = [/^\/$/, /^\/bai-viet\/?$/, /^\/bai-viet\/[a-z0-9-]{1,120}\/[a-z0-9-]{1,160}\/?$/, /^\/danh-muc\/(?:[A-Za-z0-9.]{3,8}|tat-ca)\/?$/, /^\/san-pham\/[^/]{1,120}\/?$/]
const AT = 'X-DPG-Cached-At'

export function cacheKey(request: Request, url: URL): Request | null {
  if (request.method !== 'GET' || url.search || request.headers.has('Authorization')) return null
  if (!PATHS.some(r => r.test(url.pathname))) return null
  return new Request(`https://dpg-edge-cache.internal/${BUILD_SHA}/${url.host}${url.pathname}`)
}

type CacheLike = Pick<Cache, 'match' | 'put'>
const defaultCache = (): CacheLike | undefined => (globalThis as { caches?: { default?: Cache } }).caches?.default

export async function withEdgeCache(request: Request, url: URL, ctx: Pick<ExecutionContext, 'waitUntil'>, handle: () => Promise<Response>, cache: CacheLike | undefined = defaultCache(), now = Date.now()): Promise<Response> {
  const key = cacheKey(request, url)
  if (!key || !cache) return handle()
  const store = async (res: Response) => {
    if (res.status !== 200 || !(res.headers.get('Content-Type') ?? '').startsWith('text/html') || res.headers.has('Set-Cookie')) return
    const copy = new Response(res.clone().body, { status: 200, headers: res.headers })
    copy.headers.set(AT, String(Date.now())); copy.headers.set('Cache-Control', `public, max-age=${STORE_SECONDS}`)
    await cache.put(key, copy).catch(() => undefined)
  }
  const hit = await cache.match(key).catch(() => undefined)
  const age = hit ? now - Number(hit.headers.get(AT)) : Infinity
  if (hit && age >= 0 && age < FRESH_MS + STALE_MS) {
    if (age >= FRESH_MS) ctx.waitUntil(handle().then(store).catch(() => undefined))
    const h = new Headers(hit.headers); h.delete(AT); h.set('Cache-Control', 'public, max-age=0, must-revalidate'); h.set('X-DPG-Cache', age >= FRESH_MS ? 'STALE' : 'HIT')
    return new Response(hit.body, { status: 200, headers: h })
  }
  const res = await handle()
  ctx.waitUntil(store(res))
  const out = new Response(res.body, res); out.headers.set('X-DPG-Cache', 'MISS')
  return out
}
