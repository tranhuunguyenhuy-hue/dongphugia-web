import {SanitaryProduct as Sanitary, KitchenProduct as Kitchen, WaterProduct as Water, TileProduct as Tile} from '../../../../src/design-v1/legacy-catalogue'
import {publicDesignV1Enabled} from '../../../../src/design-v1/enabled'
import {DesignProductRoute} from '../../../../src/design-v1/product-route'
import {notFound} from 'next/navigation'
import {getPublicAppEnvironment} from '../../../../src/config/env'
import {preloadProductRoute} from '../../../../src/runtime/public-route-preload'
export const runtime='edge'
export const dynamic='force-dynamic'
export async function generateMetadata({params}:{params:Promise<{categorySlug:string;subcategorySlug:string;productSlug?:string}>}) {
 const p=await params
 const {resolveSnapshotRoute}=await import('../../../../src/runtime/public-snapshot-catalogue')
 const route=await resolveSnapshotRoute([p.categorySlug,p.subcategorySlug,...(p.productSlug?[p.productSlug]:[])])
 const indexable=getPublicAppEnvironment().environment==='production'&&route.kind==='product'
 return {title:route.kind==='product'?route.product.name:route.kind==='listing'?route.listing.name:'Không tìm thấy',alternates:indexable?{canonical:`/${p.categorySlug}/${p.subcategorySlug}/${p.productSlug}`}:undefined,robots:{index:indexable,follow:indexable}}
}
export default async function CanonicalRoute({params,searchParams}: {params:Promise<{categorySlug:string;subcategorySlug:string;productSlug?:string}>;searchParams:Promise<Record<string,string>>}) {
 const p=await params
 if(!p.productSlug)notFound()
 preloadProductRoute(p.categorySlug,p.subcategorySlug,p.productSlug)
 if(publicDesignV1Enabled)return DesignProductRoute({category:p.categorySlug,listing:p.subcategorySlug,slug:p.productSlug})
 const props={params:Promise.resolve({sub:p.subcategorySlug,slug:p.productSlug!}),searchParams}
 switch(p.categorySlug){
 case 'thiet-bi-ve-sinh':return Sanitary(props)
 case 'thiet-bi-bep':return Kitchen(props)
 case 'vat-lieu-nuoc':return Water(props)
 case 'gach-op-lat':return Tile(props)
 default:notFound()
 }
}
