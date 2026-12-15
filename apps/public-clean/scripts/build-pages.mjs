#!/usr/bin/env node
// Builds src/generated/pages.ts: page templates + adapted shared scripts from the pinned Design Lab.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const CONTACT = JSON.parse(readFileSync(new URL('../src/config/contact.json', import.meta.url), 'utf8'))
import { closingR03 } from './lib/closing-r03.mjs'
import { campaignLanding } from './lib/campaign-landing.mjs'
import { applyCampaignHeader, patchCampaignHeaderJs } from './lib/campaign-header.mjs'
import { must, readDesign, replaceLiteral, rewriteHtmlRefs, rewriteJsPaths, root } from './lib/transform.mjs'
import { patchHeader, patchProductCard, patchShell } from './lib/shared-patches.mjs'
import { woff2First } from './lib/font-woff2.mjs'

const P = 'patterns/'

// ---------- Active state = the approved Design Lab hover state (#696 UAT correction) ----------
// A tapped / pending card, result row or tab must look exactly like the Design Lab's own hover/active state, not an invented outline. The rules are DERIVED from the
// pinned Design Lab CSS (every `:hover` rule of the shared Product Card, header results and PDP related cards) with `:hover` replaced by `[data-dpg-active]`, so the declarations
// (tokens, gradients, rail, voucher/sale highlights) can never drift from the approved component, and they apply on touch devices that have no hover.
const MIRROR_FILES = ['commerce-shared/header.css', 'shared-product-card/product-card-v1.css', 'product-detail/index.html']
const MIRROR_TARGET = /\.(pl-card|result-row|discovery-row|pl-cat|group-label|p-choice|pl-pager-btn)\b/
export function activeCss() {
  const out = new Set()
  for (const f of MIRROR_FILES) {
    const css = readDesign(P + f)
    for (const m of css.matchAll(/([^{}]*:hover[^{}]*)\{([^{}]*)\}/g)) {
      const parts = m[1].split(',').map(x => x.trim()).filter(x => x.includes(':hover') && MIRROR_TARGET.test(x) && !/^@/.test(x))
      if (!parts.length) continue
      const rule = parts.map(x => x.replace(/:hover/g, '[data-dpg-active]')).join(',') + '{' + m[2].trim() + '}'
      // Motion stays opt-in: the approved hover animations (voucher shine, sale glint, tab bounce) never run under reduced motion.
      out.add(/animation\s*:/.test(m[2]) ? `@media(prefers-reduced-motion:no-preference){${rule}}` : rule)
    }
  }
  return [...out].join('')
}
function navFeedbackJs() {
  const js = readFileSync(root + 'scripts/runtime/nav-feedback.js', 'utf8')
  const placeholder = "'/*__ACTIVE_CSS__*/'"
  if (!js.includes(placeholder)) throw new Error('nav-feedback: active css placeholder missing')
  return js.replace(placeholder, () => JSON.stringify(activeCss()))
}
export const adapted = {
  // #696 round 2: the shared tap/navigation feedback loads first inside header.js (every page), so window.DPGNav exists before any runtime binds.
  '/a/header.js': navFeedbackJs() + '\n' + patchCampaignHeaderJs(patchHeader(readDesign(P + 'commerce-shared/header.js'))),
  '/a/product-card.js': patchProductCard(readDesign(P + 'shared-product-card/product-card-v1.js')),
  '/a/shell.js': patchShell(readDesign(P + 'public-shell-v1/shell.js')),
}

// Shared script URL swaps (after generic ref rewriting).
const SCRIPT_SWAP = {
  '/d/patterns/commerce-shared/header.js': '/a/header.js',
  '/d/patterns/shared-product-card/product-card-v1.js': '/a/product-card.js',
  '/d/patterns/public-shell-v1/shell.js': '/a/shell.js',
}
function swapScripts(html) {
  for (const [from, to] of Object.entries(SCRIPT_SWAP)) html = html.split(`src="${from}"`).join(`src="${to}"`)
  // The Design Lab fixture cart (model.js / commerce.js) is never shipped: the Commerce v2 client replaces it (cart state is SKU + quantity only; prices come from the server).
  for (const dropped of ['model.js', 'commerce.js']) html = html.split(`<script src="/d/patterns/commerce-shared/${dropped}"></script>`).join('')
  // Loaded synchronously BEFORE the header and every page runtime, so window.DPGCommerce exists when a runtime binds its actions (the client boots itself on DOMContentLoaded).
  if (!html.includes('src="/a/commerce.js"')) html = html.includes('<script src="/a/header.js"></script>') ? html.replace('<script src="/a/header.js"></script>', '<script src="/a/commerce.js"></script><script src="/a/header.js"></script>') : html.replace('</body>', '<script src="/a/commerce.js"></script></body>')
  return html
}
function retitle(html, title) {
  return must(html, /<title>[^<]*<\/title>/, `<title>${title}</title>`, 1, 'title')
}

// ---------- Homepage Refinement PL-D01..D07 ----------
// Section 06 "Ưu đãi độc quyền online" (PL-D02/D03 horizontal banner with integrated heading; illustrative Glacier Blue +
// yellow voucher palette scoped to this section only, no global token change). Section 07 "Sản phẩm đang khuyến mãi" has no
// campaign data source on TEST, so per the spec it is not rendered (hide when no eligible offers).
const TICKET = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4zM14 6v3m0 3v1m0 3v2"/></svg>'
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6"/></svg>'
const PROMO_SECTIONS = `<section id="hp-offer-online" class="hp-wrap hp-section ml-showcase dpg-promo dpg-promo--voucher" aria-labelledby="promo-online-title" hidden>
<h2 class="dpg-sr" id="promo-online-title">Ưu đãi độc quyền online</h2><picture class="dpg-promo-art"><source media="(min-width:768px)" srcset="/images/promo/voucher-desktop-R04.webp" type="image/webp"><img src="/images/promo/voucher-mobile-R04.jpg" width="1536" height="614" alt="Ưu đãi độc quyền online: nhận voucher khi mua thiết bị phòng tắm tại dongphugia.vn" decoding="async"></picture>
<div class="ml-group-tabs dpg-promo-tabs" role="tablist" aria-label="Lọc ưu đãi theo nhóm sản phẩm"></div>
<div class="ml-viewport"><div class="hp-rail hp-products ml-rail dpg-promo-rail" id="promo-online-rail" tabindex="0" aria-label="Ưu đãi online"></div>
<div class="ml-bottom"><div class="ml-controls"><button class="hp-arrow" type="button" data-promo-step="-1" aria-label="Xem sản phẩm trước" aria-controls="promo-online-rail"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button><button class="hp-arrow" type="button" data-promo-step="1" aria-label="Xem sản phẩm tiếp theo" aria-controls="promo-online-rail"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button></div></div></div>
<div class="ml-cta-row"><a class="ml-cta hp-cta" data-promo-cta href="/danh-muc/tat-ca?offer=voucher"><span>Xem tất cả ưu đãi online</span>${ARROW}</a></div>
</section>`
const SALE_SECTION = `<section id="hp-offer-sale" class="hp-wrap hp-section ml-showcase dpg-promo dpg-promo--sale" aria-labelledby="promo-sale-title" hidden>
<h2 class="dpg-sr" id="promo-sale-title">Sản phẩm đang khuyến mãi</h2><picture class="dpg-promo-art"><source media="(min-width:768px)" srcset="/images/promo/sale-desktop-R04.webp" type="image/webp"><img src="/images/promo/sale-mobile-R04.jpg" width="1536" height="614" alt="Thiết bị phòng tắm cao cấp TOTO đang khuyến mãi" decoding="async"></picture>
<div class="ml-group-tabs dpg-promo-tabs" role="tablist" aria-label="Lọc sản phẩm khuyến mãi theo nhóm"></div>
<div class="ml-viewport"><div class="hp-rail hp-products ml-rail dpg-promo-rail" id="promo-sale-rail" tabindex="0" aria-label="Sản phẩm đang khuyến mãi"></div>
<div class="ml-bottom"><div class="ml-controls"><button class="hp-arrow" type="button" data-promo-step="-1" aria-label="Xem sản phẩm trước" aria-controls="promo-sale-rail"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button><button class="hp-arrow" type="button" data-promo-step="1" aria-label="Xem sản phẩm tiếp theo" aria-controls="promo-sale-rail"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button></div></div></div>
<div class="ml-cta-row"><a class="ml-cta hp-cta" data-promo-cta href="/danh-muc/tat-ca?offer=sale"><span>Xem tất cả sản phẩm khuyến mãi</span>${ARROW}</a></div>
</section>`
const PROMO_CSS = `
.dpg-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}.dpg-promo-art{display:block;margin:0 0 20px}.dpg-promo-art img{display:block;width:100%;height:auto;aspect-ratio:1536/614;border-radius:16px}@media(min-width:768px){.dpg-promo-art img{aspect-ratio:6/1}}
.dpg-sale-head{text-align:center;max-width:720px;margin:0 auto 20px}.dpg-sale-head .hp-title{margin:0 0 8px}.dpg-sale-head .hp-editorial-description{margin:0;color:var(--dpg-semantic-color-text-secondary,#4f5f66)}
.dpg-promo{--promo-ink:#56859b;--promo-tint:#c6dce7;--promo-surface:#f0f5f7;--promo-voucher:#f2df9f}
.dpg-promo-banner{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:28px 32px;border-radius:16px;background:linear-gradient(115deg,var(--promo-surface) 0%,var(--promo-tint) 62%,var(--promo-voucher) 100%);color:#1f3b48;margin-bottom:20px;overflow:hidden}
.dpg-promo-kicker{margin:0 0 6px;font:600 12px/16px Lato,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--promo-ink)}
.dpg-promo-title{margin:0;text-align:left}
.dpg-promo-title em{color:var(--promo-ink)}
.dpg-promo-mark{flex:none;display:grid;place-items:center;width:72px;height:72px;border-radius:50%;background:var(--promo-voucher);color:#7a5a12}
.dpg-promo-mark svg{width:40px;height:40px;fill:none;stroke:currentColor;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}
.dpg-promo-tabs{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;margin-bottom:12px}
.dpg-promo-tabs::-webkit-scrollbar{display:none}
.dpg-promo-tabs button{flex:none}
#pl .dpg-promo .ml-rail.hp-products{display:grid;grid-auto-flow:column;grid-auto-columns:calc((100% - 4px)/4.5);gap:1px;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x proximity;scrollbar-width:none;overscroll-behavior-inline:contain;justify-content:start;isolation:isolate}
#pl .dpg-promo .ml-rail::-webkit-scrollbar{display:none}
#pl .dpg-promo .ml-rail .pl-cell{min-width:0;max-width:100%;scroll-snap-align:start}
.dpg-promo .ml-bottom{display:flex;justify-content:flex-end;margin-top:12px}
.dpg-promo .ml-bottom[hidden]{display:none}
@media (max-width:1199px){#pl .dpg-promo .ml-rail.hp-products{grid-auto-columns:calc((100% - 3px)/3.5)}}
@media (max-width:767px){
 .dpg-promo-banner{padding:20px;border-radius:12px}
 .dpg-promo-mark{width:52px;height:52px}.dpg-promo-mark svg{width:28px;height:28px}
 #pl .dpg-promo .ml-rail.hp-products{grid-auto-flow:row;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-columns:auto;overflow:visible}
 #pl .dpg-promo .ml-rail.hp-products>.pl-cell:nth-child(n+5){display:none}
 .dpg-promo .ml-bottom{display:none}
}
`

// ---------- Home ----------
function buildHome() {
  let html = rewriteHtmlRefs(readDesign(P + 'home/index.html'), 'home')
  html = swapScripts(html)
  html = retitle(html, 'Đông Phú Gia — Thiết bị vệ sinh TOTO · INAX')
  html = must(html, '<script src="/d/patterns/shared-product-card/home-catalogue-uat.js"></script>', '<!--DPG:DATA-->', 1, 'home catalogue script')
  // Homepage Refinement PL-D01..D07 (Owner approved): sections 06/07 Mini Listings are replaced by promotional listings.
  html = must(html, '<script src="/d/patterns/home/category-mini-listing-v1-12.js"></script>', '<script src="/a/home-promo.js"></script>', 1, 'mini listing script')
  html = must(html, /<section id="hp-mini-listings" [\s\S]*?<\/section>\n<section id="hp-mini-listings-more" [\s\S]*?<\/section>/, PROMO_SECTIONS + SALE_SECTION, 1, 'mini listing sections')
  html = must(html, '</head>', `<style>${PROMO_CSS}</style></head>`, 1, 'promo css')
  // Release 01 #711: Homepage article cards fall back to the category cover when a stored cover cannot load (same rule as the Articles page).
  html = must(html, '<script src="/d/patterns/home/home-article-v1.js?v=0123"></script>', '<script src="/a/home-article.js"></script>', 1, 'home article script')
  // Release 01 #708: the Hero carries the approved Marketing banners (legacy campaign data, read-only) instead of the three Pexels references.
  // Banners hold their own copy, so they are shown whole (no crop) in their own aspect ratio, with the controls on a strip below the picture.
  const HERO = [
    ['h1', 'TOTO Đông Phú Gia — Mega Sale khuyến mại cuối năm, từ 19/10 đến 31/12/2026'],
    ['h2', 'Bốn mẫu bồn cầu thông minh TOTO đặt bên hồ nước'],
    ['h3', 'Bồn cầu thông minh TOTO Washlet G5A — sản phẩm mới'],
    ['h4', 'Giải pháp phòng tắm chất lượng TOTO: bồn cầu một khối, sen tắm, chậu đặt bàn và bộ sen vòi'],
  ]
  const heroSlides = HERO.map(([n, alt], i) => `<picture class="hp-slide${i ? '' : ' is-active'}" aria-hidden="${i ? 'true' : 'false'}"><source media="(max-width:600px)" srcset="/images/hero/${n}-800.webp"><img src="/images/hero/${n}-1600.webp" width="1600" height="749" alt="${alt}"${i ? ' loading="lazy"' : ' fetchpriority="high"'} decoding="async"></picture>`).join('')
  const heroDots = HERO.map((_, i) => `<button type="button" data-slide="${i}" aria-label="Ảnh ${i + 1}" aria-current="${i === 0}"><span></span></button>`).join('')
  html = must(html, /<picture class="hp-slide is-active"[\s\S]*?(?=<div class="hp-hero-controls">)/, heroSlides, 1, 'hero slides')
  html = must(html, /<button type="button" data-slide="0"[\s\S]*?(?=<button type="button" data-hero-pause)/, heroDots, 1, 'hero dots')
  html = must(html, '</head>', `<style>#hp-hero.hp-hero{height:auto;min-height:0;max-height:none;padding-bottom:calc(46.8125% + 56px);background:#f5f6f6}#hp-hero .hp-slide{inset:0 0 56px 0}#hp-hero .hp-slide img{width:100%;height:100%;object-fit:contain;object-position:center}#hp-hero .hp-hero-controls{bottom:6px}</style></head>`, 1, 'hero css')
  // Release 01 #710: Assurance photos are self-hosted 1600x1200 WebP (no hotlink). A01 ivory stone / white ceramic detail, A02 Pexels 4440884 (delivery), A04 Pexels 4968683 (material samples on marble); A03 holds the pinned reference until a licensed photo of the approved direction lands.
  for (const [from, to, n] of [['6899446', 'A01', 'a01'], ['1454804', 'A02', 'a02'], ['6758783', 'A03', 'a03'], ['6782428', 'A04', 'a04']]) {
    html = must(html, new RegExp(`data-photo="https://images\\.pexels\\.com/photos/${from}/[^"]*"`), `data-photo="/images/assurance/${to}.webp"`, 1, 'assurance photo ' + to)
  }
  html = must(html, /<img src="https:\/\/images\.pexels\.com\/photos\/6899446\/[^"]*" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">/, '<img src="/images/assurance/A01.webp" width="1600" height="1200" alt="" loading="lazy" decoding="async">', 1, 'assurance first img')
  html = must(html, 'window.DPGCategoryMiniListing.mount({root,allItems,card,align,grids,bindImages,reduce});', '/* Mini Listings replaced by the promotional listing (home-promo.js) */', 1, 'mini listing mount')

  // Inline runtime: bind to live data hooks instead of curated fixtures.
  html = replaceLiteral(html, ',curatedIds=', 'window.DPGHomeCatalogue.featured')
  html = must(html, /\}\)\(\{"fixture":.*?"policies":(\[\[.*?\]\])\}\);/s, (_, pol) => `})({"fixture":[],"brands":[],"stories":window.DPGHomeCatalogue.stories,"policies":${pol}});`, 1, 'home data literal')
  let n = 0
  html = html.replace(/"items":\[[^\]]*\]/g, () => `"items":window.DPGHomeCatalogue.brandItems[${n++ === 0 ? '"TOTO"' : '"INAX"'}]`)
  if (n !== 2) throw new Error('brand items literals: expected 2, found ' + n)
  html = must(html, `allLink.href='../unified-listing-uh02-r02/index.html'+(group==='all'?'':'?gn='+encodeURIComponent(group))`, `allLink.href='/danh-muc/'+(group==='all'?'T01':encodeURIComponent(group))`, 1, 'all link')
  html = must(html, `href="../product-detail/index.html?sku='+encodeURIComponent(o.code)+'"`, `href="/san-pham/'+encodeURIComponent(o.code)+'"`, 1, 'brand mini row link')
  // Review-only notes become an honest environment note.
  html = html.replace(/UAT · Sản phẩm, giá và thông số tham chiếu Design Lab; không phải dữ liệu bán hàng hiện hành\./, 'Dữ liệu catalogue TEST của môi trường xem thử, không phải giá bán hiện hành.')
  html = html.replace(/Design Lab · Ảnh TOTO và INAX\/LIXIL tham chiếu hãng; có ảnh minh họa dự phòng\. Sản phẩm và giá là dữ liệu review\./, 'Ảnh thương hiệu tham chiếu từ hãng. Sản phẩm và giá lấy từ catalogue TEST, không phải giá bán hiện hành.')
  html = html.replace(/Design Lab · Sản phẩm và giá là dữ liệu review\. Banner sử dụng ảnh minh họa tạm thời\./g, 'Sản phẩm và giá lấy từ catalogue TEST. Banner dùng ảnh minh họa tạm thời.')
  html = neutralizeDesignLab(html)
  html = html.split('Chưa có sản phẩm mẫu phù hợp. Xem thêm tại Listing.').join('Chưa có sản phẩm phù hợp. Xem thêm tại danh mục.').split('Chưa có sản phẩm mẫu phù hợp.').join('Chưa có sản phẩm phù hợp.')
  html = rewriteJsPaths(html)
  return html
}

function buildMiniListing() {
  let js = readDesign(P + 'home/category-mini-listing-v1-12.js')
  js = replaceLiteral(js, 'const curated=', 'window.DPGHomeCatalogue.curated')
  js = must(js, 'const types=Object.freeze(', 'const types=Object.freeze(window.DPGHomeCatalogue.types);const __unusedTypes=Object.freeze(', 1, 'types')
  // No fabricated review rows: rows are exactly the catalogue products.
  const a = js.indexOf('function withReviewFixtures(def,original){'), b = js.indexOf('return rows;\n}', a)
  if (a < 0 || b < 0) throw new Error('withReviewFixtures not found')
  js = js.slice(0, a) + 'function withReviewFixtures(def,original){return original.map(p=>({...p,mlType:p.type}))}' + js.slice(b + 'return rows;\n}'.length)
  js = must(js, `allLink.href='../unified-listing-uh02-r02/index.html?gn='+encodeURIComponent(code)`, `allLink.href='/danh-muc/'+encodeURIComponent(code)`, 1, 'ml all link')
  js = js.split('Chưa có sản phẩm mẫu phù hợp. Xem thêm tại Listing.').join('Chưa có sản phẩm phù hợp. Xem thêm tại danh mục.').split('Chưa có sản phẩm mẫu phù hợp.').join('Chưa có sản phẩm phù hợp.')
  js = js.replaceAll('./assets/', '/d/patterns/home/assets/')
  return js
}
adapted['/a/category-mini-listing.js'] = buildMiniListing()
// Release 01 #711: the approved Homepage article card only knew a "missing image" state. Keep its markup/layout; when the story carries a
// category-cover fallback (server side, same one the Articles listing uses) a failed cover swaps to it once, then the original missing state applies.
function buildHomeArticle() {
  let js = readDesign(P + 'home/home-article-v1.js')
  js = must(js, "alt:clean(raw.alt),excerpt:clean(raw.excerpt),", "alt:clean(raw.alt),fallback:safeURL(raw.fallback,'image'),excerpt:clean(raw.excerpt),", 1, 'home article fallback field')
  js = must(js, "img.addEventListener('error',()=>media.classList.add('ar-media-missing'),{once:true});media.append(img);img.src=s.photo;if(img.complete&&!img.naturalWidth)media.classList.add('ar-media-missing')",
    "const miss=()=>{if(s.fallback&&img.getAttribute('src')!==s.fallback){img.src=s.fallback;return}media.classList.add('ar-media-missing')};img.addEventListener('error',miss);media.append(img);img.src=s.photo;if(img.complete&&!img.naturalWidth)miss()", 1, 'home article image error')
  return js
}
adapted['/a/home-article.js'] = buildHomeArticle()
adapted['/a/commerce.js'] = readFileSync(root + 'scripts/runtime/commerce-runtime.js', 'utf8')
adapted['/a/home-promo.js'] = readFileSync(root + 'scripts/runtime/home-promo.js', 'utf8')

// ---------- Loading skeletons (Release 01 #713) ----------
// PDP and Listing stay invisible until their first render is done (no layout shift). The skeleton is an absolutely positioned overlay INSIDE the
// hidden page that reuses the real layout classes (p-wrap/p-grid/p-left/p-commerce, pl-layout/pl-filter/pl-grid/pl-cell), so its geometry is the page's own
// and it takes no space: removing it at data-ready cannot shift anything. Without the script it disappears at the same 3 s fallback that reveals the page.
const SKELETON_CSS = '#pdp,#pl{position:relative}.dpg-skel{position:absolute;inset:0;z-index:2;visibility:visible;overflow:hidden;pointer-events:none;background:var(--dpg-semantic-color-surface-canvas,#fff);animation:dpg-skel-off 0s linear 3s forwards}@keyframes dpg-skel-off{to{visibility:hidden}}[data-ready]>.dpg-skel{display:none}'
  + '.dpg-sk{display:block;max-width:100%;border-radius:8px;background:linear-gradient(90deg,#eceff0 25%,#f6f7f8 37%,#eceff0 63%);background-size:400% 100%;animation:dpg-shimmer 1.4s ease infinite}@keyframes dpg-shimmer{0%{background-position:100% 0}100%{background-position:0 0}}@media (prefers-reduced-motion:reduce){.dpg-sk{animation:none}}'
  + '.dpg-skel .p-hero{border-color:transparent;background:none}.dpg-skel .p-product-identity>*+*,.dpg-skel .p-commerce>*+*{margin-top:14px}.dpg-skel .p-product-identity{order:0}.dpg-skel .p-gallery{order:1}@media (max-width:767px){.dpg-skel .p-gallery{order:0}.dpg-skel .p-product-identity{order:1}}'
  // Listing: the sidebar / drawer / sheet switch is made by the runtime from the container width (>=820 / >=540); mirrored here with a container query on the same #pl frame (selectors carry #pl to outrank the card stylesheet's `#pl .pl-*` rules).
  + '#pl .dpg-skel .pl-cell{flex-direction:column;gap:10px;padding:12px;box-sizing:border-box}#pl .dpg-skel .pl-filter{display:none}#pl .dpg-skel .pl-layout{grid-template-columns:minmax(0,1fr)}#pl .dpg-skel .pl-grid{grid-template-columns:repeat(2,minmax(0,1fr))}@container header (min-width:540px){#pl .dpg-skel .pl-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}@container header (min-width:820px){#pl .dpg-skel .pl-layout{grid-template-columns:clamp(240px,28%,340px) minmax(0,1fr)}#pl .dpg-skel .pl-filter{display:block}#pl .dpg-skel .pl-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}'
const sk = (w, h) => `<span class="dpg-sk" style="width:${w};height:${h}"></span>`
const PDP_SKELETON = `<div class="dpg-skel" aria-hidden="true"><div class="p-wrap"><div class="p-crumb">${sk('240px', '14px')}</div><div class="p-grid"><section class="p-left"><div class="p-product-identity">${sk('86%', '34px')}${sk('64%', '34px')}${sk('52%', '20px')}${sk('38%', '16px')}</div><div class="p-gallery"><div class="p-hero dpg-sk"></div></div></section><section class="p-commerce">${sk('44%', '38px')}${sk('100%', '58px')}${sk('100%', '58px')}${sk('100%', '80px')}${sk('100%', '52px')}${sk('100%', '52px')}${sk('72%', '16px')}</section></div></div></div>`
const LISTING_SKELETON = `<div class="dpg-skel" aria-hidden="true">${sk('100%', 'clamp(72px,9vw,124px)')}<div class="pl-layout" style="margin-top:16px"><aside class="pl-filter">${sk('60%', '22px')}${sk('100%', '120px')}${sk('100%', '120px')}${sk('100%', '120px')}</aside><section><div class="pl-toolbar">${sk('120px', '40px')}${sk('160px', '40px')}</div><div class="pl-grid">${Array.from({ length: 10 }, () => `<div class="pl-cell"><span class="dpg-sk" style="width:100%;aspect-ratio:1"></span>${sk('85%', '14px')}${sk('90%', '14px')}${sk('60%', '14px')}${sk('40%', '18px')}${sk('100%', '40px')}</div>`).join('')}</div></section></div></div>`

// ---------- Listing (and shared shell for notice pages) ----------
const LISTING_CSS = `
.pl-pager{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;align-items:center;margin:32px 0 8px}
.pl-pager[hidden]{display:none}
.pl-pager-btn{min-width:44px;min-height:44px;padding:0 12px}
.pl-pager-btn[aria-current=page]{background:var(--dpg-ink,#1b1f23);color:#fff;border-color:transparent}
.pl-pager-btn:disabled{opacity:.4;cursor:not-allowed}
.pl-pager-gap{padding:0 4px}
/* CLS: hide until the initial render is done (data-ready), keep the footer below the fold meanwhile; fallback reveal after 3 s */
#pl:not([data-ready]){visibility:hidden;animation:dpg-reveal 0s linear 3s forwards}@keyframes dpg-reveal{to{visibility:visible}}.pl-layout{min-height:100vh}
`
// Verified assisted-sales channels (hotline / sales / Zalo) replace the prototype intake form and every inactive commerce CTA.
const PHONE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.5 3a2 2 0 0 1-.6 2.1L7.7 10a16 16 0 0 0 6.3 6.3l1.2-1.3a2 2 0 0 1 2.1-.6l3 .5a2 2 0 0 1 1.7 2Z"/></svg>'
const CHAT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>'
const PIN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>'
function applyContact(html) {
  const c = CONTACT
  html = html.replace(/<a class="cta"( id="hp-header-consult")?( data-dpg-consult)? href="#cf-intake" aria-label="Liên hệ tư vấn"( aria-controls="cf-intake")?>/g,
    `<a class="cta"$1$2 href="tel:${c.hotline.tel}" aria-label="Gọi tư vấn ${c.hotline.label}">`)
  html = html.replace(/\$\('hp-header-consult'\)\.addEventListener\('click',e=>\{e\.preventDefault\(\);const intake=\$\('cf-intake'\);intake\.open=true;phone\.focus\(\{preventScroll:true\}\);intake\.scrollIntoView\(\{block:'center',behavior:'auto'\}\)\}\);?/, '')
  html = html.replace(/<ul class="cf-contact-list">[\s\S]*?<\/ul><p class="cf-note">[^<]*<\/p>/,
    `<ul class="cf-contact-list"><li>${PHONE_SVG}<span>${c.hotline.name}: <a href="tel:${c.hotline.tel}">${c.hotline.label}</a></span></li><li>${PHONE_SVG}<span>${c.sales.name}: <a href="tel:${c.sales.tel}">${c.sales.label}</a></span></li><li>${CHAT_SVG}<span>Zalo: <a href="${c.zalo}" rel="noopener noreferrer" target="_blank">${c.sales.label}</a></span></li><li>${PIN_SVG}<span>Showroom: ${c.address}</span></li></ul>`)
  html = html.replace(/<div class="cf-intake-panel">([\s\S]*?)<\/div><\/details>/,
    (_, old) => `<div class="cf-intake-panel"><div class="dpg-contact-actions"><a class="hp-cta" href="tel:${c.hotline.tel}">Gọi ${c.hotline.label}</a><a class="hp-cta" href="${c.zalo}" rel="noopener noreferrer" target="_blank">Nhắn Zalo ${c.sales.label}</a></div><div hidden>${old.replace('Bản thử nghiệm: không gửi hoặc lưu số điện thoại.', '')}</div></div></details>`)
  html = html.split('<span>Môi trường xem thử · Chưa mở giao dịch</span>').join(`<span>${c.company} · MSDN ${c.taxId}</span>`)
  html = html.replace(/<p class="hp-note[^"]*">(?:Dữ liệu catalogue TEST|Ảnh thương hiệu tham chiếu|Chưa công bố điều khoản|Sản phẩm và giá lấy từ catalogue TEST)[^<]*<\/p>/g, '')
  html = html.replace(/<span class="cf-pending">Hướng dẫn mua hàng<small>[^<]*<\/small><\/span>/, '<a class="cf-link" href="/gio-hang">Hướng dẫn mua hàng</a>')
  html = html.replace(/<span class="cf-pending">Bảo mật thông tin<small>[^<]*<\/small><\/span>/, '<a class="cf-link" href="/chinh-sach-bao-mat">Bảo mật thông tin</a>')
  html = html.replace(/<span class="cf-pending">Điều khoản sử dụng<small>[^<]*<\/small><\/span>/, '<a class="cf-link" href="/dieu-kien-giao-dich">Điều kiện giao dịch</a><a class="cf-link" href="/van-chuyen-giao-nhan">Vận chuyển &amp; giao nhận</a><a class="cf-link" href="/thong-tin-gia">Thông tin về giá</a><a class="cf-link" href="/thong-tin-hang-hoa">Hàng hóa, dịch vụ</a><a class="cf-link" href="/dieu-kien-kinh-doanh">Kinh doanh có điều kiện</a>')
  html = html.replace('</head>', '<style>.dpg-contact-actions{display:flex;flex-wrap:wrap;gap:12px;align-items:center}.dpg-contact-actions .hp-cta{text-decoration:none}.cf-contact-list a{color:inherit;text-decoration:underline;text-underline-offset:3px}</style></head>')
  return html
}
function neutralizeDesignLab(html) {
  // Design Lab review footer ("Hiện lại thông báo" + Design Lab link) is removed entirely: no stray button, no empty band under the closing footer.
  html = must(html, /<footer class="foot">[\s\S]*?<\/footer>/, '', html.includes('<footer class="foot">') ? 1 : 0, 'design lab review footer')
  html = html.split('<span>Design Lab · Không giao dịch thực tế</span>').join('<span>Môi trường xem thử · Chưa mở giao dịch</span>')
  html = applyContact(html)
  html = applyClosingR03(html)
  html = applyCampaignHeader(html)
  return html
}
// Contact & Footer v1.0 (Owner-approved R03.3): replaces the legacy closing once, on every Public page (never Admin).
const R03 = closingR03(CONTACT)
function applyClosingR03(html) {
  html = must(html, /<section id="hp-closing"[\s\S]*?<\/footer><\/div><\/section>/, () => R03.html, 1, 'legacy closing section')
  html = must(html, /<dialog class="hp-dialog[^"]*" id="hp-policy-dialog"[\s\S]*?<\/dialog>/, '', 1, 'legacy policy dialog')
  // Home inline runtime drove the removed preview contact form and policy dialog.
  const homeRuntime = /\n const dialog=\$\('hp-policy-dialog'\);[\s\S]*?phone\.addEventListener\('input',\(\)=>phone\.removeAttribute\('aria-invalid'\)\);/
  html = must(html, homeRuntime, '', homeRuntime.test(html) ? 1 : 0, 'home closing runtime')
  return must(html, '</head>', R03.style + '</head>', 1, 'r03 style')
}
function splitInlineScripts(html) {
  const out = []
  html = html.replace(/<script>([\s\S]*?)<\/script>/g, (m, body) => { out.push(body); return `<!--DPG:INLINE:${out.length - 1}-->` })
  return { html, out }
}
function buildListingBase(slug) {
  let html = readDesign(P + slug + '/index.html')
  const { html: h, out } = splitInlineScripts(html)
  if (out.length !== 3) throw new Error('listing inline scripts: expected 3, found ' + out.length)
  html = h
  // #1 header runtime (older inline copy) -> shared patched header.js; #3 group rail is part of header.js.
  html = must(html, '<!--DPG:INLINE:0-->', '<script src="/d/patterns/commerce-shared/header.js"></script>', 1, 'inline header')
  html = must(html, '<!--DPG:INLINE:2-->', '', 1, 'inline rail')
  html = rewriteHtmlRefs(html, slug)
  html = swapScripts(html)
  html = retitle(html, 'Đông Phú Gia')
  html = must(html, /<details class="lh-lab" id="lh-lab">[\s\S]*?<\/details>/, '', 1, 'design lab uat panel')
  html = neutralizeDesignLab(html)
  html = must(html, '</head>', `<style>${LISTING_CSS}${SKELETON_CSS}</style></head>`, 1, 'listing css')
  html = must(html, '<div class="frame" id="pl">', `<div class="frame" id="pl">${LISTING_SKELETON}`, 1, 'listing skeleton')
  return html
}
function buildListing() {
  let html = buildListingBase('unified-listing-uh02-r02')
  html = must(html, '<!--DPG:INLINE:1-->', '<!--DPG:DATA--><script src="/a/listing-runtime.js"></script>', 1, 'listing adapter')
  html = rewriteJsPaths(html)
  return html
}
adapted['/a/listing-runtime.js'] = readFileSync(root + 'scripts/runtime/listing-runtime.js', 'utf8')

// ---------- Editorial pages: Brand, Articles, Article detail, Notice ----------
function editorialBase(slug) {
  let html = readDesign(P + slug + '/index.html')
  html = rewriteHtmlRefs(html, slug)
  html = swapScripts(html)
  html = must(html, '/d/patterns/discovery-editorial/discovery-v1.js', '/a/discovery.js', 1, 'discovery script')
  html = html.replace(/<title>[^<]*<\/title>/, '<title>Đông Phú Gia</title>')
  html = neutralizeDesignLab(html)
  return rewriteJsPaths(html)
}
function buildDiscoveryJs() {
  let js = readDesign(P + 'discovery-editorial/discovery-v1.js')
  js = must(js, "const brand=q.get('brand');", "const brand=((location.pathname.match(/^\\/thuong-hieu\\/([A-Za-z]+)/)||[])[1]||'').toUpperCase();", 1, 'brand from path')
  js = must(js, "u.searchParams.set('gn-brand',brand)", "u.searchParams.set('brand',brand)", 1, 'group brand param')
  js = must(js, "document.getElementById('ed-group-description').textContent='Xem catalogue '+brand+' theo từng nhóm; các nhóm chưa có sản phẩm phù hợp sẽ hiển thị trạng thái trống tại Listing.';document.title=brand+' · Brand Page R0.1 · Đông Phú Gia Design Lab'", "document.getElementById('ed-group-description').textContent='Xem catalogue '+brand+' theo từng nhóm; các nhóm chưa có sản phẩm phù hợp sẽ hiển thị trạng thái trống tại danh mục.';document.title=brand+' — Đông Phú Gia'", 1, 'brand copy')
  return js
}
adapted['/a/discovery.js'] = buildDiscoveryJs()

function buildBrand() {
  let html = editorialBase('brand')
  html = html.replace(/<span class="ed-wordmark">/g, '<span class="ed-wordmark">')
  return html
}
// ---------- Articles v1.0 (Owner-accepted 2026-12-07): Listing R0.7 + Detail R1.2 + FAQ accordion ----------
// Markup, CSS and the listing filter/pagination script come from the pinned canonical page; only the data slots are replaced.
const AR_FALLBACK_JS = "root.querySelectorAll('img[data-fallback]').forEach(img=>{const fallback=()=>{if(img.dataset.fallback){img.src=img.dataset.fallback;delete img.dataset.fallback}};img.addEventListener('error',fallback,{once:true});if(img.complete&&img.naturalWidth===0)fallback()})"
const AR_LISTING_SELECT = "const slug=new URLSearchParams(location.search).get('article');const selected=[...root.querySelectorAll('[data-detail]')].find(x=>x.dataset.detail===slug);if(selected){index.hidden=true;selected.hidden=false;document.title=selected.querySelector('h1').textContent+' · Đông Phú Gia'}"
// Additions to the approved Detail CSS: an article without any H2 has no table of contents, so the prose column is centred alone;
// and the real published bodies use elements the accepted fixture does not exercise (bare images, ordered lists, H4, rules, links, tables): minimal, token-based rules scoped to .ad-prose.
const AR_EXTRA_CSS = [
  '.ad-v1 .ad-reading.ad-no-toc{grid-template-columns:minmax(0,740px)}',
  '.ad-v1 .ad-prose>img{display:block;max-width:100%;height:auto;margin:clamp(24px,3vw,40px) auto;border-radius:4px}',
  '.ad-v1 .ad-prose ol{padding-left:1.4em;margin:0 0 1.25em}',
  '.ad-v1 .ad-prose li>p{margin:0}',
  '#commerce-root .ad-v1 .ad-prose h4{font:700 clamp(18px,1.7vw,22px)/1.35 Lato,sans-serif;color:var(--ad-ink);margin:1.25em 0 .5em}',
  '.ad-v1 .ad-prose hr{border:0;border-top:1px solid var(--dpg-semantic-color-border-decorative);margin:2em 0}',
  '.ad-v1 .ad-prose a{color:var(--ad-link);text-decoration:underline;text-underline-offset:3px}',
  '.ad-v1 .ad-prose blockquote{margin:0 0 1.25em;padding-left:16px;border-left:2px solid var(--dpg-semantic-color-border-decorative);color:var(--ad-muted)}',
  '.ad-v1 .ad-prose table{display:block;max-width:100%;overflow-x:auto;border-collapse:collapse;margin:0 0 1.25em}',
  '.ad-v1 .ad-prose th,.ad-v1 .ad-prose td{border:1px solid var(--dpg-semantic-color-border-decorative);padding:8px 12px;text-align:left}',
].join('')
function articlesBase() {
  let html = readDesign(P + 'articles/index.html')
  html = rewriteHtmlRefs(html, 'articles')
  html = swapScripts(html)
  html = retitle(html, 'Bài viết — Đông Phú Gia')
  html = neutralizeDesignLab(html)
  html = must(html, '</head>', `<style>${AR_EXTRA_CSS}</style></head>`, 1, 'articles extra css')
  return rewriteJsPaths(html)
}
function buildArticles() {
  let html = articlesBase()
  html = must(html, /<section class="ar-editorial-top"[\s\S]*?<\/section><\/section>(?=<section class="ar-list")/, '<!--DPG:AR-TOP-->', 1, 'articles top')
  html = must(html, '<span id="ar-count" role="status">10 bài viết</span>', '<span id="ar-count" role="status"><!--DPG:AR-COUNT--></span>', 1, 'articles count')
  html = must(html, /(<div class="ar-tabs"[^>]*>)[\s\S]*?(<\/div><\/div><div class="ar-grid" id="ar-grid">)/, '$1<!--DPG:AR-TABS-->$2', 1, 'articles tabs')
  html = must(html, /(<div class="ar-grid" id="ar-grid">)[\s\S]*?(<\/div><p id="ar-empty")/, '$1<!--DPG:AR-GRID-->$2', 1, 'articles grid')
  html = must(html, /<article class="ar-detail[\s\S]*<\/article>(?=<\/div><\/div><aside id="cx-rail")/, '', 1, 'articles fixture details')
  html = must(html, AR_LISTING_SELECT, '', 1, 'articles fixture selection')
  return html
}
function buildArticleDetail() {
  let html = articlesBase()
  html = must(html, /<div id="ar-index">[\s\S]*<\/article>(?=<\/div><\/div><aside id="cx-rail")/, '<!--DPG:AR-DETAIL-->', 1, 'article detail slot')
  html = must(html, /<script>\(\(\)=>\{const root=document\.querySelector\('\.ar-root'\)[\s\S]*?<\/script>/, `<script>(()=>{const root=document.querySelector('.ar-root');${AR_FALLBACK_JS}})();</script>`, 1, 'article detail script')
  return html
}
/** Generic content shell (notices, policy pages, product-code choices): approved Articles chrome and editorial classes, no fixture content. */
function buildNotice() {
  let html = articlesBase()
  html = must(html, /<div id="commerce-root" class="ed-root ar-root">[\s\S]*?<\/div><\/div>(?=<aside id="cx-rail")/, '<div id="commerce-root" class="ed-root"><div class="ed-wrap"><nav class="ed-crumb" aria-label="Đường dẫn"><a href="/">Trang chủ</a><span id="ed-article-crumb"><!--DPG:CRUMB--></span></nav><div id="ed-article-details"><!--DPG:ARTICLE--></div></div></div>', 1, 'notice shell')
  html = must(html, /<script>\(\(\)=>\{const root=document\.querySelector\('\.ar-root'\)[\s\S]*?<\/script>/, '', 1, 'notice script')
  return html
}

function buildPdp() {
  let html = readDesign(P + 'product-detail/index.html')
  const { html: h, out } = splitInlineScripts(html)
  if (out.length !== 3) throw new Error('pdp inline scripts: expected 3, found ' + out.length)
  html = h
  html = must(html, '<!--DPG:INLINE:0-->', '<script src="/d/patterns/commerce-shared/header.js"></script>', 1, 'pdp inline header')
  html = must(html, '<!--DPG:INLINE:1-->', '', 1, 'pdp inline rail')
  html = must(html, '<!--DPG:INLINE:2-->', '<script src="/a/product-card.js"></script><!--DPG:DATA--><script src="/a/pdp-runtime.js"></script>', 1, 'pdp adapter')
  html = rewriteHtmlRefs(html, 'product-detail')
  html = swapScripts(html)
  html = retitle(html, 'Đông Phú Gia')
  html = must(html, /<div class="p-review">[\s\S]*?<\/details><\/div><\/div>/, '', 1, 'design lab review panel')
  html = must(html, 'Demo · Mã UAT và mẫu màu chỉ minh họa, không xác nhận biến thể hãng.', 'Các mã cùng dòng sản phẩm trong catalogue; giá và ảnh theo từng mã.', 1, 'variant note')
  html = neutralizeDesignLab(html)
  // Held commerce (P06-C): disabled actions must read as unavailable in the main box and the Floating Bar.
  // Related cards: the shared Product Card CSS is scoped to #pl (Listing); the PDP design styles its own
  // related cards but had no voucher badge. Mirror the approved .pl-voucher and .pl-price wrap/gap rules (product-card-v1.css) for #pdp-related.
  html = must(html, '</head>', '<style>#pdp-related .pl-voucher{width:fit-content;max-width:100%;display:inline-flex;align-items:center;gap:4px;align-self:start;min-height:26px;box-sizing:border-box;border:1px solid #86C8D2;background:linear-gradient(115deg,#F5FCFD 0%,#D9F1F5 48%,#E9F8FA 100%);color:#08596D;font:600 11px/16px Lato,system-ui,sans-serif;padding:4px 6px;border-radius:5px;overflow-wrap:anywhere}#pdp-related .pl-voucher svg{flex:none;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1;stroke-linecap:round;stroke-linejoin:round}#pdp-related .pl-price{display:flex;flex-wrap:wrap;align-items:baseline;align-content:start;gap:2px 6px;min-width:0;max-width:100%}#pdp-related .pl-price strong,#pdp-related .pl-price del{min-width:0;max-width:100%;overflow-wrap:anywhere}#pdp-related .pl-price del{font-size:11px;line-height:15px}</style></head>', 1, 'pdp voucher css')
  // LCP: the primary image is part of the initial HTML (src + high priority + preload), not created by the runtime. Same referrer policy as the runtime so the preload is reused.
  html = must(html, '<img id="pdp-image" alt="">', '<img id="pdp-image" alt="" referrerpolicy="no-referrer"<!--DPG:HERO-->>', 1, 'pdp hero image')
  html = must(html, '</head>', '<!--DPG:HEAD--></head>', 1, 'pdp head marker')
  html = must(html, '</head>', '<style>#pdp:not([data-ready]){visibility:hidden;animation:dpg-reveal 0s linear 3s forwards}@keyframes dpg-reveal{to{visibility:visible}}#pdp{min-height:100vh}' + SKELETON_CSS + '</style></head>', 1, 'pdp cls reveal')
  html = must(html, '<div id="pdp">', '<div id="pdp">' + PDP_SKELETON, 1, 'pdp skeleton')
  html = must(html, '</head>', '<style>#pdp-doc-list a.p-doc{text-decoration:none;color:inherit;max-width:740px}#pdp-doc-list a.p-doc:hover,#pdp-doc-list a.p-doc:focus-visible{border-color:#245fad}#pdp-doc-list .p-doc b{font-weight:600}#pdp-doc-list .p-doc small{color:#5b6877;display:block;font-weight:400;word-break:break-all}</style></head>', 1, 'pdp documents list css')
  html = must(html, '</head>', '<style>#pdp-actions a.cta,#pdp-actions a.p-secondary,#pdp-bar a.cta,#pdp-bar a.p-secondary{display:inline-flex;align-items:center;justify-content:center;text-align:center;text-decoration:none;min-height:48px;padding:8px 14px;border-radius:10px;font-weight:700}#pdp-bar a.p-secondary{background:#fff;color:#245fad;border:1px solid #aebfd1}</style></head>', 1, 'pdp held css')
  return rewriteJsPaths(html)
}
adapted['/a/pdp-runtime.js'] = readFileSync(root + 'scripts/runtime/pdp-runtime.js', 'utf8')

export const templates = { home: buildHome(), listing: buildListing(), brand: buildBrand(), articles: buildArticles(), article: buildArticleDetail(), notice: buildNotice(), pdp: buildPdp(), campaign: campaignLanding() }

// Brand icon (the production site's own /images/logo-icon.svg) declared on every page, so browsers never probe /favicon.ico or /apple-touch-icon.
for (const k of Object.keys(templates)) templates[k] = must(templates[k], '</head>', '<link rel="icon" href="/images/logo-icon.svg" type="image/svg+xml"></head>', 1, 'favicon ' + k)
// #696 M3: WOFF2 subsets first for the approved faces (inline @font-face in templates and adapted scripts).
for (const k of Object.keys(templates)) templates[k] = woff2First(templates[k])
for (const k of Object.keys(adapted)) adapted[k] = woff2First(adapted[k])

// ---------- emit ----------
let out = '// AUTO-GENERATED by scripts/build-pages.mjs - do not edit\n'
out += `export const TEMPLATES: Record<string, string> = ${JSON.stringify(templates)}\n`
out += `export const ADAPTED: Record<string, string> = ${JSON.stringify(adapted)}\n`
mkdirSync(root + 'src/generated', { recursive: true })
writeFileSync(root + 'src/generated/pages.ts', out)
for (const [k, v] of Object.entries(templates)) {
  const left = [...v.matchAll(/(?:href|src)="(\.\.?\/[^"]*)"/g)].map(m => m[1])
  if (left.length) console.warn(`WARN ${k}: unresolved relative refs`, [...new Set(left)].slice(0, 8))
}
console.log('pages:', Object.keys(templates).join(','), 'adapted:', Object.keys(adapted).length)
