import { TEMPLATES } from '../generated/pages'
import { CONTEXT_ROUTES } from './contexts'
import CONTACT from '../config/contact.json'

export const jsonForScript = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

export function page(name: string, replacements: Record<string, string> = {}, title?: string, status = 200): Response {
  let html = TEMPLATES[name]
  if (!html) throw new Error('TEMPLATE_MISSING ' + name)
  for (const [marker, value] of Object.entries(replacements)) {
    if (!html.includes(marker)) throw new Error('MARKER_MISSING ' + marker)
    html = html.split(marker).join(value)
  }
  if (title) html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
  html = html.replace('</head>', `<script>window.DPG_CONTEXTS=${jsonForScript(CONTEXT_ROUTES)};window.DPG_CONTACT=${jsonForScript(CONTACT)}</script></head>`)
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate' } })
}
