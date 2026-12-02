#!/usr/bin/env node
// Project CA (#618): checks a Codex enrichment proposals file against the output contract (docs/project-ca/handoff/OUTPUT_CONTRACT.md).
// It validates structure and evidence discipline only; it never writes anywhere and never decides whether a proposal is accepted.
//   node scripts/catalogue-alignment/handoff/validate-proposals.mjs --items items.jsonl --proposals proposals.jsonl
import { readFileSync } from 'node:fs'
import { TYPES } from '../taxonomy-48.mjs'

export const FIELDS = Object.freeze({
  'essential:install_form': { level: 'option', quote: true }, 'essential:rough_in': { level: 'option', quote: true }, 'essential:seat_kind': { level: 'option', quote: true },
  'essential:mounting': { level: 'option', quote: true }, 'essential:water_type': { level: 'option', quote: true }, 'essential:shower_function': { level: 'option', quote: true },
  dimensions: { level: 'option', quote: true }, spec_line: { level: 'option', quote: true }, description: { level: 'option', quote: true },
  image: { level: 'any', quote: false }, document: { level: 'any', quote: false },
  display_name: { level: 'card', quote: true }, type48: { level: 'card', quote: true },
})
const CONFIDENCE = new Set(['high', 'medium', 'low'])
const AUTHORITY = new Set(['manufacturer', 'dpg_existing', 'other_public'])
const TYPE_IDS = new Set(TYPES.map((t) => t.id))
const TOP = ['schema', 'proposal_id', 'key', 'field', 'proposed_value', 'evidence', 'confidence', 'status', 'rationale', 'source_authority']
const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim()

/** items: Map(key -> { level: 'card'|'option' }). Returns { ok, errors: [{line, proposal_id, code, detail}] }. */
export function validateProposals(text, items) {
  const errors = []
  const seen = new Set()
  const ids = new Set()
  const err = (line, id, code, detail = '') => errors.push({ line, proposal_id: id ?? null, code, detail })
  text.split('\n').forEach((raw, i) => {
    if (!raw.trim()) return
    const line = i + 1
    let p
    try { p = JSON.parse(raw) } catch { return err(line, null, 'NOT_JSON') }
    const id = p.proposal_id
    for (const k of Object.keys(p)) if (!TOP.includes(k)) err(line, id, 'UNKNOWN_PROPERTY', k)
    for (const k of TOP) if (!(k in p)) err(line, id, 'MISSING_PROPERTY', k)
    if (p.schema !== 'ca-handoff/1/proposal') err(line, id, 'SCHEMA', String(p.schema))
    if (typeof id !== 'string' || !/^[A-Za-z0-9._:-]{3,64}$/.test(id)) err(line, id, 'PROPOSAL_ID_INVALID')
    else if (ids.has(id)) err(line, id, 'PROPOSAL_ID_DUPLICATE')
    else ids.add(id)
    const target = items.get(p.key)
    if (!target) err(line, id, 'UNKNOWN_KEY', String(p.key)) // the stable key must be one that exists in items.jsonl: brand|market|manufacturer code
    const spec = FIELDS[p.field]
    if (!spec) err(line, id, 'FIELD_NOT_ALLOWED', String(p.field))
    else if (target && spec.level !== 'any' && spec.level !== target.level) err(line, id, 'WRONG_LEVEL', `${p.field} needs a ${spec.level} key`)
    if (spec && target) {
      const dupe = `${p.key}\u0000${p.field}`
      if (seen.has(dupe)) err(line, id, 'DUPLICATE_KEY_FIELD')
      seen.add(dupe)
    }
    if (p.proposed_value == null || p.proposed_value === '' || (typeof p.proposed_value === 'object' && !Object.keys(p.proposed_value).length)) err(line, id, 'VALUE_EMPTY')
    if (p.field === 'type48' && !TYPE_IDS.has(p.proposed_value)) err(line, id, 'TYPE48_UNKNOWN', String(p.proposed_value))
    if (p.field === 'image' || p.field === 'document') {
      const v = p.proposed_value
      if (!v || typeof v !== 'object' || !/^https:\/\//.test(v.url ?? '')) err(line, id, 'ASSET_URL_NOT_HTTPS')
      if (p.field === 'image' && !['photo', 'option', 'technical'].includes(v?.role)) err(line, id, 'IMAGE_ROLE')
    }
    const ev = p.evidence
    if (!ev || typeof ev !== 'object') err(line, id, 'EVIDENCE_MISSING')
    else {
      for (const k of Object.keys(ev)) if (!['url', 'doc_page', 'quote', 'retrieved_on'].includes(k)) err(line, id, 'EVIDENCE_UNKNOWN_PROPERTY', k)
      if (!/^https:\/\/[^\s]+$/.test(ev.url ?? '')) err(line, id, 'EVIDENCE_URL')
      if (!/^\d{4}-\d\d-\d\d$/.test(ev.retrieved_on ?? '')) err(line, id, 'EVIDENCE_DATE')
      if (ev.doc_page != null && !(Number.isInteger(ev.doc_page) && ev.doc_page > 0)) err(line, id, 'EVIDENCE_DOC_PAGE')
      if (spec?.quote && !(typeof ev.quote === 'string' && ev.quote.length >= 3 && ev.quote.length <= 240)) err(line, id, 'EVIDENCE_QUOTE_REQUIRED')
      // nothing is inferred: a high-confidence value must appear in the quoted evidence
      if (p.confidence === 'high' && typeof p.proposed_value === 'string' && spec?.quote && !norm(ev.quote ?? '').includes(norm(p.proposed_value))) err(line, id, 'HIGH_CONFIDENCE_VALUE_NOT_IN_QUOTE')
    }
    if (!CONFIDENCE.has(p.confidence)) err(line, id, 'CONFIDENCE')
    if (p.status !== 'proposed') err(line, id, 'STATUS_MUST_BE_PROPOSED') // acceptance belongs to the importer owner (Claude), never to the proposer
    if (!AUTHORITY.has(p.source_authority)) err(line, id, 'SOURCE_AUTHORITY')
    if (typeof p.rationale !== 'string' || p.rationale.length > 300) err(line, id, 'RATIONALE')
  })
  return { ok: errors.length === 0, errors }
}

export function itemIndex(itemsText) {
  const m = new Map()
  for (const l of itemsText.split('\n').filter(Boolean)) {
    const it = JSON.parse(l)
    m.set(it.key, { level: 'card' })
    for (const o of it.options ?? []) m.set(o.key, { level: 'option' })
  }
  return m
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : undefined }
  const r = validateProposals(readFileSync(arg('proposals'), 'utf8'), itemIndex(readFileSync(arg('items'), 'utf8')))
  console.log(JSON.stringify(r, null, 2))
  process.exit(r.ok ? 0 : 1)
}
