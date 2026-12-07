// Deterministic, asserted transforms of pinned Design Lab sources into Public templates.
// Every replacement must match an exact expected number of times; a design change fails the build.
import { readFileSync } from 'node:fs'
import { posix } from 'node:path'

export const root = new URL('../../', import.meta.url).pathname
export const readDesign = rel => readFileSync(`${root}design/v1/${rel}`, 'utf8')

export function must(src, from, to, count = 1, label = String(from).slice(0, 60)) {
  const parts = typeof from === 'string' ? src.split(from) : null
  if (parts) {
    if (parts.length - 1 !== count) throw new Error(`transform "${label}": expected ${count}, found ${parts.length - 1}`)
    return parts.join(to)
  }
  const found = [...src.matchAll(new RegExp(from.source, from.flags.includes('g') ? from.flags : from.flags + 'g'))].length
  if (found !== count) throw new Error(`transform "${label}": expected ${count}, found ${found}`)
  return src.replace(new RegExp(from.source, from.flags.includes('g') ? from.flags : from.flags + 'g'), to)
}

/** Replace a balanced [...] / {...} literal that follows `marker` (marker kept, literal replaced). */
export function replaceLiteral(src, marker, replacement) {
  const at = src.indexOf(marker)
  if (at < 0 || src.indexOf(marker, at + 1) >= 0) throw new Error(`literal marker not unique: ${marker.slice(0, 50)}`)
  let i = at + marker.length
  while (src[i] !== '[' && src[i] !== '{') i++
  const open = src[i], close = open === '[' ? ']' : '}'
  let depth = 0, inStr = null
  for (let j = i; j < src.length; j++) {
    const c = src[j]
    if (inStr) { if (c === '\\') j++; else if (c === inStr) inStr = null; continue }
    if (c === '"' || c === "'" || c === '`') { inStr = c; continue }
    if (c === open) depth++
    else if (c === close && --depth === 0) return src.slice(0, i) + replacement + src.slice(j + 1)
  }
  throw new Error('unbalanced literal')
}

// Design page directory -> application route.
const PAGE_ROUTES = {
  'home': '/', 'unified-listing-uh02-r02': '/danh-muc/T01', 'product-detail': '/san-pham', 'brand': '/thuong-hieu/TOTO', 'articles': '/bai-viet',
  'shopping-cart': '/gio-hang', 'quotation': '/bao-gia', 'order-tracking': '/tra-cuu-don-hang', 'checkout': '/thanh-toan',
}

/** Resolve one relative design reference against the page directory. */
export function mapRef(ref, pageDir) {
  if (!ref || /^(data:|https?:|mailto:|tel:|#|\/|javascript:|\{|\+|'|")/.test(ref) || ref.includes("'+") || ref.includes('"+')) return ref
  const [pathPart, ...rest] = ref.split(/(?=[?#])/)
  const suffix = rest.join('')
  const abs = posix.normalize(posix.join('/patterns', pageDir, pathPart || '.'))
  if (abs === '/index.html' || abs === '/') return '/'
  const m = abs.match(/^\/patterns\/([^/]+)\/?(?:index\.html)?$/)
  if (m && PAGE_ROUTES[m[1]]) {
    const q = new URLSearchParams(suffix.replace(/^[?#]/, '').split('#')[0])
    const hash = suffix.includes('#') ? '#' + suffix.split('#')[1] : ''
    const route = PAGE_ROUTES[m[1]]
    if (m[1] === 'unified-listing-uh02-r02') {
      const gn = q.get('gn') || 'T01', brand = q.get('gn-brand')
      return `/danh-muc/${gn}${brand && !brand.includes(',') ? '?brand=' + brand : ''}${hash}`
    }
    if (m[1] === 'brand') return q.get('brand') ? `/thuong-hieu/${q.get('brand')}${hash}` : `/thuong-hieu${hash}`
    if (m[1] === 'product-detail') return q.get('sku') ? `/san-pham/${q.get('sku')}${hash}` : '/san-pham'
    return route + hash
  }
  return '/d' + abs + suffix
}

export function rewriteHtmlRefs(html, pageDir) {
  html = html.replace(/\b(href|src|poster|data-ed-fallback)="([^"]*)"/g, (_, a, v) => `${a}="${mapRef(v, pageDir)}"`)
  html = html.replace(/\bsrcset="([^"]*)"/g, (_, v) => `srcset="${v.split(',').map(s => { const [u, ...d] = s.trim().split(/\s+/); return [mapRef(u, pageDir), ...d].join(' ') }).join(', ')}"`)
  html = html.replace(/url\((['"]?)(\.{1,2}\/[^)'"]+)\1\)/g, (_, q, v) => `url(${q}${mapRef(v, pageDir)}${q})`)
  return html
}

/** Shared-JS path strings that the design resolves relative to the page. */
export function rewriteJsPaths(js) {
  return js.replaceAll("'../../foundations/s3-v1/", "'/d/foundations/s3-v1/").replaceAll('"../../foundations/s3-v1/', '"/d/foundations/s3-v1/')
}
