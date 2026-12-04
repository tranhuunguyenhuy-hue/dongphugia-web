// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { matchR2 } from './r2.mjs'
import { planTaxonomy } from './p0b-taxonomy.mjs'

const row = (overrides = {}) => ({
  brand: 'INAX', market: 'VN', product_key: 'FIXTURE-A', type48: null, kind: 'set',
  lifecycle: 'current', title: 'Bộ tủ chậu treo tường', subtype_types: ['T03.03'],
  identity_verified: true, commercial_verified: true, ...overrides,
})
const options = { label: 'ca647-p0b-fixture' }

describe('CA-DI02 guarded type fill', () => {
  it('splits R2 rule 63 and normalizes decomposed Vietnamese', () => {
    expect(matchR2('  Bộ tủ chậu  '.normalize('NFD'))).toEqual({ rule: '63a', type48: 'T03.03' })
    expect(matchR2('Tủ lavabo')).toEqual({ rule: '63b', type48: 'T03.02' })
    expect(matchR2('Vòi bếp')).toEqual({ excluded: true })
  })

  it('holds contradictions, unreviewed single signals and existing types', () => {
    const plan = planTaxonomy([
      row(),
      row({ product_key: 'FIXTURE-B', subtype_types: ['T03.02'] }),
      row({ product_key: 'FIXTURE-C', subtype_types: [] }),
      row({ product_key: 'FIXTURE-D', type48: 'T03.03' }),
      row({ product_key: 'FIXTURE-E', kind: 'item' }),
      row({ product_key: 'FIXTURE-F', identity_verified: false }),
    ], options)
    expect(plan.held.map(({ reason }) => reason)).toEqual([
      'type_conflict', 'review_required', 'not_untyped', 'kind_conflict', 'evidence_pending',
    ])
    expect(JSON.parse(plan.batches[0].text).items).toEqual([
      { brand: 'INAX', market: 'VN', product: { product_key: 'FIXTURE-A', type48: 'T03.03', expected_type48: null } },
    ])
  })

  it('keeps a reviewed single-signal fill bounded and rejects duplicate identities', () => {
    const manual = row({ product_key: 'FIXTURE-B', brand: 'TOTO', subtype_types: [],
      review: { type48: 'T03.03', evidence_sha256: 'a'.repeat(64) } })
    const result = planTaxonomy([manual, row()], { ...options, batchSize: 1 })
    expect(result.batches.map(({ text }) => JSON.parse(text).items[0].brand)).toEqual(['INAX', 'TOTO'])
    expect(result.batches).toEqual(planTaxonomy([row(), manual], { ...options, batchSize: 1 }).batches)
    expect(() => planTaxonomy([row(), row()], options)).toThrow('DUPLICATE_PRODUCT_KEY')
  })
})
