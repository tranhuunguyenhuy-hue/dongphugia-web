'use client'

import { siteConfig, siteLinks } from '@/config/site'
import { ViewItemTracker } from '@/components/tracking/view-item-tracker'

type Props = {
    product: {
        productId: number
        sku: string
        name: string
        slug?: string
        categorySlug: string
        subcategorySlug?: string | null
        imageUrl?: string | null
        brandName?: string | null
    }
    price: number | null
}

/** Contact-only product actions (call / Zalo quote) for the legacy renderer. The retired cart/order flow (#717 L2) is not part of this component. */
export function ProductContactActions({ product, price }: Props) {
    return (
        <>
            <ViewItemTracker item={{ item_id: product.sku || String(product.productId), item_name: product.name, price: price ?? 0, item_category: product.categorySlug, item_brand: product.brandName ?? undefined }} />
            <div className="flex flex-wrap gap-3">
                <a className="rounded-xl border border-brand-700 px-4 py-2 font-semibold text-brand-700" href={`tel:${siteConfig.contact.hotline}`}>Gọi tư vấn</a>
                <a className="rounded-xl border border-brand-700 px-4 py-2 font-semibold text-brand-700" href={siteLinks.zalo} rel="noopener noreferrer" target="_blank">Nhận báo giá qua Zalo</a>
            </div>
        </>
    )
}
