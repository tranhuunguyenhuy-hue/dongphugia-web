// Reads saved results of the read-only export queries (snapshot-sql.mjs exportSql) and returns validated chunks per table.
// The result files hold JSON text of the shape [{"r": {tbl, n, first, last, md5, rows: [row jsonb texts]}}, ...] wrapped in the access tool's envelope.
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

const ENVELOPE = /<untrusted-data-[0-9a-f-]+>\n([\s\S]*)\n<\/untrusted-data-[0-9a-f-]+>/

export function parseResultFile(text) {
  let outer
  try { outer = JSON.parse(text) } catch { return [] }
  const m = ENVELOPE.exec(outer?.result ?? '')
  if (!m) return []
  let rows
  try { rows = JSON.parse(m[1]) } catch { return [] }
  if (!Array.isArray(rows)) return []
  return rows.map((x) => x?.r).filter((r) => r && typeof r.tbl === 'string' && Array.isArray(r.rows) && typeof r.md5 === 'string')
}

/** Collect chunks from every file of a directory. Identical chunks (same table, first key, md5) are de-duplicated; conflicting ones fail. */
export function collectChunks(dir) {
  const byTable = new Map()
  for (const f of readdirSync(dir).sort()) {
    for (const c of parseResultFile(readFileSync(path.join(dir, f), 'utf8'))) {
      if (c.rows.length !== c.n) throw new Error(`CHUNK_ROW_COUNT_MISMATCH:${c.tbl}:${f}`)
      const list = byTable.get(c.tbl) ?? []
      const same = list.find((x) => JSON.stringify(x.first) === JSON.stringify(c.first))
      if (same) { if (same.md5 !== c.md5 || same.n !== c.n) throw new Error(`CHUNK_CONFLICT:${c.tbl}:${JSON.stringify(c.first)}`); continue }
      list.push({ tbl: c.tbl, n: c.n, first: c.first, last: c.last, md5: c.md5, rows: c.rows, file: f })
      byTable.set(c.tbl, list)
    }
  }
  for (const list of byTable.values()) list.sort((a, b) => (a.first[0] < b.first[0] ? -1 : a.first[0] > b.first[0] ? 1 : 0))
  return byTable
}
