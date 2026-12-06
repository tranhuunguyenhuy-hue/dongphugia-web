import CanonicalHomePage, {
  metadata,
  revalidate,
} from '@/app/(public)/page'

import { getPublicAppEnvironment } from '../src/config/env'
import { CatalogueHomeCards } from '../src/components/ca-catalogue-experience'

export const runtime = 'edge'
export const dynamic = 'force-dynamic'

export { metadata, revalidate }

export default function PublicHomePage() {
  if (getPublicAppEnvironment().environment !== 'staging') return <CanonicalHomePage />
  return <><CanonicalHomePage /><CatalogueHomeCards /></>
}
