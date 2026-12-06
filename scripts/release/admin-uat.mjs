import { writeFileSync } from 'node:fs'
import { github, cloudflare, liveStagingSha, isCombinedStagingIdentity, DEFAULT_REPOSITORY, SHA, readActiveProduction } from './lib.mjs'
import { lockStatus } from './staging-lock.mjs'
import { isAllowedReleaseActor, loadPolicy } from './governance-policy.mjs'

const ORIGIN = 'https://staging-dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev'
const ACCOUNT = 'd54f3402b9d112ab64d6135e0e3f1fb1'
const APP = '8f9650b6-faf3-4673-8e1c-70f297648ada'
const WORKER = 'e50647603f1b4e73bed14e2e79c15d26'
const sha = process.env.UAT_SOURCE_SHA
const issue = process.env.UAT_ISSUE
const report = { contract: 'dpg:admin-uat:v1', sourceSha: sha, checks: {}, status: 'FAIL', residual: ['authenticated lower-role denial', 'synthetic mutation and audit', 'visual browser UAT'] }
let phase = 'preflight', token, policyId, cookie, accessVerified = false, before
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
async function req(path, method='GET', body, useSession=true) {
  const r = await fetch(ORIGIN+'/admin-next/api'+path, {
    method, redirect:'manual', signal:AbortSignal.timeout(20000),
    headers:{ 'CF-Access-Client-Id':token.client_id,'CF-Access-Client-Secret':token.client_secret,
      ...(useSession && cookie ? {cookie} : {}), ...(method==='POST' ? {origin:ORIGIN,'content-type':'application/json'} : {}) },
    ...(body ? {body:JSON.stringify(body)} : {})
  })
  check('source_'+phase, r.headers.get('x-dpg-source-sha')===sha)
  return {status:r.status, body:await r.json(), cookies:r.headers.getSetCookie()}
}
try {
  check('identity', process.env.GITHUB_REPOSITORY===DEFAULT_REPOSITORY && process.env.GITHUB_REF==='refs/heads/main' && isAllowedReleaseActor(process.env.GITHUB_ACTOR,loadPolicy()) && SHA.test(sha ?? '') && /^[1-9][0-9]*$/.test(issue ?? ''))
  check('credentials_configured', Boolean(process.env.TEST_ADMIN_EMAIL && process.env.TEST_ADMIN_PASSWORD))
  const lock = await lockStatus(gh,{requestIssue:issue,candidateSha:sha})
  check('lock',lock.state==='held' && lock.allowed)
  const live = await liveStagingSha(cfRead)
  check('live_identity',isCombinedStagingIdentity(live,sha))
  report.deploymentId=live.deploymentId
  before=await readActiveProduction(cfRead)
  const app=await cfRead('/access/apps/'+APP)
  check('access_scope', Array.isArray(app.destinations) && app.destinations.length===1 && app.destinations[0].type==='preview_worker' && app.destinations[0].worker_id===WORKER && Array.isArray(app.policies) && !app.policies.some(p=>p.decision==='bypass'))
  accessVerified=true
  phase='access'
  token=await cf('/access/service_tokens','POST',{name:'admin-uat-'+process.env.GITHUB_RUN_ID+'-'+process.env.GITHUB_RUN_ATTEMPT,duration:'1h'})
  check('access_token',Boolean(token.id && token.client_id && token.client_secret))
  console.log('::add-mask::'+token.client_id); console.log('::add-mask::'+token.client_secret)
  const policies=await cfRead('/access/apps/'+APP+'/policies')
  const p=await cf('/access/apps/'+APP+'/policies','POST',{name:'Admin UAT '+process.env.GITHUB_RUN_ID,decision:'non_identity',precedence:Math.max(1,...policies.map(p=>Number(p.precedence)||0))+1,session_duration:'1h',include:[{service_token:{token_id:token.id}}],exclude:[],require:[]})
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
  const session=login.cookies.find(x=>x.startsWith('dpg-admin-session='))
  if(session && /^dpg-admin-session=[0-9a-f]{64};/i.test(session)) cookie=session.split(';')[0]
  check('login',login.status===200 && Boolean(cookie))
  console.log('::add-mask::'+cookie.split('=')[1])
  check('cookie_security', /;\s*HttpOnly/i.test(session)&&/;\s*Secure/i.test(session)&&/;\s*SameSite=Strict/i.test(session))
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
  const ex=await req('/catalogue/exceptions?state=open&limit=1')
  check('exceptions',ex.status===200 && Array.isArray(ex.body.data?.items) && Number.isFinite(Number(ex.body.data.total)))
  phase='dev_managed'
  check('dev_managed_denied',(await req('/r/brands')).status===403)
  phase='invalid_mutation'
  check('invalid_mutation_denied',(await req('/catalogue/exceptions/state','POST',{})).status===400)
  report.status='PARTIAL_PASS'
} catch { report.failedPhase=phase }
finally {
  if(cookie){
    try{
      phase='logout'
      const out=await req('/logout','POST',{})
      check('logout',out.status===200)
      phase='revoked'
      check('session_revoked',(await req('/me')).status===401)
    }catch{report.status='FAIL';report.failedPhase=phase}
    cookie=undefined
  }
  if(accessVerified){
    try{if(policyId) await cf('/access/apps/'+APP+'/policies/'+policyId,'DELETE'); report.checks.policy_cleanup='PASS'}catch{report.checks.policy_cleanup='FAIL';report.status='FAIL'}
    try{if(token?.id) await cf('/access/service_tokens/'+token.id,'DELETE');report.checks.token_cleanup='PASS'}catch{report.checks.token_cleanup='FAIL';report.status='FAIL'}
  }
  if(before){
    try{check('production_version_unchanged',before.versionId===(await readActiveProduction(cfRead)).versionId);check('staging_unchanged',(await liveStagingSha(cfRead)).deploymentId===report.deploymentId)}catch{report.status='FAIL'}
  }
  writeFileSync(process.env.UAT_EVIDENCE_FILE,JSON.stringify(report,null,2)+'\n',{mode:0o600})
  console.log(JSON.stringify(report))
  if(report.status==='FAIL')process.exitCode=1
}
