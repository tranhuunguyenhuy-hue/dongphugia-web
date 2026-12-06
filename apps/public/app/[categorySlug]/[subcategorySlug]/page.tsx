import {SanitaryListing as Sanitary, KitchenListing as Kitchen, WaterListing as Water, TileListing as Tile} from '../../../src/design-v1/legacy-catalogue'
import {publicDesignV1Enabled} from '../../../src/design-v1/enabled'
import {DesignListingRoute} from '../../../src/design-v1/catalogue-routes'
import {notFound} from 'next/navigation'
import {getPublicAppEnvironment} from '../../../src/config/env'
import {publicPostgresEnabled} from '../../../src/runtime/public-db'
import {getLiveListingRouteMetadata} from '../../../src/runtime/live-public-catalogue'
import {preloadListingRoute} from '../../../src/runtime/public-route-preload'
import {isSupportedListingSort,resolveListingQuery,supportedListingKeys} from '../../../src/runtime/listing-query'
import {isExpectedPublicNotFound,publicRouteFailureSummary} from '../../../src/runtime/public-route-diagnostics'
export const runtime='edge'
export const dynamic='force-dynamic'
const SAFE_SLUG=/^[a-z0-9]+(?:-[a-z0-9]+)*$/
function reportListingFailure(categorySlug:string,subcategorySlug:string,stage:'metadata'|'render',error:unknown) {
 if(process.env.PUBLIC_DB_DIAGNOSTICS!=='true')return
 console.error(JSON.stringify({
  event:'PUBLIC_LISTING_ROUTE_FAILURE',stage,
  categorySlug:SAFE_SLUG.test(categorySlug)?categorySlug:'invalid',
  subcategorySlug:SAFE_SLUG.test(subcategorySlug)?subcategorySlug:'invalid',
  ...publicRouteFailureSummary(error),
 }))
}
export async function generateMetadata({params}:{params:Promise<{categorySlug:string;subcategorySlug:string;productSlug?:string}>}) {
 const p=await params
 try {
  if(publicPostgresEnabled()&&!p.productSlug){
   const listing=await getLiveListingRouteMetadata(p.categorySlug,p.subcategorySlug)
   const indexable=getPublicAppEnvironment().environment==='production'&&listing!==null
   return {title:listing?.listingName??'Không tìm thấy',alternates:indexable?{canonical:`/${p.categorySlug}/${p.subcategorySlug}`}:undefined,robots:{index:indexable,follow:indexable}}
  }
  const {resolveSnapshotRoute}=await import('../../../src/runtime/public-snapshot-catalogue')
  const route=await resolveSnapshotRoute([p.categorySlug,p.subcategorySlug,...(p.productSlug?[p.productSlug]:[])])
  const indexable=getPublicAppEnvironment().environment==='production'&&route.kind!=='not-found'
  return {title:route.kind==='product'?route.product.name:route.kind==='listing'?route.listing.name:'Không tìm thấy',alternates:indexable?{canonical:`/${p.categorySlug}/${p.subcategorySlug}`}:undefined,robots:{index:indexable,follow:indexable}}
 } catch(error) {
  reportListingFailure(p.categorySlug,p.subcategorySlug,'metadata',error)
  throw error
 }
}
export default async function CanonicalRoute({params,searchParams}: {params:Promise<{categorySlug:string;subcategorySlug:string;productSlug?:string}>;searchParams:Promise<Record<string,string>>}) {
 const p=await params
 // Reject unsupported filters rather than silently returning misleading results, but ignore
 // marketing/transport parameters (utm_*, fbclid, gclid, _rsc): they must never turn a valid PLP into a 404.
 const resolvedQuery=resolveListingQuery(await searchParams,supportedListingKeys(p.categorySlug))
 if(!resolvedQuery.ok)notFound()
 if('sort' in resolvedQuery.query&&!isSupportedListingSort(resolvedQuery.query.sort))notFound()
 const query=resolvedQuery.query
 preloadListingRoute(p.categorySlug,p.subcategorySlug,Object.keys(query).length===0)
 const props={params:Promise.resolve({sub:p.subcategorySlug,slug:p.productSlug!}),searchParams:Promise.resolve(query)}
 try {
  if(publicDesignV1Enabled)return await DesignListingRoute({category:p.categorySlug, listing:p.subcategorySlug, query})
  switch(p.categorySlug){
  case 'thiet-bi-ve-sinh':return await Sanitary(props)
  case 'thiet-bi-bep':return await Kitchen(props)
  case 'vat-lieu-nuoc':return await Water(props)
  case 'gach-op-lat':return await Tile(props)
  default:notFound()
  }
 } catch(error) {
  if(!isExpectedPublicNotFound(error))reportListingFailure(p.categorySlug,p.subcategorySlug,'render',error)
  throw error
 }
}
