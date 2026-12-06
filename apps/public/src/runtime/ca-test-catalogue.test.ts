// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { serveTestCatalogue } from './ca-test-catalogue'
import { testConnection } from '../config/ca-test-connection.mjs'

const direct = 'db.uybumsnyqpwcidjxmfsv.supabase.co'
const base = 'https://example.invalid/api/catalogue/options?'
const option = {
  sku_id: '42', product_id: '11', brand: 'TOTO', market: 'VN', mfr_code: 'EXAMPLE#A', name: 'Synthetic option',
  product_key: 'test-card', type48: 'T04.01', option_label: null, price: null, list_price: null,
  sale_price: null, price_basis: null, can_buy: false, can_quote: true, can_index: false,
  image_url: 'https://dpg-media-staging.b-cdn.net/test.jpg', image_state: 'delivered',
}

describe('P06-A CA TEST option reader', () => {
  it('requires the exact TEST target, named reader login and certificate validation', () => {
    const ok = testConnection(`postgresql://ca_reader:example@${direct}/postgres`)
    expect(ok.login).toBe('ca_reader')
    expect(ok.config.ssl).toEqual({ rejectUnauthorized: true })
    const pooled = testConnection('postgresql://ca_reader.uybumsnyqpwcidjxmfsv:example@aws-0-ap-southeast-1.pooler.supabase.com/postgres')
    expect(pooled.login).toBe('ca_reader')
    for (const uri of [
      `postgresql://postgres:example@${direct}/postgres`,
      `postgresql://ca_reader:example@${direct}/postgres?sslmode=disable`,
      'postgresql://ca_reader:example@db.other.supabase.co/postgres',
      'postgresql://ca_reader.other:example@aws-0-ap-southeast-1.pooler.supabase.com/postgres',
    ]) expect(() => testConnection(uri)).toThrow('CA_TEST_CONNECTION_REJECTED')
  })

  it('keeps exact suffix, nullable price and label, and does not claim image attribution', async () => {
    const read = vi.fn(async () => [option])
    const response = await serveTestCatalogue(new Request(base + 'code=example%20%23a&brand=TOTO'), 'synthetic', read)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(read).toHaveBeenCalledWith({ code: 'EXAMPLE#A', brand: 'TOTO' }, 'synthetic')
    expect(await response.json()).toMatchObject({ option: {
      sku_id: '42', card_id: '11', code: 'EXAMPLE#A', price: null, label: null, can_buy: false, can_quote: true,
      media: { state: 'delivered', option_attribution: 'unverified' },
    } })
  })

  it('preserves manufacturer punctuation and letters in lookup keys', async () => {
    const read = vi.fn(async () => [])
    const query = new URLSearchParams({ code: 'B-2557-VN@401(chân chậu)', brand: 'INAX' })
    const response = await serveTestCatalogue(new Request(base + query), 'synthetic', read)
    expect(response.status).toBe(404)
    expect(read).toHaveBeenCalledWith({ code: 'B-2557-VN@401(CHÂNCHẬU)', brand: 'INAX' }, 'synthetic')
  })

  it('distinguishes ambiguity, absent/held and unavailable without leaking internals', async () => {
    const request = new Request(base + 'code=EXAMPLE')
    for (const [rows, status] of [[[], 404], [[option, { ...option, sku_id: '43' }], 409]] as const) {
      expect((await serveTestCatalogue(request, 'synthetic', async () => [...rows])).status).toBe(status)
    }
    const read = vi.fn(async () => { throw new Error('synthetic private detail') })
    expect((await serveTestCatalogue(request, undefined, read)).status).toBe(503)
    expect(read).not.toHaveBeenCalled()
    const failed = await serveTestCatalogue(request, 'synthetic', read)
    expect(failed.status).toBe(503)
    expect(await failed.json()).toEqual({ error: 'CATALOGUE_UNAVAILABLE' })
    const head = await serveTestCatalogue(new Request(request, { method: 'HEAD' }), undefined)
    expect(head.status).toBe(503)
    expect(await head.text()).toBe('')
  })

  it('allows only typed available filters and passes one selection to the reader', async () => {
    const read = vi.fn(async () => [option])
    const browse = await serveTestCatalogue(new Request(base + 'type=T04.01&brand=TOTO&eligibility=quote-only&min_price=1000&max_price=9000&page=2'), 'synthetic', read)
    expect(browse.status).toBe(200)
    expect(read).toHaveBeenCalledWith({ type: 'T04.01', brand: 'TOTO', eligibility: 'quote-only', minPrice: 1000, maxPrice: 9000, offset: 24 }, 'synthetic')
    expect(await browse.json()).toMatchObject({ cards: [{ id: '11', option: { sku_id: '42' } }] })
    expect((await serveTestCatalogue(new Request(base + 'type=T04.01&finish=black'), 'synthetic', read)).status).toBe(400)
    expect((await serveTestCatalogue(new Request(base + 'type=T04.01&min_price=9000&max_price=1000'), 'synthetic', read)).status).toBe(400)
    expect((await serveTestCatalogue(new Request(base + 'code=A&code=B'), 'synthetic', read)).status).toBe(400)
  })
})
