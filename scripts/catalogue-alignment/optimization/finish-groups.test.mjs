// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { assessFinishGroup } from './finish-groups.mjs'

const first = {
  brand: 'TOTO', market: 'VN', code: 'FIXTURE#XW', product_key: 'fixture-white',
  type48: 'T04.01', kind: 'item', lifecycle: 'current', status: 'active',
  exact_link: true, identity_conflict: false, legacy_variant_type: 'color', legacy_variant_group: 'fixture-family',
  normalized_model_title: 'vòi chậu fixture', structure_digest: 'a'.repeat(64),
  card_public: true, exact_image: true, has_commercial_action: true, finish_label: 'Trắng',
}
const sibling = {
  ...first, code: 'FIXTURE#MBL', product_key: 'fixture-black', status: 'held', card_public: false, finish_label: 'Đen mờ',
  source_card_option_count: 1,
  route_qa: { canonical: 'fixture-white', exact_code: 'FIXTURE#MBL', evidence_sha256: 'b'.repeat(64) },
}

describe('D16 finish group evidence', () => {
  it('accepts a corroborated DPG family without manufacturer proof and picks the existing public Card', () => {
    expect(assessFinishGroup([sibling, first])).toMatchObject({
      state: 'candidate', origin: 'DPG-derived', canonical: 'fixture-white', moving: [{ code: 'FIXTURE#MBL', from: 'fixture-black' }],
    })
  })
  it('rejects code-only, configuration and unverifiable canonical routes', () => {
    expect(assessFinishGroup([first, { ...sibling, legacy_variant_group: null }]).reason).toBe('insufficient_corroboration')
    expect(assessFinishGroup([first, { ...sibling, legacy_variant_type: 'configuration' }]).reason).toBe('separate_configuration')
    expect(assessFinishGroup([first, { ...sibling, route_qa: null }]).reason).toBe('route_or_source_card_unverified')
    expect(assessFinishGroup([first, { ...sibling, exact_image: false }]).reason).toBe('option_display_or_commerce')
  })
  it('supports separate INAX finish codes and never groups kitchen/parts', () => {
    const a = { ...first, brand: 'INAX', code: 'FIXTURE/BW1' }
    const b = { ...sibling, brand: 'INAX', code: 'FIXTURE/BKG', route_qa: { ...sibling.route_qa, exact_code: 'FIXTURE/BKG' } }
    expect(assessFinishGroup([a, b]).state).toBe('candidate')
    expect(assessFinishGroup([{ ...a, type48: 'T10.01' }, { ...b, type48: 'T10.01' }]).state).toBe('held')
  })
})
