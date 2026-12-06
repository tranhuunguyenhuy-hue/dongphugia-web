import { publicDesignV1Enabled } from '../src/design-v1/enabled'

export const runtime = 'edge'
export const dynamic = 'force-dynamic'
export { metadata, revalidate } from '@/lib/public-home-metadata'

export default async function PublicHomePage() {
  if (publicDesignV1Enabled) {
    const { default: DesignV1Home } = await import('../src/design-v1/home')
    return <DesignV1Home />
  }
  const { default: CanonicalHomePage } = await import('../src/design-v1/legacy-home')
  return <CanonicalHomePage />
}
