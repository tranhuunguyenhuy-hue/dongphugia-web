import type { Env } from './env'
import CONTACT from './config/contact.json'
import policies from './content/policies.json'
import { browse, brandTypeCounts, detail, documents, search, suggest } from './data/catalogue'
import { BRAND_MIN_PRODUCTS, BRAND_PAGE_BRANDS, SLUG_TO_TYPE, TYPE_SLUG, brandCountIn, brandHubPath, brandTotal, brandTypePath, eligibleBrandTypes, typeLabelOf } from './data/brands'
import { searchIndexResponse } from './data/search-index'
import { dbOverloaded } from './data/db'
import { homeData } from './data/home'
import { ADAPTED, TEMPLATES } from './generated/pages'
import { esc, jsonForScript, page, pageStream, pageTail } from './render/page'
import { articles, article } from './data/blog'
import { detailHtml, listingCount, listingGrid, listingTabs, listingTop } from './render/articles'
import { choicesHtml, noticeHtml, policyHtml } from './render/editorial'
import { parseBrowse } from './data/query'
import { GROUP_BY_ID, TYPE_BY_ID, resolveTypeId, typesFor } from './data/taxonomy'
import { SEO_SLOT, articleSeo, articlesIndexSeo, brandSeo, homeSeo, listingSeo, productSeo, seoHead, withSeo, productPath, type RelatedLinks } from './render/seo'

// Shown only when the catalogue read fails after the shell was already sent: an honest notice and empty data (no prices, no stock claims, no cards).
const HOME_UNAVAILABLE = `<script>window.DPGHomeCatalogue={catalogue:[],featured:[],curated:{},brandItems:{TOTO:[],INAX:[]},types:{},stories:[],promo:{voucher:{cards:[],groups:{},all:[]},sale:{cards:[],groups:{},all:[]}}};(document.getElementById('hp-root')||document.body).insertAdjacentHTML('afterbegin','<p role="alert" style="margin:0;padding:12px 16px;background:#fff4e5;color:#5c3b00;text-align:center">Danh mục sản phẩm tạm thời chưa tải được. Vui lòng tải lại trang hoặc gọi hotline ${CONTACT.hotline.label}.</p>')</script>`
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'public, max-age=60' } })
const plain404 = () => new Response('Không tìm thấy trang.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
const notice = (kicker: string, title: string, text: string, status = 200, cta?: [string, string], extra?: [string, string][]) =>
  page('notice', { '<!--DPG:ARTICLE-->': noticeHtml(kicker, title, text, cta, extra), '<!--DPG:CRUMB-->': `/ ${esc(title)}` }, `${title} — Đông Phú Gia`, status)
const notFound = () => notice('404', 'Không tìm thấy trang', 'Đường dẫn bạn mở không tồn tại hoặc đã được thay đổi.', 404)
const HELD: Record<string, [string, string]> = {
  '/tra-cuu-don-hang': ['Tra cứu đơn hàng', 'Tra cứu đơn hàng'], '/thanh-toan': ['Thanh toán', 'Đặt hàng'],
}
const assisted = (title: string, what: string) => notice(title, title, `Hiện tại ${what} được hỗ trợ qua ${CONTACT.hotline.name.toLowerCase()} ${CONTACT.hotline.label} hoặc Zalo ${CONTACT.sales.label}. Hãy cho nhân viên biết mã sản phẩm bạn quan tâm.`, 200,
  [`tel:${CONTACT.hotline.tel}`, `Gọi ${CONTACT.hotline.label}`], [[CONTACT.zalo, `Nhắn Zalo ${CONTACT.sales.label}`], ['/danh-muc/T01', 'Xem danh mục']])

export async function route(request: Request, env: Env, url: URL): Promise<Response> {
  const p = url.pathname
  if (p.startsWith('/a/')) {
    const body = ADAPTED[p]
    return body ? new Response(request.method === 'HEAD' ? null : body, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=300, must-revalidate' } }) : plain404()
  }
  if (p === '/') {
    // Progressive: the page shell is sent at once; the catalogue read only gates the data script and the runtime that follows it.
    const seo = homeSeo()
    return withSeo(pageStream('home', { [SEO_SLOT]: seoHead(seo) }, '<!--DPG:DATA-->', homeData(env).then(data => `<script>window.DPGHomeCatalogue=${jsonForScript(data)}</script>`), error => {
      console.error(JSON.stringify({ event: 'PUBLIC_RENDER_FAILURE', message: String((error as Error)?.message ?? error).slice(0, 160), path: '/' }))
      return HOME_UNAVAILABLE
    }), seo)
  }
  // MEGA SALE campaign landing (Staging candidate; Production keeps its own static directory until an authorized release). Noindex, no form submission.
  if (p === '/uudaicuoinam2026') return new Response(null, { status: 308, headers: { Location: '/uudaicuoinam2026/', 'Cache-Control': 'no-store' } })
  if (p === '/uudaicuoinam2026/') return new Response(TEMPLATES.campaign, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate' } })
  if (p === '/api/documents') {
    // Optional, loaded after the first render: not read while the isolate is overloaded (#696 stability) — same answer as a failed read.
    const items = dbOverloaded() ? null : await documents(env, url.searchParams.get('sku') ?? '').catch(e => { console.error(JSON.stringify({ event: 'DOCUMENTS_UNAVAILABLE', message: String((e as Error).message).slice(0, 120) })); return null })
    return items ? json({ items }) : new Response(JSON.stringify({ items: [], unavailable: true }), { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
  }
  // Header suggestions: same rows and items as the search page, without the card context read (#696 P0-1).
  if (p === '/api/search') return json(await suggest(env, url.searchParams.get('q') ?? ''))
  // Search index (#696 B-hybrid): complete public identity snapshot for local suggestions; bounded freshness, no price/voucher/image.
  if (p === '/api/search-index') return searchIndexResponse(env, url)
  if (p === '/api/browse') {
    const type = url.searchParams.get('type') ?? 'T01'
    if (!typesFor(type)) return json({ error: 'INVALID_TYPE' }, 400)
    const input = parseBrowse(type, url.searchParams)
    if (type === 'ALL' && !input.offer) return json({ error: 'INVALID_TYPE' }, 400)
    return json(await browse(env, input))
  }
  const listing = /^\/danh-muc\/([A-Za-z0-9.]{3,8}|tat-ca)\/?$/.exec(p)
  if (listing) {
    const id = listing[1] === 'tat-ca' ? 'ALL' : resolveTypeId(listing[1])
    if (!id || !typesFor(id)) return notFound()
    const input = parseBrowse(id, url.searchParams)
    if (id === 'ALL' && !input.offer) return notFound()
    const result = await browse(env, input)
    const label = id === 'ALL' ? (input.offer === 'sale' ? 'Sản phẩm đang khuyến mãi' : 'Ưu đãi độc quyền online') : (GROUP_BY_ID.get(id)?.label ?? TYPE_BY_ID.get(id)?.label ?? id)
    // Brand pages that exist for this category (the brands the data proves, with enough Products): linked from the first HTML, no extra query.
    const brandLinks = id !== 'ALL' && TYPE_SLUG[id] ? BRAND_PAGE_BRANDS.filter(b => (result.brandCounts?.[b] ?? 0) >= BRAND_MIN_PRODUCTS).map(b => ({ label: `${typeLabelOf(id)} ${b}`, path: brandTypePath(b, id) })) : []
    const seo = listingSeo(id, label, input, result, url.searchParams, { related: brandLinks.length ? { title: 'Xem theo thương hiệu', links: brandLinks } : undefined })
    // `title` lets the runtime keep the server title for the first render (it only recomputes it after the visitor changes the state).
    return withSeo(page('listing', { [SEO_SLOT]: seoHead(seo), '<!--DPG:DATA-->': `<script>window.DPGListing=${jsonForScript({ category: id, label, title: seo.title, query: input, result })}</script>`, '<!--DPG:GRID-->': seo.html?.grid ?? '', '<!--DPG:PAGER-->': seo.html?.pager ?? '' }, seo.title), seo)
  }
  // R04 #783: brand x type page (/thuong-hieu/TOTO/bon-cau). The catalogue, filters and runtime are the category's own; the brand is part of the page. A page whose
  // brand has too few Products in the type does not exist (404): no empty or thin pages.
  const brandType = /^\/thuong-hieu\/(TOTO|INAX)\/([a-z0-9-]{2,40})\/?$/i.exec(p)
  if (brandType) {
    const brand = brandType[1].toUpperCase(), typeId = SLUG_TO_TYPE.get(brandType[2].toLowerCase())
    if (!typeId || !typesFor(typeId) || !BRAND_PAGE_BRANDS.includes(brand)) return notFound()
    const input = { ...parseBrowse(typeId, url.searchParams), brand: [brand] }
    const [result, counts] = await Promise.all([browse(env, input), brandTypeCounts(env)])
    if (result.total < BRAND_MIN_PRODUCTS) return notFound()
    const label = `${typeLabelOf(typeId)} ${brand}`, path = brandTypePath(brand, typeId)
    const links: { label: string; path: string }[] = []
    if (counts) {
      for (const b of BRAND_PAGE_BRANDS) if (b !== brand) { const x = eligibleBrandTypes(counts, b).find(e => e.typeId === typeId); if (x) links.push({ label: x.label, path: x.path }) }
      for (const x of eligibleBrandTypes(counts, brand)) if (GROUP_BY_ID.has(typeId) ? x.typeId.startsWith(typeId + '.') : x.typeId === TYPE_BY_ID.get(typeId)?.group) links.push({ label: x.label, path: x.path })
    }
    links.push({ label: `Tất cả sản phẩm ${brand}`, path: brandHubPath(brand) })
    const seo = listingSeo(typeId, label, input, result, url.searchParams, { base: { path, brand, label, hub: { name: brand, path: brandHubPath(brand) } }, related: { title: 'Xem thêm', links } })
    return withSeo(page('listing', { [SEO_SLOT]: seoHead(seo), '<!--DPG:DATA-->': `<script>window.DPGListing=${jsonForScript({ category: typeId, label, title: seo.title, heading: label, base: path, brand, query: input, result })}</script>`, '<!--DPG:GRID-->': seo.html?.grid ?? '', '<!--DPG:PAGER-->': seo.html?.pager ?? '' }, seo.title), seo)
  }
  if (p === '/tim-kiem') {
    const text = (url.searchParams.get('q') ?? '').trim().slice(0, 80)
    const found = await search(env, text, 24)
    return page('listing', { '<!--DPG:DATA-->': `<script>window.DPGListing=${jsonForScript({ mode: 'search', q: text, result: { cards: found.cards } })}</script>`, '<!--DPG:GRID-->': '', '<!--DPG:PAGER-->': '' }, `Kết quả cho “${text}” — Đông Phú Gia`)
  }
  const product = /^\/san-pham\/([^/]{1,120})\/?$/.exec(p)
  if (product) {
    let code: string
    try { code = decodeURIComponent(product[1]) } catch { return notFound() }
    const found = await detail(env, code, url.searchParams.get('sku'), { deferRelated: true })
    if (found.status === 'missing') return notice('Sản phẩm', 'Không tìm thấy sản phẩm', 'Mã sản phẩm không có trong catalogue. Hãy kiểm tra lại mã hoặc tìm theo tên.', 404, ['/danh-muc/T01', 'Xem danh mục'])
    if (found.status === 'ambiguous') {
      const links: [string, string][] = found.choices.map(c => [`/san-pham/${encodeURIComponent(code)}?sku=${encodeURIComponent(c.options[0].skuId)}`, `${c.brand} · ${c.options[0].code} — ${c.name}`])
      // A chooser is not a product: noindex (its links, one per product, are the indexable `?sku=` PDPs).
      return withSeo(page('notice', { '<!--DPG:ARTICLE-->': choicesHtml('Mã này khớp nhiều sản phẩm', 'Chọn đúng sản phẩm bạn cần:', links), '<!--DPG:CRUMB-->': `/ ${esc(code)}` }, `${code} — Đông Phú Gia`), { title: code, description: '', canonical: productPath(code), noindex: true })
    }
    const d = found.detail
    const photo = typeof d.option.photo === 'string' && /^https:\/\//.test(d.option.photo) ? d.option.photo : null
    // Identity, status and every verified field are final here (headers below depend on them). Only the related cards follow as a late data script.
    const relatedTail = (found.related ?? Promise.resolve([])).then(cards => {
      if (cards === null) throw new Error('RELATED_UNAVAILABLE')
      return `<script>window.DPGProductRelated=${jsonForScript({ cards })}</script><script>window.__dpgOnRelated&&window.__dpgOnRelated(window.DPGProductRelated)</script>`
    })
    const relatedFallback = `<script>window.DPGProductRelated={"cards":[]}</script><script>window.__dpgOnRelated&&window.__dpgOnRelated(window.DPGProductRelated)</script>`
    // Sibling variants of this product, from the same read: an own chunk right after the core (null when the product has one variant or nothing qualified).
    const variantsChunk = found.variantSnapshot ? `<script>window.DPGProductVariants=${jsonForScript(found.variantSnapshot)}</script><script>window.__dpgOnVariants&&window.__dpgOnVariants(window.DPGProductVariants)</script>` : ''
    const seo = productSeo(d, found.shared === true)
    const res = pageTail('pdp', {
      [SEO_SLOT]: seoHead(seo),
      '<!--DPG:DATA-->': `<script>window.DPGProduct=${jsonForScript({ detail: d })}</script>`,
      // LCP: the primary image is in the initial HTML with high priority (and preloaded), same referrer policy as the runtime.
      '<!--DPG:HEAD-->': photo ? `<link rel="preload" as="image" href="${esc(photo)}" fetchpriority="high" referrerpolicy="no-referrer">` : '',
      '<!--DPG:HERO-->': photo ? ` src="${esc(photo)}" fetchpriority="high" decoding="async"` : '',
    }, seo.title, relatedTail, relatedFallback, {}, variantsChunk)
    withSeo(res, seo)
    // Information-only PDP: never indexable (display is separate from index); the worker keeps robots noindex for it.
    if (d.projection.display) res.headers.set('X-DPG-Display', '1')
    return res
  }
  const policy = policies.pages.find(x => p.replace(/\/+$/, '') === '/' + x.slug)
  if (policy) return page('notice', { '<!--DPG:ARTICLE-->': policyHtml(policy.title, policy.html), '<!--DPG:CRUMB-->': `/ ${esc(policy.title)}` }, `${policy.title} — Đông Phú Gia`)
  // Commerce v2 (#703): the cart and the quote request render client-side on the shared runtime; the server sends the shell and an honest fallback only.
  const shell = p === '/gio-hang' ? ['Giỏ hàng', 'cart'] : p === '/bao-gia' ? ['Yêu cầu báo giá', 'rfq'] : p === '/thanh-toan' ? ['Đặt hàng', 'checkout'] : null
  if (shell) {
    const fallback = `<noscript><p>Trang này cần JavaScript. Bạn có thể đặt hàng hoặc nhận báo giá qua ${esc(CONTACT.hotline.name.toLowerCase())} ${esc(CONTACT.hotline.label)} hoặc Zalo ${esc(CONTACT.sales.label)}.</p></noscript>`
    return page('notice', { '<!--DPG:ARTICLE-->': `<div id="cx-app" data-cx-page="${shell[1]}"><p class="cx-note" role="status">Đang tải…</p>${fallback}</div>`, '<!--DPG:CRUMB-->': `/ ${esc(shell[0])}` }, `${shell[0]} — Đông Phú Gia`)
  }
  if (HELD[p]) return assisted(HELD[p][0], p === '/tra-cuu-don-hang' ? 'việc tra cứu đơn hàng' : p === '/bao-gia' ? 'việc nhận báo giá' : 'việc đặt hàng')
  const brandPage = /^\/thuong-hieu\/(TOTO|INAX)\/?$/i.exec(p)
  if (brandPage) {
    // Brand hub: the group tiles of the design already carry real hrefs; the ones with a brand page of their own point to it (counts from the catalogue).
    const brand = brandPage[1].toUpperCase(), counts = await brandTypeCounts(env)
    const groups = counts ? eligibleBrandTypes(counts, brand).filter(x => GROUP_BY_ID.has(x.typeId)) : []
    const seo = brandSeo(brand, counts ? { total: brandTotal(counts, brand), groupCount: [...GROUP_BY_ID.keys()].filter(g => brandCountIn(counts, brand, g) > 0).length, groups } : undefined)
    if (counts && brandTotal(counts, brand) < BRAND_MIN_PRODUCTS) seo.noindex = true
    const res = page('brand', { [SEO_SLOT]: seoHead(seo) }, seo.title)
    let html = await res.text()
    for (const g of groups) html = html.replace(`data-ed-group="${g.typeId}" href="/danh-muc/${g.typeId}"`, `data-ed-group="${g.typeId}" href="${g.path}"`)
    return withSeo(new Response(html, res), seo)
  }
  if (p === '/thuong-hieu') return page('brand', {}, 'Thương hiệu — Đông Phú Gia')
  if (p === '/bai-viet') {
    const list = await articles(env)
    if (!list?.length) return notice('Bài viết', 'Bài viết chưa sẵn sàng', 'Nội dung bài viết đang được cập nhật. Vui lòng quay lại sau.', list ? 200 : 503, ['/danh-muc/T01', 'Xem sản phẩm'])
    const seo = articlesIndexSeo()
    return withSeo(page('articles', { [SEO_SLOT]: seoHead(seo), '<!--DPG:AR-TOP-->': listingTop(list), '<!--DPG:AR-COUNT-->': listingCount(list), '<!--DPG:AR-TABS-->': listingTabs(list), '<!--DPG:AR-GRID-->': listingGrid(list) }, seo.title), seo)
  }
  const post = /^\/bai-viet\/([a-z0-9-]{1,120})\/([a-z0-9-]{1,160})\/?$/.exec(p)
  if (post) {
    const found = await article(env, post[1], post[2])
    if (!found) return notFound()
    const seo = articleSeo(found.post)
    return withSeo(page('article', { [SEO_SLOT]: seoHead(seo), '<!--DPG:AR-DETAIL-->': detailHtml(found.post, found.related) }, seo.title), seo)
  }
  return notFound()
}
