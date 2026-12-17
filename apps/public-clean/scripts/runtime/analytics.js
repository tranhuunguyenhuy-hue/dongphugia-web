/* R04 #697 conversion analytics (GA4). Loaded only when the Worker has a GA4 measurement id (env GA4_MEASUREMENT_ID); without it this file is never requested.
   Counts actions, never people: no name, phone, email, address or note is read or sent. Commerce code is untouched: events come from clicks, the public
   window.DPGCommerce state/'dpg:commerce' event, history navigation and the status of the two submit calls (the request body is never read).
   Off for visitors who send Do Not Track or Global Privacy Control. gtag.js loads after the page is idle, so first paint and R02.1 timings are unaffected. */
(()=>{
const el=document.currentScript,ID=el&&el.dataset.ga4;
if(!ID||!/^G-[A-Z0-9]{6,12}$/.test(ID)||window.__dpgGa)return;
if(navigator.doNotTrack==='1'||window.doNotTrack==='1'||navigator.globalPrivacyControl===true)return;
window.__dpgGa=1;
window.dataLayer=window.dataLayer||[];
function gtag(){window.dataLayer.push(arguments)}
window.gtag=window.gtag||gtag;
gtag('js',new Date());
gtag('config',ID,{allow_google_signals:false,allow_ad_personalization_signals:false});
const load=()=>{const s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(ID);document.head.appendChild(s)};
if('requestIdleCallback' in window)requestIdleCallback(load,{timeout:4000});else setTimeout(load,2000);

const pageType=()=>{const p=location.pathname;return p==='/'?'home':p.startsWith('/danh-muc/')?'category':p.startsWith('/san-pham/')?'product':p.startsWith('/bai-viet')?'article':p==='/gio-hang'?'cart':p==='/bao-gia'?'rfq':p==='/thanh-toan'?'checkout':p==='/tim-kiem'?'search':'other'};
const send=(name,params)=>{try{gtag('event',name,Object.assign({page_type:pageType()},params))}catch{/* analytics never breaks the page */}};
const item=()=>{const d=window.DPGProduct&&window.DPGProduct.detail;if(!d||!d.option)return null;const o=d.option,p=d.projection||{};
  return {item_id:String(o.code||''),item_brand:String(o.brand||''),item_category:String(o.type||'').slice(0,3),offering:p.display?'info':(p.canBuy&&o.price>0)?'buy':o.price>0?'priced':'contact'}};

/* view_item: the product page, and every in-page variant change (pdp-runtime sets window.DPGProduct before it pushes the new URL). */
let lastItem='';
const viewItem=()=>{if(pageType()!=='product')return;const i=item();if(!i||i.item_id===lastItem)return;lastItem=i.item_id;send('view_item',{items:[i]})};
const push=history.pushState;
history.pushState=function(){const r=push.apply(this,arguments);setTimeout(viewItem,0);return r};
addEventListener('popstate',()=>setTimeout(viewItem,0));
if(document.readyState==='loading')addEventListener('DOMContentLoaded',()=>setTimeout(viewItem,0));else setTimeout(viewItem,0);

/* call_click / zalo_click: delegated, so links the page builds later are covered as well. */
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href]');if(!a)return;const h=a.getAttribute('href')||'';
  if(/^tel:/i.test(h))send('call_click',{item_category:(item()||{}).item_category});
  else if(/^https?:\/\/(?:[a-z0-9-]+\.)?zalo\.me\//i.test(h))send('zalo_click',{item_category:(item()||{}).item_category})},true);

/* add_to_cart: the cart quantity went up (any add button, any page). */
let qty=null;
const cartQty=()=>{try{return window.DPGCommerce?window.DPGCommerce.state().cart.reduce((n,l)=>n+l.qty,0):null}catch{return null}};
addEventListener('dpg:commerce',()=>{const n=cartQty();if(n===null)return;if(qty!==null&&n>qty)send('add_to_cart',{quantity:n-qty,items:item()?[item()]:undefined});qty=n});
addEventListener('DOMContentLoaded',()=>{qty=cartQty()});

/* begin_checkout: the order page opened. */
if(pageType()==='checkout')send('begin_checkout');

/* generate_lead / purchase: a successful submit. Only the status is read; each Idempotency-Key counts once. */
const seen=new Set(),f=window.fetch;
if(typeof f==='function')window.fetch=function(input,init){const p=f.apply(this,arguments);
  try{const u=new URL(typeof input==='string'?input:input.url,location.href),m=String((init&&init.method)||(typeof input==='object'&&input.method)||'GET').toUpperCase();
    const ev=m==='POST'&&u.origin===location.origin?(u.pathname==='/api/v2/rfqs'?'generate_lead':u.pathname==='/api/v2/orders'?'purchase':''):'';
    if(ev){const h=init&&init.headers,key=h&&(h['Idempotency-Key']||(typeof h.get==='function'&&h.get('Idempotency-Key')))||'';
      p.then(r=>{if(r&&r.ok&&!seen.has(ev+key)){if(key)seen.add(ev+key);send(ev,ev==='purchase'?{transaction_id:String(key||Date.now()),currency:'VND'}:{})}},()=>{})}}catch{}
  return p};
})();
