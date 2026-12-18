import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, webkit } from '@playwright/test'
import { applyM2BrowserAccess, readM2AccessHeaders } from './m2-navigation-context.mjs'
import { FIXED_PREVIEW_ORIGIN, STAGING_WORKER_ORIGIN, isStagingOrigin } from '../../apps/public/src/config/fixed-preview.mjs'

// Hosted acceptance of the Clean Public inside the combined fixed Preview (TEST data, behind Access). Replaces the checks written for the
// retired Next Public (`/api/health`, `/api/catalogue/options`, `/_design-v1/`, `/blog`): equivalent coverage on the Clean routes, in Chromium and WebKit.

const NOINDEX = /noindex/i
const guard = (response, sourceSha, label) => {
  assert.equal(response.headers.get('x-dpg-source-sha'), sourceSha, `${label}: source SHA`)
  assert.match(response.headers.get('x-robots-tag') ?? '', NOINDEX, `${label}: noindex`)
  assert.equal(response.headers.get('set-cookie'), null, `${label}: no cookies`)
}
const productJson = html => {
  const match = /window\.DPGProduct=(\{.*?\})<\/script>/s.exec(html)
  assert.ok(match, 'M3_CLEAN_PRODUCT_DATA_REQUIRED')
  return JSON.parse(match[1]).detail
}

/** HTTP-level smoke (`accessFetch(path, token, init)` is the publisher's Access-authenticated fetch). */
export async function cleanPublicApiSmoke(accessFetch, token, sourceSha) {
  const results = []
  const health = await accessFetch('/healthz', token)
  assert.equal(health.status, 200, 'M3_PREVIEW_HEALTH_REQUIRED'); guard(health, sourceSha, 'healthz')
  assert.equal(health.headers.get('cache-control'), 'no-store', 'M3_HEALTH_CACHE_POLICY_MISMATCH')
  const body = await health.json()
  assert.ok(body.ok === true && String(body.sha).startsWith(sourceSha) && body.env === 'staging' && body.source === 'test', 'M3_PREVIEW_HEALTH_BODY_MISMATCH')
  results.push({ check: 'healthz', status: 'PASS' })

  // Exact CA read contract (public_option projection embedded in the product page): identity, money, price basis and the
  // INDEPENDENT buy / quote / index flags, for a buyable fixture with an adapter rule, an exact-price fixture and a quote-only fixture.
  const CACHE = 'public, max-age=0, must-revalidate'
  const products = [
    { brand: 'INAX', code: 'AC-514VAN', sku: '1357', price: 3146400, list: 4560000, sale: 3146400, basis: 'adapter_rule', buy: true, quote: true, index: true },
    { brand: 'TOTO', code: 'TLG03308BB#MBL', sku: '920', price: 12559200, list: 15699000, sale: 12559200, basis: 'exact', buy: true, quote: true, index: true },
    { brand: 'TOTO', code: 'CS767CRW12XW', sku: '22', price: null, list: null, sale: null, basis: null, buy: false, quote: true, index: true },
  ]
  for (const fixture of products) {
    const response = await accessFetch(`/san-pham/${encodeURIComponent(fixture.code)}`, token)
    assert.equal(response.status, 200, 'M3_CA_EXACT_STATUS_MISMATCH'); guard(response, sourceSha, fixture.code)
    assert.equal(response.headers.get('cache-control'), CACHE, 'M3_CA_CACHE_POLICY_MISMATCH')
    const { projection, option } = productJson(await response.text())
    assert.ok(projection.code === fixture.code && projection.brand === fixture.brand && projection.market === 'VN'
      && projection.skuId === fixture.sku && projection.productId && projection.productId === option.productId
      && option.code === fixture.code && option.skuId === fixture.sku && option.brand === fixture.brand, 'M3_CA_EXACT_IDENTITY_MISMATCH')
    for (const [key, value] of Object.entries({ price: fixture.price, listPrice: fixture.list, salePrice: fixture.sale, priceBasis: fixture.basis, canBuy: fixture.buy, canQuote: fixture.quote, canIndex: fixture.index })) {
      assert.equal(projection[key], value, 'M3_CA_LIVE_PROJECTION_VALUE_MISMATCH')
    }
    assert.ok(['price', 'listPrice', 'salePrice'].every(key => projection[key] === null || (Number.isSafeInteger(projection[key]) && projection[key] > 0)), 'M3_CA_PUBLIC_PRICE_INVALID')
    assert.ok((projection.priceBasis === null || typeof projection.priceBasis === 'string') && ['canBuy', 'canQuote', 'canIndex'].every(key => typeof projection[key] === 'boolean'), 'M3_CA_PUBLIC_ELIGIBILITY_INVALID')
    // Page eligibility is derived from the flags and a price: a quote-only option is never offered for purchase.
    assert.equal(option.eligibility, fixture.buy && fixture.price ? 'buy' : 'detail', 'M3_CA_ELIGIBILITY_MISMATCH')
    assert.equal(option.price, fixture.price)
    results.push({ check: 'product projection', code: fixture.code, sku: fixture.sku, price: fixture.price, basis: fixture.basis, buy: fixture.buy, quote: fixture.quote, status: 'PASS' })
  }
  const held = await accessFetch(`/san-pham/${encodeURIComponent('CS767CRW25#XW')}`, token)
  assert.equal(held.status, 404, 'M3_CA_HELD_OPTION_EXPOSED'); guard(held, sourceSha, 'held code')
  results.push({ check: 'held code not exposed', status: 'PASS' })
  const quoteOnly = await accessFetch('/api/browse?type=T01&eligibility=quote-only', token)
  assert.equal(quoteOnly.status, 200); guard(quoteOnly, sourceSha, 'quote-only browse')
  const quoteList = await quoteOnly.json()
  // Cards group every option of a product, so a quote-only match can sit beside buyable siblings: assert per option. The filter must return
  // quote-only options (no price, never buyable), and across ALL returned options a purchase offer always has a positive integer price.
  const quoteOptions = quoteList.cards.flatMap(card => card.options)
  assert.ok(quoteList.total > 0 && quoteOptions.some(option => option.eligibility === 'detail' && option.price === null), 'M3_CA_QUOTE_ONLY_NOT_RETURNED')
  assert.ok(quoteOptions.every(option => option.eligibility === 'buy' ? Number.isSafeInteger(option.price) && option.price > 0 : option.price === null), 'M3_CA_QUOTE_ONLY_OFFERED_FOR_PURCHASE')
  results.push({ check: 'quote-only options never buyable, purchase offers always priced', total: quoteList.total, status: 'PASS' })

  const browse = await accessFetch('/api/browse?type=T01', token)
  assert.equal(browse.status, 200); guard(browse, sourceSha, 'browse')
  assert.equal(browse.headers.get('cache-control'), 'public, max-age=60', 'M3_CA_CACHE_POLICY_MISMATCH')
  const list = await browse.json()
  assert.ok(Array.isArray(list.cards) && list.cards.length > 0 && list.total > 0, 'M3_CLEAN_BROWSE_EMPTY')
  assert.ok(list.cards.every(card => card.options.every(option => option.price === null || (Number.isSafeInteger(option.price) && option.price > 0))), 'M3_CA_PUBLIC_PRICE_INVALID')
  results.push({ check: 'browse', total: list.total, status: 'PASS' })

  for (const method of ['POST', 'PUT', 'DELETE']) {
    const write = await accessFetch('/api/browse?type=T01', token, { method, headers: { 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(write.status, 405, 'M3_CA_WRITES_MUST_BE_REJECTED'); assert.equal(write.headers.get('allow'), 'GET, HEAD'); guard(write, sourceSha, method)
  }
  for (const path of ['/api/orders', '/api/admin/products', '/.env']) assert.equal((await accessFetch(path, token)).status, 404, 'M3_PRIVATE_PATH_EXPOSED')
  results.push({ check: 'mutations and private paths denied', status: 'PASS' })

  for (const slug of ['chinh-sach-bao-mat', 'dieu-kien-giao-dich', 'dieu-kien-kinh-doanh', 'thong-tin-gia', 'thong-tin-hang-hoa', 'van-chuyen-giao-nhan']) {
    const response = await accessFetch(`/${slug}`, token)
    assert.equal(response.status, 200, `M3_POLICY_PAGE_REQUIRED ${slug}`); guard(response, sourceSha, slug)
  }
  results.push({ check: 'six policy pages', status: 'PASS' })

  const sitemap = await accessFetch('/sitemap.xml', token)
  assert.equal(sitemap.status, 200); guard(sitemap, sourceSha, 'sitemap')
  const xml = await sitemap.text()
  // R04 #781/#783: brand hub and brand x type pages are listed from the catalogue counts (only these forms may carry /thuong-hieu); the Owner-retired page and
  // article never are. No query other than the group listing ?page=N is allowed in the sitemap.
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1])
  assert.ok(xml.includes('/bai-viet') && (xml.match(/\/san-pham\//g) ?? []).length > 1000, 'M3_SITEMAP_CONTENT_MISMATCH')
  assert.ok(locs.filter(l => l.includes('/thuong-hieu')).every(l => /\/thuong-hieu\/(?:TOTO|INAX)(?:\/[a-z0-9-]+)?$/.test(l)), 'M3_SITEMAP_BRAND_PAGES_MALFORMED')
  assert.ok(!xml.includes('/ve-chung-toi') && !xml.includes('xu-huong-gach-op-lat-2026'), 'M3_SITEMAP_RETIRED_CONTENT_LISTED')
  assert.ok(locs.every(l => !/[?#]/.test(l.replace(/\/danh-muc\/T\d{2}\?page=\d+$/, ''))), 'M3_SITEMAP_QUERY_FORM_MISMATCH')
  results.push({ check: 'sitemap', status: 'PASS' })

  const articles = await accessFetch('/bai-viet', token)
  assert.equal(articles.status, 200); guard(articles, sourceSha, 'articles')
  const html = await articles.text()
  assert.ok(html.includes('class="ar-hero-card"') && html.includes('id="ar-grid"'), 'M3_ARTICLES_V1_LISTING_REQUIRED')
  const href = /class="ar-card" data-cat="[^"]*"><a href="(\/bai-viet\/[^"]+)"/.exec(html)?.[1]
  assert.ok(href, 'M3_ARTICLE_LINK_REQUIRED')
  const article = await accessFetch(href, token)
  assert.equal(article.status, 200); guard(article, sourceSha, 'article')
  assert.ok((await article.text()).includes('class="ar-detail ad-v1"'), 'M3_ARTICLES_V1_DETAIL_REQUIRED')
  results.push({ check: 'articles v1.0 listing and detail', status: 'PASS' })

  const moved = await accessFetch('/blog/kien-thuc/toto-cs320drt7-bon-cau-hai-khoi-2026', token)
  assert.equal(moved.status, 301); assert.equal(moved.headers.get('location'), '/bai-viet/kien-thuc/toto-cs320drt7-bon-cau-hai-khoi-2026')
  results.push({ check: 'legacy 301', status: 'PASS' })
  return results
}

// Required navigation coverage per (engine, width). The Chromium pass runs 390/820/1440; the WebKit pass (iOS/iPad engine, kept from the
// earlier public-navigation acceptance) runs 390/820. `publicNavigationEvidence` derives the verdict from the recorded checks only.
export const NAVIGATION_MATRIX = Object.freeze([['chromium', [390, 820, 1440]], ['webkit', [390, 820]]])
export const REQUIRED_NAVIGATION = Object.freeze(['home', 'category-menu', 'listing', 'search', 'header-search', 'pdp', 'pdp-quote-only', 'logo-home',
  'commerce-cart-shell', 'articles', 'article-detail', 'no-page-or-request-errors'])
export function publicNavigationEvidence(checks) {
  const missing = []
  for (const [engine, widths] of NAVIGATION_MATRIX) for (const width of widths) for (const name of REQUIRED_NAVIGATION) {
    if (!checks.some(check => check.engine === engine && check.width === width && check.name === name && check.status === 'PASS')) missing.push(`${engine}/${width}/${name}`)
  }
  return { status: missing.length ? 'FAIL_REVIEW_REQUIRED' : 'PASS', required: REQUIRED_NAVIGATION.length * NAVIGATION_MATRIX.reduce((n, [, widths]) => n + widths.length, 0), missing }
}

/** Browser smoke: layout, fonts, decoded media, approved header/menu/search, listing, search, PDP (buyable + quote-only), held-commerce CTA, articles. */
export async function smokeCleanPublic(sourceSha, tokenFile, output, origin = FIXED_PREVIEW_ORIGIN) {
  assert.ok(isStagingOrigin(origin), 'M3_SMOKE_ORIGIN_NOT_STAGING')
  // The staging-only Worker has no Cloudflare Access: the smoke runs anonymously, exactly like any visitor. The parent's legacy preview still needs the Access token.
  const anonymous = origin === STAGING_WORKER_ORIGIN
  assert.ok(!anonymous || !tokenFile, 'M3_SMOKE_ANONYMOUS_HAS_NO_TOKEN')
  const headers = anonymous ? {} : readM2AccessHeaders(origin, tokenFile)
  assert.ok(anonymous || Object.keys(headers).length)
  const engines = { chromium, webkit }
  const checks = []
  // Five independent (engine, viewport) contexts; bounded concurrency (default 1 = serial: two concurrent header searches intermittently returned 503 from the TEST database, so parallelism is opt-in via M3_SMOKE_CONCURRENCY=2). Each context is
  // isolated and records its own checks and screenshots; the verdict is the aggregate full-matrix check below, so a missing or failed context fails closed.
  const concurrency = Math.min(4, Math.max(1, Math.trunc(Number(process.env.M3_SMOKE_CONCURRENCY ?? 1)) || 1))
  const browsers = new Map()
  const launch = engineName => {
    if (!browsers.has(engineName)) browsers.set(engineName, engines[engineName].launch({ headless: true }))
    return browsers.get(engineName)
  }
  const runContext = async (engineName, width) => {
    const browser = await launch(engineName)
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' })
    let step = 'start'
    try {
      await applyM2BrowserAccess(context, origin, headers)
      const page = await context.newPage()
      const problems = []
      const pass = (name, extra = {}) => { step = name; checks.push({ engine: engineName, width, name, status: 'PASS', ...extra }) }
      page.on('pageerror', error => problems.push('pageerror ' + String(error).slice(0, 120)))
      page.on('requestfailed', request => { if (request.url().startsWith(origin) && !/abort|cancel/i.test(request.failure()?.errorText ?? '')) problems.push('requestfailed ' + new URL(request.url()).pathname + ' ' + String(request.failure()?.errorText ?? '').slice(0, 60)) })
      page.on('response', response => { if (response.url().startsWith(origin) && response.status() >= 400) problems.push(`status ${response.status()} ${new URL(response.url()).pathname}`) })
      const open = async route => {
        const response = await page.goto(origin + route, { waitUntil: 'domcontentloaded' })
        assert.equal(response?.status(), 200, route)
        assert.equal(await response.headerValue('x-dpg-source-sha'), sourceSha)
        assert.match(await response.headerValue('x-robots-tag') ?? '', NOINDEX)
      }
      const capture = async name => {
        const runtime = await page.evaluate(async () => {
          await document.fonts.ready
          return {
            overflow: document.documentElement.scrollWidth > innerWidth + 1,
            fonts: [...document.fonts].filter(face => face.status === 'loaded').map(face => face.family),
            styles: [...document.styleSheets].map(sheet => sheet.href ? new URL(sheet.href).pathname : null),
          }
        })
        assert.equal(runtime.overflow, false, `${name} horizontal overflow`)
        assert.ok(runtime.fonts.includes('Lato'), `${name} Lato`)
        // Only the pinned design files (served by the assets binding); no Next/legacy Public stylesheet.
        assert.ok(runtime.styles.every(path => path === null || path.startsWith('/d/')), `${name} stylesheets ${JSON.stringify(runtime.styles)}`)
        await page.screenshot({ path: join(output, `clean-${engineName}-${name}-${width}.png`), timeout: 10000 })
        pass(name)
      }
      const imagesDecoded = async (selector, minimum = 1) => {
        const handles = await page.locator(selector).elementHandles()
        let decoded = 0
        for (const handle of handles.slice(0, 24)) {
          await handle.scrollIntoViewIfNeeded()
          await handle.evaluate(img => new Promise((resolve, reject) => {
            if (img.complete && img.naturalWidth > 0) return resolve()
            const timer = setTimeout(() => reject(new Error('IMAGE_NOT_DECODED ' + img.currentSrc)), 15000)
            img.addEventListener('load', () => { clearTimeout(timer); resolve() }, { once: true })
            img.addEventListener('error', () => { clearTimeout(timer); reject(new Error('IMAGE_ERROR ' + img.currentSrc)) }, { once: true })
          }))
          decoded += 1
        }
        assert.ok(decoded >= minimum, `IMAGES_EXPECTED ${selector} decoded=${decoded}`)
        await page.evaluate(() => scrollTo(0, 0))
        pass('images-decoded', { selector, decoded })
      }
      const cardPresentation = async () => {
        assert.ok(await page.locator('.pl-cell > article.pl-card').count() > 0)
        const card = await page.locator('article.pl-card .pl-name').first().evaluate(link => ({ decoration: getComputedStyle(link).textDecorationLine, color: getComputedStyle(link).color }))
        assert.equal(card.decoration, 'none'); assert.notEqual(card.color, 'rgb(0, 0, 238)')
        pass('card-presentation')
      }
      const categoryMenu = async () => {
        let trigger = page.locator('button.menu').first()
        if (!await trigger.isVisible()) trigger = page.locator('button.catalog').first()
        await trigger.click()
        const layer = page.locator('#layer')
        await layer.waitFor({ state: 'visible' })
        assert.ok(await layer.getByRole('button').count() >= 10, 'TEN_PRODUCT_GROUPS_EXPECTED')
        await page.keyboard.press('Escape')
        await layer.waitFor({ state: 'hidden' })
        pass('category-menu')
      }

      await open('/')
      await page.locator('#hp-hero').waitFor()
      await imagesDecoded('#hp-products img')
      await cardPresentation()
      await capture('home')

      await open('/danh-muc/T01')
      await page.locator('#pl-grid .pl-card').first().waitFor()
      assert.match(await page.textContent('#pl-count'), /sản phẩm/)
      await imagesDecoded('#pl-grid .pl-card img')
      await cardPresentation()
      await categoryMenu()
      await capture('listing')

      await open('/tim-kiem?q=TOTO')
      await page.locator('.pl-card').first().waitFor()
      await imagesDecoded('.pl-card img')
      await capture('search')

      // Header live search by exact code (the visible trigger differs between mobile and desktop headers).
      await open('/')
      await page.locator('[data-search]:visible').first().click()
      await page.locator('#panel-body input[type=search], dialog input[type=search]').first().fill('AC-514VAN')
      // The local index can show this SKU while the debounced server request is still pending.
      // Check the verified result before navigating away so the smoke exercises the live search.
      await page.locator('dialog #suggest[data-search-state="verified"] .result-row.product[data-product="AC-514VAN"]').first().waitFor({ timeout: 30000 })
      pass('header-search')

      await open('/san-pham/AC-514VAN')
      await page.locator('#pdp-title').waitFor()
      assert.equal(await page.locator('#pdp-sku').textContent(), 'AC-514VAN')
      assert.equal(await page.locator('#pdp-brand').textContent(), 'INAX')
      const hero = page.locator('#pdp .p-gallery .p-hero img')
      await hero.waitFor()
      assert.ok(await hero.evaluate(async element => { await element.decode(); return element.naturalWidth > 0 }))
      await capture('pdp')

      // Quote-only fixture (#703): rendered (200) with the direct quote request when the SKU is quotable, else the assisted-sales CTA; never a purchase control.
      await open('/san-pham/CS767CRW12XW')
      await page.locator('#pdp-title').waitFor()
      assert.equal(await page.locator('#pdp-sku').textContent(), 'CS767CRW12XW')
      await page.locator('#pdp-actions [data-pdp-action], #pdp-actions a[href^="tel:"], #actions [data-pdp-action], #actions a[href^="tel:"]').first().waitFor({ timeout: 30000 })
      assert.ok(await page.locator('[data-pdp-action="quote"], #pdp a[href^="tel:"]').count() > 0, 'QUOTE_ONLY_QUOTE_OR_ASSISTED_CTA_REQUIRED')
      assert.equal(await page.locator('[data-pdp-action="order"], [data-pdp-action="cart"]').count(), 0, 'QUOTE_ONLY_MUST_NOT_OFFER_PURCHASE')
      pass('pdp-quote-only')

      // Brand logo returns to the Home page.
      await page.locator('header a[href="/"]').first().click()
      await page.waitForURL(origin + '/')
      pass('logo-home')

      // Commerce v2 cart shell (#703): the shared runtime replaces the loading note with the cart (an empty cart is a valid state, with a way back to the catalogue).
      await open('/gio-hang')
      await page.locator('#cx-app[data-cx-page="cart"] .cx-wrap').waitFor({ timeout: 30000 })
      assert.ok(await page.locator('#cx-app a[href^="/danh-muc"], #cx-app a[href="/"]').count() > 0, 'CART_SHELL_CATALOGUE_LINK_REQUIRED')
      pass('commerce-cart-shell')

      await open('/bai-viet')
      await page.locator('.ar-hero-card').waitFor()
      await page.locator('#ar-grid .ar-card:not([hidden])').first().waitFor()
      await capture('articles')
      await page.locator('#ar-grid .ar-card a').first().click()
      await page.locator('.ar-detail.ad-v1 h1').waitFor()
      assert.equal(await page.locator('h1').count(), 1)
      pass('article-detail')

      assert.deepEqual(problems, [], 'PAGE_OR_REQUEST_ERRORS')
      pass('no-page-or-request-errors')
    } catch (error) {
      // Sanitised failure record (engine, width, last passed step, first line of the assertion) so a red publish is diagnosable from the evidence.
      checks.push({ engine: engineName, width, name: 'FAILED', status: 'FAIL', lastPassed: step, message: String(error?.message ?? error).split('\n')[0].slice(0, 240) })
      throw error
    } finally {
      await context.close()
    }
  }
  const queue = NAVIGATION_MATRIX.flatMap(([engineName, widths]) => widths.map(width => [engineName, width]))
  const failures = []
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try { await runContext(...next) } catch (error) { failures.push(error) }
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker))
  } finally {
    await Promise.allSettled([...browsers.values()].map(async browser => (await browser).close()))
  }
  const navigation = publicNavigationEvidence(checks)
  await writeFile(join(output, 'clean-public-hosted.json'), JSON.stringify({ sourceSha, concurrency, checks, navigation }, null, 2))
  if (failures.length) throw failures[0]
  assert.equal(navigation.status, 'PASS', `M3_SMOKE_MATRIX_INCOMPLETE ${navigation.missing.join(',')}`)
  return checks
}
