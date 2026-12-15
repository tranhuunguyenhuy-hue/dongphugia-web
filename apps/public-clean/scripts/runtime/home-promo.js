/* Homepage Refinement PL-D01..D07: "Ưu đãi độc quyền online" promotional listing.
   Real eligible offers only (window.DPGHomeCatalogue.promo, verified vouchers); existing shared Product Card unchanged;
   group tabs (Tất cả + groups with eligible offers); desktop 4.5 / iPad 3.5 carousel, mobile 2x2 grid; CTA to the existing
   Listing with offer + group filters. Section stays hidden when no eligible offer exists (Section 07 has no campaign data). */
(()=>{
'use strict';
const promo=window.DPGHomeCatalogue&&window.DPGHomeCatalogue.promo;
if(!promo)return;
function mountPromo(cfg){
const data=promo[cfg.key];
const root=document.getElementById(cfg.rootId);
if(!root||!data||!data.cards.length)return;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const HEADER_GROUPS=typeof groups!=='undefined'?groups:[];
const ORDER=['T01','T05','T03','T04','T02','T06','T07','T08','T09','T10'];
const byId=new Map(data.cards.map(c=>[c.id,c]));
const tabs=[['all','Tất cả',data.all],...ORDER.filter(g=>(data.groups[g]||[]).length).map(g=>{const h=HEADER_GROUPS.find(x=>x.id===g);return [g,(h&&h.label)||g,data.groups[g]]})];
const card=window.DPGProductCard.create({html:esc,state:{cta:'compact'},eligible:p=>p.options});
const rail=root.querySelector('.dpg-promo-rail'),tabList=root.querySelector('.dpg-promo-tabs'),cta=root.querySelector('[data-promo-cta]'),prev=root.querySelector('[data-promo-step="-1"]'),next=root.querySelector('[data-promo-step="1"]');
let active='all';
tabList.innerHTML=tabs.map(([id,label],i)=>'<button type="button" role="tab" id="'+cfg.key+'-tab-'+esc(id)+'" aria-controls="'+cfg.railId+'" aria-selected="'+(i===0)+'" tabindex="'+(i===0?0:-1)+'" data-promo-tab="'+esc(id)+'">'+esc(label)+'</button>').join('');
function markDividers(){const cells=[...rail.querySelectorAll('.pl-cell')].filter(c=>getComputedStyle(c).display!=='none');const grid=getComputedStyle(rail).gridAutoFlow.startsWith('row');cells.forEach((c,i)=>{c.classList.toggle('pl-div-right',grid?i%2===0&&i+1<cells.length:i+1<cells.length);c.classList.toggle('pl-div-bottom',grid&&i+2<cells.length)})}
if('ResizeObserver'in window)new ResizeObserver(()=>markDividers()).observe(rail);
function bindImages(){rail.querySelectorAll('img').forEach(img=>{const fail=()=>{const t=document.createElement('span');t.className='pl-noimg';t.textContent='Ảnh chưa tải được';img.replaceWith(t)};img.addEventListener('error',fail,{once:true});if(img.complete&&!img.naturalWidth)fail()})}
function sync(){const max=rail.scrollWidth-rail.clientWidth;prev.disabled=rail.scrollLeft<2;next.disabled=rail.scrollLeft>=max-2;root.querySelector('.ml-bottom').hidden=max<=2}
function render(){const t=tabs.find(x=>x[0]===active)||tabs[0];const ids=t[2].filter(id=>byId.has(id));
  rail.innerHTML=ids.map(id=>{const c=byId.get(id);return card(c,c.options[0])}).join('');bindImages();markDividers();rail.scrollLeft=0;
  rail.setAttribute('aria-label',cfg.railLabel+' · '+t[1]);
  cta.href='/danh-muc/'+(active==='all'?'tat-ca':encodeURIComponent(active))+'?offer='+cfg.offer;
  tabList.querySelectorAll('[data-promo-tab]').forEach(b=>{const on=b.dataset.promoTab===active;b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1});
  requestAnimationFrame(sync)}
tabList.addEventListener('click',e=>{const b=e.target.closest('[data-promo-tab]');if(b&&b.dataset.promoTab!==active){active=b.dataset.promoTab;render()}});
tabList.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;const bs=[...tabList.querySelectorAll('[data-promo-tab]')],i=bs.findIndex(b=>b.dataset.promoTab===active);const n=e.key==='Home'?0:e.key==='End'?bs.length-1:(i+(e.key==='ArrowRight'?1:-1)+bs.length)%bs.length;active=bs[n].dataset.promoTab;render();bs[n].focus();e.preventDefault()});
root.addEventListener('click',e=>{const s=e.target.closest('[data-promo-step]');if(s){rail.scrollBy({left:Number(s.dataset.promoStep)*Math.max(120,rail.clientWidth*.85),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});return}
  const d=e.target.closest('[data-pl-detail]');if(d){e.stopPropagation();const c=byId.get(d.dataset.plDetail);if(c){const u='/san-pham/'+encodeURIComponent(c.options[0].code);if(window.DPGNav)DPGNav.go(u,d);else location.assign(u)}}});
rail.addEventListener('scroll',sync,{passive:true});if('ResizeObserver'in window)new ResizeObserver(sync).observe(rail);
root.hidden=false;render();
}
mountPromo({key:'voucher',rootId:'hp-offer-online',railId:'promo-online-rail',railLabel:'Ưu đãi online',offer:'voucher'});
mountPromo({key:'sale',rootId:'hp-offer-sale',railId:'promo-sale-rail',railLabel:'Sản phẩm đang khuyến mãi',offer:'sale'});
})();
