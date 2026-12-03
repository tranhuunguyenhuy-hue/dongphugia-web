#!/usr/bin/env node
// Project CA (#618) M2.6: the PRIVATE media upload set for the existing isolated Bunny staging zone. Reads the M2 package, picks every SELECTED non-master media row whose url is an archive reference (the 4:5 WebP
// heroes and any archive-only gallery photo or drawing; masters stay in the private archive; an image that already has a live https url is never copied), reads each file from the pinned archive commit (read-only clone), re-verifies hash, size, format and geometry, and writes a content-addressed folder:
//   <out>/public/catalogue/v1/<sha256[0:2]>/<sha256>.<webp|png|jpg>      (the exact key the zone must hold; see m2-media-storage.mjs)
//   <out>/manifest.json, <out>/manifest.sha256, <out>/HUONG-DAN-UPLOAD.txt    (what to upload and how to check it)
// The Owner uploads the `public/` folder to the zone (dashboard or FTP; agents hold no Bunny credential). Then `--verify-cdn` reads the PUBLIC CDN and judges every object, with no credential.
//   node build-media-upload-set.mjs --archive /path/to/clone --package dpg-ca-m2-patches.json.gz --out <dir> [--extra <commit>:<path prefix>]...
//   node build-media-upload-set.mjs --verify-cdn --package dpg-ca-m2-patches.json.gz
//   node build-media-upload-set.mjs --verify-manifest <manifest.json>      (every object of a built set)
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import sharp from 'sharp'
import { assertPackageShape } from '../target/m2-upload.mjs'
import { EXT_MIME, MAX_OBJECT_BYTES, MEDIA_CDN_HOST, MEDIA_STORAGE_ZONE, extOfUrl, locateObject, objectKey } from '../target/m2-media-storage.mjs'

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined }
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')
const ARCHIVE_REF = /^archive:([a-z0-9-]+)@([0-9a-f]{40}):(.+)$/
const FORMAT = { webp: 'webp', png: 'png', jpg: 'jpeg' }

/** Pure: `archive:<repo>@<commit>:<path>` -> its parts, or null. */
export function parseArchiveRef(ref) {
  const m = ARCHIVE_REF.exec(String(ref ?? ''))
  return m ? { repo: m[1], commit: m[2], path: m[3] } : null
}

/** Pure: the distinct objects the CDN must hold for a package (selected, not a master, still referenced from the archive), with the rows that use each. */
export function selectDeliverables(pkg) {
  const byKey = new Map()
  for (const patch of pkg.patches) {
    if (patch.kind !== 'media_meta') continue
    for (const row of patch.rows) {
      const p = row.payload
      if (p.status !== 'selected' || p.kind === 'hero_master' || !p.verified || !String(p.url).startsWith('archive://')) continue // an https url is already displayable: never copied
      const ext = extOfUrl(p.url); const ref = parseArchiveRef(p.storage_ref)
      if (!ext || !ref || !/^[0-9a-f]{64}$/.test(p.sha256 ?? '')) continue
      const key = objectKey(p.sha256, ext)
      const have = byKey.get(key)
      if (have) { have.rows += 1; continue }
      byKey.set(key, { key, ext, sha256: p.sha256, bytes: Number(p.bytes), width: p.width, height: p.height, kind: p.kind, content_type: EXT_MIME[ext], ref, rows: 1 })
    }
  }
  return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key))
}

/** Verifies one file's bytes against its row; returns a reason code or null. Pure of the file system: `pixels` = what sharp decoded. */
export function judgeFile(o, blob, pixels) {
  if (!blob) return 'ARCHIVE_BLOB_MISSING'
  if (blob.length === 0 || blob.length > MAX_OBJECT_BYTES) return 'SIZE_OUT_OF_BOUNDS'
  if (blob.length !== o.bytes) return 'BYTES_DIFFER'
  if (sha256(blob) !== o.sha256) return 'SHA256_DIFFERS'
  if (!pixels || pixels.format !== FORMAT[o.ext]) return 'FORMAT_DIFFERS'
  if (pixels.width !== o.width || pixels.height !== o.height) return 'GEOMETRY_DIFFERS'
  if (o.kind === 'listing_derivative' && (o.ext !== 'webp' || pixels.width * 5 !== pixels.height * 4)) return 'DERIVATIVE_NOT_4X5_WEBP'
  return null
}

function readBlob(clone, ref) {
  try { return execFileSync('git', ['-C', clone, 'cat-file', 'blob', `${ref.commit}:${ref.path}`], { maxBuffer: 1 << 28 }) } catch { return null }
}

/** The Owner's instructions (Vietnamese, plain text, no secret): what to put where, and how it is checked afterwards. */
export function ownerInstructions(totals) {
  return `HƯỚNG DẪN UPLOAD ẢNH HERO 4:5 LÊN BUNNY (vùng staging, chỉ TEST)\n\n` +
    `Gồm ${totals.objects} tệp (${(totals.bytes / 1e6).toFixed(1)} MB) trong thư mục "public/".\n` +
    `1. Mở Bunny > Storage > vùng "${MEDIA_STORAGE_ZONE}" (KHÔNG phải vùng dpg-products, đó là vùng Production).\n` +
    `2. Tải nguyên thư mục "public" lên GỐC của vùng này (File Manager kéo-thả, hoặc FTP với mật khẩu của chính vùng), giữ nguyên cấu trúc public/catalogue/v1/xx/<tên-tệp>.\n` +
    `3. Không đổi tên, không nén lại, không chỉnh sửa tệp. Tên tệp chính là mã sha256 của nội dung.\n` +
    `4. Báo lại "đã upload". Claude kiểm tra từng tệp trên CDN công khai (${MEDIA_CDN_HOST}): đúng loại, đúng dung lượng, đúng sha256. Không cần cung cấp khóa Bunny.\n\n` +
    `Nếu upload thiếu hoặc sai tệp, chỉ tệp đó bị báo thiếu/sai; các tệp khác không bị ảnh hưởng.\n`
}

/** Pure: the 4:5 derivative paths of an archive listing (`.../listing-4x5/<name>.webp`) under a prefix. */
export function listingDerivativePaths(paths, prefix) {
  return paths.filter((f) => f.startsWith(prefix) && /\/listing-4x5\/[^/]+\.webp$/.test(f)).sort()
}

/**
 * Objects that are PRE-POSITIONED on the zone before their rows arrive (the Owner uploads once): every 4:5 WebP of the given archive commit and prefix that passes the same checks as a delivered
 * hero (WebP, 960 x 1200, under the cap). The key is the content hash, so a row that later references the file finds exactly this object; a file no row references is simply never used.
 */
export async function prepositioned({ clone, commit, prefix }) {
  const listing = execFileSync('git', ['-C', clone, 'ls-tree', '-r', '--name-only', commit], { maxBuffer: 1 << 26 }).toString('utf8').split('\n').filter(Boolean)
  const found = []
  const problems = []
  for (const path of listingDerivativePaths(listing, prefix)) {
    const blob = readBlob(clone, { commit, path })
    let m = null
    try { m = blob ? await sharp(blob, { failOn: 'error' }).metadata() : null } catch { m = null }
    const o = blob ? { sha256: sha256(blob), bytes: blob.length, ext: 'webp', width: 960, height: 1200, kind: 'listing_derivative' } : null
    const bad = o ? judgeFile(o, blob, m && { format: m.format, width: m.width, height: m.height }) : 'ARCHIVE_BLOB_MISSING'
    if (bad) { problems.push({ path, reason: bad }); continue }
    found.push({ key: objectKey(o.sha256, 'webp'), ext: 'webp', sha256: o.sha256, bytes: o.bytes, width: 960, height: 1200, kind: 'listing_derivative', content_type: 'image/webp', rows: 0, blob })
  }
  return { found, problems }
}

export async function buildUploadSet({ clone, pkg, out, extra = [] }) {
  const objects = selectDeliverables(pkg)
  const problems = []
  const manifest = []
  for (const x of extra) {
    const pre = await prepositioned({ clone, ...x })
    problems.push(...pre.problems)
    for (const o of pre.found) {
      if (objects.some((d) => d.key === o.key) || manifest.some((m) => m.key === o.key)) continue
      const file = join(out, o.key)
      mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, o.blob)
      manifest.push({ key: o.key, sha256: o.sha256, bytes: o.bytes, width: o.width, height: o.height, content_type: o.content_type, kind: o.kind, rows: 0 })
    }
  }
  for (const o of objects) {
    const blob = readBlob(clone, o.ref)
    let pixels = null
    if (blob) { try { const m = await sharp(blob, { failOn: 'error' }).metadata(); pixels = { format: m.format, width: m.width, height: m.height } } catch { pixels = null } }
    const bad = judgeFile(o, blob, pixels)
    if (bad) { problems.push({ key: o.key, reason: bad }); continue }
    const file = join(out, o.key)
    mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, blob)
    manifest.push({ key: o.key, sha256: o.sha256, bytes: o.bytes, width: o.width, height: o.height, content_type: o.content_type, kind: o.kind, rows: o.rows })
  }
  if (problems.length) return { ok: false, problems, objects: objects.length }
  const totals = { objects: manifest.length, bytes: manifest.reduce((n, m) => n + m.bytes, 0), rows: manifest.reduce((n, m) => n + m.rows, 0), by_kind: manifest.reduce((acc, m) => { acc[m.kind] = (acc[m.kind] ?? 0) + 1; return acc }, {}) }
  const text = `${JSON.stringify({ schema: 'ca-media-upload-set/1', zone: MEDIA_STORAGE_ZONE, cdn_host: MEDIA_CDN_HOST, key_rule: 'public/catalogue/v1/<sha256[0:2]>/<sha256>.<ext>', totals, objects: manifest }, null, 1)}\n`
  writeFileSync(join(out, 'manifest.json'), text)
  writeFileSync(join(out, 'manifest.sha256'), `${sha256(Buffer.from(text))}  manifest.json\n`)
  writeFileSync(join(out, 'HUONG-DAN-UPLOAD.txt'), ownerInstructions(totals))
  return { ok: true, totals, manifest_sha256: sha256(Buffer.from(text)) }
}

export async function verifyCdn(objects, { fetchImpl = fetch, concurrency = 4 } = {}) {
  const results = new Array(objects.length); let next = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, objects.length) }, async () => { while (next < objects.length) { const i = next++; results[i] = (await locateObject(objects[i], { fetchImpl })).result } }))
  const counts = results.reduce((acc, r) => { acc[r] = (acc[r] ?? 0) + 1; return acc }, {})
  return { counts, failing: objects.filter((_, i) => results[i] !== 'ok').slice(0, 20).map((o) => ({ key: o.key, result: results[objects.indexOf(o)] })) }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--verify-manifest')) { // every object of a built set (the manifest), wherever the Owner's folder landed
    const set = JSON.parse(readFileSync(arg('verify-manifest'), 'utf8'))
    const objects = set.objects.map((o) => ({ key: o.key, ext: o.key.split('.').pop(), sha256: o.sha256, bytes: o.bytes }))
    const r = await verifyCdn(objects)
    console.log(JSON.stringify({ cdn_host: MEDIA_CDN_HOST, objects: objects.length, ...r }))
    process.exit(r.counts.ok === objects.length ? 0 : 1)
  }
  const pkg = assertPackageShape(JSON.parse(gunzipSync(readFileSync(arg('package'))).toString('utf8')))
  if (process.argv.includes('--verify-cdn')) {
    const objects = selectDeliverables(pkg)
    const r = await verifyCdn(objects)
    console.log(JSON.stringify({ cdn_host: MEDIA_CDN_HOST, objects: objects.length, ...r }))
    process.exit(r.counts.ok === objects.length ? 0 : 1)
  }
  const out = arg('out')
  if (!arg('archive') || !out) { console.error('usage: --archive <clone> --package <file> --out <dir>  |  --verify-cdn --package <file>'); process.exit(2) }
  const extra = []
  for (let i = 0; i < process.argv.length; i++) if (process.argv[i] === '--extra') { const [commit, prefix] = String(process.argv[i + 1]).split(':'); extra.push({ commit, prefix }) } // --extra <commit>:<path prefix>, repeatable
  const r = await buildUploadSet({ clone: arg('archive'), pkg, out, extra })
  console.log(JSON.stringify(r))
  process.exit(r.ok ? 0 : 1)
}
