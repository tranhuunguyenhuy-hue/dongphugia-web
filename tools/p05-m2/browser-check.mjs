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
 if (!process.argv.includes('commerce')) {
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
 } else {
  await open('product-detail', '?sku=M2-TAP%23A')
  await page.locator('#pdp-actions [data-pdp-action="cart"]').click()
  await page.locator('[name="pdp-installation"][value="install"]').check()
  await page.locator('#pdp-actions [data-pdp-action="cart"]').click()
  await open('product-detail', '?sku=M2-TAP%23B')
  await page.locator('#pdp-actions [data-pdp-action="cart"]').click()
  await open('shopping-cart')
  assert.equal(await page.locator('.cx-item').count(), 3)
  const beforeSelection = await page.evaluate(() => {
    const draft = JSON.parse(sessionStorage.getItem('dpg-p05-m2-commerce-v1'))
    return globalThis.DPGCommerceModel.summarize(draft.lines).voucher
  })
  assert.equal(beforeSelection, 200000)
  await page.locator('.cx-item').filter({hasText:'M2-TAP#B'}).locator('input[type=checkbox]').uncheck()
  await check(page.locator('[data-cart-summary]'), /200\.000/)
  await page.locator('[data-cx="order"]').first().click()
  await page.waitForURL('**/checkout/index.html')
  const form = page.locator('#cx-form')
  await form.locator('[name="name"]').fill('Fixture M2')
  await form.locator('[name="phone"]').fill('0900000000')
  await form.locator('[name="address"]').fill('Địa chỉ mẫu')
  await form.locator('[type="submit"]').click()
  await check(page.locator('.cx-status'), /Chờ xác nhận/)
  const receipt = await page.locator('.cx-state-card').innerText()
  await page.reload()
  assert.equal(await page.locator('.cx-state-card').innerText(), receipt)
  await open('shopping-cart')
  assert.equal(await page.locator('.cx-item').count(), 1)
  await check(page.locator('.cx-item'), /M2-TAP#B/)
  await page.locator('.cx-review summary').click()
  await page.locator('[data-cx="bad-voucher"]').click()
  assert.equal(await page.locator('[data-cx="order"]').first().isDisabled(), true)
  await page.locator('.cx-review summary').click()
  await page.locator('[data-cx="changed"]').click()
  assert.equal(await page.locator('[data-cx="order"]').first().isDisabled(), true)
  await page.locator('.cx-review summary').click()
  await page.locator('[data-cx="unavailable"]').click()
  assert.equal(await page.locator('[data-cx="order"]').first().isDisabled(), true)
  assert.deepEqual(errors, [])
  console.log('PASS M2.2 PDP → Cart → Checkout → stable pending receipt, service split, unselected line, stale/invalid guards')
 }
} finally {
  await browser.close()
}
