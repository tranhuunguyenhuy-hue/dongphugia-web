import type { Env } from '../env'
import { withPublicLogin } from './db'
import { legacyMedia } from './media'
import RETIRED from '../config/retired.json'

export interface Article {
  id: string; title: string; slug: string; excerpt: string; category: string; categorySlug: string
  cover: string | null; publishedAt: string; author: string | null; readingTime: number | null; content?: string
}
interface Row {
  id: string | number; title: string; slug: string; excerpt: string | null; content?: string; thumbnail_url: string | null; cover_image_url: string | null
  published_at: string | Date; author_name: string | null; reading_time: number | null; category_name: string; category_slug: string
}
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** D01-E (#781): articles the Owner removed from the public website. The rows stay in the blog table; they are simply not served, listed or linked. */
export const isRetiredArticle = (slug: string) => RETIRED.articles.includes(slug)
const safeImage = (u: string | null) => { try { const x = new URL(u ?? ''); return x.protocol === 'https:' && !x.username && !x.password ? legacyMedia(x.href) : null } catch { return null } }
const toArticle = (r: Row, withContent = false): Article => ({
  id: String(r.id), title: r.title, slug: r.slug, excerpt: (r.excerpt ?? '').trim(), category: r.category_name, categorySlug: r.category_slug,
  cover: safeImage(r.cover_image_url) ?? safeImage(r.thumbnail_url), publishedAt: new Date(r.published_at).toISOString(),
  author: r.author_name, readingTime: r.reading_time, ...(withContent ? { content: r.content ?? '' } : {}),
})
const COLS = `p.id, p.title, p.slug, p.excerpt, p.thumbnail_url, p.cover_image_url, p.published_at, p.author_name, p.reading_time, c.name AS category_name, c.slug AS category_slug`
const FROM = `FROM dpg_app.blog_posts p JOIN dpg_app.blog_categories c ON c.id = p.category_id
  WHERE p.status = 'published' AND p.published_at IS NOT NULL AND c.is_active = true`

/** Published articles; returns null when the TEST login cannot read blog tables (reported as a data-contract gap). */
export async function articles(env: Env, limit = 24): Promise<Article[] | null> {
  try {
    return await withPublicLogin(env, async q => (await q<Row>(`SELECT ${COLS} ${FROM} ORDER BY p.published_at DESC, p.id DESC LIMIT $1`, [limit]))
      .filter(r => SLUG.test(r.slug) && SLUG.test(r.category_slug) && !isRetiredArticle(r.slug)).map(r => toArticle(r)))
  } catch (e) { console.error(JSON.stringify({ event: 'BLOG_UNAVAILABLE', message: String((e as Error).message).slice(0, 120) })); return null }
}
export async function article(env: Env, categorySlug: string, slug: string): Promise<{ post: Article; related: Article[] } | null> {
  if (!SLUG.test(categorySlug) || !SLUG.test(slug) || isRetiredArticle(slug)) return null
  try {
    return await withPublicLogin(env, async q => {
      const [r] = await q<Row>(`SELECT ${COLS}, p.content ${FROM} AND c.slug = $1 AND p.slug = $2 LIMIT 1`, [categorySlug, slug])
      if (!r) return null
      const rel = await q<Row>(`SELECT ${COLS} ${FROM} AND p.id <> $1 ORDER BY (c.slug = $2) DESC, p.published_at DESC LIMIT 3`, [r.id, categorySlug])
      return { post: toArticle(r, true), related: rel.map(x => toArticle(x)) }
    })
  } catch { return null }
}
