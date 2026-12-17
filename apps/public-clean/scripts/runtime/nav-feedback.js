/* Shared tap / navigation feedback (#696 round 2; Design Lab R02.1 local states, Owner GO 7730309678). Loaded first inside /a/header.js so every page has it before any runtime binds.
   - Press: on pointerdown the touched card / row / tab takes the approved Design Lab hover (active) state (visual only, cleared on cancel or scroll).
   - Pending: when a tap, click or Enter starts a navigation (or a list refresh) the chosen item is marked busy and the card/row takes the Design Lab hover (active) state; no overlay, page skeleton or global bar (R02.1).
     The marks are written synchronously in the click task, before the navigation request leaves, so the browser paints them while the response is pending.
   - Native link semantics are untouched: modified clicks, new tabs, middle click, download, target and keyboard all behave as before; nothing navigates on touchstart or scroll.
   - A second tap on the same target while it is pending is ignored for 2.5 s, then allowed again (retry); another target always wins. Nothing blocks the page.
   - Cleared on pageshow (bfcache / back), popstate, Escape and a 12 s safety timeout, so no stale busy state survives. */
(()=>{
if(window.DPGNav)return;
const SAME=2500,SAFETY=12000;
const css='/*__ACTIVE_CSS__*/'
 +'[data-dpg-pending]{cursor:progress}'
 /* The Design Lab active state replaces the browser's own tap rectangle on the same surfaces (touch browsers paint a flat tinted box over the tapped link). */
 +'.pl-card,.pl-card a,.pl-card button,.result-row,.discovery-row,.pl-cat,.pl-pager-btn,.p-choice,.group-label,[data-search]{-webkit-tap-highlight-color:transparent}'
 +'#dpg-nav-live{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}'
 /* Design Lab R02.1 local states (no full-page skeleton, overlay or global bar): refresh dims only the list it refreshes; a pending choice keeps its
    own control geometry; anything not verified for the chosen SKU (price, saving, voucher, subtotal, floating bar price) is a flat placeholder. */
 +'[data-dpg-stale]{opacity:.64;transition:opacity 180ms ease;pointer-events:none}[data-dpg-hold]{opacity:.5;pointer-events:none;cursor:progress}'
 +'[data-dpg-unverified]{color:transparent!important;text-shadow:none!important;background:#edf1f4!important;border-radius:3px!important;pointer-events:none!important}[data-dpg-unverified]>*{visibility:hidden!important}'
 +'[data-dpg-img-wait]{background-color:#edf1f4!important}'
 +'@media (prefers-reduced-motion:reduce){[data-dpg-stale]{transition:none}}';
const st=document.createElement('style');st.id='dpg-nav-css';st.textContent=css;(document.head||document.documentElement).append(st);
let live=null;const tokens=new Set();
const ensure=()=>{if(live&&live.isConnected)return;if(!document.body)return;live=document.createElement('div');live.id='dpg-nav-live';live.setAttribute('role','status');document.body.append(live)};
const paint=()=>{ensure();if(live)live.textContent=tokens.size>0?'Đang tải…':''};
const SURFACE='.pl-card,.result-row,.discovery-row,.pl-cat,.pl-pager-btn,.p-choice,.group-label';
const surface=el=>(el&&el.closest&&el.closest(SURFACE))||el;
function start(el,o){o=o||{};const box=surface(el);const t={el,box,url:o.url||'',t:Date.now(),nav:!!o.nav,timer:0};
  if(box){box.setAttribute('data-dpg-pending','');box.setAttribute('data-dpg-active','')}if(el&&el!==box)el.setAttribute('aria-busy','true');else if(box)box.setAttribute('aria-busy','true');
  tokens.add(t);t.timer=setTimeout(()=>end(t),o.timeout||SAFETY);paint();
  /* #696 final UAT: a real navigation into a Listing/PDP replaces the origin's main content in place with the destination preview (dest-preview.js). */
  if(t.nav&&window.DPGDestPreview){try{t.preview=DPGDestPreview.show(t.url,el)}catch{t.preview=false}}else if(t.nav)loadPreview();
  return t}
function end(t){if(!t||!tokens.delete(t))return;clearTimeout(t.timer);
  const keep=[...tokens].some(x=>x.box===t.box);if(!keep&&t.box){t.box.removeAttribute('data-dpg-pending');t.box.removeAttribute('aria-busy');if(t.box!==pressed)t.box.removeAttribute('data-dpg-active')}
  if(t.el&&t.el!==t.box&&![...tokens].some(x=>x.el===t.el))t.el.removeAttribute('aria-busy');
  if(t.preview&&![...tokens].some(x=>x.preview)&&window.DPGDestPreview)DPGDestPreview.restore();paint()}
const endNav=()=>{for(const t of [...tokens])if(t.nav)end(t)};
const endAll=()=>{for(const t of [...tokens])end(t)};
function duplicate(url){const now=Date.now();for(const t of tokens)if(t.nav&&t.url===url&&now-t.t<SAME)return true;return false}
/* Navigate (default location.assign) after the item is marked busy; returns false when it is the same pending target. */
function go(url,el,nav){const abs=new URL(url,location.href).href;if(duplicate(abs))return false;endNav();start(el,{nav:true,url:abs});(nav||(u=>location.assign(u)))(url);return true}

/* ---- pressed state ---- */
const PRESS='[data-pl-detail],.result-row,.discovery-row,.pl-cat,.pl-pager-btn,.p-choice,.group-label,[data-list],[data-type],[data-brand],[data-group-brand],nav a,#review-header a,.pl-grid a';
let pressed=null,pressTimer=0;
const unpress=()=>{clearTimeout(pressTimer);if(pressed){if(!pressed.hasAttribute('data-dpg-pending'))pressed.removeAttribute('data-dpg-active');pressed.removeAttribute('data-dpg-press');pressed=null}};
document.addEventListener('pointerdown',e=>{if(!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0))return;if(e.pointerType==='touch'||e.pointerType==='pen'){unpress();return}const hit=e.target.closest&&e.target.closest(PRESS);unpress();if(!hit||hit.disabled||hit.hasAttribute('aria-disabled'))return;
  const box=hit.matches('[data-pl-detail]')?(hit.closest('.pl-card')||hit):hit;pressed=box;box.setAttribute('data-dpg-press','');box.setAttribute('data-dpg-active','');pressTimer=setTimeout(unpress,SAFETY)},{capture:true,passive:true});
const release=()=>{clearTimeout(pressTimer);pressTimer=setTimeout(unpress,350)};
document.addEventListener('pointerup',release,{capture:true,passive:true});
document.addEventListener('pointercancel',unpress,{capture:true,passive:true});
window.addEventListener('scroll',unpress,{capture:true,passive:true});
window.addEventListener('dragstart',unpress,true);

/* ---- plain links ---- */
function linkUrl(e){if(e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return null;const a=e.target.closest&&e.target.closest('a[href]');if(!a)return null;if((a.target&&a.target!=='_self')||a.hasAttribute('download'))return null;
  let u;try{u=new URL(a.href,location.href)}catch{return null}if(!/^https?:$/.test(u.protocol)||u.origin!==location.origin)return null;if(u.pathname===location.pathname&&u.search===location.search)return null;return {a,url:u.href}}
/* R04 #698: product photo/name and pager numbers are real links (crawlable href). A plain left click keeps the instant in-page navigation (the delegated handlers
   call DPGNav.go / refresh the list); modified clicks and "open in new tab" keep native link behaviour and never reach those handlers. */
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[data-pl-detail],a[data-pl-page]');if(!a)return;if(e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||(a.target&&a.target!=='_self')){e.stopImmediatePropagation();return}e.preventDefault()},true);
document.addEventListener('click',e=>{const l=linkUrl(e);if(l&&duplicate(l.url)){e.preventDefault();e.stopImmediatePropagation()}},true);
window.addEventListener('click',e=>{if(e.defaultPrevented)return;const l=linkUrl(e);if(!l)return;endNav();unpress();start(l.a,{nav:true,url:l.url})});

/* ---- clearing ---- */
window.addEventListener('pageshow',()=>{endAll();unpress()});
window.addEventListener('popstate',()=>{endNav();unpress()});
/* Escape during a previewed navigation cancels it (the browser keeps the origin document) and puts the origin content back. */
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if([...tokens].some(x=>x.preview)){try{window.stop()}catch{}}endNav()});

/* ---- photos still loading (R02.1): only the slot of a verified photo that has not arrived yet shows the flat surface; the photo replaces it ---- */
const IMG_SLOT='#pdp-hero,.pl-photo';
const watchImg=img=>{if(!img||img.tagName!=='IMG'||img.complete||!img.getAttribute('src'))return;const slot=img.closest&&img.closest(IMG_SLOT);if(!slot)return;
  slot.setAttribute('data-dpg-img-wait','');const done=()=>{if(img.complete||!img.isConnected)slot.removeAttribute('data-dpg-img-wait')};img.addEventListener('load',done,{once:true});img.addEventListener('error',done,{once:true})};
new MutationObserver(ms=>{for(const m of ms){if(m.type==='attributes'){watchImg(m.target);continue}for(const n of m.addedNodes){if(n.nodeType!==1)continue;if(n.tagName==='IMG')watchImg(n);else if(n.querySelector&&n.querySelector('img'))for(const i of n.querySelectorAll(IMG_SLOT.split(',').map(x=>x+' img').join(',')))watchImg(i)}}})
  .observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['src']});

/* ---- destination preview module: fetched once at idle after load, or at the first navigation intent (never on the critical path) ---- */
let pvLoading=false;
function loadPreview(){if(pvLoading||window.DPGDestPreview)return;pvLoading=true;const s=document.createElement('script');s.src='/a/dest-preview.js';s.async=true;s.fetchPriority='low';s.onerror=()=>{pvLoading=false;s.remove()};(document.head||document.documentElement).append(s)}
const idle=window.requestIdleCallback||(f=>setTimeout(f,1200));
/* after the document is parsed (not after every image: the load event can come seconds later), at idle time, low fetch priority */
if(document.readyState!=='loading')idle(loadPreview,{timeout:1500});else document.addEventListener('DOMContentLoaded',()=>idle(loadPreview,{timeout:1500}),{once:true});
document.addEventListener('pointerdown',e=>{if(e.target.closest&&e.target.closest('a[href],[data-pl-detail],.result-row,[data-search],[data-menu],[data-list]'))loadPreview()},{capture:true,passive:true});

window.DPGNav=Object.freeze({go,start,end,endNav,pending:()=>tokens.size});
})();
