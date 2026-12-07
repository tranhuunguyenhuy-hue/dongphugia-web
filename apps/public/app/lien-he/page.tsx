import type { Metadata } from 'next'

import { siteConfig, siteLinks } from '@/config/site'
import { publicDesignV1Enabled } from '../../src/design-v1/enabled'
import { DesignV1Styles } from '../../src/design-v1/styles'

import { ContactSection } from '../../src/runtime/public-contact-section'
import { getPublicAppEnvironment } from '../../src/config/env'

export const runtime = 'edge'

export const metadata: Metadata = {
  title: 'Liên Hệ Tư Vấn',
  description: 'Thông tin liên hệ Đông Phú Gia tại Đà Lạt.',
  alternates: { canonical: '/lien-he' },
  robots: getPublicAppEnvironment().environment === 'production' ? { index: true, follow: true } : { index: false, follow: false },
}

export default function PreviewContactPage() {
  if (!publicDesignV1Enabled) return <ContactSection asPage />
  return (
    <section className="ed-root">
      <DesignV1Styles page="editorial" />
      <div className="ed-wrap">
        <section className="ed-intro">
          <h1>Liên hệ <em>tư vấn</em></h1>
          <p className="ed-lede">Đội ngũ Đông Phú Gia sẵn sàng hỗ trợ qua điện thoại hoặc Zalo.</p>
        </section>
        <section className="ed-end" aria-label="Kênh tư vấn">
          <a className="ed-cta" href={`tel:${siteConfig.contact.hotline}`}>Gọi tư vấn</a>
          <a className="ed-cta" href={siteLinks.zalo} target="_blank" rel="noopener noreferrer">Nhắn Zalo</a>
        </section>
      </div>
    </section>
  )
}
