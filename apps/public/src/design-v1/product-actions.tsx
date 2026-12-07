'use client'

import { useState } from 'react'
import { siteConfig, siteLinks } from '@/config/site'
import { ViewItemTracker } from '@/components/tracking/view-item-tracker'
import { CART_MAX_QUANTITY, useCommerceCart, type CartLine } from '@/lib/commerce/cart-store'

export function DesignProductActions({ commerce, canOrder, product, price }: {
  commerce: boolean
  canOrder: boolean
  product: Omit<CartLine, 'quantity'>
  price: number | null
}) {
  const [quantity, setQuantity] = useState(1)
  const add = useCommerceCart(state => state.add)
  const [notice, setNotice] = useState('')

  function submit() {
    const result = add(product, quantity)
    if (result === 'full' || result === 'invalid') {
      setNotice(result === 'full' ? 'Giỏ hàng đã đầy.' : 'Sản phẩm chưa thể thêm vào giỏ.')
      return
    }
    setNotice(canOrder ? 'Đã thêm vào giỏ hàng.' : 'Đã thêm vào danh sách yêu cầu báo giá.')
  }

  return (
    <div className="p-purchase">
      <ViewItemTracker item={{ item_id: product.sku, item_name: product.name, price: price ?? 0,
        item_category: product.categorySlug, item_brand: product.brandName ?? undefined }} />
      {commerce && <>
        <div className="p-quantity">
          <label htmlFor="pdp-count">Số lượng</label>
          <div className="p-step">
            <button type="button" aria-label="Giảm số lượng" onClick={() => setQuantity(value => Math.max(1, value - 1))}>−</button>
            <input id="pdp-count" inputMode="numeric" value={quantity}
              onChange={event => setQuantity(Math.min(CART_MAX_QUANTITY, Math.max(1, Number(event.target.value.replace(/\D/g, '')) || 1)))} />
            <button type="button" aria-label="Tăng số lượng" onClick={() => setQuantity(value => Math.min(CART_MAX_QUANTITY, value + 1))}>+</button>
          </div>
        </div>
        <div className="p-actions"><button type="button" className="cta"
          onClick={submit}>{canOrder ? 'Thêm vào giỏ hàng' : 'Yêu cầu báo giá'}</button></div>
      </>}
      <div className="p-help">
        <a className="p-textbutton" href={`tel:${siteConfig.contact.hotline}`}>Gọi tư vấn</a>
        <a className="p-textbutton" href={siteLinks.zalo} rel="noopener noreferrer" target="_blank">Nhận báo giá qua Zalo</a>
      </div>
      {notice && <p className="p-muted" role="status">{notice} <a href="/gio-hang">Xem giỏ hàng</a></p>}
    </div>
  )
}
