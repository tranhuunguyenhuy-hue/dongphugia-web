// Project CA (#618): extract the media and documents that an OFFICIAL product page itself attaches to ONE item,
// from the cached page HTML. Container based: images that belong to site chrome (menus, banners, technology logos,
// "similar products") are never returned. Output is metadata only (URLs, roles, labels); no file is downloaded here.
import { decodeEntities, text } from '../html.mjs'

const TECHNICAL = /bản vẽ|ban-ve|drawing|\b2d\b|cad|lắp đặt|lap-dat|install|kích thước|dimension|spec|tskt|sơ đồ/i

function slice(html, startRe, endRe) {
  const s = startRe.exec(html)
  if (!s) return ''
  const rest = html.slice(s.index + s[0].length)
  const e = endRe ? endRe.exec(rest) : null
  return e ? rest.slice(0, e.index) : rest.slice(0, 40000)
}

const IMG_EXT = /\.(png|jpe?g|webp|gif)(\?|$)/i
const NOT_PRODUCT = /(flag-|logo|icon|arrow|trash|detail-(plus|close)|pdf\.jpg|productholder|shopee|facebook|zalo|ycbm|banner)/i

function imgTags(fragment) {
  const out = []
  for (const m of fragment.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0]
    const src = (/\s(?:src|data-src|data-lazy-src)="([^"]+)"/i.exec(tag) || [])[1]
    const alt = (/\salt="([^"]*)"/i.exec(tag) || [])[1]
    if (src) out.push({ url: decodeEntities(src), alt: alt ? decodeEntities(alt) : '' })
  }
  for (const m of fragment.matchAll(/background-image:\s*url\(['"]?([^'")]+)/gi)) out.push({ url: decodeEntities(m[1]), alt: '' })
  return out
}

function clean(list) {
  const seen = new Set()
  return list.filter((i) => IMG_EXT.test(i.url) && !NOT_PRODUCT.test(i.url) && !seen.has(i.url) && seen.add(i.url))
}

const role = (i) => (TECHNICAL.test(`${i.alt} ${i.url}`) ? 'technical' : 'description')

/** TOTO Vietnam page HTML -> { main, description, finishes, documents } */
export function mediaToto(html) {
  const main = clean(imgTags(slice(html, /<div class="view-slider">/i, /<div class="view-slider-nav">/i)))
  const description = clean(imgTags(slice(html, /<div class="editor-content">/i, /<div class="detail__feature">/i)))
    .map((i) => ({ ...i, role: role(i) }))
  const finishes = [...html.matchAll(/data-code="([^"]*)"[^>]*?data-image-url="([^"]+)"/gi)].map((m) => ({ code: decodeEntities(m[1]), url: decodeEntities(m[2]) })).filter((f) => IMG_EXT.test(f.url))
  const docBlock = slice(html, /<div class="title-section">Tải xuống PDF<\/div>/i, /<section|<div class="title-section">/i)
  const documents = [...docBlock.matchAll(/<a href="([^"]+)"[^>]*aria-label="Download\s+file\s+([^"]*)"/gi)].map((m) => ({ label: decodeEntities(m[2]), url: decodeEntities(m[1]) }))
  return { main, description, finishes, documents }
}

/** INAX Vietnam page HTML -> { main, gallery, description, documents } */
export function mediaInax(html) {
  const main = clean(imgTags(slice(html, /<div class="images">/i, /<div class="product-color|<\/div><\/div><\/div><div class="col-sm-6">/i)))
  const gallery = clean(imgTags(slice(html, /<div id="gallery">/i, /<div id="specs">/i)))
  const description = clean(imgTags(slice(html, /<div class="features-text">/i, /<ul class="features-bullet">|<div class="col-sm-4">/i)))
    .map((i) => ({ ...i, role: role(i) }))
  const dl = slice(html, /<p class="title">Tải xuống<\/p>/i, /<div class="modal|<\/section>/i)
  const documents = []
  for (const m of dl.matchAll(/<p class="title-2[^"]*">([\s\S]*?)<\/p>\s*<ul class="file">([\s\S]*?)<\/ul>/gi)) {
    for (const a of m[2].matchAll(/<a href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) documents.push({ kind: text(m[1]), label: text(a[2]), url: decodeEntities(a[1]) || null })
  }
  return { main, gallery, description, documents }
}

export const MAIN_URL_IS_PLACEHOLDER = /(dang-cap-nhat|productholder|no-image|placeholder)/i // image says "no image available"

/** Document type from the manufacturer's own label. */
export function docType(label) {
  const l = String(label ?? '').toLowerCase()
  if (/thông số kỹ thuật|tskt|spec/.test(l)) return 'spec_sheet'
  if (/lắp đặt|install|hdld/.test(l)) return 'installation'
  if (/hướng dẫn sử dụng|hdsd|user|instruction/.test(l)) return 'user_manual'
  if (/bản vẽ 3d|3d/.test(l)) return 'cad_3d'
  if (/bản vẽ 2d|cad|2d|dwg/.test(l)) return 'cad_2d'
  if (/nguồn gốc|xuất xứ|origin/.test(l)) return 'origin_data'
  return 'other'
}
