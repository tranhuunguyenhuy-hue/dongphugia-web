#!/usr/bin/env node
// CA-DI02 #647 · builds the sanitized, machine-readable matrices of the audit from the committed query outputs.
// Offline and deterministic: reads docs/project-ca/audit-ca-di02/out/*.json and the design facet plan snapshot, writes CSV + MANIFEST.
// No database access, no network. Usage: node scripts/audit/ca-di02/build-matrices.mjs
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GROUPS, LEGACY_TYPE_TO_48 } from '../../../supabase/functions/_shared/catalogue/taxonomy-48.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const outDir = join(root, 'docs', 'project-ca', 'audit-ca-di02');
const j = (f) => JSON.parse(readFileSync(join(outDir, 'out', f), 'utf8'));
const csv = (rows) => rows.map((r) => r.map((v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}).join(',')).join('\n') + '\n';
const pct = (n, d) => (d ? Math.round((1000 * n) / d) / 10 : '');

const TYPES = [];
for (const [g, gname, types] of GROUPS) for (const [t, name] of types) TYPES.push({ g, gname, t, name });

// ---------- 1. 48-type × brand coverage matrix (B) ----------
const m6 = j('06-type-brand-matrix.json').type_brand_matrix;
const row = (t, b) => m6.rows.find((r) => r.t === t && r.brand === b) || {};
const n = (v) => (v === null || v === undefined ? 0 : v);
const typeTotals = {};
const matrix = [[
  'group', 'type48', 'type_name_vi', 'brand', 'current_typed_products', 'untyped_products_proposed_here', 'archived_typed_products',
  'skus_active', 'skus_held', 'public_cards_now', 'public_options_now', 'options_buyable', 'options_quote_only', 'current_typed_not_public',
  'p0a_new_cards', 'p0a_new_cards_buyable', 'p0b_new_cards_typing_and_activation', 'projected_cards_after_p0ab', 'type_class', 'untyped_unresolved_after_r2_s',
]];
for (const { g, t, name } of TYPES) {
  const tt = (typeTotals[t] = { now: 0, p0a: 0, p0ab: 0, current: 0 });
  for (const b of ['TOTO', 'INAX']) {
    const r = row(t, b);
    tt.now += n(r.cards_now); tt.p0a += n(r.p0a_new_cards); tt.p0ab += n(r.p0ab_new_cards_typing_plus_activation); tt.current += n(r.current_typed) + n(r.current_untyped_proposed_here);
  }
}
// zero-type classes: PUBLIC; S1 supported, blocked by activation; S2 supported, blocked by typing (+activation);
// S3 supported, needs rule R3 (evidence in 05b); Z1 absent from the TOTO/INAX source population (manufacturer availability UNKNOWN).
const R3_TYPES = new Set(['T10.12']);
const typeClass = (t) => {
  const x = typeTotals[t];
  if (x.now > 0) return 'PUBLIC';
  if (x.p0a > 0) return 'S1_supported_blocked_activation';
  if (x.p0ab > 0) return 'S2_supported_blocked_typing';
  if (R3_TYPES.has(t)) return 'S3_supported_needs_rule_R3';
  return 'Z1_absent_in_source_population';
};
for (const { g, t, name } of TYPES) {
  for (const b of ['TOTO', 'INAX']) {
    const r = row(t, b);
    matrix.push([g, t, name, b, n(r.current_typed), n(r.current_untyped_proposed_here), n(r.archived_typed), n(r.skus_active), n(r.skus_held),
      n(r.cards_now), n(r.options_now), n(r.options_buy), n(r.options_quote_only), n(r.current_typed_not_public),
      n(r.p0a_new_cards), n(r.p0a_new_cards_buyable), n(r.p0ab_new_cards_typing_plus_activation),
      n(r.cards_now) + n(r.p0a_new_cards) + n(r.p0ab_new_cards_typing_plus_activation), typeClass(t), 0]);
  }
}
for (const b of ['TOTO', 'INAX']) {
  const r = row('(untyped)', b);
  matrix.push(['-', '(untyped)', 'Chưa xác định loại (sau R2+S)', b, 0, 0, 0, n(r.skus_active), n(r.skus_held), 0, 0, 0, 0, 0, 0, 0, 0, 0, 'UNRESOLVED_R3', n(r.current_untyped_unresolved)]);
}
writeFileSync(join(outDir, 'matrix-48-type-brand.csv'), csv(matrix));

const classes = {};
for (const { t } of TYPES) (classes[typeClass(t)] ||= []).push(t);
const typeCount = (pred) => TYPES.filter(({ t }) => pred(typeTotals[t])).length;
const typeSummary = {
  types: TYPES.length,
  public_now: typeCount((x) => x.now > 0),
  public_after_p0a: typeCount((x) => x.now + x.p0a > 0),
  public_after_p0ab: typeCount((x) => x.now + x.p0a + x.p0ab > 0),
  groups_public_now: new Set(TYPES.filter(({ t }) => typeTotals[t].now > 0).map(({ g }) => g)).size,
  classes,
};

// ---------- 2. Listing facet matrix (C) ----------
// design facet -> TEST attribute (+ transform) and legacy DPG candidate key. important = Card spec-row attribute or first facet of the type.
const F = (attr, transform, legacy, important = false) => ({ attr, transform, legacy, important });
const MAP = {
  T01: { structure: F('install_form', 'enum', 'Loại thân cầu', true), tech0: F(null, null, 'Kiểu thoát', true), tech1: F(null, null, 'Loại nắp', true), roughIn: F('rough_in_mm', 'number→chip', 'Tâm xả'), flush: F(null, null, 'Kiểu xả'), color: F('color_finish', 'normalise', 'Màu sắc') },
  T02: { seatType: F('seat_kind', 'enum', null, true), tech1: F('color_finish', 'normalise', 'Màu sắc', true), sizeClass: F('dimensions', 'class rule (PM)', null) },
  'T03.01': { mount: F('mounting', 'enum', null, true), shape: F(null, null, 'Hình dáng'), holes: F(null, null, 'Số lỗ bắt vòi'), color: F('color_finish', 'normalise', 'Màu sắc') },
  'T03.02': { mount: F(null, null, 'Vị trí lắp', true), material: F('material', 'normalise', 'Chất liệu', true), sizeClass: F('dimensions', 'class rule (PM)', 'Size tủ chậu', true), storage: F(null, null, null) },
  'T03.03': { mount: F(null, null, null, true), sizeClass: F('dimensions', 'class rule (PM)', null, true), color: F('color_finish', 'normalise', null) },
  'T04.01': { tech0: F('water_type', 'split temp/sensor', 'Chế độ', true), tech1: F(null, null, 'Vị trí lắp vòi', true), control: F('water_type', 'split temp/sensor', 'Điều khiển'), holes: F(null, null, 'Kiểu lắp vòi'), spout: F(null, null, 'Độ cao vòi'), finish: F('option_label', 'official finish (P2)', 'Lớp mạ (màu)') },
  'T04.02': { temperature: F('shower_function', 'split temp', 'Chế độ', true), control: F('shower_function', 'split temp', 'Điều khiển'), mount: F('shower_function', 'split mount', 'Thiết kế', true), finish: F('option_label', 'official finish (P2)', 'Lớp mạ (màu)') },
  'T04.03': { tech0: F('shower_function', 'split temp', 'Chế độ', true), tech1: F('shower_function', 'split mount', 'Vị trí lắp vòi', true), control: F(null, null, 'Điều khiển'), finish: F('option_label', 'official finish (P2)', 'Lớp mạ (màu)') },
  'T04.04': { mount: F('shower_function', 'split mount', 'Vị trí lắp vòi', true), temperature: F('shower_function', 'split temp', 'Chế độ', true), control: F(null, null, 'Điều khiển'), finish: F('option_label', 'official finish (P2)', 'Lớp mạ (màu)') },
  'T04.05': { mount: F(null, null, null, true), temperature: F(null, null, null, true), finish: F('option_label', 'official finish (P2)', null) },
  'T04.06': { setForm: F(null, null, null, true), material: F('material', 'normalise', 'Chất liệu', true), finish: F('option_label', 'official finish (P2)', 'Lớp mạ (màu)') },
  'T04.07': { mount: F(null, null, 'Vị trí lắp', true), shape: F(null, null, 'Kiểu dáng', true), headSize: F('diameter_mm', 'number→chip', 'Kích thước bát sen'), finish: F('option_label', 'official finish (P2)', 'Lớp mạ (màu)') },
  T05: { tech1: F('material', 'normalise', 'Chất liệu', true), bathFeature: F(null, null, 'Tính năng bồn tắm'), bathLength: F('dimensions', 'length range', 'Chiều Dài Bồn Tắm', true), mount: F(null, null, null) },
  'T06.01': { mount: F(null, null, 'Vị trí lắp', true), outlet: F(null, null, 'Kiểu thoát', true), activation: F(null, null, 'Kết hợp van xả') },
  'T06.02': { mount: F(null, null, null, true), shape: F(null, null, null), sizeClass: F('dimensions', 'class rule (PM)', null) },
  'T07.01': { shape: F(null, null, 'Kiểu Dáng Gương', true), led: F(null, null, 'Đèn Led'), sizeClass: F('dimensions', 'class rule (PM)', null, true) },
  'T07.02': { mount: F(null, null, null, true), sizeClass: F('dimensions', 'class rule (PM)', null), storage: F(null, null, null), led: F(null, null, null) },
  'T08.01': { material: F('material', 'normalise', 'Chất liệu', true), barCount: F(null, null, 'Số thanh'), finish: F('option_label', 'official finish (P2)', 'Lớp mạ (màu)') },
  'T08.02': { hookCount: F(null, null, 'Số móc', true), material: F('material', 'normalise', 'Chất liệu'), finish: F('option_label', 'official finish (P2)', 'Lớp mạ (màu)') },
  'T08.03': { shelfForm: F(null, null, null, true), tiers: F(null, null, 'Số tầng'), material: F('material', 'normalise', 'Chất liệu') },
  'T08.04': { paperForm: F(null, null, null, true), cover: F(null, null, null), material: F('material', 'normalise', 'Chất liệu') },
  'T08.05': { holderForm: F(null, null, null, true), material: F('material', 'normalise', 'Chất liệu') },
  'T08.06': { activation: F(null, null, 'Loại vòi', true), capacity: F('capacity_l', 'number→chip', null), material: F('material', 'normalise', 'Chất liệu') },
  'T08.07': { railForm: F(null, null, null, true), material: F('material', 'normalise', 'Chất liệu'), sizeClass: F('dimensions', 'class rule (PM)', null) },
  'T08.08': { seatForm: F(null, null, null, true), material: F('material', 'normalise', null), sizeClass: F('dimensions', 'class rule (PM)', null) },
  'T08.09': { material: F('material', 'normalise', null, true), sizeClass: F('dimensions', 'class rule (PM)', null), color: F('color_finish', 'normalise', null) },
  'T08.10': { pieceCount: F(null, null, 'Số món phụ kiện', true), material: F('material', 'normalise', 'Chất liệu'), finish: F('option_label', 'official finish (P2)', null) },
  'T08.11': { lineForm: F(null, null, null, true), length: F(null, null, null), material: F('material', 'normalise', null) },
  'T08.12': { capacity: F('capacity_l', 'number→chip', null, true), lid: F(null, null, null), material: F('material', 'normalise', null) },
  T09: { mount: F(null, null, 'Vị trí lắp', true), dryerForm: F(null, null, 'Chế độ sấy'), activation: F(null, null, null), sizeClass: F('dimensions', 'class rule (PM)', null) },
  'T10.03': { material: F('material', 'normalise', null), color: F('color_finish', 'normalise', null) },
  'T10.04': { application: F(null, null, null, true), activation: F(null, null, 'Loại Van Xả Tiểu', true), power: F(null, null, 'Nguồn'), connection: F(null, null, null) },
  'T10.05': { finish: F('option_label', 'official finish (P2)', null) },
  'T10.06': { material: F('material', 'normalise', 'Chất liệu') },
  'T10.07': { material: F('material', 'normalise', null) },
  'T10.08': { material: F('material', 'normalise', 'Chất liệu') },
  'T10.09': { material: F('material', 'normalise', null) },
  'T10.11': { finish: F('option_label', 'official finish (P2)', null) },
  'T10.15': { material: F('material', 'normalise', null) },
  'T10.16': { material: F('material', 'normalise', null) },
};
const plan = JSON.parse(readFileSync(join(here, 'design-facet-plan.json'), 'utf8')).plan;
const cov = j('07b-facet-coverage.json').facet_coverage;
const split = j('11b-split-coverage.json').split_coverage;
const leg = j('07d-legacy-facet-candidates-toto-inax.json').legacy_toto_inax_specs;
const legacyTypeOf = (pt) => LEGACY_TYPE_TO_48[pt] || null;
const legacyCov = (t, key) => {
  if (!key) return [null, null];
  let num = 0, den = 0;
  for (const [k, d] of Object.entries(leg.denominators)) {
    const [, pt] = k.split('|');
    if (legacyTypeOf(pt) === t) den += d;
  }
  for (const [k, v] of Object.entries(leg.coverage)) {
    const [key2, , pt] = k.split('|');
    if (key2 === key && legacyTypeOf(pt) === t) num += v[0];
  }
  return den ? [num, den] : [null, null];
};
const facets = [[
  'type48', 'facet_key', 'facet_label_vi', 'control', 'importance', 'public_cards', 'test_source', 'transform', 'test_known_cards', 'test_coverage_pct',
  'test_distinct_values', 'legacy_candidate_key', 'legacy_products_with_value', 'legacy_products_in_type', 'legacy_coverage_pct', 'status', 'work_package',
]];
const status = { };
for (const { t } of TYPES) {
  const den = cov.denominators[`public|${t}`]?.[0] ?? 0;
  for (const [key, label, control] of plan[t] || []) {
    const m = (MAP[t] || {})[key] || F(null, null, null);
    let known = null, distinct = null;
    if (m.attr === 'shower_function' || m.attr === 'water_type') {
      const s = split[t] || {};
      known = m.transform.includes('mount') ? (s.mount_products ?? 0) : m.transform.includes('sensor') && key === 'control' ? (s.control_sensor_products ?? 0) : (s.temp_products ?? 0);
      distinct = cov.coverage[`public|${t}|${m.attr}`]?.[2] ?? 0;
    } else if (m.attr && m.attr !== 'option_label') {
      const c = cov.coverage[`public|${t}|${m.attr}`];
      known = c ? c[0] : 0; distinct = c ? c[2] : 0;
    }
    const [ln, ld] = legacyCov(t, m.legacy);
    const tc = known === null ? null : pct(known, den);
    let st, wp;
    if (den === 0) { st = 'NO_PUBLIC_CARDS'; wp = typeClass(t) === 'Z1_absent_in_source_population' ? 'DEFERRED' : 'after P0'; }
    else if (m.attr === 'option_label') { st = 'FINISH_P2'; wp = 'P2'; }
    else if (m.transform === 'class rule (PM)') { st = 'NEEDS_PM_RULE'; wp = 'P1-D'; }
    else if (known !== null && tc >= 90 && (distinct ?? 0) >= 2 && ['enum', 'number→chip', 'length range'].includes(m.transform)) { st = 'READY'; wp = '-'; }
    else if (known !== null && tc >= 75) { st = 'NORMALISE'; wp = 'P1-A'; }
    else if (ln && ld && pct(ln, ld) >= 50) { st = 'LEGACY_CANDIDATE'; wp = 'P1-B'; }
    else if (known) { st = 'PARTIAL'; wp = 'P1-C'; }
    else { st = 'NO_SOURCE'; wp = m.important ? 'P1-C' : 'DEFERRED'; }
    status[st] = (status[st] || 0) + 1;
    facets.push([t, key, label, control, m.important ? 'important' : 'supplementary', den, m.attr, m.transform, known, tc, distinct, m.legacy, ln, ld, ln && ld ? pct(ln, ld) : null, st, wp]);
  }
}
writeFileSync(join(outDir, 'facet-matrix.csv'), csv(facets));

// ---------- 3. manifest: SQL file sha256 + output digests ----------
const sqlDir = join(here, 'sql');
const files = readdirSync(sqlDir).filter((f) => f.endsWith('.sql')).sort();
const digestOf = (o) => {
  const found = [];
  const walk = (x) => { if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (k === 'digest_md5' || k === 'md5') found.push(v); else walk(v); } };
  walk(o); return found;
};
const outputs = readdirSync(join(outDir, 'out')).filter((f) => f.endsWith('.json')).sort()
  .map((f) => ({ file: `out/${f}`, digests: digestOf(j(f)) }));
const manifest = {
  issue: 647, audit: 'CA-DI02', captured_at: '2026-12-04', test_ref: 'uybumsnyqpwcidjxmfsv', production_ref: 'bonxyxluzlxfkdetryoo (read-only legacy dpg_app)',
  design_ref: 'dongphugia-design edb09d2 (Listing v1.0.1)',
  sql: files.map((f) => ({ file: `scripts/audit/ca-di02/sql/${f}`, sha256: createHash('sha256').update(readFileSync(join(sqlDir, f))).digest('hex') })),
  outputs, type_summary: typeSummary, facet_status: status, facet_cells: facets.length - 1,
};
writeFileSync(join(outDir, 'MANIFEST.json'), JSON.stringify(manifest, null, 1) + '\n');
console.log(JSON.stringify({ typeSummary, status, facetCells: facets.length - 1 }, null, 1));
