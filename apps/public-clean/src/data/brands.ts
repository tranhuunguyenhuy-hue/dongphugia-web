// R04 #783: brand categories (/thuong-hieu/<BRAND> and /thuong-hieu/<BRAND>/<type>). Membership comes from the catalogue (indexable Products per brand and type);
// only two things are fixed here: the URL slug of each category type and the brands whose brand-page DESIGN exists (discovery.js).
import { GROUPS, TYPE_BY_ID, GROUP_BY_ID } from './taxonomy'

/** Brands that have the brand-page design. Whether a brand really gets pages is decided by the data (BRAND_MIN_PRODUCTS). */
export const BRAND_PAGE_BRANDS = ['TOTO', 'INAX']
/** A brand x type page needs at least this many indexable Products of that brand in the type: no empty or thin pages. */
export const BRAND_MIN_PRODUCTS = 10
/** URL slug per category type (group or sub-type). Types without a slug never get a brand page. */
export const TYPE_SLUG: Record<string, string> = {
  T01: 'bon-cau', T02: 'nap-bon-cau', T03: 'lavabo', T04: 'voi-sen', T05: 'bon-tam', T06: 'bon-tieu-bidet', T07: 'guong-tu-guong', T08: 'phu-kien-phong-tam',
  T09: 'may-say-tay', T10: 'phu-tung-lap-dat', 'T04.01': 'voi-lavabo', 'T04.02': 'bo-sen-tam',
}
export const SLUG_TO_TYPE = new Map(Object.entries(TYPE_SLUG).map(([t, s]) => [s, t]))
/** brand -> type48 -> distinct indexable Products. */
export type BrandTypeCounts = Record<string, Record<string, number>>

export const brandHubPath = (brand: string) => `/thuong-hieu/${brand}`
export const brandTypePath = (brand: string, typeId: string) => `/thuong-hieu/${brand}/${TYPE_SLUG[typeId]}`
export const typeLabelOf = (typeId: string) => GROUP_BY_ID.get(typeId)?.label ?? TYPE_BY_ID.get(typeId)?.label ?? typeId
/** Indexable Products of `brand` in a group (all its types) or in one sub-type. */
export function brandCountIn(counts: BrandTypeCounts, brand: string, typeId: string): number {
  const types = GROUP_BY_ID.get(typeId)?.types.map(t => t.id) ?? [typeId]
  return types.reduce((n, t) => n + (counts[brand]?.[t] ?? 0), 0)
}
/** The brand x type pages that exist: brands with a design, types with a slug, enough Products. */
export function eligibleBrandTypes(counts: BrandTypeCounts, brand: string): { typeId: string; path: string; label: string; count: number }[] {
  return Object.keys(TYPE_SLUG).map(typeId => ({ typeId, path: brandTypePath(brand, typeId), label: `${typeLabelOf(typeId)} ${brand}`, count: brandCountIn(counts, brand, typeId) }))
    .filter(x => BRAND_PAGE_BRANDS.includes(brand) && x.count >= BRAND_MIN_PRODUCTS)
}
export const brandTotal = (counts: BrandTypeCounts, brand: string) => GROUPS.reduce((n, g) => n + brandCountIn(counts, brand, g.id), 0)
/** Brands that get a hub page: designed, and with products in the catalogue. */
export const hubBrands = (counts: BrandTypeCounts) => BRAND_PAGE_BRANDS.filter(b => brandTotal(counts, b) >= BRAND_MIN_PRODUCTS)
