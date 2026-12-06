import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { GROUPS } from '../../../../supabase/functions/_shared/catalogue/taxonomy-48.mjs'
import { getPublicAppEnvironment } from '../../src/config/env'
import { CatalogueExperience } from '../../src/components/ca-catalogue-experience'

export const metadata: Metadata = {
  title: 'Danh mục sản phẩm | Đông Phú Gia',
  robots: { index: false, follow: false },
}

export default function CataloguePage() {
  if (getPublicAppEnvironment().environment !== 'staging') notFound()
  const groups = GROUPS as readonly [string, string, [string, string][]][]
  return <CatalogueExperience taxonomy={groups.map(([id, label, types]) => ({
    id, label, types: types.map(([type, name]) => ({ id: type, label: name, group: id })),
  }))} />
}
