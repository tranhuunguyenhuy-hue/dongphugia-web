import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { isListingPageInRange, parseListingPage } from '@/lib/listing-pagination'
import { parseSeriesParam, SERIES_QUERY_PARAM } from '@/lib/series-facet-contract'
import {
  getAvailableFiltersBySubcategory,
  getPublicListingLeaf,
  getPublicProducts,
  getSeriesFacet,
} from '../runtime/canonical-public-api'
import { supportedListingKeys } from '../runtime/listing-query'
import { snapshotListingHref, type ListingQuery } from './listing-links'
import { DesignCatalogueCard, type CatalogueCardData } from './catalogue-card'
import { DesignV1Styles } from './styles'
import { ListingFrame } from './listing-frame'

type Product = {
  sku: string
  name: string
  slug: string
  url?: string
  categories: { slug: string }
  subcategories: { slug: string } | null
  brands: { name: string } | null
  image_main_url: string | null
  price: number | null
  price_display: string | null
}

function card(product: Product): CatalogueCardData {
  return {
    href: product.url ?? `/${product.categories.slug}/${product.subcategories?.slug ?? '-'}/${product.slug}`,
    sku: product.sku,
    name: product.name,
    brand: product.brands?.name,
    image: product.image_main_url,
    price: product.price,
    priceLabel: product.price_display,
  }
}

type CategoryView = {
  categoryName: string
  basePath: string
  brands: { slug: string; name: string }[]
  subcategories: { slug: string; name: string; thumbnail_url: string | null }[]
  featuredProducts: Product[]
}

export function DesignCategoryRoot({ root, selected }: { root: CategoryView; selected: string[] }) {
  const brandHref = (slug: string) => {
    const brands = selected.includes(slug) ? selected.filter(value => value !== slug) : [...selected, slug]
    return snapshotListingHref(root.basePath, {}, { brands: brands.join(',') || undefined })
  }
  return (
    <section id="pl" className="frame" aria-labelledby="pl-heading">
      <DesignV1Styles page="listing" />
      <DesignV1Styles page="editorial" />
      <div className="ed-root">
        <div className="ed-wrap">
          <nav className="ed-crumb" aria-label="Đường dẫn"><Link href="/">Trang chủ</Link><span aria-hidden="true">/</span><span aria-current="page">{root.categoryName}</span></nav>
          <section className="ed-intro"><h1 id="pl-heading">{root.categoryName}</h1></section>
          <div className="ed-groups">
            {root.subcategories.map(group => (
              <a className="ed-group" key={group.slug} href={root.basePath + '/' + group.slug}>
                {group.thumbnail_url && <div className="ed-media">
                  {/* eslint-disable-next-line @next/next/no-img-element -- Use the published taxonomy image. */}
                  <img src={group.thumbnail_url} alt="" loading="lazy" decoding="async" />
                </div>}
                <span>{group.name}</span>
              </a>
            ))}
          </div>
        </div>
      </div>
      {root.brands.length > 0 && (
        <nav className="pl-toolbar" aria-label="Thương hiệu">
          <a className="pl-control" href={root.basePath} aria-current={!selected.length || undefined}>Tất cả</a>
          {root.brands.map(brand => <a key={brand.slug} className="pl-control" href={brandHref(brand.slug)}
            aria-current={selected.includes(brand.slug) || undefined}>{brand.name}</a>)}
        </nav>
      )}
      {root.featuredProducts.length > 0 && (
        <section aria-labelledby="category-featured">
          <h2 id="category-featured">Sản phẩm nổi bật</h2>
          <div className="pl-grid">{root.featuredProducts.map(product => <DesignCatalogueCard key={product.sku} item={card(product)} />)}</div>
        </section>
      )}
    </section>
  )
}

const first = (value: ListingQuery[string]) => Array.isArray(value) ? value[0] : value

export async function DesignListingRoute({ category, listing, query }: { category: string; listing: string; query: ListingQuery }) {
  const base = `/${category}/${listing}`
  const page = parseListingPage(first(query.page))
  if (page === null) notFound()

  const leaf = await getPublicListingLeaf(category, listing)
  if (!leaf) notFound()

  const brands = [...new Set(first(query.brand)?.split(',').filter(Boolean) ?? [])]
  const featured = first(query.is_featured) === 'true'
  const sort = first(query.sort)
  const size = category === 'thiet-bi-ve-sinh' ? 12 : 24
  const rawSeries = query[SERIES_QUERY_PARAM]
  const { slugs, invalid } = parseSeriesParam(rawSeries)
  const facet = brands.length || rawSeries !== undefined
    ? await getSeriesFacet(category, listing, brands, slugs, { featured })
    : undefined
  if (facet && (facet.dropped.length || invalid.length)) {
    redirect(snapshotListingHref(base, query, { page: undefined, [SERIES_QUERY_PARAM]: facet.selected.join(',') || undefined }))
  }

  const [available, results] = await Promise.all([
    getAvailableFiltersBySubcategory(listing, undefined, category),
    getPublicProducts({
      category_slug: category, subcategory_slugs: listing, brand_slug: first(query.brand),
      series_slugs: facet?.selected, is_featured: featured || undefined, page, pageSize: size,
      sortBy: sort === 'price-asc' || sort === 'price-desc' ? 'price' : 'sort_order',
      sortDir: sort === 'price-desc' ? 'desc' : 'asc',
    }),
  ])
  if (!isListingPageInRange(page, results.totalPages) || (results.total === 0 && !brands.length && !featured && !facet?.selected.length)) notFound()

  return (
    <ListingFrame title={leaf.name}
      navigation={<div className="pl-toolbar"><Link href="/">Trang chủ</Link><span aria-hidden="true">/</span><a href={`/${category}`}>Danh mục</a></div>}
      filters={<>
            <div className="ff-facet">
              <h3>Thương hiệu</h3>
              {available.brands.map(brand => {
                const selected = brands.includes(brand.slug)
                const next = selected ? brands.filter(value => value !== brand.slug) : [...brands, brand.slug]
                return <a key={brand.slug} className="pl-control" aria-current={selected || undefined}
                  href={snapshotListingHref(base, query, { brand: next.join(',') || undefined, page: undefined })}>{brand.name}</a>
              })}
            </div>
            {facet?.applicable && facet.options.length > 0 && <div className="ff-facet">
              <h3>Dòng sản phẩm</h3>
              {facet.options.map(option => {
                const selected = facet.selected.includes(option.slug)
                const next = selected ? facet.selected.filter(value => value !== option.slug) : [...facet.selected, option.slug]
                return <a key={option.slug} className="pl-control" aria-current={selected || undefined}
                  href={snapshotListingHref(base, query, { [SERIES_QUERY_PARAM]: next.join(',') || undefined, page: undefined })}>{option.name}</a>
              })}
            </div>}
            <a className="pl-control" href={base}>Xóa tất cả</a>
      </>}
      toolbar={<>
            <span id="pl-count" aria-live="polite">{results.total.toLocaleString('vi-VN')} sản phẩm</span>
            {supportedListingKeys(category).includes('sort') && <div className="pl-toolbar-right" aria-label="Sắp xếp">
              <a className="pl-control" aria-current={!sort || sort === 'default' || undefined} href={snapshotListingHref(base, query, { sort: undefined, page: undefined })}>Mặc định</a>
              <a className="pl-control" aria-current={sort === 'price-asc' || undefined} href={snapshotListingHref(base, query, { sort: 'price-asc', page: undefined })}>Giá tăng dần</a>
              <a className="pl-control" aria-current={sort === 'price-desc' || undefined} href={snapshotListingHref(base, query, { sort: 'price-desc', page: undefined })}>Giá giảm dần</a>
            </div>}
          </>}>
          {results.products.length ? <div className="pl-grid">{results.products.map(product => <DesignCatalogueCard key={product.id} item={card(product)} />)}</div>
            : <p className="ff-result-status" role="status">Không có sản phẩm phù hợp.</p>}
          {results.totalPages > 1 && <nav aria-label="Trang kết quả" className="pl-toolbar">
            {page > 1 && <a className="pl-control" href={snapshotListingHref(base, query, { page: String(page - 1) })}>Trang trước</a>}
            <span>Trang {page} / {results.totalPages}</span>
            {page < results.totalPages && <a className="pl-control" href={snapshotListingHref(base, query, { page: String(page + 1) })}>Trang sau</a>}
          </nav>}
    </ListingFrame>
  )
}
