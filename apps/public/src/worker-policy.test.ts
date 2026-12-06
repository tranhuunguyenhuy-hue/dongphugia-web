import { describe, expect, it } from 'vitest'

import {
  assertPreviewRuntime,
  assertPublicRuntime,
  classifyPublicApiRequest,
  createCacheKey,
  isAnonymousCacheCandidate,
  isCacheableResponse,
  isForbiddenInternalControlRequest,
  isMalformedCataloguePagePath,
  publicRuntimeRejectionDiagnostics,
  publicRuntimeRejectionReason,
  PUBLIC_EDGE_CACHE_CONTROL,
  PUBLIC_PREVIEW_ROBOTS_HEADER,
  robotsHeader,
} from './worker-policy'

const sourceCommit = '8b96aecb8c34cc46079f292369aa961d9e5c2020'
const previewEnvironment = {
  APP_ENV: 'preview',
  APP_BUILD_TARGET: 'public',
  APP_ORIGIN: 'http://127.0.0.1:8787',
  PREVIEW_NOINDEX: 'true',
}

describe('Public Worker fail-closed policy', () => {
  it('requires the exact Preview robots response header contract', () => {
    expect(PUBLIC_PREVIEW_ROBOTS_HEADER).toBe('noindex, nofollow')
  })

  it('rejects Production hosts and invalid Preview posture', () => {
    expect(() => assertPreviewRuntime(new Request('https://www.dongphugia.vn/'), previewEnvironment)).toThrow('PUBLIC_WORKER_PREVIEW_PRODUCTION_HOST_FORBIDDEN')
    expect(() => assertPreviewRuntime(new Request('http://127.0.0.1/'), { ...previewEnvironment, PREVIEW_NOINDEX: 'false' })).toThrow('PUBLIC_WORKER_PREVIEW_CONFIGURATION_REQUIRED')
    expect(() => assertPreviewRuntime(new Request('http://127.0.0.1/'), { ...previewEnvironment, APP_ORIGIN: 'https://admin.dongphugia.vn' })).toThrow('PUBLIC_WORKER_PREVIEW_ORIGIN_INVALID')
    expect(() => assertPreviewRuntime(new Request('http://127.0.0.1/'), { ...previewEnvironment, SUPABASE_SERVICE_ROLE_KEY: 'synthetic' })).toThrow('PUBLIC_WORKER_PRIVILEGED_BINDING_FORBIDDEN')
    expect(() => assertPreviewRuntime(new Request('https://preview.invalid/'), previewEnvironment)).toThrow('PUBLIC_WORKER_PREVIEW_ORIGIN_INVALID')
  })

  it('applies the noindex posture and Production-host protection to Staging', () => {
    const staging = { ...previewEnvironment, APP_ENV: 'staging', APP_ORIGIN: 'https://staging-dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev' }
    expect(() => assertPreviewRuntime(new Request(`${staging.APP_ORIGIN}/`), staging)).not.toThrow()
    expect(robotsHeader(new Request(`${staging.APP_ORIGIN}/`), staging)).toBe('noindex, nofollow')
    expect(() => assertPreviewRuntime(new Request('https://9387e76d-dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev/'), staging)).not.toThrow()
    expect(() => assertPreviewRuntime(new Request('https://feature-dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev/'), staging)).toThrow('PUBLIC_WORKER_PREVIEW_ORIGIN_INVALID')
    expect(() => assertPreviewRuntime(new Request(`${staging.APP_ORIGIN}/`), { ...staging, PUBLIC_DB: {} }))
      .toThrow('PUBLIC_WORKER_PREVIEW_DATABASE_FORBIDDEN')
    expect(() => assertPreviewRuntime(new Request(`${staging.APP_ORIGIN}/`), { ...staging, PUBLIC_CATALOGUE_SOURCE: 'postgresql' }))
      .toThrow('PUBLIC_WORKER_PREVIEW_DATABASE_FORBIDDEN')
    expect(() => assertPreviewRuntime(new Request(`${staging.APP_ORIGIN}/`), { ...staging, PREVIEW_TEST_DATABASE_ISOLATED: 'true' }))
      .toThrow('PUBLIC_WORKER_PREVIEW_DATABASE_FORBIDDEN')
    expect(() => assertPreviewRuntime(new Request(`${staging.APP_ORIGIN}/`), { ...staging, PREVIEW_TEST_DATABASE_ISOLATED: 'true', PUBLIC_DB: {} }))
      .toThrow('PUBLIC_WORKER_PREVIEW_DATABASE_FORBIDDEN')
    // M3: the isolated TEST database is allowed only with binding + postgresql source + explicit flag together.
    expect(() => assertPreviewRuntime(new Request(`${staging.APP_ORIGIN}/`), {
      ...staging, PREVIEW_TEST_DATABASE_ISOLATED: 'true', PUBLIC_DB: {}, PUBLIC_CATALOGUE_SOURCE: 'postgresql',
    })).not.toThrow()
    // The flag never relaxes Production-host protection or privileged binding rejection.
    expect(() => assertPreviewRuntime(new Request('https://www.dongphugia.vn/'), {
      ...staging, PREVIEW_TEST_DATABASE_ISOLATED: 'true', PUBLIC_DB: {}, PUBLIC_CATALOGUE_SOURCE: 'postgresql',
    })).toThrow('PUBLIC_WORKER_PREVIEW_PRODUCTION_HOST_FORBIDDEN')
    expect(() => assertPreviewRuntime(new Request('https://dpg-staging.tranhuunguyenhuy.workers.dev/'), staging))
      .toThrow('PUBLIC_WORKER_PREVIEW_ORIGIN_INVALID')
    expect(() => assertPreviewRuntime(new Request('https://www.dongphugia.vn/'), staging))
      .toThrow('PUBLIC_WORKER_PREVIEW_PRODUCTION_HOST_FORBIDDEN')
    expect(() => assertPreviewRuntime(new Request('https://other.example/'), staging))
      .toThrow('PUBLIC_WORKER_PREVIEW_ORIGIN_INVALID')
  })

  it('only permits the CA reader binding on the isolated Staging option route', () => {
    const route = new Request('http://127.0.0.1/api/catalogue/options?code=EXAMPLE%23A')
    const staging = {
      ...previewEnvironment, APP_ENV: 'staging',
      APP_ORIGIN: 'https://staging-dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev',
      PREVIEW_TEST_DATABASE_ISOLATED: 'true', PUBLIC_CATALOGUE_SOURCE: 'postgresql', PUBLIC_DB: {},
      CA_TEST_READ_DATABASE_URL: 'synthetic',
    }
    expect(() => assertPreviewRuntime(route, staging)).not.toThrow()
    expect(() => assertPreviewRuntime(new Request('http://127.0.0.1/api/health'), staging)).toThrow('PUBLIC_WORKER_PRIVILEGED_BINDING_FORBIDDEN')
    expect(classifyPublicApiRequest(route, staging)).toBe('allow')
    expect(classifyPublicApiRequest(route, { APP_ENV: 'production', PREVIEW_TEST_DATABASE_ISOLATED: 'true' })).toBe('not-found')
    expect(classifyPublicApiRequest(route, { APP_ENV: 'staging' })).toBe('not-found')
    expect(classifyPublicApiRequest(new Request(route, { method: 'POST' }), staging)).toBe('method-not-allowed')
  })

  it('requires a distinct public Production runtime and indexes only the canonical host', () => {
    const production = { APP_ENV: 'production', APP_BUILD_TARGET: 'public', APP_ORIGIN: 'https://www.dongphugia.vn', PREVIEW_NOINDEX: '' }
    const canonical = new Request('https://www.dongphugia.vn/thiet-bi-bep')
    expect(() => assertPublicRuntime(canonical, production)).not.toThrow()
    expect(robotsHeader(canonical, production)).toBeNull()
    expect(robotsHeader(new Request('https://dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev/'), production)).toBe('noindex, nofollow')
    expect(() => assertPublicRuntime(canonical, { ...production, PREVIEW_NOINDEX: 'true' })).toThrow('PUBLIC_WORKER_PRODUCTION_CONFIGURATION_REQUIRED')
    expect(() => assertPublicRuntime(new Request('https://private.dongphugia.vn/'), production)).toThrow('PUBLIC_WORKER_PRODUCTION_HOST_FORBIDDEN')
    expect(() => assertPublicRuntime(canonical, { ...production, SUPABASE_SERVICE_ROLE_KEY: 'synthetic' })).toThrow('PUBLIC_WORKER_PRIVILEGED_BINDING_FORBIDDEN')
  })

  it('classifies remote preflight origins safely while keeping Production host checks strict', () => {
    const production = {
      APP_ENV: 'production',
      APP_BUILD_TARGET: 'public',
      APP_ORIGIN: 'https://www.dongphugia.vn',
      PREVIEW_NOINDEX: '',
    }
    const canonical = new Request('https://www.dongphugia.vn/api/health')
    const remoteSmoke = new Request('https://dpg-v1-public-smoke-43562516411.preview.workers.dev/api/health')

    expect(() => assertPublicRuntime(canonical, production)).not.toThrow()
    expect(() => assertPublicRuntime(remoteSmoke, production)).toThrow('PUBLIC_WORKER_PRODUCTION_HOST_FORBIDDEN')
    expect(publicRuntimeRejectionReason(new Error('PUBLIC_WORKER_PRODUCTION_HOST_FORBIDDEN')))
      .toBe('production-host-forbidden')
    expect(publicRuntimeRejectionReason(new Error('PUBLIC_WORKER_PRIVILEGED_BINDING_FORBIDDEN:SUPABASE_SERVICE_ROLE_KEY')))
      .toBe('privileged-binding-forbidden')
    expect(publicRuntimeRejectionReason(new Error('untrusted error carrying secret-looking data')))
      .toBe('unclassified')
    expect(publicRuntimeRejectionDiagnostics(remoteSmoke, production, new Error('PUBLIC_WORKER_PRODUCTION_HOST_FORBIDDEN')))
      .toEqual({
        reason: 'production-host-forbidden',
        appEnvProduction: true,
        publicBuildTarget: true,
        canonicalAppOrigin: true,
        previewNoindexDisabled: true,
        requestProtocolAllowed: true,
        requestHostClass: 'workers-dev',
        privilegedBindingPresent: false,
      })
  })

  it('caches only anonymous root responses and keys by host, path, and source SHA', () => {
    expect(isAnonymousCacheCandidate(new Request('https://preview.invalid/'))).toBe(true)
    expect(isAnonymousCacheCandidate(new Request('https://preview.invalid/', { headers: { cookie: 'staff=synthetic' } }))).toBe(false)
    expect(isAnonymousCacheCandidate(new Request('https://preview.invalid/?q=synthetic'))).toBe(false)
    expect(isAnonymousCacheCandidate(new Request('https://preview.invalid/api/health'))).toBe(false)
    const key = new URL(createCacheKey(new Request('https://preview.invalid/'), sourceCommit).url)
    expect(key.hostname).toBe('preview.invalid')
    expect(key.pathname).toBe('/')
    expect(key.searchParams.get('__dpg_source')).toBe(sourceCommit)
    expect(PUBLIC_EDGE_CACHE_CONTROL).toBe('public, max-age=300, must-revalidate')
  })

  it('bypasses the document cache for Flight and router prefetch requests without a query string', () => {
    for (const name of ['RSC', 'Next-Router-Prefetch', 'Next-Router-Segment-Prefetch', 'Next-Router-State-Tree']) {
      expect(isAnonymousCacheCandidate(new Request('https://www.dongphugia.vn/', {
        headers: { [name]: '1' },
      }))).toBe(false)
    }
  })

  it('will not cache responses with cookies or non-HTML payloads', () => {
    expect(isCacheableResponse(new Response('<html/>', { headers: { 'content-type': 'text/html' } }))).toBe(true)
    expect(isCacheableResponse(new Response('<html/>', { headers: { 'content-type': 'text/html', 'set-cookie': 'staff=synthetic' } }))).toBe(false)
    expect(isCacheableResponse(Response.json({ ok: true }))).toBe(false)
  })

  it('blocks externally supplied vinext prerender and revalidation controls', () => {
    expect(isForbiddenInternalControlRequest(new Request('https://preview.invalid/__vinext/prerender/page'))).toBe(true)
    expect(isForbiddenInternalControlRequest(new Request('https://preview.invalid/', { headers: { 'x-prerender-revalidate': 'synthetic' } }))).toBe(true)
    expect(isForbiddenInternalControlRequest(new Request('https://preview.invalid/', { headers: { cookie: '__prerender_bypass=synthetic' } }))).toBe(true)
    expect(isForbiddenInternalControlRequest(new Request('https://preview.invalid/'))).toBe(false)
  })

  it('rejects malformed trailing-dot catalogue routes before rendering without blocking valid pages or assets', () => {
    for (const path of [
      '/thiet-bi-ve-sinh/bon-cau.',
      '/thiet-bi-ve-sinh/bon-cau./sku-example',
      '/thiet-bi-ve-sinh/bon-cau/sku-example.',
      '/gach-op-lat/gach-van-da.',
      '/thiet-bi-bep/voi-rua-chen.',
      '/vat-lieu-nuoc/phu-kien.',
    ]) {
      expect(isMalformedCataloguePagePath(new Request('https://www.dongphugia.vn' + path))).toBe(true)
    }
    for (const path of [
      '/',
      '/thiet-bi-ve-sinh',
      '/thiet-bi-ve-sinh/bon-cau',
      '/thiet-bi-ve-sinh/bon-cau/sku-example',
      '/blog/huong-dan-chon',
      '/images/Logo.png',
      '/_next/static/chunks/app.js',
      '/api/catalogue/listings/thiet-bi-ve-sinh/bon-cau.',
    ]) {
      expect(isMalformedCataloguePagePath(new Request('https://www.dongphugia.vn' + path))).toBe(false)
    }
  })

  it('allows only owned public GET/HEAD APIs and blocks arbitrary or mutating routes', () => {
    expect(classifyPublicApiRequest(new Request('https://preview.invalid/api/health'))).toBe('allow')
    expect(classifyPublicApiRequest(new Request('https://preview.invalid/api/catalogue/listings/thiet-bi-bep/voi-rua-chen'))).toBe('allow')
    expect(classifyPublicApiRequest(new Request('https://preview.invalid/api/catalogue/listings/gach-op-lat/gach-van-da-marble', { method: 'HEAD' }))).toBe('allow')
    expect(classifyPublicApiRequest(new Request('https://preview.invalid/api/catalogue/listings/not-a-family/voi-rua-chen'))).toBe('not-found')
    expect(classifyPublicApiRequest(new Request('https://preview.invalid/api/catalogue/listings/thiet-bi-bep/%2fprivate'))).toBe('not-found')
    expect(classifyPublicApiRequest(new Request('https://preview.invalid/api/catalogue/listings/thiet-bi-bep/voi-rua-chen', { method: 'POST' }))).toBe('method-not-allowed')
    expect(classifyPublicApiRequest(new Request('https://preview.invalid/api/catalogue/listings/thiet-bi-bep/voi-rua-chen', { method: 'DELETE' }))).toBe('method-not-allowed')
    expect(classifyPublicApiRequest(new Request('https://preview.invalid/api/admin/export'))).toBe('not-found')
    // #470: guest commerce intake is closed everywhere except where PUBLIC_COMMERCE=on AND the dedicated intake binding exist (Production or the isolated TEST Preview).
    const binding = { connectionString: 'postgres://x' }
    const testPreview = { APP_ENV: 'staging', PREVIEW_TEST_DATABASE_ISOLATED: 'true', PUBLIC_COMMERCE: 'on', ORDER_INTAKE_DB: binding }
    const production = { APP_ENV: 'production', PUBLIC_COMMERCE: 'on', ORDER_INTAKE_DB: binding }
    const post = (path = 'orders') => new Request(`https://preview.invalid/api/commerce/${path}`, { method: 'POST' })
    for (const env of [testPreview, production]) for (const path of ['cart', 'orders', 'quotes']) expect(classifyPublicApiRequest(post(path), env), `${env.APP_ENV} ${path}`).toBe('allow')
    expect(classifyPublicApiRequest(new Request('https://preview.invalid/api/commerce/orders'), production)).toBe('method-not-allowed')
    expect(classifyPublicApiRequest(new Request('https://preview.invalid/api/commerce/orders', { method: 'PUT' }), production)).toBe('method-not-allowed')
    for (const path of ['orders/1', 'orders/', 'admin', 'cart/x', '']) expect(classifyPublicApiRequest(post(path), production), path).toBe('not-found')
    expect(classifyPublicApiRequest(new Request('https://preview.invalid/api/orders', { method: 'POST' }), production), 'the legacy /api/orders route stays closed').toBe('not-found')
    for (const closed of [
      undefined, {}, { ...production, PUBLIC_COMMERCE: undefined }, { ...production, PUBLIC_COMMERCE: 'off' }, { APP_ENV: 'production', ORDER_INTAKE_DB: binding }, { ...production, ORDER_INTAKE_DB: undefined }, { ...production, ORDER_INTAKE_DB: null },
      { ...testPreview, PREVIEW_TEST_DATABASE_ISOLATED: 'false' }, { ...testPreview, PREVIEW_TEST_DATABASE_ISOLATED: undefined }, { ...testPreview, APP_ENV: 'preview' },
    ]) expect(classifyPublicApiRequest(post(), closed), JSON.stringify(closed)).toBe('not-found')
    expect(classifyPublicApiRequest(new Request('https://preview.invalid/thiet-bi-bep/voi-rua-chen'))).toBe('not-api')
  })
})
