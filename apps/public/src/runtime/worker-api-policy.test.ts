import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    vinextFetch: vi.fn(async () => Response.json({ ok: true })),
    servePrerendered: vi.fn(async () => null),
}))

vi.mock('vinext/server/fetch-handler', () => ({ default: { fetch: mocks.vinextFetch } }))
vi.mock('./prerendered-catalogue', () => ({ servePrerenderedCatalogue: mocks.servePrerendered }))

let worker: typeof import('../../worker')['default']
const environment = {
    APP_ENV: 'preview',
    APP_BUILD_TARGET: 'public',
    APP_ORIGIN: 'http://127.0.0.1:8787',
    PREVIEW_NOINDEX: 'true',
}

beforeAll(async () => {
    vi.stubGlobal('__DPG_BUILD_SOURCE_SHA__', 'a'.repeat(40))
    vi.stubEnv('PUBLIC_CATALOGUE_CHECKPOINT', '')
    worker = (await import('../../worker')).default
})

beforeEach(() => mocks.vinextFetch.mockClear())

describe('public Worker API route ownership', () => {
    it('serves the campaign landing from static assets before the Vinext fallback', async () => {
        const assetFetch = vi.fn(async (request: Request) => {
            expect(new URL(request.url).pathname).toBe('/uudaicuoinam2026/')
            return new Response('<html>campaign</html>', { headers: { 'Content-Type': 'text/html' } })
        })
        const response = await worker.fetch(
            new Request('http://127.0.0.1:8787/uudaicuoinam2026/'),
            { ...environment, ASSETS: { fetch: assetFetch } },
            {} as ExecutionContext,
        )

        expect(response.status).toBe(200)
        expect(response.headers.get('content-type')).toContain('text/html')
        expect(response.headers.get('x-dpg-source-sha')).toBe('a'.repeat(40))
        expect(assetFetch).toHaveBeenCalledTimes(1)
        expect(mocks.vinextFetch).not.toHaveBeenCalled()
    })

    it('routes only the owned listing read endpoint through to the public app', async () => {
        const request = new Request('http://127.0.0.1:8787/api/catalogue/listings/thiet-bi-bep/voi-rua-chen?page=1')
        const response = await worker.fetch(request, environment, {} as ExecutionContext)
        expect(response.status).toBe(200)
        expect(await response.json()).toEqual({ ok: true })
        expect(mocks.vinextFetch).toHaveBeenCalledTimes(1)
        expect(response.headers.get('cache-control')).toBe('private, no-store')
        expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    })

    it('blocks write methods and unowned API paths before the app handler', async () => {
        const write = await worker.fetch(
            new Request('http://127.0.0.1:8787/api/catalogue/listings/thiet-bi-bep/voi-rua-chen', { method: 'POST' }),
            environment,
            {} as ExecutionContext,
        )
        const unknown = await worker.fetch(
            new Request('http://127.0.0.1:8787/api/private/export'),
            environment,
            {} as ExecutionContext,
        )
        expect(write.status).toBe(405)
        expect(write.headers.get('allow')).toBe('GET, HEAD')
        expect(unknown.status).toBe(404)
        expect(mocks.vinextFetch).not.toHaveBeenCalled()
    })

    describe('/api/commerce/* and /api/orders (retired intake, #717 L2) never reach the app', () => {
        const origin = 'https://staging-dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev'
        const stagingTest = {
            APP_ENV: 'staging', APP_BUILD_TARGET: 'public', APP_ORIGIN: origin, PREVIEW_NOINDEX: 'true',
            PUBLIC_CATALOGUE_SOURCE: 'postgresql', PREVIEW_TEST_DATABASE_ISOLATED: 'true', PUBLIC_COMMERCE: 'on',
            PUBLIC_DB: { connectionString: 'postgres://read.invalid' }, ORDER_INTAKE_DB: { connectionString: 'postgres://intake.invalid' },
        }
        it('answers 404 for every method, path and flag/binding state without reaching the app', async () => {
            mocks.vinextFetch.mockClear()
            for (const path of ['commerce/cart', 'commerce/orders', 'commerce/quotes', 'orders']) for (const method of ['POST', 'GET', 'PUT']) {
                const response = await worker.fetch(new Request(`${origin}/api/${path}`, { method, body: method === 'POST' ? '{}' : undefined }), stagingTest as never, {} as ExecutionContext)
                expect(response.status, `${method} ${path}`).toBe(404)
            }
            const local = await worker.fetch(new Request('http://127.0.0.1:8787/api/commerce/orders', { method: 'POST', body: '{}' }), environment as never, {} as ExecutionContext)
            expect(local.status).toBe(404)
            expect(mocks.vinextFetch).not.toHaveBeenCalled()
        })
    })
})
