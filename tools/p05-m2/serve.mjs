import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { exactMatches, makeCatalogue, normalizeCode, offlineCatalogue, readTestCatalogue } from './catalogue.mjs'
import { createEnvironmentWorker, hasAdminPath } from '../../apps/environment-worker/dispatch.mjs'
import { readTestSample } from './test-sample.mjs'
import { compose } from './compose.mjs'

const revision = 'a1db4ad6eb7a0ac0a8cec1d3894bd5fd6a1a8b96'
const design = resolve(process.env.P05_DESIGN_DIR ?? '../dongphugia-design')
const port = Number(process.env.P05_PORT ?? 4173)
const listenOrigin = 'http://127.0.0.1:' + port
const adminPort = Number(process.env.P05_ADMIN_PORT)
const adminAsset = path => /^\/(?:assets|_next|cl06)\//.test(path)
const adminProxy = {
  fetch(request) {
    const url = new URL(request.url)
    if (url.pathname !== '/admin' && url.pathname !== '/admin/' && !adminAsset(url.pathname)) {
      return new Response('Không có route Admin mô phỏng này.', { status: 404 })
    }
    const upstream = new URL('http://127.0.0.1:' + adminPort)
    upstream.pathname = url.pathname
    upstream.search = url.search
    return fetch(upstream, { method: request.method, redirect: 'manual' })
  },
}
const mount = createEnvironmentWorker({
  publicWorker: { fetch: () => new Response(null, { status: 404 }) },
  adminWorker: adminProxy,
})
const mountEnv = {
  APP_ENV: 'preview', APP_ORIGIN: listenOrigin, PREVIEW_NOINDEX: 'true', BUILD_SOURCE_SHA: revision,
  ASSETS: { fetch: request => adminAsset(new URL(request.url).pathname) ? adminProxy.fetch(request) : new Response(null, { status: 404 }) },
}

const git = (...args) => execFileSync('git', ['-C', design, ...args], { maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })
const paths = new Set(git('ls-tree', '-r', '--name-only', revision, 'site').toString().trim().split('\n'))
const cache = new Map()
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.jpeg': 'image/jpeg',
}

let data = makeCatalogue(offlineCatalogue, 'fixture')
let capturedAt
const samplePath = process.env.P05_CA_TEST_SAMPLE
if (samplePath) {
  try {
    if (process.env.P05_CA_TEST_READER) throw new Error('Conflicting CA sources')
    const sample = readTestSample(readFileSync(samplePath, 'utf8'))
    data = makeCatalogue(sample.options, 'test-snapshot')
    capturedAt = sample.capturedAt
  } catch {
    console.error('CA TEST sample unavailable.')
    data = makeCatalogue([], 'unavailable')
  }
} else if (process.env.P05_CA_TEST_READER) {
  try {
    data = makeCatalogue(await readTestCatalogue(process.env.P05_CA_TEST_READER), 'test-read')
  } catch {
    console.error('CA adapter unavailable; no underlying connection details emitted.')
    data = makeCatalogue([], 'unavailable')
  }
}

const notice = {
  'fixture': 'Mô phỏng M2 · Giá và giao dịch chỉ áp dụng cho SKU mẫu M2. Mã Pilot50 theo biên bản TEST.',
  'test-snapshot': 'M2 · Mẫu CA TEST qua MCP · ' + capturedAt + ' · Giao dịch không khả dụng.',
  'test-read': 'M2 · Dữ liệu đối chiếu chỉ đọc từ CA TEST. Giao dịch không khả dụng.',
  'unavailable': 'M2 · Nguồn CA TEST hiện không khả dụng.',
}[data.status]

const commercePolicy = readFileSync(new URL('./commerce-policy.js', import.meta.url));
const browserSource = `(() => {
  const data = ${JSON.stringify({ ...data, notice }).replaceAll('<', '\\u003c')};
  const normalizeCode = ${normalizeCode.toString()};
  const exactMatches = ${exactMatches.toString()};
  data.exact = (query, options=data.options) => exactMatches(options,query);
  data.url = value => {
    const hit = typeof value==='string' ? data.exact(value) : [value];
    return hit.length===1?'/patterns/product-detail/index.html?key='+encodeURIComponent(hit[0].key):null;
  };
  window.P05Catalogue=Object.freeze(data);
  document.addEventListener('click',event=>{
    const button=event.target.closest('button[data-product]');
    if(!button)return;
    const option=data.options.find(row=>row.key===button.dataset.product);
    if(option){event.stopImmediatePropagation();location.assign(data.url(option))}
  },true);
  window.addEventListener('DOMContentLoaded',()=>{
    const header=document.getElementById('review-header');
    if(!header)return;
    const status=document.createElement('p');
    status.setAttribute('role','status');
    status.textContent=data.notice;
    header.after(status);
  });
})();`

createServer(async (request, response) => {
  response.setHeader('X-Robots-Tag', 'noindex, nofollow')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  const url = new URL(request.url, listenOrigin)
  if (adminPort && (hasAdminPath(url.pathname) || adminAsset(url.pathname))) {
    try {
      const req = new Request(listenOrigin + url.pathname + url.search, { method: request.method })
      const result = await mount.fetch(req, mountEnv)
      for (const key of ['content-type', 'x-robots-tag', 'x-dpg-app', 'x-dpg-authentication', 'allow', 'location']) {
        if (result.headers.has(key)) response.setHeader(key, result.headers.get(key))
      }
      response.writeHead(result.status).end(Buffer.from(await result.arrayBuffer()))
    } catch {
      response.writeHead(503).end('Admin runtime mô phỏng không khả dụng.')
    }
    return
  }
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'")
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405).end()
    return
  }
  try {
    const path = decodeURIComponent(url.pathname)
    if (path === '/') {
      response.writeHead(302, { Location: '/patterns/home/index.html' }).end()
      return
    }
    if (path === '/m2/catalogue.js') {
      response.writeHead(200, { 'Content-Type': types['.js'] }).end(request.method === 'GET' ? browserSource : undefined)
      return
    }
    if (path === '/m2/commerce-policy.js') {
      response.writeHead(200, { 'Content-Type': types['.js'] }).end(request.method === 'GET' ? commercePolicy : undefined)
      return
    }
    if (data.status !== 'fixture' && /^\/patterns\/(shopping-cart|checkout|quotation|order-tracking)(?:\/|$)/.test(path)) {
      response.writeHead(404, { 'Content-Type': types['.html'] }).end('Giao dịch chỉ khả dụng trong phiên mô phỏng M2.')
      return
    }
    const file = 'site' + path + (path.endsWith('/') ? 'index.html' : '')
    if (!paths.has(file)) {
      response.writeHead(404).end('Không khả dụng trong prototype M2.')
      return
    }
    if (!cache.has(file)) {
      const bytes = git('show', revision + ':' + file)
      cache.set(file, ['.html', '.js'].includes(extname(file)) ? compose(file, bytes.toString()) : bytes)
    }
    response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' })
      .end(request.method === 'GET' ? cache.get(file) : undefined)
  } catch (error) {
    console.error(error.message)
    response.writeHead(500).end('Không thể tải màn hình M2.')
  }
}).listen(port, '127.0.0.1', () => console.log(`M2 prototype http://127.0.0.1:${port} (${data.status})`))
