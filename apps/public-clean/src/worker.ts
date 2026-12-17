import type { Env } from './env'
import { secure, ROBOTS_TXT } from './security'
import { STATIC } from './generated/static'
import { BUILD_SHA } from './generated/build'
import { route } from './routes'
import { withEdgeCache } from './cache'
import { legacyRoute } from './redirects'
import { legacyProduct, sitemapCodes, sitemapTypeCounts } from './data/catalogue'
import { GROUPS } from './data/taxonomy'
import { articles } from './data/blog'
import { requestScope } from './data/db'
import { esc, page } from './render/page'
import { H_CANONICAL, H_NOINDEX, ORIGIN_TOKEN } from './render/seo'
import { noticeHtml } from './render/editorial'
import { POLICY_SLUGS } from './redirects'
import { commerceRoute } from './commerce/api'

function serveStatic(path: string, request: Request): Response | null {
  const f = STATIC[path]
  if (!f) return null
  const etag = `"${f.etag}"`
  if (request.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers: { ETag: etag } })
  return new Response(request.method === 'HEAD' ? null : f.body, {
    headers: { 'Content-Type': f.type, ETag: etag, 'Cache-Control': 'public, max-age=300, must-revalidate' },
  })
}

const goneResponse = () => page('notice', { '<!--DPG:ARTICLE-->': noticeHtml('410', 'Nội dung không còn trên website', 'Trang này đã được gỡ khỏi website Đông Phú Gia. Bạn có thể xem danh mục thiết bị vệ sinh hiện có hoặc gọi hotline để được tư vấn.', ['/danh-muc/T01', 'Xem danh mục']), '<!--DPG:CRUMB-->': '/ Đã gỡ' }, 'Nội dung không còn trên website — Đông Phú Gia', 410)
/** Applies `rewrite` to the text up to and including `</head>` and passes the rest of the stream through untouched. */
function rewriteHead(body: ReadableStream<Uint8Array>, rewrite: (head: string) => string): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder(), encoder = new TextEncoder()
  let buffer = '', done = false
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      if (done) { controller.enqueue(chunk); return }
      buffer += decoder.decode(chunk, { stream: true })
      if (buffer.includes('</head>')) { done = true; controller.enqueue(encoder.encode(rewrite(buffer))); buffer = '' }
    },
    flush(controller) { if (!done && buffer) controller.enqueue(encoder.encode(rewrite(buffer))) },
  }))
}
/**
 * Product URLs of the sitemap (R04 #698 C1): one canonical URL per code, built exactly like the PDP canonical (encoded once, manufacturer code as stored).
 * The PDP lookup is case- and space-insensitive, so two codes that collapse to the same key are ambiguous (a chooser page, noindex): they are not listed.
 */
/**
 * Listing pages of sub-types that are real landing pages: the group has at least two sub-types with enough indexable Products (a group whose only sub-type holds
 * everything would repeat the group page). Counts come from the catalogue; an unreadable catalogue lists none.
 */
export const SUBTYPE_MIN_PRODUCTS = 8
export function sitemapSubtypePaths(counts: Record<string, number>): string[] {
  return GROUPS.flatMap(g => {
    const deep = g.types.filter(t => (counts[t.id] ?? 0) >= SUBTYPE_MIN_PRODUCTS)
    return deep.length >= 2 ? deep.map(t => `/danh-muc/${t.id}`) : []
  })
}

export function sitemapProductPaths(codes: string[]): string[] {
  const key = (c: string) => c.toUpperCase().replace(/\s+/g, '')
  const seen = new Map<string, number>()
  for (const c of codes) seen.set(key(c), (seen.get(key(c)) ?? 0) + 1)
  return codes.filter(c => c && seen.get(key(c)) === 1).map(c => `/san-pham/${encodeURIComponent(c)}`)
}
const HELD_PATHS: Record<string, true> = { '/gio-hang': true, '/bao-gia': true, '/tra-cuu-don-hang': true, '/thanh-toan': true }
const origin = (env: Env, url: URL) => (env.APP_ORIGIN ?? url.origin).replace(/\/$/, '')

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return requestScope.run(ctx, () => withEdgeCache(request, new URL(request.url), ctx, () => handle(request, env, ctx)))
  },
}

async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  {
    // Commerce v2 (#703): the only non-GET surface. Flag-off / Production => COMMERCE_DISABLED (404), indistinguishable from an unknown route.
    if (new URL(request.url).pathname.startsWith('/api/v2')) {
      const commerce = await commerceRoute(request, env, new URL(request.url))
      if (commerce) return commerce
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return secure(new Response('Method not allowed.', { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } }), {}, env.PREVIEW_NOINDEX === 'true')
    }
    const url = new URL(request.url)
    const path = url.pathname
    const indexable = env.PREVIEW_NOINDEX !== 'true' // Production only; every Staging/Preview response stays noindex
    try {
      if (path === '/robots.txt') {
        const body = indexable ? `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${origin(env, url)}/sitemap.xml\n` : ROBOTS_TXT
        return secure(new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' } }), {}, !indexable)
      }
      if (path === '/healthz' || path === '/api/health') return secure(Response.json({ ok: true, sha: BUILD_SHA, env: env.APP_ENV, source: env.DATA_SOURCE }, { headers: { 'Cache-Control': 'no-store' } }), {}, !indexable)
      if (path === '/sitemap.xml') {
        const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default
        const key = new Request(`https://sitemap.cache.internal/${origin(env, url)}`)
        const hit = await cache?.match(key)
        if (hit) return secure(new Response(hit.body, hit), {}, !indexable)
        const o = origin(env, url)
        const [codes, posts, typeCounts] = await Promise.all([sitemapCodes(env), articles(env, 200), sitemapTypeCounts(env).catch(() => ({} as Record<string, number>))])
        const urls = ['/', '/bai-viet', ...[...POLICY_SLUGS].map(x => `/${x}`), ...['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07', 'T08', 'T09', 'T10'].map(g => `/danh-muc/${g}`),
          ...sitemapSubtypePaths(typeCounts), ...(posts ?? []).map(a => `/bai-viet/${a.categorySlug}/${a.slug}`), ...sitemapProductPaths(codes)]
        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[...new Set(urls)].map(u => `<url><loc>${o}${u.replace(/&/g, '&amp;')}</loc></url>`).join('')}</urlset>`
        const out = new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } })
        if (cache) ctx.waitUntil(cache.put(key, out.clone()))
        return secure(out, {}, !indexable)
      }
      if (path.startsWith('/d/') || path.startsWith('/images/') || path === '/favicon.ico') {
        const asset = path === '/favicon.ico' ? '/d/favicon.ico' : path
        let s = serveStatic(asset, request)
        // Combined Worker: static files live in the platform assets binding (not embedded in the bundle).
        if (!s && env.ASSETS) {
          const res = await env.ASSETS.fetch(new Request(new URL(asset, url).href, { method: request.method, headers: { 'If-None-Match': request.headers.get('If-None-Match') ?? '' } }))
          if (res.status !== 404) s = res
        }
        return secure(s ?? new Response('Not found.', { status: 404, headers: { 'Cache-Control': 'no-store' } }), {}, !indexable)
      }
      const legacy = legacyRoute(path)
      if (legacy) {
        const noindexNow = !indexable
        if (legacy.kind === 'redirect') return secure(new Response(null, { status: legacy.status, headers: { Location: legacy.to, 'Cache-Control': legacy.status === 301 ? 'public, max-age=3600' : 'no-store' } }), {}, noindexNow)
        if (legacy.kind === 'gone') return secure(goneResponse(), {}, true)
        const found = await legacyProduct(env, legacy.slug).catch(() => ({ state: 'held' as const }))
        if (found.state === 'public') return secure(new Response(null, { status: 301, headers: { Location: `/san-pham/${encodeURIComponent(found.code)}`, 'Cache-Control': 'public, max-age=3600' } }), {}, noindexNow)
        if (found.state === 'retired' || legacy.goneIfNoPdp) return secure(goneResponse(), {}, true)
        // held / unlinked: unresolved, temporary and flagged in the release inventory; never a permanent equivalent
        return secure(new Response(null, { status: 302, headers: { Location: legacy.fallback, 'Cache-Control': 'no-store' } }), {}, noindexNow)
      }
      const res = await route(request, env, url)
      if (!(res.headers.get('Content-Type') ?? '').startsWith('text/html')) return secure(res, {}, !indexable)
      // Production HTML is indexable only when the page is a real 200 content page the route did not mark noindex; every Staging/Preview page stays noindex.
      // The canonical is the route's decision (identity-based: exact manufacturer code, clean category, meaningful offer, unfiltered ?page), else the clean path.
      const keepNoindex = !indexable || res.status !== 200 || path === '/tim-kiem' || path in HELD_PATHS || res.headers.get('X-DPG-Display') === '1' || res.headers.get(H_NOINDEX) === '1'
      const canonicalPath = res.headers.get(H_CANONICAL) ?? (path.length > 1 ? path.replace(/\/+$/, '') : path)
      const o = origin(env, url)
      // R04 #697: conversion analytics only when a well-formed GA4 id is configured.
      const ga4 = /^G-[A-Z0-9]{6,12}$/.test(env.GA4_MEASUREMENT_ID ?? '') ? env.GA4_MEASUREMENT_ID : ''
      const finalizeHead = (head: string) => {
        head = head.split(ORIGIN_TOKEN).join(o)
        if (ga4) head = head.replace('</head>', () => `<script defer src="/a/analytics.js" data-ga4="${ga4}"></script></head>`)
        if (!indexable) return head
        if (!keepNoindex) head = head.replace('<meta name="robots" content="noindex,nofollow">', '')
        return head.replace('</head>', () => `<link rel="canonical" href="${esc(o + canonicalPath)}"></head>`)
      }
      const headers = new Headers(res.headers); headers.delete('X-DPG-Display'); headers.delete(H_CANONICAL); headers.delete(H_NOINDEX)
      if (res.headers.get('X-DPG-Stream') === '1' && res.body) {
        // Progressive page: only the head chunk is rewritten (origin tokens, indexable meta, canonical); the body keeps streaming.
        return secure(new Response(rewriteHead(res.body, finalizeHead), { status: res.status, headers }), {}, keepNoindex)
      }
      const html = finalizeHead(await res.text()).split(ORIGIN_TOKEN).join(o)
      return secure(new Response(html, { status: res.status, headers }), {}, keepNoindex)
    } catch (error) {
      console.error(JSON.stringify({ event: 'PUBLIC_RENDER_FAILURE', message: String((error as Error)?.message ?? error).slice(0, 160), path }))
      return secure(new Response('Dịch vụ tạm thời không khả dụng.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } }), {}, true)
    }
    }
  }
