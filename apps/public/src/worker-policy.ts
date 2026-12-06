import { CA_TEST_READER_BINDING } from './config/ca-test-connection.mjs'
import { FIXED_PREVIEW_ORIGIN, isFixedPreviewDeploymentHost } from './config/fixed-preview.mjs'
// next.config.ts loads this module while Next compiles the config itself, before
// TypeScript path aliases are available. Keep this boundary runtime-resolvable
// without changing the public app's package alias contract elsewhere.
import { PUBLIC_EDGE_CACHE_SECONDS, PUBLIC_ROUTE_OWNERSHIP } from '../../../packages/app-contracts/src/index'

export type PublicWorkerEnvironment = Readonly<{
  APP_ENV: string
  APP_BUILD_TARGET: string
  APP_ORIGIN: string
  PREVIEW_NOINDEX: string
  [name: string]: unknown
}>

const PRODUCTION_HOSTS = new Set(['dongphugia.vn', 'www.dongphugia.vn'])
const CACHEABLE_METHODS = new Set(['GET', 'HEAD'])
const CACHEABLE_PATHS = new Set(['/'])
const FORBIDDEN_INTERNAL_HEADERS = [
  'x-prerender-revalidate',
  'x-prerender-revalidate-if-generated',
  'x-vinext-prerender-secret',
  'x-vinext-prerender-route-params',
  'x-vinext-prerender-speculative',
  'x-vinext-revalidate',
] as const
const PRIVILEGED_RUNTIME_BINDING_PATTERN =
  /(SERVICE_ROLE|AUTH_ADMIN|ADMIN_SESSION|SECRET|PASSWORD|DATABASE_URL|DIRECT_URL|PRIVATE_KEY|CREDENTIAL|CLOUDFLARE_API_TOKEN|BUNNY_API_KEY)/i
export const CA_TEST_CATALOGUE_PATH = '/api/catalogue/options'
const LISTING_API_FAMILIES = new Set(['thiet-bi-ve-sinh', 'thiet-bi-bep', 'vat-lieu-nuoc', 'gach-op-lat'])
const LISTING_API_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const CATALOGUE_PAGE_FAMILIES = new Set(['thiet-bi-ve-sinh', 'thiet-bi-bep', 'vat-lieu-nuoc', 'gach-op-lat'])

// Invalid trailing-dot catalogue slugs are not real pages. Reject them before
// routing through vinext/Next: a dot-suffixed PLP triggered costly repeated
// rendering and CPU exhaustion during the packaged Worker release #29 check.
// Leave static assets, APIs, legitimate SEO slugs and other routes untouched.
export function isMalformedCataloguePagePath(request: Request) {
  const segments = new URL(request.url).pathname.split('/').filter(Boolean)
  return (segments.length === 2 || segments.length === 3)
    && CATALOGUE_PAGE_FAMILIES.has(segments[0])
    && segments.slice(1).some(segment => segment.endsWith('.'))
}

export const PRIVATE_CACHE_CONTROL = 'private, no-store'
export const PUBLIC_BROWSER_CACHE_CONTROL = 'public, max-age=0, must-revalidate'
export const PUBLIC_EDGE_CACHE_CONTROL = `public, max-age=${PUBLIC_EDGE_CACHE_SECONDS}, must-revalidate`
export const PUBLIC_PREVIEW_ROBOTS_HEADER = 'noindex, nofollow'

// Keep the runtime error response generic, but allow Wrangler preflight logs to
// identify the failed policy without ever printing a binding name or value.
export function publicRuntimeRejectionReason(error: unknown) {
  const message = error instanceof Error ? error.message : ''
  if (message === 'PUBLIC_WORKER_PRODUCTION_CONFIGURATION_REQUIRED') return 'production-configuration'
  if (message === 'PUBLIC_WORKER_PRODUCTION_HOST_FORBIDDEN') return 'production-host-forbidden'
  if (message.startsWith('PUBLIC_WORKER_PRIVILEGED_BINDING_FORBIDDEN:')) return 'privileged-binding-forbidden'
  if (message.startsWith('PUBLIC_WORKER_PREVIEW_')) return 'preview-policy'
  return 'unclassified'
}

export function publicRuntimeRejectionDiagnostics(
  request: Request,
  environment: PublicWorkerEnvironment,
  error: unknown,
) {
  const host = new URL(request.url).hostname.toLowerCase()
  const isAllowedHost = host === 'www.dongphugia.vn'
    || host === 'dongphugia.vn'
    || host === 'dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev'
    || host === 'localhost'
    || host === '127.0.0.1'
  return {
    reason: publicRuntimeRejectionReason(error),
    appEnvProduction: environment.APP_ENV === 'production',
    publicBuildTarget: environment.APP_BUILD_TARGET === 'public',
    canonicalAppOrigin: environment.APP_ORIGIN === 'https://www.dongphugia.vn',
    previewNoindexDisabled: environment.PREVIEW_NOINDEX !== 'true',
    requestProtocolAllowed: ['https:', 'http:'].includes(new URL(request.url).protocol),
    requestHostClass: isAllowedHost ? 'allowed' : host.endsWith('.workers.dev') ? 'workers-dev' : 'other',
    privilegedBindingPresent: Object.keys(environment).some((name) => PRIVILEGED_RUNTIME_BINDING_PATTERN.test(name)),
  }
}

export function assertPublicRuntime(request: Request, environment: PublicWorkerEnvironment) {
  if (environment.APP_ENV === 'preview' || environment.APP_ENV === 'staging') {
    assertPreviewRuntime(request, environment)
    return
  }
  const url = new URL(request.url)
  if (environment.APP_ENV !== 'production' || environment.APP_BUILD_TARGET !== 'public'
    || environment.APP_ORIGIN !== 'https://www.dongphugia.vn'
    || environment.PREVIEW_NOINDEX === 'true'
    || !['https:', 'http:'].includes(url.protocol)) {
    throw new Error('PUBLIC_WORKER_PRODUCTION_CONFIGURATION_REQUIRED')
  }
  if (url.hostname !== 'www.dongphugia.vn' && url.hostname !== 'dongphugia.vn'
    && url.hostname !== 'dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev'
    && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('PUBLIC_WORKER_PRODUCTION_HOST_FORBIDDEN')
  }
  for (const name of Object.keys(environment)) {
    if (PRIVILEGED_RUNTIME_BINDING_PATTERN.test(name)) {
      throw new Error(`PUBLIC_WORKER_PRIVILEGED_BINDING_FORBIDDEN:${name}`)
    }
  }
}

export function robotsHeader(request: Request, environment: PublicWorkerEnvironment) {
  return environment.APP_ENV === 'preview' || environment.APP_ENV === 'staging'
    || new URL(request.url).hostname.endsWith('.workers.dev')
    ? PUBLIC_PREVIEW_ROBOTS_HEADER : null
}

export function assertPreviewRuntime(request: Request, environment: PublicWorkerEnvironment) {
  const requestUrl = new URL(request.url)
  const hostname = requestUrl.hostname.toLowerCase()
  if (PRODUCTION_HOSTS.has(hostname) || hostname.endsWith('.dongphugia.vn')) {
    throw new Error('PUBLIC_WORKER_PREVIEW_PRODUCTION_HOST_FORBIDDEN')
  }
  let configuredOrigin: URL
  try {
    configuredOrigin = new URL(environment.APP_ORIGIN)
  } catch {
    throw new Error('PUBLIC_WORKER_PREVIEW_ORIGIN_INVALID')
  }
  if (
    !['preview', 'staging'].includes(environment.APP_ENV) ||
    environment.APP_BUILD_TARGET !== 'public' ||
    environment.PREVIEW_NOINDEX !== 'true'
  ) throw new Error('PUBLIC_WORKER_PREVIEW_CONFIGURATION_REQUIRED')
  // M2 staging was snapshot-only. M3 staging may read ONLY the isolated TEST database: the Public binding and
  // the postgresql source must be declared together with the explicit isolation flag; any other combination
  // (a DB binding or postgresql source without the flag, or the flag without both) stays forbidden.
  if (environment.APP_ENV === 'staging') {
    const databaseRequested = 'PUBLIC_DB' in environment || environment.PUBLIC_CATALOGUE_SOURCE === 'postgresql'
    const isolatedTestDatabase = environment.PREVIEW_TEST_DATABASE_ISOLATED === 'true'
      && 'PUBLIC_DB' in environment && environment.PUBLIC_CATALOGUE_SOURCE === 'postgresql'
    if ((databaseRequested || environment.PREVIEW_TEST_DATABASE_ISOLATED === 'true') && !isolatedTestDatabase) {
      throw new Error('PUBLIC_WORKER_PREVIEW_DATABASE_FORBIDDEN')
    }
  }
  const localPreview = environment.APP_ENV === 'preview'
    && configuredOrigin.protocol === 'http:'
    && ['localhost','127.0.0.1'].includes(configuredOrigin.hostname)
  const stagingOrigin = environment.APP_ENV === 'staging'
    && configuredOrigin.protocol === 'https:'
    && configuredOrigin.origin === FIXED_PREVIEW_ORIGIN
  const localRequest = requestUrl.protocol === 'http:'
    && ['localhost', '127.0.0.1'].includes(requestUrl.hostname)
  const stagingRequest = stagingOrigin && requestUrl.protocol === 'https:' && !requestUrl.port
    && (requestUrl.origin === configuredOrigin.origin || isFixedPreviewDeploymentHost(requestUrl.hostname))
  if (
    !(localPreview || stagingOrigin) ||
    configuredOrigin.username ||
    configuredOrigin.password ||
    configuredOrigin.pathname !== '/' ||
    configuredOrigin.search ||
    configuredOrigin.hash ||
    (localPreview && !localRequest) ||
    (stagingOrigin && !localRequest && !stagingRequest) ||
    configuredOrigin.hostname === 'dongphugia.vn' ||
    configuredOrigin.hostname.endsWith('.dongphugia.vn')
  ) throw new Error('PUBLIC_WORKER_PREVIEW_ORIGIN_INVALID')
  for (const name of Object.keys(environment)) {
    if (name === CA_TEST_READER_BINDING && caTestCatalogueAllowed(environment)
      && requestUrl.pathname === CA_TEST_CATALOGUE_PATH) continue
    if (PRIVILEGED_RUNTIME_BINDING_PATTERN.test(name)) {
      throw new Error(`PUBLIC_WORKER_PRIVILEGED_BINDING_FORBIDDEN:${name}`)
    }
  }
}

export function isAnonymousCacheCandidate(request: Request) {
  const url = new URL(request.url)
  return (
    CACHEABLE_METHODS.has(request.method) &&
    CACHEABLE_PATHS.has(url.pathname) &&
    url.search === '' &&
    !request.headers.has('rsc') &&
    !request.headers.has('next-router-prefetch') &&
    !request.headers.has('next-router-segment-prefetch') &&
    !request.headers.has('next-router-state-tree') &&
    !request.headers.has('authorization') &&
    !request.headers.has('cookie')
  )
}

export function isForbiddenInternalControlRequest(request: Request) {
  const pathname = new URL(request.url).pathname
  const cookie = request.headers.get('cookie') || ''
  return (
    pathname.startsWith('/__vinext/prerender/') ||
    FORBIDDEN_INTERNAL_HEADERS.some((name) => request.headers.has(name)) ||
    /(?:^|;\s*)(?:__prerender_bypass|__next_preview_data)=/i.test(cookie)
  )
}

export type PublicApiRequestDecision = 'not-api' | 'allow' | 'not-found' | 'method-not-allowed'

/** #470 commerce v1: guest cart/order/quote intake exists only where the explicit flag AND the dedicated intake binding are present
 * (Production once the Owner turns it on; the isolated TEST Preview). Everywhere else `/api/commerce/*` is `not-found`. */
export function commerceIntakeAllowed(environment: Record<string, unknown> | undefined) {
  if (environment?.PUBLIC_COMMERCE !== 'on') return false
  if (typeof environment.ORDER_INTAKE_DB !== 'object' || environment.ORDER_INTAKE_DB === null) return false
  return environment.APP_ENV === 'production' || (environment.APP_ENV === 'staging' && environment.PREVIEW_TEST_DATABASE_ISOLATED === 'true')
}

function caTestCatalogueAllowed(environment?: Record<string, unknown>) {
  return environment?.APP_ENV === 'staging' && environment.PREVIEW_TEST_DATABASE_ISOLATED === 'true'
}

export function classifyPublicApiRequest(request: Request, environment?: Record<string, unknown>): PublicApiRequestDecision {
  const { pathname } = new URL(request.url)
  if (!pathname.startsWith('/api/')) return 'not-api'

  if (pathname === CA_TEST_CATALOGUE_PATH && PUBLIC_ROUTE_OWNERSHIP.some(route =>
    route.path === pathname && route.owner === 'public' && route.purpose === 'catalogue-test-option-readonly')) {
    if (!caTestCatalogueAllowed(environment)) return 'not-found'
    return CACHEABLE_METHODS.has(request.method) ? 'allow' : 'method-not-allowed'
  }

  const commerce = pathname.match(/^\/api\/commerce\/(cart|orders|quotes)$/)
  if (commerce || pathname === '/api/orders' || pathname.startsWith('/api/commerce')) {
    const purpose = commerce ? ({ cart: 'commerce-cart-check', orders: 'commerce-order-intake', quotes: 'commerce-quote-intake' } as const)[commerce[1] as 'cart' | 'orders' | 'quotes'] : null
    const owned = purpose !== null && PUBLIC_ROUTE_OWNERSHIP.some((route) => route.owner === 'public' && route.path === pathname && route.purpose === purpose)
    if (!owned || !commerceIntakeAllowed(environment)) return 'not-found'
    return request.method === 'POST' ? 'allow' : 'method-not-allowed'
  }

  const ownsHealth = PUBLIC_ROUTE_OWNERSHIP.some((route) =>
    route.owner === 'public' && route.path === '/api/health' && route.purpose === 'runtime-probe',
  ) && pathname === '/api/health'
  const ownsSearch = PUBLIC_ROUTE_OWNERSHIP.some((route) =>
    route.owner === 'public' && route.path === '/api/search' && route.purpose === 'catalogue-search-snapshot-readonly',
  ) && pathname === '/api/search'
  const ownsListingShardRoute = PUBLIC_ROUTE_OWNERSHIP.some((route) =>
    route.owner === 'public'
      && route.path === '/api/catalogue/listings/[categorySlug]/[listingSlug]'
      && route.purpose === 'catalogue-listing-snapshot-readonly',
  ) && /^\/api\/catalogue\/listings\/([^/]+)\/([^/]+)$/.test(pathname)

  const listingMatch = pathname.match(/^\/api\/catalogue\/listings\/([^/]+)\/([^/]+)$/)
  const validListingRoute = ownsListingShardRoute
    && listingMatch !== null
    && LISTING_API_FAMILIES.has(listingMatch[1])
    && LISTING_API_SLUG.test(listingMatch[2])
  if (!ownsHealth && !ownsSearch && !validListingRoute) return 'not-found'
  if (request.method !== 'GET' && request.method !== 'HEAD') return 'method-not-allowed'
  return 'allow'
}

export function createCacheKey(request: Request, sourceCommit: string, catalogueCheckpoint: string | null = null) {
  if (!/^[0-9a-f]{40}$/.test(sourceCommit)) throw new Error('PUBLIC_WORKER_CACHE_SOURCE_INVALID')
  const url = new URL(request.url)
  url.search = ''
  url.hash = ''
  url.searchParams.set('__dpg_source', sourceCommit)
  if (catalogueCheckpoint) {
    if (!/^[0-9a-f]{40}$/.test(catalogueCheckpoint)) throw new Error('PUBLIC_CATALOGUE_CHECKPOINT_INVALID')
    url.searchParams.set('__dpg_catalogue', catalogueCheckpoint)
  }
  return new Request(url.toString(), { method: 'GET' })
}

export function withHeaders(response: Response, headers: Record<string, string>, remove: readonly string[] = []) {
  const nextHeaders = new Headers(response.headers)
  for (const [name, value] of Object.entries(headers)) nextHeaders.set(name, value)
  for (const name of remove) nextHeaders.delete(name)
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: nextHeaders,
  })
}

export function isCacheableResponse(response: Response) {
  return (
    response.status === 200 &&
    response.headers.get('content-type')?.includes('text/html') === true &&
    !response.headers.has('set-cookie')
  )
}
