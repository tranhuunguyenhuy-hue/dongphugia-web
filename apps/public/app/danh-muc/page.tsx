import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import taxonomy from '../../src/config/ca-taxonomy.json'
import { getPublicAppEnvironment } from '../../src/config/env'
import { CatalogueExperience } from '../../src/components/ca-catalogue-experience'

export const metadata: Metadata = {
  title: 'Danh mục sản phẩm | Đông Phú Gia',
  robots: { index: false, follow: false },
}

export default function CataloguePage() {
  if (getPublicAppEnvironment().environment !== 'staging') notFound()
  return <CatalogueExperience taxonomy={taxonomy} />
}
