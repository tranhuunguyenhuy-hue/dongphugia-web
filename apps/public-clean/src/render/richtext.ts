import { legacyMedia } from '../data/media'
import { esc } from './page'

const ALLOWED = new Set(['p', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'br', 'blockquote', 'a', 'img', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr'])
const VOID = new Set(['br', 'img', 'hr'])
const attr = (src: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(src)?.slice(1).find(v => v !== undefined) ?? null
const safeUrl = (u: string | null, allowRelative: boolean) => {
  if (!u) return null
  const v = u.trim().replace(/&amp;/g, '&')
  if (allowRelative && /^\/(?!\/)/.test(v)) return v
  try { const x = new URL(v); return x.protocol === 'https:' && !x.username && !x.password ? x.href : null } catch { return null }
}

/** Allowlist sanitizer for HTML article bodies; plain text/markdown-lite is converted to paragraphs. Never passes through script, events or styles. */
export function renderContent(raw: string): string {
  const src = (raw ?? '').replace(/\r\n?/g, '\n').slice(0, 200_000)
  if (!/<\/?(p|h[1-6]|ul|ol|li|div|br|strong|em|a|img|table|blockquote)\b/i.test(src)) return plain(src)
  const cleaned = src.replace(/<(script|style|iframe|object|embed|form)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<!--[\s\S]*?-->/g, '')
  const out: string[] = []
  const open: string[] = []
  let last = 0
  const text = (t: string) => out.push(t.replace(/&(?!#?\w{1,8};)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))
  for (const m of cleaned.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^<>]*)>/g)) {
    text(cleaned.slice(last, m.index)); last = m.index! + m[0].length
    let tag = m[2].toLowerCase()
    if (tag === 'h1') tag = 'h2'
    if (tag === 'div' || tag === 'section') { out.push(m[1] ? '</p>' : '<p>'); continue }
    if (!ALLOWED.has(tag)) continue
    if (m[1]) { const i = open.lastIndexOf(tag); if (i >= 0) { while (open.length > i) out.push(`</${open.pop()}>`) } continue }
    if (tag === 'a') { const href = safeUrl(attr(m[3], 'href'), true); out.push(href ? `<a href="${esc(href)}" rel="noopener noreferrer">` : '<a>'); open.push('a'); continue }
    if (tag === 'img') { const s0 = safeUrl(attr(m[3], 'src'), false), s = s0 && legacyMedia(s0); if (s) out.push(`<img src="${esc(s)}" alt="${esc(attr(m[3], 'alt') ?? '')}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`); continue }
    out.push(`<${tag}>`); if (!VOID.has(tag)) open.push(tag)
  }
  text(cleaned.slice(last))
  while (open.length) out.push(`</${open.pop()}>`)
  return out.join('').replace(/<p>\s*<\/p>/g, '')
}

function inline(s: string) { return esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>') }
function plain(src: string): string {
  const blocks = src.split(/\n{2,}/).map(b => b.trim()).filter(Boolean)
  return blocks.map(b => {
    const h = /^(#{1,4})\s+(.+)$/.exec(b)
    if (h && !b.includes('\n')) return `<h2>${inline(h[2])}</h2>`
    if (b.split('\n').every(l => /^\s*[-*]\s+/.test(l))) return `<ul>${b.split('\n').map(l => `<li>${inline(l.replace(/^\s*[-*]\s+/, ''))}</li>`).join('')}</ul>`
    return `<p>${b.split('\n').map(inline).join('<br>')}</p>`
  }).join('')
}

/** Legacy fallback body (plain text; first line intro, "• " lines are the legacy bullet list). Escaped, never interpreted as HTML. */
export function legacyHtml(body: string): string {
  const lines = (body ?? '').split('\n').map(l => l.trim()).filter(Boolean)
  let out = '', list: string[] = []
  const flush = () => { if (list.length) out += `<ul>${list.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`; list = [] }
  for (const l of lines) { if (l.startsWith('• ')) list.push(l.slice(2)); else { flush(); out += `<p>${esc(l)}</p>` } }
  flush()
  return out
}
