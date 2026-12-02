// Project CA (#618) M2.6: the importer's OWN content acceptance for rows another producer built. "Integrity PASS is not editorial PASS": a package can arrive with `status: approved` rows, but the
// lane never takes that on trust. Every incoming content row of a Codex package is re-judged here, with the same deterministic rules as the package builder (QA ranges, banned claims, exact code in the
// title, numeric claims, generic duplicate long text), against the catalogue the lane already holds. A row that fails is NEVER approved: it is staged as a DRAFT with the reasons in its evidence (and a
// field that breaks a table constraint is dropped, never written). The rules can only lower a status, never raise it. Counts and reasons only: no row content leaves this module.
import { BANNED_CLAIMS, QA, numbersIn } from '../handoff/m2-package.mjs'

export const ACCEPTANCE_VERSION = 'content-acceptance/1'
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const inRange = (s, [lo, hi]) => typeof s === 'string' && s.length >= lo && s.length <= hi
const quotesOf = (evidence) => [...(Array.isArray(evidence?.quotes) ? evidence.quotes : []), ...(typeof evidence?.quote === 'string' ? [evidence.quote] : [])].filter((q) => typeof q === 'string')

/**
 * Pure: judges one content payload. `duplicates` = how many OTHER Cards hold the identical long text; `factNumbers` = the numbers the catalogue itself states for the Card (official title, SKU specs and
 * dimensions, attribute values). Returns the (possibly lowered) payload, the failures and the numbers the catalogue could not corroborate.
 */
export function assessContent(p, { productKey, productTitle = '', duplicates = 0, factNumbers = new Set() }) {
  const failures = []
  const field = (name, range) => { const v = p[name] == null ? null : clean(p[name]); if (v !== null && !inRange(v, range)) { failures.push(`${name}_length`); return null } return v }
  const title = field('title', QA.title)
  const short = field('short_description', QA.short)
  const long = field('long_description', QA.long)
  const seoTitle = field('seo_title', QA.seoTitle)
  const seoDescription = field('seo_description', QA.seoDescription)
  const highlights = Array.isArray(p.highlights) ? p.highlights.map(clean).filter(Boolean).slice(0, QA.highlights[1]) : []
  const guide = p.selection_guide == null ? null : clean(p.selection_guide)
  const guideOk = guide !== null && guide.length <= QA.guide
  if (guide !== null && !guideOk) failures.push('selection_guide_length')
  const approving = p.status === 'approved'
  if (approving) {
    const missing = (v, name) => { if (v === null && !failures.includes(`${name}_length`)) failures.push(`${name}_missing`) } // a field already named for its length is not named twice
    missing(title, 'title'); missing(short, 'short_description'); missing(long, 'long_description'); missing(seoTitle, 'seo_title'); missing(seoDescription, 'seo_description')
    if (highlights.length < QA.highlights[0]) failures.push('no_highlights')
  }
  if (p.evidence?.review === 'source_limited_editorial') failures.push('source_limited')
  if (title !== null && !title.toLowerCase().includes(String(productKey).toLowerCase())) failures.push('title_missing_exact_code')
  if (long !== null && duplicates > 0) failures.push('generic_duplicate_long_description')
  const copy = [title, short, long, seoTitle, seoDescription, ...highlights, guideOk ? guide : ''].join(' ').toLowerCase()
  if (BANNED_CLAIMS.some((b) => copy.includes(b))) failures.push('unsupported_or_generic_claim')
  const evidenceNumbers = new Set([...factNumbers, ...quotesOf(p.evidence).flatMap((q) => [...numbersIn(q)]), ...numbersIn(`${productKey} ${productTitle} ${title ?? ''}`)])
  const unsupported = [...numbersIn([short, long, ...highlights, seoDescription, guideOk ? guide : ''].filter(Boolean).join(' '))].filter((n) => !evidenceNumbers.has(n))
  // The producer attests its own numeric QA against the real quotes (the quotes are not stored in the row). That attestation is kept, never trusted blindly: it must be explicit and the numbers it could not
  // corroborate against the catalogue are reported for the editorial sample. Without the attestation an uncorroborated number blocks approval.
  const attested = Array.isArray(p.evidence?.unsupported_numbers) && p.evidence.unsupported_numbers.length === 0 && Array.isArray(p.evidence?.qa_failures) && p.evidence.qa_failures.length === 0
  if (unsupported.length && !attested) failures.push('number_not_in_evidence')
  const all = [...new Set([...(Array.isArray(p.evidence?.qa_failures) ? p.evidence.qa_failures : []), ...failures])]
  const lowered = approving && all.length > 0
  const payload = {
    ...p, title, short_description: short, long_description: long, seo_title: seoTitle, seo_description: seoDescription, highlights: highlights.length ? highlights : null,
    selection_guide: guideOk ? guide : null, status: lowered ? 'draft' : p.status,
    evidence: { ...(p.evidence ?? {}), qa_failures: all, acceptance: ACCEPTANCE_VERSION },
  }
  return { payload, failures: all, lowered, uncorroborated: unsupported }
}

const PRODUCTS_SQL = `select id, brand, market, product_key, coalesce(official_title, display_name, '') as title from dpg_catalog.product`
const SKU_FACTS_SQL = `select product_id, string_agg(coalesce(specs::text, '') || ' ' || coalesce(dimensions::text, '') || ' ' || mfr_code, ' ') as t from dpg_catalog.sku group by product_id`
const ATTR_FACTS_SQL = `select s.product_id, string_agg(coalesce(v.raw_text, '') || ' ' || coalesce(v.value_text, ''), ' ') as t from dpg_catalog.attribute_value v join dpg_catalog.sku s on s.id = v.sku_id group by s.product_id`
const LONG_SQL = `select product_id, md5(regexp_replace(trim(long_description), '\\s+', ' ', 'g')) as h from dpg_catalog.content where long_description is not null`
const hashOf = (text) => text // the same normalisation as the SQL: whitespace collapsed; the hash itself is computed by PostgreSQL below

/** Judges every content row of a patch against the catalogue; returns the rows to stage (statuses can only go down) and counts by reason. */
export async function acceptContentRows(client, rows) {
  const products = new Map((await client.query(PRODUCTS_SQL)).rows.map((r) => [`${r.brand}|${r.market}|${r.product_key}`, r]))
  const facts = new Map()
  for (const r of [...(await client.query(SKU_FACTS_SQL)).rows, ...(await client.query(ATTR_FACTS_SQL)).rows]) facts.set(r.product_id, `${facts.get(r.product_id) ?? ''} ${r.t}`)
  const holders = new Map() // md5 of the long text -> Set of product ids that hold it now
  for (const r of (await client.query(LONG_SQL)).rows) holders.set(r.h, (holders.get(r.h) ?? new Set()).add(r.product_id))
  // the incoming long texts, hashed by PostgreSQL so both sides use one normalisation
  const incoming = rows.map((r) => (typeof r.payload.long_description === 'string' ? hashOf(r.payload.long_description) : null))
  const hashes = (await client.query(`select md5(regexp_replace(trim(t), '\\s+', ' ', 'g')) as h from unnest($1::text[]) as t`, [incoming.map((t) => t ?? '')])).rows.map((x) => x.h)
  const incomingBy = new Map()
  rows.forEach((r, i) => { if (incoming[i] === null) return; const p = products.get(`${r.key.brand}|${r.key.market ?? 'VN'}|${r.key.product_key}`); if (p) incomingBy.set(hashes[i], (incomingBy.get(hashes[i]) ?? new Set()).add(p.id)) })
  const summary = { rows: rows.length, approved_in: 0, approved_out: 0, lowered: 0, unresolved: 0, by_reason: {}, rows_with_uncorroborated_numbers: 0 }
  const out = rows.map((r, i) => {
    const product = products.get(`${r.key.brand}|${r.key.market ?? 'VN'}|${r.key.product_key}`)
    if (r.payload.status === 'approved') summary.approved_in++
    if (!product) { summary.unresolved++; if (r.payload.status === 'approved') summary.approved_out++; return r } // the engine rejects an unresolved key by itself
    const others = new Set([...(holders.get(hashes[i]) ?? []), ...(incomingBy.get(hashes[i]) ?? [])])
    others.delete(product.id)
    const a = assessContent(r.payload, { productKey: r.key.product_key, productTitle: product.title, duplicates: incoming[i] === null ? 0 : others.size, factNumbers: numbersIn(facts.get(product.id) ?? '') })
    if (a.lowered) summary.lowered++
    if (a.payload.status === 'approved') summary.approved_out++
    if (a.uncorroborated.length) summary.rows_with_uncorroborated_numbers++
    if (a.lowered) for (const f of a.failures) summary.by_reason[f] = (summary.by_reason[f] ?? 0) + 1
    return { ...r, payload: a.payload }
  })
  return { rows: out, summary }
}
