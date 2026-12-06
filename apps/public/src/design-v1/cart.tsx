'use client'

import Link from 'next/link'
import { siteConfig } from '@/config/site'
import { useCartCheckout } from '@/lib/commerce/use-cart-checkout'
import { formatPrice } from '@/lib/utils'

export function DesignCart() {
  const cart = useCartCheckout()

  return (
    <div id="commerce-root">
      <div className="cx-wrap">
        <nav className="cx-crumb" aria-label="Đường dẫn"><Link href="/">Trang chủ</Link><span aria-hidden="true">/</span><span aria-current="page">Giỏ hàng</span></nav>
        <header className="cx-head"><h1>Giỏ hàng</h1></header>
        {!cart.lines.length ? <section className="cx-empty">
          <h2>Giỏ hàng trống</h2>
          <p>Thêm sản phẩm để đặt hàng hoặc yêu cầu báo giá.</p>
          <Link href="/danh-muc" className="cta">Xem sản phẩm</Link>
        </section> : <>
          {cart.error && <p className="cx-error" role="alert">{cart.error}</p>}
          {cart.checkFailed && <button type="button" className="cx-secondary" onClick={() => void cart.refresh()}>Kiểm tra lại giá</button>}
          {cart.priceNotice && <p className="cx-notice" role="status">Giá vừa thay đổi. Vui lòng kiểm tra tổng tiền và xác nhận lại.</p>}
          <div className="cx-grid">
            <section aria-label="Sản phẩm trong giỏ">
              <div className="cx-toolbar"><strong>{cart.lines.length} sản phẩm</strong></div>
              {cart.lines.map(line => {
                const checked = cart.byId.get(line.productId)
                return <article className="cx-item" key={line.productId}>
                  <div className="cx-item-top">
                    <button className="cx-button-link" type="button" aria-label={`Xóa ${line.name}`}
                      disabled={cart.busy !== null} onClick={() => cart.remove(line.productId)}>×</button>
                    <div className="cx-thumb">{line.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element -- Keep the existing public SKU media URL.
                      <img src={line.imageUrl} alt="" loading="lazy" decoding="async" />
                    )}</div>
                    <div>
                      <p className="cx-sku">{line.brandName ? `${line.brandName} · ` : ''}{line.sku}</p>
                      <a className="cx-name" href={`/${line.categorySlug}/${line.subcategorySlug ?? '-'}/${line.slug}`}>{line.name}</a>
                    </div>
                    <div className="cx-price">
                      {checked?.mode === 'order' && <>
                        {checked.unitSellingVnd < checked.regularVnd && <del>{formatPrice(checked.regularVnd)}</del>}
                        <b>{formatPrice(checked.lineTotalVnd)}</b>
                        {checked.unitVoucherVnd > 0 && <p className="cx-voucher">Voucher −{formatPrice(checked.unitVoucherVnd * line.quantity)}</p>}
                      </>}
                      {checked?.mode === 'quote' && <span className="cx-status">Yêu cầu báo giá</span>}
                      {checked?.mode === 'unavailable' && <p className="cx-error">Sản phẩm không còn khả dụng</p>}
                      {!checked && cart.loading && <span role="status">Đang kiểm tra giá…</span>}
                    </div>
                  </div>
                  <div className="cx-item-bottom">
                    <div className="cx-step" aria-label="Số lượng">
                      <button type="button" aria-label="Giảm số lượng" disabled={cart.busy !== null}
                        onClick={() => cart.setQuantity(line.productId, line.quantity - 1)}>−</button>
                      <output>{line.quantity}</output>
                      <button type="button" aria-label="Tăng số lượng" disabled={cart.busy !== null}
                        onClick={() => cart.setQuantity(line.productId, line.quantity + 1)}>+</button>
                    </div>
                  </div>
                </article>
              })}
              {cart.unavailable.length > 0 && <button type="button" className="cx-secondary"
                onClick={() => cart.removeMany(cart.unavailable.map(line => line.productId))}>Xóa sản phẩm không còn khả dụng</button>}
            </section>
            <aside className="cx-summary" aria-label="Tổng hợp giỏ hàng">
              <div className="cx-block">
                <h2>Thông tin liên hệ</h2>
                <label className="cx-field">Họ tên<input value={cart.contact.customerName} onChange={cart.set('customerName')} autoComplete="name" maxLength={120} /></label>
                <label className="cx-field">Số điện thoại<input value={cart.contact.customerPhone} onChange={cart.set('customerPhone')}
                  inputMode="tel" autoComplete="tel" aria-invalid={cart.phoneBad} />
                  {cart.phoneBad && <span className="cx-error">Số điện thoại chưa hợp lệ.</span>}</label>
                <label className="cx-field">Email (không bắt buộc)<input value={cart.contact.customerEmail}
                  onChange={cart.set('customerEmail')} type="email" autoComplete="email" maxLength={200} /></label>
                {cart.orderLines.length > 0 && <label className="cx-field">Địa chỉ giao hàng
                  <textarea value={cart.contact.deliveryAddress} onChange={cart.set('deliveryAddress')} maxLength={400} /></label>}
                <label className="cx-field">Ghi chú<textarea value={cart.contact.note} onChange={cart.set('note')} maxLength={1000} /></label>
              </div>
              {cart.check && !cart.fresh && !cart.checkFailed && <p className="cx-note" role="status">Đang cập nhật giá theo giỏ hàng…</p>}
              {cart.check && cart.orderLines.length > 0 && <section className="cx-block" aria-label="Đặt hàng">
                <h2>Đặt hàng ({cart.orderLines.length} sản phẩm)</h2>
                <p className="cx-line"><span>Tạm tính</span><b>{formatPrice(cart.check.order.subtotalVnd)}</b></p>
                {cart.check.order.voucherVnd > 0 && <p className="cx-line cx-voucher"><span>Voucher</span><b>−{formatPrice(cart.check.order.voucherVnd)}</b></p>}
                <p className="cx-line cx-total"><span>Tổng cộng</span><b>{formatPrice(cart.check.order.totalVnd)}</b></p>
                <p className="cx-note">Chưa gồm phí vận chuyển hoặc lắp đặt. Nhân viên sẽ liên hệ xác nhận tồn kho, giao hàng, chi phí và hình thức thanh toán.</p>
                <button type="button" className="cta" disabled={cart.busy !== null || !cart.fresh} onClick={() => void cart.send('order')}>
                  {cart.busy === 'order' ? 'Đang gửi…' : cart.priceNotice ? 'Xác nhận và gửi đơn hàng' : 'Gửi đơn đặt hàng'}
                </button>
              </section>}
              {cart.check && cart.quoteLines.length > 0 && <section className="cx-block" aria-label="Yêu cầu báo giá">
                <h2>Yêu cầu báo giá ({cart.quoteLines.length} sản phẩm)</h2>
                <p className="cx-note">Nhân viên sẽ gửi báo giá cho bạn.</p>
                <button type="button" className="cx-secondary" disabled={cart.busy !== null || !cart.fresh} onClick={() => void cart.send('quote')}>
                  {cart.busy === 'quote' ? 'Đang gửi…' : 'Gửi yêu cầu báo giá'}
                </button>
              </section>}
              {cart.orderLines.length > 0 && cart.quoteLines.length > 0 && <p className="cx-note">Đơn đặt hàng và yêu cầu báo giá được gửi riêng, mỗi phần có mã riêng.</p>}
              <p className="cx-note">Cần hỗ trợ? Gọi <a href={`tel:${siteConfig.contact.hotline}`}>{siteConfig.contact.hotlineLabel}</a>.</p>
            </aside>
          </div>
        </>}
      </div>
    </div>
  )
}
