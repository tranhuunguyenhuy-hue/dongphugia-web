// Edge page cache (Release 01 #696). Public pages are anonymous, read-only and carry no cookies, so a short-lived copy per build and path is safe.
// Freshness is enforced here (not by HTTP max-age): FRESH_MS fresh, then up to STALE_MS served while one background refresh replaces it, so price
// and catalogue changes show within FRESH_MS + STALE_MS at most. Only 200 HTML without a query string is stored; anything else is a plain MISS.
// The key carries the build SHA: a new deployment never serves a copy rendered by an older build.
import { BUILD_SHA } from './generated/build'
import { dbOverloaded } from './data/db'

/** Ends every fully rendered progressive page; a streamed page without it is never stored. */
export const STREAM_COMPLETE = '<!--DPG:OK-->'
export const FRESH_MS = 60_000
export const STALE_MS = 120_000
const STORE_SECONDS = 300 // lifetime handed to the Cache API; the real freshness window is the one above
const PATHS = [/^\/$/, /^\/bai-viet\/?$/, /^\/bai-viet\/[a-z0-9-]{1,120}\/[a-z0-9-]{1,160}\/?$/, /^\/danh-muc\/(?:[A-Za-z0-9.]{3,8}|tat-ca)\/?$/, /^\/san-pham\/[^/]{1,120}\/?$/]
const AT = 'X-DPG-Cached-At'

// Header suggestions (#696 P0-1): anonymous public catalogue reads only. The key is the exact normalised text the search reads (trim, first 80
// characters), so a hit is the very answer the read would give; short texts only (bounded key size and cardinality); any cookie or credential,
// any other query parameter, or a non-200 answer is never cached. Same FRESH_MS + STALE_MS window as pages.
export const SEARCH_CACHE_MAX = 40
function searchKey(request: Request, url: URL): Request | null {
  if (request.headers.has('Cookie')) return null
  const params = [...url.searchParams.keys()]
  if (params.length !== 1 || params[0] !== 'q') return null
  const s = (url.searchParams.get('q') ?? '').trim().slice(0, 80)
  if (s.length < 2 || s.length > SEARCH_CACHE_MAX) return null
  return new Request(`https://dpg-edge-cache.internal/${BUILD_SHA}/${url.host}/api/search?q=${encodeURIComponent(s)}`)
}

export function cacheKey(request: Request, url: URL): Request | null {
  if (request.method !== 'GET' || request.headers.has('Authorization')) return null
  if (url.pathname === '/api/search') return searchKey(request, url)
  if (!PATHS.some(r => r.test(url.pathname))) return null
  // The only query that keeps a page cacheable is the product option picker (?sku=<digits>): the page is a pure function of code + sku, so a warmed variant is a HIT.
  const sku = url.search ? /^\?sku=(\d{1,18})$/.exec(url.search)?.[1] : ''
  if (sku === undefined || (sku && !url.pathname.startsWith('/san-pham/'))) return null
  return new Request(`https://dpg-edge-cache.internal/${BUILD_SHA}/${url.host}${url.pathname}${sku ? `?sku=${sku}` : ''}`)
}

type CacheLike = Pick<Cache, 'match' | 'put'>
// #696 stability: at most ONE background refresh per cache key per isolate. Concurrent STALE hits on the same page used to start one full
// re-render each; now they share the one in flight, and its entry is cleared when it settles (success or failure) so the next STALE hit retries.
const refreshing = new Map<string, Promise<void>>()
export const __refreshesInFlight = () => refreshing.size
const defaultCache = (): CacheLike | undefined => (globalThis as { caches?: { default?: Cache } }).caches?.default

export async function withEdgeCache(request: Request, url: URL, ctx: Pick<ExecutionContext, 'waitUntil'>, handle: () => Promise<Response>, cache: CacheLike | undefined = defaultCache(), now = Date.now()): Promise<Response> {
  const key = cacheKey(request, url)
  if (!key || !cache) return handle()
  const store = async (res: Response) => {
    const type = res.headers.get('Content-Type') ?? ''
    const storable = type.startsWith('text/html') || (url.pathname === '/api/search' && type.startsWith('application/json'))
    if (res.status !== 200 || !storable || res.headers.has('Set-Cookie')) return
    const streamed = res.headers.get('X-DPG-Stream') === '1'
    const clone = res.clone() // taken before the caller consumes the body
    // A progressive page is stored only when it ended complete: a late read failure (notice + empty data) is never cached as success.
    const text = streamed ? await clone.text() : null
    if (text !== null && !text.endsWith(STREAM_COMPLETE)) return
    const headers = new Headers(res.headers); headers.delete('X-DPG-Stream')
    const copy = new Response(text ?? clone.body, { status: 200, headers })
    copy.headers.set(AT, String(Date.now())); copy.headers.set('Cache-Control', `public, max-age=${STORE_SECONDS}`)
    await cache.put(key, copy).catch(() => undefined)
  }
  const hit = await cache.match(key).catch(() => undefined)
  const age = hit ? now - Number(hit.headers.get(AT)) : Infinity
  if (hit && age >= 0 && age < FRESH_MS + STALE_MS) {
    // The copy being served is still inside its freshness window (fresh + stale); while the database is overloaded the optional background
    // refresh is not started at all (a later STALE hit, or the MISS after the window, renders normally). Nothing extends the window.
    if (age >= FRESH_MS && !refreshing.has(key.url) && !dbOverloaded()) {
      const job = handle().then(store).catch(() => undefined).finally(() => { refreshing.delete(key.url) })
      refreshing.set(key.url, job)
      ctx.waitUntil(job)
    }
    const h = new Headers(hit.headers); h.delete(AT); h.set('Cache-Control', 'public, max-age=0, must-revalidate'); h.set('X-DPG-Cache', age >= FRESH_MS ? 'STALE' : 'HIT')
    return new Response(hit.body, { status: 200, headers: h })
  }
  const res = await handle()
  ctx.waitUntil(store(res))
  const out = new Response(res.body, res); out.headers.set('X-DPG-Cache', 'MISS')
  return out
}
