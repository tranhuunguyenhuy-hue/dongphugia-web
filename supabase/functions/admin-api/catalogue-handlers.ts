// Project CA (#618) M1.4: Admin API for the manufacturer-first catalogue `dpg_catalog` (TEST first). One responsibility: let an admin (1) upload the PRIVATE import
// bundle in chunks, (2) run one import stage per request, (3) roll back the latest batch, (4) read readiness and exceptions, (5) record or revoke a D12 exception.
// The importer itself is the shared module (supabase/functions/_shared/catalogue/import.mjs): the same code the local tests and the full-scale runs use.
// Database identity: the function connects as the platform login role and runs as the admin API role; ONLY inside a catalogue transaction it does
// `SET LOCAL ROLE dpg_catalog_rw` (SET-only membership, plan test-ca-m1-admin) and switches back before writing the audit row. Parameterised SQL only.
import { z } from 'zod'
import { ApiError, mapDatabaseError, requirePermission, type Context, type Db } from './core.ts'
import { audit, parseJson, validate } from './resource-handlers.ts'
import { importDpgImages, importOfficial, linkLegacy, rollbackBatch, selectMedia } from '../_shared/catalogue/import.mjs'

type Deps = { db: Db; /** test seam: the NOLOGIN writer role the catalogue transactions switch to (default dpg_catalog_rw) */ catalogueRole?: string }
type Result = { status: number; body: unknown }
type Row = Record<string, unknown>

export const BUNDLE_SCHEMA = 'ca-import/1'
const MAX_CHUNK_CHARS = 600_000 // mirrors the CHECK on dpg_catalog.import_stage.payload (and the API body cap)
const MAX_INFLATED_BYTES = 48 * 1024 * 1024
const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
const idInt = z.number().int().min(1).max(2_147_483_647)

export const STAGES = ['official-toto', 'official-inax', 'legacy-merge', 'dpg-images', 'media-selection'] as const
export type Stage = (typeof STAGES)[number]
export const IMAGE_SLICES = 8

/** Postgres text[] literal for a JS array: the importer passes arrays, and both drivers accept this form for text[] and bigint[] parameters. */
const literal = (value: unknown): unknown => (Array.isArray(value) ? `{${value.map((v) => `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')}}` : value)

/** Adapts the Db interface to the node-postgres style client the importer expects. The importer's own begin/commit/rollback map onto the surrounding transaction. */
export function importerClient(tx: Db) {
  const state = { rolledBack: false }
  return {
    state,
    client: {
      async query(text: string, params: unknown[] = []) {
        const verb = text.trim().toLowerCase()
        if (verb === 'begin' || verb === 'commit') return { rows: [], rowCount: 0 }
        if (verb === 'rollback') { state.rolledBack = true; return { rows: [], rowCount: 0 } }
        const rows = await tx.query<Row>(text, params.map(literal))
        return { rows, rowCount: rows.length }
      },
    },
  }
}
class NoChange extends Error {}

/** Runs `work` as dpg_catalog_rw inside one transaction and returns to the API role before the caller writes its audit row. */
async function asCatalogue<T>(deps: Deps, work: (tx: Db) => Promise<T>, after?: (tx: Db, result: T) => Promise<void>): Promise<T> {
  const role = deps.catalogueRole ?? 'dpg_catalog_rw'
  if (!/^[a-z_][a-z0-9_]*$/.test(role)) throw new ApiError(500, 'INTERNAL')
  try {
    return await deps.db.transaction(async (tx) => {
      const apiRole = (await tx.query<{ u: string }>('select current_user as u'))[0].u
      if (!/^[a-z_][a-z0-9_]*$/.test(apiRole)) throw new ApiError(500, 'INTERNAL')
      await tx.query(`set local role ${role}`)
      const result = await work(tx)
      await tx.query(`set local role ${apiRole}`)
      if (after) await after(tx, result)
      return result
    })
  } catch (error) {
    if (error instanceof ApiError) throw error
    const code = (error as { code?: string })?.code
    if (code === '42501' || code === '42P01' || code === '3F000') throw new ApiError(503, 'CATALOGUE_NOT_READY') // plan test-ca-m1-admin not applied here
    throw mapDatabaseError(error) ?? error
  }
}

/** One connection runs one statement at a time: queries issued together are queued in order (no reliance on driver pipelining). */
function serial(tx: Db): Db {
  let tail: Promise<unknown> = Promise.resolve()
  return {
    query: <T>(text: string, params: unknown[] = []) => { const run = tail.then(() => tx.query<T>(text, params)); tail = run.catch(() => undefined); return run },
    transaction: () => { throw new Error('nested') },
  } as Db
}

const NUMERIC_KEYS = new Set(['id', 'sku_id', 'batch_id', 'product_id'])
/** JSON-safe rows: bigint columns (ids) arrive as strings or bigint depending on the driver; ids are returned as numbers. */
const list = (rows: Row[]) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : NUMERIC_KEYS.has(k) && typeof v === 'string' && /^\d{1,15}$/.test(v) ? Number(v) : v])))

// ---------------------------------------------------------------- read
export async function summary(deps: Deps, ctx: Context): Promise<Result> {
  requirePermission(ctx, 'catalogue:read')
  const data = await asCatalogue(deps, async (tx0) => {
    const tx = serial(tx0)
    const [readiness, eligibility, exceptions, prices, media, batches, d12, staged] = await Promise.all([
      tx.query<Row>(`select brand, coalesce(split_part(type48, '.', 1), '(unassigned)') as grp, count(*)::int as skus, count(*) filter (where data_ready)::int as ready_skus,
        count(distinct product_id)::int as cards, count(distinct product_id) filter (where data_ready)::int as ready_cards
        from dpg_catalog.sku_readiness where kind <> 'kitchen_out_of_scope' group by 1, 2 order by 1, 2`),
      tx.query<Row>(`select count(*) filter (where can_list)::int as can_list, count(*) filter (where can_buy)::int as can_buy, count(*) filter (where can_quote)::int as can_quote,
        count(*) filter (where can_index)::int as can_index, count(*) filter (where via_exception)::int as via_exception, count(*) filter (where identity_blocked)::int as identity_blocked
        from dpg_catalog.sku_eligibility`),
      tx.query<Row>('select kind, state, count(*)::int as n from dpg_catalog.exception group by 1, 2 order by 1, 2'),
      tx.query<Row>('select status, count(*)::int as n from dpg_catalog.price group by 1 order by 1'),
      tx.query<Row>(`select coalesce(selection_reason, '(none)') as reason, status, source, count(*)::int as n from dpg_catalog.media where status <> 'candidate' or selection_reason is not null group by 1, 2, 3 order by 1, 2, 3`),
      tx.query<Row>(`select b.id, b.label, b.state, b.created_at, (select count(*)::int from dpg_catalog.change_log l where l.batch_id = b.id) as changes from dpg_catalog.import_batch b order by b.id desc limit 20`),
      tx.query<Row>(`select count(*) filter (where status = 'active')::int as active, count(*) filter (where status = 'revoked')::int as revoked from dpg_catalog.eligibility_exception`),
      tx.query<Row>('select upload_id, count(*)::int as chunks, max(total)::int as total, min(created_at) as started from dpg_catalog.import_stage group by 1 order by 4 desc limit 5'),
    ])
    return { readiness: list(readiness), eligibility: list(eligibility)[0], exceptions: list(exceptions), prices: list(prices), media: list(media), batches: list(batches), eligibility_exceptions: list(d12)[0], uploads: list(staged) }
  })
  return { status: 200, body: { data } }
}

const exactOptionQuery = z.object({
  code: z.string().max(120).transform((v) => v.toUpperCase().replace(/\s+/g, ''))
    .pipe(z.string().regex(/^[A-Z0-9][A-Z0-9#_./()+,-]{0,119}$/)),
  brand: z.enum(['INAX', 'TOTO']),
}).strict()

export async function listExactOptions(deps: Deps, ctx: Context, search: URLSearchParams): Promise<Result> {
  requirePermission(ctx, 'catalogue:read')
  if (new Set(search.keys()).size !== Array.from(search).length) throw new ApiError(400, 'VALIDATION_FAILED')
  const { code, brand } = validate(exactOptionQuery, Object.fromEntries(search))
  const data = await asCatalogue(deps, async (tx) => {
    const items = await tx.query<Row>(`
      with matched as (
        select id as sku_id from dpg_catalog.sku
        where brand = $1 and market = 'VN' and upper(regexp_replace(mfr_code, '[[:space:]]', '', 'g')) = $2
        union
        select sku_id from dpg_catalog.code where brand = $1 and market = 'VN' and code_key = $2
      )
      select r.sku_id, r.product_id, r.mfr_code, r.option_label, r.type48, r.status,
        r.data_ready, r.priced, r.media_any, r.specs_any, r.essentials_ok, e.identity_blocked,
        e.can_list, e.can_buy, e.can_quote, e.can_index, e.via_exception,
        array(select c.raw_code from dpg_catalog.code c where c.sku_id = r.sku_id order by c.id limit 30) as aliases
      from matched m join dpg_catalog.sku_readiness r using (sku_id)
      join dpg_catalog.sku_eligibility e using (sku_id)
      order by r.sku_id limit 3
    `, [brand, code])
    const conflicts = await tx.query<Row>(`
      select state from dpg_catalog.code_conflict where brand = $1 and market = 'VN' and code_key = $2
    `, [brand, code])
    return { items: list(items), held_code: conflicts.some((row) => row.state === 'open') }
  })
  return { status: 200, body: { data } }
}

const listQuery = z.object({ kind: z.string().max(40).optional(), state: z.enum(['open', 'resolved', 'accepted']).optional(), page: z.coerce.number().int().min(1).max(10000).default(1), limit: z.coerce.number().int().min(1).max(100).default(50) }).strict()
export async function listExceptions(deps: Deps, ctx: Context, search: URLSearchParams): Promise<Result> {
  requirePermission(ctx, 'catalogue:read')
  const q = validate(listQuery, Object.fromEntries(search))
  const where: string[] = [], params: unknown[] = []
  if (q.kind) { params.push(q.kind); where.push(`kind = $${params.length}`) }
  if (q.state) { params.push(q.state); where.push(`state = $${params.length}`) }
  const filter = where.length ? `where ${where.join(' and ')}` : ''
  const data = await asCatalogue(deps, async (tx0) => {
    const tx = serial(tx0)
    const [rows, total] = await Promise.all([
      tx.query<Row>(`select id, kind, subject, detail, state, xmin::text as revision from dpg_catalog.exception ${filter} order by id limit $${params.length + 1} offset $${params.length + 2}`, [...params, q.limit, (q.page - 1) * q.limit]),
      tx.query<{ n: number }>(`select count(*)::int as n from dpg_catalog.exception ${filter}`, params),
    ])
    return { items: list(rows), total: total[0].n, page: q.page, limit: q.limit }
  })
  return { status: 200, body: { data } }
}

export async function listEligibility(deps: Deps, ctx: Context): Promise<Result> {
  requirePermission(ctx, 'catalogue:read')
  const rows = await asCatalogue(deps, (tx) => tx.query<Row>(`select e.id, e.sku_id, s.mfr_code, e.permits, e.reviewer, e.reason, e.evidence_url, e.status, e.created_at, e.revoked_at
    from dpg_catalog.eligibility_exception e join dpg_catalog.sku s on s.id = e.sku_id order by e.id desc limit 200`))
  return { status: 200, body: { data: { items: list(rows) } } }
}

// ---------------------------------------------------------------- exception states and D12 entries
export async function setExceptionState(deps: Deps, ctx: Context, body: string): Promise<Result> {
  const session = requirePermission(ctx, 'catalogue:write')
  const input = validate(z.object({
    id: idInt, state: z.enum(['open', 'resolved', 'accepted']),
    expected_revision: z.string().regex(/^\d{1,10}$/).optional(),
  }).strict(), parseJson(body))
  const out = await asCatalogue(deps, async (tx) => {
    const before = (await tx.query<Row>('select id, kind, subject, state, xmin::text as revision from dpg_catalog.exception where id = $1 for update', [input.id]))[0]
    if (!before) throw new ApiError(404, 'NOT_FOUND')
    if (input.expected_revision !== undefined && input.expected_revision !== before.revision) throw new ApiError(409, 'VERSION_CONFLICT')
    if (before.state === input.state) return { before, after: before }
    const [updated] = await tx.query<Row>(
      'update dpg_catalog.exception set state = $2 where id = $1 returning state, xmin::text as revision', [input.id, input.state],
    )
    return { before, after: { ...before, ...updated } }
  }, async (tx, r) => {
    if (r.before.state !== input.state) {
      await audit(tx, ctx, 'catalogue_exception', 'state', input.id, { state: r.before.state }, { state: input.state }, ['state'])
    }
  })
  void session
  return { status: 200, body: { data: out.after } }
}

const PERMITS = ['list', 'buy', 'quote', 'index'] as const
export async function createEligibility(deps: Deps, ctx: Context, body: string): Promise<Result> {
  const session = requirePermission(ctx, 'catalogue:write')
  const input = validate(z.object({ sku_id: z.number().int().min(1), permits: z.array(z.enum(PERMITS)).min(1).max(4), reason: z.string().trim().min(5).max(500), evidence_url: z.string().trim().url().max(500).refine((u) => u.startsWith('https://')) }).strict(), parseJson(body))
  const permits = [...new Set(input.permits)]
  const created = await asCatalogue(deps, async (tx) => {
    const sku = (await tx.query<Row>('select id, status, mfr_code from dpg_catalog.sku where id = $1', [input.sku_id]))[0]
    if (!sku) throw new ApiError(404, 'NOT_FOUND')
    // CA-D12: a controlled exception never claims manufacturer verification (the column is constrained to false) and never bypasses an identity block
    if (sku.status !== 'active') throw new ApiError(409, 'IDENTITY_BLOCKED')
    const row = (await tx.query<Row>(`insert into dpg_catalog.eligibility_exception (sku_id, permits, reviewer, reason, evidence_url) values ($1, $2, $3, $4, $5) returning id, sku_id, permits, status`,
      [input.sku_id, permits, session.email, input.reason, input.evidence_url]))[0]
    return { row, mfr_code: sku.mfr_code }
  }, async (tx, r) => audit(tx, ctx, 'catalogue_eligibility', 'create', Number(r.row.id), null, { sku_id: input.sku_id, permits, evidence_url: input.evidence_url }, ['permits', 'evidence_url']))
  return { status: 201, body: { data: { ...list([created.row])[0], mfr_code: created.mfr_code } } }
}
export async function revokeEligibility(deps: Deps, ctx: Context, body: string): Promise<Result> {
  requirePermission(ctx, 'catalogue:write')
  const input = validate(z.object({ id: idInt }).strict(), parseJson(body))
  await asCatalogue(deps, async (tx) => {
    const r = await tx.query<Row>(`update dpg_catalog.eligibility_exception set status = 'revoked', revoked_at = now() where id = $1 and status = 'active' returning id`, [input.id])
    if (!r[0]) throw new ApiError(404, 'NOT_FOUND')
  }, async (tx) => audit(tx, ctx, 'catalogue_eligibility', 'revoke', input.id, { status: 'active' }, { status: 'revoked' }, ['status']))
  return { status: 200, body: { data: { id: input.id, status: 'revoked' } } }
}

// ---------------------------------------------------------------- chunked upload
export async function uploadChunk(deps: Deps, ctx: Context, body: string): Promise<Result> {
  const session = requirePermission(ctx, 'catalogue:write')
  const input = validate(z.object({ upload_id: uuid, seq: z.number().int().min(0).max(63), total: z.number().int().min(1).max(64), payload: z.string().min(4).max(MAX_CHUNK_CHARS).regex(/^[A-Za-z0-9+/]+={0,2}$/) }).strict(), parseJson(body))
  if (input.seq >= input.total) throw new ApiError(400, 'VALIDATION_FAILED', ['seq'])
  // every chunk but the last is a whole number of base64 quanta, so the pieces concatenate into one valid base64 string
  if (input.seq < input.total - 1 && input.payload.length % 4 !== 0) throw new ApiError(400, 'VALIDATION_FAILED', ['payload'])
  const received = await asCatalogue(deps, async (tx) => {
    await tx.query(`insert into dpg_catalog.import_stage (upload_id, seq, total, payload, uploaded_by) values ($1, $2, $3, $4, $5)
      on conflict (upload_id, seq) do update set payload = excluded.payload, total = excluded.total, uploaded_by = excluded.uploaded_by, created_at = now()`,
    [input.upload_id, input.seq, input.total, input.payload, session.userId])
    return (await tx.query<{ n: number }>('select count(*)::int as n from dpg_catalog.import_stage where upload_id = $1', [input.upload_id]))[0].n
  })
  return { status: 200, body: { data: { upload_id: input.upload_id, received, total: input.total } } }
}
export async function discardUpload(deps: Deps, ctx: Context, body: string): Promise<Result> {
  requirePermission(ctx, 'catalogue:write')
  const input = validate(z.object({ upload_id: uuid }).strict(), parseJson(body))
  const n = await asCatalogue(deps, async (tx) => (await tx.query<Row>('delete from dpg_catalog.import_stage where upload_id = $1 returning id', [input.upload_id])).length)
  return { status: 200, body: { data: { deleted: n } } }
}

const bundleSchema = z.object({
  schema: z.literal(BUNDLE_SCHEMA),
  captured_on: z.string().regex(/^\d{4}-\d\d-\d\d$/),
  official: z.array(z.record(z.string(), z.unknown())).max(5000),
  legacy: z.array(z.object({ id: z.number().int(), sku: z.string(), b: z.string(), pr: z.number().nullable().optional(), lp: z.number().nullable().optional(), sp: z.number().nullable().optional() }).passthrough()).max(30000),
  commercial: z.array(z.object({ id: z.number().int() }).passthrough()).max(30000),
  specs: z.record(z.string(), z.unknown()),
  images: z.array(z.tuple([z.number().int(), z.string(), z.string().nullable().optional(), z.number().nullable().optional()]).rest(z.unknown())).max(200000).nullable(),
}).strict()
export type Bundle = z.infer<typeof bundleSchema>

async function inflate(base64: string): Promise<string> {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  const reader = stream.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_INFLATED_BYTES) { await reader.cancel(); throw new ApiError(413, 'BUNDLE_TOO_LARGE') }
    parts.push(value)
  }
  const all = new Uint8Array(size)
  let offset = 0
  for (const p of parts) { all.set(p, offset); offset += p.byteLength }
  return new TextDecoder().decode(all)
}

async function loadBundle(tx: Db, uploadId: string): Promise<Bundle> {
  const chunks = await tx.query<{ seq: number; total: number; payload: string }>('select seq, total, payload from dpg_catalog.import_stage where upload_id = $1 order by seq', [uploadId])
  if (!chunks.length) throw new ApiError(404, 'UPLOAD_NOT_FOUND')
  const total = Number(chunks[0].total)
  if (chunks.length !== total || chunks.some((c, i) => Number(c.seq) !== i || Number(c.total) !== total)) throw new ApiError(409, 'UPLOAD_INCOMPLETE')
  let bundle: unknown
  try { bundle = JSON.parse(await inflate(chunks.map((c) => c.payload).join(''))) } catch (error) { if (error instanceof ApiError) throw error; throw new ApiError(400, 'BUNDLE_INVALID') }
  const parsed = bundleSchema.safeParse(bundle)
  if (!parsed.success) throw new ApiError(400, 'BUNDLE_INVALID')
  return parsed.data
}

// ---------------------------------------------------------------- batches
const runSchema = z.object({ stage: z.enum(STAGES), upload_id: uuid.optional(), slice: z.number().int().min(0).max(IMAGE_SLICES - 1).optional() }).strict()
export async function runStage(deps: Deps, ctx: Context, body: string): Promise<Result> {
  requirePermission(ctx, 'catalogue:write')
  const input = validate(runSchema, parseJson(body))
  if (input.stage !== 'media-selection' && !input.upload_id) throw new ApiError(400, 'VALIDATION_FAILED', ['upload_id'])
  if ((input.stage === 'dpg-images') !== (input.slice !== undefined)) throw new ApiError(400, 'VALIDATION_FAILED', ['slice'])
  const started = Date.now()
  let batchId: string | null = null
  let result: { batchId: string | null; changes: number }
  try {
    result = await asCatalogue(deps, async (tx) => {
      const { client, state } = importerClient(tx)
      const bundle = input.stage === 'media-selection' ? null : await loadBundle(tx, input.upload_id!)
      let out: { batchId: string | null; changes: number }
      if (input.stage === 'official-toto' || input.stage === 'official-inax') {
        const brand = input.stage === 'official-toto' ? 'TOTO' : 'INAX'
        out = await importOfficial(client, { brand, records: bundle!.official, label: `official ${brand} ${bundle!.captured_on}` })
        if (out.batchId) await tx.query(`update dpg_catalog.source_document set captured_on = $1::date where id in (select (row_pk ->> 'id')::bigint from dpg_catalog.change_log where batch_id = $2 and table_name = 'source_document' and op = 'insert')`, [bundle!.captured_on, out.batchId])
      } else if (input.stage === 'legacy-merge') {
        out = await linkLegacy(client, { legacy: bundle!.legacy, commercial: bundle!.commercial, specs: Object.fromEntries(Object.entries(bundle!.specs).map(([k, v]) => [Number(k), v])), label: `legacy merge ${bundle!.captured_on}` })
      } else if (input.stage === 'dpg-images') {
        if (!bundle!.images) throw new ApiError(400, 'BUNDLE_HAS_NO_IMAGES')
        out = await importDpgImages(client, { images: bundle!.images as unknown[][], slice: [input.slice!, IMAGE_SLICES], label: `dpg images ${input.slice! + 1}/${IMAGE_SLICES}` })
      } else {
        out = await selectMedia(client, { label: 'media selection' })
      }
      if (state.rolledBack && !out.batchId) throw new NoChange() // nothing changed: the empty batch row must not survive
      return out
    }, async (tx, out) => {
      if (out.batchId) await audit(tx, ctx, 'catalogue_batch', 'run', Number(out.batchId), null, { stage: input.stage, slice: input.slice ?? null, changes: out.changes }, ['stage', 'changes'])
    })
    batchId = result.batchId
  } catch (error) {
    if (error instanceof NoChange) result = { batchId: null, changes: 0 }
    else throw error
  }
  return { status: 200, body: { data: { stage: input.stage, slice: input.slice ?? null, batch_id: batchId, changes: result.changes, ms: Date.now() - started } } }
}

export async function rollbackLatest(deps: Deps, ctx: Context, body: string): Promise<Result> {
  requirePermission(ctx, 'catalogue:write')
  const input = validate(z.object({ batch_id: idInt }).strict(), parseJson(body))
  try {
    await asCatalogue(deps, async (tx) => {
      const { client } = importerClient(tx)
      await rollbackBatch(client, String(input.batch_id))
    }, async (tx) => audit(tx, ctx, 'catalogue_batch', 'rollback', input.batch_id, { state: 'applied' }, { state: 'rolled_back' }, ['state']))
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('only the latest applied batch')) throw new ApiError(409, 'NOT_LATEST_BATCH')
    throw error
  }
  return { status: 200, body: { data: { batch_id: input.batch_id, state: 'rolled_back' } } }
}

/** Router: returns undefined when the path is not a catalogue route. */
export function dispatchCatalogue(deps: Deps, ctx: Context, method: string, path: string, search: URLSearchParams, body: string): Promise<Result> | undefined {
  if (!path.startsWith('/catalogue/')) return undefined
  const key = `${method} ${path}`
  switch (key) {
    case 'GET /catalogue/summary': return summary(deps, ctx)
    case 'GET /catalogue/options': return listExactOptions(deps, ctx, search)
    case 'GET /catalogue/exceptions': return listExceptions(deps, ctx, search)
    case 'POST /catalogue/exceptions/state': return setExceptionState(deps, ctx, body)
    case 'GET /catalogue/eligibility': return listEligibility(deps, ctx)
    case 'POST /catalogue/eligibility': return createEligibility(deps, ctx, body)
    case 'POST /catalogue/eligibility/revoke': return revokeEligibility(deps, ctx, body)
    case 'POST /catalogue/uploads': return uploadChunk(deps, ctx, body)
    case 'POST /catalogue/uploads/discard': return discardUpload(deps, ctx, body)
    case 'POST /catalogue/batches/run': return runStage(deps, ctx, body)
    case 'POST /catalogue/batches/rollback': return rollbackLatest(deps, ctx, body)
    default: return undefined
  }
}
