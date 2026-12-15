import type { BrowseInput } from './catalogue'

const FACET_KEY = /^[a-z][a-z0-9_]{1,47}$/
const FACET_VALUE = /^[^\p{Cc}]{1,80}$/u
const uniq = (a: string[]) => [...new Set(a)]
const num = (v: string | null) => (v !== null && /^\d{1,12}$/.test(v) ? Number(v) : null)

/** Public listing query string -> validated BrowseInput. Unknown/invalid parts are dropped, never trusted. */
export function parseBrowse(type: string, sp: URLSearchParams): BrowseInput {
  const facets: Record<string, string[]> = {}
  for (const [k, v] of sp) {
    if (!k.startsWith('f.') || !FACET_KEY.test(k.slice(2)) || !FACET_VALUE.test(v)) continue
    const list = (facets[k.slice(2)] ??= [])
    if (list.length < 24 && !list.includes(v)) list.push(v)
  }
  for (const k of Object.keys(facets)) if (Object.keys(facets).indexOf(k) >= 8) delete facets[k]
  const brand = uniq(sp.getAll('brand').flatMap(b => b.split(',')).map(b => b.trim()).filter(b => ['TOTO', 'INAX'].includes(b)))
  const sort = sp.get('sort')
  const min = num(sp.get('min')), max = num(sp.get('max'))
  const page = num(sp.get('page')) ?? 1
  return {
    type, brand: brand.length ? brand : null, page: Math.max(1, Math.min(99, page)),
    sort: sort === 'asc' || sort === 'desc' ? sort : null, facets,
    minPrice: min, maxPrice: max !== null && min !== null && max < min ? null : max,
    offer: sp.get('offer') === 'voucher' ? 'voucher' : sp.get('offer') === 'sale' ? 'sale' : null,
    // Cross-group offer listing: no group facets (facet sets are defined per group).
    // A refresh inside the same group (client sends facets=0) skips the facet definitions: they do not depend on the selection and the page already holds them (#696 round 2).
    includeFacets: type !== 'ALL' && sp.get('facets') !== '0',
  }
}
