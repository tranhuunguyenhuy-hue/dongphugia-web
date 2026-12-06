import { formatPrice } from '@/lib/utils'

export type CatalogueCardData = {
  href: string
  name: string
  sku: string
  brand?: string | null
  image?: string | null
  price?: number | null
  priceLabel?: string | null
}

export function DesignCatalogueCard({ item }: { item: CatalogueCardData }) {
  return (
    <article className="ca-card">
      <a className="pl-card" href={item.href}>
        <div className="pl-media"><div className="pl-photo">
          {item.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- Use the verified catalogue projection.
            <img src={item.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
          ) : <span className="pl-empty">Chưa có ảnh</span>}
        </div></div>
        <p className="pl-meta">{item.brand && <span className="pl-brand">{item.brand} · </span>}<span className="pl-code">{item.sku}</span></p>
        <h2 className="pl-name">{item.name}</h2>
        <div className="pl-commerce"><p className="pl-price">{item.priceLabel ?? (item.price != null ? formatPrice(item.price) : 'Liên hệ báo giá')}</p></div>
      </a>
    </article>
  )
}
