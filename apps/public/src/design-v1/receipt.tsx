'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { siteConfig } from '@/config/site'
import { useCommerceCart } from '@/lib/commerce/cart-store'
import { loadReceipts, type Receipt } from '@/lib/commerce/client'
import { formatPrice } from '@/lib/utils'

export function DesignReceipt() {
  const [receipts, setReceipts] = useState<Receipt[] | null>(null)
  const remaining = useCommerceCart(state => state.lines.length)
  useEffect(() => {
    // The server-issued code belongs to the current browser session.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReceipts(loadReceipts())
  }, [])

  return (
    <div id="commerce-root">
      <div className="cx-wrap">
        <section className="cx-state" aria-labelledby="receipt-title">
          <h1 id="receipt-title">{receipts?.length ? 'Đông Phú Gia đã nhận được yêu cầu của bạn'
            : receipts ? 'Không có biên nhận trong phiên này' : 'Đang tải biên nhận…'}</h1>
          {receipts?.map(receipt => <section className="cx-state-card" key={receipt.code}>
            <h2>{receipt.kind === 'order' ? 'Đơn đặt hàng' : 'Yêu cầu báo giá'}</h2>
            <dl>
              <dt>Mã biên nhận</dt><dd data-testid="receipt-code">{receipt.code}</dd>
              <dt>Sản phẩm</dt><dd>{receipt.lineCount}</dd>
              {receipt.kind === 'order' && receipt.totalVnd !== undefined && <><dt>Tổng cộng</dt><dd>{formatPrice(receipt.totalVnd)}</dd></>}
            </dl>
          </section>)}
          {receipts && <p className="cx-note">
            {receipts.length ? 'Biên nhận xác nhận Đông Phú Gia đã nhận yêu cầu. Nhân viên sẽ liên hệ để xác nhận tồn kho, giao hàng, chi phí và thanh toán.'
              : 'Nếu bạn vừa gửi đơn hoặc yêu cầu, nhân viên Đông Phú Gia sẽ liên hệ qua số điện thoại bạn đã cung cấp.'}
            {' '}Cần hỗ trợ? Gọi <a href={`tel:${siteConfig.contact.hotline}`}>{siteConfig.contact.hotlineLabel}</a>.
          </p>}
          <div className="cx-actions">
            {remaining > 0 && <Link className="cx-secondary" href="/gio-hang">Quay lại giỏ hàng</Link>}
            <Link className="cta" href="/">Về trang chủ</Link>
          </div>
        </section>
      </div>
    </div>
  )
}
