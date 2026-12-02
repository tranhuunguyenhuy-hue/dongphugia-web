// @vitest-environment node
// Project CA (#618): unit tests for the manufacturer evidence parsers and the deterministic reconciliation.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { matchKey, parseVnd, text } from './html.mjs'
import { parseInaxProduct, parseTotoProduct } from './parse-official.mjs'
import { classifyLegacy, indexOfficial, reconcile } from './reconcile.mjs'
import { statedComponents } from './stage-import.mjs'
import { SOURCES, sitemapLocs } from './fetch-official.mjs'
import { catalogueRecords, extractCatalogueCodes } from './parse-catalogue-text.mjs'

const fixture = JSON.parse(readFileSync(new URL('./fixtures/representative-cases.json', import.meta.url), 'utf8'))

// Structural stand-ins for the official page markup (synthetic values; no manufacturer content copied).
const TOTO_PAGE = `<link rel="canonical" href="https://vn.toto.com/syn-a1/" /><div id="product_42"><span class="type-item">New</span></div>
<h1 class="view__title">SYN-A1</h1><div class="view__desc"><p>Synthetic set &#8211; SYN-SEAT9</p></div>
<div class="view__info"> <span class="view__info-title">Mã sản phẩm:</span> <span id="product_sku" class="view__info-value">SYN-A1#XW</span></div>
<div class="view__info"> <span class="view__info-title">Kích cỡ:</span> <span class="view__info-value">L1 x W2 x H3 (mm)</span></div>
<div id="product-price"><div class="view__info d-none" id="price-sale"> <span class="view__info-value sale_price"> 9.000.000 ₫ </span></div>
<div class="view__info" id="price-regular"> <span class="price_load view__info-price"> 10.000.000 ₫ </span> <span class="view__info-note-title"> (VAT/1 bộ) </span></div></div>
<a href="#" class='item-link d-flex' data-product_id="43" data-code="SYN-A1#MBL" data-price="12000000" data-sale="" data-sale_start="" data-sale_end=""> <img alt="icon" /> <span>Đen mờ</span> </a>
<div class="title-section">Kỹ thuật</div><div class="detail__feature-content"><div class="info"><p><strong>Tâm xả:</strong> 305 mm<br /> <strong>Màu sắc:</strong> Trắng</p></div></div>
<div class="title-section">Tính năng</div><div class="detail__feature-content"><p class="p1"><span>• Feature one</span></p></div>
<div class="title-section">Tải xuống PDF</div><div class="doc-item"> <a href="https://vn.toto.com/spec.pdf" target="_blank" aria-label="Download  file Thông số kỹ thuật"></a></div>
<div class="title-section">SẢN PHẨM TƯƠNG TỰ</div><div class="name"> <a href="x">SYN-B2#XW</a></div><footer></footer>`

const INAX_PAGE = `<link rel="canonical" href="https://www.inax.com.vn/vi/products/toilet/syn/" /><ol class="breadcrumb"><li>Thiết bị vệ sinh</li><li>SYN</li></ol>
<div class="product-collection text-uppercase">S400 LINE</div><h1 class="product-name text-uppercase">Bồn cầu SYN-100+CW-SYN9VN</h1><p class="product-sku">SYN-100+CW-SYN9VN</p>
<p class="product-desc">Bàn cầu kết hợp nắp rửa cơ</p><div class="product-color"> <a class="active"> <img src="x" alt="white"> </a></div>
<p class="product-price text-uppercase">5,210,000 vnd <span class="old-price">6,680,000 vnd</span></p>
<table class="size-pro"><tr><td> <strong>Depth</strong></td><td>727mm</td></tr></table>
<table style="border-collapse: collapse"><tbody><tr><td><strong>Mã sản phẩm</strong></td><td>SYN-100+CW-SYN9VN</td></tr><tr><td><strong>Tính năng nắp cơ CW-SYN9VN</strong></td><td>2 chế độ</td></tr></tbody></table>
<p class="title">Tải xuống</p><p class="title-2 text-uppercase">CAD Files</p><ul class="file"><li><a href="" target="_blank">SYN-100</a></li></ul><div class="modal"></div>`

describe('html helpers', () => {
  it('keeps manufacturer punctuation in the comparison key and only drops whitespace/case', () => {
    expect(matchKey(' ms885dw25#xw ')).toBe('MS885DW25#XW')
    expect(matchKey('AC-969+CW-S15VN')).toBe('AC-969+CW-S15VN')
    expect(matchKey('CW522EA/TCF796CZ')).not.toBe(matchKey('CW522EA_TCF796CZ'))
  })
  it('parses VND without inventing a price', () => {
    expect(parseVnd('24.175.000 ₫')).toBe(24175000)
    expect(parseVnd('5,210,000 vnd')).toBe(5210000)
    expect(parseVnd('Liên hệ')).toBeNull()
    expect(parseVnd('0')).toBeNull()
  })
  it('turns block markup into lines', () => {
    expect(text('<p>a: 1</p><p>b: 2</p>')).toBe('a: 1\nb: 2')
  })
})

describe('official page parsers', () => {
  it('TOTO: exact codes, published finish variants with their own price, hidden promo ignored', () => {
    const r = parseTotoProduct(TOTO_PAGE, 'https://vn.toto.com/syn-a1/')
    expect(r).toMatchObject({ brand: 'TOTO', market: 'VN', page_title_code: 'SYN-A1', product_code: 'SYN-A1#XW', site_product_id: '42', list_price_vnd: 10000000, promo_price_vnd: null, flags: ['New'] })
    expect(r.finishes).toEqual([{ site_product_id: '43', code: 'SYN-A1#MBL', label: 'Đen mờ', list_price_vnd: 12000000, promo_price_vnd: null, promo_start: null, promo_end: null, image: null }])
    expect(r.description_chars).toBe(0)
    expect(r.specs).toEqual([['Tâm xả', '305 mm'], ['Màu sắc', 'Trắng']])
    expect(r.features).toEqual(['Feature one'])
    expect(r.documents).toEqual([{ label: 'Thông số kỹ thuật', url: 'https://vn.toto.com/spec.pdf' }])
    expect(r.similar_codes).toEqual(['SYN-B2#XW'])
  })
  it('INAX: combination code kept verbatim, list vs promotional price, collection as published', () => {
    const r = parseInaxProduct(INAX_PAGE, 'https://www.inax.com.vn/vi/products/toilet/syn/')
    expect(r).toMatchObject({ brand: 'INAX', product_code: 'SYN-100+CW-SYN9VN', type_label: 'Bàn cầu kết hợp nắp rửa cơ', collection: 'S400 LINE', colors: ['white'], list_price_vnd: 6680000, promo_price_vnd: 5210000, site_section: 'toilet' })
    expect(r.specs[0]).toEqual(['Mã sản phẩm', 'SYN-100+CW-SYN9VN'])
    expect(r.downloads).toEqual([{ kind: 'CAD Files', label: 'SYN-100', url: null }])
  })
  it('a combination names a component only when the manufacturer text also names it', () => {
    const r = parseInaxProduct(INAX_PAGE, 'u')
    expect(statedComponents(r)).toEqual(['CW-SYN9VN'])
    expect(statedComponents({ ...r, specs: [] })).toEqual([])
  })
  it('sitemap scope: Vietnamese pages only, tiles and the English mirror excluded', () => {
    expect(sitemapLocs('<loc>https://vn.toto.com/a/</loc><loc>https://vn.toto.com/x.png</loc>')).toEqual(['https://vn.toto.com/a/'])
    expect(SOURCES.toto.include('https://vn.toto.com/ms885dw25/')).toBe(true)
    expect(SOURCES.toto.include('https://vn.toto.com/en/ms885dw25/')).toBe(false)
    expect(SOURCES.inax.include('https://www.inax.com.vn/vi/products/toilet/ac-969vn/')).toBe(true)
    expect(SOURCES.inax.include('https://www.inax.com.vn/vi/products/floor-tile/stonej/')).toBe(false)
  })
})

describe('reconciliation (fixture of real and synthetic cases)', () => {
  const legacy = fixture.legacy
  const official = fixture.official
  it('classifies every case without inventing a group, bundle or verified match', () => {
    const toto = Object.fromEntries(reconcile(legacy, official, 'TOTO').results.map((r) => [r.id, r.class]))
    const inax = Object.fromEntries(reconcile(legacy, official, 'INAX').results.map((r) => [r.id, r.class]))
    expect(toto).toEqual({
      9001: 'exact_official_code',
      9002: 'candidate_same_component_codes',
      9003: 'exact_official_code',
      9004: 'candidate_base_code_finish_unverified',
      9008: 'exact_official_code',
      9009: 'no_official_evidence',
      9010: 'no_official_evidence', // an INAX code under TOTO never matches across brands
      9011: 'conflict_multiple_official', // one code used by two official pages
    })
    expect(inax).toEqual({
      9005: 'candidate_documented_suffix',
      9006: 'no_official_evidence', // 'AC-969' is never assumed to be 'AC-969VN'
      9007: 'partial_components_official',
    })
  })
  it('TOTO adapter: a code the site writes without "#" is a candidate, not an exact match', () => {
    const off = [{ ...fixture.official[0], url: 'https://vn.toto.com/syn-de2/', canonical_url: 'https://vn.toto.com/syn-de2/', page_title_code: 'SYN885DE2', product_code: 'SYN885DE2XW' }]
    expect(classifyLegacy({ id: 1, sku: 'SYN885DE2#XW' }, 'TOTO', indexOfficial(off))).toMatchObject({ class: 'candidate_same_code_without_hash', items: ['TOTO:VN:SYN885DE2XW'] })
  })
  it('reports duplicate legacy rows of one official item instead of merging them', () => {
    const rec = reconcile(legacy, official, 'TOTO')
    expect(rec.duplicates).toEqual([{ item: 'TOTO:VN:MS885DW25#XW', legacy_ids: [9001, 9008] }])
  })
  it('is deterministic: input order does not change the output', () => {
    const a = JSON.stringify(reconcile(legacy, official, 'TOTO'))
    const b = JSON.stringify(reconcile([...legacy].reverse(), [...official].reverse(), 'TOTO'))
    expect(a).toBe(b)
  })
  it('treats one code seen in two official sources as one item, and an alias colliding with another item as a conflict', () => {
    const catalogue = catalogueRecords('  MS885DW25#XW      24.175.000\n', 'TOTO', { url: 'https://vn.toto.com/cat.pdf', version: 'GenCat 2026' })
    const merged = indexOfficial([...official, ...catalogue])
    expect(merged.items.get('TOTO:VN:MS885DW25#XW').sources).toEqual(['https://vn.toto.com/cat.pdf#MS885DW25%23XW', 'https://vn.toto.com/ms885dw25/'])
    expect(classifyLegacy({ id: 1, sku: 'MS885DW25#XW' }, 'TOTO', merged).class).toBe('exact_official_code')
    const clash = [...official, { ...official[0], url: 'https://vn.toto.com/other/', canonical_url: 'https://vn.toto.com/other/', product_code: 'MS885DW25', page_title_code: null }]
    expect(classifyLegacy({ id: 1, sku: 'MS885DW25' }, 'TOTO', indexOfficial(clash)).class).toBe('conflict_multiple_official')
  })
  it('reads codes and same-line prices from catalogue text, rejoining letter-spaced codes', () => {
    const t = 'AC-969+CW-H20VN       29.330.000     A C - 9 3 9 + C W - K B 2 2 AV N     20.480.000\n   AC-G216VN/BW1 | AC-G216VN/BKG\n'
    expect(extractCatalogueCodes(t, 'INAX')).toEqual([
      { code: 'AC-939+CW-KB22AVN', prices: [20480000] },
      { code: 'AC-969+CW-H20VN', prices: [29330000] },
      { code: 'AC-G216VN/BKG', prices: [] },
      { code: 'AC-G216VN/BW1', prices: [] },
    ])
  })
})

describe('taxonomy (10 groups / 48 types) and minimum viable product data', async () => {
  const { TYPES, GROUPS, LEGACY_TYPE_TO_48, officialType48 } = await import('./taxonomy-48.mjs')
  const { missingFacts, factsStatedIn } = await import('./target/essentials.mjs')
  it('holds exactly the approved 10 groups and 48 assignable types', () => {
    expect(GROUPS).toHaveLength(10)
    expect(TYPES).toHaveLength(48)
    expect(new Set(TYPES.map((t) => t.id)).size).toBe(48)
    for (const t of Object.values(LEGACY_TYPE_TO_48)) if (t && t !== 'OUT_OF_SCOPE_KITCHEN') expect(TYPES.some((x) => x.id === t)).toBe(true)
  })
  it('assigns a type from the manufacturer wording, parts only when the title starts with the part word', () => {
    expect(officialType48({ name: 'Bàn cầu 1 khối kèm nắp rửa điện tử WASHLET dòng S5 – TCF34461GAA' })).toBe('T01')
    expect(officialType48({ name: 'Nắp rửa điện tử WASHLET C2' })).toBe('T02')
    expect(officialType48({ name: 'Bồn tiểu nam INAX U-117V van xả cảm ứng' })).toBe('T06.01')
    expect(officialType48({ name: 'Van xả bồn tiểu cảm ứng' })).toBe('T10.04')
    expect(officialType48({ name: 'Vòi chậu gật gù nóng lạnh' })).toBe('T04.01')
    expect(officialType48({ name: 'Vòi bếp nóng lạnh' })).toBe('OUT_OF_SCOPE_KITCHEN')
    expect(officialType48({ name: 'Tay nắm vách tắm' })).toBeNull()
  })
  it('detects missing essential facts without inventing them, and accepts a secondary statement separately', () => {
    expect(missingFacts({ name: 'Bồn cầu 1 khối AC-969VN', specs: [['Kích thước', '727 x 394 x 663']] }, 'T01')).toEqual(['rough_in'])
    expect(missingFacts({ name: 'Bàn cầu treo tường kèm nắp rửa điện tử' }, 'T01')).toEqual([])
    expect(missingFacts({ name: 'Chậu rửa đặt bàn', size: '500 x 400 mm' }, 'T03.01')).toEqual([])
    expect(factsStatedIn('{"Tâm xả": "300mm"}', ['rough_in'])).toEqual(['rough_in'])
    expect(factsStatedIn('{"Màu": "Trắng"}', ['rough_in'])).toEqual([])
  })
})

describe('manufacturer media extraction (container based)', async () => {
  const { mediaToto, mediaInax, docType } = await import('./media/extract-media.mjs')
  const TOTO_MEDIA = `<div class="view-slider"> <img data-id="0" src="https://vn.toto.com/wp-content/uploads/2024/02/syn_1.jpg" alt="Image SYN"></div><div class="view-slider-nav"> <img src="https://vn.toto.com/wp-content/uploads/2024/02/syn_1.jpg"></div>
    <a href="#" class='item-link' data-code="SYN#MBL" data-image-url="https://vn.toto.com/wp-content/uploads/2024/02/syn-mbl.jpg" data-price="1"></a>
    <div class="editor-content"><img src="https://vn.toto.com/contents/wp-content/uploads/2022/07/ban-ve-2d-syn.jpeg" alt="Bản vẽ 2D SYN"><img src="https://vn.toto.com/wp-content/uploads/2022/07/syn-lifestyle.jpeg" alt="Syn"><img src="https://vn.toto.com/wp-content/themes/toto/assets/img/pdf.jpg"></div><div class="detail__feature"></div>
    <div class="product-filter"><div class="img"><img src="https://vn.toto.com/wp-content/uploads/2026/08/other-product.jpg"></div></div>
    <div class="title-section">Tải xuống PDF</div><div class="doc-item"> <a href="https://vn.toto.com/a/TSKT_syn.pdf" aria-label="Download  file Thông số kỹ thuật"></a></div><div class="doc-item"> <a href="https://vn.toto.com/a/CAD_syn.dwg" aria-label="Download file Bản vẽ 2D"></a></div><section>`
  const INAX_MEDIA = `<div class="product-slides"><div class="thumbnails"><span class="img-holder" style="background-image:url('https://inax-vn.s3.ap-southeast-1.amazonaws.com/sanitary/products/SYN.png')"><img src="x/productholder.gif"></span></div><div class="images"><div class="images__item"><span class="img-holder" style="background-image:url('https://inax-vn.s3.ap-southeast-1.amazonaws.com/sanitary/products/SYN.png')"></span></div></div></div><div class="product-color"></div>
    <div class="features-text"><img src="https://www.inax.com.vn/wp-content/uploads/2026/09/syn-1.png" alt="Bồn cầu SYN"><img src="https://www.inax.com.vn/wp-content/uploads/2026/09/SYN.png" alt="Bản vẽ lắp đặt SYN"></div><ul class="features-bullet">
    <p class="title">Tải xuống</p><p class="title-2 text-uppercase">CAD Files</p><ul class="file"><li><a href="" target="_blank">SYN</a></li></ul><p class="title-2 text-uppercase">Spec Files</p><ul class="file"><li><a href="https://drive.google.com/file/d/abc/view" target="_blank">SYN</a></li></ul><div class="modal"></div>`
  it('TOTO: only this items slider, finish and description images; chrome, related items and doc icons are ignored', () => {
    const m = mediaToto(TOTO_MEDIA)
    expect(m.main.map((i) => i.url)).toEqual(['https://vn.toto.com/wp-content/uploads/2024/02/syn_1.jpg'])
    expect(m.finishes).toEqual([{ code: 'SYN#MBL', url: 'https://vn.toto.com/wp-content/uploads/2024/02/syn-mbl.jpg' }])
    expect(m.description.map((i) => [i.url.split('/').pop(), i.role])).toEqual([['ban-ve-2d-syn.jpeg', 'technical'], ['syn-lifestyle.jpeg', 'description']])
    expect(m.documents.map((d) => d.label)).toEqual(['Thông số kỹ thuật', 'Bản vẽ 2D'])
    expect(m.documents.map((d) => docType(d.label))).toEqual(['spec_sheet', 'cad_2d'])
  })
  it('INAX: the main image once (thumbnail repeats it), drawing vs photo from the manufacturer alt text, empty document links kept as empty', () => {
    const m = mediaInax(INAX_MEDIA)
    expect(m.main.map((i) => i.url.split('/').pop())).toEqual(['SYN.png'])
    expect(m.description.map((i) => [i.url.split('/').pop(), i.role])).toEqual([['syn-1.png', 'description'], ['SYN.png', 'technical']])
    expect(m.documents).toEqual([{ kind: 'CAD Files', label: 'SYN', url: null }, { kind: 'Spec Files', label: 'SYN', url: 'https://drive.google.com/file/d/abc/view' }])
    expect(m.documents.map((d) => docType(d.kind))).toEqual(['cad_2d', 'spec_sheet'])
  })
})
