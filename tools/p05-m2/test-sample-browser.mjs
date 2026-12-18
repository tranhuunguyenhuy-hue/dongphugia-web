import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { readTestSample } from './test-sample.mjs'

const json = readFileSync(process.env.P05_CA_TEST_SAMPLE, 'utf8')
const sample = readTestSample(json)
const malformed = change => {
  const input = JSON.parse(json)
  change(input)
  assert.throws(() => readTestSample(JSON.stringify(input)))
}
malformed(input => { input.options[0].voucher = 1 })
malformed(input => { input.options[1] = input.options[0] })
malformed(input => { input.options[0].product = '716' })
malformed(input => { input.heldHits = 1 })
malformed(input => { input.ref = 'wrong-target' })
malformed(input => { input.options[0].aliases = [input.options[1].sku] })

const origin = 'http://127.0.0.1:' + (process.env.P05_PORT ?? 4173)
const browser = await chromium.launch({ executablePath: process.env.P05_CHROMIUM })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', error => errors.push(error.message))
await page.route('**/*', request => request.request().url().startsWith(origin + '/') ? request.continue() : request.abort())
const open = (pattern, params = '') => page.goto(origin + '/patterns/' + pattern + '/index.html' + params)
const listing = () => open('unified-listing-uh02-r02', '?gn=T04.01')
const pdp = () => page.waitForURL('**/product-detail/index.html?*')
const money = amount => amount.toLocaleString('vi-VN')
const checkDetail = async row => {
  await page.locator("#p05-option-note").waitFor()
  const current = new URL(page.url())
  assert.ok(current.searchParams.get('key')?.endsWith('|' + row.sku))
  if (row.sku.includes('#')) assert.ok(current.search.includes('%23'))
  assert.equal(await page.locator('#pdp-crumb').innerText(), row.sku)
  const price = await page.locator('#pdp-price').innerText()
  assert.ok(price.includes(row.price === null ? 'Liên hệ báo giá' : money(row.price)))
  if (row.old) assert.ok(price.includes(money(row.old)))
  const note = await page.locator('#p05-option-note').innerText()
  assert.ok(note.includes(row.finish ?? 'Chưa xác minh nhãn hoàn thiện'))
  if (row.generic) assert.match(note, /Chỉ báo giá.*Ảnh tham chiếu chung/)
  const images = await page.locator('#pdp img').evaluateAll(nodes => nodes.map(node => node.getAttribute('src')))
  assert.ok(images.includes(row.media))
  assert.equal(await page.locator('#pdp-actions button').count(), 0)
}
try {
  await listing()
  const data = await page.evaluate(() => {
    const {status,options,cards,notice} = window.P05Catalogue
    return {status,options,cards:cards.length,notice}
  })
  assert.equal(data.status, 'test-snapshot')
  assert.equal(data.cards, 2)
  assert.ok(data.notice.includes(sample.capturedAt))
  for (const row of sample.options) {
    const served = data.options.find(value => value.sku === row.sku)
    for (const key of Object.keys(row)) assert.deepEqual(served[key], row[key], row.sku + ' ' + key)
  }
  await page.locator('#pl-grid .pl-card').first().waitFor()
  assert.equal(await page.locator('#pl-grid .pl-card').count(), 2)
  assert.match(await page.locator('#pl-count').innerText(), /^2 sản phẩm · Trang 1/)
  assert.ok(await page.getByRole('button', { name: 'Trang sau' }).isDisabled())

  await page.locator('#review-header button[data-search]:visible').first().click()
  await page.locator('#q').fill('TLG03308BB#MBL')
  await page.locator('#q').press('Enter')
  const exactCard = page.locator('#pl-grid .pl-card')
  await exactCard.locator('.pl-code').waitFor()
  assert.equal(await exactCard.count(), 1)
  assert.equal(await exactCard.locator('.pl-code').innerText(), 'TLG03308BB#MBL')
  await exactCard.locator('[data-pl-detail]').first().click()
  await pdp()
  await checkDetail(sample.options.find(row => row.sku === 'TLG03308BB#MBL'))
  await page.locator('#pdp-options a').filter({hasText:'TLG03308BB'}).click()
  await checkDetail(sample.options.find(row => row.sku === 'TLG03308BB'))

  for (const row of sample.options.filter(row => !row.buy)) {
    await listing()
    await page.waitForFunction(() => document.querySelector('#pl-grid')?.getAttribute('aria-busy') === 'false')
    const choice = page.locator('[data-pl-choice="' + row.sku + '"]')
    const card = page.locator('.pl-card').filter({has:choice})
    await choice.click()
    assert.equal(await card.locator('.pl-code').innerText(), row.sku)
    assert.match(await card.innerText(), /Ảnh tham chiếu chung/)
    await card.locator('[data-pl-detail]').first().click()
    await pdp()
    await checkDetail(row)
  }

  for (const sku of ['CS767CRW25#XW', 'L501CW', 'LT533RXW']) {
    await open('product-detail', '?sku=' + encodeURIComponent(sku))
    await page.getByText('SKU không khả dụng trong bộ đối chiếu.').waitFor()
    assert.equal(await page.locator('#pdp').isVisible(), false)
  }
  assert.equal((await page.request.get(origin + '/patterns/checkout/index.html')).status(), 404)
  assert.equal((await page.request.post(origin + '/api/commerce/cart')).status(), 405)
  assert.deepEqual(errors, [])
  console.log('PASS M2.1 MCP snapshot: 2 Cards, 8 exact SKU, 3 held controls, source fields, no transaction actions, 6 invalid inputs')
} finally {
  await browser.close()
}
