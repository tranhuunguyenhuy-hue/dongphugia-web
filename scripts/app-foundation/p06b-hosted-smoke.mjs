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
    for (const width of [390, 1440]) {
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
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
          await page.screenshot({ path: join(output, `p06b-${name}-${width}.png`), timeout: 10000 })
          checks.push({ name, width, status: 'PASS' })
        }
        await open('/danh-muc?type=T01&facet.rough_in_mm=305')
        await page.locator('.ca-card').first().waitFor()
        assert.ok(await page.getByRole('checkbox', { name: '305 mm', exact: true }).isChecked())
        await capture('listing')

        await open('/danh-muc?brand=TOTO&code=TLG03308BB%23MBL')
        await page.getByRole('heading', { level: 1 }).waitFor()
        assert.ok(await page.getByText('TOTO · TLG03308BB#MBL', { exact: true }).isVisible())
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
