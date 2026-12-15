import { must, replaceLiteral, rewriteJsPaths } from './transform.mjs'

// Real facet values mapped to the Design Lab "context" entries of the header menu (T01/T02 only).
export const CONTEXT_ROUTES = {
  'T01/one_piece': ['T01', 'install_form', ['mot_khoi']], 'T01/two_piece': ['T01', 'install_form', ['hai_khoi']],
  'T01/wall_hung': ['T01', 'install_form', ['treo_tuong']], 'T01/integrated': ['T01', 'install_form', ['thong_minh']],
  'T02/standard': ['T02', 'seat_kind', ['dong_em', 'dong_thuong']], 'T02/mechanical': ['T02', 'seat_kind', ['rua_co']],
  'T02/electronic': ['T02', 'seat_kind', ['dien_tu']],
}

/** Header/search runtime shared by all pages (header.js and the identical inline copies). */
export function patchHeader(js) {
  js = rewriteJsPaths(js)
  // The Design Lab footer with the "restore announcement" button is not shipped (stray text + blank band after the footer on iPad); the hook stays null-safe.
  js = must(js, "$('#restore-announcement').addEventListener('click',restoreAnnouncement);", "$('#restore-announcement')?.addEventListener('click',restoreAnnouncement);", 1, 'restore announcement hook')
  js = replaceLiteral(js, 'const searchFixtures=', '[]')
  js = js.replace('const searchFixtures=[]', 'let searchFixtures=[]')
  js = replaceLiteral(js, 'const searchMedia=', '{}')
  // Product image comes from the live row, not a curated path map.
  js = must(js, `const image=searchMedia[p.sku]?'<img class="search-photo" src="https://dpg-products.b-cdn.net/'+esc(searchMedia[p.sku])+'" alt=""`, `const image=p.image?'<img class="search-photo" src="'+esc(p.image)+'" alt=""`, 1, 'search image')
  // #709: the editorial slot shows the approved official TOTO Vietnam image of the active group (decorative: the group name stays in the aside label).
  // The photo is edge to edge: the column keeps `scrollbar-gutter:stable` for classic scrollbars, which left a 15 px strip beside the image (Staging QA, 1440).
  js = must(js, `<aside class="collection editorial" aria-label="Hình ảnh '+esc(g.label)+'">`, `<aside class="collection editorial" style="scrollbar-gutter:auto" aria-label="Hình ảnh '+esc(g.label)+'">`, 1, 'menu editorial gutter')
  js = must(js, `<div class="editorial-placeholder"><span>Ảnh editorial</span><small>'+esc(g.label)+'</small><small>Chờ tài sản xác minh</small></div></aside>'`,
    `<img class="editorial-photo" src="/images/menu/'+esc(g.id)+'.webp" width="600" height="1000" alt="" decoding="async"></aside>'`, 1, 'menu editorial image')
  // Navigation: real routes instead of mock "destination" panels.
  js = must(js, `const u=new URL('../unified-listing-uh02-r02/',location.href);u.searchParams.set('gn',a.list);if(layer.open&&mode==='menu'&&selectedBrands.length)u.searchParams.set('gn-brand',selectedBrands.join(','));location.assign(u.href);return`,
    `const u=new URL('/danh-muc/'+encodeURIComponent(a.list),location.origin);if(layer.open&&mode==='menu'&&selectedBrands.length===1)u.searchParams.set('brand',selectedBrands[0]);__dpgGo(u.href,t);return`, 1, 'list nav')
  js = must(js, /else if\('type'in a\)\{const x=lookup\(a\.type\);if\(x\)destination\(.*?\)\}else if\('series'in a\)\{destination\(.*?\)\}else if\('product'in a\)/s,
    `else if('type'in a){const ctx=window.DPG_CONTEXTS&&window.DPG_CONTEXTS[a.type];const u=new URL('/danh-muc/'+encodeURIComponent(ctx?ctx[0]:a.type),location.origin);if(ctx)for(const v of ctx[2])u.searchParams.append('f.'+ctx[1],v);if(layer.open&&mode==='menu'&&selectedBrands.length===1)u.searchParams.set('brand',selectedBrands[0]);__dpgGo(u.href,t)}else if('product'in a)`, 1, 'type nav')
  js = must(js, /else if\('groupBrand'in a\)\{const g=group\(selected\);destination\(.*?\)\}else if\('filterBrand'in a\)/s,
    `else if('groupBrand'in a){const g=group(selected);__dpgGo('/danh-muc/'+encodeURIComponent(g.id)+'?brand='+encodeURIComponent(a.groupBrand),t)}else if('filterBrand'in a)`, 1, 'group brand nav')
  js = must(js, /else if\('product'in a\)\{const p=searchFixtures\.find\(x=>x\.sku===a\.product\);if\(p\)\{.*?\}\}else if\('brand'in a\)\{.*?\}else if\('dismissSearch'in a\)/s,
    `else if('product'in a){__dpgGo('/san-pham/'+encodeURIComponent(a.product),t)}else if('brand'in a){if(['TOTO','INAX'].includes(a.brand))__dpgGo('/thuong-hieu/'+encodeURIComponent(a.brand),t)}else if('dismissSearch'in a)`, 1, 'product/brand nav')
  js = must(js, /function showResults\(q\)\{.*?\}\n/s, `function showResults(q){__dpgGo('/tim-kiem?q='+encodeURIComponent(q.trim()),document.querySelector('.search-form-row')||document.getElementById('search-form'))}\n`, 1, 'showResults')
  // Live search: keep the approved UI/rendering, replace the fixture source with the read-only API.
  // #696: 180 ms debounce kept; a newer keystroke aborts the request in flight (seq still drops any late answer), and answers are memoised per page
  // for 60 s (the server freshness window), at most 30 queries, so retyping or deleting back to an earlier query costs no request.
  js = must(js, 'function renderResults(){', `const __dpgGo=(u,el)=>window.DPGNav?DPGNav.go(u,el):location.assign(u);
let __dpgSeq=0,__dpgTimer=0,__dpgAbort=null;const __dpgMemo=new Map();
function __dpgStop(){if(__dpgAbort){__dpgAbort.abort();__dpgAbort=null}}
/* #696 round 2: the suggestion list always says which state it is in for the CURRENT query: loading (quiet Glacier placeholders in the result-row geometry; old rows are never shown as the new answer), results, empty or error with retry. */
function __dpgPhase(ph,n){const s=document.getElementById('suggest'),st=document.getElementById('search-status');if(!s)return;s.setAttribute('aria-busy',String(ph==='loading'));
if(ph==='loading'){const rows=Math.max(2,Math.min(5,s.querySelectorAll('.result-row.product').length||3));s.innerHTML='<div class="results"><section class="results-group product-results" aria-hidden="true"><p class="small-head dpg-sk-bone"></p>'+Array.from({length:rows},()=>'<div class="result-row product dpg-skel-row"><span class="search-thumb dpg-sk-bone"></span><span class="product-copy"><span class="sku dpg-sk-bone dpg-line" style="width:38%"></span><span class="name result-meta dpg-sk-bone dpg-line" style="width:84%"></span><span class="result-meta dpg-sk-bone dpg-line" style="width:30%"></span></span></div>').join('')+'</section></div>';if(st)st.textContent='Đang tìm kiếm…'}
else if(ph==='error'){const e=s.querySelector('.empty-state');const html='<strong>Chưa thể tìm lúc này</strong><p>Kiểm tra kết nối rồi thử lại.</p><button type="button" class="link" data-dpg-search-retry>Thử lại →</button>';if(e){e.innerHTML=html}else s.insertAdjacentHTML('afterbegin','<div class="empty-state">'+html+'</div>');if(st)st.textContent='Không thể tìm kiếm lúc này'}}
document.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('[data-dpg-search-retry]')){__dpgMemo.delete(query.trim());renderResults()}});
function renderResults(){renderResultsInner();const n=query.trim();clearTimeout(__dpgTimer);const seq=++__dpgSeq;if(n.length<2){__dpgStop();__dpgPhase('idle',n);return}const m=__dpgMemo.get(n);if(m&&Date.now()-m.t<60000){__dpgStop();searchFixtures=m.items;renderResultsInner();__dpgPhase('ready',n);return}__dpgPhase('loading',n);__dpgTimer=setTimeout(async()=>{__dpgStop();const ac=typeof AbortController==='function'?new AbortController():null;__dpgAbort=ac;try{const r=await fetch('/api/search?q='+encodeURIComponent(n),{headers:{accept:'application/json'},signal:ac?ac.signal:undefined});if(!r.ok)throw new Error('HTTP '+r.status);const d=await r.json();if(!Array.isArray(d.items))throw new Error('shape');__dpgMemo.delete(n);if(__dpgMemo.size>=30)__dpgMemo.delete(__dpgMemo.keys().next().value);__dpgMemo.set(n,{t:Date.now(),items:d.items});if(seq!==__dpgSeq)return;searchFixtures=d.items;renderResultsInner();__dpgPhase('ready',n)}catch(err){if(err&&err.name==='AbortError')return;if(seq===__dpgSeq)__dpgPhase('error',n)}finally{if(__dpgAbort===ac)__dpgAbort=null}},180)}
function renderResultsInner(){`, 1, 'live search')
  for (const [a, b] of [['Không tìm thấy kết quả trong dữ liệu mẫu', 'Không tìm thấy kết quả'], ['sản phẩm mẫu, ', 'sản phẩm, '], ['Không có kết quả mẫu', 'Không có kết quả']]) js = must(js, a, b, 1, a)
  return js
}

/** Product Card renderer: identical except asset paths. */
export const patchProductCard = js => must(rewriteJsPaths(js), `data-pl-code="'+html(o.code)+'" aria-label=`, `data-pl-code="'+html(o.code)+'" data-pl-sku="'+html(o.skuId||'')+'" aria-label=`, 1, 'card action sku')

/** Public shell footer/contact runtime: real PDP route lookup. */
export function patchShell(js) {
  return must(js, /window\.DPGPreviewRoutes=Object\.freeze\(\{pdpUrl:sku=>pdpSkus\.has\(sku\)\?'[^']*'\+encodeURIComponent\(sku\):null\}\)/, `window.DPGPreviewRoutes=Object.freeze({pdpUrl:sku=>sku?'/san-pham/'+encodeURIComponent(sku):null})`, 1, 'shell routes')
}
