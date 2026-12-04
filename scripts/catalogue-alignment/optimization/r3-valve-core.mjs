import { validateItem } from '../target/m2-ingest.mjs'

const text = (value) => String(value ?? '').normalize('NFC').trim()
const coreName = (value) => /^lõi van(?=\s|$)/iu.test(text(value)) &&
  !/(?:điện từ|điện tử|xả bồn cầu|xả két|cảm biến)/iu.test(text(value))

// R3 starts with one unambiguous cohort. Confirm the legacy subtype separately
// from the title, retain the original exact SKU and leave status to P0-A.
export function valveCoreTypeFill(candidate) {
  if (candidate.lifecycle !== 'current' || candidate.type48 !== null || candidate.kind !== 'item'
      || candidate.sku_count !== 1 || candidate.exact_identity !== true
      || candidate.identity_conflict !== false || candidate.current_commerce_verified !== true
      || !['TOTO', 'INAX'].includes(candidate.brand) || candidate.market !== 'VN'
      || candidate.legacy_subtype !== 'linh-kien-sen' || !coreName(candidate.title)
      || !coreName(candidate.legacy_title)) return null
  const item = {
    brand: candidate.brand, market: candidate.market,
    product: {
      product_key: candidate.product_key, type48: 'T10.12', expected_type48: null,
      kind: 'part', expected_kind: 'item',
    },
  }
  return validateItem(item).length ? null : item
}
