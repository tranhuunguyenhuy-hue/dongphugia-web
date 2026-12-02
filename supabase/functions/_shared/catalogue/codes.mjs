// Project CA (#618): code identity helpers shared by the research scripts and the Admin API import (single source).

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
