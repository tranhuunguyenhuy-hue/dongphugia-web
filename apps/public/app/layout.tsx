import type { Metadata, Viewport } from 'next'

import { publicDesignV1Enabled } from '../src/design-v1/enabled'

import { getPublicAppEnvironment } from '../src/config/env'

const appEnvironment = getPublicAppEnvironment()

export const runtime = 'edge'
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0f1114' },
  ],
}

export const metadata: Metadata = {
  metadataBase: new URL(appEnvironment.origin),
  title: 'Đông Phú Gia - Vật liệu xây dựng cao cấp tại Đà Lạt',
  description: 'Đông Phú Gia - Nhà phân phối vật liệu xây dựng cao cấp tại Đà Lạt.',
  icons: { icon: '/images/logo-icon.svg' },
  other: { 'facebook-domain-verification': 'gvf51p663wowwajs4hoc2gv2zfiuh7' },
  robots: appEnvironment.previewNoindex
    ? { index: false, follow: false }
    : { index: true, follow: true },
}

export default async function PublicRootLayout({ children }: { children: React.ReactNode }) {
  if (publicDesignV1Enabled) {
    const { default: DesignV1Layout } = await import('../src/design-v1/layout')
    return <DesignV1Layout>{children}</DesignV1Layout>
  }
  const { default: LegacyLayout } = await import('../src/design-v1/legacy-layout')
  return <LegacyLayout>{children}</LegacyLayout>
}
