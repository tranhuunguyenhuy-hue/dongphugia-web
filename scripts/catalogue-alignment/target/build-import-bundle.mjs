#!/usr/bin/env node
// Project CA (#618) M1: packs the PRIVATE inputs of the catalogue import into one gzip file for the Admin upload (never committed, never posted).
// Only the fields the importer reads are kept (no documents, features, similar items or catalogue-PDF leads).
//   node scripts/catalogue-alignment/target/build-import-bundle.mjs --evidence <dir with official-*.jsonl> --legacy legacy.json --commercial commercial.json \
//     [--specs specs.json] [--images dpg_images.json] --captured-on 2026-12-02 --out ca-import-bundle.json.gz
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

export const BUNDLE_SCHEMA = 'ca-import/1'
const OFFICIAL_FIELDS = ['brand', 'market', 'source', 'url', 'canonical_url', 'page_sha256', 'parser', 'page_title_code', 'product_code', 'name', 'type_label', 'site_section', 'size', 'dimensions',
  'specs', 'finishes', 'images', 'description_chars', 'list_price_vnd', 'promo_price_vnd']
const LEGACY_FIELDS = ['id', 'sku', 'b', 'pr', 'lp', 'sp']
const COMMERCIAL_FIELDS = ['id', 'src', 'pu', 'slug', 'iu']

const pick = (o, fields) => Object.fromEntries(fields.filter((f) => o[f] !== undefined).map((f) => [f, o[f]]))

/** Pure: builds the bundle object from parsed inputs. */
export function buildBundle({ official, legacy, commercial, specs = {}, images = null, capturedOn }) {
  if (!/^\d{4}-\d\d-\d\d$/.test(capturedOn ?? '')) throw new Error('CAPTURED_ON_REQUIRED')
  return {
    schema: BUNDLE_SCHEMA,
    captured_on: capturedOn,
    official: official.filter((r) => r.source !== 'catalogue_pdf').map((r) => pick(r, OFFICIAL_FIELDS)),
    legacy: legacy.map((r) => pick(r, LEGACY_FIELDS)),
    commercial: commercial.map((r) => pick(r, COMMERCIAL_FIELDS)),
    specs,
    images,
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : undefined }
  const read = (p) => JSON.parse(readFileSync(p, 'utf8'))
  const official = ['toto', 'inax'].flatMap((b) => readFileSync(`${arg('evidence')}/official-${b}.jsonl`, 'utf8').split('\n').filter(Boolean).map(JSON.parse))
  const bundle = buildBundle({ official, legacy: read(arg('legacy')), commercial: read(arg('commercial')), specs: arg('specs') ? read(arg('specs')) : {}, images: arg('images') ? read(arg('images')) : null, capturedOn: arg('captured-on') })
  const raw = JSON.stringify(bundle)
  const gz = gzipSync(Buffer.from(raw), { level: 9 })
  writeFileSync(arg('out'), gz)
  console.log(JSON.stringify({ out: arg('out'), raw_bytes: raw.length, gz_bytes: gz.length, sha256: createHash('sha256').update(gz).digest('hex'),
    official: bundle.official.length, legacy: bundle.legacy.length, commercial: bundle.commercial.length, images: bundle.images?.length ?? 0 }, null, 1))
}
