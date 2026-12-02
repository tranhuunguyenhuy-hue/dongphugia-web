// @vitest-environment node
// Project CA (#618): manufacturer-first TARGET catalogue on an isolated, throwaway PostgreSQL schema (dpg_catalog).
// Covers the PM review items that apply to the revised architecture: R02 placeholders/options/sets/ambiguous codes,
// R03 brand+market consistency and conflict quarantine, R04 changed source versions and duplicates across batches,
// R05 exact rollback including updates (latest batch only). Skipped (reported) without a database URL.
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadSchema } from './run-feasibility.mjs'
import { dropPlanSchema } from './load-schema.mjs'
import { importOfficial, linkLegacy, rollbackBatch, selectMedia } from './import.mjs'

const url = process.env.CA_CANDIDATE_PG_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const sha = (n) => String(n).repeat(64).slice(0, 64)
const page = (o) => ({ market: 'VN', parser: 'ca-official-parser/2', specs: [], features: [], finishes: [], images: [], description_chars: 0, ...o, canonical_url: o.url })

// Real identity facts (codes, titles, published prices) from the official VN sites; SYN-* are synthetic.
const OFFICIAL = [
  page({ brand: 'TOTO', url: 'https://vn.toto.com/ms885dw25/', page_sha256: sha(1), page_title_code: 'MS885DW25', product_code: 'MS885DW25#XW', name: 'Bàn cầu 1 khối kèm nắp rửa điện tử WASHLET dòng S5 – TCF34461GAA', list_price_vnd: 32233000, specs: [['Tâm xả', '305 (mm)']], images: ['https://vn.toto.com/a.png'] }),
  page({ brand: 'TOTO', url: 'https://vn.toto.com/ms885de2/', page_sha256: sha(2), page_title_code: 'MS885DE2', product_code: 'MS885DE2XW', name: 'Bàn cầu một khối, nắp đóng êm kèm vòi rửa nước lạnh TCW07S', list_price_vnd: 15385000, specs: [['Tâm xả', '305 (mm)']] }),
  page({ brand: 'TOTO', url: 'https://vn.toto.com/tlg01309bb-6365/', page_sha256: sha(3), page_title_code: 'TLG01309BB', product_code: 'TLG01309BB#PARENT', name: 'Vòi chậu gật gù nóng lạnh', list_price_vnd: 10231000,
    finishes: [{ code: 'TLG01309BB#PARENT', label: 'Trắng bóng', list_price_vnd: 10231000 }, { code: 'TLG01309BB#MBL', label: 'Đen mờ', list_price_vnd: 15590000, image: 'https://vn.toto.com/b.jpg' }] }),
  page({ brand: 'TOTO', url: 'https://vn.toto.com/syn-placeholder/', page_sha256: sha(4), page_title_code: 'SYN100', product_code: 'SYN100#PARENT', name: 'Vòi chậu nóng lạnh SYN' }),
  page({ brand: 'TOTO', url: 'https://vn.toto.com/syn-dup-a/', page_sha256: sha(5), page_title_code: 'SYN-DUP', product_code: 'SYN-DUP', name: 'Vòi chậu lạnh SYN A' }),
  page({ brand: 'TOTO', url: 'https://vn.toto.com/syn-dup-b/', page_sha256: sha(6), page_title_code: null, product_code: 'SYN-DUP', name: 'Vòi chậu lạnh SYN B' }),
  page({ brand: 'TOTO', url: 'https://vn.toto.com/cw522ea-tcf796cz-wh172at-mb171m/', page_sha256: sha(7), page_title_code: 'CW522EA/TCF796CZ/WH172AT/MB171M#SS', product_code: 'CW522EAW_TCF796CZNW1_WH172AT_MB171M', name: 'Bàn cầu treo tường kèm nắp rửa điện tử WASHLET dòng SX', list_price_vnd: 76110000 }),
  page({ brand: 'INAX', url: 'https://www.inax.com.vn/vi/products/toilet/bon-cau-1-khoi-ac-969vn/', site_section: 'toilet', page_sha256: sha(8), product_code: 'AC-969VN', name: 'Bồn cầu 1 khối AC-969VN', type_label: 'Bàn cầu 1 khối', list_price_vnd: 6680000, images: ['https://inax-vn.s3.ap-southeast-1.amazonaws.com/sanitary/products/AC-969VN.png'] }),
  page({ brand: 'INAX', url: 'https://www.inax.com.vn/vi/products/toilet/bon-cau-1-khoi-ket-hop-nap-rua-co-ac-969cw-s15vn/', site_section: 'toilet', page_sha256: sha(9), product_code: 'AC-969+CW-S15VN', name: 'Bồn cầu 1 khối kết hợp nắp rửa cơ AC-969+CW-S15VN', list_price_vnd: 8310000 }),
  page({ brand: 'INAX', url: 'https://www.inax.com.vn/vi/products/basin/syn-al-2094v/', site_section: 'basin', page_sha256: sha('a'), product_code: 'AL-2094V(EC/FC)', name: 'Chậu rửa đặt bàn AL-2094V', type_label: 'Chậu rửa đặt bàn', size: '500 x 400 mm', list_price_vnd: 1 }),
  page({ brand: 'INAX', url: 'https://www.inax.com.vn/vi/products/accessories/h-482v/', site_section: 'accessories', page_sha256: sha('b'), product_code: 'H-482V', name: 'Móc áo H-482V', list_price_vnd: 1, images: ['https://www.inax.com.vn/wp-content/uploads/no-image-available.jpg'] }),
  page({ brand: 'INAX', url: 'https://www.inax.com.vn/vi/products/kitchent-faucet/syn-k/', site_section: 'kitchent-faucet', page_sha256: sha('c'), product_code: 'SFV-SYN', name: 'Vòi bếp SYN', list_price_vnd: 1 }),
]
// Legacy DPG rows (read-only export shape): b = brand slug, pr = price.
const LEGACY = [
  { id: 1, sku: 'MS885DW25#XW', b: 'toto', pr: 24175000 },
  { id: 2, sku: 'MS885DE2#XW', b: 'toto', pr: 11539000 },
  { id: 3, sku: 'TLG01309BB#MBL', b: 'toto', pr: 15590000 },
  { id: 4, sku: 'TLG01309BB#PBR', b: 'toto', pr: 11000000 }, // finish not published: never priced onto another finish
  { id: 5, sku: 'AC-969VN/BW1', b: 'inax', pr: 5210000 },
  { id: 6, sku: 'H-482V', b: 'inax', pr: 100000 },
  { id: 7, sku: 'H-482V/BW1', b: 'inax', pr: 120000 }, // same item, different price: conflict, no price
  { id: 8, sku: 'SYN-DUP', b: 'toto', pr: 1000 }, // quarantined listing: review only
  { id: 9, sku: 'AC-969VN', b: 'toto', pr: 1 }, // INAX code filed under TOTO: no cross-brand link
]
const COMMERCIAL = LEGACY.map((l) => ({ id: l.id, src: 'hita', pu: '2026-07-02T00:00:00+00:00', iu: `https://dpg-products.b-cdn.net/${l.id}.jpg`, slug: `legacy-${l.id}` }))

describe.skipIf(!url)('Project CA manufacturer-first target catalogue (isolated PostgreSQL)', () => {
  let c
  const batches = {}
  const q = async (sql, p = []) => (await c.query(sql, p)).rows
  const skuOf = async (code) => (await q(`select s.* from dpg_catalog.code k join dpg_catalog.sku s on s.id=k.sku_id where k.code_key=upper($1)`, [code]))[0]
  beforeAll(async () => {
    c = new pg.Client({ connectionString: url })
    await c.connect()
    await loadSchema(c)
    batches.toto = await importOfficial(c, { brand: 'TOTO', records: OFFICIAL })
    batches.inax = await importOfficial(c, { brand: 'INAX', records: OFFICIAL })
    batches.legacy = await linkLegacy(c, { legacy: LEGACY, commercial: COMMERCIAL, specs: {} })
  })
  afterAll(async () => { if (c) { await dropPlanSchema(c); await c.end() } })

  it('creates catalogue items straight from manufacturer pages, without needing a legacy row', async () => {
    const p = await q(`select brand, product_key, kind, type48 from dpg_catalog.product order by brand, product_key collate "C"`)
    expect(p.map((r) => r.product_key)).toEqual(['AC-969+CW-S15VN', 'AC-969VN', 'AL-2094V(EC/FC)', 'H-482V', 'SFV-SYN', 'CW522EA/TCF796CZ/WH172AT/MB171M#SS', 'MS885DE2', 'MS885DW25', 'SYN-DUP', 'SYN100', 'TLG01309BB'])
    expect(p.find((r) => r.product_key === 'AC-969+CW-S15VN').kind).toBe('set')
    expect(p.find((r) => r.product_key.startsWith('CW522EA')).kind).toBe('set')
    expect(p.find((r) => r.product_key === 'SFV-SYN')).toMatchObject({ kind: 'kitchen_out_of_scope', type48: 'OUT_OF_SCOPE_KITCHEN' })
  })

  it('R02: a website placeholder is never a sellable code; finish options keep their own code and price', async () => {
    expect(await q(`select mfr_code from dpg_catalog.sku where mfr_code ilike '%#PARENT'`)).toEqual([])
    const tlg = await q(`select s.mfr_code, s.option_label, s.is_option, s.msrp_vnd::int from dpg_catalog.sku s join dpg_catalog.product p on p.id=s.product_id where p.product_key='TLG01309BB'`)
    expect(tlg).toEqual([{ mfr_code: 'TLG01309BB#MBL', option_label: 'Đen mờ', is_option: true, msrp_vnd: 15590000 }])
    const placeholder = await q(`select (select count(*)::int from dpg_catalog.sku s where s.product_id=p.id) skus from dpg_catalog.product p where p.product_key='SYN100'`)
    expect(placeholder).toEqual([{ skus: 0 }])
    expect((await q(`select subject from dpg_catalog.exception where kind='placeholder_only'`)).map((r) => r.subject)).toEqual(['TOTO:SYN100'])
    const p = (await q(`select id from dpg_catalog.product where product_key='TLG01309BB'`))[0]
    await expect(c.query(`insert into dpg_catalog.sku(product_id, brand, market, mfr_code) values ($1,'TOTO','VN','TLG01309BB#PARENT')`, [p.id])).rejects.toMatchObject({ code: '23514' })
  })

  it('R02: an INAX code naming several glaze options is held, not sold as one item', async () => {
    expect(await skuOf('AL-2094V(EC/FC)')).toMatchObject({ status: 'held' })
    expect((await q(`select subject from dpg_catalog.exception where kind='ambiguous_code'`)).map((r) => r.subject)).toEqual(['INAX:AL-2094V(EC/FC)'])
  })

  it('R03: one listing code on two official pages is quarantined (held), not first-source-wins', async () => {
    expect(await q(`select code_key, claimants from dpg_catalog.code_conflict`)).toEqual([{ code_key: 'SYN-DUP', claimants: ['https://vn.toto.com/syn-dup-a/', 'https://vn.toto.com/syn-dup-b/'] }])
    expect(await skuOf('SYN-DUP')).toMatchObject({ status: 'held' })
    expect(await q(`select match from dpg_catalog.legacy_link where legacy_product_id=8`)).toEqual([{ match: 'review' }])
    expect(await q(`select * from dpg_catalog.price p join dpg_catalog.sku s on s.id=p.sku_id where s.mfr_code='SYN-DUP'`)).toEqual([])
  })

  it('R03: brand and market are enforced by the database across sku, code and product', async () => {
    const s = await skuOf('MS885DW25#XW')
    await expect(c.query(`insert into dpg_catalog.code(sku_id, brand, market, raw_code, code_key, role) values ($1,'INAX','VN','X1','X1','legacy_dpg')`, [s.id])).rejects.toMatchObject({ code: '23503' })
    const inaxProduct = (await q(`select id from dpg_catalog.product where product_key='AC-969VN'`))[0]
    await expect(c.query(`insert into dpg_catalog.sku(product_id, brand, market, mfr_code) values ($1,'TOTO','VN','X2')`, [inaxProduct.id])).rejects.toMatchObject({ code: '23503' })
    expect(await q(`select * from dpg_catalog.legacy_link where legacy_product_id=9`)).toEqual([]) // INAX code under TOTO
  })

  it('exact-code search resolves listing codes, system codes and adapter-matched legacy codes to one sku', async () => {
    expect((await skuOf('MS885DW25')).mfr_code).toBe('MS885DW25#XW')
    expect((await skuOf('ms885dw25#xw')).mfr_code).toBe('MS885DW25#XW')
    expect((await skuOf('MS885DE2#XW')).mfr_code).toBe('MS885DE2XW')
    expect((await skuOf('AC-969VN/BW1')).mfr_code).toBe('AC-969VN')
    expect(await skuOf('TLG01309BB')).toBeUndefined() // a card with options: the listing code is not a transactable code
  })

  it('reuses the DPG price only for the same exact item; never across finishes; conflicts give no price', async () => {
    const prices = await q(`select s.mfr_code, p.price::int, p.basis from dpg_catalog.price p join dpg_catalog.sku s on s.id=p.sku_id order by s.mfr_code collate "C"`)
    expect(prices).toEqual([
      { mfr_code: 'AC-969VN', price: 5210000, basis: 'adapter_rule' },
      { mfr_code: 'MS885DE2XW', price: 11539000, basis: 'adapter_rule' },
      { mfr_code: 'MS885DW25#XW', price: 24175000, basis: 'exact' },
      { mfr_code: 'TLG01309BB#MBL', price: 15590000, basis: 'exact' },
    ])
    expect((await q(`select kind from dpg_catalog.exception where kind in ('price_conflict','duplicate_legacy') order by kind`)).map((r) => r.kind)).toEqual(['duplicate_legacy', 'price_conflict'])
  })

  it('keeps filters and price on the same option of a card', async () => {
    const cards = async (label, max) => (await q(`select count(distinct s.product_id)::int n from dpg_catalog.sku s join dpg_catalog.price p on p.sku_id=s.id where s.option_label=$1 and p.price <= $2 and s.status='active'`, [label, max]))[0].n
    expect(await cards('Đen mờ', 12000000)).toBe(0)
    expect(await cards('Đen mờ', 16000000)).toBe(1)
  })

  it('media: manufacturer images are authorised; a "no image available" picture is kept as evidence but excluded from readiness', async () => {
    const rows = await q(`select p.product_key, m.role, m.status, m.rights from dpg_catalog.media m join dpg_catalog.product p on p.id=m.product_id where p.brand='INAX' order by p.product_key collate "C"`)
    expect(rows).toEqual([
      { product_key: 'AC-969VN', role: 'photo', status: 'candidate', rights: 'manufacturer_authorized' },
      { product_key: 'H-482V', role: 'placeholder', status: 'excluded', rights: 'manufacturer_authorized' },
    ])
    const ready = await q(`select s.mfr_code, r.media_mfr, r.media_dpg from dpg_catalog.sku_readiness r join dpg_catalog.sku s on s.id=r.sku_id where s.mfr_code in ('AC-969VN','H-482V') order by s.mfr_code collate "C"`)
    expect(ready).toEqual([
      { mfr_code: 'AC-969VN', media_mfr: true, media_dpg: true },
      { mfr_code: 'H-482V', media_mfr: false, media_dpg: true }, // only DPG's own image counts: the DPG exception case
    ])
  })

  it('a later conflicting legacy price invalidates the earlier valid price (reason kept) and rollback restores it', async () => {
    const sku = (await skuOf('MS885DW25#XW')).id
    const extra = [...LEGACY, { id: 10, sku: 'MS885DW25#XW', b: 'toto', pr: 25000000 }] // same exact code, different price
    const commercial = [...COMMERCIAL, { id: 10, src: 'hita', pu: '2026-07-02T00:00:00+00:00', iu: null, slug: 'legacy-10' }]
    const b = await linkLegacy(c, { legacy: extra, commercial, specs: {}, label: 'conflicting price' })
    expect(b.changes).toBeGreaterThan(0)
    expect(await q(`select status, invalidated_reason from dpg_catalog.price where sku_id=$1`, [sku])).toEqual([{ status: 'invalidated', invalidated_reason: 'price_conflict' }])
    expect(await q(`select priced from dpg_catalog.sku_readiness where sku_id=$1`, [sku])).toEqual([{ priced: false }]) // no stale price is visible to readiness/eligibility
    // the same legacy export without the conflict re-validates the price in a new batch
    const again = await linkLegacy(c, { legacy: LEGACY, commercial: COMMERCIAL, specs: {}, label: 'conflict resolved' })
    expect(again.changes).toBeGreaterThan(0)
    expect(await q(`select status, invalidated_reason, price::int from dpg_catalog.price where sku_id=$1`, [sku])).toEqual([{ status: 'valid', invalidated_reason: null, price: 24175000 }])
    // LIFO rollback of the re-validation brings back the invalidated state, then of the conflicting batch the original valid price
    await rollbackBatch(c, again.batchId)
    expect((await q(`select status from dpg_catalog.price where sku_id=$1`, [sku]))[0].status).toBe('invalidated')
    await rollbackBatch(c, b.batchId)
    expect(await q(`select status, invalidated_reason, price::int from dpg_catalog.price where sku_id=$1`, [sku])).toEqual([{ status: 'valid', invalidated_reason: null, price: 24175000 }])
  })

  it('eligibility and public contracts: rule readiness, controlled D12 exception, identity blocks, exact search, same-option filter', async () => {
    const pub = async (sql, p = []) => q(sql, p)
    const sku = async (code) => (await skuOf(code)).id
    const ac = await sku('AC-969VN')
    const mbl = await sku('TLG01309BB#MBL')
    const held = await sku('AL-2094V(EC/FC)')
    // fixture pages carry no spec lines, so nothing is data-ready by rule: the public contract is empty until an exception is recorded
    // by rule only the two TOTO toilets (specs + image + price basis) are data-ready; the INAX item and the finish option lack specs
    expect(await pub(`select mfr_code, via_exception from dpg_catalog.public_option order by mfr_code collate "C"`)).toEqual([{ mfr_code: 'MS885DE2XW', via_exception: false }, { mfr_code: 'MS885DW25#XW', via_exception: false }])
    const permit = (id, permits) => c.query(`insert into dpg_catalog.eligibility_exception(sku_id, permits, reviewer, reason, evidence_url) values ($1,$2,'reviewer-1','controlled exception for test','https://example.invalid/evidence')`, [id, permits])
    await permit(ac, ['list', 'quote'])
    await permit(mbl, ['list', 'buy', 'quote', 'index'])
    await permit(held, ['list', 'buy', 'quote', 'index']) // identity block: an exception never bypasses it
    const opt = await pub(`select mfr_code, can_buy, can_quote, can_index, via_exception, priced from dpg_catalog.public_option order by mfr_code collate "C"`)
    expect(opt).toEqual([
      { mfr_code: 'AC-969VN', can_buy: false, can_quote: true, can_index: false, via_exception: true, priced: true }, // listed + quote only: not buyable, not indexed
      { mfr_code: 'MS885DE2XW', can_buy: true, can_quote: true, can_index: true, via_exception: false, priced: true },
      { mfr_code: 'MS885DW25#XW', can_buy: true, can_quote: true, can_index: true, via_exception: false, priced: true },
      { mfr_code: 'TLG01309BB#MBL', can_buy: true, can_quote: true, can_index: true, via_exception: true, priced: true },
    ])
    expect((await pub(`select identity_blocked from dpg_catalog.sku_eligibility where sku_id=$1`, [held]))[0].identity_blocked).toBe(true)
    // exact-code search through the public contract: listing alias, adapter alias and case/space-insensitive input
    expect(await pub(`select mfr_code from dpg_catalog.public_code_lookup where brand='INAX' and market='VN' and code_key=upper(regexp_replace($1,'\\s','','g'))`, ['ac-969vn /bw1'])).toEqual([{ mfr_code: 'AC-969VN' }])
    expect(await pub(`select count(*)::int n from dpg_catalog.public_code_lookup where code_key='AL-2094V(EC/FC)'`)).toEqual([{ n: 0 }])
    // same-option filter, count and price on one row: finish "Đen mờ" at a price ceiling
    const cnt = async (max) => (await pub(`select count(distinct product_id)::int n from dpg_catalog.public_option where option_label='Đen mờ' and price <= $1`, [max]))[0].n
    expect([await cnt(12000000), await cnt(16000000)]).toEqual([0, 1])
    expect(await pub(`select option_count, priced_option_count, price_min::int, price_max::int from dpg_catalog.public_card where product_key='TLG01309BB'`)).toEqual([{ option_count: 1, priced_option_count: 1, price_min: 15590000, price_max: 15590000 }])
    // revoking the exception removes the item from every public contract; no verification claim is ever stored
    await c.query(`update dpg_catalog.eligibility_exception set status='revoked', revoked_at=now() where sku_id=$1`, [mbl])
    expect((await pub(`select mfr_code from dpg_catalog.public_option order by mfr_code collate "C"`)).map((r) => r.mfr_code)).toEqual(['AC-969VN', 'MS885DE2XW', 'MS885DW25#XW'])
    expect(await pub(`select count(*)::int n from dpg_catalog.eligibility_exception where claims_manufacturer_verification`)).toEqual([{ n: 0 }])
    await c.query('delete from dpg_catalog.eligibility_exception')
  })

  it('re-running the same input changes nothing', async () => {
    expect(await importOfficial(c, { brand: 'TOTO', records: [...OFFICIAL].reverse() })).toEqual({ batchId: null, changes: 0 })
    expect(await importOfficial(c, { brand: 'INAX', records: OFFICIAL })).toEqual({ batchId: null, changes: 0 })
    expect(await linkLegacy(c, { legacy: [...LEGACY].reverse(), commercial: COMMERCIAL, specs: {} })).toEqual({ batchId: null, changes: 0 })
  })

  it('R04/R05: a changed source version updates in place with a before-image, missing pages become not_seen, and rollback restores both', async () => {
    const changed = OFFICIAL.filter((r) => r.brand === 'TOTO' && !r.url.includes('tlg01309bb'))
      .map((r) => (r.page_title_code === 'MS885DW25' ? { ...r, page_sha256: sha('d'), list_price_vnd: 33000000 } : r))
    const b = await importOfficial(c, { brand: 'TOTO', records: changed, label: 'TOTO new version' })
    expect(b.changes).toBeGreaterThan(0)
    expect((await skuOf('MS885DW25#XW')).msrp_vnd).toBe('33000000')
    expect(await q(`select lifecycle from dpg_catalog.product where product_key='TLG01309BB'`)).toEqual([{ lifecycle: 'not_seen' }]) // flagged, not archived
    expect((await q(`select count(*)::int n from dpg_catalog.product where product_key='MS885DW25'`))[0].n).toBe(1) // no duplicate across batches
    await expect(rollbackBatch(c, batches.legacy.batchId)).rejects.toThrow(/latest applied batch/)
    await rollbackBatch(c, b.batchId)
    expect((await skuOf('MS885DW25#XW')).msrp_vnd).toBe('32233000')
    expect(await q(`select lifecycle from dpg_catalog.product where product_key='TLG01309BB'`)).toEqual([{ lifecycle: 'current' }])
    expect(await q(`select count(*)::int n from dpg_catalog.source_document where content_sha256=$1`, [sha('d')])).toEqual([{ n: 0 }])
  })
})

// ---- media policy (option C): selection per exact sku, exclusions with reasons, nothing deleted ----
const SYN_OPT = page({ brand: 'TOTO', url: 'https://vn.toto.com/syn-opt/', page_sha256: sha('e'), page_title_code: 'SYN-OPT', product_code: 'SYN-OPT#A', name: 'Vòi chậu lạnh SYN-OPT', list_price_vnd: 1000, images: ['https://vn.toto.com/syn-opt.jpg'],
  finishes: [{ code: 'SYN-OPT#A', label: 'A', list_price_vnd: 1000 }, { code: 'SYN-OPT#B', label: 'B', list_price_vnd: 2000, image: 'https://vn.toto.com/syn-opt-b.jpg' }] })
// DPG product_images export rows: [legacy product id, '~'-relative url, type, sort, alt]
const IMAGES = [
  [1, '~p/ms885dw25-avt.jpg', 'main', 0, ''], [1, '~p/ms885dw25-htt-1.jpg', 'gallery', 1, ''], [1, '~p/colour-chart-banner.jpg', 'gallery', 2, ''],
  [2, '~p/colour-chart-banner.jpg', 'gallery', 1, ''], [2, '~p/ms885de2-avt.jpg', 'main', 0, ''],
  [3, '~p/colour-chart-banner.jpg', 'gallery', 1, ''], [3, '~p/tlg01309bb-mbl-avt.jpg', 'main', 0, ''],
  [5, '~p/ac-969vn-avt.jpg', 'main', 0, ''], [6, '~p/h-482v-avt.jpg', 'main', 0, ''],
]

describe.skipIf(!url)('Project CA media policy and selection (isolated PostgreSQL)', () => {
  let c
  const q = async (sql, p = []) => (await c.query(sql, p)).rows
  const media = (code) => q(`select m.url, m.source, m.role, m.status, m.selection_reason, m.sku_id is not null sku_level from dpg_catalog.media m
    join dpg_catalog.sku s on s.id = m.sku_id or (m.sku_id is null and s.product_id = m.product_id) where s.mfr_code = $1 order by m.sku_id nulls first, m.url collate "C"`, [code])
  const selected = async (code) => (await media(code)).filter((m) => m.status === 'selected').map((m) => [m.url.split('/').pop(), m.selection_reason])
  beforeAll(async () => {
    c = new pg.Client({ connectionString: url })
    await c.connect()
    await loadSchema(c)
    const records = [...OFFICIAL, SYN_OPT]
    await importOfficial(c, { brand: 'TOTO', records })
    await importOfficial(c, { brand: 'INAX', records })
    await linkLegacy(c, { legacy: LEGACY, commercial: COMMERCIAL, specs: {}, images: IMAGES, sharedMin: 3 })
  })
  afterAll(async () => { if (c) { await dropPlanSchema(c); await c.end() } })

  it('imports DPG gallery images with traits: showroom photos are held, a banner used by several products is excluded, nothing is deleted', async () => {
    const ms = await media('MS885DW25#XW')
    expect(ms.filter((m) => m.source === 'dpg_cdn').map((m) => [m.url.split('/').pop(), m.role, m.status, m.selection_reason])).toEqual([
      ['colour-chart-banner.jpg', 'description', 'excluded', 'shared_banner'],
      ['ms885dw25-avt.jpg', 'photo', 'candidate', null],
      ['ms885dw25-htt-1.jpg', 'description', 'excluded', 'showroom_hold_for_review'],
    ])
    expect((await q(`select count(*)::int n from dpg_catalog.media where selection_reason = 'shared_banner'`))[0].n).toBe(3) // one row per exactly linked sku, same URL
  })

  it('selects one image per exact sku: manufacturer option image, then Card photo, DPG only as a gated exception', async () => {
    const b = await selectMedia(c)
    expect(b.changes).toBeGreaterThan(0)
    expect(await selected('MS885DW25#XW')).toEqual([['a.png', 'manufacturer_card_photo']]) // manufacturer Card photo beats DPG's candidate
    expect(await selected('AC-969VN')).toEqual([['AC-969VN.png', 'manufacturer_card_photo']])
    expect(await selected('TLG01309BB#MBL')).toEqual([['b.jpg', 'manufacturer_option_image']]) // DPG's composite never replaces the finish image
    expect(await selected('MS885DE2XW')).toEqual([['ms885de2-avt.jpg', 'dpg_exception_missing_manufacturer_image']])
    expect(await selected('H-482V')).toEqual([['h-482v-avt.jpg', 'dpg_exception_missing_manufacturer_image']]) // the manufacturer's "no image available" is excluded
    expect((await media('H-482V')).find((m) => m.role === 'placeholder')).toMatchObject({ status: 'excluded', selection_reason: 'placeholder_url' })
  })

  it('an option without its own image gets the Card photo as a flagged, not finish-exact row; its sibling keeps its own image', async () => {
    expect(await selected('SYN-OPT#A')).toEqual([['syn-opt.jpg', 'not_exact_card_photo_for_option']])
    expect(await selected('SYN-OPT#B')).toEqual([['syn-opt-b.jpg', 'manufacturer_option_image']])
    expect((await q(`select count(*)::int n from dpg_catalog.media where selection_reason = 'not_exact_card_photo_for_option'`))[0].n).toBe(1)
  })

  it('re-running selection and the legacy merge changes nothing; the selection batch rolls back exactly', async () => {
    expect(await selectMedia(c)).toEqual({ batchId: null, changes: 0 })
    expect(await linkLegacy(c, { legacy: LEGACY, commercial: COMMERCIAL, specs: {}, images: [...IMAGES].reverse(), sharedMin: 3 })).toEqual({ batchId: null, changes: 0 })
    const last = (await q(`select max(id)::int id from dpg_catalog.import_batch where state = 'applied'`))[0].id
    await rollbackBatch(c, last)
    expect((await q(`select count(*)::int n from dpg_catalog.media where status = 'selected'`))[0].n).toBe(0)
    expect((await q(`select count(*)::int n from dpg_catalog.media where selection_reason = 'not_exact_card_photo_for_option'`))[0].n).toBe(0) // the flagged copy was an insert of that batch
    expect((await selectMedia(c)).changes).toBeGreaterThan(0)
    expect(await selected('SYN-OPT#A')).toEqual([['syn-opt.jpg', 'not_exact_card_photo_for_option']])
  })
})
