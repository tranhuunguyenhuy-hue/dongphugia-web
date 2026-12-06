// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { serveTestCatalogue } from './ca-test-catalogue'

const base = 'https://example.invalid/api/catalogue/options?'
const binding = { connectionString: 'postgresql://test-hyperdrive.invalid/postgres' }
const option = {
  sku_id: '42', product_id: '11', brand: 'TOTO', market: 'VN', mfr_code: 'EXAMPLE#A', name: 'Synthetic option',
  product_key: 'test-card', type48: 'T04.01', option_label: null, price: null, list_price: null,
  sale_price: null, price_basis: null, can_buy: false, can_quote: true, can_index: false,
  image_url: 'https://dpg-media-staging.b-cdn.net/test.jpg', image_state: 'delivered',
}

describe('P06-A CA TEST option reader', () => {
  it('uses the existing server-side TEST Hyperdrive binding and fails closed without it', async () => {
    const read = vi.fn(async () => [option])
    const available = await serveTestCatalogue(new Request(base + 'code=EXAMPLE'), binding, read)
    expect(available.status).toBe(200)
    expect(read).toHaveBeenCalledWith({ code: 'EXAMPLE', brand: null }, binding)

    const unavailableRead = vi.fn(async () => [option])
    const unavailable = await serveTestCatalogue(new Request(base + 'code=EXAMPLE'), undefined, unavailableRead)
    expect(unavailable.status).toBe(503)
    expect(unavailableRead).not.toHaveBeenCalled()
  })

  it('keeps exact suffix, nullable price and label, and does not claim image attribution', async () => {
    const read = vi.fn(async () => [option])
    const response = await serveTestCatalogue(new Request(base + 'code=example%20%23a&brand=TOTO'), binding, read)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(read).toHaveBeenCalledWith({ code: 'EXAMPLE#A', brand: 'TOTO' }, binding)
    expect(await response.json()).toMatchObject({ option: {
      sku_id: '42', card_id: '11', code: 'EXAMPLE#A', price: null, label: null, can_buy: false, can_quote: true,
      media: { state: 'delivered', option_attribution: 'unverified' },
    } })
  })

  it('preserves manufacturer punctuation and letters in lookup keys', async () => {
    const read = vi.fn(async () => [])
    const query = new URLSearchParams({ code: 'B-2557-VN@401(chân chậu)', brand: 'INAX' })
    const response = await serveTestCatalogue(new Request(base + query), binding, read)
    expect(response.status).toBe(404)
    expect(read).toHaveBeenCalledWith({ code: 'B-2557-VN@401(CHÂNCHẬU)', brand: 'INAX' }, binding)
  })

  it('distinguishes ambiguity, absent/held and unavailable without leaking internals', async () => {
    const request = new Request(base + 'code=EXAMPLE')
    for (const [rows, status] of [[[], 404], [[option, { ...option, sku_id: '43' }], 409]] as const) {
      expect((await serveTestCatalogue(request, binding, async () => [...rows])).status).toBe(status)
    }
    const read = vi.fn(async () => { throw new Error('synthetic private detail') })
    expect((await serveTestCatalogue(request, undefined, read)).status).toBe(503)
    expect(read).not.toHaveBeenCalled()
    const failed = await serveTestCatalogue(request, binding, read)
    expect(failed.status).toBe(503)
    expect(await failed.json()).toEqual({ error: 'CATALOGUE_UNAVAILABLE' })
    const head = await serveTestCatalogue(new Request(request, { method: 'HEAD' }), undefined)
    expect(head.status).toBe(503)
    expect(await head.text()).toBe('')
  })

  it('allows only typed available filters and passes one selection to the reader', async () => {
    const read = vi.fn(async () => [option])
    const browse = await serveTestCatalogue(new Request(base + 'type=T04.01&brand=TOTO&eligibility=quote-only&min_price=1000&max_price=9000&page=2'), binding, read)
    expect(browse.status).toBe(200)
    expect(read).toHaveBeenCalledWith({ type: 'T04.01', brand: 'TOTO', eligibility: 'quote-only', minPrice: 1000, maxPrice: 9000, offset: 24 }, binding)
    expect(await browse.json()).toMatchObject({ cards: [{ id: '11', option: { sku_id: '42' } }] })
    expect((await serveTestCatalogue(new Request(base + 'type=T04.01&finish=black'), binding, read)).status).toBe(400)
    expect((await serveTestCatalogue(new Request(base + 'type=T04.01&min_price=9000&max_price=1000'), binding, read)).status).toBe(400)
    expect((await serveTestCatalogue(new Request(base + 'code=A&code=B'), binding, read)).status).toBe(400)
  })
})
