import { TEMPLATES } from '../generated/pages'
import { CONTEXT_ROUTES } from './contexts'
import CONTACT from '../config/contact.json'
import { STREAM_COMPLETE } from '../cache'
import { SEO_SLOT } from './seo'

export const jsonForScript = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

/** R04: the reserved SEO_SLOT replacement is the head block (meta description, Open Graph, JSON-LD); every other key is a template marker. */
function splitSeo(replacements: Record<string, string>): [Record<string, string>, string] {
  const { [SEO_SLOT]: seo = '', ...rest } = replacements
  return [rest, seo]
}

export function page(name: string, allReplacements: Record<string, string> = {}, title?: string, status = 200): Response {
  let html = TEMPLATES[name]
  if (!html) throw new Error('TEMPLATE_MISSING ' + name)
  const [replacements, seo] = splitSeo(allReplacements)
  for (const [marker, value] of Object.entries(replacements)) {
    if (!html.includes(marker)) throw new Error('MARKER_MISSING ' + marker)
    html = html.split(marker).join(value)
  }
  if (title) html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
  html = html.replace('</head>', () => `${seo}<script>window.DPG_CONTEXTS=${jsonForScript(CONTEXT_ROUTES)};window.DPG_CONTACT=${jsonForScript(CONTACT)}</script></head>`)
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate' } })
}


/**
 * Progressive page (Release 01 #696). The template up to `marker` (header, hero, every section shell: static, identical for every visitor, no price or
 * availability) is sent immediately; the data script and the runtime scripts that follow it are sent once `deferred` resolves. The scripts after the
 * marker are preloaded from the first chunk so the browser fetches them while the read is still running. Status is fixed (200) before the data read, so
 * this is only for pages whose status never depends on it (Home). If the read fails the page ends with `fallback` (a visible notice and an empty,
 * honest data object) and without STREAM_COMPLETE, so nothing partial is cached.
 */
export function pageStream(name: string, allReplacements: Record<string, string>, marker: string, deferred: Promise<string>, fallback: (error: unknown) => string, title?: string): Response {
  let html = TEMPLATES[name]
  if (!html) throw new Error('TEMPLATE_MISSING ' + name)
  const at = html.indexOf(marker)
  if (at < 0 || html.indexOf(marker, at + 1) >= 0) throw new Error('MARKER_MISSING ' + marker)
  const [replacements, seo] = splitSeo(allReplacements)
  const preload = [...new Set([...html.slice(at).matchAll(/<script src="(\/[^"]+)"/g)].map(m => m[1]))].map(src => `<link rel="preload" as="script" href="${esc(src)}">`).join('')
  for (const [m, value] of Object.entries(replacements)) {
    if (!html.includes(m)) throw new Error('MARKER_MISSING ' + m)
    html = html.split(m).join(value)
  }
  if (title) html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
  html = html.replace('</head>', () => `${seo}${preload}<script>window.DPG_CONTEXTS=${jsonForScript(CONTEXT_ROUTES)};window.DPG_CONTACT=${jsonForScript(CONTACT)}</script></head>`)
  const cut = html.indexOf(marker)
  const head = html.slice(0, cut), tail = html.slice(cut + marker.length)
  const encoder = new TextEncoder()
  deferred.catch(() => undefined) // the read starts now; a failure is handled in pull
  const body = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(encoder.encode(head)) },
    async pull(controller) {
      let rest: string
      try { rest = (await deferred) + tail + STREAM_COMPLETE } catch (error) { rest = fallback(error) + tail }
      controller.enqueue(encoder.encode(rest))
      controller.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate', 'X-DPG-Stream': '1' } })
}

/**
 * PDP progressive tail (#696 round 2). Status, headers and every verified field of the selected option are known before this is called, so the whole page up to
 * the closing tags is sent at once; only `tail` (the related cards, a late data script) follows, then the page closes. If the tail fails the page closes with
 * `fallback` (related hidden by the runtime) and without STREAM_COMPLETE, so a partial page is never cached.
 */
export function pageTail(name: string, allReplacements: Record<string, string>, title: string, tail: Promise<string>, fallback: string, headers: Record<string, string> = {}, early = ''): Response {
  let html = TEMPLATES[name]
  if (!html) throw new Error('TEMPLATE_MISSING ' + name)
  const [replacements, seo] = splitSeo(allReplacements)
  for (const [m, value] of Object.entries(replacements)) {
    if (!html.includes(m)) throw new Error('MARKER_MISSING ' + m)
    html = html.split(m).join(value)
  }
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
  html = html.replace('</head>', () => `${seo}<script>window.DPG_CONTEXTS=${jsonForScript(CONTEXT_ROUTES)};window.DPG_CONTACT=${jsonForScript(CONTACT)}</script></head>`)
  const cut = html.lastIndexOf('</body>')
  if (cut < 0) throw new Error('MARKER_MISSING </body>')
  const first = html.slice(0, cut), close = html.slice(cut)
  const encoder = new TextEncoder()
  tail.catch(() => undefined)
  const body = new ReadableStream<Uint8Array>({
    // `early` (the variant snapshot) is its own chunk right behind the page, so the selected SKU's core is never held back by it.
    start(controller) { controller.enqueue(encoder.encode(first)); if (early) controller.enqueue(encoder.encode(early)) },
    async pull(controller) {
      let rest: string
      try { rest = (await tail) + close + STREAM_COMPLETE } catch { rest = fallback + close }
      controller.enqueue(encoder.encode(rest))
      controller.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate', 'X-DPG-Stream': '1', ...headers } })
}
