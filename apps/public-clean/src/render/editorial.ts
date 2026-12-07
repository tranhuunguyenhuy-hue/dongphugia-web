import { esc } from './page'
import { renderContent } from './richtext'

/** Honest notice page body (held commerce routes, 404, unavailable data). */
export function noticeHtml(kicker: string, title: string, text: string, cta: [string, string] = ['/', 'Về trang chủ'], extra: [string, string][] = []) {
  return `<article><header class="ed-article-head"><p class="ed-kicker">${esc(kicker)}</p><h1>${esc(title)}</h1><p class="ed-lede">${esc(text)}</p></header><div class="ed-reading"><div class="ed-prose"><a class="ed-cta" href="${esc(cta[0])}">${esc(cta[1])} <span aria-hidden="true">→</span></a>${extra.map(([h, t]) => ` <a class="ed-cta" href="${esc(h)}">${esc(t)} <span aria-hidden="true">→</span></a>`).join('')}</div></div></article>`
}
/** Explicit choice list (ambiguous product code): links only, nothing pre-selected. */
export function choicesHtml(title: string, text: string, links: [string, string][]) {
  return `<article><header class="ed-article-head"><p class="ed-kicker">Sản phẩm</p><h1>${esc(title)}</h1><p class="ed-lede">${esc(text)}</p></header><div class="ed-reading"><div class="ed-prose"><ul>${links.map(([h, t]) => `<li><a href="${esc(h)}">${esc(t)}</a></li>`).join('')}</ul></div></div></article>`
}

/** Policy page with the actual published wording (sanitised). */
export function policyHtml(title: string, html: string) {
  return `<article><header class="ed-article-head"><p class="ed-kicker">Chính sách</p><h1>${esc(title)}</h1></header><div class="ed-reading"><div class="ed-prose">${renderContent(html)}</div></div></article>`
}
