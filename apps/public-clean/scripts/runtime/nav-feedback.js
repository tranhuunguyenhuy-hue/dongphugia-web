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
 /* Destination skeleton: the new page's shape under the header the moment a navigation starts (never a spinner, never the old page left standing still). */
 +'#dpg-dest{position:fixed;left:0;right:0;bottom:0;z-index:40;background:var(--dpg-semantic-color-surface-page,#fff);overflow:hidden;animation:dpg-dest-in .12s ease-out both}#dpg-dest[hidden]{display:none}@keyframes dpg-dest-in{from{opacity:0}to{opacity:1}}'
 +'#dpg-dest .dd{max-width:1200px;margin:0 auto;padding:20px 16px}#dpg-dest .dd i{display:block;border-radius:8px;background:var(--dpg-primitive-color-palette-glacier-50,#EAF2FC);animation:dpg-sk-pulse 1.4s ease-in-out infinite alternate}'
 +'#dpg-dest .dd-pdp{display:grid;gap:20px;grid-template-columns:minmax(0,1fr)}#dpg-dest .dd-pdp .g{aspect-ratio:1/1;max-height:60vh;width:100%}#dpg-dest .dd-pdp .t{display:grid;gap:12px;align-content:start}#dpg-dest .dd-pdp .t i:nth-child(1){height:12px;width:30%}#dpg-dest .dd-pdp .t i:nth-child(2){height:26px;width:90%}#dpg-dest .dd-pdp .t i:nth-child(3){height:26px;width:60%}#dpg-dest .dd-pdp .t i:nth-child(4){height:12px;width:35%}#dpg-dest .dd-pdp .t i:nth-child(5){height:44px;width:55%;margin-top:8px}#dpg-dest .dd-pdp .t i:nth-child(6),#dpg-dest .dd-pdp .t i:nth-child(7){height:48px;width:100%}'
 +'@media(min-width:820px){#dpg-dest .dd-pdp{grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:40px}#dpg-dest .dd{padding:28px 32px}}'
 +'#dpg-dest .dd-list .h{height:26px;width:40%;margin-bottom:14px}#dpg-dest .dd-list .b{height:40px;width:100%;margin-bottom:18px}#dpg-dest .dd-list .gr{display:grid;gap:14px;grid-template-columns:repeat(2,minmax(0,1fr))}#dpg-dest .dd-list .c{display:grid;gap:8px}#dpg-dest .dd-list .c i:nth-child(1){aspect-ratio:1/1}#dpg-dest .dd-list .c i:nth-child(2){height:12px;width:45%}#dpg-dest .dd-list .c i:nth-child(3){height:16px;width:85%}#dpg-dest .dd-list .c i:nth-child(4){height:18px;width:50%}'
 +'@media(min-width:820px){#dpg-dest .dd-list .gr{grid-template-columns:repeat(4,minmax(0,1fr))}}'
 +'@media (prefers-reduced-motion:reduce){#dpg-dest,#dpg-dest .dd i{animation:none!important}}'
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
let dest=null,destKind='';
const kindOf=u=>{try{const p=new URL(u,location.href).pathname;if(/^\/san-pham\/[^/]+/.test(p))return'pdp';if(/^\/(danh-muc|thuong-hieu|tim-kiem)(\/|$)/.test(p))return'list'}catch{}return''};
const SK={pdp:'<div class="dd dd-pdp"><i class="g"></i><div class="t"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div></div>',list:'<div class="dd dd-list"><i class="h"></i><i class="b"></i><div class="gr">'+'<div class="c"><i></i><i></i><i></i><i></i></div>'.repeat(8)+'</div></div>'};
function paintDest(){let kind='';for(const t of tokens)if(t.nav&&t.kind)kind=t.kind;
  if(!kind){if(dest)dest.hidden=true;destKind='';return}
  if(!document.body)return;
  if(!dest||!dest.isConnected){dest=document.createElement('div');dest.id='dpg-dest';dest.setAttribute('aria-hidden','true');document.body.append(dest);destKind=''}
  if(destKind!==kind){dest.innerHTML=SK[kind];destKind=kind}
  const h=document.getElementById('review-header'),top=h?Math.max(0,Math.round(h.getBoundingClientRect().bottom)):0;dest.style.top=top+'px';
  if(dest.hidden){dest.hidden=false;dest.style.animation='none';void dest.offsetWidth;dest.style.animation=''}}
const paint=()=>{ensure();if(!bar)return;const on=tokens.size>0;bar.hidden=!on;live.textContent=on?'Đang tải…':'';paintDest()};
const SURFACE='.pl-card,.result-row,.discovery-row,.pl-cat,.pl-pager-btn,.p-choice,.group-label';
const surface=el=>(el&&el.closest&&el.closest(SURFACE))||el;
function start(el,o){o=o||{};const box=surface(el);const t={el,box,url:o.url||'',t:Date.now(),nav:!!o.nav,timer:0,kind:o.nav?kindOf(o.url||''):''};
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
document.addEventListener('click',e=>{const l=linkUrl(e);if(l&&duplicate(l.url)){e.preventDefault();e.stopImmediatePropagation()}},true);
window.addEventListener('click',e=>{if(e.defaultPrevented)return;const l=linkUrl(e);if(!l)return;endNav();unpress();start(l.a,{nav:true,url:l.url})});

/* ---- clearing ---- */
window.addEventListener('pageshow',()=>{endAll();unpress()});
window.addEventListener('popstate',()=>{endNav();unpress()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')endNav()});

window.DPGNav=Object.freeze({go,start,end,endNav,pending:()=>tokens.size});
})();
