/* Public Product Detail runtime. Reuses the approved PDP markup/classes (Design Lab product-detail) and renders only
   verified catalogue fields; unavailable content (description, documents, gallery, installation, voucher) is hidden, never invented.
   Commerce actions use the shared Commerce v2 client (window.DPGCommerce). */
(()=>{
'use strict';
/* Release 01 #714: a variant switch replaces only the product block (#pdp and its bar/toast/dialog) with the next SKU's own server render, then renders it
   again here. Every listener outside those blocks is tied to the current render's AbortController, so nothing is bound twice. */
const __go=(u,b)=>window.DPGNav?DPGNav.go(u,b):location.assign(u);
let ctl=null,seq=0,holdTok=null;const pages=new Map(),href=sku=>'/san-pham/'+encodeURIComponent(sku);
/* #696 UAT correction: variant data warm-up. The server sends the verified sibling variants of THIS product as one bounded chunk behind the core (window.DPGProductVariants, built from
   the read that made the page: no extra request, no extra DB call). A swap to one of them re-renders from that snapshot at once; any other SKU (not in the snapshot, another product,
   past the size bound, or a snapshot that never arrived) keeps the on-demand path below, so a variant is never shown with data that was not verified for that exact SKU.
   The snapshot is per page view only: nothing is stored, shared or sent anywhere, and a page that is replaced brings its own. */
const PARTS=['pdp','pdp-bar','pdp-toast','pdp-modal'];
const pristine=new Map(PARTS.map(id=>{const n=document.getElementById(id);const c=n?n.cloneNode(true):null;c?.querySelector('#pdp-image')?.removeAttribute('src');return [id,c]}));
let snap=window.DPGProductVariants||null;
window.__dpgOnVariants=d=>{snap=d||null};
const snapEntry=sku=>{const cur=window.DPGProduct&&window.DPGProduct.detail;if(!snap||!cur||!sku||sku===cur.option.code)return null;const e=snap.items&&snap.items[sku];
  return e&&(cur.variants||[]).some(v=>v.code===sku)&&e.option&&e.option.code===sku&&e.projection&&e.projection.code===sku?e:null}; /* the SKU must be one of this page's server-verified siblings (they can sit under different product ids) and carry its own code */
function render(boot){if(!boot)return;ctl?.abort();ctl=new AbortController();const signal=ctl.signal;
const q=id=>document.getElementById('pdp-'+id),safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>new Intl.NumberFormat('vi-VN').format(n)+' ₫';
const pMoney=n=>safe(fmt(n).replace(/\s*₫$/,''))+'<span class="p-currency">₫</span>';
const validPrice=o=>typeof o.price==='number'&&Number.isFinite(o.price)&&o.price>0;
const noPriceText=o=>o&&o.info?'Thông tin tham khảo':'Liên hệ báo giá';
const d=boot.detail,p=d.option,variants=d.variants;
const HEADER_GROUPS=typeof groups!=='undefined'?groups:[];
const gid=p.type.slice(0,3),group=HEADER_GROUPS.find(g=>g.id===gid);
const displayName=(name,brand,code)=>{const key=v=>String(v||'').normalize('NFC').toUpperCase().replace(/[^\p{L}\p{N}]/gu,'');const exact=key(code),base=key(String(code||'').split(/[\/#]/)[0]);const codes=new Set([exact,base].filter(v=>/\d/.test(v)&&/[A-Z]/.test(v)&&v.length>=5));const brandKey=['TOTO','INAX'].includes(key(brand))?key(brand):'';const original=String(name||'');const words=original.split(/\s+/).filter(w=>{const k=key(w);return !(k&&(k===brandKey||codes.has(k)))});const result=words.join(' ').trim();return result||original};
const title=displayName(p.name,p.brand,p.code);
let toastTimer;signal.addEventListener('abort',()=>clearTimeout(toastTimer));const toast=m=>{clearTimeout(toastTimer);q('toast').textContent=m;q('toast').hidden=false;toastTimer=setTimeout(()=>q('toast').hidden=true,3000)};
const modal=(t,c)=>{q('modal-title').textContent=t;q('modal-body').innerHTML=c;q('modal').showModal();q('bar').hidden=true};

/* identity, gallery */
q('category').textContent=group?.label||'Thiết bị vệ sinh';q('category').href='/danh-muc/'+encodeURIComponent(gid);
q('crumb').textContent=p.code;q('brand').textContent=p.brand;q('series').hidden=true;q('title').textContent=title;q('sku').textContent=p.code;
const url=p.photo;q('hero').hidden=!url;if(url){q('image').src=url;q('image').referrerPolicy='no-referrer'}q('image').alt=p.name;
q('image-note').textContent=url?'Ảnh sản phẩm; nhấn để phóng to.':'Chưa có ảnh xác thực tương ứng với mã này.';
(()=>{const shots=[...(url?[{url,role:'photo'}]:[]),...(d.media||[])].slice(0,24);if(shots.length<2){q('thumbs').hidden=true;return}
q('thumbs').hidden=false;
q('thumbs').innerHTML=shots.map((m,i)=>'<button type="button" aria-label="'+(m.role==='technical'?'Bản vẽ kỹ thuật':'Ảnh sản phẩm '+(i+1))+'" aria-pressed="'+(i===0)+'" data-pdp-shot="'+i+'"><img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="'+safe(m.url)+'"></button>').join('');
let current=url;q('thumbs').addEventListener('click',e=>{const b=e.target.closest('[data-pdp-shot]');if(!b)return;const m=shots[Number(b.dataset.pdpShot)];current=m.url;q('hero').hidden=false;q('image').src=m.url;q('thumbs').querySelectorAll('[data-pdp-shot]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)))});
q('thumbs').addEventListener('error',e=>{const b=e.target.closest?.('[data-pdp-shot]');if(b)b.hidden=true},true);
q('hero').onclick=()=>{if(current)modal('Hình ảnh sản phẩm','<img src="'+safe(current)+'" alt="'+safe(p.name)+'" referrerpolicy="no-referrer">')}})();
q('image').addEventListener('error',()=>{q('hero').hidden=true;q('image-note').textContent='Không tải được ảnh sản phẩm.'});
if(!q('hero').onclick)q('hero').onclick=()=>{if(url)modal('Hình ảnh sản phẩm','<img src="'+safe(url)+'" alt="'+safe(p.name)+'" referrerpolicy="no-referrer">')};
q('close').onclick=()=>q('modal').close();
q('copy').onclick=async()=>{try{await navigator.clipboard.writeText(p.code);toast('Đã sao chép mã sản phẩm')}catch{modal('Mã sản phẩm','<p>'+safe(p.code)+'</p>')}};

/* price + verified online voucher (display only; commerce held, no stacking implied) */
const pIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4zM12 7v2m0 3v1m0 3v1"/></svg>';
(()=>{const valid=validPrice(p),saving=valid&&Number.isFinite(p.old)&&p.old>p.price,coupon=valid&&p.voucher>0&&p.voucher<p.price;const box=q('price');box.dataset.saving=String(saving);
box.innerHTML='<div class="p-price-main"><div><strong class="p-price-value">'+(valid?pMoney(p.price):noPriceText(p))+'</strong>'+(saving?'<div class="p-price-old"><del>'+fmt(p.old)+'</del></div>':valid?'':'<p class="p-muted">Gửi nhu cầu để nhận tư vấn cấu hình.</p>')+'</div>'+(saving?'<div class="p-saving"><b>−'+Math.floor((p.old-p.price)/p.old*100+1e-9)+'%</b><small>Tiết kiệm '+fmt(p.old-p.price)+'</small></div>':'')+'</div>'+(coupon?'<button type="button" class="p-coupon" data-pdp-voucher><span class="p-coupon-label">'+pIcon+'<span>Giảm thêm khi đặt online qua dongphugia.vn<small>Điều kiện</small></span></span><span class="p-coupon-value">−'+fmt(p.voucher)+'</span></button>':'');
const t=d.voucherTerms||{};const terms=[t.stacking==='single_use'?'Áp dụng một lần cho mỗi sản phẩm, không cộng dồn với ưu đãi khác.':'',t.appliesTo==='retail_cart'?'Khoản giảm được tính tại giỏ hàng khi đặt mua trực tuyến.':''].filter(Boolean);
box.querySelector('[data-pdp-voucher]')?.addEventListener('click',()=>modal('Điều kiện voucher','<p>Voucher '+safe(fmt(p.voucher))+' cho mã '+safe(p.code)+'.</p>'+terms.map(x=>'<p>'+safe(x)+'</p>').join('')))})();

/* variants: real SKUs of the same product. Colour = verified color_finish; configuration = option_label when it differs.
   No hex is inferred: colour choices show the SKU's own photo. Selecting navigates to that SKU. */
(()=>{if(variants.length<2){q('configuration').hidden=true;return}
const colorOf=v=>v.colorName||null,configOf=v=>v.finish&&v.finish!==v.colorName?v.finish:null;
const colors=[...new Set(variants.map(colorOf).filter(Boolean))],configs=[...new Set(variants.map(configOf).filter(Boolean))];
const dims=[];if(configs.length>=2)dims.push(['configuration',configOf,configs]);if(colors.length>=2)dims.push(['color',colorOf,colors]);
q('configuration').hidden=false;
const priceMarkup=v=>{const priced=validPrice(v),sale=priced&&Number.isFinite(v.old)&&v.old>v.price;return '<span class="p-config-pricing"><span class="p-choice-price'+(sale?' p-config-sale':'')+(priced?'':' p-config-quote')+'">'+safe(priced?fmt(v.price):noPriceText(v))+'</span>'+(sale?'<del class="p-config-prior">'+safe(fmt(v.old))+'</del>':'')+'</span>'};
const corner='<i class="p-choice-corner" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="m3.5 8 3 3 6-6"/></svg></i>';
const resolve=(dim,get,value)=>{const others=dims.filter(x=>x[0]!==dim);return variants.find(v=>get(v)===value&&others.every(([,g])=>g(v)===g(p)))||null};
const ids={configuration:['config-group','options','config-label','config-more'],color:['color-group','colors','color-label','color-more']};
q('config-group').hidden=true;q('color-group').hidden=true;
if(!dims.length){/* distinct SKUs without verified dimension values: list by code */
  const [g,items,label,more]=ids.configuration;q(g).hidden=false;q(label).textContent=p.finish||'';q(more).hidden=true;
  q(items).innerHTML=variants.map(v=>'<button type="button" class="p-choice p-config-choice" data-pdp-sku="'+safe(v.code)+'" aria-pressed="'+(v.code===p.code)+'"><span class="p-choice-info"><b>'+safe(v.finish||v.code)+'</b>'+priceMarkup(v)+(v.finish?'<small>'+safe(v.code)+'</small>':'')+'</span>'+corner+'</button>').join('')}
for(const [dim,get,values] of dims){const [g,items,label,more]=ids[dim],isColor=dim==='color';q(g).hidden=false;q(label).textContent=get(p)||'';q(more).hidden=true;
  q(items).innerHTML=values.map(value=>{const m=resolve(dim,get,value);const thumb=isColor?'<span class="p-choice-thumb p-color-thumb" aria-hidden="true" style="--p-color:transparent"><span class="p-color-dot"></span>'+(m&&m.photo?'<img data-pdp-thumb alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="'+safe(m.photo)+'">':'')+'</span>':'';
    return '<button type="button" class="p-choice'+(isColor?' p-color-choice':' p-config-choice')+'" '+(m?'data-pdp-sku="'+safe(m.code)+'"':'disabled')+' aria-pressed="'+(get(p)===value)+'">'+thumb+'<span class="p-choice-info"><b>'+safe(value)+'</b>'+(m?(isColor?'<span class="p-choice-price">'+safe(validPrice(m)?fmt(m.price):noPriceText(m))+'</span>':priceMarkup(m)):'<small>Không kết hợp</small>')+'</span>'+corner+'</button>'}).join('')}
/* Release 01 #714: a switch shows that SKU's own server render (exact SKU, price, media and URL, same as opening its URL), swapped in place with its URL pushed;
   intent (pointer over, focus, touch, press) fetches it once, the press is acknowledged at once, and any failure falls back to the full navigation. */
const cfg=q('configuration');
const warm=b=>{const sku=b&&!b.disabled&&b.dataset.pdpSku;if(sku&&sku!==p.code&&!snapEntry(sku))load(sku)};
for(const ev of ['pointerover','focusin','touchstart','pointerdown'])cfg.addEventListener(ev,e=>warm(e.target.closest?.('[data-pdp-sku]')),{passive:true});
let pressedBefore=null;
const holdBtns=[];
/* R02.1 scoped pending (variant not in the snapshot): until the chosen SKU is verified, its transactional controls are disabled and every figure
   that belonged to the previous SKU (price, list price, saving, voucher, subtotal, floating bar price) is a flat placeholder, never shown as the new one. */
const UNVERIFIED='#pdp-price .p-price-value,#pdp-price .p-price-old,#pdp-price .p-saving,#pdp-price .p-voucher,#pdp-subtotal,#pdp-bar-price';
const unverified=[];
function holdCtas(on){if(on){for(const x of document.querySelectorAll('#pdp-actions button,#pdp-actions a,#pdp-bar button,#pdp-bar a,#pdp-quantity button,#pdp-quantity input,#pdp-quote-link')){if(x.hasAttribute('data-dpg-hold'))continue;holdBtns.push([x,x.disabled]);x.setAttribute('data-dpg-hold','');x.setAttribute('aria-disabled','true');if('disabled'in x)x.disabled=true}
  for(const x of document.querySelectorAll(UNVERIFIED)){if(x.hasAttribute('data-dpg-unverified'))continue;x.setAttribute('data-dpg-unverified','');x.setAttribute('aria-hidden','true');unverified.push(x)}}
  else{for(const [x,was] of holdBtns.splice(0)){x.removeAttribute('data-dpg-hold');x.removeAttribute('aria-disabled');if('disabled'in x)x.disabled=was}for(const x of unverified.splice(0)){x.removeAttribute('data-dpg-unverified');x.removeAttribute('aria-hidden')}}}
const unbusy=()=>{if(pressedBefore){for(const [x,v] of pressedBefore)x.setAttribute('aria-pressed',v);pressedBefore=null}cfg.removeAttribute('aria-busy');document.documentElement.style.cursor='';holdCtas(false);if(holdTok&&window.DPGNav){DPGNav.end(holdTok);holdTok=null}};
window.addEventListener('pageshow',e=>{if(!e.persisted||!pressedBefore)return;unbusy()},{signal});
signal.addEventListener('abort',()=>{holdBtns.length=0;unverified.length=0});
cfg.addEventListener('click',e=>{const b=e.target.closest('[data-pdp-sku]');if(!b||b.disabled||b.dataset.pdpSku===p.code)return;
  if(snapEntry(b.dataset.pdpSku)){show(b.dataset.pdpSku,true,cfg.contains(document.activeElement));return}
  pressedBefore=new Map([...cfg.querySelectorAll('[data-pdp-sku]')].map(x=>[x,x.getAttribute('aria-pressed')]));
  cfg.setAttribute('aria-busy','true');document.documentElement.style.cursor='progress';for(const x of pressedBefore.keys())if(x!==b&&x.getAttribute('aria-pressed')==='true')x.setAttribute('aria-pressed','false');b.setAttribute('aria-pressed','true');holdCtas(true);if(window.DPGNav){if(holdTok)DPGNav.end(holdTok);holdTok=DPGNav.start(b,{timeout:15000})}
  const safety=setTimeout(unbusy,15000);signal.addEventListener('abort',()=>clearTimeout(safety));
  show(b.dataset.pdpSku,true,cfg.contains(document.activeElement))});
document.addEventListener('error',e=>{if(e.target.matches?.('img[data-pdp-thumb]'))e.target.hidden=true},{capture:true,signal})})();

/* Commerce v2 (#703): real actions on the shared client. What is shown here is display only; the cart check (COM-01) stays authoritative. */
q('install').hidden=true; /* installation fees are not part of this release: nothing is invented */
const C=window.DPG_CONTACT,CM=window.DPGCommerce;
const canBuy=!!(d.projection.canBuy&&validPrice(p)),canQuote=!!d.projection.canQuote&&!p.info;
const snap={code:p.code,brand:p.brand,name:p.name,finish:p.finish||'',image:p.photo||''};
let quantity=1;
q('actions').innerHTML=canBuy?'<button class="cta" data-pdp-action="order">Mua ngay</button><button class="p-secondary" data-pdp-action="cart">Thêm vào giỏ</button>':canQuote?'<button class="cta" data-pdp-action="quote">Yêu cầu báo giá</button>':'<a class="cta" href="tel:'+safe(C.hotline.tel)+'">'+(p.info?'Liên hệ tư vấn':'Gọi báo giá')+' · '+safe(C.hotline.label)+'</a><a class="p-secondary" href="'+safe(C.zalo)+'" target="_blank" rel="noopener noreferrer">Nhắn Zalo</a>';
q('quantity').hidden=!(canBuy||canQuote);q('quote-link').hidden=!(canBuy&&canQuote);
const cartLink=n=>{q('cart-link').hidden=!n;q('cart-link').textContent='Xem giỏ hàng ('+n+')'};cartLink(CM.count());
const paintQty=()=>{q('count').textContent=quantity;q('minus').disabled=quantity<=1;q('plus').disabled=quantity>=99;q('subtotal').textContent=canBuy?fmt(p.price*quantity):'';q('install-breakdown').hidden=true};
paintQty();q('minus').onclick=()=>{quantity=Math.max(1,quantity-1);paintQty()};q('plus').onclick=()=>{quantity=Math.min(99,quantity+1);paintQty()};
document.addEventListener('click',e=>{const b=e.target.closest('button[data-pdp-action]');if(!b||b.disabled)return;const a=b.dataset.pdpAction;
  if(a==='cart'){const r=CM.add(p.skuId,quantity,snap);toast(r.ok?'Đã thêm '+quantity+' × '+p.code+' vào giỏ hàng.':r.message);if(r.ok)cartLink(r.count)}
  else if(a==='order'){const r=CM.buyNow(p.skuId,quantity,snap);if(r.ok)__go(r.href,b);else toast(r.message)}
  else if(a==='quote'){const r=CM.rfqAdd(p.skuId,quantity,snap);if(r.ok)__go(r.href,b);else toast(r.message)}
  else if(a==='cart-view')__go('/gio-hang',b)},{signal});
document.addEventListener('click',e=>{const b=e.target.closest('button[data-pdp-action="consult"]');if(!b)return;const f=document.getElementById('cf-intake');if(f){f.open=true;f.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}},{signal});
/* approved Floating Bar: identity + price; actions mirror the main actions */
const heldActions=q('actions').innerHTML;
if(url){q('bar-image').src=url;q('bar-image').referrerPolicy='no-referrer';q('bar-image').hidden=false}else q('bar-image').hidden=true;
q('bar-image').addEventListener('error',()=>{q('bar-image').hidden=true});
q('bar-name').textContent=title;
q('bar-price').innerHTML=safe(validPrice(p)?fmt(p.price):noPriceText(p))+'<small>'+safe(p.code)+'</small>';
q('bar-actions').innerHTML=heldActions;
const layer=document.getElementById('layer');
function syncBar(){q('bar').hidden=q('modal').open||!!layer?.open;document.body.style.paddingBottom=q('bar').hidden?'':(q('bar').offsetHeight+24)+'px'}
q('modal').addEventListener('close',syncBar);
if(layer){const mo=new MutationObserver(syncBar);mo.observe(layer,{attributes:true,attributeFilter:['open']});signal.addEventListener('abort',()=>mo.disconnect())}
window.addEventListener('resize',syncBar,{passive:true,signal});
syncBar();

/* content tabs: only verified specification data is available */
const brandRow=['Thương hiệu',p.brand],codeRow=['Mã sản phẩm',p.code],groupRow=['Nhóm sản phẩm',group?.label||'Thiết bị vệ sinh'];
const rows=[brandRow,codeRow,groupRow,...d.specs.map(s=>[s.label,s.value])];
q('spec-list').innerHTML='<dl class="p-spec">'+rows.map(([k,v])=>'<div><dt>'+safe(k)+'</dt><dd>'+safe(v)+'</dd></div>').join('')+'</dl><p class="p-muted">Chỉ hiển thị thông số đã có trong catalogue; thông số chưa xác minh sẽ không được hiển thị.</p>';
for(const id of ['doc-tab','components-tab','documents','components'])q(id).hidden=true;
if(d.content&&(d.content.short||d.content.longHtml||d.content.highlights.length)){
  q('overview-tab').hidden=false;q('overview').hidden=true;
  q('description').textContent=d.content.short||'';
  q('details').innerHTML=d.content.highlights.map((h,i)=>'<article class="p-detail"><span class="p-num">'+String(i+1).padStart(2,'0')+'</span><div><p>'+safe(h)+'</p></div></article>').join('')+(d.content.longHtml?'<div class="p-intro-copy">'+d.content.longHtml+'</div>':'')+(d.content.source==='legacy'?'<p class="p-muted">Mô tả kế thừa từ website Đông Phú Gia trước đây; thông tin thương mại cũ đã được lược bỏ. Thông số trong tab Thông số kỹ thuật là căn cứ chính.</p>':'');
}else{q('overview-tab').hidden=true;q('overview').hidden=true}
const tabs=[['spec-tab','specs'],['overview-tab','overview']];
/* Legacy product documents: loaded after the first render (never blocks it); the tab appears only when public documents exist. */
const DOC_LABEL={pdf:'PDF',cad:'CAD',image:'Ảnh'};
const docName=u=>{try{return decodeURIComponent(u.split('?')[0].split('/').pop()||'')}catch{return ''}};
(async()=>{
  try{
    const r=await fetch('/api/documents?sku='+encodeURIComponent(p.skuId),{headers:{Accept:'application/json'},signal});
    if(!r.ok)return;
    const items=(await r.json()).items||[];
    if(!items.length||signal.aborted)return;
    const titles=new Map();for(const it of items)titles.set(it.title,(titles.get(it.title)||0)+1);
    q('doc-list').innerHTML=items.map(it=>{
      const dup=titles.get(it.title)>1;
      return '<a class="p-doc" href="'+safe(it.url)+'" target="_blank" rel="noopener noreferrer nofollow"><span class="p-document-thumb">'+safe(DOC_LABEL[it.type]||'Tệp')+'</span><span><b>'+safe(it.title)+'</b>'+(dup?'<small>'+safe(docName(it.url))+'</small>':'')+'</span></a>'}).join('');
    q('source-note').textContent='Tài liệu kế thừa từ website Đông Phú Gia trước đây; liên kết mở tệp do nhà cung cấp lưu trữ.';
    q('doc-tab').hidden=false;
    tabs.push(['doc-tab','documents']);
  }catch{/* non-critical */}
})();
document.getElementById('pdp-content-tabs').addEventListener('click',e=>{const t=e.target.closest('[role=tab]');if(!t||t.hidden)return;for(const [tab,panel] of tabs){const on=tab===t.id.replace('pdp-','');q(tab).setAttribute('aria-selected',String(on));q(tab).tabIndex=on?0:-1;q(panel).hidden=!on}});
q('spec-tab').setAttribute('aria-selected','true');

/* related (same type), via the shared Product Card. #696 round 2: they are a late chunk of the page (window.DPGProductRelated, delivered through window.__dpgOnRelated),
   so the identity, price, media and actions never wait for them. Until they arrive a skeleton of the same grid holds the place; a failed or empty read hides the section. */
(()=>{const box=q('related'),grid=q('related-grid');
const show=data=>{if(signal.aborted)return;const items=(data&&data.cards)||[];grid.removeAttribute('aria-busy');box.hidden=!items.length;if(!items.length){grid.innerHTML='';return}
const card=window.DPGProductCard.create({html:safe,state:{cta:'compact'},eligible:x=>x.options});
grid.innerHTML=items.map(c=>card(c,c.options[0])).join('');
grid.addEventListener('click',e=>{const b=e.target.closest('[data-pl-detail]');if(!b)return;const c=items.find(x=>x.id===b.dataset.plDetail);if(c)__go('/san-pham/'+encodeURIComponent(c.options[0].code),b)});
grid.querySelectorAll('img').forEach(img=>{const fail=()=>{const t=document.createElement('span');t.className='pl-noimg';t.textContent='Ảnh chưa tải được';img.replaceWith(t)};img.addEventListener('error',fail,{once:true});if(img.complete&&!img.naturalWidth)fail()})};
if(window.DPGProductRelated!==undefined){show(window.DPGProductRelated);return}
if((d.related||[]).length){show({cards:d.related});return}
box.hidden=false;grid.setAttribute('aria-busy','true');grid.innerHTML='<span class="dpg-sk" style="height:300px"></span>'.repeat(4);
window.__dpgOnRelated=show;signal.addEventListener('abort',()=>{if(window.__dpgOnRelated===show)window.__dpgOnRelated=null})})();

/* single-column identity order (approved behaviour) */
const single=matchMedia('(max-width:767px)');
function syncOrder(){const left=document.querySelector('#pdp .p-left'),identity=left.querySelector('.p-product-identity'),gallery=left.querySelector('.p-gallery');const focused=document.activeElement,restore=identity.contains(focused);
if(single.matches){if(gallery.nextElementSibling!==identity)gallery.after(identity);else return}else{if(identity.nextElementSibling!==gallery)left.insertBefore(identity,gallery);else return}
if(restore)focused.focus({preventScroll:true})}
syncOrder();single.addEventListener?.('change',syncOrder,{signal});
document.title=p.brand+' '+p.code+' · '+title+' — Đông Phú Gia'; /* same format as the server title (R04 #698) */
/* First paint shows the finished layout (no layout shift); a CSS fallback reveals the page if this script never gets here. */
document.getElementById('pdp')?.setAttribute('data-ready','1');
if(history.state?.dpgPdp!==p.code)history.replaceState({...(history.state||{}),dpgPdp:p.code},'');
}

/* The next SKU's page: the same URL and response a navigation would get (edge cache included), fetched once per page view. */
function load(sku){const u=href(sku);if(!pages.has(u))pages.set(u,fetch(u,{credentials:'same-origin',headers:{Accept:'text/html'}})
  .then(r=>r.ok&&!r.redirected&&/text\/html/.test(r.headers.get('content-type')||'')?r.text():null).catch(()=>null).then(t=>{if(!t)pages.delete(u);return t}));return pages.get(u)}
const BOOT='window.DPGProduct=',REL='window.DPGProductRelated=',VAR='window.DPGProductVariants=',HEAD='link[rel=canonical],meta[name=robots],meta[name=description],meta[property^="og:"],meta[name^="twitter:"],script[type="application/ld+json"]';
function robots(display){const m=document.head.querySelector('meta[name=robots]');if(display){if(!m){const n=document.createElement('meta');n.name='robots';n.content='noindex,nofollow';n.setAttribute('data-dpg-added','');document.head.append(n)}}else if(m&&m.hasAttribute('data-dpg-added'))m.remove()}
function swapFromSnapshot(sku,push,keepFocus,e){const cur=window.DPGProduct.detail;++seq;
  if(PARTS.some(id=>!pristine.get(id)||!document.getElementById(id)))return false;
  const next={detail:{projection:e.projection,option:e.option,variants:cur.variants,specs:e.specs,related:[],media:e.media,content:e.content,voucherTerms:e.voucherTerms}};
  const y=scrollY,canon=document.head.querySelector('link[rel=canonical]');if(canon)canon.href=canon.href.replace(/\/san-pham\/[^/?#]*$/,href(sku));robots(!!e.projection.display);
  for(const id of PARTS)document.getElementById(id).replaceWith(pristine.get(id).cloneNode(true));
  if(snap&&snap.items)snap.items[cur.option.code]={projection:cur.projection,option:cur.option,specs:cur.specs,media:(cur.media||[]).filter(m=>m.url!==cur.option.photo),content:cur.content,voucherTerms:cur.voucherTerms}; /* the SKU being left is verified server data too: going back / forth stays instant */
  window.DPGProduct=next;if(push)history.pushState({dpgPdp:sku},'',href(sku));
  document.documentElement.style.cursor='';if(holdTok&&window.DPGNav){DPGNav.end(holdTok);holdTok=null}render(next);scrollTo({top:y,behavior:'instant'});
  if(keepFocus)document.querySelector('#pdp-configuration [data-pdp-sku="'+CSS.escape(sku)+'"]')?.focus({preventScroll:true});
  return true}
async function swap(sku,push,keepFocus){const fast=snapEntry(sku);if(fast){try{if(swapFromSnapshot(sku,push,keepFocus,fast))return true}catch{}}
  const my=++seq,html=await load(sku);if(my!==seq)return true;
  const doc=html&&new DOMParser().parseFromString(html,'text/html');if(!doc)return false;
  const data=[...doc.querySelectorAll('script:not([src])')].map(x=>x.textContent).find(t=>t.startsWith(BOOT));let next=null;try{next=data&&JSON.parse(data.slice(BOOT.length))}catch{}
  if(!next?.detail?.option||next.detail.option.code!==sku)return false;
  const rel=[...doc.querySelectorAll('script:not([src])')].map(x=>x.textContent).find(t=>t.startsWith(REL));let related={cards:[]};try{if(rel)related=JSON.parse(rel.slice(REL.length))}catch{}
  const vr=[...doc.querySelectorAll('script:not([src])')].map(x=>x.textContent).find(t=>t.startsWith(VAR));let variants=null;try{if(vr)variants=JSON.parse(vr.slice(VAR.length))}catch{}
  const parts=['pdp','pdp-bar','pdp-toast','pdp-modal'].map(id=>[document.getElementById(id),doc.getElementById(id)]);if(parts.some(([a,b])=>!a||!b))return false;
  const y=scrollY;
  document.head.querySelectorAll(HEAD).forEach(x=>x.remove());document.head.append(...[...doc.head.querySelectorAll(HEAD)].map(x=>document.importNode(x,true)));
  for(const [a,b] of parts)a.replaceWith(document.adoptNode(b));
  window.DPGProduct=next;window.DPGProductRelated=related;snap=variants;window.DPGProductVariants=variants||undefined;if(push)history.pushState({dpgPdp:sku},'',href(sku));
  document.documentElement.style.cursor='';if(holdTok&&window.DPGNav){DPGNav.end(holdTok);holdTok=null}render(next);scrollTo({top:y,behavior:'instant'});
  if(keepFocus)document.querySelector('#pdp-configuration [data-pdp-sku="'+CSS.escape(sku)+'"]')?.focus({preventScroll:true});
  return true}
function show(sku,push,keepFocus){swap(sku,push,keepFocus).catch(()=>false).then(ok=>{if(!ok)location.assign(href(sku))})}
window.addEventListener('popstate',e=>{const sku=e.state?.dpgPdp;if(!sku||sku===window.DPGProduct?.detail?.option?.code)return;swap(sku,false,false).catch(()=>false).then(ok=>{if(!ok)location.reload()})});
render(window.DPGProduct);
})();
