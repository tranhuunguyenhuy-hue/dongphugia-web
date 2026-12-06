// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { serveTestCatalogue } from './ca-test-catalogue'
import { createPublicPgClient } from './public-db'

vi.mock('./public-db', () => ({ createPublicPgClient: vi.fn() }))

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

  it('returns variants only after resolving a single eligible code', async () => {
    const sibling = { ...option, sku_id: '43', mfr_code: 'EXAMPLE#B' }
    const read = vi.fn(async () => [{ ...option, selected: true }, sibling])
    const response = await serveTestCatalogue(new Request(base + 'code=EXAMPLE%23A&brand=TOTO&detail=1'), binding, read)
    expect(read).toHaveBeenCalledWith({ code: 'EXAMPLE#A', brand: 'TOTO', detail: true }, binding)
    expect(await response.json()).toMatchObject({ option: { code: 'EXAMPLE#A' }, variants: [{ code: 'EXAMPLE#A' }, { code: 'EXAMPLE#B' }] })

    const ambiguous = await serveTestCatalogue(new Request(base + 'code=ALIAS&detail=1'), binding, async () => [option, sibling])
    expect(ambiguous.status).toBe(409)
    expect(await ambiguous.json()).toMatchObject({ error: 'AMBIGUOUS_CODE', choices: [{ code: 'EXAMPLE#A' }, { code: 'EXAMPLE#B' }] })
  })

  it('uses the canonical type ids including split subtypes and returns Card totals', async () => {
    const read = vi.fn(async () => [{ ...option, total_cards: 54 }])
    const response = await serveTestCatalogue(new Request(base + 'type=T10.14a&page=2'), binding, read)
    expect(await response.json()).toMatchObject({ total_cards: 54, page_size: 24 })
    expect((await serveTestCatalogue(new Request(base + 'type=T10.14'), binding, read)).status).toBe(400)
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


describe('P06-A transaction cleanup regression', () => {
  it.each([false, true])('rolls back before ending the client (query failure: %s)', async (failure) => {
    const calls: string[] = []
    const client = {
      connect: vi.fn(async () => { calls.push('CONNECT') }),
      query: vi.fn(async (sql: string) => {
        if (sql === 'ROLLBACK') { calls.push('ROLLBACK'); return { rows: [] } }
        if (sql.includes('AS approved')) return { rows: [{ approved: true }] }
        if (sql.includes('FROM dpg_catalog.public_code_lookup')) {
          if (failure) throw new Error('synthetic query failure')
          return { rows: [{ sku_id: '42', product_id: '11' }] }
        }
        if (sql.includes('FROM dpg_catalog.public_option')) return { rows: [option] }
        return { rows: [] }
      }),
      end: vi.fn(async () => { calls.push('END') }),
    }
    vi.mocked(createPublicPgClient).mockResolvedValueOnce(client as unknown as Awaited<ReturnType<typeof createPublicPgClient>>)
    const response = await serveTestCatalogue(new Request(base + 'code=EXAMPLE'), binding)
    expect(response.status).toBe(failure ? 503 : 200)
    expect(calls).toEqual(['CONNECT', 'ROLLBACK', 'END'])
  })
})
