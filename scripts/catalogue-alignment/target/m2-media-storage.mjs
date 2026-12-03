// Project CA (#618) M2.6: media DELIVERY on the EXISTING isolated Bunny staging zone (`dpg-media-staging`, pull zone `dpg-media-staging.b-cdn.net`). No new service, no new credential:
// the agents hold no Bunny key, so the bytes are put on the zone by the Owner (dashboard or FTP, see docs/project-ca/handoff/M2_MEDIA_DELIVERY.md) from a content-addressed upload set, and THIS
// operation only READS the public CDN: it downloads every selected object a media row points to, checks type, size and sha256, and only then moves the row's `storage_ref` from the archive
// (`archive:<repo>@<commit>:<path>`) to the zone (`bunny:<zone>:<key>`). Nothing that is not verified on the CDN is ever marked as delivered (no fake coverage).
//
//   - the row's `url` stays the ORIGIN identity (natural key and provenance); the display URL is DERIVED from the configured CDN host and the key (`deliveryUrlOf`), the same pattern as the V1 media library
//   - masters (hero_master PNG) stay in the private archive: they are the system of record, never delivered; only selected rows whose `url` is an archive reference go to the CDN. A row whose `url` is already
//     a live https image on an allow-listed CDN (e.g. an existing DPG image on dpg-products.b-cdn.net) is displayable as it is and is never copied
//   - key = `public/catalogue/v1/<sha256[0:2]>/<sha256>.<webp|png|jpg>`: content addressed and immutable, so the CDN can cache it for a year and a replaced file can never be served under an old name
//   - written through the patch engine (manifest, one atomic batch, before-images, set-based rollback); a replay changes nothing
// TEST only: the host and the zone are constants here, Production's zone and host are never reachable from this module.
import { createHash } from 'node:crypto'
import { applyPatch, stagePatch } from './patch-engine.mjs'

export const MEDIA_STORAGE_ZONE = 'dpg-media-staging'
export const MEDIA_CDN_HOST = 'dpg-media-staging.b-cdn.net'
export const MEDIA_LABEL = 'media-storage-bunny'
export const MEDIA_VERSION = 'media-storage/1'
export const KEY_PREFIX = 'public/catalogue/v1'
export const EXT_MIME = Object.freeze({ webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' })
export const MAX_OBJECT_BYTES = 5 * 1024 * 1024 // the same cap as the Admin media pipeline
const MAX_OBJECTS = 5000
const SHA = /^[0-9a-f]{64}$/
const fail = (code, detail = '') => { throw new Error(detail ? `${code}:${detail}` : code) }

/** Pure: the content-addressed object key of a file. */
export function objectKey(sha256, ext) {
  if (!SHA.test(sha256 ?? '')) fail('MEDIA_SHA256_INVALID')
  if (!Object.hasOwn(EXT_MIME, ext)) fail('MEDIA_EXTENSION_UNSUPPORTED', String(ext))
  return `${KEY_PREFIX}/${sha256.slice(0, 2)}/${sha256}.${ext}`
}
export const storageRefOf = (key) => `bunny:${MEDIA_STORAGE_ZONE}:${key}`
export const deliveryUrlOf = (key) => `https://${MEDIA_CDN_HOST}/${key}`
/** Pure: the extension of an origin URL (`archive://…/x.webp`), lower case, `jpeg` folded to `jpg`; null when unsupported. */
export function extOfUrl(url) {
  const m = /\.([A-Za-z0-9]{3,4})$/.exec(String(url ?? ''))
  const ext = m ? m[1].toLowerCase().replace('jpeg', 'jpg') : null
  return ext && Object.hasOwn(EXT_MIME, ext) ? ext : null
}

/**
 * Reads one object from the public CDN and judges it: ok | missing | wrong_type | too_large | hash_mismatch | error. Never follows a redirect, never reads more than the cap.
 * `fetchImpl` is injectable so tests (and the local rehearsal) serve a folder instead of the network.
 */
export async function checkObject({ key, ext, sha256, bytes }, { fetchImpl = fetch, timeoutMs = 20000 } = {}) {
  let res
  try { res = await fetchImpl(deliveryUrlOf(key), { redirect: 'error', signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'image/*' } }) } catch { return 'error' }
  if (res.status === 404) return 'missing'
  if (!res.ok) return 'error'
  const contentType = (res.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase()
  if (contentType !== EXT_MIME[ext]) return 'wrong_type'
  const declared = Number(res.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > MAX_OBJECT_BYTES) return 'too_large'
  let body
  try { body = Buffer.from(await res.arrayBuffer()) } catch { return 'error' }
  if (body.length > MAX_OBJECT_BYTES) return 'too_large'
  if (body.length !== Number(bytes) || createHash('sha256').update(body).digest('hex') !== sha256) return 'hash_mismatch'
  return 'ok'
}

/**
 * The first TEST upload sits one folder deeper than the canonical key: the Owner uploaded the unzipped folder itself, so the objects are under `ca-media-upload-set-v2/public/...`. Content addressing
 * makes any location safe, because an object is accepted only where its type, size and sha256 verify, and the row records the key where it was FOUND. The allow-list is exact (one prefix, never an input).
 */
export const ALT_KEY_PREFIXES = Object.freeze(['ca-media-upload-set-v2/'])

/** Finds an object at its canonical key, then at each allowed prefix; returns { key, result } with the verifying key, else the most informative failure (a real mismatch beats `missing`). */
export async function locateObject(o, opts = {}) {
  let worst = { key: o.key, result: 'missing' }
  for (const key of [o.key, ...ALT_KEY_PREFIXES.map((p) => `${p}${o.key}`)]) {
    const result = await checkObject({ ...o, key }, opts)
    if (result === 'ok') return { key, result }
    if (worst.result === 'missing' && result !== 'missing') worst = { key, result }
  }
  return worst
}

const CANDIDATE_SQL = `select m.id::text as id, m.sku_id, m.product_id, m.url, m.source, m.rights, m.role, m.status, m.selection_reason, m.kind, m.hero_grade, m.sha256, m.width, m.height, m.bytes::bigint as bytes,
    m.has_alpha, m.aspect, m.verified, m.storage_ref, d.url as derivative_of_url, s.brand as sku_brand, s.market as sku_market, s.mfr_code, p.brand as card_brand, p.market as card_market, p.product_key
  from dpg_catalog.media m
  left join dpg_catalog.media d on d.id = m.derivative_of
  left join dpg_catalog.sku s on s.id = m.sku_id
  left join dpg_catalog.product p on p.id = m.product_id
  where m.status = 'selected' and m.kind is distinct from 'hero_master' and m.verified and m.sha256 is not null and m.storage_ref like 'archive:%' and m.url like 'archive://%'
  order by m.id`

/** Pure: the media_meta row that moves one media row to the zone (every column of the row is carried, so nothing else can change). */
export function storageRow(r, key) {
  const exact = r.sku_id != null
  return {
    key: exact ? { brand: r.sku_brand, market: r.sku_market, mfr_code: r.mfr_code } : { brand: r.card_brand, market: r.card_market, product_key: r.product_key },
    payload: {
      url: r.url, source: r.source, rights: r.rights, role: r.role, status: r.status, selection_reason: r.selection_reason, kind: r.kind, hero_grade: r.hero_grade,
      sha256: r.sha256, width: r.width, height: r.height, bytes: Number(r.bytes), has_alpha: r.has_alpha, aspect: r.aspect, verified: r.verified,
      ...(r.derivative_of_url ? { derivative_of_url: r.derivative_of_url } : {}), storage_ref: storageRefOf(key),
    },
  }
}

async function pool(items, size, worker) {
  const out = new Array(items.length); let next = 0
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await worker(items[i]) } }))
  return out
}

const countBy = (xs, f) => xs.reduce((acc, x) => { const k = f(x); acc[k] = (acc[k] ?? 0) + 1; return acc }, {})

export async function m2MediaStorage(client, { fetchImpl = fetch, concurrency = 4 } = {}, log = () => {}) {
  const rows = (await client.query(CANDIDATE_SQL)).rows
  const already = Number((await client.query(`select count(*)::int as n from dpg_catalog.media where storage_ref like 'bunny:%'`)).rows[0].n)
  const usable = rows.filter((r) => SHA.test(r.sha256) && extOfUrl(r.url))
  const unsupported = rows.length - usable.length
  const objects = new Map() // sha256 -> { key, ext, sha256, bytes }
  for (const r of usable) { const ext = extOfUrl(r.url); if (!objects.has(r.sha256)) objects.set(r.sha256, { key: objectKey(r.sha256, ext), ext, sha256: r.sha256, bytes: Number(r.bytes) }) }
  if (objects.size > MAX_OBJECTS) fail('TOO_MANY_OBJECTS', String(objects.size))
  const list = [...objects.values()]
  const verdicts = await pool(list, concurrency, async (o) => ({ ...o, ...(await locateObject(o, { fetchImpl })) })) // `key` is now where the object was found (or the canonical key when it was not)
  const byResult = countBy(verdicts, (v) => v.result)
  const located = new Map(verdicts.filter((v) => v.result === 'ok').map((v) => [v.sha256, v.key]))
  const ok = new Set(located.keys())
  const moving = usable.filter((r) => ok.has(r.sha256))
  const summary = {
    candidate_rows: rows.length, unsupported_rows: unsupported, distinct_objects: list.length, checked: byResult, rows_already_on_cdn: already,
    failures: verdicts.filter((v) => v.result !== 'ok').slice(0, 20).map((v) => ({ key: v.key, result: v.result })), at_alternate_prefix: verdicts.filter((v) => v.result === 'ok' && v.key !== objectKey(v.sha256, v.ext)).length, cdn_host: MEDIA_CDN_HOST, zone: MEDIA_STORAGE_ZONE,
  }
  log({ step: 'media-storage-checked', ...summary })
  if (!moving.length) return { ...summary, rows_moved: 0, patch: null }
  const staged = await stagePatch(client, { kind: 'media_meta', producer: 'claude', label: MEDIA_LABEL, version: MEDIA_VERSION, rows: moving.map((r) => storageRow(r, located.get(r.sha256))) })
  const applied = await applyPatch(client, staged.id)
  log({ step: 'media-storage-applied', ...applied })
  return { ...summary, rows_moved: moving.length, patch: { id: staged.id, manifest_sha256: staged.manifest_sha256, existing: staged.existing, ...applied } }
}
