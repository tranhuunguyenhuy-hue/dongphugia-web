#!/usr/bin/env node
// Project CA (#618): render the evidence matrix (aggregates only) from build-evidence summary.json as Markdown.
//   node scripts/catalogue-alignment/render-matrix.mjs <summary.json>
import { readFileSync } from 'node:fs'
import { byCodePoint } from './html.mjs'

const GROUP_LABEL = {
  'bon-cau': 'Bồn cầu (incl. legacy toilet parts)', 'nap-bon-cau': 'Nắp bồn cầu', 'phu-kien-bon-cau': 'Phụ kiện bồn cầu', 'than-bon-cau': 'Thân bồn cầu',
  'bon-tieu': 'Bồn tiểu', lavabo: 'Lavabo', 'voi-chau': 'Vòi chậu', 'sen-tam': 'Sen tắm', 'bon-tam': 'Bồn tắm',
  'phu-kien-phong-tam': 'Phụ kiện phòng tắm', 'may-say-tay': 'Máy sấy tay', 'voi-rua-chen': 'Vòi rửa chén', '(unclassified)': '(official, unclassified)', '(none)': '(no legacy group)',
}

export function renderMatrix(summary) {
  const out = []
  for (const [brand, s] of Object.entries(summary.brands)) {
    out.push(`**${brand}** — official product pages ${s.official.pages_parsed} (fetch failures ${s.official.fetch_failures}), catalogue-only codes ${s.catalogue_only_codes}; legacy rows ${s.reconciliation.denominators.legacy_rows}.`, '')
    out.push('| Legacy group | Legacy rows (active) | Exact | Candidate | Unpublished combination / partial | Conflict | No official evidence | Official items (pages) | …exact-linked | …without legacy row |')
    out.push('|---|---|---|---|---|---|---|---|---|---|')
    const rows = Object.entries(s.matrix).sort(([a], [b]) => byCodePoint(a, b))
    const tot = {}
    for (const [g, m] of rows) {
      for (const [k, v] of Object.entries(m)) tot[k] = (tot[k] ?? 0) + v
      out.push(`| ${GROUP_LABEL[g] ?? g} | ${m.legacy_rows} (${m.legacy_active}) | ${m.exact} | ${m.candidate} | ${m.combination_or_partial} | ${m.conflict} | ${m.no_official_evidence} | ${m.official_items} | ${m.official_items_exact_linked} | ${m.official_items_without_legacy} |`)
    }
    out.push(`| **Total** | **${tot.legacy_rows} (${tot.legacy_active})** | **${tot.exact}** | **${tot.candidate}** | **${tot.combination_or_partial}** | **${tot.conflict}** | **${tot.no_official_evidence}** | **${tot.official_items}** | **${tot.official_items_exact_linked}** | **${tot.official_items_without_legacy}** |`, '')
    out.push(`Classes: ${Object.entries(s.reconciliation.counts).sort(([a], [b]) => byCodePoint(a, b)).map(([k, v]) => `${k} ${v}`).join(' · ')}. Duplicate identity groups ${s.reconciliation.duplicate_groups}; review groups ${s.reconciliation.review_groups}.`, '')
  }
  return out.join('\n')
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(renderMatrix(JSON.parse(readFileSync(process.argv[2], 'utf8'))))
