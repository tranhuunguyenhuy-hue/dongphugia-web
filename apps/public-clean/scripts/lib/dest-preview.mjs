// Build of /a/dest-preview.js (#696 Owner final UAT 7731842340): the destination preview uses the approved PDP / Listing template markup and the
// template's own CSS, re-scoped to #pvpdp / #pvpl (ids pdp-* -> pvpdp-*, pl-* -> pvpl-*) so it can sit inside any page without touching that page,
// plus the exact Design Lab R02.1 placeholder rules (design commit 65080d1, page-state-gallery-v1/review.js).
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const strip = c => c.replace(/\/\*[\s\S]*?\*\//g, '')
function blocks(css) { const out = []; let d = 0, s = 0; for (let i = 0; i < css.length; i++) { const c = css[i]; if (c === '{') d++; else if (c === '}') { d--; if (d === 0) { out.push(css.slice(s, i + 1).trim()); s = i + 1 } } } return out }
/** Splits a selector list on its top-level commas only (`:is(img, svg)` stays whole). */
function splitSelectors(head) { const out = []; let d = 0, s = 0; for (let i = 0; i < head.length; i++) { const c = head[i]; if (c === '(' || c === '[') d++; else if (c === ')' || c === ']') d--; else if (c === ',' && d === 0) { out.push(head.slice(s, i).trim()); s = i + 1 } } out.push(head.slice(s).trim()); return out.filter(Boolean) }
/** Keeps the selectors accepted by `keep` (inside @media / @container / @supports too); drops every other rule and at-rule. */
export function filterCss(css, keep) {
  const res = []
  for (const b of blocks(strip(css))) {
    const head = b.slice(0, b.indexOf('{')).trim()
    if (/^@(media|container|supports)\b/.test(head)) { const inner = filterCss(b.slice(b.indexOf('{') + 1, -1), keep); if (inner) res.push(head + '{' + inner + '}'); continue }
    if (head.startsWith('@')) continue
    const sels = splitSelectors(head).filter(keep)
    if (sels.length) res.push(sels.join(',') + b.slice(b.indexOf('{')))
  }
  return res.join('')
}
const inlineCss = html => [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(x => x[1]).join('\n')
function element(html, open) {
  const i = html.indexOf(open); if (i < 0) throw new Error('dest-preview: missing ' + open)
  const re = /<(\/?)div\b[^>]*>/g; re.lastIndex = i; let d = 0, t
  while ((t = re.exec(html))) { if (t[1]) d--; else d++; if (d === 0) return html.slice(i, re.lastIndex) }
  throw new Error('dest-preview: unbalanced ' + open)
}
const inner = (el, open) => el.slice(open.length, -'</div>'.length)
const renameIds = (html, from, to) => html.replace(new RegExp(`\\b(id|for|aria-controls|aria-labelledby|aria-describedby)="${from}`, 'g'), `$1="${to}`)

// Approved R02.1 placeholder rules (review.js), verbatim; plus the in-place swap: origin main children are hidden while a preview is shown.
const R02 = '.dpg-r02-mask{position:relative!important;isolation:isolate;color:transparent!important;text-shadow:none!important;pointer-events:none!important}.dpg-r02-mask>*{visibility:hidden!important}.dpg-r02-mask::after{content:"";position:absolute;inset:0;z-index:3;background:#edf1f4;border-radius:inherit;pointer-events:none}'
  + '.dpg-r02-line{color:transparent!important;text-shadow:none!important;background:#edf1f4!important;border-radius:3px!important}.dpg-r02-line>*{visibility:hidden!important}'
  + '.dpg-r02-image{visibility:hidden!important}.dpg-r02-image-parent{background:#edf1f4!important;pointer-events:none!important}.dpg-r02-disabled{pointer-events:none!important;opacity:.5}'
  + '[data-dpg-pv-hidden]{display:none!important}[data-dpg-pv]{pointer-events:none}'

const PDP_SKIP = /#pdp-(related|bar|modal|toast|doc|spec|overview|components|content|details|parts|description|documents|accessory|install|config|options|colors|color|thumbs)|\.p-(content|tab|similar|bar|modal|toast|doc|spec|install|rel|thumbs|options|colors|choice|selectors|variant)\b/
const PL_SKIP = /#pl-filters|#ff-(?:dialog|panel|apply|chips|result)|\.ff-(?:panel|close|chip|option|section|result)|dialog|\.pl-pager|#pl-status|\.pl-status|\.pl-touch|\.pl-rail|\.pl-uat|data-uat|:hover|:focus|\.pl-open|data-dpg/

export function buildDestPreview(templates, readDesign, P) {
  // PDP: identity, gallery and commerce column of the template (the below-the-fold sections are not previewed).
  const pdp = element(templates.pdp, '<div id="pdp">')
  const wrap = inner(pdp, '<div id="pdp">')
  const gridStart = wrap.indexOf('<div class="p-grid">')
  const grid = element(wrap, '<div class="p-grid">')
  let pdpHtml = wrap.slice(0, gridStart) + grid + '</div>' // p-wrap stays open in `wrap`: close it after the grid
  pdpHtml = renameIds(pdpHtml.replace('<!--DPG:HERO-->', ''), 'pdp', 'pvpdp')
    .replace('id="pvpdp-install"', 'id="pvpdp-install" hidden').replace('<div class="p-help">', '<div class="p-help" hidden>')
  const pdpCss = filterCss(inlineCss(templates.pdp), s => /^#pdp(\b|-)/.test(s) && !PDP_SKIP.test(s)).replace(/#pdp\b(?!-)/g, '#pvpdp').replace(/#pdp-/g, '#pvpdp-')

  // Listing: the frame of the template with its own grid; product cards are the shared Product Card in placeholder form.
  const pl = element(templates.listing, '<div class="frame" id="pl">')
  // The filter panel / dialog / status are interactive states of the real page (built by its runtime), not part of the first view's geometry.
  let plInner = inner(pl, '<div class="frame" id="pl">')
  plInner = plInner.replace(element(plInner, '<div id="ff-filter-home">'), '<div id="ff-filter-home"><aside class="pl-filter"></aside></div>').replace(/<dialog id="ff-dialog"[\s\S]*?<\/dialog>/, '').replace(/<div class="pl-status" id="pl-status"[^>]*><\/div>/, '')
    .replace('<h1 class="pl-sr-only" id="pl-heading"', '<h1 class="pl-sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap" id="pl-heading"')
  const plHtml = renameIds(plInner, 'pl', 'pvpl').replace(/\bid="gn"/, 'id="pvgn"').replace(/\b(id|for|aria-controls|aria-labelledby)="ff-/g, '$1="pvff-')
  const cardCss = ['shared-product-card/product-card-v1.css', 'shared-product-card/product-card-polish-v1.css', 'unified-listing-uh02-r02/listing-v1-tokens.css'].map(f => readDesign(P + f)).join('\n')
  const plCss = filterCss(cardCss + '\n' + readDesign('components/selection-compact.css') + '\n' + inlineCss(templates.listing), s => /^#pl(\b|-)/.test(s) && !PL_SKIP.test(s))
    .replace(/#pl\b(?!-)/g, '#pvpl').replace(/#pl-/g, '#pvpl-').replace(/#gn\b/g, '#pvgn').replace(/#ff-/g, '#pvff-')

  // One shared Product Card rendered by the approved renderer itself, in placeholder form (texts sized like real ones; masked at runtime).
  const sandbox = { window: {} }
  vm.runInNewContext(readDesign(P + 'shared-product-card/product-card-v1.js'), sandbox)
  const html = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const render = sandbox.window.DPGProductCard.create({ html, state: { cta: 'compact' }, eligible: p => p.options })
  const model = { id: 'pv', brand: 'TOTO', name: 'Bồn cầu một khối kèm nắp rửa điện tử Washlet', type: 'T01',
    options: [{ code: 'MS625DW11#XW', skuId: '0', price: 10000000, old: null, photo: '/images/logo-icon.svg', eligibility: 'detail', spec: [], voucher: 0, finish: null, color: null }] }
  const card = render(model, model.options[0])
    .replace(/\s(data-pl-(detail|card|id|code|sku|action)|title|aria-label|alt)="[^"]*"/g, '')

  const js = readFileSync(new URL('../runtime/dest-preview.js', import.meta.url), 'utf8')
  const put = (src, mark, value) => { if (!src.includes(`'/*__${mark}__*/'`)) throw new Error('dest-preview: placeholder ' + mark); return src.replace(`'/*__${mark}__*/'`, () => JSON.stringify(value)) }
  return put(put(put(put(js, 'PV_CSS', R02 + pdpCss + plCss), 'PV_PDP', pdpHtml), 'PV_PL', plHtml), 'PV_CARD', card)
}
