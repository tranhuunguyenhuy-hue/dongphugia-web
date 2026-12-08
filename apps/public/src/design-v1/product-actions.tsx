'use client'

import { siteConfig, siteLinks } from '@/config/site'
import { ViewItemTracker } from '@/components/tracking/view-item-tracker'

/** Contact-only product actions for the legacy renderer (the retired cart/order flow is gone, #717 L2). */
export function DesignProductActions({ product, price }: {
  product: { sku: string; name: string; categorySlug: string; brandName?: string | null }
  price: number | null
}) {
  return (
    <div className="p-purchase">
      <ViewItemTracker item={{ item_id: product.sku, item_name: product.name, price: price ?? 0,
        item_category: product.categorySlug, item_brand: product.brandName ?? undefined }} />
      <div className="p-help">
        <a className="p-textbutton" href={`tel:${siteConfig.contact.hotline}`}>Gọi tư vấn</a>
        <a className="p-textbutton" href={siteLinks.zalo} rel="noopener noreferrer" target="_blank">Nhận báo giá qua Zalo</a>
      </div>
    </div>
  )
}
