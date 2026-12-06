import LegacyPolicy, { metadata } from '@/app/(public)/van-chuyen-giao-nhan/page'
import { PolicyContent } from '@/app/(public)/van-chuyen-giao-nhan/policy-content'
import { publicDesignV1Enabled } from '../../src/design-v1/enabled'
import { EditorialDocument } from '../../src/design-v1/editorial-document'

export { metadata }
export const runtime = 'edge'

export default function PolicyPage() {
  return publicDesignV1Enabled ? <EditorialDocument><PolicyContent /></EditorialDocument> : <LegacyPolicy />
}
