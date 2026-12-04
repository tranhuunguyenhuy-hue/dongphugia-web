import { TYPES } from '../../../supabase/functions/_shared/catalogue/taxonomy-48.mjs'
import { encodePayload } from '../handoff/ingest-payload.mjs'
import { INGEST_SCHEMA, validateItem } from '../target/m2-ingest.mjs'
import { matchR2 } from './r2.mjs'

const typeIds = new Set(TYPES.map(({ id }) => id))
const sha256 = /^[a-f0-9]{64}$/
const productKey = ({ brand, market, product_key }) => JSON.stringify([brand, market, product_key])

// Evidence comes from a private TEST snapshot joined on unique exact/adapter links.
// subtype_types retains every distinct S result. Single-signal proposals require a
// separate reviewed record pinned by digest before they can enter a package.
function assess(row) {
  if (!['INAX', 'TOTO'].includes(row.brand) || row.market !== 'VN' || row.lifecycle !== 'current') return 'out_of_scope'
  if (row.type48 !== null) return 'not_untyped'
  if (row.identity_verified !== true || row.commercial_verified !== true) return 'evidence_pending'
  const title = matchR2(row.title)
  if (title?.excluded) return 'out_of_scope'
  const subtype = [...new Set(row.subtype_types)]
  if (subtype.some((type) => !typeIds.has(type))) return 'type_invalid'
  if (subtype.length > 1 || (title && subtype.length && title.type48 !== subtype[0])) return 'type_conflict'
  const type48 = title?.type48 ?? subtype[0]
  if (!type48) return 'no_evidence'
  const part = type48.startsWith('T10.')
  if (!(part ? row.kind === 'part' : ['item', 'set'].includes(row.kind))) return 'kind_conflict'
  if (type48 === 'T03.03' && row.kind !== 'set') return 'kind_conflict'
  if (!(title && subtype.length) && !(row.review?.type48 === type48 && sha256.test(row.review?.evidence_sha256 ?? ''))) {
    return 'review_required'
  }
  return { type48, r2_rule: title?.rule ?? null, subtype_types: subtype }
}

export function planTaxonomy(rows, { label, batchSize = 50 } = {}) {
  if (!/^ca647-p0b-[a-z0-9-]{1,40}$/.test(label ?? '')) throw new Error('LABEL_REQUIRED')
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 50) throw new Error('BATCH_SIZE_INVALID')
  const ordered = [...rows].sort((a, b) =>
    Number(a.kind === 'part') - Number(b.kind === 'part') ||
    Number(b.brand === 'INAX') - Number(a.brand === 'INAX') ||
    (productKey(a) < productKey(b) ? -1 : productKey(a) > productKey(b) ? 1 : 0))
  const seen = new Set()
  const accepted = []
  const held = []
  for (const row of ordered) {
    const key = productKey(row)
    if (seen.has(key)) throw new Error('DUPLICATE_PRODUCT_KEY')
    seen.add(key)
    if (!Array.isArray(row.subtype_types)) throw new Error('SUBTYPE_EVIDENCE_REQUIRED')
    const decision = assess(row)
    if (typeof decision === 'string') {
      held.push({ key, reason: decision })
      continue
    }
    const item = { brand: row.brand, market: row.market, product: { product_key: row.product_key, type48: decision.type48, expected_type48: null } }
    if (validateItem(item).length) {
      held.push({ key, reason: 'invalid_item' })
      continue
    }
    accepted.push({ item, evidence: decision, review: row.review ?? null })
  }
  const batches = []
  for (let offset = 0; offset < accepted.length; offset += batchSize) {
    const cohort = accepted.slice(offset, offset + batchSize)
    const payload = {
      schema: INGEST_SCHEMA, producer: 'codex',
      label: `${label}-${String(batches.length + 1).padStart(3, '0')}`,
      items: cohort.map(({ item }) => item),
    }
    batches.push({ ...encodePayload(payload), evidence: cohort.map(({ evidence, review }) => ({ ...evidence, review })) })
  }
  return { batches, held }
}
