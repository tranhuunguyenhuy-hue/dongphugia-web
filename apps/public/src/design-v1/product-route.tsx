import Link from 'next/link'
import { notFound, permanentRedirect } from 'next/navigation'
import { canonicalPriceLabel, isCanonicalPriceProvenance } from '@/lib/canonical-price'
import { commerceEnabled } from '@/lib/commerce/flags'
import { sanitizeRichHtml } from '@/lib/html-sanitizer'
import { resolveProductCommerce } from '@/lib/product-commerce'
import { QUARANTINED_VARIANT_GROUPS } from '@/lib/series-facet-contract'
import { getCanonicalProductPath } from '@/lib/taxonomy-paths'
import { formatPrice } from '@/lib/utils'
import {
  getPdpDocuments, getPdpSpecifications, getPublicProductBySlug,
  getPdpHistoricalReferencePrice, getVariantSelectionData,
} from '../runtime/canonical-public-api'
import { ProductImageGallery } from './product-image-gallery'
import { DesignProductActions } from './product-actions'
import { PdpTabs, type PdpTab } from './pdp-tabs'
import { DesignV1Styles } from './styles'

export async function DesignProductRoute({ category, listing, slug }: { category: string; listing: string; slug: string }) {
  const product = await getPublicProductBySlug(category, slug)
  if (!product) notFound()
  const canonical = getCanonicalProductPath(product)
  const family = canonical.categorySlug ?? product.canonical_category_slug ?? category
  const leaf = canonical.subcategorySlug ?? product.canonical_subcategory_slug ?? product.subcategories?.slug ?? listing
  const listingPath = `/${family}/${leaf}`
  const productPath = product.url || canonical.urlPath || `${listingPath}/${product.slug}`
  if (family !== category || leaf !== listing) permanentRedirect(productPath)

  const variant = product.variant_group && !QUARANTINED_VARIANT_GROUPS.includes(product.variant_group)
    ? await getVariantSelectionData(product.variant_group, product.id) : null
  const skus = new Set([product.sku])
  const choices = (variant?.siblings ?? []).flatMap(sibling => {
    const href = 'url' in sibling && typeof sibling.url === 'string' ? sibling.url : ''
    if (!sibling.is_active || skus.has(sibling.sku) || !href.startsWith(listingPath + '/')
      || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(href.slice(listingPath.length + 1))) return []
    skus.add(sibling.sku)
    return [{ sku: sibling.sku, name: sibling.variant_label || sibling.sku, href }]
  })

  const provenance = 'price_provenance' in product ? product.price_provenance : null
  const canonicalPricing = isCanonicalPriceProvenance(provenance)
  const priceState = resolveProductCommerce({
    listPrice: product.list_price,
    salePrice: canonicalPricing && product.list_price == null ? null : product.sale_price,
    compatibilityPrice: canonicalPricing ? null : product.price,
    stockStatus: product.stock_status,
  })
  const shipping = 'sale_status' in product ? product.sale_status : null
  const canOrder = canonicalPricing && product.is_active && shipping !== 'not_sellable' && shipping !== 'discontinued'
    && priceState.priceMode === 'PUBLIC_PRICE'
  const historical = canonicalPricing ? null : getPdpHistoricalReferencePrice(product)
  const specifications = Object.entries(getPdpSpecifications(product))
  const documents = getPdpDocuments(product).filter(document => /^https:\/\//i.test(document.url))
  const tabs: PdpTab[] = []
  if (specifications.length) tabs.push({ id: 'specs', label: 'Thông số kỹ thuật', content: <div id="pdp-spec-list">
    {specifications.map(([label, value]) => <details className="p-spec-group" key={label}><summary>{label}</summary><p>{typeof value === 'string' || typeof value === 'number' ? value : null}</p></details>)}
  </div> })
  if (product.description) tabs.push({ id: 'overview', label: 'Mô tả sản phẩm', content: <div className="p-intro-copy"
    dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(product.description) }} /> })
  if (documents.length) tabs.push({ id: 'documents', label: 'Tài liệu PDF', content: <ul>
    {documents.map(document => <li className="p-doc" key={document.url}><a href={document.url} target="_blank"
      rel="noopener noreferrer">{document.name}</a></li>)}
  </ul> })

  return (
    <div id="pdp">
      <DesignV1Styles page="pdp" />
      <div className="p-wrap">
        <nav className="p-crumb" aria-label="Đường dẫn">
          <Link href="/">Trang chủ</Link><span aria-hidden="true">/</span>
          <a href={listingPath}>{product.subcategories?.name ?? product.categories?.name ?? 'Danh mục'}</a>
          <span aria-hidden="true">/</span><span aria-current="page">{product.sku}</span>
        </nav>
        <div className="p-grid">
          <section className="p-left" aria-label="Nhận diện và hình ảnh sản phẩm">
            <div className="p-product-identity">
              <h1 id="pdp-title">{product.name}</h1>
              <div className="p-identity">
                {product.brands && <div className="p-brandline"><span className="p-brand">{product.brands.name}</span></div>}
                <div className="p-code"><span>Mã sản phẩm</span><strong>{product.sku}</strong></div>
              </div>
            </div>
            <ProductImageGallery embedded key={product.sku} mainImageUrl={product.image_main_url}
              additionalImages={product.product_images ?? []} productName={product.name} />
          </section>
          <section className="p-commerce" aria-label="Giá và mua hàng">
            <div className="p-price" aria-live="polite">
              {priceState.displayPrice === null ? (canonicalPricing ? canonicalPriceLabel(product.price_display) : product.price_display) || 'Liên hệ báo giá'
                : <strong>{formatPrice(priceState.displayPrice)}</strong>}
              {historical && <p className="p-muted">Giá tham khảo ngày {historical.recordedUpdateDate}: {formatPrice(historical.amountVnd)}</p>}
            </div>
            {choices.length > 0 && <nav className="p-selectors" aria-label="Phiên bản">
              <div className="p-variant-heading"><h3>Cấu hình sản phẩm</h3></div>
              <div className="p-options">
                <a className="p-choice" href={productPath} aria-current="page">{product.sku}</a>
                {choices.map(choice => <a className="p-choice" key={choice.sku} href={choice.href}>{choice.name}</a>)}
              </div>
            </nav>}
            <DesignProductActions commerce={commerceEnabled()} canOrder={canOrder} price={priceState.displayPrice}
              product={{ productId: product.id, sku: product.sku, slug: product.slug, name: product.name,
                categorySlug: family, subcategorySlug: leaf, imageUrl: product.image_main_url, brandName: product.brands?.name }} />
          </section>
        </div>
        <PdpTabs tabs={tabs} />
      </div>
    </div>
  )
}
