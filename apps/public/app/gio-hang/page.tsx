import { publicDesignV1Enabled } from '../../src/design-v1/enabled'
import { DesignCart } from '../../src/design-v1/cart'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { CommerceCartPage } from '../../src/design-v1/legacy-screens'
import { commerceEnabled } from '@/lib/commerce/flags'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
    title: 'Giỏ hàng | Đông Phú Gia',
    robots: { index: false, follow: false },
}

export default function PublicCartRoute() {
    if (!commerceEnabled()) notFound()
    return publicDesignV1Enabled ? <DesignCart /> : <CommerceCartPage />
}
