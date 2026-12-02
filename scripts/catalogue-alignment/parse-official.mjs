// Project CA (#618): parse one official manufacturer product page into a raw evidence record.
// The record keeps the manufacturer's own strings exactly (codes, punctuation, names, labels). It does not infer a
// model family, series, configuration or variant from code syntax; those fields are filled only when the page itself
// states them (e.g. a finish selector that lists exact codes).
import { decodeEntities, parseVnd, pick, tableRows, text } from './html.mjs'

export const PARSER_VERSION = 'ca-official-parser/2'

function section(html, startRe, endRe) {
  const s = startRe.exec(html)
  if (!s) return ''
  const rest = html.slice(s.index)
  const e = endRe.exec(rest.slice(s[0].length))
  return e ? rest.slice(0, s[0].length + e.index) : rest.slice(0, 20000)
}

/** "Label: value" lines from a block of <p>/<br> text. Unlabelled lines are kept under "_". */
function labelledLines(fragment) {
  const out = []
  for (const line of text(fragment).split('\n')) {
    const l = line.replace(/^[•·\s]+/, '').trim()
    if (!l) continue
    const m = /^([^:]{1,60}):\s*(.*)$/.exec(l)
    out.push(m ? [m[1].trim(), m[2].trim()] : ['_', l])
  }
  return out
}

/** TOTO Vietnam (vn.toto.com) product page. */
export function parseTotoProduct(html, url) {
  const title = pick(html, /<h1[^>]*class="view__title"[^>]*>([\s\S]*?)<\/h1>/i)
  const description = pick(html, /<div class="view__desc">([\s\S]*?)<\/div>/i)
  const productCode = pick(html, /<span[^>]*id="product_sku"[^>]*>([\s\S]*?)<\/span>/i)
  const size = pick(html, /Kích cỡ:<\/span>\s*<span[^>]*>([\s\S]*?)<\/span>/i)
  const saleBlock = /<div[^>]*id="price-sale"[^>]*>([\s\S]*?)<\/div>/i.exec(html)
  const regularBlock = /<div[^>]*id="price-regular"[^>]*>([\s\S]*?)<\/div>/i.exec(html)
  const saleHidden = saleBlock ? /\bd-none\b/.test(saleBlock[0].slice(0, saleBlock[0].indexOf('>'))) : true
  const regular = regularBlock ? /<span[^>]*class="[^"]*(?:price_load|view__info-price|regular_price)[^"]*"[^>]*>([\s\S]*?)<\/span>/i.exec(regularBlock[1]) : null
  const priceNote = regularBlock ? pick(regularBlock[1], /<span[^>]*class="view__info-note-title"[^>]*>([\s\S]*?)<\/span>/i) : null
  const flags = [...html.matchAll(/<span class="type-item">([\s\S]*?)<\/span>/gi)].map((m) => text(m[1])).filter(Boolean)
  const finishes = [...html.matchAll(/<a[^>]*class=['"]item-link[^'"]*['"]([^>]*)>([\s\S]*?)<\/a>/gi)].map((m) => {
    const attr = (k) => { const a = new RegExp(`data-${k}="([^"]*)"`).exec(m[1]); return a ? decodeEntities(a[1]) : null }
    return {
      site_product_id: attr('product_id'),
      code: attr('code'),
      label: pick(m[2], /<span>([\s\S]*?)<\/span>/i),
      list_price_vnd: parseVnd(attr('price')),
      promo_price_vnd: parseVnd(attr('sale')),
      promo_start: attr('sale_start') || null,
      promo_end: attr('sale_end') || null,
    }
  }).filter((f) => f.code)
  const techBlock = section(html, /<div class="title-section">Kỹ thuật<\/div>/i, /<div class="title-section">/i)
  const featureBlock = section(html, /<div class="title-section">Tính năng<\/div>/i, /<div class="title-section">/i)
  const documents = [...section(html, /<div class="title-section">Tải xuống PDF<\/div>/i, /<section|<div class="title-section">/i)
    .matchAll(/<a href="([^"]+)"[^>]*aria-label="Download\s+file\s+([^"]*)"/gi)].map((m) => ({ label: decodeEntities(m[2]), url: decodeEntities(m[1]) }))
  const similarBlock = section(html, /SẢN PHẨM TƯƠNG TỰ/i, /<footer|Product Comparison/i)
  const similar = [...new Set([...similarBlock.matchAll(/<div class="name">\s*<a[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => text(m[1])))]
  const technologies = [...new Set([...section(html, /<div class="title-special">Công nghệ<\/div>/i, /<\/section>/i)
    .matchAll(/aria-label="Link ([^"]+)"/gi)].map((m) => decodeEntities(m[1])))]
  const imgBlock = section(html, /<div class="view-slider">/i, /<div class="view-slider-nav">|<\/section>/i)
  const images = [...new Set([...imgBlock.matchAll(/<img[^>]*\ssrc="([^"]+)"/gi)].map((m) => decodeEntities(m[1])))]
  const descBlock = section(html, /<div class="title-section">Mô tả sản phẩm<\/div>/i, /<div class="detail__feature">|<div class="title-section">/i)
  const descText = text(descBlock.replace(/<div class="title-section">Mô tả sản phẩm<\/div>/i, '')).replace(/^Xem Thêm\s*/i, '')
  for (const f of finishes) {
    const m = new RegExp(`data-code="${f.code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*data-image-url="([^"]+)"`).exec(html)
    f.image = m ? decodeEntities(m[1]) : null
  }
  return {
    brand: 'TOTO', market: 'VN', source: 'vn.toto.com', url,
    images,
    description_chars: /^Chưa có mô tả/i.test(descText) ? 0 : descText.length,
    canonical_url: pick(html, /<link rel="canonical" href="([^"]+)"/i),
    site_product_id: (/id="product_(\d+)"/.exec(html) || [])[1] ?? null,
    page_title_code: title,
    product_code: productCode,
    name: description,
    size,
    list_price_vnd: regular ? parseVnd(text(regular[1])) : null,
    promo_price_vnd: saleBlock && !saleHidden ? parseVnd(pick(saleBlock[1], /class="[^"]*sale_price[^"]*"[^>]*>([\s\S]*?)<\/span>/i)) : null,
    price_note: priceNote,
    flags,
    finishes,
    specs: labelledLines(techBlock.replace(/<div class="title-section">Kỹ thuật<\/div>/i, '')),
    features: labelledLines(featureBlock.replace(/<div class="title-section">Tính năng<\/div>/i, '')).map(([, v]) => v),
    documents,
    technologies,
    similar_codes: similar,
    parser: PARSER_VERSION,
  }
}

/** INAX Vietnam (www.inax.com.vn) product page. */
export function parseInaxProduct(html, url) {
  const priceBlock = /<p class="product-price[^"]*">([\s\S]*?)<\/p>/i.exec(html)
  const old = priceBlock ? pick(priceBlock[1], /<span class="old-price">([\s\S]*?)<\/span>/i) : null
  const current = priceBlock ? text(priceBlock[1].replace(/<span class="old-price">[\s\S]*?<\/span>/i, '')) : null
  const specTable = section(html, /<table style="border-collapse/i, /<\/table>/i)
  const sizeTable = section(html, /<table class="size-pro">/i, /<\/table>/i)
  const crumbs = [...section(html, /<ol class="breadcrumb/i, /<\/ol>/i).matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => text(m[1]))
  const downloads = []
  for (const m of section(html, /<p class="title">Tải xuống<\/p>/i, /<div class="modal|<\/section>/i)
    .matchAll(/<p class="title-2[^"]*">([\s\S]*?)<\/p>\s*<ul class="file">([\s\S]*?)<\/ul>/gi)) {
    for (const a of m[2].matchAll(/<a href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) downloads.push({ kind: text(m[1]), label: text(a[2]), url: decodeEntities(a[1]) || null })
  }
  const slides = section(html, /<div class="product-slides"/i, /<div class="col-sm-6">|<\/section>/i)
  const images = [...new Set([...slides.matchAll(/background-image:url\('([^']+)'\)/gi)].map((m) => decodeEntities(m[1])))]
  const descText = text(section(html, /<div class="features-text">/i, /<ul class="features-bullet">|<div class="col-sm-4">/i))
  return {
    brand: 'INAX', market: 'VN', source: 'www.inax.com.vn', url,
    images,
    description_chars: descText.length,
    canonical_url: pick(html, /<link rel="canonical" href="([^"]+)"/i),
    site_section: (/\/products\/([^/]+)\//.exec(url) || [])[1] ?? null,
    breadcrumbs: crumbs,
    collection: pick(html, /<div class="product-collection[^"]*">([\s\S]*?)<\/div>/i),
    name: pick(html, /<h1 class="product-name[^"]*">([\s\S]*?)<\/h1>/i),
    product_code: pick(html, /<p class="product-sku">([\s\S]*?)<\/p>/i),
    type_label: pick(html, /<p class="product-desc">([\s\S]*?)<\/p>/i),
    colors: [...section(html, /<div class="product-color">/i, /<\/div>/i).matchAll(/alt="([^"]*)"/gi)].map((m) => decodeEntities(m[1])),
    list_price_vnd: parseVnd(old ?? current),
    promo_price_vnd: old ? parseVnd(current) : null,
    dimensions: tableRows(sizeTable),
    specs: tableRows(specTable),
    downloads,
    parser: PARSER_VERSION,
  }
}

export function parseOfficial(brand, html, url) {
  if (brand === 'toto') return parseTotoProduct(html, url)
  if (brand === 'inax') return parseInaxProduct(html, url)
  throw new Error(`unknown brand ${brand}`)
}
