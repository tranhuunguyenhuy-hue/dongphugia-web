'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { DesignV1Styles } from '../design-v1/styles'
import { ProductImageGallery } from '../design-v1/product-image-gallery'
import { ListingFrame } from '../design-v1/listing-frame'
import { DesignCatalogueCard } from '../design-v1/catalogue-card'
import { FilterSection } from '../design-v1/filter-section'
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

function CatalogueCard({ option }: { option: CatalogueOption }) {
  return <DesignCatalogueCard item={{
    href: detailHref(option), name: option.name, sku: option.code, brand: option.brand, image: option.media?.url,
    price: option.price, priceLabel: option.price === null ? (option.can_quote ? 'Liên hệ báo giá' : 'Chưa có giá') : null,
  }} />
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
            <div className="p-price" id="pdp-price" data-saving="false" aria-live="polite">
              <div className="p-price-main">
                <div>
                  {option.price !== null
                    ? <strong className="p-price-value">{money.format(option.price).replace(/\s*₫$/, '')}<span className="p-currency">₫</span></strong>
                    : <><strong className="p-price-value">{option.can_quote ? 'Liên hệ báo giá' : 'Chưa có giá'}</strong>
                      <p className="p-muted">Gửi nhu cầu để nhận tư vấn cấu hình.</p></>}
                </div>
              </div>
            </div>
            {variants.length > 1 && (
              <div className="p-selectors" id="pdp-configuration">
                <section id="pdp-config-group">
                  <div className="p-variant-heading"><h3>Cấu hình sản phẩm</h3></div>
                  <div className="p-options" id="pdp-options" role="group" aria-label="Cấu hình sản phẩm">
                    {variants.map(variant => {
                      const selected = option.sku_id === variant.sku_id
                      return (
                        <a className="p-choice p-config-choice" key={variant.sku_id} href={detailHref(variant)}
                          aria-current={selected ? 'true' : undefined} data-selected={selected}>
                          <span className="p-choice-info">
                            <b>{variant.label || variant.code}</b>
                            <span className="p-choice-price">{variant.price !== null ? money.format(variant.price) : 'Liên hệ báo giá'}</span>
                          </span>
                          <i className="p-choice-corner" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="m3.5 8 3 3 6-6" /></svg></i>
                        </a>
                      )
                    })}
                  </div>
                </section>
              </div>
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

  const navigation = <form action="/danh-muc" className="pl-toolbar">
    <label>Mã sản phẩm <input name="code" type="search" autoComplete="off" maxLength={120} required className="pl-control" /></label>
    <button className="cta">Tra cứu</button>
  </form>
  const facetBlock = (name: string, label: string, options: { value: string; text: string }[], selected: string[], index: number) => (
    <FilterSection key={name} id={name.replace(/\W/g, '-')} label={label} defaultOpen={index < 2 || selected.length > 0}
      summary={selected.length ? `${selected.length} đã chọn` : undefined}>
      <div className="ff-values">
        {options.map(option => (
          <label key={option.value} className="ff-option">
            <input type="checkbox" name={name} value={option.value} defaultChecked={selected.includes(option.value)} />
            <span className="ff-check-mark" aria-hidden="true" />
            <span>{option.text}</span>
          </label>
        ))}
      </div>
    </FilterSection>
  )
  const filters = (
        <form action="/danh-muc" key={key}>
          <FilterSection id="type" label="Loại sản phẩm" defaultOpen>
            <select name="type" defaultValue={type} className="pl-control" aria-label="Loại sản phẩm">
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
          </FilterSection>
          <FilterSection id="brand" label="Hãng" defaultOpen={Boolean(brand)} summary={brand || undefined}>
            <select name="brand" defaultValue={brand} className="pl-control" aria-label="Hãng">
              <option value="">Tất cả</option><option value="TOTO">TOTO</option><option value="INAX">INAX</option>
            </select>
          </FilterSection>
          <FilterSection id="eligibility" label="Hình thức" defaultOpen={Boolean(eligibility)}
            summary={eligibility === 'buy' ? 'Có thể mua' : eligibility === 'quote-only' ? 'Chỉ báo giá' : undefined}>
            <select name="eligibility" defaultValue={eligibility} className="pl-control" aria-label="Hình thức">
              <option value="">Tất cả</option><option value="buy">Có thể mua</option><option value="quote-only">Chỉ báo giá</option>
            </select>
          </FilterSection>
          <FilterSection id="price" label="Giá" defaultOpen={Boolean(min || max)} summary={min || max ? 'Đã chọn khoảng' : undefined}>
            <div className="ff-range-fields">
              <label>Từ (₫)<input name="min_price" inputMode="numeric" defaultValue={min} className="pl-control" /></label>
              <label>Đến (₫)<input name="max_price" inputMode="numeric" defaultValue={max} className="pl-control" /></label>
            </div>
            <p className="ff-range-note">Để trống nếu không giới hạn.</p>
          </FilterSection>
          {current?.data.facets?.map((facet, index) => {
            const name = 'facet.' + facet.attribute_key
            const selected = params.getAll(name)
            const labels = new Map(facet.values.map(item => [item.value, item.label]))
            const values = [...new Set([...labels.keys(), ...selected])]
              .sort((left, right) => (labels.get(left) ?? left).localeCompare(labels.get(right) ?? right, 'vi'))
            if (facet.value_type === 'number') values.sort((left, right) => Number(left) - Number(right))
            return facetBlock(name, facet.label_vi,
              values.map(value => ({ value, text: `${labels.get(value) ?? value}${facet.unit ? ' ' + facet.unit : ''}` })), selected, index)
          })}
          {[...new Set([...params.keys()].filter(name => name.startsWith('facet.')))].filter(name =>
            !current?.data.facets?.some(facet => name === 'facet.' + facet.attribute_key)
          ).map(name => facetBlock(name, 'Bộ lọc đang chọn',
            params.getAll(name).map(value => ({ value, text: value })), params.getAll(name), 0))}
          <div className="ff-panel-foot">
            <button className="cta">Lọc sản phẩm</button>
            <a href="/danh-muc" className="pl-control">Xóa bộ lọc</a>
          </div>
        </form>
  )
  const results = <>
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
  </>
  return code
    ? <>{results}</>
    : <ListingFrame title="Danh mục sản phẩm" navigation={navigation} filters={filters}>{results}</ListingFrame>
}
