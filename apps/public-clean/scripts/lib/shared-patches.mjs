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
  // Live search (#696 B-hybrid, D11/D12): keep the approved UI/rendering. Every keystroke (also during Vietnamese composition) shows the verified
  // local matches of the public index at once (identity only: no price, voucher, availability or image); the authoritative /api/search answer
  // follows ~300 ms after typing/composition settles and always wins (prices, photos). A newer keystroke aborts the request in flight and the seq
  // drops any late answer; answers are memoised per page for 60 s (the server freshness window), at most 30 queries. No skeleton, spinner or global
  // cue while typing; "no result" only once the server confirms it; on error/offline the local rows stay with a contextual retry.
  js = must(js, `<button class="result-row product" data-product="'+esc(p.sku)+'">`, `<button class="result-row product"'+(p.local?' data-dpg-local':'')+' data-product="'+esc(p.sku)+'">`, 1, 'local row mark')
  js = must(js, `<span class="price">'+money(p.price)+'</span>'+(p.old>p.price?'<span class="old">'+money(p.old)+'</span>':'')+'`,
    `'+(p.local?'<span class="price dpg-price-slot" aria-hidden="true">&nbsp;</span>':p.price==null?'<span class="price">Liên hệ báo giá</span>':'<span class="price">'+money(p.price)+'</span>'+(p.old>p.price?'<span class="old">'+money(p.old)+'</span>':''))+'`, 1, 'local price slot')
  js = must(js, `input.addEventListener('input',()=>{query=input.value;if(!composing)renderResults()});`, `input.addEventListener('input',()=>{query=input.value;if(!composing)renderResults();else __dpgCompose()});`, 1, 'compose local')
  js = must(js, 'function renderResults(){', `/* #696 final UAT: a navigation into a Listing/PDP closes the panel at once (no animation, no focus return) so the destination preview shows in place. */
const __dpgGo=(u,el)=>{if(window.DPGNav&&window.DPGDestPreview&&DPGDestPreview.kindOf(u)&&layer.open){try{close(false,false)}catch{}}return window.DPGNav?DPGNav.go(u,el):location.assign(u)};
let __dpgSeq=0,__dpgTimer=0,__dpgAbort=null;const __dpgMemo=new Map();const __DPG_REFINE_MS=300;
function __dpgStop(){if(__dpgAbort){__dpgAbort.abort();__dpgAbort=null}}
const __dpgSug=()=>document.getElementById('suggest');
/* #696 D12 state of the CURRENT text on #suggest[data-search-state]: idle (<2 chars) · local (verified public identity, no price/image) · refining (waiting for the server, nothing new to show) · verified · empty (server-confirmed only) · error / offline (local rows kept, contextual retry). */
function __dpgState(st){const s=__dpgSug(),stt=document.getElementById('search-status');if(!s)return;s.dataset.searchState=st;s.setAttribute('aria-busy',String(st==='refining'||st==='local'));if(st!=='refining')s.style.minHeight='';
if(st==='local'&&stt)stt.textContent='Gợi ý từ danh mục, đang cập nhật giá';else if(st==='refining'&&stt)stt.textContent='Đang tìm kiếm…';
else if(st==='error'||st==='offline'){const off=st==='offline',msg=off?'Bạn đang ngoại tuyến':'Chưa thể tìm lúc này';s.querySelector('.dpg-search-note')?.remove();
 if(s.querySelector('.result-row.product[data-dpg-local]'))s.insertAdjacentHTML('afterbegin','<div class="dpg-search-note">'+(off?'Đang ngoại tuyến · chưa cập nhật giá và ảnh.':'Chưa cập nhật được giá và ảnh.')+' <button type="button" class="link" data-dpg-search-retry>Thử lại</button></div>');
 else{s.style.minHeight='';s.innerHTML='<div class="empty-state"><strong>'+msg+'</strong><p>Kiểm tra kết nối rồi thử lại.</p><button type="button" class="link" data-dpg-search-retry>Thử lại →</button></div>'}
 if(stt)stt.textContent=msg}}
/* Nothing verified to show yet for this text: keep the panel's height, show nothing misleading (never the previous text's rows, never "no result"). */
function __dpgHold(){const s=__dpgSug();if(!s)return;if(s.dataset.searchState!=='refining')s.style.minHeight=s.offsetHeight+'px';s.innerHTML='<div class="results"></div>'}
function __dpgShow(items){searchFixtures=items;renderResultsInner()}
function __dpgIdle(){const q0=query;query='';renderResultsInner();query=q0;const c=document.getElementById('clear');if(c)c.hidden=!q0.trim()}
function __dpgShowLocal(n){const L=window.DPGSearchLocal,items=L?L.query(n,24):null;
 if(items&&items.length){__dpgShow(items);if(!__dpgSug()?.querySelector('.empty-state')){__dpgState('local');return}}
 __dpgHold();__dpgState('refining');
 if(!items&&L)L.onReady(()=>{if(query.trim()===n&&__dpgSug()?.dataset.searchState==='refining'){const it=L.query(n,24);if(it&&it.length){__dpgShow(it);if(!__dpgSug().querySelector('.empty-state'))__dpgState('local');else{__dpgHold();__dpgState('refining')}}}})}
async function __dpgRefine(n,seq){__dpgStop();if(navigator.onLine===false){if(seq===__dpgSeq)__dpgState('offline');return}
 const ac=typeof AbortController==='function'?new AbortController():null;__dpgAbort=ac;
 try{const r=await fetch('/api/search?q='+encodeURIComponent(n),{headers:{accept:'application/json'},signal:ac?ac.signal:undefined});if(!r.ok)throw new Error('HTTP '+r.status);const d=await r.json();if(!Array.isArray(d.items))throw new Error('shape');
  __dpgMemo.delete(n);if(__dpgMemo.size>=30)__dpgMemo.delete(__dpgMemo.keys().next().value);__dpgMemo.set(n,{t:Date.now(),items:d.items});
  if(seq!==__dpgSeq)return;__dpgShow(d.items);__dpgState(__dpgSug()?.querySelector('.empty-state')?'empty':'verified')}
 catch(err){if(err&&err.name==='AbortError')return;if(seq===__dpgSeq)__dpgState(navigator.onLine===false?'offline':'error')}finally{if(__dpgAbort===ac)__dpgAbort=null}}
/* Composition (Telex/VNI): local matches follow every intermediate value; the server is asked only after compositionend (renderResults). */
function __dpgCompose(){const n=query.trim();++__dpgSeq;clearTimeout(__dpgTimer);__dpgStop();const c=document.getElementById('clear');if(c)c.hidden=!n;if(n.length<2){__dpgIdle();__dpgState('idle');return}__dpgShowLocal(n)}
document.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('[data-dpg-search-retry]')){__dpgMemo.delete(query.trim());renderResults()}});
function renderResults(){const n=query.trim();clearTimeout(__dpgTimer);const seq=++__dpgSeq;if(n.length<2){__dpgStop();__dpgIdle();__dpgState('idle');return}
 const m=__dpgMemo.get(n);if(m&&Date.now()-m.t<60000){__dpgStop();__dpgShow(m.items);__dpgState(__dpgSug()?.querySelector('.empty-state')?'empty':'verified');return}
 __dpgShowLocal(n);if(window.DPGSearchLocal&&!DPGSearchLocal.ready())DPGSearchLocal.load();
 __dpgTimer=setTimeout(()=>__dpgRefine(n,seq),__DPG_REFINE_MS)}
function renderResultsInner(){`, 1, 'live search')
  for (const [a, b] of [['Không tìm thấy kết quả trong dữ liệu mẫu', 'Không tìm thấy kết quả'], ['sản phẩm mẫu, ', 'sản phẩm, '], ['Không có kết quả mẫu', 'Không có kết quả']]) js = must(js, a, b, 1, a)
  return js
}

/** Product Card renderer: identical except asset paths. */
// R04 #698 A1: the card's photo and name are real links (crawlable /san-pham/<code> href) instead of buttons. Markup, classes, data attributes and the
// delegated click handlers stay the same; a plain click is intercepted by nav-feedback.js (instant navigation), modified clicks stay native.
const CARD_LINK_CSS = '#pl a.pl-photo,#pl a.pl-name,#pdp a.pl-photo,#pdp a.pl-name,a.pl-photo,a.pl-name{text-decoration:none;box-sizing:border-box;cursor:pointer;-webkit-user-drag:none}a.pl-photo{color:buttontext}#pdp-related a.pl-name{padding:1px 6px;color:var(--dpg-component-color-product-name,#282E30)}#pdp-related a.pl-photo{min-height:44px;padding:1px 6px}'
export const patchProductCard = js => {
  js = must(rewriteJsPaths(js), `data-pl-code="'+html(o.code)+'" aria-label=`, `data-pl-code="'+html(o.code)+'" data-pl-sku="'+html(o.skuId||'')+'" aria-label=`, 1, 'card action sku')
  js = must(js, `<button class="pl-photo" type="button" data-pl-detail="'+html(p.id)+'"`, `<a class="pl-photo" href="/san-pham/'+encodeURIComponent(o.code)+'" data-pl-detail="'+html(p.id)+'"`, 1, 'card photo link')
  js = must(js, `</button>'+(hasCTA?'<button class="pl-touch"`, `</a>'+(hasCTA?'<button class="pl-touch"`, 1, 'card photo link close')
  js = must(js, `<button type="button" class="pl-name" data-pl-detail="'+html(p.id)+'"`, `<a class="pl-name" href="/san-pham/'+encodeURIComponent(o.code)+'" data-pl-detail="'+html(p.id)+'"`, 1, 'card name link')
  js = must(js, `</span></button><div class="pl-spec">`, `</span></a><div class="pl-spec">`, 1, 'card name link close')
  return js + `\n;(()=>{if(typeof document==='undefined'||document.getElementById('dpg-card-link-css'))return;const s=document.createElement('style');s.id='dpg-card-link-css';s.textContent=${JSON.stringify(CARD_LINK_CSS)};(document.head||document.documentElement).append(s)})()\n`
}

/** Public shell footer/contact runtime: real PDP route lookup. */
export function patchShell(js) {
  return must(js, /window\.DPGPreviewRoutes=Object\.freeze\(\{pdpUrl:sku=>pdpSkus\.has\(sku\)\?'[^']*'\+encodeURIComponent\(sku\):null\}\)/, `window.DPGPreviewRoutes=Object.freeze({pdpUrl:sku=>sku?'/san-pham/'+encodeURIComponent(sku):null})`, 1, 'shell routes')
}
