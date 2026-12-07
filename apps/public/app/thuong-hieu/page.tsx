import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getPublicAppEnvironment } from '../../src/config/env'
import { DesignV1Styles } from '../../src/design-v1/styles'

export const metadata: Metadata = {
  title: 'Thương hiệu | Đông Phú Gia',
  robots: { index: false, follow: false },
}

const brands = {
  TOTO: {
    image: '/_design-v1/patterns/home/assets/category-covers-v1/t01-bon-cau.webp',
    overview: 'Thiết bị vệ sinh & cảm hứng không gian sống',
    intro: 'Khám phá các nhóm thiết bị vệ sinh TOTO và tìm lựa chọn phù hợp với nhu cầu sử dụng, kích thước và điều kiện lắp đặt.',
  },
  INAX: {
    image: '/_design-v1/patterns/home/assets/category-covers-v1/t03-lavabo.webp',
    overview: 'Giải pháp cho không gian phòng tắm',
    intro: 'Khám phá các nhóm thiết bị vệ sinh INAX, đối chiếu mẫu mã và thông số để lựa chọn cho không gian phòng tắm của bạn.',
  },
} as const

export default async function BrandPage({ searchParams }: {
  searchParams: Promise<{ brand?: string | string[] }>
}) {
  if (getPublicAppEnvironment().environment !== 'staging') notFound()
  const { brand } = await searchParams
  if (brand !== undefined && brand !== 'INAX' && brand !== 'TOTO') notFound()

  return (
    <section id="commerce-root" className="ed-root" data-ed-page="brand">
      <DesignV1Styles page="editorial" />
      <div className="ed-wrap">
        <nav className="ed-crumb" aria-label="Đường dẫn">
          <Link href="/">Trang chủ</Link><span aria-hidden="true">/</span><a href="/thuong-hieu">Thương hiệu</a>
          {brand && <span aria-current="page">{brand}</span>}
        </nav>
        {brand ? (
          <>
            <nav className="ed-brand-switch" aria-label="Chọn thương hiệu">
              <a href="/thuong-hieu">Tất cả</a>
              {Object.keys(brands).map(name => <a key={name} href={'?brand=' + name} aria-current={name === brand ? 'page' : undefined}>{name}</a>)}
            </nav>
            <section className="ed-brand-hero">
              <div className="ed-copy">
                <p className="ed-kicker">Khám phá thương hiệu</p>
                <h1>{brand}</h1>
                <p>{brands[brand].intro}</p>
                <a className="ed-cta" href={'/danh-muc?brand=' + brand}>Chọn nhóm sản phẩm <span aria-hidden="true">→</span></a>
              </div>
              <div className="ed-media">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={brands[brand].image} alt="" decoding="async" />
              </div>
            </section>
          </>
        ) : (
          <>
            <section className="ed-intro" aria-labelledby="ed-brand-title">
              <div><p className="ed-kicker">Đông Phú Gia · Thương hiệu</p><h1 id="ed-brand-title">Bản sắc <em>thương hiệu</em></h1></div>
              <p className="ed-lede">Khám phá những lựa chọn thiết bị vệ sinh từ TOTO và INAX, được kết nối với catalogue theo từng nhóm sản phẩm.</p>
            </section>
            <div className="ed-brand-grid">
              {Object.entries(brands).map(([name, entry]) => (
                <a className="ed-brand-card" key={name} href={'?brand=' + name}>
                  <div className="ed-media">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={entry.image} alt="" decoding="async" />
                  </div>
                  <div className="ed-brand-label">
                    <div><span className="ed-wordmark">{name}</span><span className="ed-brand-copy">{entry.overview}</span></div>
                    <span className="ed-arrow" aria-hidden="true">→</span>
                  </div>
                </a>
              ))}
            </div>
          </>
        )}
        <section className="ed-end" aria-labelledby="ed-brand-end">
          <div><h2 id="ed-brand-end">Cần thêm <em>gợi ý?</em></h2><p>Tham khảo kiến thức lựa chọn thiết bị hoặc trao đổi nhu cầu với Đông Phú Gia.</p></div>
          <Link className="ed-cta" href="/blog">Khám phá bài viết <span aria-hidden="true">→</span></Link>
        </section>
      </div>
    </section>
  )
}
