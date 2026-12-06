import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const origin = 'http://127.0.0.1:' + (process.env.P05_PORT ?? 4173)
const browser = await chromium.launch({ executablePath: process.env.P05_CHROMIUM })
const page = await browser.newPage()
const errors = []
page.on('pageerror', error => errors.push(error.message))
await page.route('**/*', request => request.request().url().startsWith(origin + '/') ? request.continue() : request.abort())
const open = (pattern, params = '') => page.goto(origin + '/patterns/' + pattern + '/index.html' + params)
const check = async (locator, pattern) => {
  await locator.waitFor()
  assert.match(await locator.innerText(), pattern)
}
try {
  await open('home')
  await page.locator('#hp-products [data-pl-detail]').first().click()
  await page.waitForURL('**/product-detail/index.html?*')
  await check(page.locator('#pdp-title'), /Vòi lavabo/)
  await open('unified-listing-uh02-r02', '?gn=T04.01')
  await check(page.locator('#pl-count'), /5 sản phẩm · Trang 1/)
  await page.getByRole('button', { name: 'Trang sau' }).click()
  await check(page.locator('#pl-count'), /5 sản phẩm · Trang 2/)
  assert.equal(await page.locator('#pl-grid .pl-card').count(), 2)
  for (const [sku, outcome] of [
    ['M2-TAP#A', /Cấu hình mẫu A/], ['TLG03308BB', /Chưa xác minh.*TLG03308BB/],
    ['TLG01309BB#BBR', /Ảnh tham chiếu chung/],
  ]) {
    await open('product-detail', '?sku=' + encodeURIComponent(sku))
    await check(page.locator('#p05-option-note'), outcome)
  }
  await open('product-detail', '?sku=M2-TAP%23A')
  await page.getByRole('link', { name: 'Cấu hình mẫu B' }).click()
  await check(page.locator('#p05-option-note'), /Cấu hình mẫu B/)
  await check(page.locator('#pdp-price'), /3\.700\.000/)
  for (const [code, message] of [['M2-AMBIGUOUS', /Mã trùng/], ['CS767CRW25#XW', /SKU không khả dụng/], ['M2-MISSING', /SKU không khả dụng/]]) {
    await open('product-detail', '?sku=' + encodeURIComponent(code))
    await check(page.getByText(message), message)
    assert.equal(await page.locator('#pdp').isVisible(), false)
  }
  await open('product-detail', '?sku=M2-RFQ')
  assert.equal(await page.locator('#pdp-actions [data-pdp-action="cart"]').count(), 0)
  assert.equal(await page.locator('#pdp-actions [data-pdp-action="quote"]').count(), 1)
  for (const pattern of ['brand', 'articles']) {
    assert.equal((await open(pattern)).status(), 200)
    await check(page.getByText(/Mô phỏng M2 · Giá/), /SKU mẫu M2/)
  }
  assert.deepEqual(errors, [])
  console.log('PASS M2.1 Home → PDP, Listing counts/pages, same-SKU price, generic/unknown/held/ambiguous, Brand/Articles')
} finally {
  await browser.close()
}
