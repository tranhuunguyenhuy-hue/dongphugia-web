// R04 #698: server-emitted SEO head (meta description, Open Graph, JSON-LD) and the canonical/robots decisions of each page type.
// Everything here is derived from data the page already shows (verified catalogue row, article row, contact config): no invented price, stock,
// rating or description. Absolute URLs use two tokens that the Worker replaces with the request's public origin (see worker.ts `finalizeHead`).
import CONTACT from '../config/contact.json'
import SITE_CONFIG from '../config/site.json'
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
  /** Listing pages only: server-rendered product links and pager (real hrefs in the first HTML); the runtime replaces both when it starts. */
  html?: { grid: string; pager: string }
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

const STORE_BRANDS = SITE_CONFIG.brands.join(', ')

export function homeSeo(): Seo {
  const description = `Đông Phú Gia — thiết bị vệ sinh ${STORE_BRANDS}: bồn cầu, lavabo, vòi sen, bồn tắm và phụ kiện. Tra cứu theo mã sản phẩm, xem giá và nhận tư vấn qua hotline ${hotline}.`
  return {
    title: `Đông Phú Gia — Thiết bị vệ sinh ${SITE_CONFIG.brands.join(' · ')}`, description, canonical: '/',
    ld: [organization(), { '@type': 'WebSite', '@id': `${ORIGIN_TOKEN}/#website`, name: SITE, url: `${ORIGIN_TOKEN}/`, inLanguage: 'vi', publisher: { '@id': `${ORIGIN_TOKEN}/#organization` },
      potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${ORIGIN_TOKEN}/tim-kiem?q={search_term_string}` }, 'query-input': 'required name=search_term_string' } }]
      .map(o => ({ '@context': 'https://schema.org', ...o })),
  }
}

export const productPath = (code: string) => `/san-pham/${encodeURIComponent(code)}`

/**
 * Spec labels that matter most when choosing a product of each top-level group (labels exactly as the PDP shows them, read from the public PDP of each group
 * on 2026-12-17). Anything else follows in the PDP's own order; colour/finish only when nothing else exists. Values are never composed, only repeated.
 */
const KEY_SPECS: Record<string, string[]> = {
  T01: ['Kiểu lắp đặt', 'Tâm xả', 'Hệ thống xả', 'Lượng nước xả'], T02: ['Loại nắp', 'Chất liệu'], T03: ['Kiểu lắp chậu', 'Chất liệu', 'Kích thước'],
  T04: ['Chức năng sen', 'Nguồn nước', 'Áp lực nước', 'Chất liệu', 'Kiểu dáng'], T05: ['Dung tích', 'Chất liệu', 'Tính năng', 'Kích thước'], T06: ['Kích thước'],
  T07: ['Chất liệu'], T08: ['Chất liệu', 'Kích thước'], T09: ['Nguồn điện', 'Chất liệu'], T10: ['Chất liệu'],
}
const FINISH_LABEL = 'Màu sắc / hoàn thiện'
export function keySpecs(type: string, specs: { label: string; value: string }[]): string[] {
  const rows = specs.filter(s => s.label && s.value && s.value.length <= 60)
  const rank = KEY_SPECS[groupOf(type)] ?? []
  const pri = (l: string) => { const i = rank.indexOf(l); return l === FINISH_LABEL ? 1000 : i >= 0 ? i : 100 }
  return rows.map((s, i) => ({ s, i })).sort((x, y) => pri(x.s.label) - pri(y.s.label) || x.i - y.i).map(({ s }) => `${s.label}: ${s.value}`)
}

/** What the page offers, exactly as the PDP runtime shows it: information-only, purchasable (price + order), priced but not purchasable, or contact-for-quote. */
export type Offering = 'info' | 'buy' | 'priced' | 'contact'
export function offeringOf(p: Detail['projection'], price: number | null): Offering {
  if (p.display) return 'info'
  if (p.canBuy && price !== null && price > 0) return 'buy'
  return price !== null && price > 0 ? 'priced' : 'contact'
}

/** PDP: title/description/canonical/JSON-LD from the verified Detail. `shared`: the code belongs to several products and ?sku chose this one. */
export function productSeo(d: Detail, shared = false): Seo {
  const o = d.option, p = d.projection
  const name = displayName(o.name, o.brand, o.code)
  const title = `${o.brand} ${o.code} · ${name} — ${SITE}`
  const canonical = productPath(o.code) + (shared ? `?sku=${encodeURIComponent(o.skuId)}` : '')
  const noindex = p.display || !p.canIndex
  const offering = offeringOf(p, o.price)
  const approved = d.content && d.content.source === 'approved' && d.content.short ? d.content.short.replace(/\s+/g, ' ').trim() : ''
  // The same sentence the visitor reads next to the code: price when the page shows one, otherwise the page's own wording (runtime noPriceText).
  const priceText = offering === 'info' ? 'Thông tin tham khảo.' : offering === 'contact' ? 'Liên hệ báo giá.' : `Giá ${money(o.price!)}.`
  const first = `${o.brand} ${o.code} — ${name}. ${priceText}`, tail = `Tư vấn: ${hotline}.`
  const fit = (parts: string[]) => parts.join(' ')
  let metaDescription = fit([first, tail])
  const add = (piece: string) => { const next = fit([first, piece, tail]); if (next.length <= 160) { metaDescription = next; return true } return false }
  const specLines = keySpecs(o.type, d.specs)
  if (!(approved && add(approved))) {
    let chosen = ''
    for (const line of specLines.slice(0, 3)) { const next = (chosen ? chosen + '; ' : '') + line; if (fit([first, next + '.', tail]).length <= 160) chosen = next; else break }
    if (chosen) add(chosen + '.')
  }
  if (metaDescription.length > 160) metaDescription = clip(metaDescription, 160)
  const photos = [o.photo, ...d.media.map(m => m.url)].filter((u): u is string => typeof u === 'string' && /^https:\/\//.test(u))
  const images = [...new Set(photos)].slice(0, 4)
  const group = GROUP_BY_ID.get(groupOf(o.type))
  const url = `${ORIGIN_TOKEN}${canonical}`
  const ldItems: unknown[] = []
  if (!noindex) {
    ldItems.push({
      '@context': 'https://schema.org', '@type': 'Product', '@id': `${url}#product`, name, sku: o.code, mpn: o.code, brand: { '@type': 'Brand', name: o.brand }, url,
      ...(images.length ? { image: images } : {}), description: metaDescription, ...(group ? { category: group.label } : {}),
      // An Offer only where the page sells it (Mua ngay). Quote-only or contact-only products carry no Offer; no stock, rating or validity is ever claimed.
      ...(offering === 'buy' ? { offers: { '@type': 'Offer', url, priceCurrency: 'VND', price: o.price, seller: orgRef() } } : {}),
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

/** URL of page `n` of a listing whose clean URL is `base` (page 1 is the clean URL). */
export const pageHref = (base: string, n: number) => n <= 1 ? base : `${base}${base.includes('?') ? '&' : '?'}page=${n}`

/** Product links for the first HTML (#782 S1): one real anchor per product; the runtime replaces the grid on load, so this is never what a visitor keeps seeing. */
export function ssrGrid(cards: Card[]): string {
  if (!cards.length) return ''
  return `<ul class="pl-ssr" style="list-style:none;margin:0;padding:0;grid-column:1/-1">${cards.map(c => { const o = c.options[0]; return `<li><a href="${attr(productPath(o.code))}">${attr(`${c.brand} ${o.code} · ${displayName(c.name, c.brand, o.code)}`)}</a></li>` }).join('')}</ul>`
}
/** Same markup and rule as the runtime pager (first, last, neighbours, previous/next), so hydration changes nothing. */
export function ssrPager(base: string, cur: number, pages: number): string {
  if (pages <= 1) return ''
  const list: number[] = []
  for (let i = 1; i <= pages; i++) if (i === 1 || i === pages || Math.abs(i - cur) <= 1) list.push(i)
  const out: string[] = []; let last = 0
  for (const i of list) {
    if (i - last > 1) out.push('<span class="pl-pager-gap" aria-hidden="true">…</span>')
    out.push(`<a class="pl-control pl-pager-btn" href="${attr(pageHref(base, i))}" data-pl-page="${i}" ${i === cur ? 'aria-current="page"' : ''} aria-label="Trang ${i}">${i}</a>`); last = i
  }
  const step = (to: number, off: boolean, label: string, glyph: string) => off
    ? `<button type="button" class="pl-control pl-pager-btn" data-pl-page="${to}" disabled aria-label="${label}">${glyph}</button>`
    : `<a class="pl-control pl-pager-btn" href="${attr(pageHref(base, to))}" data-pl-page="${to}" aria-label="${label}">${glyph}</a>`
  return `<nav id="pl-pager" class="pl-pager" aria-label="Phân trang">${step(cur - 1, cur <= 1, 'Trang trước', '‹')}${out.join('')}${step(cur + 1, cur >= pages, 'Trang sau', '›')}</nav>`
}
export interface RelatedLinks { title: string; links: { label: string; path: string }[] }
/** A short, visible row of links to the sibling categories (other brand, brand hub, sub-types). */
export function relatedNav(r?: RelatedLinks): string {
  if (!r?.links.length) return ''
  return `<nav class="pl-related" aria-label="${attr(r.title)}" style="display:flex;flex-wrap:wrap;gap:8px 16px;justify-content:center;margin:16px 0 8px;font-size:14px"><span>${attr(r.title)}:</span>${r.links.map(l => `<a href="${attr(l.path)}">${attr(l.label)}</a>`).join('')}</nav>`
}
export interface ListingBase { path: string; brand: string; label: string; hub: { name: string; path: string } }

/**
 * Listing: self-canonical for the clean category and for unfiltered pagination (?page=N, N>=2, within range); the meaningful offer (sale/voucher) is kept;
 * every filter/sort/price/search parameter canonicalises to the unfiltered category (no index explosion); an empty or out-of-range page is noindex.
 * `opts.base`: a brand x type page (/thuong-hieu/TOTO/bon-cau) is the clean URL of its own listing, with its own heading and breadcrumb; the brand is part of the
 * page, not a filter. `opts.related`: sibling category links shown (and linked in the first HTML) under the pager.
 */
export function listingSeo(id: string, label: string, input: BrowseInput, result: BrowseResult, rawParams: URLSearchParams, opts: { base?: ListingBase; related?: RelatedLinks } = {}): Seo {
  const base = opts.base
  const pages = Math.max(1, Math.ceil(result.total / result.pageSize))
  const filtered = (!base && !!(input.brand?.length)) || Object.keys(input.facets ?? {}).length > 0 || input.sort || input.minPrice != null || input.maxPrice != null
  const offer = id === 'ALL' ? input.offer : null
  const requested = Number(rawParams.get('page')) || 1
  const inRange = result.cards.length > 0 && requested <= pages
  const pageNo = !filtered && inRange && result.page > 1 && result.page === requested ? result.page : 1
  const query = [offer ? `offer=${offer}` : '', pageNo > 1 ? `page=${pageNo}` : ''].filter(Boolean).join('&')
  const cleanPath = base?.path ?? listingPath(id)
  const canonical = cleanPath + (query ? `?${query}` : '')
  // Brand names come from the data (distinct listable Products per brand in this category, already computed by the browse scan), most Products first.
  // Offer pages (sale/voucher) are a subset of that, so they name no brand; a brand filter names the chosen brand; a brand page carries it in its heading.
  const dataBrands = Object.entries(result.brandCounts ?? {}).filter(([, n]) => n > 0).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([b]) => b).slice(0, 3)
  const brandText = base || offer || id === 'ALL' ? '' : input.brand?.length ? [input.brand].flat().join(', ') : dataBrands.join(', ')
  const heading = base?.label ?? label
  const title = `${heading}${brandText && !offer ? ` ${brandText.replace(/, /g, ' · ')}` : ''}${pageNo > 1 ? ` — Trang ${pageNo}` : ''} — ${SITE}`
  // The price range is the one the page's own price filter shows for this category; offer, brand and filtered pages are subsets of it, so they state none.
  const range = !base && !offer && id !== 'ALL' && !input.brand?.length && result.priceRange ? `, giá từ ${money(result.priceRange.min)} đến ${money(result.priceRange.max)}` : ''
  const description = clip(`${heading}${brandText ? ` ${brandText}` : ''} tại ${SITE}: ${result.total.toLocaleString('vi-VN')} sản phẩm${range}, xem mã, giá và thông số${pageNo > 1 ? ` (trang ${pageNo}/${pages})` : ''}. Tư vấn: ${hotline}.`, 160)
  const noindex = result.total === 0 || (!result.cards.length) || requested > pages
  const items = result.cards.map((c: Card, i: number) => ({ '@type': 'ListItem', position: (result.page - 1) * result.pageSize + i + 1, url: `${ORIGIN_TOKEN}${productPath(c.options[0].code)}`, name: displayName(c.name, c.brand, c.options[0].code) }))
  const ld: unknown[] = noindex || !items.length ? [] : [{ '@context': 'https://schema.org', '@type': 'ItemList', name: heading, itemListElement: items }]
  if (base && ld.length) ld.push({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Trang chủ', item: `${ORIGIN_TOKEN}/` }, { '@type': 'ListItem', position: 2, name: base.hub.name, item: `${ORIGIN_TOKEN}${base.hub.path}` }, { '@type': 'ListItem', position: 3, name: heading }] })
  const links = !filtered && result.cards.length > 0 && requested <= pages
  const baseHref = cleanPath + (offer ? `?offer=${offer}` : '')
  return {
    title, description, canonical, noindex, image: result.cards.find(c => c.options[0].photo?.startsWith('https://'))?.options[0].photo ?? null, ld,
    html: { grid: links ? ssrGrid(result.cards) : '', pager: links ? ssrPager(baseHref, result.page, pages) + relatedNav(opts.related) : '' },
  }
}

export function articlesIndexSeo(): Seo {
  return { title: `Bài viết — ${SITE}`, canonical: '/bai-viet', description: `Bài viết của ${SITE}: hướng dẫn chọn thiết bị vệ sinh, so sánh sản phẩm ${STORE_BRANDS} và kiến thức lắp đặt.` }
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

/** Brand hub page. With catalogue counts the description states them; without, only what the page always has. */
export function brandSeo(brand: string, hub?: { total: number; groupCount: number; groups: { label: string; path: string; count: number }[] }): Seo {
  const b = brand.toUpperCase(), canonical = `/thuong-hieu/${b}`
  if (!hub || !hub.groups.length) return { title: `Thiết bị vệ sinh ${b} — ${SITE}`, canonical, description: `Sản phẩm ${b} tại ${SITE}: tra cứu theo mã, xem giá và thông số, tư vấn qua hotline ${hotline}.` }
  const names = hub.groups.slice(0, 4).map(g => g.label.slice(0, -(b.length + 1))).join(', ')
  return {
    title: `Thiết bị vệ sinh ${b} — ${SITE}`, canonical,
    description: clip(`Thiết bị vệ sinh ${b} tại ${SITE}: ${hub.total.toLocaleString('vi-VN')} sản phẩm trong ${hub.groupCount} nhóm — ${names}. Xem mã, giá và thông số. Tư vấn: ${hotline}.`, 160),
    ld: [
      { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Trang chủ', item: `${ORIGIN_TOKEN}/` }, { '@type': 'ListItem', position: 2, name: b }] },
      { '@context': 'https://schema.org', '@type': 'ItemList', name: `Nhóm sản phẩm ${b}`, itemListElement: hub.groups.map((g, i) => ({ '@type': 'ListItem', position: i + 1, name: g.label, url: `${ORIGIN_TOKEN}${g.path}` })) },
    ],
  }
}
