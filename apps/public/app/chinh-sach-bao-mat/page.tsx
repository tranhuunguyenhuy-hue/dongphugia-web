import LegacyPolicy, { metadata } from '@/app/(public)/chinh-sach-bao-mat/page'
import { PolicyContent } from '@/app/(public)/chinh-sach-bao-mat/policy-content'
import { publicDesignV1Enabled } from '../../src/design-v1/enabled'
import { EditorialDocument } from '../../src/design-v1/editorial-document'

export { metadata }
export const runtime = 'edge'

export default function PolicyPage() {
  return publicDesignV1Enabled ? <EditorialDocument><PolicyContent /></EditorialDocument> : <LegacyPolicy />
}
