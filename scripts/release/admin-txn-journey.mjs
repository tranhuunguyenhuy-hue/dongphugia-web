// #704 closing residual (carried from #703): the REAL staff journey through the signed Admin path on combined Staging — login (app auth) -> gateway -> HMAC envelope -> admin-api -> dpg_txn —
// together with the customer journey it serves. TEST only, synthetic data only. Secrets are read from the environment and never printed; evidence holds only PASS/FAIL and non-personal codes.
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const ORIGIN = 'https://dongphugia-public-staging.tranhuunguyenhuy.workers.dev'
const EXPECT_SHA = process.env.JOURNEY_SOURCE_SHA || ''
const evidenceFile = process.env.JOURNEY_EVIDENCE_FILE || 'admin-txn-journey.json'
const evidenceDir = dirname(evidenceFile)
const scope = process.env.JOURNEY_SCOPE || 'full'
const tag = `${process.env.GITHUB_RUN_ID ?? 'local'}-${process.env.GITHUB_RUN_ATTEMPT ?? '1'}`
const report = { contract: 'dpg:admin-txn-journey:v1', expectedSha: EXPECT_SHA || null, scope, workflowActor: process.env.GITHUB_ACTOR, workflowRunId: process.env.GITHUB_RUN_ID, checks: {}, latencyMs: {}, status: 'FAIL' }
let phase = 'preflight', adminCookie = '', custCookie = ''
const check = (name, ok, detail) => { report.checks[name] = ok ? 'PASS' : 'FAIL'; if (!ok) { report.failedAt = name; if (detail !== undefined) report.failDetail = String(detail).slice(0, 200); throw new Error('CHECK_FAILED') } }
const rnd = () => randomBytes(8).toString('hex')

async function admin(method, path, body, { session = true } = {}) {
  const mutation = method !== 'GET'
  const t0 = Date.now()
  const r = await fetch(ORIGIN + '/admin-next/api' + path, { method, redirect: 'manual', signal: AbortSignal.timeout(25000), headers: { ...(session && adminCookie ? { cookie: adminCookie } : {}), ...(mutation ? { origin: ORIGIN, 'content-type': 'application/json' } : {}) }, ...(mutation ? { body: JSON.stringify(body ?? {}) } : {}) })
  const json = await r.json().catch(() => ({}))
  report.latencyMs[`${method} ${path.replace(/(DH|BG|CR)-[0-9A-F]+/g, '$1')}`] = Date.now() - t0
  return { status: r.status, data: json.data, code: json.error?.code, headers: r.headers }
}
async function cust(method, path, body, key) {
  const t0 = Date.now()
  const r = await fetch(ORIGIN + '/api/v2' + path, { method, redirect: 'manual', signal: AbortSignal.timeout(25000), headers: { ...(custCookie ? { cookie: custCookie } : {}), ...(method === 'POST' ? { origin: ORIGIN, 'content-type': 'application/json' } : {}), ...(key ? { 'Idempotency-Key': key } : {}) }, ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}) })
  const json = await r.json().catch(() => ({}))
  const sc = (r.headers.getSetCookie?.() ?? []).map((x) => x.split(';')[0]).find((x) => x.startsWith('__Host-dpg_sid='))
  if (sc) custCookie = sc
  report.latencyMs[`C ${method} ${path.replace(/(DH|BG|CR)-[0-9A-F]+/g, '$1').replace(/\/versions\/\d+/, '/versions/N')}`] = Date.now() - t0
  return { status: r.status, data: json.data, code: json.error?.code }
}

async function verifyRelease02Delta() {
  phase = 'release02-delta'
  check('fixture_session', (await cust('POST', '/session', {})).status === 200 && !!custCookie)
  const rfq = await cust('POST', '/rfqs', {
    attemptId: `jr-att-${rnd()}`, contact: { name: 'TEST release delta', phone: '09' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') },
    lines: [{ sku: '22', qty: 1 }],
  }, `jr-${rnd()}`)
  const R = rfq.data?.rfq?.code
  check('fixture_rfq', /^BG-[0-9A-F]{10}$/.test(R ?? ''), rfq.code)
  const rfqDetails = await admin('GET', `/rfqs/${R}`)
  const versions = `/txn/rfqs/${R}/versions`
  const quote = { lines: [{ sku: '22', qty: 1, unitVnd: 3500000 }], discountVnd: 0, fees: { state: 'confirmed', vnd: 200000 },
    terms: 'Release 02 delta (synthetic)', expected_version: rfqDetails.data?.version }
  check('quote_requires_expiry', (await admin('POST', versions, quote)).status === 400)
  check('quote_refuses_expired', (await admin('POST', versions, { ...quote, expiresAt: '2000-01-01T00:00:00Z' })).status === 400)
  const issued = await admin('POST', versions, { ...quote, expiresAt: new Date(Date.now() + 86_400_000).toISOString() })
  check('quote_accepts_future_expiry', issued.status === 201, issued.code)
  const placed = await cust('POST', `/rfqs/${R}/versions/${issued.data.version}/accept`, {}, `jr-${rnd()}`)
  const O = placed.data?.order?.code
  check('fixture_order', /^DH-[0-9A-F]{10}$/.test(O ?? ''), placed.code)
  const path = `/txn/orders/${O}`
  const initial = (await admin('GET', path)).data
  check('generic_status_cannot_cancel', (await admin('POST', `${path}/status`, { status: 'cancelled', expected_version: initial.version })).status === 400)
  const details = await admin('POST', `${path}/details`, { address: '12 Le Loi, TP HCM (synthetic)', expected_version: initial.version })
  const instruction = await admin('POST', `${path}/instruction`, { method: 'transfer', expected_version: details.data?.version })
  check('fixture_instruction', instruction.status === 200, instruction.code)
  const transfer = (await admin('GET', path)).data?.transferInstruction
  check('current_instruction_bound', !!transfer?.id && !!transfer?.issuedAt)
  const payment = { method: 'transfer', amountVnd: 3700000, proofRef: `delta-${tag}`, instructionId: transfer.id, receivedAt: transfer.issuedAt, expected_version: instruction.data.version }
  check('transfer_refuses_mismatch', (await admin('POST', `${path}/payments`, { ...payment, amountVnd: 3699999 })).code === 'STATE_NOT_ALLOWED')
  check('transfer_refuses_late_evidence', (await admin('POST', `${path}/payments`, { ...payment, receivedAt: '2000-01-01T00:00:00Z' })).code === 'STATE_NOT_ALLOWED')
  const paid = await admin('POST', `${path}/payments`, payment)
  check('transfer_records_only_matching_evidence', paid.data?.order?.payment === 'recorded', paid.code)
  const cancel = await cust('POST', `/orders/${O}/change-requests`, { kind: 'cancel', message: 'Release 02 delta (synthetic)' }, `jr-${rnd()}`)
  const ref = cancel.data?.changeRequest?.ref
  check('fixture_cancel_request', /^CR-[0-9A-F]{8}$/.test(ref ?? ''), cancel.code)
  const latest = (await admin('GET', path)).data
  const resolution = await admin('POST', `${path}/change-requests/${ref}/resolve`, { resolution: 'accept_cancel', reason: 'Synthetic decision evidence', expected_version: latest.version })
  check('manual_cancel_refuses_paid_order', resolution.code === 'STATE_NOT_ALLOWED')
  report.synthetic = { rfq: R, order: O }
  report.status = 'PASS'
}

async function main() {
  check('credentials_configured', Boolean(process.env.TEST_ADMIN_EMAIL && process.env.TEST_ADMIN_PASSWORD))
  check('identity', process.env.GITHUB_REF === 'refs/heads/main')
  if (scope === 'release02-delta') check('delta_source_sha_required', /^[0-9a-f]{40}$/.test(EXPECT_SHA))
  phase = 'health'
  const health = await (await fetch(ORIGIN + '/healthz', { signal: AbortSignal.timeout(15000) })).json()
  report.liveSha = health.sha
  check('live_sha', health.env === 'staging' && health.source === 'test' && (!EXPECT_SHA || health.sha === EXPECT_SHA))
  phase = 'unauthenticated'
  if (scope === 'full') for (const [m, p] of [['POST', '/txn/orders/list'], ['POST', '/rfqs/list'], ['GET', '/txn/orders/DH-0123456789']]) check(`anon_denied ${m} ${p}`, (await admin(m, p, {}, { session: false })).status === 401)
  phase = 'login'
  const lr = await fetch(ORIGIN + '/admin-next/api/login', { method: 'POST', redirect: 'manual', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ email: process.env.TEST_ADMIN_EMAIL, password: process.env.TEST_ADMIN_PASSWORD }), signal: AbortSignal.timeout(25000) })
  const setCookie = (lr.headers.getSetCookie?.() ?? []).find((x) => x.startsWith('dpg-admin-session='))
  adminCookie = setCookie?.split(';', 1)[0] ?? ''
  if (/^dpg-admin-session=[0-9a-f]{64}$/i.test(adminCookie)) console.log('::add-mask::' + adminCookie.split('=')[1])
  check('login', lr.status === 200 && /^dpg-admin-session=[0-9a-f]{64}$/i.test(adminCookie))
  const me = await admin('GET', '/me')
  check('admin_role', me.status === 200 && me.data?.permissions?.includes('*'))
  if (scope === 'release02-delta') return verifyRelease02Delta()

  phase = 'customer_rfq'
  check('customer_session', (await cust('POST', '/session', {})).status === 200 && !!custCookie)
  const rfq = await cust('POST', '/rfqs', { attemptId: `jr-att-${rnd()}`, contact: { name: `TEST journey ${tag}`, phone: '09' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') }, lines: [{ sku: '22', qty: 2 }] }, `jr-${rnd()}`)
  const R = rfq.data?.rfq?.code; check('customer_rfq_created', /^BG-[0-9A-F]{10}$/.test(R ?? ''), rfq.code)

  phase = 'staff_rfq'
  const list = await admin('POST', '/rfqs/list', { page: 1, limit: 25 })
  check('staff_rfq_list_contains_it', list.status === 200 && list.data?.items?.some((i) => i.code === R), list.status)
  let rd = await admin('GET', `/rfqs/${R}`)
  check('staff_rfq_get', rd.status === 200 && rd.data?.code === R && rd.data.lines?.length === 1 && rd.data.offer === 'none')
  const issue = await admin('POST', `/txn/rfqs/${R}/versions`, { lines: [{ sku: '22', qty: 2, unitVnd: 3500000 }], discountVnd: 100000, fees: { state: 'confirmed', vnd: 200000 }, expiresAt: new Date(Date.now() + 86_400_000).toISOString(), terms: 'Báo giá thử nghiệm journey (synthetic).', expected_version: rd.data.version })
  check('staff_issue_version', issue.status === 201 && issue.data?.version === 1, `${issue.status} ${issue.code}`)
  check('staff_version_conflict_is_409', (await admin('POST', `/txn/rfqs/${R}/versions`, { lines: [{ sku: '22', qty: 2, unitVnd: 3500000 }], discountVnd: 0, fees: { state: 'none' }, expiresAt: new Date(Date.now() + 86_400_000).toISOString(), terms: 'x', expected_version: rd.data.version })).status === 409)
  check('staff_strict_input_refused', (await admin('POST', `/txn/rfqs/${R}/versions`, { lines: [], discountVnd: 0, fees: { state: 'none' }, terms: 'x', expected_version: 0 })).status === 400)
  rd = await admin('GET', `/rfqs/${R}`)
  check('staff_sees_issued_version', rd.data?.versions?.length === 1 && rd.data.versions[0].state === 'issued' && rd.data.versions[0].totalVnd === 7100000)

  phase = 'customer_accept'
  const cv = await cust('GET', `/rfqs/${R}`)
  check('customer_sees_version', cv.data?.rfq?.currentVersion === 1 && cv.data.rfq.versions?.[0]?.totalVnd === 7100000)
  const acc = await cust('POST', `/rfqs/${R}/versions/1/accept`, {}, `jr-${rnd()}`)
  const O = acc.data?.order?.code; check('customer_accept_creates_order', acc.status === 201 && /^DH-[0-9A-F]{10}$/.test(O ?? '') && acc.data.order.payableVnd === 7100000, `${acc.status} ${acc.code}`)

  phase = 'staff_order'
  const ol = await admin('POST', '/txn/orders/list', { page: 1, limit: 25 })
  check('staff_order_list_contains_it', ol.status === 200 && ol.data?.items?.some((i) => i.code === O && i.origin === 'quote'))
  let od = await admin('GET', `/txn/orders/${O}`)
  check('staff_order_get_has_contact_and_terms', od.status === 200 && od.data?.contact?.name?.startsWith('TEST journey') && od.data.payableVnd === 7100000 && od.data.fees?.state === 'confirmed')
  check('staff_instruction_needs_details', (await admin('POST', `/txn/orders/${O}/instruction`, { method: 'transfer', expected_version: od.data.version })).code === 'FULFILMENT_DETAILS_INCOMPLETE')
  const det = await admin('POST', `/txn/orders/${O}/details`, { address: '12 Le Loi, Quan 1, TP HCM (synthetic)', expected_version: od.data.version })
  check('staff_record_details', det.status === 200 && Number.isInteger(det.data?.version), det.code)
  const inst = await admin('POST', `/txn/orders/${O}/instruction`, { method: 'transfer', expected_version: det.data.version })
  check('staff_issue_instruction', inst.status === 200 && inst.data?.order?.payment === 'awaiting' && inst.data.order.paymentInstruction?.method === 'transfer', `${inst.status} ${inst.code}`)
  check('customer_sees_instruction', (await cust('GET', `/orders/${O}`)).data?.order?.paymentInstruction?.method === 'transfer')
  check('staff_stale_version_is_409', (await admin('POST', `/txn/orders/${O}/note`, { note: 'x', expected_version: det.data.version })).status === 409)

  phase = 'change_request'
  const chg = await cust('POST', `/orders/${O}/change-requests`, { kind: 'change', message: 'Đổi số lượng xuống 1 (synthetic)' }, `jr-${rnd()}`)
  const CR = chg.data?.changeRequest?.ref; check('customer_change_request', chg.status === 201 && /^CR-[0-9A-F]{8}$/.test(CR ?? ''), `${chg.status} ${chg.code}`)
  od = await admin('GET', `/txn/orders/${O}`)
  check('staff_sees_request', od.data?.requests?.some((r) => r.ref === CR && r.state === 'requested' && r.message?.startsWith('Đổi số lượng')))
  const prop = await admin('POST', `/txn/orders/${O}/change-requests/${CR}/resolve`, { resolution: 'propose', reason: 'Điều chỉnh theo đề nghị (synthetic)', proposal: { lines: [{ sku: '22', qty: 1, unitSellingVnd: 3500000 }], fees: { state: 'confirmed', vnd: 200000 } }, expected_version: od.data.version })
  check('staff_propose', prop.status === 200 && prop.data?.changeRequest?.state === 'proposed', `${prop.status} ${prop.code}`)
  const ov = await cust('GET', `/orders/${O}`)
  const digest = ov.data?.order?.changeRequests?.find((c) => c.ref === CR)?.proposal?.termsDigest
  check('customer_sees_proposal_digest', /^[0-9a-f]{64}$/.test(digest ?? ''))
  check('customer_stale_digest_refused', (await cust('POST', `/orders/${O}/change-requests/${CR}/decision`, { decision: 'consent', termsDigest: 'a'.repeat(64) }, `jr-${rnd()}`)).code === 'CONSENT_STALE')
  const cons = await cust('POST', `/orders/${O}/change-requests/${CR}/decision`, { decision: 'consent', termsDigest: digest }, `jr-${rnd()}`)
  check('customer_consent_revision_2', cons.status === 201 && cons.data?.order?.revision === 2 && cons.data.order.payableVnd === 3700000, `${cons.status} ${cons.code}`)

  phase = 'staff_finish'
  od = await admin('GET', `/txn/orders/${O}`)
  check('staff_sees_revision_2_and_voided_instruction', od.data?.revision === 2 && od.data.payableVnd === 3700000 && !od.data.paymentInstruction)
  const inst2 = await admin('POST', `/txn/orders/${O}/instruction`, { method: 'transfer', expected_version: od.data.version })
  check('staff_reissue_instruction', inst2.status === 200, `${inst2.status} ${inst2.code}`)
  const transfer = (await admin('GET', `/txn/orders/${O}`)).data?.transferInstruction
  check('staff_has_current_transfer_instruction', !!transfer?.id)
  const payment = { method: 'transfer', proofRef: `journey-proof-${tag}`, receivedAt: new Date().toISOString(), instructionId: transfer?.id, expected_version: inst2.data.version }
  check('staff_wrong_transfer_refused', (await admin('POST', `/txn/orders/${O}/payments`, { ...payment, amountVnd: 3699999 })).code === 'STATE_NOT_ALLOWED')
  const pay = await admin('POST', `/txn/orders/${O}/payments`, { ...payment, amountVnd: 3700000 })
  check('staff_record_payment', pay.status === 200 && pay.data?.order?.payment === 'recorded', `${pay.status} ${pay.code}`)
  const proc = await admin('POST', `/txn/orders/${O}/status`, { status: 'processing', expected_version: pay.data.version })
  check('staff_status_processing', proc.status === 200)
  const ful = await admin('POST', `/txn/orders/${O}/fulfilments`, { state: 'in_progress', note: 'journey (synthetic)', expected_version: proc.data.version })
  check('staff_fulfilment', ful.status === 200 && ful.data?.order?.fulfilment === 'in_progress', `${ful.status} ${ful.code}`)
  const cv2 = await cust('GET', `/orders/${O}`)
  check('customer_sees_committed_state', cv2.data?.order?.payment === 'recorded' && cv2.data.order.fulfilment === 'in_progress' && cv2.data.order.status === 'processing')

  // #705: test the current filtered public catalogue and cart against the signed TEST inbox.
  phase = 'cart_to_admin'
  const publicGet = path => fetch(ORIGIN + path, { redirect: 'manual', signal: AbortSignal.timeout(30000) })
  const listing = await (await publicGet('/api/browse?type=T01&brand=TOTO&facets=0')).json()
  check('public_filter', listing.cards?.length > 0 && listing.cards.every(c => c.brand === 'TOTO' && c.type === 'T01'))
  const item = listing.cards.flatMap(c => c.options).find(o => o.eligibility === 'buy' && o.price > 0 && !o.info && /^[A-Za-z0-9-]+$/.test(o.code))
  check('buyable_option', !!item)
  const term = encodeURIComponent(item.code)
  const matches = await (await publicGet('/api/search?q=' + term)).json()
  check('public_search', matches.items?.some(i => i.sku === item.code))
  const detail = await publicGet('/san-pham/' + term + '?sku=' + encodeURIComponent(item.skuId))
  check('public_detail', detail.status === 200 && (await detail.text()).includes(item.code))
  const lines = [{ sku: item.skuId, qty: 1 }]
  const checked = await cust('POST', '/cart/check', { lines })
  check('cart_ready', checked.data?.submit?.order && checked.data.termsDigest)
  const body = { attemptId: 'jr-att-' + rnd(), origin: 'cart', lines, expected: { termsDigest: checked.data.termsDigest },
    contact: { name: 'TEST cart ' + tag, phone: '09' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'), address: 'TEST synthetic delivery, no shipping' } }
  const key = 'jr-' + rnd()
  const cart = await cust('POST', '/orders', body, key)
  const C = cart.data?.order?.code
  check('cart_created', cart.status === 201 && /^DH-[0-9A-F]{10}$/.test(C ?? ''), cart.code)
  const replay = await cust('POST', '/orders', body, key)
  check('cart_replay_same_order', replay.data?.replayed === true && replay.data.order?.code === C)
  const queue = await admin('POST', '/txn/orders/list', { status: 'new', page: 1, limit: 5 })
  const rows = queue.data?.items?.filter(i => i.code === C)
  check('cart_staff_once_correct_amount', rows?.length === 1 && rows[0].netVnd === checked.data.totals.netVnd)
  const ownSession = custCookie
  try {
    custCookie = ''
    check('second_session', (await cust('POST', '/session', {})).status === 200 && !!custCookie && custCookie !== ownSession)
    check('foreign_order_private', (await cust('GET', '/orders/' + C)).status === 404)
    check('foreign_quote_private', (await cust('GET', '/rfqs/' + R)).status === 404)
  } finally { custCookie = ownSession }
  check('own_cart_visible', (await cust('GET', '/orders/' + C)).data?.order?.code === C)

  phase = 'ui'
  const { chromium } = await import('playwright')
  let browser
  try {
    browser = await chromium.launch({ headless: true })
    const context = await browser.newContext({ viewport: { width: 1365, height: 900 }, serviceWorkers: 'block' })
    const page = await context.newPage(); page.setDefaultTimeout(20000)
    await page.goto(ORIGIN + '/admin-next/login', { waitUntil: 'domcontentloaded' })
    await page.getByLabel('Email').fill(process.env.TEST_ADMIN_EMAIL); await page.getByLabel('Mật khẩu').fill(process.env.TEST_ADMIN_PASSWORD)
    await page.getByRole('button', { name: 'Đăng nhập' }).click(); await page.getByRole('button', { name: 'Tài khoản' }).waitFor({ state: 'visible' })
    check('ui_login', true)
    phase = 'dashboard'
    await page.getByRole('heading', { name: 'Tổng quan', exact: true }).first().waitFor({ state: 'visible' })
    const cartLink = page.getByRole('link', { name: C, exact: true })
    check('dashboard_cart_route', (await cartLink.getAttribute('href')) === '/admin-next/txn/orders/' + C)
    check('dashboard_rfq_route', (await page.getByRole('link', { name: R, exact: true }).getAttribute('href')) === '/admin-next/txn/rfqs/' + R)
    const quoteQueue = await admin('POST', '/rfqs/list', { status: 'new', page: 1, limit: 5 })
    for (const [label, name, total] of [['Đơn hàng mới', 'orders', queue.data.total], ['Yêu cầu báo giá mới', 'rfqs', quoteQueue.data?.total]]) {
      const card = page.getByText(label, { exact: true }).first().locator('../..')
      check('dashboard_total_' + name, Number.isInteger(total) && (await card.getByText(String(total), { exact: true }).count()) === 1)
    }
    await cartLink.click()
    await page.locator('main h1').filter({ hasText: C }).first().waitFor({ state: 'visible' })
    check('dashboard_cart_detail', true)
    phase = 'ui'
    await page.getByRole('link', { name: 'Giao dịch (mới)' }).first().click()
    await page.getByRole('heading', { name: 'Giao dịch (hệ thống mới)' }).waitFor({ state: 'visible' })
    await page.getByRole('link', { name: O }).first().waitFor({ state: 'visible' })
    check('ui_txn_order_queue_lists_the_order', true)
    await page.getByRole('tab', { name: 'Yêu cầu báo giá' }).click()
    await page.getByRole('link', { name: R }).first().waitFor({ state: 'visible' })
    check('ui_txn_rfq_queue_lists_the_rfq', true)
    await page.getByRole('link', { name: R }).first().click()
    await page.locator('main h1').filter({ hasText: R }).first().waitFor({ state: 'visible' })
    check('ui_rfq_detail_shows_accepted_version', (await page.locator('main').first().innerText()).includes('Khách chấp nhận'))
    await page.goto(ORIGIN + `/admin-next/txn/orders/${O}`, { waitUntil: 'domcontentloaded' })
    await page.locator('main h1').filter({ hasText: O }).first().waitFor({ state: 'visible' })
    const text = await page.locator('main').first().innerText()
    check('ui_order_detail_shows_revision_2_totals', text.includes('3.700.000') && text.includes('Đã ghi nhận thanh toán'))
    // one real UI action with its own busy state: internal note
    const note = page.getByRole('textbox').last()
    await note.fill(`journey note ${tag}`)
    const save = page.getByRole('button', { name: 'Lưu ghi chú' })
    await save.click()
    check('ui_action_busy_state_same_tick', (await save.getAttribute('aria-busy')) === 'true' || (await save.isDisabled()))
    await page.getByText('Đã lưu ghi chú.').waitFor({ state: 'visible' })
    check('ui_action_committed_after_server_answer', true)
    await page.screenshot({ path: join(evidenceDir, 'admin-txn-order.png'), fullPage: false, animations: 'disabled' })
    const account = page.getByRole('button', { name: 'Tài khoản' }); await account.click(); await page.getByRole('menuitem', { name: 'Đăng xuất' }).click(); await page.getByLabel('Email').waitFor({ state: 'visible' })
    check('ui_logout', true)
  } catch (e) {
    report.uiErrorMessage = String(e?.message ?? '').split('\n')[0].slice(0, 200)
    try { await browser?.contexts()[0]?.pages()[0]?.screenshot({ path: join(evidenceDir, 'admin-txn-failure.png'), animations: 'disabled' }) } catch { /* best effort */ }
    throw e
  } finally { await browser?.close().catch(() => undefined) }
  phase = 'completion'
  const latest = await admin('GET', '/txn/orders/' + O)
  const delivered = await admin('POST', '/txn/orders/' + O + '/fulfilments', { state: 'completed', expected_version: latest.data?.version })
  check('delivery_completed', delivered.data?.order?.fulfilment === 'completed', delivered.code)
  const closed = await admin('POST', '/txn/orders/' + O + '/status', { status: 'done', expected_version: delivered.data.version })
  check('order_completed', closed.status === 200, closed.code)
  check('customer_sees_completion', (await cust('GET', '/orders/' + O)).data?.order?.status === 'done')
  report.synthetic = { rfq: R, order: O }
  report.status = 'PASS'
}
try { await main() } catch (e) { report.phase = phase; report.error = e?.message === 'CHECK_FAILED' ? 'CHECK_FAILED' : String(e?.name ?? 'error') } finally {
  try { await admin('POST', '/logout', {}) } catch { /* best effort */ }
  mkdirSync(evidenceDir, { recursive: true }); writeFileSync(evidenceFile, JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ status: report.status, failedAt: report.failedAt ?? null, phase: report.phase ?? null, checks: Object.keys(report.checks).length }))
  process.exit(report.status === 'PASS' ? 0 : 1)
}
