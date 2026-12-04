// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { facetDictionaryPatches, normalizeTechnicalFacets, technicalFacetValueRows } from './technical-facets.mjs'
import { encodePayload } from '../handoff/ingest-payload.mjs'

const shower = (value_text, state = 'known') => ({ attribute_key: 'shower_function', value_text, state })

describe('Listing v1.0.1 technical facet axes', () => {
  it('uses only explicit recognized values and preserves their exact SKU locality', () => {
    expect(normalizeTechnicalFacets('T04.02', [shower('nóng lạnh; âm tường; không rõ')])).toEqual({
      water_temperature: 'nong_lanh', shower_installation: 'am_tuong',
    })
    expect(normalizeTechnicalFacets('T04.01', [{ attribute_key: 'water_type', state: 'known', value_text: 'cam_ung' }])).toEqual({
      faucet_control: 'cam_ung',
    })
    expect(normalizeTechnicalFacets('T04.01', [shower('nóng lạnh')])).toEqual({})
  })

  it('does not publish an ambiguous, unsupported or explicitly inapplicable axis', () => {
    expect(normalizeTechnicalFacets('T04.02', [shower('lạnh; nóng lạnh; cây')])).toEqual({ shower_installation: 'cay' })
    expect(normalizeTechnicalFacets('T04.02', [shower('lạnh'), shower(null, 'conflict')])).toEqual({})
    expect(normalizeTechnicalFacets('T04.02', [shower('lạnh', 'unknown'), shower('nhiệt độ', 'not_applicable')])).toEqual({})
    expect(normalizeTechnicalFacets('T04.07', [shower('lạnh')])).toEqual({})
  })

  it('pins exact option evidence and preserves occupied destination fields', () => {
    const input = {
      brand: 'TOTO', market: 'VN', mfr_code: 'FIXTURE-1', type48: 'T04.02',
      facts: [{ ...shower('nóng lạnh; âm tường'), source: 'official_pdf', id: '43' }],
      occupiedKeys: ['shower_installation'],
    }
    expect(technicalFacetValueRows(input)).toEqual([{
      key: { brand: 'TOTO', market: 'VN', mfr_code: 'FIXTURE-1', attribute_key: 'water_temperature', source: 'official_pdf' },
      payload: { state: 'known', value_text: 'nong_lanh', raw_text: 'nóng lạnh; âm tường',
        evidence: { derivation: 'ca647-p1a-v1', input_key: 'shower_function', input_fact_ids: ['43'] } },
    }])
  })

  it('uses the existing patch schema and only optional type-specific applicability', () => {
    const patches = facetDictionaryPatches()
    expect(patches[0].rows).toHaveLength(3)
    expect(patches[1].rows.every((r) => r.payload.requirement === 'display')).toBe(true)
    expect(encodePayload({ schema: 'catalogue-ingest/1', label: 'ca647-p1a-fixture', producer: 'codex', patches }).sha256).toMatch(/^[a-f0-9]{64}$/)
  })
})
