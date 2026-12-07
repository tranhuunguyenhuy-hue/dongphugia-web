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

const key = (value: unknown) => String(value ?? '').normalize('NFC').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '')

/** Port of the approved Product Card name rules: the card shows brand and code separately, so they are not repeated in the name. */
export function displayName(name: string, brand?: string | null, code?: string | null) {
  const exact = key(code)
  const base = key(String(code ?? '').split(/[/#]/)[0])
  const codes = new Set([exact, base].filter(value => /\d/.test(value) && /[A-Z]/.test(value) && value.length >= 5))
  const brandKey = ['TOTO', 'INAX'].includes(key(brand)) ? key(brand) : ''
  const words = name.split(/\s+/).filter(word => {
    const candidate = key(word)
    return !(candidate && (candidate === brandKey || codes.has(candidate)))
  })
  return words.join(' ').trim() || name
}

export function shortName(name: string) {
  const chars = Array.from(name)
  if (chars.length <= 76) return name
  const cut = chars.slice(0, 75).join('')
  const word = cut.replace(/\s+\S*$/, '')
  return (word.length >= 55 ? word : cut) + '…'
}

/**
 * Approved Product Card structure (`.pl-cell > article.pl-card`, design a1db4ad6), bound to the actual catalogue contract.
 * The contract carries no specification, sale price, voucher, finish swatch or cart action, so those slots are not rendered;
 * an unknown price is shown as `Liên hệ báo giá`.
 */
export function DesignCatalogueCard({ item }: { item: CatalogueCardData }) {
  const priced = typeof item.price === 'number' && Number.isFinite(item.price) && item.price > 0
  return (
    <div className="pl-cell">
      <article className="pl-card" data-pl-card={item.sku}>
        <div className="pl-media">
          <a className="pl-photo" href={item.href} aria-label={`Xem chi tiết ${item.sku}${item.image ? '' : ' · Chưa có ảnh'}`}>
            {item.image ? (
              // eslint-disable-next-line @next/next/no-img-element -- Use the verified catalogue projection.
              <img src={item.image} alt={item.name} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
            ) : <span className="pl-noimg">Chưa có ảnh</span>}
          </a>
        </div>
        <div className="pl-meta">
          {item.brand && <><span className="pl-brand">{item.brand}</span><span aria-hidden="true">·</span></>}
          <span className="pl-code" title={item.sku}>{item.sku}</span>
        </div>
        <a className="pl-name" href={item.href} title={item.name}>
          <span className="pl-name-text">{shortName(displayName(item.name, item.brand, item.sku))}</span>
        </a>
        <div className="pl-commerce">
          <div className="pl-price">
            {priced ? <strong>{item.priceLabel ?? formatPrice(item.price as number)}</strong>
              : <strong className="pl-quote">{item.priceLabel ?? 'Liên hệ báo giá'}</strong>}
          </div>
        </div>
      </article>
    </div>
  )
}
