'use client'

import {useEffect,useState} from 'react'
import {useSearchParams} from 'next/navigation'
import {useLiveSearchParams} from '../../../../src/components/category/use-live-search-params'
import {ProductCard} from '../../../../src/components/ui/product-card'
import type {SnapshotSearchProduct} from '../../src/runtime/public-snapshot-catalogue'
import {publicDesignV1Enabled} from '../../src/design-v1/enabled'
import {DesignV1Styles} from '../../src/design-v1/styles'

type SearchResponse={results:SnapshotSearchProduct[];total:number;page:number;limit:number;query:string}

export default function PublicSearchPage(){
 const routerSearch=useSearchParams()
 const params=useLiveSearchParams(routerSearch.toString())
 const query=(params.get('q')??'').trim().slice(0,120)
 const rawPage=Number(params.get('page')??'1')
 const page=Number.isSafeInteger(rawPage)&&rawPage>0?rawPage:1
 const [data,setData]=useState<SearchResponse|null>(null)
 const [error,setError]=useState<string|null>(null)
 useEffect(()=>{
  if(query.length<2)return
  const controller=new AbortController()
  fetch(`/api/search?q=${encodeURIComponent(query)}&page=${page}&limit=24`,{signal:controller.signal})
   .then(response=>{if(!response.ok)throw new Error('SEARCH_UNAVAILABLE');return response.json() as Promise<SearchResponse>})
   .then(result=>{setData(result);setError(null)})
   .catch(()=>{if(!controller.signal.aborted)setError(`${query}:${page}`)})
  return()=>controller.abort()
 },[query,page])
 if(publicDesignV1Enabled){
  const exhausted=data?.query===query&&data.page===page
  const pageHref=(next:number)=>'/tim-kiem?'+new URLSearchParams({q:query,page:String(next)})
  return <section id="pl" className="frame" aria-labelledby="pl-heading">
   <DesignV1Styles page="listing"/>
   <h1 id="pl-heading">Tìm kiếm sản phẩm</h1>
   <form action="/tim-kiem" method="get" className="pl-toolbar">
    <input key={query} type="search" name="q" defaultValue={query} maxLength={120}
     aria-label="Tìm sản phẩm hoặc SKU" placeholder="Tên sản phẩm hoặc mã SKU" className="pl-control"/>
    <button type="submit" className="cta">Tìm kiếm</button>
   </form>
   {error===`${query}:${page}`?<p className="ff-result-status" role="alert">Chưa tải được kết quả. Vui lòng thử lại.</p>
    :query.length<2?<p className="ff-result-status">Nhập ít nhất hai ký tự để tìm kiếm.</p>
    :!exhausted?<p className="ff-result-status" role="status">Đang tải kết quả…</p>:<>
     <p className="ff-result-status" role="status">{data.total.toLocaleString('vi-VN')} kết quả cho “{query}”</p>
     <div className="pl-grid">
      {data.results.map(product=><article className="ca-card" key={product.id}>
       <a className="pl-card" href={product.url}>
        {product.image_main_url&&<div className="pl-media"><div className="pl-photo">
         {/* eslint-disable-next-line @next/next/no-img-element -- Preserve the verified Catalogue media URL. */}
         <img src={product.image_main_url} alt="" loading="lazy" decoding="async"/>
        </div></div>}
        <p className="pl-meta"><span className="pl-brand">{product.brand_name}</span> <span className="pl-code">{product.sku}</span></p>
        <h2 className="pl-name">{product.name}</h2>
        <div className="pl-commerce"><p className="pl-price">{product.price_display ?? (product.price!==null ? product.price.toLocaleString('vi-VN')+' ₫' : 'Liên hệ báo giá')}</p></div>
       </a>
      </article>)}
     </div>
     {data.total>24&&<nav className="pl-toolbar" aria-label="Trang kết quả">
      {page>1&&<a className="pl-control" href={pageHref(page-1)}>Trang trước</a>}
      <span>Trang {page} / {Math.ceil(data.total/24)}</span>
      {page*24<data.total&&<a className="pl-control" href={pageHref(page+1)}>Trang sau</a>}
     </nav>}
    </>}
  </section>
 }
 return <main className="mx-auto max-w-[1216px] px-4 py-10 min-h-[60vh]">
  <h1 className="text-3xl font-bold mb-6">Tìm kiếm sản phẩm</h1>
  <form action="/tim-kiem" method="get" className="flex gap-3 max-w-2xl mb-8">
   <input key={query} name="q" defaultValue={query} aria-label="Tìm sản phẩm hoặc SKU" placeholder="Tên sản phẩm hoặc mã SKU" className="flex-1 min-w-0 rounded-lg border border-stone-300 px-4 py-3"/>
   <button className="rounded-lg bg-[#2E7A96] text-white px-5 font-semibold">Tìm kiếm</button>
  </form>
  {error===`${query}:${page}`?<p role="alert">Chưa tải được kết quả. Vui lòng thử lại.</p>:query.length<2?<p>Nhập ít nhất hai ký tự để tìm kiếm.</p>:!data||data.query!==query||data.page!==page?<p>Đang tải kết quả…</p>:<>
   <p className="mb-6">{data.total.toLocaleString('vi-VN')} kết quả cho “{query}”</p>
   <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
    {data.results.map(product=><ProductCard key={product.id} product={{...product,display_name:product.name,is_active:true,is_featured:false,is_promotion:product.original_price!==null&&product.price!==null&&product.original_price>product.price,stock_status:'contact',brands:product.brand_name?{name:product.brand_name,slug:''}:null,categories:{name:product.category_slug,slug:product.category_slug},subcategories:{name:product.subcategory_slug,slug:product.subcategory_slug},canonical_category_slug:product.category_slug,canonical_subcategory_slug:product.subcategory_slug,variant_options:[]}} basePath={`/${product.category_slug}`}/>)}
   </div>
   {data.total>24&&<nav className="flex gap-4 justify-center mt-8" aria-label="Trang kết quả">
    {page>1&&<a href={`/tim-kiem?q=${encodeURIComponent(query)}&page=${page-1}`}>Trang trước</a>}
    <span>Trang {page} / {Math.ceil(data.total/24)}</span>
    {page*24<data.total&&<a href={`/tim-kiem?q=${encodeURIComponent(query)}&page=${page+1}`}>Trang sau</a>}
   </nav>}
  </>}
 </main>
}
