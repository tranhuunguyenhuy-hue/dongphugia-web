import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { readTestSample } from '../p05-m2/test-sample.mjs'

const fixture = process.env.P05_FIXTURE_ORIGIN ?? 'http://127.0.0.1:4185'
const snapshot = process.env.P05_SAMPLE_ORIGIN ?? 'http://127.0.0.1:4183'
const { options } = readTestSample(readFileSync(process.env.P05_CA_TEST_SAMPLE, 'utf8'))
const media = new Set(options.map(row => row.media))
const browser = await chromium.launch({ executablePath: process.env.P05_CHROMIUM })
const context = await browser.newContext({ reducedMotion: 'reduce' })
const page = await context.newPage()
page.setDefaultTimeout(6000)
const consoleErrors = []
page.on('pageerror', error => consoleErrors.push(error.message))
const results = []
let failMedia = false
await context.route('**/*', route => {
  const url = route.request().url()
  const local = [fixture, snapshot].some(origin => url.startsWith(origin + '/'))
  return local || (!failMedia && media.has(url)) ? route.continue() : route.abort()
})
const patterns = (origin, path) => origin + '/patterns/' + path
const pdp = sku => patterns(snapshot, 'product-detail/index.html?sku=' + encodeURIComponent(sku))
async function check(id, fn) {
  if (process.env.P05_QA_ONLY && !id.startsWith(process.env.P05_QA_ONLY)) return
  try { results.push({ id, result: 'PASS', evidence: await fn() }) }
  catch (error) { results.push({ id, result: 'FAIL', evidence: error.message.split('\n').slice(0, 5).join(' ') }) }
}
async function open(url, ready) {
  const result = await page.goto(url, { waitUntil: 'domcontentloaded' })
  assert.equal(result.status(), 200)
  await page.locator(ready).first().waitFor()
}
async function widths(url, selector, sizes) {
  const measurements = []
  for (const width of sizes) {
    await page.setViewportSize({ width, height: 840 })
    await open(url, selector)
    await page.evaluate(() => document.fonts.ready)
    const measured = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
    }))
    measurements.push(measured)
  }
  assert.ok(measurements.every(m => m.document <= m.viewport + 1), JSON.stringify(measurements))
  return measurements
}

try {
  await check('Public reflow', async () => ({
    listing: await widths(patterns(snapshot, 'unified-listing-uh02-r02/index.html?gn=T04.01'), '.pl-card', [320, 390, 768]),
    pdp: await widths(pdp('TLG03308BB#MBL'), '#p05-option-note', [320, 390, 768]),
  }))
  await check('Fixture commerce reflow', async () => {
    await open(patterns(fixture, 'product-detail/index.html?sku=M2-TAP%23A'), '#p05-option-note')
    await page.locator('#pdp-actions [data-pdp-action="cart"]').click()
    return {
      cart: await widths(patterns(fixture, 'shopping-cart/index.html'), '.cx-item', [320, 390]),
      tracking: await widths(patterns(fixture, 'order-tracking/index.html'), '.cx-empty', [320, 390]),
      quotation: await widths(patterns(fixture, 'quotation/index.html'), '.cx-empty', [320, 390]),
    }
  })
  await check('Populated commerce panels at 320 CSS px', async () => {
    await page.setViewportSize({ width: 320, height: 840 })
    await open(patterns(fixture, 'product-detail/index.html?sku=M2-TAP%23A'), '#p05-option-note')
    await page.locator('#pdp-actions [data-pdp-action="order"]').click()
    await page.locator('#cx-form').waitFor()
    const measurePanel = async selector => {
      const element = page.locator(selector)
      await element.waitFor()
      const size = await element.evaluate(el => ({ viewport: innerWidth, left: el.getBoundingClientRect().left,
        right: el.getBoundingClientRect().right, scroll: document.documentElement.scrollWidth }))
      assert.ok(size.left >= 0 && size.right <= size.viewport + 1 && size.scroll <= size.viewport + 1, JSON.stringify(size))
      return size
    }
    const checkout = await measurePanel('#cx-form')
    await open(patterns(fixture, 'product-detail/index.html?sku=M2-RFQ'), '#p05-option-note')
    await page.locator('#pdp-actions [data-pdp-action="quote"]').click()
    const rfq = await measurePanel('#cx-form')
    const review = page.locator('.cx-review')
    if (await review.getAttribute('open') === null) await review.locator('summary').click()
    await page.locator('[data-cx="tracking-demo"]').click()
    const tracking = await measurePanel('.cx-state-card')
    return { checkout, rfq, tracking }
  })
  await check('Chromium touch emulation for Mini Cart', async () => {
    const touch = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    try {
      await touch.route('**/*', route => route.request().url().startsWith(fixture + '/') ? route.continue() : route.abort())
      await touch.goto(patterns(fixture, 'shopping-cart/index.html'))
      await touch.locator('#cx-cart-trigger').tap()
      await touch.locator('#cx-mini[open]').waitFor()
      await touch.locator('#cx-mini-close').tap()
      await touch.locator('#cx-mini[open]').waitFor({ state: 'hidden' })
      return 'Chromium synthesized touch tap, 390 CSS px; Mini Cart opens and dismisses.'
    } finally { await touch.close() }
  })
  await check('Admin reflow', () => widths(fixture + '/admin', '.cl06-table', [320, 390, 768]))
  await check('Keyboard search and reduced motion', async () => {
    await page.setViewportSize({ width: 390, height: 840 })
    await open(pdp('TLG03308BB'), '#p05-option-note')
    const trigger = page.locator('#review-header button[data-search]:visible').first()
    await trigger.focus()
    await page.keyboard.press('Enter')
    const input = page.locator('#q')
    await input.waitFor()
    await input.fill('TLG03308BB#MBL')
    await input.press('ArrowDown')
    assert.match(await page.evaluate(() => document.activeElement.dataset.product), /#MBL$/)
    assert.equal(await page.locator('#layer').evaluate(el => getComputedStyle(el).animationName), 'none')
    await page.keyboard.press('Escape')
    assert.equal(await trigger.evaluate(el => el === document.activeElement), true)
    return '390 CSS px · Enter, ArrowDown, Escape restore · reduced-motion animation-name none'
  })
  await check('Admin keyboard dialog', async () => {
    await page.setViewportSize({ width: 768, height: 840 })
    await open(fixture + '/admin', '.cl06-table')
    await page.waitForLoadState('networkidle')
    const opener = page.getByRole('row', { name: /TLG03308BB/ }).getByRole('button', { name: /Xem chi tiết/ })
    await opener.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog')
    await dialog.waitFor()
    await page.keyboard.press('Tab')
    assert.equal(await dialog.evaluate(el => el.contains(document.activeElement)), true)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement.textContent.includes('Xem chi tiết'))
    return 'Enter opens, Tab inside, Escape closes/restores row action'
  })
  await check('Admin modal motion preference', async () => {
    const modal = page.locator('.cl06-modal')
    for (const reducedMotion of ['reduce', 'no-preference']) {
      await page.emulateMedia({ reducedMotion })
      await open(fixture + '/admin', '.cl06-table')
      await page.waitForLoadState('networkidle')
      await page.getByRole('row', { name: /TLG03308BB/ }).getByRole('button', { name: /Xem chi tiết/ }).click()
      const names = await modal.evaluate(async el => {
        const samples = []
        for (let frame = 0; frame < 8; frame++) {
          await new Promise(requestAnimationFrame)
          samples.push(getComputedStyle(el).animationName)
        }
        return samples
      })
      if (reducedMotion === 'reduce') assert.ok(names.every(name => name === 'none'), names.join(', '))
      else assert.ok(names.some(name => /antZoomIn/.test(name)), names.join(', '))
    }
    await page.emulateMedia({ reducedMotion: 'reduce' })
    return 'No zoom animation under reduce; accepted animation remains under no-preference.'
  })
  await check('Public and Admin font delivery', async () => {
    const probe = async (url, families) => {
      const replies = []
      const onResponse = response => {
        if (/\.(ttf|woff2)(\?|$)/.test(response.url())) replies.push(response.status())
      }
      page.on('response', onResponse)
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded' })
        const loaded = await page.evaluate(async names => Promise.all(names.map(async family =>
          (await document.fonts.load('400 16px "' + family + '"', 'Đông Phú Gia')).map(font => font.status))), families)
        assert.ok(loaded.every(statuses => statuses.includes('loaded')), JSON.stringify(loaded))
        assert.ok(replies.some(status => status === 200), JSON.stringify(replies))
        return { families, http: replies }
      } finally { page.off('response', onResponse) }
    }
    return {
      public: await probe(pdp('TLG03308BB#MBL'), ['Gentium Plus', 'Lato']),
      admin: await probe(fixture + '/admin', ['Lato']),
    }
  })
  for (const sku of ['TLG03308BB', 'TLG03308BB#MBL', 'TLG01309BB#BBR']) {
    await check('CDN load ' + sku, async () => {
      const row = options.find(item => item.sku === sku)
      const status = page.waitForResponse(response => response.url() === row.media).then(reply => reply.status()).catch(() => null)
      await open(pdp(sku), '#p05-option-note')
      const loaded = await page.locator('#pdp .p-hero img').evaluate(async image => {
        await image.decode().catch(() => {})
        return image.naturalWidth
      })
      assert.ok(loaded > 0, JSON.stringify({ status: await status, loaded }))
      const http = await status
      assert.equal(http, 200)
      return { status: http, naturalWidth: loaded, source: new URL(row.media).hostname }
    })
  }
  await check('Selected image request fails safely', async () => {
    failMedia = true
    await open(pdp('TLG03308BB#MBL'), '#p05-option-note')
    const hero = page.locator('#pdp .p-hero img')
    await hero.evaluate(image => image.decode().catch(() => {}))
    assert.equal(await hero.evaluate(image => image.naturalWidth), 0)
    assert.match(await page.locator('#pdp-price').innerText(), /12\.559\.200/)
    assert.equal(await page.locator('#pdp-actions button').count(), 0)
    const recovery = await hero.evaluate(image => image.hidden || Boolean(image.alt?.trim()))
    assert.equal(recovery, true)
    return 'Aborted selected CDN request · accessible alt or hidden image · exact price and no transaction action retained'
  })
  await check('CDN recovery after interrupted request', async () => {
    const row = options.find(item => item.sku === 'TLG03308BB#MBL')
    failMedia = true
    await open(pdp(row.sku), '#p05-option-note')
    const hero = page.locator('#pdp .p-hero img')
    await hero.evaluate(image => image.decode().catch(() => {}))
    assert.equal(await hero.evaluate(image => image.naturalWidth), 0)
    failMedia = false
    const response = page.waitForResponse(reply => reply.url() === row.media)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.locator('#p05-option-note').waitFor()
    assert.equal((await response).status(), 200)
    assert.ok(await hero.evaluate(async image => { await image.decode(); return image.naturalWidth > 0 }))
    assert.equal(new URL(page.url()).searchParams.get('sku'), row.sku)
    return 'Aborted CDN media, browser reload restored decoded image holding exact SKU'
  })
  await check('Integrated page errors', () => assert.deepEqual(consoleErrors, []))
  console.log(JSON.stringify({ browser: browser.version(), results }, null, 2))
  if (results.some(row => row.result === 'FAIL')) process.exitCode = 1
} finally {
  await browser.close()
}
