// Old website (V1) URL space -> new Public behaviour. Every disposition comes from the full sitemap inventory
// (6,019 URLs, 2026-12-07; table dpg_catalog.legacy_url_inventory on TEST) - no blanket redirects:
//   301 verified equivalent  : category pages -> matching new group; products with a public SKU (via dpg_catalog.read_public_legacy_redirect);
//                              /blog/<cat>/<slug> (10/10 slugs verified identical in the Production blog table); /lien-he -> contact section.
//   served in place          : six policy pages keep their URL and actual wording (src/content/policies.json).
//   404 no equivalent (D01-E) : products whose only SKU is archived, held or unlinked (brands the catalogue no longer carries); whole sections the new catalogue
//                               no longer carries (kitchen, tiles, water materials). Data is kept; a restored product turns the same URL into a 301.
//   404 retired by the Owner  : /ve-chung-toi and the 2026 tile-trends article (src/config/retired.json); never a redirect to Home.
import policies from './content/policies.json'
import RETIRED from './config/retired.json'

const SANITARY: Record<string, string> = {
  'bon-cau': 'T01', 'than-bon-cau': 'T01', 'nap-bon-cau': 'T02', 'lavabo': 'T03', 'voi-chau': 'T04.01', 'sen-tam': 'T04',
  'bon-tam': 'T05', 'bon-tieu': 'T06', 'phu-kien-phong-tam': 'T08', 'may-say-tay': 'T09', 'phu-kien-bon-cau': 'T10',
}
/** Sections the new catalogue does not carry: genuinely retired from the website (Owner may reverse by editing this set). */
const RETIRED_SECTIONS = new Set(['thiet-bi-bep', 'gach-op-lat', 'vat-lieu-nuoc'])
export const POLICY_SLUGS = new Set(policies.pages.map(p => p.slug))
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export type Legacy =
  | { kind: 'redirect'; to: string; status: 301 | 302 }
  | { kind: 'gone' }
  | { kind: 'product'; slug: string; fallback: string; goneIfNoPdp?: boolean }
  | null

export function legacyRoute(pathname: string): Legacy {
  const p = pathname.replace(/\/+$/, '') || '/'
  const seg = p.split('/').filter(Boolean)
  if (seg.length === 1 && POLICY_SLUGS.has(seg[0])) return null // served by the router
  if (p === '/lien-he') return { kind: 'redirect', to: '/#hp-closing', status: 301 }
  // Retired by the Owner (#781, D01-E): no equivalent page, so 404 (never a redirect to Home).
  if (RETIRED.pages.includes(p)) return { kind: 'gone' }
  if (p === '/blog') return { kind: 'redirect', to: '/bai-viet', status: 301 }
  // Retired sections answer 404 (D01-E), except a product URL whose legacy product has a PDP (information-only PDP of a verified TOTO/INAX legacy product): 301 to it.
  if (seg[0] && RETIRED_SECTIONS.has(seg[0]) && seg.length === 3 && seg.slice(1).every(s => SLUG.test(s))) return { kind: 'product', slug: seg[2], fallback: '/', goneIfNoPdp: true }
  if (seg[0] && RETIRED_SECTIONS.has(seg[0]) && seg.length <= 3 && seg.slice(1).every(s => SLUG.test(s))) return { kind: 'gone' }
  if (seg[0] === 'thiet-bi-ve-sinh') {
    if (seg.length === 1) return { kind: 'redirect', to: '/danh-muc/T01', status: 301 }
    if (seg.length === 2 && SANITARY[seg[1]]) return { kind: 'redirect', to: `/danh-muc/${SANITARY[seg[1]]}`, status: 301 }
    if (seg.length === 3 && SANITARY[seg[1]] && SLUG.test(seg[2])) return { kind: 'product', slug: seg[2], fallback: `/danh-muc/${SANITARY[seg[1]]}` }
  }
  if (seg[0] === 'blog' && seg.length === 3 && SLUG.test(seg[1]) && SLUG.test(seg[2]) && RETIRED.articles.includes(seg[2])) return { kind: 'gone' }
  if (seg[0] === 'blog' && seg.length === 3 && SLUG.test(seg[1]) && SLUG.test(seg[2])) return { kind: 'redirect', to: `/bai-viet/${seg[1]}/${seg[2]}`, status: 301 }
  return null
}
