// Project CA (#618): extract the item codes (and, where printed next to them, prices) that an OFFICIAL catalogue
// PDF mentions. Input is the output of `pdftotext -layout <catalogue.pdf>` (run manually; the PDF is not committed).
// Lossy by nature: a code found here is evidence that the manufacturer's catalogue names it; a missing code proves
// nothing. Prices are only paired when printed on the same line after the code.

import { byCodePoint } from './html.mjs'

// Letter-spaced runs such as "A C - 2 7 0 0 + C W - K B 2 2 AV N" are rejoined before matching.
export function collapseSpacedRuns(line) {
  return String(line).replace(/(?<![A-Za-z0-9])((?:[A-Z0-9+\-/()]{1,2}(?: |$)){4,})/g, (m) => `${m.replace(/ /g, '')} `)
}

const CODE = {
  INAX: String.raw`[A-Z]{1,5}-[A-Z0-9]{1,8}[A-Z0-9-]*(?:[+/][A-Z]{0,4}-?[A-Z0-9\-()]+)*`,
  TOTO: String.raw`[A-Z]{1,5}[0-9]{2,5}[A-Z0-9]*(?:#[A-Z0-9]{1,5})?(?:\/[A-Z]{1,5}[0-9]{2,5}[A-Z0-9]*(?:#[A-Z0-9]{1,5})?)*`,
}

/** -> [{ code, prices: [vnd...] }] sorted by code; deterministic. */
export function extractCatalogueCodes(text, brand) {
  const codeRe = CODE[brand]
  if (!codeRe) throw new Error(`no catalogue code pattern for ${brand}`)
  const found = new Map()
  const paired = new RegExp(`(?<![A-Z0-9-])(${codeRe})\\s{2,}(\\d{1,3}(?:\\.\\d{3}){1,3})(?![\\d.])`, 'g')
  const bare = new RegExp(`(?<![A-Z0-9-])(${codeRe})(?![A-Za-z0-9])`, 'g')
  for (const raw of String(text).split('\n')) {
    const line = collapseSpacedRuns(raw)
    for (const m of line.matchAll(bare)) if (!found.has(m[1])) found.set(m[1], new Set())
    for (const m of line.matchAll(paired)) found.get(m[1])?.add(Number(m[2].replace(/\./g, '')))
  }
  return [...found].sort(([a], [b]) => byCodePoint(a, b)).map(([code, prices]) => ({ code, prices: [...prices].sort((a, b) => a - b) }))
}

/** Records in the same shape as parsed product pages, tagged as catalogue evidence. */
export function catalogueRecords(text, brand, { url, version }) {
  return extractCatalogueCodes(text, brand).map(({ code, prices }) => ({
    brand, market: 'VN', source: 'catalogue_pdf', url: `${url}#${encodeURIComponent(code)}`, canonical_url: `${url}#${encodeURIComponent(code)}`,
    published_version: version, product_code: code, page_title_code: null, name: null,
    list_price_vnd: prices.length === 1 ? prices[0] : null, price_conflict: prices.length > 1 ? prices : undefined,
    finishes: [], specs: [], features: [], parser: 'ca-catalogue-text/1',
  }))
}
