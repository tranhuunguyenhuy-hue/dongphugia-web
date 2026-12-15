/* Shared tap / navigation feedback (#696 round 2). Loaded first inside /a/header.js so every page has it before any runtime binds.
   - Press: on pointerdown the touched card / row / tab takes the approved Design Lab hover (active) state (visual only, cleared on cancel or scroll).
   - Pending: when a tap, click or Enter starts a navigation (or a list refresh) the chosen item is marked busy and the card/row takes the Design Lab hover (active) state and a compact Glacier line shows on the header edge.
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
 /* Compact transition cue: the Design Lab 2 px Glacier progress line (ff-progress: same track, segment and 900 ms ease), living on the header's lower edge. */
 +'.dpg-nav-cue{position:absolute;left:0;right:0;bottom:0;height:2px;overflow:hidden;pointer-events:none;z-index:5;background:var(--dpg-primitive-color-palette-glacier-50,#EAF2FC)}.dpg-nav-cue[hidden]{display:none}.dpg-nav-cue.is-fixed{position:fixed;top:0;bottom:auto;z-index:2147483000}'
 +'.dpg-nav-cue::after{content:"";display:block;width:35%;height:100%;background:var(--dpg-primitive-color-palette-glacier-500,#245FAD);animation:dpg-cue 900ms ease-in-out infinite alternate}@keyframes dpg-cue{from{transform:translateX(0)}to{transform:translateX(185%)}}'
 +'@media (prefers-reduced-motion:reduce){.dpg-nav-cue::after{animation:none}.dpg-sk-bone{animation:none!important}}'
 +'#dpg-nav-live{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}'
 /* Search loading: quiet Glacier placeholders in the exact geometry of a result row (same classes), not interactive, no spinner, no query text. */
 +'.dpg-skel-row{pointer-events:none;user-select:none;cursor:default}.dpg-skel-row:hover{background:none}.dpg-skel-row .search-thumb{border-color:transparent}'
 +'.dpg-sk-bone{display:block;border-radius:6px;background:var(--dpg-primitive-color-palette-glacier-50,#EAF2FC);animation:dpg-sk-pulse 1.4s ease-in-out infinite alternate}.dpg-skel-row .search-thumb.dpg-sk-bone{border-radius:8px}'
 +'.dpg-skel-row .dpg-sk-bone.dpg-line{height:10px;margin:5px 0}.dpg-skel-row .product-copy{flex:1;min-width:0}.small-head.dpg-sk-bone{width:96px;height:10px;margin:14px 0 6px;background:var(--dpg-primitive-color-palette-glacier-50,#EAF2FC)}'
 +'@keyframes dpg-sk-pulse{from{background-color:var(--dpg-primitive-color-palette-glacier-50,#EAF2FC)}to{background-color:var(--dpg-primitive-color-palette-glacier-100,#C9DDF2)}}'
 +'[data-dpg-stale]{opacity:.55;transition:opacity .12s}[data-dpg-hold]{opacity:.5;pointer-events:none;cursor:progress}';
const st=document.createElement('style');st.id='dpg-nav-css';st.textContent=css;(document.head||document.documentElement).append(st);
let bar=null,live=null;const tokens=new Set();
const ensure=()=>{if(bar&&bar.isConnected)return;if(!document.body)return;bar=document.createElement('div');bar.className='dpg-nav-cue';bar.setAttribute('role','progressbar');bar.setAttribute('aria-label','Đang tải');bar.hidden=true;
  const host=document.getElementById('review-header');if(host)host.append(bar);else{bar.classList.add('is-fixed');document.body.append(bar)}
  if(!live||!live.isConnected){live=document.createElement('div');live.id='dpg-nav-live';live.setAttribute('role','status');document.body.append(live)}};
const paint=()=>{ensure();if(!bar)return;const on=tokens.size>0;bar.hidden=!on;live.textContent=on?'Đang tải…':''};
const SURFACE='.pl-card,.result-row,.discovery-row,.pl-cat,.pl-pager-btn,.p-choice,.group-label';
const surface=el=>(el&&el.closest&&el.closest(SURFACE))||el;
function start(el,o){o=o||{};const box=surface(el);const t={el,box,url:o.url||'',t:Date.now(),nav:!!o.nav,timer:0};
  if(box){box.setAttribute('data-dpg-pending','');box.setAttribute('data-dpg-active','')}if(el&&el!==box)el.setAttribute('aria-busy','true');else if(box)box.setAttribute('aria-busy','true');
  tokens.add(t);t.timer=setTimeout(()=>end(t),o.timeout||SAFETY);paint();return t}
function end(t){if(!t||!tokens.delete(t))return;clearTimeout(t.timer);
  const keep=[...tokens].some(x=>x.box===t.box);if(!keep&&t.box){t.box.removeAttribute('data-dpg-pending');t.box.removeAttribute('aria-busy');if(t.box!==pressed)t.box.removeAttribute('data-dpg-active')}
  if(t.el&&t.el!==t.box&&![...tokens].some(x=>x.el===t.el))t.el.removeAttribute('aria-busy');paint()}
const endNav=()=>{for(const t of [...tokens])if(t.nav)end(t)};
const endAll=()=>{for(const t of [...tokens])end(t)};
function duplicate(url){const now=Date.now();for(const t of tokens)if(t.nav&&t.url===url&&now-t.t<SAME)return true;return false}
/* Navigate (default location.assign) after the item is marked busy; returns false when it is the same pending target. */
function go(url,el,nav){const abs=new URL(url,location.href).href;if(duplicate(abs))return false;endNav();start(el,{nav:true,url:abs});(nav||(u=>location.assign(u)))(url);return true}

/* ---- pressed state ---- */
const PRESS='[data-pl-detail],.result-row,.discovery-row,.pl-cat,.pl-pager-btn,.p-choice,.group-label,[data-list],[data-type],[data-brand],[data-group-brand],nav a,#review-header a,.pl-grid a';
let pressed=null,pressTimer=0;
const unpress=()=>{clearTimeout(pressTimer);if(pressed){if(!pressed.hasAttribute('data-dpg-pending'))pressed.removeAttribute('data-dpg-active');pressed.removeAttribute('data-dpg-press');pressed=null}};
document.addEventListener('pointerdown',e=>{if(!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0))return;const hit=e.target.closest&&e.target.closest(PRESS);unpress();if(!hit||hit.disabled||hit.hasAttribute('aria-disabled'))return;
  const box=hit.matches('[data-pl-detail]')?(hit.closest('.pl-card')||hit):hit;pressed=box;box.setAttribute('data-dpg-press','');box.setAttribute('data-dpg-active','');pressTimer=setTimeout(unpress,SAFETY)},{capture:true,passive:true});
const release=()=>{clearTimeout(pressTimer);pressTimer=setTimeout(unpress,350)};
document.addEventListener('pointerup',release,{capture:true,passive:true});
document.addEventListener('pointercancel',unpress,{capture:true,passive:true});
window.addEventListener('scroll',unpress,{capture:true,passive:true});
window.addEventListener('dragstart',unpress,true);

/* ---- plain links ---- */
function linkUrl(e){if(e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return null;const a=e.target.closest&&e.target.closest('a[href]');if(!a)return null;if((a.target&&a.target!=='_self')||a.hasAttribute('download'))return null;
  let u;try{u=new URL(a.href,location.href)}catch{return null}if(!/^https?:$/.test(u.protocol)||u.origin!==location.origin)return null;if(u.pathname===location.pathname&&u.search===location.search)return null;return {a,url:u.href}}
document.addEventListener('click',e=>{const l=linkUrl(e);if(l&&duplicate(l.url)){e.preventDefault();e.stopImmediatePropagation()}},true);
window.addEventListener('click',e=>{if(e.defaultPrevented)return;const l=linkUrl(e);if(!l)return;endNav();unpress();start(l.a,{nav:true,url:l.url})});

/* ---- clearing ---- */
window.addEventListener('pageshow',()=>{endAll();unpress()});
window.addEventListener('popstate',()=>{endNav();unpress()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')endNav()});

window.DPGNav=Object.freeze({go,start,end,endNav,pending:()=>tokens.size});
})();
