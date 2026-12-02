// Project CA (#618): the media policy of option C (docs/project-ca/MEDIA_PDF_AUDIT.md) as small pure functions, shared by the importer and the handoff builder.
// Manufacturer media per Card and per finish option; DPG images stay as gated exceptions; nothing is ever deleted (excluded rows are kept with a reason).

/** An image that says "no image available" is kept as evidence but is never a product photo. */
export const NO_IMAGE = /(no-image|dang-cap-nhat|placeholder|productholder)/i
/** A URL used by this many distinct products is shared non-product content (e.g. the colour-chart banner on 511 DPG rows). */
export const SHARED_MIN = 20
export const DPG_CDN = 'https://dpg-products.b-cdn.net/'

/** DPG product_images export: '~' abbreviates the DPG CDN base. */
export const expandDpgImage = (rel) => (String(rel).startsWith('~') ? DPG_CDN + String(rel).slice(1) : String(rel))

/** Class of a DPG image by its file name convention (observed in the audit): primary -avt, technical -bvkt/ban-ve, showroom -htt-N. */
export function dpgImageClass(url) {
  const n = String(url).toLowerCase()
  if (NO_IMAGE.test(n)) return 'placeholder'
  if (/-bvkt\b|ban-ve|bvkt/.test(n)) return 'technical'
  if (/-avt\b/.test(n)) return 'primary'
  if (/-htt-\d+/.test(n)) return 'showroom_photo'
  return 'other'
}

/** Role, status and reason for a manufacturer image row. */
export function manufacturerTraits(url, role = 'photo') {
  return NO_IMAGE.test(url) ? { role: 'placeholder', status: 'excluded', selection_reason: 'placeholder_url' } : { role, status: 'candidate', selection_reason: null }
}

/** Role, status and reason for a DPG image row; `sharedBy` = number of distinct DPG products that use the same URL. */
export function dpgTraits(url, sharedBy = 1, sharedMin = SHARED_MIN) {
  const cls = dpgImageClass(url)
  if (cls === 'placeholder') return { role: 'placeholder', status: 'excluded', selection_reason: 'placeholder_url' }
  if (sharedBy >= sharedMin) return { role: 'description', status: 'excluded', selection_reason: 'shared_banner' }
  if (cls === 'showroom_photo') return { role: 'description', status: 'excluded', selection_reason: 'showroom_hold_for_review' } // may show price tags
  if (cls === 'technical') return { role: 'technical', status: 'candidate', selection_reason: null }
  return { role: 'photo', status: 'candidate', selection_reason: null }
}

/**
 * Pick the image of one exact sku (pure; `own` = media rows of the sku, `card` = Card-level media rows, both not excluded and photo/option roles).
 *  1. the manufacturer's own option image; 2. the manufacturer Card photo for an item without finish options;
 *  3. for a finish option without its own image: the Card photo, selected but flagged not finish-exact;
 *  4. a DPG photo only when the manufacturer has none (gated exception) and never as an option photo (DPG's Card photo is a multi-finish composite).
 * Returns { row, reason } or null (no safe image).
 */
export function pickImage({ isOption }, own, card) {
  const byId = (a, b) => a.id - b.id
  const mfrOwn = own.filter((m) => m.source === 'manufacturer_site' && m.role === 'option').sort(byId)[0] // a flagged copy of the Card photo has role 'photo'
  if (mfrOwn) return { row: mfrOwn, reason: 'manufacturer_option_image' }
  const mfrCard = card.filter((m) => m.source === 'manufacturer_site').sort(byId)[0]
  if (mfrCard) return { row: mfrCard, reason: isOption ? 'not_exact_card_photo_for_option' : 'manufacturer_card_photo', copy: isOption }
  if (isOption) return null
  const dpg = own.filter((m) => m.source === 'dpg_cdn' && m.role === 'photo').sort(byId)[0]
  return dpg ? { row: dpg, reason: 'dpg_exception_missing_manufacturer_image' } : null
}
