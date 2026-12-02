// @vitest-environment node
// Project CA (#618): contract tests for the Codex enrichment handoff (no database, no network).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { dpgDocClass, dpgImageClass, docHostClass, queueEntry } from './build-handoff.mjs'
import { itemIndex, validateProposals } from './validate-proposals.mjs'

const dir = new URL('../../../docs/project-ca/handoff/examples/', import.meta.url)
const read = (f) => readFileSync(new URL(f, dir), 'utf8')
const items = itemIndex(read('items.sample.jsonl'))
const base = JSON.parse(read('proposals.example.jsonl').split('\n')[0])
const check = (patch) => validateProposals(JSON.stringify({ ...base, ...patch }), items)
const codes = (r) => r.errors.map((e) => e.code)

describe('output contract: Codex enrichment proposals', () => {
  it('the committed example passes against the committed sample items', () => {
    expect(validateProposals(read('proposals.example.jsonl'), items)).toEqual({ ok: true, errors: [] })
  })
  it('keys must exist and be at the right level (brand|market|manufacturer code)', () => {
    expect(codes(check({ key: 'TOTO|VN|NOPE' }))).toContain('UNKNOWN_KEY')
    expect(codes(check({ key: 'TOTO|VN|MS885DW25' }))).toContain('WRONG_LEVEL') // a Card key for an option-level fact
  })
  it('only allowed fields; proposals are never self-accepted; no extra properties', () => {
    expect(codes(check({ field: 'price' }))).toContain('FIELD_NOT_ALLOWED')
    expect(codes(check({ status: 'accepted' }))).toContain('STATUS_MUST_BE_PROPOSED')
    expect(codes(check({ extra: 1 }))).toContain('UNKNOWN_PROPERTY')
    expect(codes(check({ source_authority: 'guess' }))).toContain('SOURCE_AUTHORITY')
  })
  it('evidence is mandatory and nothing is inferred: a high-confidence value must appear in the quote', () => {
    expect(codes(check({ evidence: { ...base.evidence, url: 'http://x.example/p' } }))).toContain('EVIDENCE_URL')
    expect(codes(check({ evidence: { ...base.evidence, quote: null } }))).toContain('EVIDENCE_QUOTE_REQUIRED')
    expect(codes(check({ evidence: { ...base.evidence, retrieved_on: '02/12/2026' } }))).toContain('EVIDENCE_DATE')
    expect(codes(check({ proposed_value: '320 mm' }))).toContain('HIGH_CONFIDENCE_VALUE_NOT_IN_QUOTE')
    expect(check({ proposed_value: '320 mm', confidence: 'low' }).ok).toBe(true) // allowed, but not high confidence
    expect(codes(check({ evidence: undefined }))).toContain('MISSING_PROPERTY')
  })
  it('assets must be https with a role; taxonomy proposals use one of the 48 types', () => {
    expect(codes(check({ field: 'image', proposed_value: { url: 'ftp://x', role: 'photo' } }))).toContain('ASSET_URL_NOT_HTTPS')
    expect(codes(check({ field: 'image', proposed_value: { url: 'https://x.example/a.png', role: 'banner' }, evidence: { ...base.evidence, quote: null } }))).toContain('IMAGE_ROLE')
    const card = JSON.parse(JSON.stringify(base)); card.key = 'TOTO|VN|MS885DW25'; card.field = 'type48'
    expect(validateProposals(JSON.stringify({ ...card, proposed_value: 'T99' }), items).errors.map((e) => e.code)).toContain('TYPE48_UNKNOWN')
    expect(validateProposals(JSON.stringify({ ...card, proposed_value: 'T01', evidence: { ...card.evidence, quote: 'Bàn cầu 1 khối' }, confidence: 'medium' }), items).ok).toBe(true)
  })
  it('duplicate (key, field) pairs and duplicate ids are rejected', () => {
    const line = JSON.stringify(base)
    const r = validateProposals(`${line}\n${line}`, items)
    expect(codes(r)).toEqual(expect.arrayContaining(['PROPOSAL_ID_DUPLICATE', 'DUPLICATE_KEY_FIELD']))
  })
})

const opt = (over = {}) => ({ key: 'X|VN|A', status: 'active', held_reason: null, essential_missing: [], essential_from_dpg: [], has_specs: true, has_media: true, description_chars: 10, dimensions: '1x1', dpg_price_available: true, ready: true, ...over })
const card = (over = {}, options = [opt()]) => ({ key: 'X|VN|A', brand: 'X', kind: 'item', type48_hint: 'T01', options, ...over })

describe('quality queue: deterministic priorities, nothing inferred', () => {
  it('ready Cards are optional-only; kitchen items are out of scope', () => {
    expect(queueEntry(card())).toMatchObject({ ready: true, priority: 6, blockers: [] })
    expect(queueEntry(card({ kind: 'kitchen_out_of_scope' }))).toBeNull()
  })
  it('an essential fact stated by the matched DPG row is not a blocker; one stated nowhere is an enrichable blocker', () => {
    const covered = queueEntry(card({}, [opt({ essential_missing: ['rough_in'], essential_from_dpg: ['rough_in'], ready: true })]))
    expect(covered.blockers).toEqual([])
    const gap = queueEntry(card({}, [opt({ essential_missing: ['rough_in', 'install_form'], essential_from_dpg: ['rough_in'], ready: false })]))
    expect(gap).toMatchObject({ priority: 1, priority_label: 'enrichable-blocker' })
    expect(gap.blockers[0]).toMatchObject({ class: 'enrich', field: 'essential_facts', missing: ['install_form'] })
  })
  it('held, ambiguous, placeholder-only, unassigned and part Cards are separated from enrichable gaps', () => {
    expect(queueEntry(card({}, [opt({ status: 'held', held_reason: 'ambiguous_code', ready: false })])).blockers[0]).toMatchObject({ class: 'identity', reason: 'ambiguous_code' })
    expect(queueEntry(card({}, [])).blockers[0]).toMatchObject({ class: 'identity', reason: 'placeholder_only' })
    expect(queueEntry(card({ type48_hint: null }, [opt({ ready: false })]))).toMatchObject({ priority_label: 'needs-decision' })
    expect(queueEntry(card({ kind: 'part' }, [opt({ ready: false })]))).toMatchObject({ priority_label: 'needs-review' })
  })
})

describe('manifest helpers', () => {
  it('classifies DPG images and documents and hosts without network access', () => {
    expect(dpgImageClass('https://x/a-avt.jpg')).toBe('primary')
    expect(dpgImageClass('https://x/a-htt-3.jpg')).toBe('showroom_photo')
    expect(dpgImageClass('https://x/dang-cap-nhat.png')).toBe('placeholder')
    expect(dpgDocClass('Thông số kỹ thuật', 'a.pdf')).toBe('spec_sheet')
    expect(dpgDocClass('Catalog phụ kiện', 'a.pdf')).toBe('shared_catalog')
    expect(docHostClass('~Hfoo.pdf')).toBe('third_party_hita')
    expect(docHostClass('https://drive.google.com/x')).toBe('google_drive')
    expect(docHostClass('https://vn.toto.com/a.pdf')).toBe('manufacturer')
    expect(docHostClass(null)).toBe('empty_slot')
  })
})
