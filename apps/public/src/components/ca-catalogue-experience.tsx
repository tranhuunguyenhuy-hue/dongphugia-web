'use client'

import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import './ca-card.css'
import { useLiveSearchParams } from '../../../../src/components/category/use-live-search-params'

type Taxon = { id: string; label: string; group: string }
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
        className="aspect-square w-full object-contain" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    : <div className="grid aspect-square place-items-center bg-stone-50 text-sm text-stone-600">Chưa có ảnh</div>
}

function OptionPrice({ option }: { option: CatalogueOption }) {
  if (option.price !== null) return <strong>{money.format(option.price)}</strong>
  return <span>{option.can_quote ? 'Liên hệ báo giá' : 'Chưa có giá'}</span>
}

function CatalogueCard({ option }: { option: CatalogueOption }) {
  return (
    <article className="ca-card border-b border-stone-200">
      <a href={detailHref(option)} className="pl-card focus-visible:outline-2 focus-visible:outline-offset-[-2px]">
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
    <article className="grid gap-8 md:grid-cols-2">
      <figure>
        <OptionImage key={option.sku_id} option={option} />
        {option.media && <figcaption className="mt-2 text-sm text-stone-600">Ảnh danh mục. Hoàn thiện của SKU chưa được xác minh từ ảnh.</figcaption>}
      </figure>
      <div className="min-w-0 space-y-4">
        <p className="break-words">{option.brand} · {option.code}</p>
        <h1 className="break-words text-3xl font-bold">{option.name}</h1>
        <p className="text-xl"><OptionPrice option={option} /></p>
        {variants.length > 1 && (
          <nav aria-label="Phiên bản" className="flex flex-wrap gap-2">
            {variants.map(variant => (
              <a className="inline-flex min-h-11 items-center rounded border border-stone-300 px-3 aria-[current=true]:border-current aria-[current=true]:font-bold"
                key={variant.sku_id} href={detailHref(variant)} aria-current={option.sku_id === variant.sku_id ? 'true' : undefined}>
                {variant.label || variant.code}
              </a>
            ))}
          </nav>
        )}
        {option.can_quote && <p className="text-sm text-stone-600">{option.can_buy ? 'Hỗ trợ mua và báo giá' : 'Sản phẩm chỉ hỗ trợ báo giá'}</p>}
      </div>
    </article>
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
    <section className="mx-auto min-h-[60vh] w-full max-w-[1216px] px-4 py-8 sm:py-12">
      {code ? <a href="/danh-muc" className="mb-6 inline-block underline">Danh mục sản phẩm</a> : <h1 className="mb-6 text-3xl font-bold">Danh mục sản phẩm</h1>}
      <form action="/danh-muc" className="mb-6 flex flex-wrap items-end gap-3" key={'code:' + code}>
        <label className="grid flex-1 gap-1">Mã sản phẩm
          <input defaultValue={code} name="code" type="search" autoComplete="off" maxLength={120} required
            className="min-h-11 min-w-0 rounded border border-stone-300 px-3" />
        </label>
        <button className="min-h-11 rounded bg-brand-700 px-4 font-semibold text-white">Tra cứu</button>
      </form>
      {!code && (
        <form action="/danh-muc" className="mb-6 flex flex-wrap items-end gap-3 border-y border-stone-200 py-4" key={key}>
          <label className="grid max-w-full gap-1">Loại sản phẩm
            <select name="type" defaultValue={type} className="min-h-11 max-w-full rounded border border-stone-300 px-2">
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
          <label className="grid gap-1">Thương hiệu
            <select name="brand" defaultValue={brand} className="min-h-11 rounded border border-stone-300 px-2">
              <option value="">Tất cả</option><option value="TOTO">TOTO</option><option value="INAX">INAX</option>
            </select>
          </label>
          <label className="grid gap-1">Hình thức
            <select name="eligibility" defaultValue={eligibility} className="min-h-11 rounded border border-stone-300 px-2">
              <option value="">Tất cả</option><option value="buy">Có thể mua</option><option value="quote-only">Chỉ báo giá</option>
            </select>
          </label>
          <label className="grid gap-1">Giá từ (₫)<input name="min_price" inputMode="numeric" defaultValue={min} className="min-h-11 w-32 rounded border border-stone-300 px-2" /></label>
          <label className="grid gap-1">Giá đến (₫)<input name="max_price" inputMode="numeric" defaultValue={max} className="min-h-11 w-32 rounded border border-stone-300 px-2" /></label>
          {current?.data.facets?.map(facet => {
            const name = 'facet.' + facet.attribute_key
            const selected = params.getAll(name)
            const labels = new Map(facet.values.map(item => [item.value, item.label]))
            const values = [...new Set([...labels.keys(), ...selected])]
              .sort((left, right) => (labels.get(left) ?? left).localeCompare(labels.get(right) ?? right, 'vi'))
            if (facet.value_type === 'number') values.sort((left, right) => Number(left) - Number(right))
            return (
              <fieldset key={name} className="w-full rounded border border-stone-200 p-2">
                <legend className="px-1 font-semibold">{facet.label_vi}</legend>
                <div className="flex flex-wrap gap-x-4">
                  {values.map(value => (
                    <label key={value} className="inline-flex min-h-11 items-center gap-2">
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
            <fieldset key={name} className="w-full rounded border border-stone-200 p-2">
              <legend className="px-1">Bộ lọc đang chọn</legend>
              {params.getAll(name).map((value, index) => (
                <label key={index} className="inline-flex min-h-11 items-center gap-2 px-2"><input type="checkbox" name={name} value={value} defaultChecked />{value}</label>
              ))}
            </fieldset>
          ))}
          <button className="min-h-11 rounded bg-brand-700 px-4 font-semibold text-white">Lọc sản phẩm</button>
          <a href="/danh-muc" className="inline-flex min-h-11 items-center underline">Xóa bộ lọc</a>
        </form>
      )}
      {!current && <p role="status">Đang tải sản phẩm…</p>}
      {current?.status === 400 && <p role="alert">Mã sản phẩm hoặc bộ lọc không hợp lệ.</p>}
      {current?.status === 404 && <p role="status">Mã sản phẩm không có trong danh mục hiển thị.</p>}
      {current?.status === 409 && <p role="status" className="mb-3">Mã này có nhiều kết quả. Chọn đúng sản phẩm bên dưới.</p>}
      {current && current.status >= 500 && <p role="alert">Chưa tải được danh mục. <button className="underline" onClick={() => setRetry(value => value + 1)}>Thử lại</button></p>}
      {current?.data.option && <Detail option={current.data.option} variants={current.data.variants ?? []} />}
      {current?.data.cards && (
        <>
          <p role="status" className="mb-4">{current.data.cards.length ? `${current.data.total_cards ?? current.data.cards.length} sản phẩm` : 'Không có sản phẩm phù hợp trên trang này.'}</p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
            {current.data.cards.map(card => <CatalogueCard key={card.id} option={card.option} />)}
          </div>
          <nav aria-label="Trang danh mục" className="mt-6 flex gap-4">
            {Number(page) > 1 && <a className="underline" href={pageHref(Number(page) - 1)}>Trang trước</a>}
            {Number(page) * (current.data.page_size ?? 24) < (current.data.total_cards ?? 0) && <a className="underline" href={pageHref(Number(page) + 1)}>Trang sau</a>}
          </nav>
        </>
      )}
      {current?.data.choices && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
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
    <section aria-labelledby="ca-home-title" className="mx-auto w-full max-w-[1216px] px-4 py-8">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="ca-home-title" className="text-3xl font-semibold">Khám phá sản phẩm</h2>
        <a href="/danh-muc" className="underline">Xem danh mục sản phẩm</a>
      </div>
      {cards?.length ? <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {cards.map(card => <CatalogueCard key={card.id} option={card.option} />)}
      </div> : null}
    </section>
  )
}
