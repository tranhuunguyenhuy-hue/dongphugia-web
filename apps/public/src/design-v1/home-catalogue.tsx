'use client'

import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import taxonomy from '../config/ca-taxonomy.json'
import { DesignCatalogueCard } from './catalogue-card'

const groupCovers = [
  't01-bon-cau', 't02-nap-bon-cau', 't03-lavabo', 't04-voi-sen', 't05-bon-tam',
  't06-bon-tieu-bidet', 't07-guong-tu-guong', 't08-phu-kien', 't09-may-say-tay', 't10-phu-tung-lap-dat',
]
const firstGroups = ['T01', 'T05', 'T03', 'T04']
const otherGroups = ['T02', 'T06', 'T07', 'T08', 'T09', 'T10']
const supportedBrands = ['TOTO', 'INAX'] as const
type Brand = typeof supportedBrands[number] | ''
type Card = { id: string; option: { code: string; name: string; brand: Brand; price: number | null; media: { url: string } | null } }

const cover = (type: string) => '/_design-v1/patterns/home/assets/category-covers-v1/' + groupCovers[Number(type.slice(1)) - 1] + '.webp'
const listingUrl = (type: string, brand: Brand) => '/danh-muc?' + new URLSearchParams(brand ? { type, brand } : { type })

function useVisibleCards(type: string, brand: Brand) {
  const target = useRef<HTMLElement>(null)
  const [visible, setVisible] = useState(false)
  const [result, setResult] = useState<{ key: string; cards: Card[] | null }>()
  const key = new URLSearchParams({ type, brand }).toString()
  useEffect(() => {
    if (visible || !target.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect() }
    }, { rootMargin: '180px' })
    observer.observe(target.current)
    return () => observer.disconnect()
  }, [visible])
  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    const types = type === 'all' ? firstGroups : [type]
    Promise.all(types.map(async group => {
      const request = new URLSearchParams(brand ? { type: group, brand } : { type: group })
      const response = await fetch('/api/catalogue/options?' + request, { signal: controller.signal })
        if (!response.ok) throw new Error('CATALOGUE_UNAVAILABLE')
        const data: { cards: Card[] } = await response.json()
        return type === 'all' ? data.cards.slice(0, 2) : data.cards
      }))
      .then(groups => {
        if (!controller.signal.aborted) setResult({ key, cards: groups.flat() })
      })
      .catch(() => { if (!controller.signal.aborted) setResult({ key, cards: null }) })
    return () => controller.abort()
  }, [key, visible, type, brand])
  return { target, cards: result?.key === key ? result.cards : undefined }
}

function Cards({ cards, limit }: { cards: Card[] | null | undefined; limit: number }) {
  if (!cards?.length) return <p className="hp-status" role="status">
    {cards === undefined ? 'Đang tải sản phẩm…' : cards === null ? 'Chưa tải được sản phẩm.' : 'Không có sản phẩm phù hợp.'}
  </p>
  return cards.slice(0, limit).map(({ id, option }) => <DesignCatalogueCard key={id} item={{
    href: '/danh-muc?' + new URLSearchParams({ brand: option.brand, code: option.code }),
    name: option.name, sku: option.code, brand: option.brand, image: option.media?.url, price: option.price,
  }} />)
}

function Tabs({ id, options, value, label, activate }: {
  id: string
  options: { id: string; name: string }[]
  value: string
  label: string
  activate: (id: string) => void
}) {
  function key(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = options.length
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1
      : event.key === 'ArrowLeft' ? (index + count - 1) % count
      : event.key === 'ArrowRight' ? (index + 1) % count : null
    if (next === null) return
    event.preventDefault()
    activate(options[next].id)
    document.getElementById(`${id}-tab-${options[next].id}`)?.focus()
  }
  return <div className={id.startsWith('ml') ? 'ml-group-tabs' : 'hp-tabs'} role="tablist" aria-label={label}>
    {options.map((option, index) => <button type="button" role="tab" key={option.id} id={`${id}-tab-${option.id}`}
      aria-controls={id + '-panel'} aria-selected={option.id === value} tabIndex={option.id === value ? 0 : -1}
      onClick={() => activate(option.id)} onKeyDown={event => key(event, index)}>{option.name}</button>)}
  </div>
}

const namedGroups = (ids: string[]) => ids.map(id => ({ id, name: taxonomy.find(group => group.id === id)!.label }))

export function HomeFeatured() {
  const [type, setType] = useState('all')
  const { target, cards } = useVisibleCards(type, '')
  return (
    <section ref={target} className="hp-wrap hp-section hp-curated" aria-labelledby="hp-feature-title">
      <div className="hp-signature-panel dpg-signature-ray">
        <div className="hp-head hp-centered hp-signature-heading">
          <h2 className="hp-title" id="hp-feature-title"><span className="hp-upright-light">Sản phẩm</span> <em>nổi bật</em></h2>
          <p className="hp-editorial-description">Khám phá những lựa chọn tiêu biểu từ Đông Phú Gia, nơi thiết kế tinh tế gặp gỡ công năng thiết thực cho cuộc sống mỗi ngày.</p>
          <Tabs id="hp-feature" options={[{ id: 'all', name: 'Tất cả' }, ...namedGroups(firstGroups)]} value={type}
            label="Nhóm sản phẩm nổi bật" activate={setType} />
        </div>
        <div id="hp-feature-panel" role="tabpanel" aria-labelledby={`hp-feature-tab-${type}`}>
          <div id="hp-products" className="hp-rail hp-products"><Cards cards={cards} limit={8} /></div>
          <a className="hp-group-link hp-signature-secondary" href={type === 'all' ? '/danh-muc' : listingUrl(type, '')}>Xem tất cả sản phẩm</a>
        </div>
      </div>
    </section>
  )
}

export function HomeCollection() {
  const [brand, setBrand] = useState<Brand>('TOTO')
  const { target, cards } = useVisibleCards('T01', brand)
  const rail = useRef<HTMLDivElement>(null)
  return (
    <section ref={target} className="hp-wrap hp-section hp-curated" aria-labelledby="hp-collection-title">
      <div className="hp-head hp-centered">
        <h2 className="hp-title" id="hp-collection-title"><span className="hp-upright-light">Bản sắc</span> <em>thương hiệu</em></h2>
        <p className="hp-editorial-description">Tìm hiểu những thiết kế đặc trưng của TOTO và INAX, được Đông Phú Gia giới thiệu theo từng nhu cầu và phong cách sống.</p>
        <Tabs id="hp-collection" options={supportedBrands.map(id => ({ id, name: id }))} value={brand}
          label="Thương hiệu" activate={id => setBrand(id === 'INAX' ? 'INAX' : 'TOTO')} />
      </div>
      <div id="hp-collection-panel" role="tabpanel" aria-labelledby={`hp-collection-tab-${brand}`} tabIndex={0}>
        <div className="hp-brand-feature">
          <div className="hp-editorial-image hp-brand-feature-image">
            {/* eslint-disable-next-line @next/next/no-img-element -- Pinned design artwork, separate from SKU images. */}
            <img id="hp-collection-image" src={cover(brand === 'INAX' ? 'T03' : 'T01')} alt="Không gian phòng tắm minh họa" loading="lazy" decoding="async" />
            <span className="hp-brand-artwork" aria-hidden="true" />
            <div className="hp-brand-feature-caption hp-collection-caption">
              <h3>{brand}</h3>
              <a className="hp-cta" href={`/thuong-hieu?brand=${brand}`}>Khám phá thương hiệu</a>
            </div>
          </div>
          <div className="hp-brand-feature-rail">
            <div ref={rail} className="hp-brand-mini-list" id="hp-collection-products" tabIndex={0} aria-label="Sản phẩm tiêu biểu của thương hiệu">
              <Cards cards={cards} limit={6} />
            </div>
            <button type="button" className="hp-brand-down" aria-label="Xem sản phẩm tiếp theo" aria-controls="hp-collection-products"
              onClick={() => rail.current?.scrollBy({ top: rail.current.clientHeight, left: rail.current.clientWidth })}>↓</button>
          </div>
        </div>
      </div>
    </section>
  )
}

export function HomeMiniListing({ more = false }: { more?: boolean }) {
  const ids = more ? otherGroups : firstGroups
  const id = more ? 'ml-more' : 'ml'
  const [group, setGroup] = useState(ids[0])
  const [type, setType] = useState(ids[0])
  const [brand, setBrand] = useState<Brand>('')
  const { target, cards } = useVisibleCards(type, brand)
  const rail = useRef<HTMLDivElement>(null)
  const entry = taxonomy.find(item => item.id === group)!
  return (
    <section ref={target} id={more ? 'hp-mini-listings-more' : 'hp-mini-listings'} className="hp-wrap hp-section ml-showcase"
      aria-label={more ? 'Các nhóm sản phẩm khác' : undefined} aria-labelledby={more ? undefined : 'ml-editorial-heading'}>
      {!more && <div className="hp-head hp-centered ml-section-heading">
        <h2 className="hp-title" id="ml-editorial-heading"><em>Chọn sản phẩm phù hợp</em><br /><span className="hp-upright-light">với không gian sống của bạn</span></h2>
      </div>}
      <div className="ml-group">
        <div className="ml-banner">
          {/* eslint-disable-next-line @next/next/no-img-element -- Pinned category artwork. */}
          <img src={cover(group)} alt="" loading="lazy" decoding="async" />
        </div>
        <Tabs id={id} options={namedGroups(ids)} value={group} label="Nhóm sản phẩm"
          activate={next => { setGroup(next); setType(next); setBrand('') }} />
        <div id={id + '-panel'} className="ml-content" role="tabpanel" aria-labelledby={`${id}-tab-${group}`}>
          <div className="ml-controls">
            <div className="ml-brands" role="group" aria-label="Thương hiệu">
              {(['', ...supportedBrands] as const).map(value => <button key={value} type="button" aria-pressed={brand === value}
                onClick={() => setBrand(value)}>{value || 'Tất cả hãng'}</button>)}
            </div>
            <label>Loại sản phẩm <select id={id + '-type'} value={type} onChange={event => setType(event.target.value)}>
              <option value={group}>Tất cả loại</option>
              {entry.types.filter(taxon => taxon.id !== group).map(taxon => <option value={taxon.id} key={taxon.id}>{taxon.label}</option>)}
            </select></label>
          </div>
          <div className="ml-viewport">
            <div ref={rail} className="hp-rail hp-products ml-rail" id={id + '-rail'} tabIndex={0} aria-label={entry.label}>
              <Cards cards={cards} limit={8} />
            </div>
            <div className="hp-controls">
              <button type="button" className="hp-arrow" aria-label="Xem trước" onClick={() => rail.current?.scrollBy({ left: -rail.current.clientWidth })}>‹</button>
              <button type="button" className="hp-arrow" aria-label="Xem tiếp" onClick={() => rail.current?.scrollBy({ left: rail.current.clientWidth })}>›</button>
            </div>
          </div>
          <a className="ml-cta hp-cta" href={listingUrl(type, brand)}>Xem toàn bộ sản phẩm {entry.label}</a>
        </div>
      </div>
    </section>
  )
}
