import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { applyM2BrowserAccess, readM2AccessHeaders } from './m2-navigation-context.mjs'
import { FIXED_PREVIEW_ORIGIN } from '../../apps/public/src/config/fixed-preview.mjs'

// Hosted acceptance of the Clean Public inside the combined fixed Preview (TEST data, behind Access). Replaces the checks written for the
// retired Next Public (`/api/health`, `/api/catalogue/options`, `/_design-v1/`, `/blog`): equivalent coverage on the Clean routes.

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
  const body = await health.json()
  assert.ok(body.ok === true && String(body.sha).startsWith(sourceSha) && body.env === 'staging' && body.source === 'test', 'M3_PREVIEW_HEALTH_BODY_MISMATCH')
  results.push({ check: 'healthz', status: 'PASS' })

  // Exact SKU, price and eligibility from the TEST CA snapshot (same fixtures the retired projection smoke pinned).
  const products = [
    { code: 'AC-514VAN', sku: '1357', price: 3146400, old: 4560000 },
    { code: 'TLG03308BB#MBL', sku: '920', price: 12559200, old: 15699000 },
  ]
  for (const { code, sku, price, old } of products) {
    const response = await accessFetch(`/san-pham/${encodeURIComponent(code)}`, token)
    assert.equal(response.status, 200, 'M3_CA_EXACT_STATUS_MISMATCH'); guard(response, sourceSha, code)
    const { option } = productJson(await response.text())
    assert.ok(option.code === code && option.skuId === sku && option.price === price && option.old === old && option.eligibility === 'buy', 'M3_CA_LIVE_PROJECTION_VALUE_MISMATCH')
    results.push({ check: 'product', code, sku, price, status: 'PASS' })
  }
  const held = await accessFetch(`/san-pham/${encodeURIComponent('CS767CRW25#XW')}`, token)
  assert.equal(held.status, 404, 'M3_CA_HELD_OPTION_EXPOSED'); guard(held, sourceSha, 'held code')
  results.push({ check: 'held code not exposed', status: 'PASS' })

  const browse = await accessFetch('/api/browse?type=T01', token)
  assert.equal(browse.status, 200); guard(browse, sourceSha, 'browse')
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
  assert.ok(xml.includes('/bai-viet') && (xml.match(/\/san-pham\//g) ?? []).length > 1000 && !xml.includes('/thuong-hieu'), 'M3_SITEMAP_CONTENT_MISMATCH')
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

/** Browser smoke at 390/820/1440: layout, fonts, decoded media, approved header/menu, listing, search, PDP, articles, held commerce. */
export async function smokeCleanPublic(sourceSha, tokenFile, output) {
  const origin = FIXED_PREVIEW_ORIGIN
  const headers = readM2AccessHeaders(origin, tokenFile)
  assert.ok(Object.keys(headers).length)
  const browser = await chromium.launch({ headless: true })
  const checks = []
  try {
    for (const width of [390, 820, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' })
      try {
        await applyM2BrowserAccess(context, origin, headers)
        const page = await context.newPage()
        const errors = []
        page.on('pageerror', error => errors.push(String(error).slice(0, 160)))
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
          await page.screenshot({ path: join(output, `clean-${name}-${width}.png`), timeout: 10000 })
          checks.push({ name, width, status: 'PASS' })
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
          checks.push({ name: 'images-decoded', selector, width, decoded, status: 'PASS' })
        }
        const cardPresentation = async () => {
          assert.ok(await page.locator('.pl-cell > article.pl-card').count() > 0)
          const card = await page.locator('article.pl-card a.pl-name').first().evaluate(link => ({ decoration: getComputedStyle(link).textDecorationLine, color: getComputedStyle(link).color }))
          assert.equal(card.decoration, 'none'); assert.notEqual(card.color, 'rgb(0, 0, 238)')
          checks.push({ name: 'card-presentation', width, status: 'PASS' })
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
          checks.push({ name: 'category-menu', width, status: 'PASS' })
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

        await open('/san-pham/AC-514VAN')
        await page.locator('#pdp-title').waitFor()
        assert.equal(await page.locator('#pdp-sku').textContent(), 'AC-514VAN')
        assert.equal(await page.locator('#pdp-brand').textContent(), 'INAX')
        const hero = page.locator('#pdp .p-gallery .p-hero img')
        await hero.waitFor()
        assert.ok(await hero.evaluate(async element => { await element.decode(); return element.naturalWidth > 0 }))
        await capture('pdp')

        await open('/gio-hang')
        assert.ok(await page.locator('a[href^="tel:"]').count() > 0, 'ASSISTED_SALES_CTA_REQUIRED')
        checks.push({ name: 'held-commerce-assisted-cta', width, status: 'PASS' })

        await open('/bai-viet')
        await page.locator('.ar-hero-card').waitFor()
        await page.locator('#ar-grid .ar-card:not([hidden])').first().waitFor()
        await capture('articles')
        await page.locator('#ar-grid .ar-card a').first().click()
        await page.locator('.ar-detail.ad-v1 h1').waitFor()
        assert.equal(await page.locator('h1').count(), 1)
        checks.push({ name: 'article-detail', width, status: 'PASS' })

        assert.deepEqual(errors, [], 'PAGE_ERRORS')
      } finally {
        await context.close()
      }
    }
  } finally {
    await browser.close()
    await writeFile(join(output, 'clean-public-hosted.json'), JSON.stringify({ sourceSha, checks }, null, 2))
  }
  return checks
}
