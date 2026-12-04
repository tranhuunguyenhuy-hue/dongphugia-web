// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { legacyFacetDictionaryPatches, legacyFacetValues } from './legacy-facets.mjs'
import { encodePayload } from '../handoff/ingest-payload.mjs'

const fixture={brand:'INAX',market:'VN',code:'FIXTURE',type48:'T01',exactIdentity:true,
  specs:{'Kiểu thoát':'Thoát sàn','Loại nắp':'Nắp đóng êm'},occupiedKeys:['toilet_seat_kind'],
  legacyId:17,sourceSha:'a'.repeat(64)}

describe('applicable exact legacy facets', () => {
  it('preserves source text and existing stronger fields', () => {
    expect(legacyFacetValues(fixture)).toMatchObject([{
      key:{mfr_code:'FIXTURE',attribute_key:'toilet_outlet_form',source:'dpg_legacy'},
      payload:{state:'known',value_text:'thoat_san',raw_text:'Thoát sàn',evidence:{legacy_product_id:17}},
    }])
  })
  it('requires exact identity and refuses a compound or unrelated value', () => {
    expect(legacyFacetValues({...fixture,exactIdentity:false})).toEqual([])
    expect(legacyFacetValues({...fixture,type48:'T05',specs:{'Tính năng bồn tắm':'Massage thuỷ lực Massage sục khí'}})).toEqual([])
    expect(legacyFacetValues({...fixture,type48:'T04.01',specs:{'Vị trí lắp vòi':'Trên bồn'}})).toEqual([])
  })
  it('passes the existing dictionary and value-patch contract', () => {
    const patches=[...legacyFacetDictionaryPatches(),{kind:'attribute_value',label:'legacy-facet-fixture',version:'v1',rows:legacyFacetValues(fixture)}]
    expect(encodePayload({schema:'catalogue-ingest/1',label:'ca647-p1b-fixture',producer:'codex',patches}).sha256).toHaveLength(64)
  })
})
