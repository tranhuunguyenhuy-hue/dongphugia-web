/* Shared tap / navigation feedback (#696 round 2). Loaded first inside /a/header.js so every page has it before any runtime binds.
   - Press: on pointerdown the touched card / row / tab shows a pressed state (visual only, cleared on cancel or scroll).
   - Pending: when a tap, click or Enter starts a navigation (or a list refresh) the chosen item is marked busy and a quiet indeterminate bar shows at the top.
     The marks are written synchronously in the click task, before the navigation request leaves, so the browser paints them while the response is pending.
   - Native link semantics are untouched: modified clicks, new tabs, middle click, download, target and keyboard all behave as before; nothing navigates on touchstart or scroll.
   - A second tap on the same target while it is pending is ignored for 2.5 s, then allowed again (retry); another target always wins. Nothing blocks the page.
   - Cleared on pageshow (bfcache / back), popstate, Escape and a 12 s safety timeout, so no stale busy state survives. */
(()=>{
if(window.DPGNav)return;
const SAME=2500,SAFETY=12000;
const css='[data-dpg-press],[data-dpg-pending]{outline:2px solid var(--dpg-semantic-color-action-primary-default,#245fad);outline-offset:-2px;background-color:var(--dpg-semantic-color-action-subtle-pressed,rgba(36,95,173,.1))}'
 +'[data-dpg-pending]{cursor:progress}'
 +'#dpg-nav-bar{position:fixed;inset:0 0 auto 0;height:4px;z-index:2147483000;overflow:hidden;pointer-events:none;background:rgba(255,255,255,.65);box-shadow:0 1px 3px rgba(22,57,105,.25)}#dpg-nav-bar[hidden]{display:none}'
 +'#dpg-nav-bar::before{content:"";position:absolute;top:0;bottom:0;left:0;width:38%;background:var(--dpg-semantic-color-action-primary-default,#245fad);animation:dpg-nav-run 1.1s ease-in-out infinite}'
 +'@keyframes dpg-nav-run{0%{transform:translateX(-100%)}100%{transform:translateX(265%)}}'
 +'@media (prefers-reduced-motion:reduce){#dpg-nav-bar::before{width:100%;animation:none;opacity:.7}}'
 +'#dpg-nav-live{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}'
 +'.dpg-search-wait{display:flex;align-items:center;gap:8px;padding:8px 12px;font:600 12px/16px Lato,system-ui,sans-serif;color:var(--dpg-primitive-color-palette-neutral-600,#5b6877)}.dpg-search-wait::before{content:"";flex:none;width:14px;height:14px;border-radius:50%;border:2px solid currentColor;border-right-color:transparent;animation:dpg-nav-spin .8s linear infinite}@keyframes dpg-nav-spin{to{transform:rotate(1turn)}}@media (prefers-reduced-motion:reduce){.dpg-search-wait::before{animation:none;border-right-color:currentColor;opacity:.5}}#suggest[aria-busy=true] :is(.results,.exact,.search-summary){opacity:.55}'
 +'[data-dpg-stale]{opacity:.55;transition:opacity .12s}[data-dpg-hold]{opacity:.5;pointer-events:none;cursor:progress}';
const st=document.createElement('style');st.id='dpg-nav-css';st.textContent=css;(document.head||document.documentElement).append(st);
let bar=null,live=null;const tokens=new Set();
const ensure=()=>{if(bar||!document.body)return;bar=document.createElement('div');bar.id='dpg-nav-bar';bar.setAttribute('role','progressbar');bar.setAttribute('aria-label','Đang tải');bar.hidden=true;
  live=document.createElement('div');live.id='dpg-nav-live';live.setAttribute('role','status');document.body.append(bar,live)};
const paint=()=>{ensure();if(!bar)return;const on=tokens.size>0;bar.hidden=!on;live.textContent=on?'Đang tải…':''};
const SURFACE='.pl-card,.result-row,.discovery-row,.pl-cat,.pl-pager-btn,.p-choice,.group-label';
const surface=el=>(el&&el.closest&&el.closest(SURFACE))||el;
function start(el,o){o=o||{};const box=surface(el);const t={el,box,url:o.url||'',t:Date.now(),nav:!!o.nav,timer:0};
  if(box)box.setAttribute('data-dpg-pending','');if(el&&el!==box)el.setAttribute('aria-busy','true');else if(box)box.setAttribute('aria-busy','true');
  tokens.add(t);t.timer=setTimeout(()=>end(t),o.timeout||SAFETY);paint();return t}
function end(t){if(!t||!tokens.delete(t))return;clearTimeout(t.timer);
  const keep=[...tokens].some(x=>x.box===t.box);if(!keep&&t.box){t.box.removeAttribute('data-dpg-pending');t.box.removeAttribute('aria-busy')}
  if(t.el&&t.el!==t.box&&![...tokens].some(x=>x.el===t.el))t.el.removeAttribute('aria-busy');paint()}
const endNav=()=>{for(const t of [...tokens])if(t.nav)end(t)};
const endAll=()=>{for(const t of [...tokens])end(t)};
function duplicate(url){const now=Date.now();for(const t of tokens)if(t.nav&&t.url===url&&now-t.t<SAME)return true;return false}
/* Navigate (default location.assign) after the item is marked busy; returns false when it is the same pending target. */
function go(url,el,nav){const abs=new URL(url,location.href).href;if(duplicate(abs))return false;endNav();start(el,{nav:true,url:abs});(nav||(u=>location.assign(u)))(url);return true}

/* ---- pressed state ---- */
const PRESS='[data-pl-detail],.result-row,.discovery-row,.pl-cat,.pl-pager-btn,.p-choice,.group-label,[data-list],[data-type],[data-brand],[data-group-brand],nav a,#review-header a,.pl-grid a';
let pressed=null,pressTimer=0;
const unpress=()=>{clearTimeout(pressTimer);if(pressed){pressed.removeAttribute('data-dpg-press');pressed=null}};
document.addEventListener('pointerdown',e=>{if(!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0))return;const hit=e.target.closest&&e.target.closest(PRESS);unpress();if(!hit||hit.disabled||hit.hasAttribute('aria-disabled'))return;
  const box=hit.matches('[data-pl-detail]')?(hit.closest('.pl-card')||hit):hit;pressed=box;box.setAttribute('data-dpg-press','');pressTimer=setTimeout(unpress,SAFETY)},{capture:true,passive:true});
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
