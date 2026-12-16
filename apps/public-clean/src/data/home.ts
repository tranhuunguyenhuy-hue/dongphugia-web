import type { Env } from '../env'
import { optionalRead, withCatalogue } from './db'
import { articles } from './blog'
import { GROUPS, RAIL_ORDER, groupOf } from './taxonomy'
import { fallbackCover } from '../render/articles'
import { promoShowcases, toCardsExport, type Card } from './catalogue'

export interface HomeData {
  catalogue: Card[]; featured: string[]; curated: Record<string, string[]>; brandItems: Record<string, string[]>
  types: Record<string, [string, string][]>; stories: unknown[]
  promo: { voucher: { cards: Card[]; groups: Record<string, string[]>; all: string[] }; sale: { cards: Card[]; groups: Record<string, string[]>; all: string[] } }
}

export async function homeData(env: Env): Promise<HomeData> {
  // Three connections at most (was four): the essential cards, the optional showcases (shared, #696 M1) and the blog teaser.
  const [cards, posts, { voucher, sale }] = await Promise.all([
    withCatalogue(env, async q => {
      const rows = await q<Parameters<typeof toCardsExport>[0][number] & { rn: number }>(`
        WITH r AS (
          SELECT DISTINCT ON (o.product_id) o.sku_id, o.product_id, o.brand, o.type48, o.price,
            CASE WHEN o.list_price > o.price THEN (o.list_price - o.price) / o.list_price ELSE 0 END AS disc
          FROM dpg_catalog.public_option o
          WHERE o.market = 'VN' AND o.price > 0 AND o.image_url IS NOT NULL AND o.image_state IN ('delivered','live_cdn')
          ORDER BY o.product_id, o.price ASC, o.sku_id
        ), k AS (SELECT r.*, row_number() OVER (PARTITION BY left(r.type48, 3), r.brand ORDER BY r.disc DESC, r.product_id) AS rn FROM r),
        pick AS MATERIALIZED (SELECT sku_id, product_id, rn, disc FROM k WHERE rn <= 8),
        -- The picked SKUs are probed by id (InitPlan array, #696): the former join to the view scanned all of it a second time (885 -> 470 ms on TEST).
        po AS MATERIALIZED (SELECT o.sku_id, o.product_id, o.brand, o.mfr_code, o.name, o.type48, o.option_label, o.price, o.list_price, o.can_buy, o.can_quote,
          o.image_url, o.image_state FROM dpg_catalog.public_option o WHERE o.sku_id = ANY(ARRAY(SELECT sku_id FROM pick)))
        SELECT o.*, k.rn, k.disc FROM pick k JOIN po o ON o.sku_id = k.sku_id ORDER BY k.disc DESC, k.product_id`)
      return toCardsExport(rows, q)
    }),
    optionalRead('home-stories', null, () => articles(env, 4)), // optional teaser: not read while overloaded (#696 stability)
    // Optional sections: a slow or failed voucher/sale read leaves that section out; it never takes the Homepage down.
    promoShowcases(env).catch(() => ({ voucher: { cards: [] as Card[], groups: {} as Record<string, string[]>, all: [] as string[] }, sale: { cards: [] as Card[], groups: {} as Record<string, string[]>, all: [] as string[] } })),
  ])
  const byGroup = new Map<string, Card[]>()
  for (const c of cards) (byGroup.get(groupOf(c.type)) ?? byGroup.set(groupOf(c.type), []).get(groupOf(c.type))!).push(c)
  // "Tất cả" tab: best-discounted card from each of four main groups, then fill.
  const featured = ['T01', 'T05', 'T03', 'T04'].map(g => byGroup.get(g)?.[0]?.id).filter(Boolean) as string[]
  const curated: Record<string, string[]> = {}
  for (const g of RAIL_ORDER) {
    const list = byGroup.get(g) ?? []
    const toto = list.filter(c => c.brand === 'TOTO'), inax = list.filter(c => c.brand === 'INAX'), mix: Card[] = []
    for (let i = 0; i < Math.max(toto.length, inax.length); i++) { if (toto[i]) mix.push(toto[i]); if (inax[i]) mix.push(inax[i]) }
    curated[g] = mix.map(c => c.id)
  }
  const brandItems: Record<string, string[]> = { TOTO: [], INAX: [] }
  for (const b of ['TOTO', 'INAX']) brandItems[b] = cards.filter(c => c.brand === b).slice(0, 12).map(c => c.id)
  const types: Record<string, [string, string][]> = {}
  for (const g of GROUPS) types[g.id] = g.types.length > 1 ? g.types.map(t => [t.id, t.label] as [string, string]) : []
  const stories = (posts ?? []).map(p => ({ id: p.id, title: p.title, category: p.category, cover: p.cover ?? undefined, fallback: fallbackCover(p), alt: '', excerpt: p.excerpt, published_at: p.publishedAt, status: 'published', url: `/bai-viet/${p.categorySlug}/${p.slug}` }))
  return { catalogue: cards, featured, curated, brandItems, types, stories, promo: { voucher, sale } }
}
