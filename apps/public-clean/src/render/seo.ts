// R04 #698: server-emitted SEO head (meta description, Open Graph, JSON-LD) and the canonical/robots decisions of each page type.
// Everything here is derived from data the page already shows (verified catalogue row, article row, contact config): no invented price, stock,
// rating or description. Absolute URLs use two tokens that the Worker replaces with the request's public origin (see worker.ts `finalizeHead`).
import CONTACT from '../config/contact.json'
import type { BrowseInput, BrowseResult, Card, Detail } from '../data/catalogue'
import type { Article } from '../data/blog'
import { GROUP_BY_ID, TYPE_BY_ID, groupOf } from '../data/taxonomy'

/** Reserved key of the `replacements` of page()/pageStream()/pageTail(): the SEO head block is appended before </head> (it is not a template marker). */
export const SEO_SLOT = '<!--DPG:SEO-->'
export const ORIGIN_TOKEN = '@@DPG_ORIGIN@@'
export const SITE = 'Đông Phú Gia'
/** Internal response headers (never sent to the client): canonical path+query chosen by the route, and its robots decision. */
export const H_CANONICAL = 'X-DPG-Canonical'
export const H_NOINDEX = 'X-DPG-Noindex'

const attr = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')}</script>`
export const money = (n: number) => new Intl.NumberFormat('vi-VN').format(n) + ' ₫'

/** Text cut at a word boundary (never mid-word), single spaces, no trailing punctuation before the ellipsis. */
export function clip(text: string, max: number): string {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  return t.slice(0, max - 1).replace(/\s+\S*$/, '').replace(/[\s,;:.\-–—]+$/, '') + '…'
}

/** Same rule as the Product Card/PDP runtime (displayName): the brand and the code are not repeated inside the product name. */
export function displayName(name: string, brand: string, code: string): string {
  const key = (v: unknown) => String(v ?? '').normalize('NFC').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '')
  const exact = key(code), base = key(String(code ?? '').split(/[/#]/)[0])
  const codes = new Set([exact, base].filter(v => /\d/.test(v) && /[A-Z]/.test(v) && v.length >= 5))
  const brandKey = ['TOTO', 'INAX'].includes(key(brand)) ? key(brand) : ''
  const original = String(name ?? '')
  const result = original.split(/\s+/).filter(w => { const k = key(w); return !(k && (k === brandKey || codes.has(k))) }).join(' ').trim()
  return result || original
}

export interface Seo {
  title: string; description: string
  /** Canonical path + query (already URL-encoded), relative to the origin. */
  canonical: string
  noindex?: boolean; image?: string | null; type?: 'website' | 'product' | 'article'; ld?: unknown[]
}

/** Head block appended before </head>: description, Open Graph/Twitter, JSON-LD. The canonical link itself is added by the Worker from the header. */
export function seoHead(s: Seo): string {
  const url = `${ORIGIN_TOKEN}${s.canonical}`
  const parts = [
    `<meta name="description" content="${attr(s.description)}">`,
    `<meta property="og:locale" content="vi_VN"><meta property="og:site_name" content="${SITE}"><meta property="og:type" content="${s.type ?? 'website'}">`,
    `<meta property="og:title" content="${attr(s.title)}"><meta property="og:description" content="${attr(s.description)}"><meta property="og:url" content="${attr(url)}">`,
    s.image ? `<meta property="og:image" content="${attr(s.image)}"><meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">',
    ...(s.ld ?? []).map(ld),
  ]
  return parts.join('')
}

/** Canonical and robots decision travel to the Worker as internal headers (same pattern as X-DPG-Display). */
export function withSeo(res: Response, s: Seo): Response {
  res.headers.set(H_CANONICAL, s.canonical)
  if (s.noindex) res.headers.set(H_NOINDEX, '1')
  return res
}

const hotline = CONTACT.hotline.label
/** Self-contained reference (pages other than Home do not define the Organization node, so they carry name + url instead of an unresolved @id). */
const orgRef = () => ({ '@type': 'Organization', name: SITE, url: `${ORIGIN_TOKEN}/` })
const organization = () => ({
  '@type': 'Organization', '@id': `${ORIGIN_TOKEN}/#organization`, name: SITE, legalName: CONTACT.company, url: `${ORIGIN_TOKEN}/`,
  logo: `${ORIGIN_TOKEN}/images/logo-icon.svg`,
  contactPoint: [{ '@type': 'ContactPoint', telephone: `+84${CONTACT.hotline.tel.replace(/^0/, '')}`, contactType: 'customer service', areaServed: 'VN', availableLanguage: 'vi' }],
  address: { '@type': 'PostalAddress', streetAddress: CONTACT.address.split(',').slice(0, 2).join(',').trim(), addressLocality: 'Đà Lạt', addressRegion: 'Lâm Đồng', addressCountry: 'VN' },
})

export function homeSeo(): Seo {
  const description = `Đông Phú Gia — thiết bị vệ sinh TOTO, INAX: bồn cầu, lavabo, vòi sen, bồn tắm và phụ kiện. Tra cứu theo mã sản phẩm, xem giá và nhận tư vấn qua hotline ${hotline}.`
  return {
    title: 'Đông Phú Gia — Thiết bị vệ sinh TOTO · INAX', description, canonical: '/',
    ld: [organization(), { '@type': 'WebSite', '@id': `${ORIGIN_TOKEN}/#website`, name: SITE, url: `${ORIGIN_TOKEN}/`, inLanguage: 'vi', publisher: { '@id': `${ORIGIN_TOKEN}/#organization` },
      potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${ORIGIN_TOKEN}/tim-kiem?q={search_term_string}` }, 'query-input': 'required name=search_term_string' } }]
      .map(o => ({ '@context': 'https://schema.org', ...o })),
  }
}

export const productPath = (code: string) => `/san-pham/${encodeURIComponent(code)}`

/** PDP: title/description/canonical/JSON-LD from the verified Detail. `shared`: the code belongs to several products and ?sku chose this one. */
export function productSeo(d: Detail, shared = false): Seo {
  const o = d.option, p = d.projection
  const name = displayName(o.name, o.brand, o.code)
  const title = `${o.brand} ${o.code} · ${name} — ${SITE}`
  const canonical = productPath(o.code) + (shared ? `?sku=${encodeURIComponent(o.skuId)}` : '')
  const noindex = p.display || !p.canIndex
  const priced = o.eligibility === 'buy' && o.price !== null
  const specs = d.specs.filter(s => s.label && s.value).slice(0, 3).map(s => `${s.label} ${s.value}`)
  const approved = d.content && d.content.source === 'approved' && d.content.short ? d.content.short : ''
  const lead = `${o.brand} ${o.code} — ${name}.`
  const metaDescription = clip([lead, priced ? `Giá ${money(o.price!)}.` : 'Liên hệ báo giá.', approved || (specs.length ? specs.join(', ') + '.' : ''), `Tư vấn: ${hotline}.`].filter(Boolean).join(' '), 160)
  const photos = [o.photo, ...d.media.map(m => m.url)].filter((u): u is string => typeof u === 'string' && /^https:\/\//.test(u))
  const images = [...new Set(photos)].slice(0, 4)
  const group = GROUP_BY_ID.get(groupOf(o.type))
  const url = `${ORIGIN_TOKEN}${canonical}`
  const ldItems: unknown[] = []
  if (!noindex) {
    ldItems.push({
      '@context': 'https://schema.org', '@type': 'Product', '@id': `${url}#product`, name, sku: o.code, mpn: o.code, brand: { '@type': 'Brand', name: o.brand }, url,
      ...(images.length ? { image: images } : {}), description: metaDescription, ...(group ? { category: group.label } : {}),
      ...(priced ? { offers: { '@type': 'Offer', url, priceCurrency: 'VND', price: o.price, seller: orgRef() } } : {}),
    })
    ldItems.push({
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Trang chủ', item: `${ORIGIN_TOKEN}/` },
        ...(group ? [{ '@type': 'ListItem', position: 2, name: group.label, item: `${ORIGIN_TOKEN}/danh-muc/${encodeURIComponent(group.id)}` }] : []),
        { '@type': 'ListItem', position: group ? 3 : 2, name: o.code },
      ],
    })
  }
  return { title, description: metaDescription, canonical, noindex, image: images[0] ?? null, type: 'website', ld: ldItems }
}

export const listingPath = (id: string) => `/danh-muc/${id === 'ALL' ? 'tat-ca' : encodeURIComponent(id)}`

/**
 * Listing: self-canonical for the clean category and for unfiltered pagination (?page=N, N>=2, within range); the meaningful offer (sale/voucher) is kept;
 * every filter/sort/price/search parameter canonicalises to the unfiltered category (no index explosion); an empty or out-of-range page is noindex.
 */
export function listingSeo(id: string, label: string, input: BrowseInput, result: BrowseResult, rawParams: URLSearchParams): Seo {
  const pages = Math.max(1, Math.ceil(result.total / result.pageSize))
  const filtered = !!(input.brand?.length) || Object.keys(input.facets ?? {}).length > 0 || input.sort || input.minPrice != null || input.maxPrice != null
  const offer = id === 'ALL' ? input.offer : null
  const requested = Number(rawParams.get('page')) || 1
  const inRange = result.cards.length > 0 && requested <= pages
  const pageNo = !filtered && inRange && result.page > 1 && result.page === requested ? result.page : 1
  const query = [offer ? `offer=${offer}` : '', pageNo > 1 ? `page=${pageNo}` : ''].filter(Boolean).join('&')
  const canonical = listingPath(id) + (query ? `?${query}` : '')
  const brands = [...new Set(result.cards.map(c => c.brand).filter(Boolean))]
  // Every top-level group carries both brands (read-only brand counts per group, 2026-12-17: TOTO and INAX > 0 in T01..T10, #698 evidence); sub-types and
  // filtered pages state only what the shown rows prove.
  const brandText = input.brand?.length === 1 ? input.brand[0] : GROUP_BY_ID.has(id) ? 'TOTO, INAX' : brands.length > 1 || result.total <= result.pageSize ? brands.join(', ') : ''
  const heading = label
  const title = `${heading}${brandText && !offer ? ` ${brandText.replace(/, /g, ' · ')}` : ''}${pageNo > 1 ? ` — Trang ${pageNo}` : ''} — ${SITE}`
  const description = clip(`${heading}${brandText ? ` ${brandText}` : ''} tại ${SITE}: ${result.total.toLocaleString('vi-VN')} sản phẩm, xem mã, giá và thông số${pageNo > 1 ? ` (trang ${pageNo}/${pages})` : ''}. Tư vấn: ${hotline}.`, 160)
  const noindex = result.total === 0 || (!result.cards.length) || requested > pages
  const items = result.cards.map((c: Card, i: number) => ({ '@type': 'ListItem', position: (result.page - 1) * result.pageSize + i + 1, url: `${ORIGIN_TOKEN}${productPath(c.options[0].code)}`, name: displayName(c.name, c.brand, c.options[0].code) }))
  return {
    title, description, canonical, noindex, image: result.cards.find(c => c.options[0].photo?.startsWith('https://'))?.options[0].photo ?? null,
    ld: noindex || !items.length ? [] : [{ '@context': 'https://schema.org', '@type': 'ItemList', name: heading, itemListElement: items }],
  }
}

export function articlesIndexSeo(): Seo {
  return { title: `Bài viết — ${SITE}`, canonical: '/bai-viet', description: `Bài viết của ${SITE}: hướng dẫn chọn thiết bị vệ sinh, so sánh sản phẩm TOTO, INAX và kiến thức lắp đặt.` }
}

export function articleSeo(a: Article): Seo {
  const canonical = `/bai-viet/${a.categorySlug}/${a.slug}`
  const description = clip(a.excerpt || `${a.title}. Bài viết thuộc chuyên mục ${a.category} của ${SITE}.`, 160)
  const image = a.cover && /^https:\/\//.test(a.cover) ? a.cover : null
  return {
    title: `${a.title} — ${SITE}`, description, canonical, image, type: 'article',
    ld: [{
      '@context': 'https://schema.org', '@type': 'Article', headline: clip(a.title, 110), description, datePublished: a.publishedAt, mainEntityOfPage: `${ORIGIN_TOKEN}${canonical}`,
      ...(image ? { image: [image] } : {}), author: a.author ? { '@type': 'Person', name: a.author } : orgRef(), publisher: orgRef(),
    }],
  }
}

export function brandSeo(brand: string): Seo {
  const b = brand.toUpperCase()
  return { title: `Thương hiệu ${b} — ${SITE}`, canonical: `/thuong-hieu/${b}`, description: `Sản phẩm ${b} tại ${SITE}: tra cứu theo mã, xem giá và thông số, tư vấn qua hotline ${hotline}.` }
}

/** The type48 label of a card (for tests/diagnostics). */
export const typeLabel = (type: string) => TYPE_BY_ID.get(type)?.label ?? type
