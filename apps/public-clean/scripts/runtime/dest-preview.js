/* Immediate destination preview (#696 Owner final UAT 7731842340; Design Lab R02.1 geometry, design commit 65080d1).
   On a real navigation into a Listing or a PDP the origin's main content is replaced IN PLACE (same <main>, shared header kept, nothing on top)
   by the destination's own layout: the approved template markup and CSS of that page (scoped to #pvpdp / #pvpl so nothing on the origin changes),
   with the R02.1 local placeholders for everything not yet known. Known verified data is used only when it is the exact target:
   PDP preview = the tapped card's / suggestion's own code, name, brand and photo (never a price, voucher or another SKU); Listing preview = the
   link's category label and the grid geometry, never the origin's products. The browser navigation stays native and authoritative (URL, status,
   headers, SEO, history all come from the response). restore() puts the origin back exactly (bfcache/back, Escape, failure, safety timeout).
   This file is loaded at idle or on first intent; until it is there, navigation behaves as before (origin stays, item pending). */
(()=>{
if(window.DPGDestPreview)return;
const CSS='/*__PV_CSS__*/',PDP='/*__PV_PDP__*/',PL='/*__PV_PL__*/',CARD='/*__PV_CARD__*/';
const st=document.createElement('style');st.id='dpg-pv-css';st.textContent=CSS;(document.head||document.documentElement).append(st);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const kindOf=u=>{let x;try{x=new URL(u,location.href)}catch{return null}if(x.origin!==location.origin)return null;
  const m=/^\/san-pham\/([^/]+)\/?$/.exec(x.pathname);if(m){let code='';try{code=decodeURIComponent(m[1])}catch{}return code?{kind:'pdp',code}:null}
  if(/^\/(danh-muc|thuong-hieu)\/[^/]+\/?$/.test(x.pathname)||x.pathname==='/tim-kiem')return{kind:'list'};return null};
const key=s=>String(s||'').normalize('NFC').toUpperCase().replace(/\s+/g,'');
/* Exact target identity from the element that started the navigation: a Product Card or a search suggestion whose own code IS the destination code. */
function known(el,code){
  const card=el&&el.closest&&el.closest('.pl-card');
  if(card){const c=card.querySelector('[data-pl-code]')?.getAttribute('data-pl-code')||card.querySelector('.pl-code')?.textContent||'';if(key(c)!==key(code))return{};
    const img=card.querySelector('.pl-photo img');return{name:card.querySelector('.pl-name-text,.pl-name')?.textContent.trim()||'',brand:card.querySelector('.pl-brand')?.textContent.trim()||'',photo:img&&img.complete&&img.naturalWidth?img.currentSrc||img.src:''}}
  const row=el&&el.closest&&el.closest('.result-row.product');
  if(row&&key(row.dataset.product)===key(code)){const img=row.querySelector('.search-photo');const sku=row.querySelector('.sku')?.textContent||'';
    return{name:row.querySelector('.name')?.textContent.trim()||'',brand:sku.split('·')[0].trim(),photo:img&&!img.hidden&&img.complete&&img.naturalWidth?img.currentSrc||img.src:''}}
  return{}}
const LINE='dpg-r02-line',MASK='dpg-r02-mask';
function pdpNode(code,k){
  const n=document.createElement('div');n.id='pvpdp';n.setAttribute('data-ready','');n.innerHTML=PDP;
  const q=id=>n.querySelector('#pvpdp-'+id);
  const fill=(el,text,w)=>{if(!el)return;if(text)el.textContent=text;else{el.textContent=w;el.classList.add(LINE)}};
  fill(q('title'),k.name,'Tên sản phẩm đang tải dữ liệu');fill(q('brand'),k.brand,'TOTO');q('sku')&&(q('sku').textContent=code);
  q('crumb')&&(q('crumb').textContent=code);const cat=q('category');if(cat){cat.textContent='Danh mục';cat.classList.add(LINE);cat.style.cssText='display:inline-block;min-height:0;height:1.1em;line-height:1.1;padding:0;vertical-align:middle'}
  const img=q('image');if(img){if(k.photo){img.src=k.photo;img.alt=''}else{img.remove();q('hero')?.classList.add('dpg-r02-image-parent')}}
  const price=q('price');if(price){price.setAttribute('data-saving','false');price.innerHTML='<div class="p-price-main"><div><strong class="p-price-value '+LINE+'">0.000.000 ₫</strong></div></div>'}
  q('subtotal')&&(q('subtotal').textContent='0.000.000 ₫',q('subtotal').classList.add(LINE));
  /* transactional controls: the real labels depend on the verified SKU (buy / quote / call), so they are placeholders here, never active */
  q('quantity')?.classList.add('dpg-r02-disabled');for(const b of n.querySelectorAll('#pvpdp-actions > *'))b.classList.add(MASK);
  return n}
function listNode(label){
  const n=document.createElement('div');n.className='frame';n.id='pvpl';n.setAttribute('data-ready','');n.innerHTML=PL;
  const h=n.querySelector('#pvpl-heading');if(h)h.textContent=label||'Danh mục sản phẩm';
  const g=n.querySelector('#pvpl-grid');if(g){g.innerHTML=CARD.repeat(8);
    for(const s of ['.pl-brand','.pl-code','.pl-name-text','.pl-price strong'])for(const e of g.querySelectorAll(s))e.classList.add(LINE);
    for(const s of ['.pl-spec','.pl-finish-slot','.pl-voucher','.pl-sale-flag'])for(const e of g.querySelectorAll(s))e.classList.add(MASK);
    for(const e of g.querySelectorAll('.pl-photo'))e.classList.add('dpg-r02-image-parent');for(const e of g.querySelectorAll('.pl-photo img'))e.remove()}
  for(const s of ['.pl-toolbar-left','.pl-toolbar-right'])n.querySelector(s)?.classList.add('dpg-r02-disabled');
  const c=n.querySelector('#pvpl-count');if(c){c.textContent='000 sản phẩm';c.classList.add(LINE)}
  return n}
let active=null;
function restore(){if(!active)return;const a=active;active=null;a.node.remove();for(const el of a.hidden)el.removeAttribute('data-dpg-pv-hidden');
  document.documentElement.removeAttribute('data-dpg-pv');scrollTo({top:a.y,left:a.x,behavior:'instant'})}
/* Replaces the origin's main content with the destination preview. Returns false (and changes nothing) when the URL is not a Listing/PDP. */
function show(url,el){const t=kindOf(url);const main=document.getElementById('site-content');if(!t||!main)return false;
  restore();
  const node=t.kind==='pdp'?pdpNode(t.code,known(el,t.code)):listNode(el&&el.textContent&&el.textContent.trim().length<=48?el.textContent.trim():'');
  node.setAttribute('data-dpg-pv','');node.setAttribute('aria-hidden','true');node.inert=true; /* placeholder content is never read out; the live region says 'Đang tải…' */
  const x=scrollX,y=scrollY; /* read before the origin content is hidden (hiding it clamps the scroll position) */
  const hidden=[];for(const c of main.children){if(c===node)continue;c.setAttribute('data-dpg-pv-hidden','');hidden.push(c)}
  active={node,hidden,x,y,url};main.prepend(node);
  /* Listing: the same sidebar / drawer / sheet switch the listing runtime makes from the frame width, so the preview has the page's own geometry. */
  if(t.kind==='list'){const cs=getComputedStyle(node),w=node.clientWidth-parseFloat(cs.paddingLeft||0)-parseFloat(cs.paddingRight||0),lay=w>=820?'sidebar':w>=540?'drawer':'sheet';node.dataset.ffLayout=lay;
    const a=node.querySelector('.pl-filter');if(a){if(lay==='sidebar'){a.classList.add(MASK);a.style.minHeight='min(60vh,520px)'}else a.hidden=true}}document.documentElement.setAttribute('data-dpg-pv',t.kind);scrollTo({top:0,left:0,behavior:'instant'});return true}
window.DPGDestPreview=Object.freeze({show,restore,kindOf,active:()=>active&&active.url});
})();
