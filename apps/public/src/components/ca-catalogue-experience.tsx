'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { DesignV1Styles } from '../design-v1/styles'
import { ProductImageGallery } from '../design-v1/product-image-gallery'
import { useLiveSearchParams } from '../../../../src/components/category/use-live-search-params'

type Taxon = { id: string; label: string }
type TaxonomyGroup = { id: string; label: string; types: readonly Taxon[] }
type CatalogueOption = {
  sku_id: string
  code: string
  brand: 'INAX' | 'TOTO'
  name: string
  label: string | null
  price: number | null
  can_buy: boolean
  can_quote: boolean
  media: { url: string; option_attribution: 'unverified' } | null
}

type CatalogueResult = {
  option?: CatalogueOption
  variants?: CatalogueOption[]
  choices?: CatalogueOption[]
  cards?: { id: string; option: CatalogueOption }[]
  total_cards?: number | null
  page_size?: number
  facets?: { attribute_key: string; label_vi: string; value_type: string; unit: string | null; values: { value: string; label: string }[] }[]
}

const money = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' })

function detailHref(option: CatalogueOption) {
  return '/danh-muc?' + new URLSearchParams({ brand: option.brand, code: option.code })
}

function OptionImage({ option }: { option: CatalogueOption }) {
  const [failed, setFailed] = useState(false)
  return option.media && !failed
    // eslint-disable-next-line @next/next/no-img-element -- Use the verified catalogue CDN URL directly.
    ? <img src={option.media.url} alt={option.name} onError={() => setFailed(true)}
        loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    : <div className="pl-empty">Chưa có ảnh</div>
}

function OptionPrice({ option }: { option: CatalogueOption }) {
  if (option.price !== null) return <strong>{money.format(option.price)}</strong>
  return <span>{option.can_quote ? 'Liên hệ báo giá' : 'Chưa có giá'}</span>
}

function CatalogueCard({ option }: { option: CatalogueOption }) {
  return (
    <article className="ca-card">
      <a href={detailHref(option)} className="pl-card">
        <div className="pl-media"><div className="pl-photo"><OptionImage key={option.sku_id} option={option} /></div></div>
        <p className="pl-meta"><span className="pl-brand">{option.brand}</span> · <span className="pl-code">{option.code}</span></p>
        <h2 className="pl-name">{option.name}</h2>
        <div className="pl-commerce"><p className="pl-price"><OptionPrice option={option} /></p></div>
      </a>
    </article>
  )
}

function Detail({ option, variants }: { option: CatalogueOption; variants: CatalogueOption[] }) {
  return (
    <div id="pdp">
      <DesignV1Styles page="pdp" />
      <div className="p-wrap">
        <nav className="p-crumb" aria-label="Đường dẫn">
          <Link href="/">Trang chủ</Link><span aria-hidden="true">/</span>
          <a href="/danh-muc">Danh mục sản phẩm</a><span aria-hidden="true">/</span>
          <span aria-current="page">{option.code}</span>
        </nav>
        <div className="p-grid">
          <section className="p-left" aria-label="Nhận diện và hình ảnh sản phẩm">
            <div className="p-product-identity">
              <h1 id="pdp-title">{option.name}</h1>
              <div className="p-identity">
                <div className="p-brandline"><span className="p-brand" id="pdp-brand">{option.brand}</span></div>
                <div className="p-code"><span>Mã sản phẩm</span><strong id="pdp-sku">{option.code}</strong></div>
              </div>
            </div>
            <ProductImageGallery key={option.sku_id} embedded mainImageUrl={option.media?.url} productName={option.name} />
            {option.media && <p className="p-caption">Ảnh danh mục. Hoàn thiện của SKU chưa được xác minh từ ảnh.</p>}
          </section>
          <section className="p-commerce" aria-label="Giá và mua hàng">
            <div className="p-price" aria-live="polite"><OptionPrice option={option} /></div>
            {variants.length > 1 && (
              <nav className="p-selectors" aria-label="Phiên bản">
                <div className="p-variant-heading"><h3>Cấu hình sản phẩm</h3></div>
                <div className="p-options">
                  {variants.map(variant => (
                    <a className="p-option" key={variant.sku_id} href={detailHref(variant)}
                      aria-current={option.sku_id === variant.sku_id ? 'true' : undefined}>
                      {variant.label || variant.code}
                    </a>
                  ))}
                </div>
              </nav>
            )}
            {option.can_quote && <p className="p-muted">{option.can_buy ? 'Hỗ trợ mua và báo giá' : 'Sản phẩm chỉ hỗ trợ báo giá'}</p>}
            <div className="p-help"><a className="p-textbutton" href="/lien-he">Liên hệ tư vấn</a></div>
          </section>
        </div>
      </div>
    </div>
  )
}

export function CatalogueExperience({ taxonomy }: { taxonomy: readonly TaxonomyGroup[] }) {
  const routerParams = useSearchParams()
  const params = useLiveSearchParams(routerParams.toString())
  const code = params.get('code') ?? ''
  const type = params.get('type') ?? 'T01'
  const brand = params.get('brand') ?? ''
  const eligibility = params.get('eligibility') ?? ''
  const min = params.get('min_price') ?? ''
  const max = params.get('max_price') ?? ''
  const page = params.get('page') ?? '1'

  const query = new URLSearchParams(code ? { code, detail: '1' } : { type, page })
  if (brand) query.set('brand', brand)
  if (!code) {
    query.set('facets', '1')
    for (const [name, value] of params) if (name.startsWith('facet.')) query.append(name, value)
    if (eligibility) query.set('eligibility', eligibility)
    if (min) query.set('min_price', min)
    if (max) query.set('max_price', max)
  }
  const key = query.toString()
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<{ key: string; retry: number; status: number; data: CatalogueResult }>()
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/catalogue/options?' + key, { signal: controller.signal })
      .then(async response => {
        const data = await response.json() as CatalogueResult
        if (!controller.signal.aborted) setResult({ key, retry, status: response.status, data })
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key, retry, status: 503, data: {} })
      })
    return () => controller.abort()
  }, [key, retry])
  const [available, setAvailable] = useState<{ brand: string; types: string[] }>()
  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({ taxonomy: '1' })
    if (brand) query.set('brand', brand)
    if (!code) {
      fetch('/api/catalogue/options?' + query, { signal: controller.signal })
        .then(async response => {
          if (!response.ok) return
          const { types } = await response.json() as { types: string[] }
          if (!controller.signal.aborted) setAvailable({ brand, types })
        })
        .catch(() => {})
    }
    return () => controller.abort()
  }, [brand, code])
  const visibleTypes = available?.brand === brand ? new Set(available.types) : null
  const current = result?.key === key && result.retry === retry ? result : null
  const pageHref = (next: number) => {
    const target = new URLSearchParams(query)
    target.delete('facets')
    target.set('page', String(next))
    return '/danh-muc?' + target
  }

  return (
    <section id={code ? undefined : 'pl'} className={code ? undefined : 'frame'}>
      <DesignV1Styles page={code ? 'pdp' : 'listing'} />
      {!code && (
        <>
          <h1 id="pl-heading">Danh mục sản phẩm</h1>
          <form action="/danh-muc" className="pl-toolbar" key={'code:' + code}>
            <label>Mã sản phẩm <input defaultValue={code} name="code" type="search" autoComplete="off" maxLength={120} required className="pl-control" /></label>
            <button className="cta">Tra cứu</button>
          </form>
        </>
      )}
      {!code && (
        <form action="/danh-muc" className="pl-filter" key={key}>
          <label className="ff-facet">Loại sản phẩm
            <select name="type" defaultValue={type} className="pl-control">
              {taxonomy.map(group => {
                const types = group.types.filter(item => !visibleTypes || visibleTypes.has(item.id) || item.id === type)
                if (!types.length && type !== group.id) return null
                if (group.types.length === 1 && group.types[0].id === group.id) {
                  return <option key={group.id} value={group.id}>{group.label}</option>
                }
                return (
                  <optgroup key={group.id} label={group.label}>
                    <option value={group.id}>Tất cả · {group.label}</option>
                    {types.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                  </optgroup>
                )
              })}
            </select>
          </label>
          <label className="ff-facet">Thương hiệu
            <select name="brand" defaultValue={brand} className="pl-control">
              <option value="">Tất cả</option><option value="TOTO">TOTO</option><option value="INAX">INAX</option>
            </select>
          </label>
          <label className="ff-facet">Hình thức
            <select name="eligibility" defaultValue={eligibility} className="pl-control">
              <option value="">Tất cả</option><option value="buy">Có thể mua</option><option value="quote-only">Chỉ báo giá</option>
            </select>
          </label>
          <label className="ff-facet">Giá từ (₫)<input name="min_price" inputMode="numeric" defaultValue={min} className="pl-control" /></label>
          <label className="ff-facet">Giá đến (₫)<input name="max_price" inputMode="numeric" defaultValue={max} className="pl-control" /></label>
          {current?.data.facets?.map(facet => {
            const name = 'facet.' + facet.attribute_key
            const selected = params.getAll(name)
            const labels = new Map(facet.values.map(item => [item.value, item.label]))
            const values = [...new Set([...labels.keys(), ...selected])]
              .sort((left, right) => (labels.get(left) ?? left).localeCompare(labels.get(right) ?? right, 'vi'))
            if (facet.value_type === 'number') values.sort((left, right) => Number(left) - Number(right))
            return (
              <fieldset key={name} className="ff-facet">
                <legend className="ff-facet-title">{facet.label_vi}</legend>
                <div className="ff-values">
                  {values.map(value => (
                    <label key={value} className="ff-option">
                      <input type="checkbox" name={name} value={value} defaultChecked={selected.includes(value)} />
                      {labels.get(value) ?? value}{facet.unit ? ' ' + facet.unit : ''}
                    </label>
                  ))}
                </div>
              </fieldset>
            )
          })}
          {[...new Set([...params.keys()].filter(name => name.startsWith('facet.')))].filter(name =>
            !current?.data.facets?.some(facet => name === 'facet.' + facet.attribute_key)
          ).map(name => (
            <fieldset key={name} className="ff-facet">
              <legend className="ff-facet-title">Bộ lọc đang chọn</legend>
              {params.getAll(name).map((value, index) => (
                <label key={index} className="ff-option"><input type="checkbox" name={name} value={value} defaultChecked />{value}</label>
              ))}
            </fieldset>
          ))}
          <button className="cta">Lọc sản phẩm</button>
          <a href="/danh-muc" className="pl-control">Xóa bộ lọc</a>
        </form>
      )}
      {!current && <p role="status">Đang tải sản phẩm…</p>}
      {current?.status === 400 && <p role="alert">Mã sản phẩm hoặc bộ lọc không hợp lệ.</p>}
      {current?.status === 404 && <p role="status">Mã sản phẩm không có trong danh mục hiển thị.</p>}
      {current?.status === 409 && <p role="status" className="ff-result-status">Mã này có nhiều kết quả. Chọn đúng sản phẩm bên dưới.</p>}
      {current && current.status >= 500 && <p role="alert">Chưa tải được danh mục. <button className="pl-control" onClick={() => setRetry(value => value + 1)}>Thử lại</button></p>}
      {current?.data.option && <Detail option={current.data.option} variants={current.data.variants ?? []} />}
      {current?.data.cards && (
        <>
          <p role="status" className="ff-result-status">{current.data.cards.length ? `${current.data.total_cards ?? current.data.cards.length} sản phẩm` : 'Không có sản phẩm phù hợp trên trang này.'}</p>
          <div className="pl-grid">
            {current.data.cards.map(card => <CatalogueCard key={card.id} option={card.option} />)}
          </div>
          <nav aria-label="Trang danh mục" className="pl-pagination">
            {Number(page) > 1 && <a className="pl-control" href={pageHref(Number(page) - 1)}>Trang trước</a>}
            {Number(page) * (current.data.page_size ?? 24) < (current.data.total_cards ?? 0) && <a className="pl-control" href={pageHref(Number(page) + 1)}>Trang sau</a>}
          </nav>
        </>
      )}
      {current?.data.choices && (
        <div className="pl-grid">
          {current.data.choices.map(choice => <CatalogueCard key={choice.sku_id} option={choice} />)}
        </div>
      )}
    </section>
  )
}

export function CatalogueHomeCards() {
  const [cards, setCards] = useState<CatalogueResult['cards']>()
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/catalogue/options?type=T01', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) return
        const result = await response.json() as CatalogueResult
        if (!controller.signal.aborted) setCards(result.cards?.slice(0, 4))
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])

  return (
    <section className="hp-wrap hp-section hp-curated" aria-labelledby="hp-feature-title">
      <div className="hp-signature-panel dpg-signature-ray">
        <div className="hp-head hp-centered hp-signature-heading">
          <h2 id="hp-feature-title" className="hp-title"><span className="hp-upright-light">Sản phẩm</span> <em>nổi bật</em></h2>
          <p className="hp-editorial-description">Khám phá những lựa chọn tiêu biểu từ Đông Phú Gia, nơi thiết kế tinh tế gặp gỡ công năng thiết thực cho cuộc sống mỗi ngày.</p>
        </div>
        {cards?.length ? <div className="pl-grid">
          {cards.map(card => <CatalogueCard key={card.id} option={card.option} />)}
        </div> : null}
        <a href="/danh-muc" className="hp-cta">Xem tất cả sản phẩm</a>
      </div>
    </section>
  )
}
