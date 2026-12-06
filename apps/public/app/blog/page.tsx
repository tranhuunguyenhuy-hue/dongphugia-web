import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getPublicAppEnvironment } from '../../src/config/env'
import { blogPostPath, historicalBlogImage } from '../../src/runtime/legacy-blog'
import { DesignV1Styles } from '../../src/design-v1/styles'
import { LegacyBlogCard } from '../../src/components/legacy-blog-card'
import { getPublicBlogPosts, getPublicBlogCategories } from '../../src/runtime/live-public-blog'

export const runtime = 'edge'
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Blog & Tin tức | Đông Phú Gia',
  description: 'Xu hướng thiết kế, kiến thức vật liệu xây dựng và hướng dẫn chọn thiết bị vệ sinh từ Đông Phú Gia.',
  alternates: { canonical: '/blog' },
  robots: { index: true, follow: true },
}

export default async function PublicNewsPage({ searchParams }: {
  searchParams: Promise<{ page?: string | string[] }>
}) {
  const { page } = await searchParams
  // M1 Postgres mode uses the verified published source, snapshot remains rollback.
  if (page !== undefined && page !== '1') notFound()
  const blogPosts = await getPublicBlogPosts()
  const activeCategories = await getPublicBlogCategories()
  const blogCategoriesWithPosts = activeCategories.filter(c => blogPosts.some(p => p.category_id === c.id))
  if (getPublicAppEnvironment().environment === 'staging') {
    return (
      <section id="commerce-root" className="ed-root" data-ed-page="articles">
        <DesignV1Styles page="editorial" />
        <div className="ed-wrap">
          <nav className="ed-crumb" aria-label="Đường dẫn"><Link href="/">Trang chủ</Link><span aria-hidden="true">/</span><span aria-current="page">Bài viết</span></nav>
          <section className="ed-intro" aria-labelledby="ed-articles-title">
            <div><p className="ed-kicker">Đông Phú Gia · Tạp chí</p><h1 id="ed-articles-title">Kiến thức &amp;<br /><em>cảm hứng sống</em></h1></div>
            <p className="ed-lede">Những góc nhìn thiết thực về thiết bị vệ sinh, cách lựa chọn và hoàn thiện không gian sống của bạn.</p>
          </section>
          {blogCategoriesWithPosts.length > 0 && (
            <nav className="ed-filter" aria-label="Chủ đề bài viết">
              <div className="ed-filter-topics">
                {blogCategoriesWithPosts.map(category => <Link key={category.id} href={`/blog/${category.slug}`}>{category.name}</Link>)}
              </div>
            </nav>
          )}
          {blogPosts.length ? <div className="ed-story-grid">
            {blogPosts.map((post, index) => {
              const image = historicalBlogImage(post.thumbnail_url ?? post.cover_image_url)
              return (
                <Link className={index === 0 ? 'ed-story ed-story-feature' : 'ed-story'} key={post.id} href={blogPostPath(post)}>
                  {image && <div className="ed-media">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={image} alt="" loading={index === 0 ? 'eager' : 'lazy'} decoding="async" />
                  </div>}
                  <div className="ed-story-copy">
                    <span className="ed-kicker">{post.category.name}</span>
                    <h3>{post.title}</h3>
                    {post.excerpt && <p className="ed-excerpt">{post.excerpt}</p>}
                    <span className="ed-read">Đọc bài viết <span aria-hidden="true">→</span></span>
                  </div>
                </Link>
              )
            })}
          </div> : <p className="ed-empty">Chưa có bài viết.</p>}
          <section className="ed-end" aria-labelledby="ed-articles-end">
            <div><h2 id="ed-articles-end">Từ ý tưởng <em>đến lựa chọn</em></h2></div>
            <Link className="ed-cta" href="/thuong-hieu">Khám phá thương hiệu <span aria-hidden="true">→</span></Link>
          </section>
        </div>
      </section>
    )
  }
  const [featured, ...remaining] = blogPosts
  return (
    <main className="min-h-screen bg-white">
      <header className="border-b border-[#E4EEF2] bg-[#F5F9FB] py-12 lg:py-16">
        <div className="mx-auto max-w-[1280px] px-5 text-center">
          <h1 className="mb-4 text-3xl font-bold tracking-tight text-[#192125] lg:text-5xl">
            Góc chia sẻ <span className="text-[#2E7A96]">Đông Phú Gia</span>
          </h1>
          <p className="mx-auto max-w-2xl text-lg text-[#6A8A97]">
            Kiến thức vật liệu xây dựng, xu hướng thiết kế và kinh nghiệm lựa chọn thiết bị cho ngôi nhà.
          </p>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1280px] flex-col gap-10 px-5 py-12 lg:flex-row lg:py-16">
        <div className="min-w-0 flex-1 space-y-12">
          {featured ? (
            <section aria-labelledby="featured-news">
              <h2 id="featured-news" className="mb-6 text-2xl font-bold text-[#192125]">Bài viết nổi bật</h2>
              <LegacyBlogCard post={featured} featured />
            </section>
          ) : null}
          <section aria-labelledby="all-news">
            <h2 id="all-news" className="mb-6 text-2xl font-bold text-[#192125]">Các bài viết đã xuất bản</h2>
            <div className="grid gap-6 sm:grid-cols-2">
              {remaining.map((post) => <LegacyBlogCard key={post.id} post={post} />)}
            </div>
            <p className="mt-8 text-sm text-[#6A8A97]">Đang hiển thị {blogPosts.length} bài viết được khôi phục từ dữ liệu website trước đây.</p>
          </section>
        </div>
        <aside className="w-full shrink-0 lg:w-[30%]" aria-label="Chuyên mục tin tức">
          <nav className="rounded-2xl border border-[#E4EEF2] bg-[#F5F9FB] p-6">
            <h2 className="mb-4 border-b border-[#C8D9E0] pb-4 text-lg font-bold text-[#192125]">Chuyên mục</h2>
            <ul className="space-y-4">
              {blogCategoriesWithPosts.map((category) => (
                <li key={category.id}>
                  <Link href={`/blog/${category.slug}`}
                    className="font-medium text-[#516A74] hover:text-[#2E7A96]">
                    {category.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <p className="mt-5 text-sm text-[#6A8A97]">
            <Link href="/" className="underline hover:text-[#2E7A96]">Trở về trang chủ</Link>
          </p>
        </aside>
      </div>
    </main>
  )
}
