import Link from 'next/link'
import { HomeCollection, HomeFeatured, HomeMiniListing } from './home-catalogue'
import { getPublicBlogPosts } from '../runtime/live-public-blog'
import { blogPostPath, historicalBlogImage } from '../runtime/legacy-blog'
import { HomeSections } from './home-sections'
import { DesignV1Styles } from './styles'

export default async function DesignV1Home() {
  const [featured, ...stories] = (await getPublicBlogPosts()).slice(0, 3)
  const renderStory = (post: NonNullable<typeof featured>, kind: 'featured' | 'compact') => {
    const image = historicalBlogImage(post.thumbnail_url ?? post.cover_image_url)
    return (
      <a className={`ar-card ar-${kind}`} href={blogPostPath(post)} key={post.id}>
        {image && <div className="ar-media">
          {/* eslint-disable-next-line @next/next/no-img-element -- Preserve the published source image URL. */}
          <img src={image} alt="" loading="lazy" decoding="async" />
        </div>}
        <div className="ar-copy">
          <span className="ar-category">{post.category.name}</span>
          <h3 className="ar-title">{post.title}</h3>
          {post.excerpt && <p className="ar-excerpt">{post.excerpt}</p>}
        </div>
      </a>
    )
  }

  return (
    <div id="commerce-root" className="hp-root">
      <DesignV1Styles page="home" />
      <div id="hp-root" className="hp-root">
        <h1 className="hp-sr">Đông Phú Gia — Thiết bị vệ sinh</h1>
        <HomeSections section="top" />
        <div id="pl" className="pl hp-product-scope">
          <HomeFeatured />
          <HomeCollection />
          <HomeMiniListing />
          <HomeMiniListing more />
        </div>
        <HomeSections section="assurance" />
        {featured && (
          <section id="hp-article-section" className="hp-wrap hp-section" aria-labelledby="hp-articles-title">
            <div className="hp-head hp-centered ar-head">
              <h2 id="hp-articles-title" className="hp-title"><em>Khám phá kiến thức</em> <span className="hp-upright-light">và cảm hứng sống</span></h2>
            </div>
            <div className="ar-digest">
              {renderStory(featured, 'featured')}
              <div className="ar-side">{stories.map(story => renderStory(story, 'compact'))}</div>
            </div>
            <div className="ar-footer"><Link className="hp-link" href="/blog">Khám phá thêm bài viết</Link></div>
          </section>
        )}
      </div>
    </div>
  )
}
