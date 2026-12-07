import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { applyM2BrowserAccess, readM2AccessHeaders } from './m2-navigation-context.mjs'
import { FIXED_PREVIEW_ORIGIN } from '../../apps/public/src/config/fixed-preview.mjs'

export async function smokeP06B(sourceSha, tokenFile, output) {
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
        const open = async route => {
          const response = await page.goto(origin + route, { waitUntil: 'domcontentloaded' })
          assert.equal(response?.status(), 200)
          assert.equal(await response.headerValue('x-dpg-source-sha'), sourceSha)
          assert.match(await response.headerValue('x-robots-tag') ?? '', /noindex/i)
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
          assert.equal(runtime.overflow, false)
          assert.ok(runtime.fonts.includes('Lato'))
          assert.ok(runtime.styles.length && runtime.styles.every(path => path?.startsWith('/_design-v1/')))
          await page.screenshot({ path: join(output, `p06b-${name}-${width}.png`), timeout: 10000 })
          checks.push({ name, width, status: 'PASS', runtime })
        }
        // Lazy images are loaded by scrolling each into view; every rendered image must decode (not only exist).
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
            decoded++
          }
          assert.ok(decoded >= minimum, `IMAGES_EXPECTED ${selector} decoded=${decoded}`)
          await page.evaluate(() => scrollTo(0, 0))
          checks.push({ name: 'images-decoded', selector, width, decoded, status: 'PASS' })
        }
        // Design-system presentation of the catalogue cards: no browser-default link styling.
        const cardPresentation = async () => {
          // Approved structure `.pl-cell > article.pl-card`, links without browser-default decoration.
          assert.ok(await page.locator('.pl-cell > article.pl-card').count() > 0)
          const card = await page.locator('article.pl-card a.pl-name').first().evaluate(link => {
            const style = getComputedStyle(link)
            return { decoration: style.textDecorationLine, color: style.color }
          })
          assert.equal(card.decoration, 'none')
          assert.notEqual(card.color, 'rgb(0, 0, 238)')
          checks.push({ name: 'card-presentation', width, status: 'PASS', card })
        }
        // Header group rail runs the approved paged layout (measured slot), not the unstyled fallback.
        const headerRail = async () => {
          const rail = await page.locator('#uh-group-rail').evaluate(element => ({
            visible: element.getBoundingClientRect().width > 0, slot: element.style.getPropertyValue('--uh-slot'),
          }))
          if (rail.visible) assert.match(rail.slot, /^\d+(\.\d+)?%$/)
          checks.push({ name: 'header-rail', width, status: 'PASS', rail })
        }
        // Mobile menu / category dialog interaction from the approved header.
        const categoryMenu = async () => {
          // The header shows the compact menu button or the catalogue button depending on the width.
          let trigger = page.locator('button.menu').first()
          if (!await trigger.isVisible()) trigger = page.locator('button.catalog').first()
          await trigger.click()
          const layer = page.locator('#layer')
          await layer.waitFor({ state: 'visible' })
          assert.equal(await layer.evaluate(dialog => dialog.open), true)
          assert.ok(await layer.getByRole('button').count() >= 10, 'TEN_PRODUCT_GROUPS_EXPECTED')
          await page.keyboard.press('Escape')
          await layer.waitFor({ state: 'hidden' })
          checks.push({ name: 'category-menu', width, status: 'PASS' })
        }
        await open('/danh-muc?type=T01&facet.rough_in_mm=305')
        await page.locator('.pl-card').first().waitFor()
        const filter = page.getByRole('button', { name: 'Bộ lọc', exact: true })
        if (await filter.isVisible()) await filter.click()
        assert.ok(await page.getByRole('checkbox', { name: '305 mm', exact: true }).isChecked())
        if (await page.locator('#ff-dialog').evaluate(dialog => dialog.open)) {
          await capture('listing-filter')
          await page.getByRole('button', { name: 'Đóng bộ lọc' }).click()
        }
        await imagesDecoded('.pl-card img')
        await cardPresentation()
        await categoryMenu()
        await capture('listing')

        await open('/danh-muc?brand=TOTO&code=TLG03308BB%23MBL')
        await page.locator('#pdp-title').waitFor()
        assert.equal(await page.locator('#pdp-sku').textContent(), 'TLG03308BB#MBL')
        assert.equal(await page.locator('#pdp-brand').textContent(), 'TOTO')
        const image = page.locator('#pdp .p-gallery .p-hero img')
        await image.waitFor()
        assert.ok(await image.evaluate(async element => {
          await element.decode()
          return element.naturalWidth > 0
        }))
        await capture('pdp')

        await open('/danh-muc?brand=TOTO&code=CS767CRW25%23XW')
        await page.getByText('Mã sản phẩm không có trong danh mục hiển thị.').waitFor()
        checks.push({ name: 'held-code', width, status: 'PASS' })

        await open('/thuong-hieu?brand=TOTO')
        await page.getByRole('heading', { name: 'TOTO', exact: true }).waitFor()
        assert.equal(await page.getByRole('link', { name: 'Chọn nhóm sản phẩm' }).getAttribute('href'), '/danh-muc?brand=TOTO')
        await capture('brand')

        await open('/blog')
        await page.getByRole('link', { name: /Đọc bài viết/ }).first().waitFor()
        await capture('articles')

        await open('/tim-kiem?q=TOTO')
        await page.locator('.pl-card').first().waitFor()
        await imagesDecoded('.pl-card img')
        await cardPresentation()
        await capture('search')

        await open('/')
        await headerRail()
        await page.locator('#hp-hero').waitFor()
        await page.locator('#hp-feature-title').waitFor()
        await page.locator('#hp-mini-listings').waitFor()
        await page.locator('#hp-products .pl-cell > article.pl-card').first().waitFor()
        await imagesDecoded('#hp-products img')
        await cardPresentation()
        await capture('home')
      } finally {
        await context.close()
      }
    }
  } finally {
    await browser.close()
    await writeFile(join(output, 'p06b-hosted.json'), JSON.stringify({ sourceSha, checks }, null, 2))
  }
  return checks
}
