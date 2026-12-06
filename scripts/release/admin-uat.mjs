import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { github, cloudflare, liveStagingSha, isCombinedStagingIdentity, DEFAULT_REPOSITORY, SHA, readActiveProduction } from './lib.mjs'
import { lockStatus } from './staging-lock.mjs'
import { isAllowedReleaseActor, loadPolicy } from './governance-policy.mjs'

const ORIGIN = 'https://staging-dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev'
const ACCOUNT = 'd54f3402b9d112ab64d6135e0e3f1fb1'
const APP = '8f9650b6-faf3-4673-8e1c-70f297648ada'
const WORKER = 'e50647603f1b4e73bed14e2e79c15d26'
const sha = process.env.UAT_SOURCE_SHA
const issue = process.env.UAT_ISSUE
const evidenceFile = process.env.UAT_EVIDENCE_FILE
const evidenceDir = dirname(evidenceFile)
const runTag = `${process.env.GITHUB_RUN_ID ?? 'local'}-${process.env.GITHUB_RUN_ATTEMPT ?? '1'}`
const tokenName = `admin-uat-${runTag}`
const policyName = `Admin UAT ${runTag}`
const report = { contract: 'dpg:admin-uat:v1', sourceSha: sha, workflowActor: process.env.GITHUB_ACTOR, workflowRunId: process.env.GITHUB_RUN_ID, checks: {}, status: 'FAIL', residual: ['read-only TEST audit-row confirmation by Supabase after this run'] }
let phase = 'preflight', token, policyId, cookie, adminCookie, lowerCookie, lowerUserId, lowerUserEmail, lowerUserPassword
let accessVerified = false, before, deploymentId
const check = (name, ok) => { report.checks[name] = ok ? 'PASS' : 'FAIL'; if (!ok) throw new Error('CHECK_FAILED') }
const cfRead = cloudflare()
const gh = github()
async function cf(path, method, body) {
  const r = await fetch('https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+path, {
    method, redirect:'error', signal:AbortSignal.timeout(20000),
    headers:{ authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN, 'content-type':'application/json' },
    ...(body ? {body:JSON.stringify(body)} : {})
  })
  if (method === 'DELETE' && r.status === 204) return null
  const j = await r.json()
  if (!r.ok || j.success !== true) throw new Error('CF_REQUEST_FAILED')
  return j.result
}
function cookieFrom(result) {
  const setCookie = result.cookies.find(value => value.startsWith('dpg-admin-session='))
  const value = setCookie?.split(';', 1)[0]
  return { setCookie, value, valid: /^dpg-admin-session=[0-9a-f]{64}$/i.test(value ?? '') }
}
async function req(path, method='GET', body, useSession=true) {
  const mutation = method !== 'GET' && method !== 'HEAD'
  const r = await fetch(ORIGIN+'/admin-next/api'+path, {
    method, redirect:'manual', signal:AbortSignal.timeout(20000),
    headers:{ 'CF-Access-Client-Id':token.client_id,'CF-Access-Client-Secret':token.client_secret,
      ...(useSession && cookie ? {cookie} : {}), ...(mutation ? {origin:ORIGIN,'content-type':'application/json'} : {}) },
    ...(mutation ? {body:JSON.stringify(body ?? {})} : {})
  })
  check('source_'+phase, r.headers.get('x-dpg-source-sha')===sha)
  return {status:r.status, body:await r.json(), cookies:r.headers.getSetCookie()}
}
async function cleanupCheck(name, action) {
  try { const ok = await action(); report.checks[name] = ok ? 'PASS' : 'FAIL'; if (!ok) report.status = 'FAIL' }
  catch { report.checks[name] = 'FAIL'; report.status = 'FAIL' }
}
async function closeAdminBrowser(browser, page, context) {
  if (page) {
    try {
      const account = page.getByRole('button', {name:'Tài khoản'})
      if (await account.isVisible()) {
        await account.click()
        const logout = page.getByRole('menuitem', {name:'Đăng xuất'})
        if (await logout.isVisible()) { await logout.click(); await page.getByRole('heading', {name:'Đăng nhập quản trị'}).waitFor({state:'visible',timeout:10000}) }
      }
    } catch { /* cleanup continues without exposing browser details */ }
  }
  try { await context?.close() } catch { /* already closed */ }
  try { await browser?.close() } catch { /* already closed */ }
}
async function uiLogin(page, email, password) {
  await page.goto(ORIGIN+'/admin-next/login', {waitUntil:'domcontentloaded'})
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Mật khẩu').fill(password)
  await page.getByRole('button', {name:'Đăng nhập'}).click()
  await page.getByRole('button', {name:'Tài khoản'}).waitFor({state:'visible',timeout:20000})
}
async function uiLogout(page, reportPrefix) {
  let step = 'account_button'
  try {
    const account = page.getByRole('button', {name:'Tài khoản'})
    await account.waitFor({state:'visible',timeout:20000})
    await account.click()
    step = 'logout_menuitem'
    const logout = page.getByRole('menuitem', {name:'Đăng xuất'})
    await logout.waitFor({state:'visible',timeout:20000})
    await logout.click()
    step = 'login_form'
    await page.getByLabel('Email').waitFor({state:'visible',timeout:20000})
    await page.getByLabel('Mật khẩu').waitFor({state:'visible',timeout:20000})
    await page.getByRole('button', {name:'Đăng nhập'}).waitFor({state:'visible',timeout:20000})
  } catch (error) {
    report[`${reportPrefix}FailedStep`] = step
    report[`${reportPrefix}FailureKind`] = error?.name === 'TimeoutError' ? 'timeout' : 'interaction_error'
    report[`${reportPrefix}Path`] = new URL(page.url()).pathname
    throw error
  }
}
async function screenshotProof(name, page, path) {
  let captured = false
  try {
    const box = await page.locator('main').boundingBox()
    const viewport = page.viewportSize()
    if (box && viewport) {
      const x = Math.max(0, Math.ceil(box.x)), y = Math.max(0, Math.ceil(box.y))
      const width = Math.floor(Math.min(box.x + box.width, viewport.width) - x)
      const height = Math.floor(Math.min(box.y + box.height, viewport.height) - y)
      if (width > 0 && height > 0) {
        await page.screenshot({path, clip:{x,y,width,height}, animations:'disabled'})
        report[`${name}Scope`] = 'main-viewport'
        captured = true
      }
    }
  } catch (error) {
    report[`${name}PrimaryCaptureError`] = error?.name === 'TimeoutError' ? 'timeout' : 'capture_error'
  }
  if (!captured) {
    try {
      await page.screenshot({path, fullPage:false, animations:'disabled'})
      report[`${name}Scope`] = 'viewport-fallback'
      captured = true
    } catch (error) {
      report[`${name}FallbackCaptureError`] = error?.name === 'TimeoutError' ? 'timeout' : 'capture_error'
    }
  }
  check(name, captured)
}
async function browserUat() {
  const {chromium} = await import('playwright')
  let browser, context, page
  try {
    browser = await chromium.launch({headless:true})
    context = await browser.newContext({viewport:{width:1365,height:900},serviceWorkers:'block'})
    await context.route('**/*', async route => {
      const target = new URL(route.request().url())
      if (target.origin !== ORIGIN) return route.continue()
      const headers = await route.request().allHeaders()
      headers['cf-access-client-id'] = token.client_id
      headers['cf-access-client-secret'] = token.client_secret
      return route.continue({headers})
    })
    page = await context.newPage()
    page.setDefaultTimeout(20000)
    phase='ui_admin_login'
    await uiLogin(page, process.env.TEST_ADMIN_EMAIL, process.env.TEST_ADMIN_PASSWORD)
    check('ui_admin_authenticated', true)
    phase='ui_admin_catalogue'
    const adminPage = await page.goto(ORIGIN+'/admin-next/catalogue', {waitUntil:'domcontentloaded'})
    report.uiAdminCatalogueHttpStatus = adminPage?.status() ?? null
    try {
      await page.locator('main h1').filter({hasText:'Danh mục hãng'}).waitFor({state:'visible'})
    } catch {
      report.uiAdminCataloguePath = new URL(page.url()).pathname
      report.uiAdminCatalogueHeadings = (await page.locator('main h1').allTextContents().catch(()=>[])).map(value=>value.trim().slice(0,120))
      await screenshotProof('ui_admin_catalogue_diagnostic_screenshot',page,join(evidenceDir,'admin-catalogue.png'))
      throw new Error('CHECK_FAILED')
    }
    check('ui_admin_catalogue', true)
    await screenshotProof('ui_admin_catalogue_screenshot',page,join(evidenceDir,'admin-catalogue.png'))
    phase='ui_admin_logout'
    await uiLogout(page, 'uiAdminLogout')
    check('ui_admin_logout', true)
    phase='ui_lower_login'
    await uiLogin(page, lowerUserEmail, lowerUserPassword)
    check('ui_lower_authenticated', true)
    phase='ui_lower_denied'
    await page.goto(ORIGIN+'/admin-next/catalogue', {waitUntil:'domcontentloaded'})
    try {
      await page.locator('main').getByText('Bạn không có quyền xem danh mục hãng.').waitFor({state:'visible'})
    } catch {
      report.uiLowerCataloguePath = new URL(page.url()).pathname
      report.uiLowerCatalogueHeadings = (await page.locator('main h1').allTextContents().catch(()=>[])).map(value=>value.trim().slice(0,120))
      await screenshotProof('ui_lower_catalogue_diagnostic_screenshot',page,join(evidenceDir,'sale-catalogue-denied.png'))
      throw new Error('CHECK_FAILED')
    }
    check('ui_lower_catalogue_denied', true)
    await screenshotProof('ui_lower_catalogue_denied_screenshot',page,join(evidenceDir,'sale-catalogue-denied.png'))
    phase='ui_lower_logout'
    await uiLogout(page, 'uiLowerLogout')
    check('ui_lower_logout', true)
  } finally {
    await closeAdminBrowser(browser, page, context)
  }
}
try {
  check('identity', process.env.GITHUB_REPOSITORY===DEFAULT_REPOSITORY && process.env.GITHUB_REF==='refs/heads/main' && isAllowedReleaseActor(process.env.GITHUB_ACTOR,loadPolicy()) && SHA.test(sha ?? '') && /^[1-9][0-9]*$/.test(issue ?? ''))
  check('credentials_configured', Boolean(process.env.TEST_ADMIN_EMAIL && process.env.TEST_ADMIN_PASSWORD))
  const lock = await lockStatus(gh,{requestIssue:issue,candidateSha:sha})
  check('lock',lock.state==='held' && lock.allowed)
  const live = await liveStagingSha(cfRead)
  check('live_identity',isCombinedStagingIdentity(live,sha))
  deploymentId=live.deploymentId
  report.deploymentId=deploymentId
  before=await readActiveProduction(cfRead)
  const app=(await cfRead('/access/apps/'+APP))
  check('access_scope', Array.isArray(app.destinations) && app.destinations.length===1 && app.destinations[0].type==='preview_worker' && app.destinations[0].worker_id===WORKER && Array.isArray(app.policies) && !app.policies.some(p=>p.decision==='bypass'))
  accessVerified=true
  phase='access_token'
  token=await cf('/access/service_tokens','POST',{name:tokenName,duration:'1h'})
  check('access_token',Boolean(token.id && token.client_id && token.client_secret))
  console.log('::add-mask::'+token.client_id); console.log('::add-mask::'+token.client_secret)
  phase='access_policy'
  const policies=await cfRead('/access/apps/'+APP+'/policies')
  const p=await cf('/access/apps/'+APP+'/policies','POST',{name:policyName,decision:'non_identity',precedence:Math.max(1,...policies.map(p=>Number(p.precedence)||0))+1,session_duration:'1h',include:[{service_token:{token_id:token.id}}],exclude:[],require:[]})
  policyId=p.id
  check('access_policy',Boolean(policyId && p.decision==='non_identity'))
  phase='access_ready'
  let ready=false
  for(let i=0;i<12;i++){
    const r=await fetch(ORIGIN+'/admin-next/api/me',{redirect:'manual',signal:AbortSignal.timeout(10000),headers:{'CF-Access-Client-Id':token.client_id,'CF-Access-Client-Secret':token.client_secret}})
    if(r.status===401 && r.headers.get('x-dpg-source-sha')===sha){ready=true;break}
    await new Promise(r=>setTimeout(r,5000))
  }
  check('unauthenticated_denied',ready)
  phase='login'
  const login=await req('/login','POST',{email:process.env.TEST_ADMIN_EMAIL,password:process.env.TEST_ADMIN_PASSWORD},false)
  const session=cookieFrom(login)
  if(session.valid) { cookie=session.value; adminCookie=cookie; console.log('::add-mask::'+cookie.split('=')[1]) }
  check('login',login.status===200 && session.valid)
  check('cookie_security', /;\s*HttpOnly/i.test(session.setCookie)&&/;\s*Secure/i.test(session.setCookie)&&/;\s*SameSite=Strict/i.test(session.setCookie))
  phase='me'
  const me=await req('/me')
  check('admin_role',me.status===200 && me.body.data?.role==='admin' && me.body.data?.permissions?.includes('*'))
  for(const [brand,code,id] of [['INAX','AC-514VAN',1357],['TOTO','TLG03308BB#MBL',920]]){
    phase='sku_'+brand
    const r=await req('/catalogue/options?'+new URLSearchParams({brand,code}))
    check(phase,r.status===200 && r.body.data?.held_code===false && r.body.data?.items?.some(x=>Number(x.sku_id)===id && x.mfr_code===code && typeof x.data_ready==='boolean'))
  }
  phase='summary'
  const summary=await req('/catalogue/summary')
  check('readiness',summary.status===200 && Array.isArray(summary.body.data?.readiness) && summary.body.data.readiness.length>0)
  phase='exceptions'
  const ex=await req('/catalogue/exceptions?state=open&page=1')
  check('exceptions',ex.status===200 && Array.isArray(ex.body.data?.items) && Number.isFinite(Number(ex.body.data.total)))
  phase='dev_managed'
  check('dev_managed_denied',(await req('/r/brands')).status===403)
  phase='invalid_mutation'
  check('invalid_mutation_denied',(await req('/catalogue/exceptions/state','POST',{})).status===400)

  lowerUserEmail=`test-admin-uat-${runTag}@example.invalid`
  lowerUserPassword=randomBytes(32).toString('base64url')
  console.log('::add-mask::'+lowerUserPassword)
  phase='fixture_create'
  const created=await req('/r/users','POST',{input:{email:lowerUserEmail,name:`TEST Admin UAT ${runTag}`,role:'sale',is_active:true,password:lowerUserPassword}})
  lowerUserId=Number(created.body.data?.id)
  if(Number.isInteger(lowerUserId) && lowerUserId>0) report.syntheticFixtureId=lowerUserId
  check('synthetic_lower_role_created',created.status===201 && Number.isInteger(lowerUserId) && lowerUserId>0 && created.body.data?.role==='sale' && created.body.data?.is_active===true)
  phase='admin_detail'
  const detail=await req(`/r/users/${lowerUserId}`)
  check('admin_detail',detail.status===200 && Number(detail.body.data?.id)===lowerUserId && detail.body.data?.email===lowerUserEmail && detail.body.data?.role==='sale' && detail.body.data?.is_active===true)
  report.expectedAuditActions=['users.create','users.update']
  phase='lower_login'
  const lowerLogin=await req('/login','POST',{email:lowerUserEmail,password:lowerUserPassword},false)
  const lowerSession=cookieFrom(lowerLogin)
  if(lowerSession.valid) { lowerCookie=lowerSession.value; console.log('::add-mask::'+lowerCookie.split('=')[1]) }
  check('lower_role_login',lowerLogin.status===200 && lowerSession.valid && /;\s*HttpOnly/i.test(lowerSession.setCookie) && /;\s*Secure/i.test(lowerSession.setCookie) && /;\s*SameSite=Strict/i.test(lowerSession.setCookie))
  cookie=lowerCookie
  phase='lower_me'
  const lowerMe=await req('/me')
  check('lower_role_me',lowerMe.status===200 && lowerMe.body.data?.role==='sale' && !lowerMe.body.data?.permissions?.includes('*'))
  phase='lower_catalogue'
  check('lower_role_catalogue_denied',(await req('/catalogue/summary')).status===403)
  phase='lower_catalogue_detail'
  check('lower_role_catalogue_detail_denied',(await req('/catalogue/options?brand=INAX&code=AC-514VAN')).status===403)
  phase='lower_user_list'
  check('lower_role_users_denied',(await req('/r/users')).status===403)
  phase='lower_user_detail'
  check('lower_role_user_detail_denied',(await req(`/r/users/${lowerUserId}`)).status===403)
  phase='lower_exceptions'
  check('lower_role_exceptions_denied',(await req('/catalogue/exceptions?state=open&page=1')).status===403)
  phase='lower_logout'
  check('lower_session_logout',(await req('/logout','POST',{})).status===200)
  lowerCookie=undefined
  cookie=adminCookie

  phase='browser'
  await browserUat()
  phase='fixture_deactivate'
  const inactive=await req(`/r/users/${lowerUserId}`,'PATCH',{input:{is_active:false}})
  check('synthetic_fixture_deactivated',inactive.status===200 && inactive.body.data?.is_active===false)
  report.status='PARTIAL_PASS'
} catch { report.failedPhase=phase }
finally {
  if (lowerCookie && adminCookie) {
    await cleanupCheck('lower_session_cleanup', async()=>{
      cookie=lowerCookie; phase='lower_session_cleanup'
      return (await req('/logout','POST',{})).status===200
    })
    lowerCookie=undefined
  }
  if (adminCookie && lowerUserEmail) {
    await cleanupCheck('synthetic_fixture_inactive', async()=>{
      cookie=adminCookie; phase='fixture_cleanup_lookup'
      let id=lowerUserId
      if (!id) {
        const found=await req('/r/users?'+new URLSearchParams({q:lowerUserEmail,page:1,limit:100}))
        id=found.body.data?.items?.find(row=>row.email===lowerUserEmail)?.id
      }
      if (!id) return true
      lowerUserId=Number(id)
      phase='fixture_cleanup'
      const current=await req(`/r/users/${lowerUserId}`)
      if (current.status!==200) return false
      if (current.body.data?.is_active===false) return true
      const disabled=await req(`/r/users/${lowerUserId}`,'PATCH',{input:{is_active:false}})
      return disabled.status===200 && disabled.body.data?.is_active===false
    })
  }
  if (adminCookie) {
    await cleanupCheck('admin_logout_and_revocation', async()=>{
      cookie=adminCookie; phase='logout'
      const out=await req('/logout','POST',{})
      phase='revoked'
      const revoked=await req('/me')
      return out.status===200 && revoked.status===401
    })
    cookie=undefined; adminCookie=undefined
  }
  if (accessVerified) {
    await cleanupCheck('policy_cleanup', async()=>{
      const items=await cfRead('/access/apps/'+APP+'/policies')
      const owned=items.filter(p=>p.name===policyName)
      for(const item of owned) await cf(`/access/apps/${APP}/policies/${item.id}`,'DELETE')
      return !(await cfRead('/access/apps/'+APP+'/policies')).some(p=>p.name===policyName)
    })
    await cleanupCheck('token_cleanup', async()=>{
      const items=await cfRead('/access/service_tokens?name='+encodeURIComponent(tokenName))
      const owned=items.filter(t=>t.name===tokenName)
      for(const item of owned) await cf('/access/service_tokens/'+item.id,'DELETE')
      return !(await cfRead('/access/service_tokens?name='+encodeURIComponent(tokenName))).some(t=>t.name===tokenName)
    })
  }
  if(before){
    await cleanupCheck('production_version_unchanged', async()=>before.versionId===(await readActiveProduction(cfRead)).versionId)
    await cleanupCheck('staging_unchanged', async()=>(await liveStagingSha(cfRead)).deploymentId===deploymentId)
  }
  mkdirSync(evidenceDir,{recursive:true,mode:0o700})
  writeFileSync(evidenceFile,JSON.stringify(report,null,2)+'\n',{mode:0o600})
  console.log(JSON.stringify(report))
  if(report.status==='FAIL')process.exitCode=1
}
