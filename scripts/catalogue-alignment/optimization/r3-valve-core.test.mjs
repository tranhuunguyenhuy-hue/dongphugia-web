// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { valveCoreTypeFill } from './r3-valve-core.mjs'

const fixture = {
  brand: 'INAX', market: 'VN', lifecycle: 'current', type48: null, kind: 'item', sku_count: 1,
  exact_identity: true, identity_conflict: false, current_commerce_verified: true,
  legacy_subtype: 'linh-kien-sen', title: 'Lõi van sen', legacy_title: 'Lõi van vòi sen', product_key: 'FIXTURE',
}

describe('R3 valve core typing', () => {
  it('returns guarded type and kind only for exact corroborated shower parts', () => {
    expect(valveCoreTypeFill(fixture)).toEqual({
      brand: 'INAX', market: 'VN', product: {
        product_key: 'FIXTURE', type48: 'T10.12', expected_type48: null, kind: 'part', expected_kind: 'item',
      },
    })
  })
  it('holds electrical, toilet flush, ambiguous or unrelated records', () => {
    for (const change of [{ title: 'Lõi van điện từ' }, { legacy_subtype: 'van-xa-bon-cau' }, { sku_count: 2 },
      { type48: 'T10.04' }, { current_commerce_verified: false }, { legacy_title: 'Phụ tùng sen' }]) {
      expect(valveCoreTypeFill({ ...fixture, ...change })).toBeNull()
    }
  })
})
