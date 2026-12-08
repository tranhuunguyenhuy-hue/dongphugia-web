// Articles v1.0 (Owner-accepted): server-rendered listing R0.7 and detail R1.2 from real published records.
import type { Article } from '../data/blog'
import { esc } from './page'
import { renderContent } from './richtext'

const COVERS = '/d/patterns/home/assets/category-covers-v1/'
export const articleHref = (a: Pick<Article, 'categorySlug' | 'slug'>) => `/bai-viet/${a.categorySlug}/${a.slug}`

/** dd/mm/yyyy in Vietnam time (UTC+7, no DST), independent of runtime ICU data. */
export function viDate(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 7 * 3600_000)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`
}

/** Decorative stand-in used only when a post has no cover (listing cards); never a claim about the article content. */
export function fallbackCover(a: Pick<Article, 'title' | 'slug'>): string {
  const t = `${a.title} ${a.slug}`.toLowerCase()
  if (/\bsen\b|vòi|voi-sen/.test(t)) return COVERS + 't04-voi-sen.webp'
  if (/bồn cầu|bon-cau|nắp rửa|nap-rua/.test(t)) return COVERS + 't01-bon-cau.webp'
  return COVERS + 't05-bon-tam.webp'
}
function media(a: Article, w: number, h: number, mode: 'lazy' | 'eager' = 'lazy'): string {
  const fb = fallbackCover(a)
  const src = a.cover ?? fb
  return `<img src="${esc(src)}"${a.cover ? ` data-fallback="${fb}"` : ''} alt="" ${mode === 'eager' ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" referrerpolicy="no-referrer" width="${w}" height="${h}">`
}

const card = (a: Article) => `<article class="ar-card" data-cat="${esc(a.categorySlug)}"><a href="${esc(articleHref(a))}"><div class="ar-media">${media(a, 1000, 600)}</div><div class="ar-card-content"><span class="ar-topic">${esc(a.category)}</span><h3>${esc(a.title)}</h3>${a.excerpt ? `<p class="ar-excerpt">${esc(a.excerpt)}</p>` : ''}<p class="ar-date">${viDate(a.publishedAt)}</p></div></a></article>`

// ---------- Listing ----------
export function listingTop(list: Article[]): string {
  const [hero, ...rest] = list
  const latest = rest.slice(0, 4)
  return `<section class="ar-editorial-top" aria-label="Bài viết nổi bật và mới nhất"><a class="ar-hero-card" href="${esc(articleHref(hero))}" aria-label="${esc(hero.title)}"><div class="ar-media">${media(hero, 1000, 600, 'eager')}</div><div class="ar-hero-caption"><span class="ar-topic">${esc(hero.category)}</span><h2>${esc(hero.title)}</h2><p class="ar-date">${viDate(hero.publishedAt)}</p></div></a>${latest.length ? `<section class="ar-latest" aria-labelledby="ar-latest-title"><h2 class="ar-section-title" id="ar-latest-title">Bài viết mới nhất</h2><div class="ar-latest-list">${latest.map(a => `<a class="ar-latest-item" href="${esc(articleHref(a))}"><div class="ar-media">${media(a, 1000, 600)}</div><div class="ar-latest-copy"><h3>${esc(a.title)}</h3><p class="ar-date">${viDate(a.publishedAt)}</p></div></a>`).join('')}</div></section>` : ''}</section>`
}
export function listingTabs(list: Article[]): string {
  const seen = new Map<string, string>()
  for (const a of list) if (!seen.has(a.categorySlug)) seen.set(a.categorySlug, a.category)
  return '<button data-filter="all" aria-pressed="true">Tất cả</button>' +
    [...seen].map(([slug, name]) => `<button data-filter="${esc(slug)}" aria-pressed="false">${esc(name)}</button>`).join('')
}
export const listingGrid = (list: Article[]) => list.map(card).join('')
export const listingCount = (list: Article[]) => `${list.length} bài viết`

// ---------- Detail ----------
const ICON = '<svg class="ad-faq-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12h14"/><path class="ad-faq-vertical" d="M12 5v14"/></svg>'
const textOf = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
const norm = (s: string) => textOf(s).replace(/&amp;/g, '&').toLowerCase()
const FAQ_TITLE = /^(?:\d+\s*[.)]\s*)?(?:câu hỏi thường gặp|câu hỏi\b|faq\b|hỏi đáp)/i

/** Drops a leading <h1>/<h2> that only repeats the article title (the template already renders it as the page H1). */
function dropDuplicateTitle(raw: string, title: string): string {
  return raw.replace(/^\s*<(h[12])[^>]*>([\s\S]*?)<\/\1>\s*/i, (m, _t: string, t: string) => (norm(t) === norm(title) ? '' : m))
}
/** CMS image placeholder boxes ("Hình ảnh đang được cập nhật") carry no editorial content. */
const PLACEHOLDER = /<p>\s*Hình ảnh đang được cập nhật\s*<\/p>/gi

/**
 * Verified FAQ section = an H2 whose title is a FAQ title, followed by one or more H3 questions that each have a non-empty
 * answer. Every heading and answer is preserved in order. Anything else stays exactly as published (plain section).
 */
function faqSection(sec: string, id: string): string | null {
  const m = /^<h2>([\s\S]*?)<\/h2>([\s\S]*)$/.exec(sec)
  if (!m || !FAQ_TITLE.test(textOf(m[1]))) return null
  const chunks = m[2].split(/(?=<h3>)/)
  const lead = chunks[0].startsWith('<h3>') ? '' : chunks.shift()!
  const groups = chunks
  if (!groups.length) return null
  const items: string[] = []
  for (const g of groups) {
    const q = /^<h3>([\s\S]*?)<\/h3>([\s\S]*)$/.exec(g)
    if (!q || !textOf(q[1]) || !(textOf(q[2]) || /<img\b/.test(q[2]))) return null
    items.push(`<details class="ad-faq-item"${items.length === 0 ? ' open' : ''}><summary><span class="ad-faq-question">${textOf(q[1])}</span>${ICON}</summary><div class="ad-faq-answer">${q[2]}</div></details>`)
  }
  return `<section class="ad-faq" aria-labelledby="${id}"><h2 id="${id}">${m[1]}</h2>${lead}<div class="ad-faq-list">${items.join('')}</div></section>`
}

export function articleBody(raw: string, title: string): { html: string; toc: { id: string; text: string }[]; faq: number } {
  const safe = renderContent(dropDuplicateTitle(raw ?? '', title)).replace(PLACEHOLDER, '')
  const toc: { id: string; text: string }[] = []
  let faq = 0
  const html = safe.split(/(?=<h2>)/).map(part => {
    const h = /^<h2>([\s\S]*?)<\/h2>/.exec(part)
    if (!h) return part
    const id = `ad-section-${toc.length + 1}`
    toc.push({ id, text: textOf(h[1]) })
    const f = faqSection(part, id)
    if (f) { faq += (f.match(/<details /g) ?? []).length; return f }
    return part.replace('<h2>', `<h2 id="${id}">`)
  }).join('')
  return { html, toc, faq }
}

export function detailHtml(post: Article, related: Article[]): string {
  const body = articleBody(post.content ?? '', post.title)
  const showToc = body.toc.length >= 2
  const meta = [post.author, viDate(post.publishedAt), post.readingTime ? `${post.readingTime} phút đọc` : ''].filter(Boolean)
  return `<article class="ar-detail ad-v1" data-detail="${esc(post.slug)}"><a class="ar-back" href="/bai-viet">← Tất cả bài viết</a><header class="ad-header"><p class="ad-kicker">${esc(post.category)}</p><h1>${esc(post.title)}</h1>${post.excerpt ? `<p class="ad-excerpt">${esc(post.excerpt)}</p>` : ''}<div class="ad-meta">${meta.map(m => `<span>${esc(m)}</span>`).join('')}</div></header>${post.cover ? `<div class="ad-cover"><img src="${esc(post.cover)}" alt="" decoding="async" referrerpolicy="no-referrer" width="1600" height="1000"></div>` : ''}<div class="ad-reading${showToc ? '' : ' ad-no-toc'}">${showToc ? `<aside class="ad-toc"><details open><summary>Mục lục</summary><nav aria-label="Mục lục bài viết">${body.toc.map(t => `<a href="#${t.id}">${t.text}</a>`).join('')}</nav></details></aside>` : ''}<div class="ad-prose">${body.html}</div></div>${related.length ? `<section class="ad-related" aria-labelledby="ad-related-title"><h2 id="ad-related-title">Bài viết liên quan</h2><div class="ar-grid">${related.map(card).join('')}</div></section>` : ''}</article>`
}
