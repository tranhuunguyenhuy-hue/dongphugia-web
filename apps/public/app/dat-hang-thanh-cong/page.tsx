import { publicDesignV1Enabled } from '../../src/design-v1/enabled'
import { DesignReceipt } from '../../src/design-v1/receipt'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { CommerceReceipt } from '../../src/design-v1/legacy-screens'
import { commerceEnabled } from '@/lib/commerce/flags'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
    title: 'Đã nhận yêu cầu | Đông Phú Gia',
    robots: { index: false, follow: false },
}

export default function ReceiptRoute() {
    if (!commerceEnabled()) notFound()
    return publicDesignV1Enabled ? <DesignReceipt /> : <CommerceReceipt />
}
