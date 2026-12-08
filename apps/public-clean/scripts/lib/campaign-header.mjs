// MEGA SALE campaign header (Design Lab R05, commit 2fc03067): bronze/gold announcement inside the fixed header stack (three campaign slides,
// automatic 5 s advance, close/swipe/keyboard, paused on hover/focus/touch/background and reduced motion) and the MEGA SALE CTA
// (end of the product-group navigation on desktop/tablet, beside search on small screens). Everything is taken from the pinned
// Design Lab page and applied by asserted transforms, so a design change fails the build instead of drifting silently.
import { must, readDesign } from './transform.mjs'

const SRC = () => readDesign('patterns/unified-header-uh02-r02/mega-sale.html')

function pieces() {
  const src = SRC()
  const styles = [...src.matchAll(/<style>(?:#review-header \.uh-mega-sale\{|\/\* (?:Year-end campaign|Campaign R0[345]))[\s\S]*?<\/style>/g)].map(m => m[0])
  if (styles.length !== 5) throw new Error('campaign header: expected 5 style blocks, found ' + styles.length)
  const aside = [...src.matchAll(/<aside class="announcement" id="announcement"[\s\S]*?<\/aside>/g)].map(m => m[0])
  if (aside.length !== 1) throw new Error('campaign header: announcement markup changed')
  const cta = Object.fromEntries([...src.matchAll(/<a class="uh-mega-sale uh-mega-sale--(mobile|desktop)"[\s\S]*?<\/a>/g)].map(m => [m[1], m[0]]))
  if (!cta.mobile || !cta.desktop) throw new Error('campaign header: CTA markup changed')
  for (const markup of [aside[0], cta.mobile, cta.desktop]) if (!/href="\/uudaicuoinam2026\/"/.test(markup)) throw new Error('campaign header: link target changed')
  const js = /function shiftAnnouncement\(delta\)[\s\S]*?startCampaignSlide\(\);/.exec(src)?.[0]
  if (!js || !js.includes('5000') || js.includes("announcement-prev")) throw new Error('campaign header: script changed')
  return { styles, aside: aside[0], cta, js }
}

/** Markup and styles of the campaign header on a Public page. */
export function applyCampaignHeader(html) {
  const p = pieces()
  html = must(html, /<aside class="announcement" id="announcement"[\s\S]*?<\/aside>/, '', 1, 'legacy announcement')
  const open = '<header class="sample a review-header" id="review-header" aria-label="Điều hướng chính">'
  html = must(html, open, open + p.aside, 1, 'campaign announcement inside header')
  html = must(html, '<div class="mobile-search">', '<div class="mobile-search">' + p.cta.mobile, 1, 'campaign mobile CTA')
  const rail = 'aria-controls="uh-group-rail" disabled><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button></div>'
  html = must(html, rail, rail + p.cta.desktop, 1, 'campaign desktop CTA')
  return must(html, '</head>', p.styles.join('') + '</head>', 1, 'campaign styles')
}

/** Header runtime: automatic advance, no chevrons (the legacy previous/next listeners are removed). */
export function patchCampaignHeaderJs(js) {
  const p = pieces()
  const start = js.indexOf('function shiftAnnouncement(delta)')
  const tail = "$('.announcement-next').addEventListener('click',()=>shiftAnnouncement(1));\n"
  const end = js.indexOf(tail)
  if (start < 0 || end < start) throw new Error('campaign header js: anchors not found')
  return js.slice(0, start) + p.js + '\n' + js.slice(end + tail.length)
}
