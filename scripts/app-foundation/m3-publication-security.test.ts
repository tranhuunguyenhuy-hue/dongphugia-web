import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { navigationTarget } from './m2-navigation-context.mjs'

const publisher = readFileSync('scripts/app-foundation/publish-m3-fixed-preview.mjs', 'utf8')
const cleanSmoke = readFileSync('scripts/app-foundation/clean-public-hosted-smoke.mjs', 'utf8')
const workflow = readFileSync('.github/workflows/v1-fixed-preview.yml', 'utf8')
const m3Jobs = workflow.slice(workflow.indexOf('  prepare-m3:'))

describe('M3 fixed Preview publisher gates', () => {
  it('pins main, the policy release actor, repository, workflow ref and exact SHA', () => {
    for (const gate of [
      "GITHUB_REF, 'refs/heads/main'",
      'isAllowedReleaseActor(process.env.GITHUB_ACTOR, loadPolicy())',
      "isAllowedRepository(process.env.GITHUB_REPOSITORY)",
      "isAllowedWorkflowRef(process.env.GITHUB_WORKFLOW_REF, 'v1-fixed-preview.yml')",
      'assert.equal(sourceSha, process.env.GITHUB_SHA)',
      "M3_MAIN_ADVANCED",
    ]) expect(publisher, gate).toContain(gate)
  })

  it('does not hard-code the Owner in the M3 publisher or in the prepare-m3 identity gate; the actor comes from the governance policy', () => {
    expect(publisher).not.toMatch(/GITHUB_ACTOR\s*,\s*'tranhuunguyenhuy-hue'/)
    const prepareM3 = m3Jobs.slice(0, m3Jobs.indexOf('  publish-m3:'))
    expect(prepareM3).not.toMatch(/GITHUB_ACTOR"?\s*=\s*tranhuunguyenhuy-hue/)
    expect(prepareM3).toContain('node scripts/release/governance-policy.mjs actor "$GITHUB_ACTOR"')
    // The policy file is read from the checkout, so the checkout comes before the gate; main, repository and exact SHA stay pinned.
    const gate = prepareM3.indexOf('Identity gate')
    expect(prepareM3.indexOf('actions/checkout@v5')).toBeGreaterThan(-1)
    expect(prepareM3.indexOf('actions/checkout@v5')).toBeLessThan(gate)
    for (const pin of ['GITHUB_REF" = refs/heads/main', 'GITHUB_REPOSITORY" = tranhuunguyenhuy-hue/dongphugia-web', 'APPROVED_SOURCE_SHA" = "$GITHUB_SHA"']) expect(prepareM3.slice(gate)).toContain(pin)
    expect(gate).toBeLessThan(prepareM3.indexOf('npm ci')) // before any dependency install or build
  })

  it('keeps the legacy M2 snapshot job (Production read credential) Owner-only', () => {
    const legacyPrepare = workflow.slice(workflow.indexOf('  prepare:\n'), workflow.indexOf('  publish:\n'))
    expect(legacyPrepare).toContain("github.actor == 'tranhuunguyenhuy-hue'")
    expect(legacyPrepare).not.toContain('dongphugia-claude-agent')
  })

  it('retries a network-level smoke failure a bounded number of times, records only sanitized class, cause code and route, and still throws the last one', () => {
    const accessFetch = publisher.slice(publisher.indexOf('async function accessFetch'), publisher.indexOf('async function adminSmoke'))
    expect(accessFetch).toContain('catch (error)')
    expect(accessFetch).toContain('evidence.accessFetchErrors')
    expect(accessFetch).toContain('if (attempt >= 5) throw error')
    expect(accessFetch).toMatch(/replace\(\/\[\^A-Za-z0-9_\]\/g, ''\)/)
    expect(accessFetch).not.toMatch(/error\??\.message|\.stack|client_secret\s*[,)]\s*\}?\)?\s*\.push/)
    expect(publisher).toContain('accessFetchErrors: evidence.accessFetchErrors')
  })

  it('publishes only to the named Preview and never runs a Production deploy', () => {
    expect(publisher).toContain("'preview', '--worker-name', FIXED_PREVIEW_WORKER, '--name', FIXED_PREVIEW_NAME")
    expect(publisher).toContain('--ignore-base-config')
    expect(publisher).not.toMatch(/['"]deploy['"]/)
    expect(m3Jobs).not.toMatch(/wrangler(?:\.js)?\s+deploy/)
  })

  it('rejects Production Hyperdrive reuse and verifies Production is unchanged', () => {
    expect(publisher).toContain('M3_PRODUCTION_HYPERDRIVE_REUSE_FORBIDDEN')
    expect(publisher).toContain('ensureProductionUnchanged')
    expect(publisher).toContain('M3_PRODUCTION_CHANGED_STOP')
  })

  it('asserts exact Hyperdrive IDs when the provider exposes them and records the readback', () => {
    expect(publisher).toContain('M3_HYPERDRIVE_ID_READBACK_MISMATCH')
    expect(publisher).toContain('ID_NOT_EXPOSED_BY_PROVIDER')
  })

  it('validates the media target before any secret file is created', () => {
    expect(publisher.indexOf('validateM3FixedPreviewConfig(config')).toBeGreaterThan(-1)
    expect(publisher.indexOf('validateM3FixedPreviewConfig(config')).toBeLessThan(publisher.indexOf("m3-preview-secrets.json"))
  })

  it('keeps secrets out of the artifact and out of build jobs', () => {
    expect(m3Jobs.split('publish-m3:')[0]).not.toContain('secrets.')
    expect(m3Jobs).toContain('M3_PREVIEW_BUNNY_STORAGE_API_KEY: ${{ secrets.M3_PREVIEW_BUNNY_STORAGE_API_KEY }}')
    expect(publisher).toContain("mode: 0o600, flag: 'wx'")
  })

  it('does not widen the M2 jobs or use the Production release workflow', () => {
    expect(workflow).toContain("!endsWith(inputs.operation, '-m3')")
    expect(m3Jobs).not.toContain('v1-worker-release')
  })
  it('runs the Clean Public hosted acceptance in pinned-SHA Preview mode, never as a Production origin check (#432, #670)', () => {
    const sha = 'a'.repeat(40)
    expect(publisher).toContain('cleanPublicApiSmoke(accessFetch, token, sourceSha)')
    expect(publisher).toContain('smokeCleanPublic(sourceSha, tokenFile, output)')
    expect(publisher).toContain("throw new Error('M3_P06B_HOSTED_SMOKE_FAILED')")
    // Both smokes target only the fixed Preview origin, behind Access, and pin the exact source SHA on every response.
    expect(cleanSmoke).toContain('origin = FIXED_PREVIEW_ORIGIN) {') // legacy parent preview by default; the staging-only Worker is passed explicitly
    expect(cleanSmoke).toContain("assert.ok(isStagingOrigin(origin), 'M3_SMOKE_ORIGIN_NOT_STAGING')")
    expect(cleanSmoke).not.toMatch(/www\.dongphugia\.vn/)
    expect(cleanSmoke).toContain("assert.equal(response.headers.get('x-dpg-source-sha'), sourceSha")
    expect(cleanSmoke).toContain('readM2AccessHeaders(origin, tokenFile)')
    const preview = 'https://staging-dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev'
    expect(navigationTarget(preview, { M2_PUBLIC_SNAPSHOT_CHECKPOINT: sha }).hosted).toBe(true)
    expect(() => navigationTarget(preview, {})).toThrow('M1_ORIGIN_REQUIRED')
    expect(() => navigationTarget('https://www.dongphugia.vn', { M2_PUBLIC_SNAPSHOT_CHECKPOINT: sha })).toThrow('M2_PREVIEW_ORIGIN_REQUIRED')
  })
  it('creates the CI Access policy at the next free precedence, never a fixed one (#432, CF 12130)', () => {
    expect(publisher).toContain('Math.max(1, ...existingPolicies.map(p => Number(p.precedence) || 0)) + 1')
    expect(publisher).toContain('precedence: ciPrecedence')
    expect(publisher).not.toMatch(/M3 CI[^\n]*precedence: 2/)
    expect(publisher).toContain("decision: 'non_identity'")
    expect(publisher).toContain("'M3_OWNER_POLICY_IMMUTABLE'")
  })
  it('pins the TEST CA fixtures (identity, price basis, independent buy/quote/index flags, quote-only), cache policy, mutation denial and the six policy pages (#432, #670)', () => {
    for (const pinned of [
      "{ brand: 'INAX', code: 'AC-514VAN', sku: '1357', price: 3146400, list: 4560000, sale: 3146400, basis: 'adapter_rule', buy: true, quote: true, index: true }",
      "{ brand: 'TOTO', code: 'TLG03308BB#MBL', sku: '920', price: 12559200, list: 15699000, sale: 12559200, basis: 'exact', buy: true, quote: true, index: true }",
      "{ brand: 'TOTO', code: 'CS767CRW12XW', sku: '22', price: null, list: null, sale: null, basis: null, buy: false, quote: true, index: true }",
      "projection.market === 'VN'", 'projection.productId === option.productId',
      "assert.equal(response.headers.get('cache-control'), CACHE, 'M3_CA_CACHE_POLICY_MISMATCH')",
      "'public, max-age=60'", "'no-store', 'M3_HEALTH_CACHE_POLICY_MISMATCH'",
      "'M3_CA_ELIGIBILITY_MISMATCH'", "'M3_CA_QUOTE_ONLY_NOT_RETURNED'", "'M3_CA_QUOTE_ONLY_OFFERED_FOR_PURCHASE'", "'M3_CA_PUBLIC_PRICE_INVALID'",
      'CS767CRW25#XW', "'M3_CA_HELD_OPTION_EXPOSED'",
      "'M3_CA_WRITES_MUST_BE_REJECTED'", "assert.equal(write.headers.get('allow'), 'GET, HEAD')",
      "'/api/orders', '/api/admin/products', '/.env'",
      'chinh-sach-bao-mat', 'dieu-kien-giao-dich', 'dieu-kien-kinh-doanh', 'thong-tin-gia', 'thong-tin-hang-hoa', 'van-chuyen-giao-nhan',
      "'M3_ARTICLES_V1_DETAIL_REQUIRED'", "'CART_SHELL_CATALOGUE_LINK_REQUIRED'", "'QUOTE_ONLY_QUOTE_OR_ASSISTED_CTA_REQUIRED'", "'TEN_PRODUCT_GROUPS_EXPECTED'",
    ]) expect(cleanSmoke, pinned).toContain(pinned)
  })
  it('keeps WebKit coverage and derives the navigation verdict from recorded checks, never a constant (#432, #670)', () => {
    expect(cleanSmoke).toContain("[['chromium', [390, 820, 1440]], ['webkit', [390, 820]]]")
    expect(cleanSmoke).toContain("import { chromium, webkit } from '@playwright/test'")
    for (const flow of ['home', 'category-menu', 'listing', 'search', 'header-search', 'pdp', 'pdp-quote-only', 'logo-home', 'commerce-cart-shell', 'articles', 'article-detail', 'no-page-or-request-errors']) expect(cleanSmoke).toContain(`'${flow}'`)
    expect(cleanSmoke).toContain("problems.push('pageerror '")
    expect(cleanSmoke).toContain("problems.push('requestfailed '")
    expect(publisher).toContain('publicNavigationEvidence(evidence.p06bHostedSmoke)')
    expect(publisher).toContain("throw new Error('M3_PUBLIC_NAVIGATION_COVERAGE_INCOMPLETE')")
    expect(publisher).not.toMatch(/publicNavigation\s*=\s*'PASS'/)
  })
  it('publicNavigationEvidence reports every missing engine/width/flow as a gap', async () => {
    const { publicNavigationEvidence, NAVIGATION_MATRIX, REQUIRED_NAVIGATION } = await import('./clean-public-hosted-smoke.mjs')
    const full = NAVIGATION_MATRIX.flatMap(([engine, widths]) => widths.flatMap((width) => REQUIRED_NAVIGATION.map((name) => ({ engine, width, name, status: 'PASS' }))))
    expect(publicNavigationEvidence(full)).toMatchObject({ status: 'PASS', missing: [] })
    expect(publicNavigationEvidence([])).toMatchObject({ status: 'FAIL_REVIEW_REQUIRED' })
    const withoutWebkit = full.filter((check) => check.engine !== 'webkit')
    expect(publicNavigationEvidence(withoutWebkit).missing).toContain('webkit/390/home')
    const oneFailing = full.map((check) => check.engine === 'chromium' && check.width === 820 && check.name === 'pdp' ? { ...check, status: 'FAIL' } : check)
    expect(publicNavigationEvidence(oneFailing).missing).toEqual(['chromium/820/pdp'])
  })
  it('runs publish-m3 in the pinned official Playwright image and launches both engines before publication credentials (#432, #715)', () => {
    const publishM3 = workflow.slice(workflow.indexOf('  publish-m3:'))
    const lockedPlaywright = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages['node_modules/@playwright/test'].version
    expect(publishM3).toContain(`image: mcr.microsoft.com/playwright:v${lockedPlaywright}-noble@sha256:`)
    expect(publishM3).toMatch(/image: mcr\.microsoft\.com\/playwright:v[\d.]+-noble@sha256:[0-9a-f]{64}/)
    expect(publishM3).not.toContain('playwright install')
    const verify = publishM3.indexOf('Verify the Playwright image matches the locked version')
    expect(verify).toBeGreaterThan(-1)
    expect(verify).toBeLessThan(publishM3.indexOf('actions/download-artifact'))
    expect(publishM3.slice(verify, publishM3.indexOf('actions/download-artifact'))).toContain('timeout-minutes: 5')
    expect(publishM3.slice(verify, publishM3.indexOf('actions/download-artifact'))).toMatch(/chromium, webkit/)
    expect(publishM3.slice(verify, publishM3.indexOf('actions/download-artifact'))).toContain(`locked !== '${lockedPlaywright}'`)
  })
})
