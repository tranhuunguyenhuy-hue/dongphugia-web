import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { describe, expect, it } from 'vitest'
import { DesignCatalogueCard, displayName, shortName } from './catalogue-card'

describe('approved Product Card binding', () => {
  it('does not repeat the brand or code that the card shows separately', () => {
    expect(displayName('Bồn cầu TOTO CS302DE2#W hai khối', 'TOTO', 'CS302DE2#W')).toBe('Bồn cầu hai khối')
    expect(displayName('TOTO', 'TOTO', 'X')).toBe('TOTO')
  })

  it('shortens long names at a word boundary', () => {
    const long = 'Bồn cầu '.repeat(20).trim()
    const short = shortName(long)
    expect(Array.from(short).length).toBeLessThanOrEqual(76)
    expect(short.endsWith('…')).toBe(true)
    expect(shortName('Bồn cầu')).toBe('Bồn cầu')
  })

  it('renders the approved structure for a priced, imaged option', () => {
    const html = renderToStaticMarkup(createElement(DesignCatalogueCard, {
      item: { href: '/danh-muc?brand=TOTO&code=A%23B', name: 'Bồn cầu A', sku: 'A#B1234', brand: 'TOTO', image: 'https://cdn.example/a.jpg', price: 1234000 },
    }))
    expect(html).toContain('<div class="pl-cell"><article class="pl-card"')
    expect(html).toContain('class="pl-photo"')
    expect(html).toContain('<img src="https://cdn.example/a.jpg"')
    expect(html).toContain('class="pl-name"')
    expect(html).toContain('<strong>')
    expect(html).not.toContain('ca-card')
  })

  it('keeps unknown price as the contact label and never invents specs, sale or voucher fields', () => {
    const html = renderToStaticMarkup(createElement(DesignCatalogueCard, {
      item: { href: '/x', name: 'Sản phẩm', sku: 'SKU12345', brand: null, image: null, price: null },
    }))
    expect(html).toContain('Liên hệ báo giá')
    expect(html).toContain('Chưa có ảnh')
    expect(html).not.toMatch(/pl-spec|pl-voucher|pl-sale-flag|pl-swatch|<del>/)
  })
})
