import { blogPostPath, historicalBlogImage, type PublicLegacyBlogPost } from '../runtime/legacy-blog'

export function ArticleStories({ posts }: { posts: readonly PublicLegacyBlogPost[] }) {
  if (!posts.length) return <p className="ed-empty">Chưa có bài viết.</p>
  return (
    <div className="ed-story-grid" data-filtered="false">
      {posts.map((post, index) => {
        const image = historicalBlogImage(post.thumbnail_url ?? post.cover_image_url)
        return (
          <a className={index === 0 ? 'ed-story ed-story-feature' : 'ed-story'} href={blogPostPath(post)} key={post.id}>
            {image && <div className="ed-media">
              {/* eslint-disable-next-line @next/next/no-img-element -- The published source supplies the image. */}
              <img src={image} alt="" loading={index === 0 ? 'eager' : 'lazy'} decoding="async" />
            </div>}
            <div className="ed-story-copy">
              <span className="ed-kicker">{post.category.name}</span>
              <h3>{post.title}</h3>
              {post.excerpt && <p className="ed-excerpt">{post.excerpt}</p>}
              <span className="ed-read">Đọc bài viết <span aria-hidden="true">→</span></span>
            </div>
          </a>
        )
      })}
    </div>
  )
}
