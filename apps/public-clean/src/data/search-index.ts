// Header search index (#696 B-hybrid, Owner GO 7730309678). A compact, complete snapshot of the PUBLIC catalogue identity (code, name, brand, type,
// code aliases) so the search panel can show verified local matches on every keystroke; prices, vouchers, availability and images are never in it
// (they come only from the authoritative /api/search answer). The client reproduces searchRows() exactly from this file:
//   code hits  = code keys with the typed prefix, grouped by SKU, exact first then sku order, 60;
//   name hits  = products whose name contains every folded token, not already a code-hit product, product order, 60; one representative option each;
//   result     = exact, code before name, then the server's own `ORDER BY upper(mfr_code), sku_id` rank (shipped, so collation never differs).
// Freshness is bounded: an index is served for at most INDEX_MAX_AGE_MS after it was built (edge copy + browser max-age together).
import type { Env } from '../env'
import { BUILD_SHA } from '../generated/build'
import { afterResponse, withCatalogue, type Q } from './db'

export const INDEX_FRESH_MS = 240_000
export const INDEX_MAX_AGE_MS = 300_000
const INDEX_FORMAT = 'DPGIDX3'

interface IndexRow { sku_id: string; product_id: string; mfr_code: string; brand: string; type48: string; name: string; prank: string | number; crank: string | number; keys: string[] | null }

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
export const codeKey = (s: string) => s.toUpperCase().replace(/\s+/g, '')

/** One read of the public views (the same two the suggestions read): options with their representative and code ranks, and every public code key. */
export async function readIndexRows(q: Q): Promise<IndexRow[]> {
  return q<IndexRow>(`
      WITH o AS MATERIALIZED (
        SELECT o.sku_id, o.product_id, o.mfr_code, o.brand, o.type48, o.name,
          row_number() OVER (PARTITION BY o.product_id ORDER BY o.price ASC NULLS LAST, o.sku_id) AS prank,
          row_number() OVER (ORDER BY upper(o.mfr_code), o.sku_id) AS crank
        FROM dpg_catalog.public_option o WHERE o.market = 'VN'
      ), k AS MATERIALIZED (
        SELECT l.sku_id, array_agg(l.code_key ORDER BY l.code_key) AS keys FROM dpg_catalog.public_code_lookup l WHERE l.market = 'VN' GROUP BY l.sku_id
      )
      SELECT o.*, k.keys FROM o LEFT JOIN k ON k.sku_id = o.sku_id ORDER BY o.sku_id`)
}

/** Serialises the rows (already ordered by sku_id) into the compact text index. */
export function buildIndexText(rows: IndexRow[]): string {
  const sorted = [...rows].sort((a, b) => (BigInt(a.sku_id) < BigInt(b.sku_id) ? -1 : BigInt(a.sku_id) > BigInt(b.sku_id) ? 1 : 0))
  const names = [...new Set(sorted.map(r => r.name))].sort(), ni = new Map(names.map((n, i) => [n, i]))
  const brands = [...new Set(sorted.map(r => r.brand))].sort(), types = [...new Set(sorted.map(r => r.type48))].sort()
  // Product index in product_id order: the name-hit limit and order are by product_id.
  const prods = [...new Set(sorted.map(r => r.product_id))].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0)), pi = new Map(prods.map((p, i) => [p, i]))
  const lines = [INDEX_FORMAT, String(names.length), ...names.map(esc), brands.join('|'), types.join('|')]
  const aliases: string[] = []
  sorted.forEach((r, i) => {
    const keys = r.keys ?? [], primary = codeKey(r.mfr_code)
    // A SKU is reachable by code only through its public code keys: the code itself when it is one (flag '0' otherwise), every other key as an alias.
    // A SKU without any code key (flag 'x') is never a hit on its own (the server matches names on the code lookup too), but can still represent its product.
    lines.push([esc(r.mfr_code), pi.get(r.product_id)!.toString(16), ni.get(r.name)!.toString(16), String(brands.indexOf(r.brand)), types.indexOf(r.type48).toString(16),
      Number(r.prank) === 1 ? '1' : '', Number(r.crank).toString(16), !keys.length ? 'x' : keys.includes(primary) ? '' : '0'].join('\t'))
    for (const k of keys) if (k !== primary) aliases.push('=' + esc(k) + '\t' + i.toString(16))
  })
  return [...lines, ...aliases].join('\n')
}

async function sha(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(d)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('')
}

interface Built { body: string; hash: string; builtAt: number }
type CacheLike = Pick<Cache, 'match' | 'put'>
// Per isolate: the last index and the single build in flight. Concurrent requests in one isolate share one read; other isolates of the same colo
// see the edge copy once it is stored (no cross-isolate lock exists without new infrastructure; a cold colo can see one build per isolate).
let memo: Built | null = null
let inflight: Promise<Built> | null = null
export const __resetIndexState = () => { memo = null; inflight = null }

const keyFor = (host: string) => new Request(`https://dpg-edge-cache.internal/${BUILD_SHA}/${host}/api/search-index`)

async function build(env: Env, cache: CacheLike | undefined, host: string, now: () => number): Promise<Built> {
  if (!inflight) {
    const job = (async () => {
      const started = now()
      const body = buildIndexText(await withCatalogue(env, readIndexRows, { timeoutMs: 12000 }))
      const built: Built = { body, hash: await sha(body), builtAt: now() }
      console.log(JSON.stringify({ event: 'SEARCH_INDEX_BUILT', ms: built.builtAt - started, bytes: body.length }))
      memo = built
      if (cache) await cache.put(keyFor(host), new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-DPG-Built-At': String(built.builtAt), 'X-DPG-Hash': built.hash } })).catch(() => undefined)
      return built
    })().finally(() => { inflight = null })
    inflight = job
    // Navigation can cancel the caller's fetch. Keep the build in its owning Worker request until it settles for every waiter.
    void afterResponse(() => job)
  }
  return inflight
}

function respond(b: Built, state: string, now: number): Response {
  const age = Math.max(0, now - b.builtAt)
  const remaining = Math.max(0, Math.floor((INDEX_MAX_AGE_MS - age) / 1000))
  return new Response(b.body, { headers: {
    'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': `public, max-age=${remaining}`, ETag: `"${b.hash}"`,
    'X-DPG-Index-Version': b.hash, 'X-DPG-Index-Built': new Date(b.builtAt).toISOString(), 'X-DPG-Cache': state,
  } })
}

/** GET /api/search-index: fresh copy (memory or edge) as is; 240-300 s old: served while one refresh runs; older or none: built now. */
export async function searchIndexResponse(env: Env, url: URL, cache: CacheLike | undefined = (globalThis as { caches?: { default?: Cache } }).caches?.default, now: () => number = Date.now): Promise<Response> {
  const t = now()
  const fresh = (b: Built | null) => !!b && t - b.builtAt >= 0 && t - b.builtAt < INDEX_FRESH_MS
  const usable = (b: Built | null) => !!b && t - b.builtAt >= 0 && t - b.builtAt < INDEX_MAX_AGE_MS
  if (fresh(memo)) return respond(memo!, 'MEM', t)
  if (!usable(memo) && cache) {
    const hit = await cache.match(keyFor(url.host)).catch(() => undefined)
    if (hit) {
      const b: Built = { body: await hit.text(), hash: hit.headers.get('X-DPG-Hash') ?? '', builtAt: Number(hit.headers.get('X-DPG-Built-At')) }
      if (usable(b) && b.hash) memo = b
    }
  }
  if (fresh(memo)) return respond(memo!, 'HIT', t)
  if (usable(memo)) {
    void build(env, cache, url.host, now).catch(() => undefined)
    return respond(memo!, 'STALE', t)
  }
  const b = await build(env, cache, url.host, now)
  return respond(b, 'MISS', now())
}
