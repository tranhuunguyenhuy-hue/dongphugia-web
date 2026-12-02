// Project CA (#618): minimal, dependency-free HTML helpers for parsing manufacturer pages.
// Research tooling only: nothing here writes to a database or runs on a schedule.
import { createHash } from 'node:crypto'

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…' }

export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

/** Visible text of an HTML fragment, whitespace collapsed. */
export function text(fragment) {
  return decodeEntities(String(fragment ?? '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|div|tr|h[1-6]|ul|ol|table)>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
}

/** First capture of a regex, decoded to text, or null. */
export function pick(html, re) {
  const m = re.exec(html)
  return m ? text(m[1]) || null : null
}

/** Vietnamese money text ("24.175.000 ₫", "5,210,000 vnd") -> integer VND, or null. Never guesses. */
export function parseVnd(s) {
  if (s == null) return null
  const digits = String(s).replace(/[^0-9]/g, '')
  if (!digits) return null
  const n = Number(digits)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

/** Rows of a 2-column table body: [[label, value], ...] using visible text. */
export function tableRows(fragment) {
  const rows = []
  for (const tr of String(fragment ?? '').matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const cells = [...tr[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => text(c[1]))
    if (cells.length >= 2 && cells[0]) rows.push([cells[0], cells.slice(1).join(' ').trim()])
  }
  return rows
}

export function sha256(s) {
  return createHash('sha256').update(s).digest('hex')
}

/**
 * Comparison key for a manufacturer code. Used ONLY to find candidate matches; the raw code is always
 * preserved and is the identity. Uppercases and removes whitespace; punctuation (#, /, +, -, _) is kept
 * because it carries meaning that differs by manufacturer.
 */
export function matchKey(code) {
  return String(code ?? '').normalize('NFKC').toUpperCase().replace(/\s+/g, '')
}

/** Code-point string comparison: the same order on every machine and locale (unlike localeCompare). */
export function byCodePoint(a, b) {
  const x = String(a), y = String(b)
  return x < y ? -1 : x > y ? 1 : 0
}
