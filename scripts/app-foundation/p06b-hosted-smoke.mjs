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
        await open('/danh-muc?type=T01&facet.rough_in_mm=305')
        await page.locator('.ca-card').first().waitFor()
        const filter = page.getByRole('button', { name: 'Bộ lọc', exact: true })
        if (await filter.isVisible()) await filter.click()
        assert.ok(await page.getByRole('checkbox', { name: '305 mm', exact: true }).isChecked())
        if (await page.locator('#ff-dialog').evaluate(dialog => dialog.open)) {
          await capture('listing-filter')
          await page.getByRole('button', { name: 'Đóng bộ lọc' }).click()
        }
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
        await page.locator('.ca-card').first().waitFor()
        await capture('search')

        await open('/')
        await page.locator('#hp-hero').waitFor()
        await page.locator('#hp-feature-title').waitFor()
        await page.locator('#hp-mini-listings').waitFor()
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
