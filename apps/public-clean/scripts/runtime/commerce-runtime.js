/* Commerce v2 client (#703): SKU-bound cart, Mini Cart, Buy Now selection, RFQ draft, attempt protocol. Reuses the approved cx-* markup and classes.
   The browser keeps only SKU + quantity (+ a display snapshot). Every price, voucher, eligibility and digest comes from POST /api/v2/cart/check.
   No order is created here: Buy Now / "Đặt hàng" only prepares an isolated selection for the checkout task. */
(function(){
'use strict';
if(window.DPGCommerce)return;
const KEY='dpg.commerce.v1',API='/api/v2',MAX_LINES=20,MAX_QTY=99;
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>new Intl.NumberFormat('vi-VN').format(n)+' ₫';
const isSku=v=>typeof v==='string'&&/^[1-9][0-9]{0,17}$/.test(v),isQty=n=>Number.isSafeInteger(n)&&n>=1&&n<=MAX_QTY,isDesired=n=>Number.isSafeInteger(n)&&n>=1&&n<=999999999999999;
const str=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
const https=u=>{try{const x=new URL(u);return x.protocol==='https:'&&!x.username&&!x.password?x.href:''}catch{return ''}};
const contact=()=>window.DPG_CONTACT||{hotline:{label:'hotline',tel:''}};

/* ---------- pure core (also used by the parity tests) ---------- */
/** Display-only recomputation of the server's totals over SELECTED lines of a COM-01 response (instant UI between checks; the server stays authoritative). */
function localTotals(lines){
 const sel=lines.filter(l=>l.selected);
 if(!sel.length||sel.some(l=>l.state!=='ok'||!l.buy))return null;
 const merchandiseVnd=sel.reduce((n,l)=>n+l.unitPriceVnd*l.qty,0),voucherVnd=sel.reduce((n,l)=>n+l.voucherUnitVnd*l.qty,0);
 return {merchandiseVnd,voucherVnd,netVnd:merchandiseVnd-voucherVnd};
}
/** Prices, voucher or availability the customer was shown differ from the fresh server answer, per SKU (adding/removing/selecting lines is not a price change). */
function priceChanged(prev,next){
 if(!prev)return false;
 const was=new Map(prev.map(l=>[l.sku,l]));
 return next.some(l=>{const p=was.get(l.sku);return !!p&&(p.unitPriceVnd!==l.unitPriceVnd||p.voucherUnitVnd!==l.voucherUnitVnd||p.state!==l.state)});
}

/* ---------- store ---------- */
function snapOf(s){s=s||{};return{code:str(s.code,60),brand:str(s.brand,30),name:str(s.name,200),finish:str(s.finish,80),image:https(s.image)}}
function line(l){return l&&isSku(l.sku)&&isQty(l.qty)?{sku:l.sku,qty:l.qty,sel:l.sel!==false,...(isDesired(l.desired)?{desired:l.desired}:{}),snap:snapOf(l.snap)}:null}
function lines(a){const seen=new Set();return (Array.isArray(a)?a:[]).map(line).filter(l=>l&&!seen.has(l.sku)&&seen.add(l.sku)).slice(0,MAX_LINES)}
const ID=/^[A-Za-z0-9._:-]{8,100}$/;
function attempt(a){return a&&ID.test(a.attemptId)&&ID.test(a.key)&&typeof a.sig==='string'&&['sending','unknown','held','failed'].includes(a.state)?{attemptId:a.attemptId,key:a.key,sig:a.sig.slice(0,4000),state:a.state}:null}
function receipt(r){return r&&/^BG-[0-9A-F]{10}$/.test(r.code)&&Array.isArray(r.lines)?{code:r.code,status:str(r.status,20),at:Number(r.at)||0,lines:r.lines.slice(0,MAX_LINES).map(x=>({code:str(x.code,60),brand:str(x.brand,30),name:str(x.name,200),finish:str(x.finish,80),qty:isQty(x.qty)?x.qty:0,desired:isDesired(x.desiredUnitVnd)?x.desiredUnitVnd:null}))}:null}
function orderReceipt(r){return r&&/^DH-[0-9A-F]{10}$/.test(r.code)&&Array.isArray(r.lines)?{code:r.code,status:str(r.status,20),at:Number(r.at)||0,merchandiseVnd:Number(r.merchandiseVnd)||0,voucherVnd:Number(r.voucherVnd)||0,netVnd:Number(r.netVnd)||0,lines:r.lines.slice(0,MAX_LINES).map(x=>({code:str(x.code,60),brand:str(x.brand,30),name:str(x.name,200),finish:str(x.finish,80),qty:isQty(x.qty)?x.qty:0,unitSellingVnd:Number(x.unitSellingVnd)||0,unitVoucherVnd:Number(x.unitVoucherVnd)||0}))}:null}
function normalize(raw){const s=raw&&typeof raw==='object'?raw:{};return {v:1,cart:lines(s.cart),draft:lines(s.draft),buyNow:line(s.buyNow),transfer:s.transfer&&Array.isArray(s.transfer.lines)?{origin:s.transfer.origin==='cart'?'cart':'direct',lines:lines(s.transfer.lines),termsDigest:/^[0-9a-f]{64}$/.test(s.transfer.termsDigest||'')?s.transfer.termsDigest:null}:null,attempt:attempt(s.attempt),receipt:receipt(s.receipt),orderAttempt:attempt(s.orderAttempt),orderReceipt:orderReceipt(s.orderReceipt)}}
let memory=null;
function read(){try{return normalize(JSON.parse(localStorage.getItem(KEY)||'null'))}catch{return memory?normalize(memory):normalize(null)}}
let S=read();
function save(){memory=S;try{localStorage.setItem(KEY,JSON.stringify(S))}catch{/* private mode: in-memory only */}window.dispatchEvent(new Event('dpg:commerce'))}
window.addEventListener('storage',e=>{if(e.key===KEY){S=read();render()}});
const count=()=>S.cart.reduce((n,l)=>n+l.qty,0);

/* ---------- API ---------- */
let seq=0;
async function api(path,{method='POST',body,headers={},signal,timeoutMs=0}={}){
 const init={method,credentials:'same-origin',headers:{Accept:'application/json',...(method==='POST'?{'Content-Type':'application/json'}:{}),...headers},signal};
 if(body!==undefined)init.body=JSON.stringify(body);
 let timer=0;if(timeoutMs>0&&typeof AbortController==='function'){const ac=new AbortController();init.signal=ac.signal;timer=setTimeout(()=>ac.abort(),timeoutMs)} /* a timeout is "no answer": the caller treats it as UNKNOWN, never as a failure to resend automatically */
 try{
  const res=await fetch(API+path,init);let json=null;try{json=await res.json()}catch{/* not json */}
  return {status:res.status,data:json?.data??null,error:json?.error??null,meta:json?.meta??null};
 }finally{clearTimeout(timer)}
}
let sessionP=null;
const ensureSession=()=>sessionP??(sessionP=api('/session',{body:{}}).then(r=>{if(r.status!==200)sessionP=null;return r}).catch(e=>{sessionP=null;throw e}));
/** One batched COM-01 call for all lines; `selection` limits the totals to the chosen subset. */
const check=(ls,selection)=>api('/cart/check',{body:{lines:ls.map(l=>({sku:l.sku,qty:l.qty})),...(selection?{selection:selection.map(sku=>({sku}))}:{})}});

/* ---------- action loading (Owner UX requirement): local, scoped, accessible, no global overlay ---------- */
(function(){if(typeof document.createElement!=='function'||!document.head||document.getElementById('cx-loading-style'))return;const st=document.createElement('style');st.id='cx-loading-style';
 st.textContent='.cx-progress{display:flex;align-items:center;gap:8px;margin:10px 0;padding:10px 12px;border:1px solid var(--dpg-semantic-color-border-decorative);border-radius:10px;font-size:14px;line-height:1.45;background:#fff}.cx-progress[hidden]{display:none}'
 +'.cx-spin{display:inline-block;flex:none;width:16px;height:16px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:cx-spin .8s linear infinite;vertical-align:-3px}@keyframes cx-spin{to{transform:rotate(360deg)}}'
 +'@media (prefers-reduced-motion:reduce){.cx-spin{animation:none;border-right-color:currentColor;opacity:.6}}'
 +'#commerce-root [aria-busy="true"]{cursor:progress}#commerce-root button[aria-disabled="true"]{opacity:.7;cursor:progress}.cx-item[data-pending="1"] .cx-price b{opacity:.55}';
 document.head.appendChild(st)})();

/* ---------- toast ---------- */
let toastTimer;
function toast(message){let t=$('dpg-toast');if(!t){t=document.createElement('div');t.id='dpg-toast';t.setAttribute('role','status');t.setAttribute('aria-live','polite');t.style.cssText='position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:2147483000;max-width:min(92vw,520px);padding:12px 16px;border-radius:8px;background:#1f2937;color:#fff;font:600 14px/1.4 Lato,system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25)';t.hidden=true;document.body.appendChild(t)}
 clearTimeout(toastTimer);t.textContent=message;t.hidden=false;toastTimer=setTimeout(()=>{t.hidden=true},3500)}

/* ---------- public actions (PDP / cards / pages) ---------- */
function add(sku,qty,snap){
 if(!isSku(sku)||!isQty(qty))return {ok:false,message:'Số lượng không hợp lệ.'};
 const ex=S.cart.find(l=>l.sku===sku);
 if(ex){if(ex.qty+qty>MAX_QTY)return {ok:false,message:'Mỗi sản phẩm tối đa '+MAX_QTY+' trong giỏ.'};ex.qty+=qty;ex.sel=true;if(snap&&!ex.snap.name)ex.snap=snapOf(snap)}
 else{if(S.cart.length>=MAX_LINES)return {ok:false,message:'Giỏ hàng tối đa '+MAX_LINES+' dòng sản phẩm.'};S.cart.push({sku,qty,sel:true,snap:snapOf(snap)})}
 save();viewCache=null;return {ok:true,count:count()};
}
/** Buy Now: an ISOLATED selection (one SKU, one quantity). The cart is neither read nor changed. */
function buyNow(sku,qty,snap){
 if(!isSku(sku)||!isQty(qty))return {ok:false,message:'Số lượng không hợp lệ.'};
 S.buyNow={sku,qty,sel:true,snap:snapOf(snap)};S.transfer={origin:'direct',lines:[{sku,qty,sel:true,snap:snapOf(snap)}],termsDigest:null};S.orderReceipt=null;S.orderAttempt=null;save(); /* a new checkout intention replaces the previous receipt and attempt marker */
 return {ok:true,href:'/thanh-toan'};
}
/** RFQ draft: separate from the cart; the cart is never read or modified by a quote request. */
function rfqSet(items){S.draft=lines(items);save();return {ok:true,href:'/bao-gia'}}
function rfqAdd(sku,qty,snap){
 if(!isSku(sku)||!isQty(qty))return {ok:false,message:'Số lượng không hợp lệ.'};
 const ex=S.draft.find(l=>l.sku===sku);
 if(ex)ex.qty=Math.min(MAX_QTY,ex.qty+qty);else{if(S.draft.length>=MAX_LINES)return {ok:false,message:'Yêu cầu tối đa '+MAX_LINES+' dòng sản phẩm.'};S.draft.push({sku,qty,sel:true,snap:snapOf(snap)})}
 save();return {ok:true,href:'/bao-gia'};
}
window.DPGCommerce=Object.freeze({add,buyNow,rfqAdd,rfqSet,count,localTotals,priceChanged,toast,state:()=>S});

/* ---------- shared view model (one batched check per change) ---------- */
let viewCache=null,view={lines:[],totals:null,termsDigest:null,submit:null,voucher:null,loaded:false,error:null,changed:false,pending:false};
async function refresh(){
 const mine=++seq,src=S.cart;
 if(!src.length){view={...view,lines:[],totals:null,termsDigest:null,submit:null,voucher:null,loaded:true,error:null,changed:false,pending:false};render();return view}
 if(!view.pending){view.pending=true;render()}
 const sel=src.filter(l=>l.sel).map(l=>l.sku);
 let r;try{r=await check(src,sel)}catch{r=null}
 if(mine!==seq)return view;
 if(!r||r.status!==200){view={...view,pending:false,loaded:true,error:r?.error?.code==='RATE_LIMITED'?'Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.':'Chưa cập nhật được giá từ hệ thống. Giá hiển thị có thể không còn chính xác.'}}
 else{const d=r.data,prev=viewCache;view={lines:d.lines,totals:d.totals,termsDigest:d.termsDigest,submit:d.submit,voucher:d.voucher,loaded:true,pending:false,error:null,changed:view.changed||priceChanged(prev,d.lines)};viewCache=d.lines}
 render();return view;
}
function merged(){ /* local snapshot (instant paint) merged with the last authoritative answer */
 return S.cart.map(l=>{const v=view.lines.find(x=>x.sku===l.sku);return v?{...v,qty:l.qty,selected:l.sel,snap:l.snap}:{sku:l.sku,qty:l.qty,selected:l.sel,state:'pending',buy:false,quote:false,unitPriceVnd:null,listPriceVnd:null,voucherUnitVnd:0,snap:l.snap,code:l.snap.code,brand:l.snap.brand,name:l.snap.name,finish:l.snap.finish,image:l.snap.image}})
}
const img=l=>'<div class="cx-thumb">'+((l.image||l.snap?.image)?'<img src="'+esc(l.image||l.snap.image)+'" alt="'+esc(l.name||l.snap?.name)+'" referrerpolicy="no-referrer" loading="lazy">':'')+'</div>';
const identity=l=>'<div><div class="cx-sku">'+esc(l.brand||l.snap?.brand)+' · '+esc(l.code||l.snap?.code)+'</div><div class="cx-name">'+esc(l.name||l.snap?.name||'Sản phẩm '+l.sku)+'</div>'+((l.finish||l.snap?.finish)?'<small class="cx-muted">Màu: '+esc(l.finish||l.snap.finish)+'</small>':'')+'</div>';
const priceText=l=>l.state==='pending'?'…':l.state==='unavailable'?'Không còn khả dụng':l.buy&&l.unitPriceVnd?money(l.unitPriceVnd):l.quote?'Liên hệ báo giá':'Không còn khả dụng';
const row=(a,b,cls='')=>'<div class="cx-line '+cls+'"><span>'+a+'</span><b>'+b+'</b></div>';
const btn=(label,action,disabled=false,kind='cx-secondary',key)=>'<button type="button" class="'+kind+'" data-cx="'+action+'"'+(key?' data-key="'+esc(key)+'"':'')+(disabled?' disabled':'')+'>'+label+'</button>';
function totalsHtml(ls){
 const t=localTotals(ls);
 return row('Tiền sản phẩm',t?money(t.merchandiseVnd):'—')+row('Ưu đãi online',t?'−'+money(t.voucherVnd):'—')+row('Phí lắp đặt, vận chuyển','Chờ xác nhận')+row('Tạm tính',t?money(t.netVnd):'Chưa xác định','cx-total')+'<p class="cx-note">Chưa gồm phí cần xác nhận. Đây không phải số tiền thanh toán.</p>';
}

/* ---------- badge + Mini Cart ---------- */
function paintBadge(){const b=$('cx-cart-count'),t=$('cx-cart-trigger');if(!b||!t)return;const n=count();b.textContent=n;b.hidden=n===0;t.setAttribute('aria-label','Mở giỏ hàng nhanh, '+n+' sản phẩm')}
function paintMini(){
 const body=$('cx-mini-body');if(!body)return;const ls=merged();
 body.innerHTML=(ls.length?ls.map(l=>'<div class="cx-mini-item">'+img(l)+identity(l)+'<div class="cx-price"><small class="cx-muted">SL '+l.qty+'</small><b>'+esc(priceText(l))+'</b></div></div>').join(''):'<p class="cx-note">Giỏ hàng đang trống.</p>')+(ls.length?totalsHtml(ls):'')+'<div class="cx-actions">'+btn('Xem giỏ hàng','cart',false,'cta')+'</div>';
}
let miniReturn=null;
function wireMini(){
 const trigger=$('cx-cart-trigger'),dialog=$('cx-mini'),close=$('cx-mini-close');if(!trigger||!dialog||!close||dialog.dataset.wired)return;dialog.dataset.wired='1';
 trigger.addEventListener('click',e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||typeof dialog.showModal!=='function')return;e.preventDefault();miniReturn=trigger;paintMini();dialog.showModal();refresh()});
 dialog.addEventListener('click',e=>{if(e.target.closest('button[data-cx="cart"]'))location.assign('/gio-hang')});
 close.addEventListener('click',()=>dialog.close());dialog.addEventListener('close',()=>miniReturn?.focus({preventScroll:true}));
}

/* ---------- cart page ---------- */
const head=(t,d)=>'<header class="cx-head"><div><h1>'+esc(t)+'</h1><p>'+esc(d)+'</p></div><a class="cx-link" href="/danh-muc/T01">Tiếp tục mua sắm</a></header>';
function cartItem(l){
 const priced=l.buy&&l.unitPriceVnd;
 return '<article class="cx-item" data-item="'+esc(l.sku)+'"'+(view.pending?' data-pending="1"':'')+'><div class="cx-item-top"><label class="cx-check"><input type="checkbox" data-select="'+esc(l.sku)+'" aria-label="Chọn '+esc(l.code||l.snap.code)+'"'+(l.selected?' checked':'')+'></label>'+img(l)+identity(l)+'<div class="cx-price"><b>'+esc(priceText(l))+'</b>'+(priced&&l.listPriceVnd?'<del>'+money(l.listPriceVnd)+'</del>':'')+'<small class="cx-muted">'+(priced?'Đơn giá / bộ':'')+'</small></div></div>'
 +'<div class="cx-item-bottom"><div><div class="cx-step"><button type="button" data-cx="minus" data-key="'+esc(l.sku)+'" aria-label="Giảm số lượng"'+(l.qty<=1?' disabled':'')+'>−</button><output aria-label="Số lượng">'+l.qty+'</output><button type="button" data-cx="plus" data-key="'+esc(l.sku)+'" aria-label="Tăng số lượng"'+(l.qty>=MAX_QTY?' disabled':'')+'>+</button></div> '
 +'<button type="button" class="cx-button-link" data-cx="remove" data-key="'+esc(l.sku)+'">Xóa</button> <a class="cx-link" href="/san-pham/'+encodeURIComponent(l.code||l.snap.code||'')+'?sku='+encodeURIComponent(l.sku)+'">Chi tiết</a>'
 +(priced&&l.voucherUnitVnd>0?'<p class="cx-voucher">Giảm thêm khi đặt online · '+money(l.voucherUnitVnd)+'/bộ</p>':'')
 +(l.state==='unavailable'?'<p class="cx-error" role="alert">Sản phẩm này không còn hiển thị công khai. Hãy xóa khỏi giỏ.</p>':'')
 +(l.state==='ok'&&!l.buy?'<p class="cx-note">Sản phẩm chưa có giá bán trực tuyến.'+(l.quote?' Bạn có thể yêu cầu báo giá.':'')+'</p>':'')
 +'</div><div class="cx-price"><small class="cx-muted">Thành tiền</small><b>'+(priced?money(l.unitPriceVnd*l.qty):'—')+'</b></div></div></article>';
}
function cartPage(root){
 const ls=merged(),sel=ls.filter(l=>l.selected),t=localTotals(ls),s=view.submit;
 const orderOk=!!t&&!view.changed&&view.loaded&&!view.pending&&!!(s&&s.order),rfqOk=sel.length>0&&sel.every(l=>l.quote)&&view.loaded&&!view.pending;
 root.innerHTML='<div class="cx-wrap">'+head('Giỏ hàng',ls.length+' dòng sản phẩm · '+sel.length+' đã chọn')
 +'<div class="cx-grid"><section aria-label="Sản phẩm trong giỏ">'+(ls.length?'<div class="cx-toolbar"><label class="cx-check"><input type="checkbox" id="cx-all"'+(ls.every(l=>l.selected)?' checked':'')+'>Chọn tất cả</label>'+btn('Xóa đã chọn','remove-selected',!sel.length,'cx-button-link')+'</div>'+ls.map(cartItem).join(''):'<div class="cx-empty"><h2>Giỏ hàng đang trống</h2><a class="cx-link" href="/danh-muc/T01">Khám phá sản phẩm</a></div>')+'</section>'
 +'<aside class="cx-summary" data-cart-summary aria-label="Tổng đơn hàng"'+(view.pending?' aria-busy="true"':'')+'><h2>Tổng đơn hàng</h2>'+(view.pending?'<p class="cx-progress" role="status" aria-live="polite"><span class="cx-spin" aria-hidden="true"></span>Đang cập nhật giá theo hệ thống…</p>':'')+totalsHtml(ls)
 +(view.error?'<div class="cx-notice" role="alert">'+esc(view.error)+'</div>':'')
 +(view.changed?'<div class="cx-notice" role="alert">Giá hoặc ưu đãi đã thay đổi so với lần bạn xem. Kiểm tra lại rồi xác nhận.'+btn('Xác nhận giá mới','confirm-price')+'</div>':'')
 +(sel.length&&s&&!s.order&&view.loaded?'<p class="cx-note">'+(s.reasons.includes('MIXED_SELECTION')?'Bạn chọn cả sản phẩm có giá và chưa có giá. Hệ thống không tự tách: hãy bỏ chọn bớt để đặt hàng hoặc gửi báo giá.':s.reasons.includes('UNAVAILABLE_LINES')?'Có sản phẩm không còn khả dụng. Hãy xóa khỏi giỏ.':'Các sản phẩm đã chọn chưa đủ điều kiện đặt mua trực tiếp.')+'</p>':'')
 +btn('Đặt hàng ('+sel.length+')','order',!orderOk,'cta')+btn('Yêu cầu báo giá','rfq',!rfqOk)
 +'<p class="cx-note">Đặt hàng trực tuyến mở ở bước tiếp theo; lựa chọn của bạn được giữ nguyên. Yêu cầu báo giá không tạo đơn và không thay đổi giỏ hàng.</p></aside></div></div>';
 const all=$('cx-all');if(all)all.indeterminate=sel.length>0&&sel.length<ls.length;
}
function cartAction(a,key){
 const l=S.cart.find(x=>x.sku===key);
 if(a==='minus'&&l&&l.qty>1)l.qty--;else if(a==='plus'&&l&&l.qty<MAX_QTY)l.qty++;else if(a==='remove')S.cart=S.cart.filter(x=>x.sku!==key);
 else if(a==='remove-selected')S.cart=S.cart.filter(x=>!x.sel);
 else if(a==='confirm-price'){view.changed=false;render();return}
 else if(a==='order'){const sel=S.cart.filter(x=>x.sel);S.transfer={origin:'cart',lines:sel.map(x=>({...x})),termsDigest:view.termsDigest};S.orderReceipt=null;S.orderAttempt=null;save();location.assign('/thanh-toan');return}
 else if(a==='rfq'){const sel=S.cart.filter(x=>x.sel);S.draft=lines(sel.map(x=>({sku:x.sku,qty:x.qty,snap:x.snap})));save();location.assign('/bao-gia');return}
 else return;
 save();view.pending=true;render();refreshSoon(); /* feedback in the same tick; the debounced check follows */
}
let soon;const refreshSoon=()=>{clearTimeout(soon);soon=setTimeout(refresh,150)};

/* ---------- RFQ page ---------- */
const ERR={SESSION_REQUIRED:'Phiên làm việc chưa sẵn sàng. Vui lòng gửi lại.',RATE_LIMITED:'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.',UNAVAILABLE:'Hệ thống chưa nhận được yêu cầu lúc này. Thông tin của bạn được giữ lại, hãy thử lại sau.',VALIDATION_FAILED:'Vui lòng kiểm tra lại họ tên, số điện thoại, email và ghi chú.',PRODUCT_UNAVAILABLE:'Có sản phẩm không còn hiển thị công khai. Hãy xóa sản phẩm đó và gửi lại.',ITEMS_NOT_RFQ_ELIGIBLE:'Có sản phẩm hiện không nhận yêu cầu báo giá trực tuyến.',INVALID_ITEMS:'Hãy chọn ít nhất một sản phẩm.',INVALID_QUANTITY:'Số lượng không hợp lệ.',DUPLICATE_LINE:'Một sản phẩm xuất hiện hai lần.',ATTEMPT_RECOVERY_REQUIRED:'Yêu cầu này cần nhân viên xác nhận.',ATTEMPT_KEY_MISMATCH:'Lần gửi này đã gắn với mã khác. Hãy mở “Yêu cầu của tôi” để kiểm tra.',IDEMPOTENCY_KEY_REUSED:'Nội dung đã thay đổi so với lần gửi trước. Hãy gửi lại để tạo yêu cầu mới.',ORIGIN_FORBIDDEN:'Yêu cầu bị từ chối vì không đến từ trang này.',INTERNAL_ERROR:'Chưa rõ kết quả gửi.'};
const rand=n=>{const b=crypto.getRandomValues(new Uint8Array(n));return [...b].map(x=>'abcdefghijklmnopqrstuvwxyz0123456789'[x%36]).join('')};
const phoneOk=p=>/^0[35789][0-9]{8}$/.test(p.replace(/[\s().-]/g,'')),emailOk=e=>!e||(e.length<=200&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
let rfqUi={busy:false,error:'',notice:'',mine:null,detail:null,form:{name:'',phone:'',email:'',note:''},check:null};
const sigOf=(ls,c)=>JSON.stringify([ls.map(l=>[l.sku,l.qty,l.desired||null]).sort(),c.name.trim(),c.phone.replace(/[\s().-]/g,''),c.email.trim(),c.note.trim()]);
async function findMine(attemptId){try{await ensureSession();const r=await api('/submissions',{method:'GET'});return r.status===200?(r.data.items||[]).find(i=>i.attemptId===attemptId)||null:null}catch{return null}}
function finish(rfq){S.receipt=receipt({code:rfq.code,status:rfq.status,at:Date.now(),lines:rfq.lines});S.draft=[];S.attempt=null;save(); /* only the RFQ draft is consumed; the cart is untouched */ rfqUi={...rfqUi,busy:false,error:'',mine:null,form:{name:'',phone:'',email:'',note:''}}}
async function submitRfq(c){
 rfqUi.busy=true;rfqUi.error='';rfqProgressStart();render();$('cx-submit')?.focus({preventScroll:true}); /* feedback in the same tick as the click; the attempt marker is persisted before anything is sent */
 try{await submitRfqBody(c)}finally{rfqProgressStop()}
}
async function submitRfqBody(c){
 const ls=S.draft,signature=sigOf(ls,c);let a=S.attempt;
 if(!(a&&a.sig===signature)){
  if(a&&a.state==='unknown'){const hit=await findMine(a.attemptId);if(hit){const full=await api('/rfqs/'+encodeURIComponent(hit.code),{method:'GET',timeoutMs:20000});if(full.status===200){finish(full.data.rfq);render();return}}}
  a={attemptId:'att-'+rand(20),key:'rfq-'+rand(24),sig:signature,state:'sending'}; /* a changed payload is a NEW intentional attempt */
 }else a={...a,state:'sending'};
 S.attempt=a;save(); /* persisted BEFORE sending: the once-only marker survives a reload */
 const body={attemptId:a.attemptId,contact:{name:c.name.trim(),phone:c.phone.replace(/[\s().-]/g,''),...(c.email.trim()?{email:c.email.trim()}:{}),...(c.note.trim()?{note:c.note.trim()}:{})},lines:ls.map(l=>({sku:l.sku,qty:l.qty,...(l.desired?{desired:l.desired}:{})}))};
 let r=null;
 try{
  r=await api('/rfqs',{body,headers:{'Idempotency-Key':a.key},timeoutMs:25000});
  if(r.status===403&&r.error?.code==='SESSION_REQUIRED'){await ensureSession();r=await api('/rfqs',{body,headers:{'Idempotency-Key':a.key},timeoutMs:25000})} /* repeat the SAME request and key once */
 }catch{r=null}
 if(r&&r.status===200){finish(r.data.rfq);render();return}
 const code=r?.error?.code,retry=r?.error?.retry;
 if(!r||retry==='resolve_first'||r.status>=500&&code!=='UNAVAILABLE'){S.attempt={...a,state:'unknown'};rfqUi.error='Chưa rõ kết quả gửi. Chúng tôi giữ nguyên yêu cầu của bạn và không tự gửi lại. Hãy mở “Yêu cầu của tôi” để kiểm tra, hoặc bấm gửi lại bằng cùng nội dung (hệ thống không tạo trùng).'}
 else if(retry==='safe'){S.attempt={...a,state:'held'};rfqUi.error=(ERR[code]||ERR.UNAVAILABLE)+(code==='RATE_LIMITED'&&r.error.details?.retryAfter?' (khoảng '+Math.ceil(r.error.details.retryAfter/60)+' phút)':'')}
 else{S.attempt=retry==='new_attempt'?null:{...a,state:'failed'};rfqUi.error=(ERR[code]||'Không gửi được yêu cầu.')+(code==='ATTEMPT_RECOVERY_REQUIRED'?' Vui lòng gọi '+contact().hotline.label+'.':'')}
 save();rfqUi.busy=false;render();
}
async function loadMine(){
 try{await ensureSession();const r=await api('/submissions',{method:'GET'});rfqUi.mine=r.status===200?(r.data.items||[]):[]}catch{rfqUi.mine=[]}
 render();
}
async function openMine(code){
 try{const r=await api('/rfqs/'+encodeURIComponent(code),{method:'GET'});rfqUi.detail=r.status===200?r.data.rfq:{error:true}}catch{rfqUi.detail={error:true}}
 render();
}
const STATUS={new:'Chờ xử lý',processing:'Đang xử lý',done:'Đã xử lý',cancelled:'Đã hủy'};
const linesList=ls=>ls.map(l=>'<div class="cx-mini-item"><div class="cx-thumb"></div><div><div class="cx-sku">'+esc(l.brand)+' · '+esc(l.code)+'</div><div class="cx-name">'+esc(l.name)+'</div>'+(l.finish?'<small class="cx-muted">Màu: '+esc(l.finish)+'</small>':'')+'</div><div class="cx-price"><small class="cx-muted">SL '+esc(l.qty)+'</small>'+((l.desired||l.desiredUnitVnd)?'<small class="cx-muted">Giá mong muốn '+money(l.desired||l.desiredUnitVnd)+'</small>':'')+'</div></div>').join('');
function mineHtml(){
 if(rfqUi.mine===null)return '<p class="cx-note">Đang tải…</p>';
 if(!rfqUi.mine.length)return '<p class="cx-note">Phiên này chưa có yêu cầu báo giá nào.</p>';
 return rfqUi.mine.map(i=>'<div class="cx-line"><span>'+esc(i.code)+' · '+esc(STATUS[i.status]||i.status)+'</span>'+btn('Xem','open',false,'cx-button-link',i.code)+'</div>').join('')
  +(rfqUi.detail&&!rfqUi.detail.error?'<div class="cx-state-card"><dl><dt>Mã yêu cầu</dt><dd>'+esc(rfqUi.detail.code)+'</dd><dt>Trạng thái</dt><dd>'+esc(STATUS[rfqUi.detail.status]||rfqUi.detail.status)+'</dd></dl>'+linesList(rfqUi.detail.lines||[])+((rfqUi.detail.history||[]).length?'<ul class="cx-note">'+rfqUi.detail.history.map(h=>'<li>'+esc(h.kind==='submitted'?'Đã tiếp nhận':h.kind==='status_changed'?'Cập nhật trạng thái':'Cập nhật')+(h.at?' · '+esc(new Date(h.at).toLocaleString('vi-VN')):'')+'</li>').join('')+'</ul>':'')+'</div>':rfqUi.detail?.error?'<p class="cx-error" role="alert">Không mở được yêu cầu này.</p>':'');
}
const RFQ_COPY=['Đang gửi yêu cầu báo giá…','Hệ thống đang ghi nhận yêu cầu. Vui lòng giữ trang này mở; thông tin của bạn được giữ nguyên.','Vẫn đang chờ xác nhận từ hệ thống. Yêu cầu sẽ không bị gửi trùng nếu bạn thử lại.'];
let rfqTimer=0;
function rfqProgressStart(){rfqUi.t0=Date.now();clearInterval(rfqTimer);rfqTimer=setInterval(()=>{const el=$('cx-progress-text');if(!el)return;const sec=(Date.now()-rfqUi.t0)/1000,i=sec>=12?2:sec>=4?1:0;if(el.textContent!==RFQ_COPY[i])el.textContent=RFQ_COPY[i]},500)}
function rfqProgressStop(){clearInterval(rfqTimer);rfqTimer=0}
function rfqPage(root){
 if(S.receipt){const r=S.receipt;
  root.innerHTML='<div class="cx-wrap">'+head('Đã tiếp nhận yêu cầu báo giá','Chờ nhân viên xử lý')+'<section class="cx-state"><span class="cx-status">'+esc(STATUS[r.status]||'Chờ xử lý')+'</span><h2>Thông tin đã được tiếp nhận</h2><p>Đây chưa phải đơn hàng, chưa có giá, ưu đãi hay cam kết. Nhân viên sẽ liên hệ để báo giá cụ thể.</p><div class="cx-state-card"><dl><dt>Mã yêu cầu</dt><dd>'+esc(r.code)+'</dd><dt>Số dòng</dt><dd>'+r.lines.length+'</dd></dl>'+linesList(r.lines)+'</div><div class="cx-actions">'+btn('Tạo yêu cầu mới','new',false,'cta')+'<a class="cx-link" href="/danh-muc/T01">Tiếp tục mua sắm</a></div></section><section class="cx-block"><h2>Yêu cầu của tôi</h2>'+mineHtml()+'</section></div>';return}
 const ls=S.draft,f=rfqUi.form,chk=rfqUi.check;
 const bad=l=>{const v=chk?.lines.find(x=>x.sku===l.sku);return v&&(v.state!=='ok'||!v.quote)};
 const items=ls.map(l=>{const v=chk?.lines.find(x=>x.sku===l.sku),n=v&&v.state==='ok'?v:{brand:l.snap.brand,code:l.snap.code,name:l.snap.name,finish:l.snap.finish,image:l.snap.image,snap:l.snap};
  return '<div class="cx-item" data-item="'+esc(l.sku)+'"><div class="cx-item-top" style="grid-template-columns:minmax(64px,96px) minmax(0,1fr) auto">'+img(n)+identity(n)+'<div class="cx-price"><small class="cx-muted">Số lượng</small><div class="cx-step"><button type="button" data-cx="minus" data-key="'+esc(l.sku)+'" aria-label="Giảm số lượng"'+(l.qty<=1||rfqUi.busy?' disabled':'')+'>−</button><output aria-label="Số lượng">'+l.qty+'</output><button type="button" data-cx="plus" data-key="'+esc(l.sku)+'" aria-label="Tăng số lượng"'+(l.qty>=MAX_QTY||rfqUi.busy?' disabled':'')+'>+</button></div></div></div>'
  +'<label class="cx-field">Giá mong muốn / bộ (không bắt buộc, không ràng buộc)<input type="number" min="1" step="1" inputmode="numeric" data-desired="'+esc(l.sku)+'"'+(rfqUi.busy?' readonly':'')+' value="'+(l.desired||'')+'" placeholder="Để trống nếu cần tư vấn"></label>'
  +(bad(l)?'<p class="cx-error" role="alert">Sản phẩm này hiện không nhận yêu cầu báo giá. Hãy xóa khỏi yêu cầu.</p>':'')+'<button type="button" class="cx-button-link" data-cx="remove" data-key="'+esc(l.sku)+'"'+(rfqUi.busy?' disabled':'')+'>Xóa</button></div>'}).join('');
 const a=S.attempt,note=a&&(a.state==='unknown'||a.state==='held')?'<div class="cx-notice" role="status">Có một lần gửi chưa hoàn tất. Gửi lại sẽ dùng cùng mã, không tạo yêu cầu trùng.</div>':'';
 root.innerHTML='<div class="cx-wrap">'+head('Yêu cầu báo giá','Không giới hạn số lượng tối thiểu · Không cam kết giảm giá')
 +'<div class="cx-grid"><section><form id="cx-form" class="cx-form" autocomplete="on" novalidate'+(rfqUi.busy?' aria-busy="true"':'')+'><section class="cx-block"><h2>Sản phẩm yêu cầu</h2>'+(ls.length?items:'<div class="cx-empty"><p>Chưa có sản phẩm nào. Mở trang sản phẩm và chọn “Yêu cầu báo giá”.</p><a class="cx-link" href="/danh-muc/T01">Xem danh mục</a></div>')+'</section>'
 +'<section class="cx-block"><h2>Thông tin liên hệ</h2><label class="cx-field">Họ và tên<input name="name" required minlength="2" maxlength="120" autocomplete="name"'+(rfqUi.busy?' readonly':'')+' value="'+esc(f.name)+'"></label><label class="cx-field">Số điện thoại<input name="phone" type="tel" required inputmode="tel" autocomplete="tel"'+(rfqUi.busy?' readonly':'')+' value="'+esc(f.phone)+'"></label><label class="cx-field">Email (không bắt buộc)<input name="email" type="email" maxlength="200" autocomplete="email" value="'+esc(f.email)+'"></label><label class="cx-field">Ghi chú (không bắt buộc)<textarea name="note" maxlength="1500" placeholder="Thông tin cần tư vấn hoặc yêu cầu thêm">'+esc(f.note)+'</textarea></label></section>'
 +note+'<p class="cx-error" id="cx-form-error" role="alert">'+esc(rfqUi.error)+'</p>'+(rfqUi.busy?'<p class="cx-progress" id="cx-progress" role="status" aria-live="polite"><span class="cx-spin" aria-hidden="true"></span><span id="cx-progress-text">'+RFQ_COPY[0]+'</span></p>':'')+'<button class="cta" id="cx-submit" type="submit"'+(rfqUi.busy?' aria-disabled="true"':(!ls.length||ls.some(bad)?' disabled':''))+'>'+(rfqUi.busy?'Đang gửi yêu cầu…':'Gửi yêu cầu báo giá')+'</button> <a class="cx-link" href="/danh-muc/T01">Tiếp tục mua sắm</a></form></section>'
 +'<aside class="cx-summary"><h2>Thông tin yêu cầu</h2>'+row('Số dòng',String(ls.length))+'<p class="cx-note">Yêu cầu chỉ gồm mã sản phẩm và số lượng. Giá, chiết khấu, phí và điều khoản do nhân viên xác nhận trong báo giá cụ thể; không áp dụng ưu đãi bán lẻ vào giá thương lượng. Gửi yêu cầu không tạo đơn hàng và không thay đổi giỏ hàng.</p><h2>Yêu cầu của tôi</h2>'+mineHtml()+'</aside></div></div>';
}
function rfqEvents(root){
 root.addEventListener('input',e=>{const el=e.target;if(el.dataset.desired){const l=S.draft.find(x=>x.sku===el.dataset.desired),n=Number(el.value);if(l){if(isDesired(n))l.desired=n;else delete l.desired;save()}}else if(el.name in rfqUi.form)rfqUi.form[el.name]=el.value});
 root.addEventListener('submit',e=>{
  if(e.target.id!=='cx-form')return;e.preventDefault();if(rfqUi.busy)return;
  const c=rfqUi.form,err=[];if(c.name.trim().length<2||c.name.length>120)err.push('Họ tên phải từ 2–120 ký tự.');if(!phoneOk(c.phone))err.push('Số điện thoại di động Việt Nam không hợp lệ.');if(!emailOk(c.email.trim()))err.push('Email không hợp lệ.');if(c.note.length>1500)err.push('Ghi chú quá dài.');if(!S.draft.length)err.push('Hãy chọn ít nhất một sản phẩm.');
  if(err.length){rfqUi.error=err.join(' ');render();return}
  submitRfq(c);
 });
}
function rfqAction(a,key){
 if(a==='minus'||a==='plus'){const l=S.draft.find(x=>x.sku===key);if(l)l.qty=Math.max(1,Math.min(MAX_QTY,l.qty+(a==='plus'?1:-1)));save();render()}
 else if(a==='remove'){S.draft=S.draft.filter(x=>x.sku!==key);save();render()}
 else if(a==='open')openMine(key);
 else if(a==='new'){S.receipt=null;save();render()}
}
async function rfqCheck(){
 if(!S.draft.length){rfqUi.check=null;return}
 try{const r=await check(S.draft,null);rfqUi.check=r.status===200?r.data:null}catch{rfqUi.check=null}
 render();
}

/* ---------- boot / render ---------- */
let page='shell';
/* ---------- checkout (one page): COM-01 review -> COM-03 submit -> receipt "pending staff confirmation of fees" ---------- */
const ERRO={...ERR,PRICE_CHANGED:'Giá hoặc ưu đãi đã thay đổi so với lúc bạn xem. Hãy kiểm tra lại và xác nhận giá mới.',ITEMS_NOT_ORDERABLE:'Có sản phẩm hiện không đặt hàng trực tuyến được. Hãy quay lại giỏ hàng.',MIXED_SELECTION:'Bạn chọn cả sản phẩm có giá và chưa có giá. Hãy quay lại giỏ hàng và chọn lại.',PRODUCT_UNAVAILABLE:'Có sản phẩm không còn khả dụng. Hãy quay lại giỏ hàng.'};
let co={busy:false,error:'',check:null,loaded:false,pending:false,changed:false,form:{name:'',phone:'',email:'',address:'',note:''},mine:null,detail:null};
const coLines=()=>S.transfer?S.transfer.lines:[];
let coTimer=0;
const CO_COPY=['Đang gửi đơn hàng…','Hệ thống đang ghi nhận đơn hàng. Vui lòng giữ trang này mở; thông tin của bạn được giữ nguyên.','Vẫn đang chờ xác nhận từ hệ thống. Đơn hàng sẽ không bị gửi trùng nếu bạn thử lại.'];
function coProgressStart(){co.t0=Date.now();clearInterval(coTimer);coTimer=setInterval(()=>{const el=$('cx-progress-text');if(!el)return;const sec=(Date.now()-co.t0)/1000,i=sec>=12?2:sec>=4?1:0;if(el.textContent!==CO_COPY[i])el.textContent=CO_COPY[i]},500)}
function coProgressStop(){clearInterval(coTimer);coTimer=0}
async function coCheck(){
 const ls=coLines();if(!ls.length){co.check=null;co.loaded=true;co.pending=false;render();return}
 co.pending=true;render();
 let r=null;try{r=await check(ls,ls.map(l=>l.sku))}catch{r=null}
 co.pending=false;co.loaded=true;
 if(!r||r.status!==200){co.check=null;co.error='Chưa lấy được giá từ hệ thống. Hãy thử lại sau ít phút.';render();return}
 co.check=r.data;
 const reviewed=S.transfer?.termsDigest; /* the digest the customer reviewed in the cart; Buy Now has none: this page IS the review */
 co.changed=!!(reviewed&&r.data.termsDigest&&reviewed!==r.data.termsDigest);
 render();
}
const coMerged=()=>coLines().map(l=>{const v=co.check?.lines.find(x=>x.sku===l.sku);return v?{...v,qty:l.qty,snap:l.snap}:{sku:l.sku,qty:l.qty,state:'pending',buy:false,quote:false,unitPriceVnd:null,listPriceVnd:null,voucherUnitVnd:0,snap:l.snap,code:l.snap.code,brand:l.snap.brand,name:l.snap.name,finish:l.snap.finish,image:l.snap.image}});
function finishOrder(order,submitted){
 S.orderReceipt=orderReceipt({code:order.code,status:order.status,at:Date.now(),merchandiseVnd:order.merchandiseVnd,voucherVnd:order.voucherVnd,netVnd:order.netVnd,lines:order.lines});
 const sub=new Set((submitted||order.lines||[]).map(x=>x.sku));
 if(S.transfer?.origin==='cart')S.cart=S.cart.filter(l=>!sub.has(l.sku)); /* only the submitted subset is consumed; unselected lines stay */
 else S.buyNow=null; /* Buy Now never touched the cart */
 S.transfer=null;S.orderAttempt=null;save();
 co={...co,busy:false,error:'',check:null,changed:false,mine:null,form:{name:'',phone:'',email:'',address:'',note:''}};
}
async function findMineOrder(attemptId){try{await ensureSession();const r=await api('/submissions',{method:'GET'});return r.status===200?(r.data.items||[]).find(i=>i.kind==='order'&&i.attemptId===attemptId)||null:null}catch{return null}}
async function submitOrder(c){
 co.busy=true;co.error='';coProgressStart();render();$('cx-submit')?.focus({preventScroll:true}); /* feedback in the same tick; the attempt marker is persisted before anything is sent */
 try{await submitOrderBody(c)}finally{coProgressStop()}
}
async function submitOrderBody(c){
 const ls=coLines(),digest=co.check?.termsDigest,origin=S.transfer?.origin==='cart'?'cart':'buy_now';
 const signature=JSON.stringify([ls.map(l=>[l.sku,l.qty]).sort(),digest,origin,c.name.trim(),c.phone.replace(/[\s().-]/g,''),c.email.trim(),c.address.trim(),c.note.trim()]);
 let a=S.orderAttempt;
 if(!(a&&a.sig===signature)){
  if(a&&a.state==='unknown'){const hit=await findMineOrder(a.attemptId);if(hit){const full=await api('/orders/'+encodeURIComponent(hit.code),{method:'GET',timeoutMs:20000});if(full.status===200){finishOrder(full.data.order,hit.submittedLines);render();return}}}
  a={attemptId:'att-'+rand(20),key:'ord-'+rand(24),sig:signature,state:'sending'}; /* a changed payload or reviewed terms is a NEW intentional attempt */
 }else a={...a,state:'sending'};
 S.orderAttempt=a;save();
 const body={attemptId:a.attemptId,origin,contact:{name:c.name.trim(),phone:c.phone.replace(/[\s().-]/g,''),address:c.address.trim(),...(c.email.trim()?{email:c.email.trim()}:{}),...(c.note.trim()?{note:c.note.trim()}:{})},lines:ls.map(l=>({sku:l.sku,qty:l.qty})),expected:{termsDigest:digest}};
 let r=null;
 try{
  r=await api('/orders',{body,headers:{'Idempotency-Key':a.key},timeoutMs:25000});
  if(r.status===403&&r.error?.code==='SESSION_REQUIRED'){await ensureSession();r=await api('/orders',{body,headers:{'Idempotency-Key':a.key},timeoutMs:25000})} /* repeat the SAME request and key once */
 }catch{r=null}
 if(r&&(r.status===200||r.status===201)){finishOrder(r.data.order,r.data.submittedLines);render();return}
 const code=r?.error?.code,retry=r?.error?.retry;
 if(!r||retry==='resolve_first'||r.status>=500&&code!=='UNAVAILABLE'){S.orderAttempt={...a,state:'unknown'};co.error='Chưa rõ kết quả gửi đơn. Chúng tôi giữ nguyên giỏ hàng và thông tin của bạn và không tự gửi lại. Hãy mở “Đơn hàng của tôi” để kiểm tra, hoặc bấm gửi lại bằng cùng nội dung (hệ thống không tạo trùng).'}
 else if(code==='PRICE_CHANGED'){S.orderAttempt=null;co.changed=true;co.error=ERRO.PRICE_CHANGED;await coCheck()}
 else if(retry==='safe'){S.orderAttempt={...a,state:'held'};co.error=(ERRO[code]||ERRO.UNAVAILABLE)+(code==='RATE_LIMITED'&&r.error.details?.retryAfter?' (khoảng '+Math.ceil(r.error.details.retryAfter/60)+' phút)':'')}
 else{S.orderAttempt=retry==='new_attempt'?null:{...a,state:'failed'};co.error=(ERRO[code]||'Không gửi được đơn hàng.')+(code==='ATTEMPT_RECOVERY_REQUIRED'?' Vui lòng gọi '+contact().hotline.label+'.':'')}
 save();co.busy=false;render();
}
async function loadMineOrders(){
 try{await ensureSession();const r=await api('/submissions',{method:'GET'});co.mine=r.status===200?(r.data.items||[]).filter(i=>i.kind==='order'):[]}catch{co.mine=[]}
 render();
}
async function openOrder(code){
 try{const r=await api('/orders/'+encodeURIComponent(code),{method:'GET'});co.detail=r.status===200?r.data.order:{error:true}}catch{co.detail={error:true}}
 render();
}
const ORDER_STATUS={new:'Chờ nhân viên xác nhận',processing:'Đang xử lý',done:'Hoàn tất',cancelled:'Đã hủy'};
function coMineHtml(){
 if(co.mine===null)return '<p class="cx-note">Đang tải…</p>';
 if(!co.mine.length)return '<p class="cx-note">Phiên này chưa có đơn hàng nào.</p>';
 return co.mine.map(i=>'<div class="cx-line"><span>'+esc(i.code)+' · '+esc(ORDER_STATUS[i.status]||i.status)+'</span>'+btn('Xem','open',false,'cx-button-link',i.code)+'</div>').join('')
  +(co.detail&&!co.detail.error?'<div class="cx-state-card"><dl><dt>Mã đơn hàng</dt><dd>'+esc(co.detail.code)+'</dd><dt>Trạng thái</dt><dd>'+esc(ORDER_STATUS[co.detail.status]||co.detail.status)+'</dd><dt>Phí</dt><dd>Chờ xác nhận</dd><dt>Tạm tính</dt><dd>'+money(co.detail.netVnd)+'</dd></dl></div>':co.detail?'<p class="cx-error" role="alert">Không mở được đơn hàng này.</p>':'');
}
function checkoutPage(root){
 if(S.orderReceipt){const r=S.orderReceipt;
  root.innerHTML='<div class="cx-wrap">'+head('Đã tiếp nhận đơn hàng','Chờ nhân viên xác nhận phí')+'<section class="cx-state"><span class="cx-status">'+esc(ORDER_STATUS.new)+'</span><h2>Thông tin đơn hàng đã được tiếp nhận</h2><p>Đây chưa phải đơn hàng đã xác nhận. Nhân viên sẽ xác nhận phí lắp đặt, vận chuyển và chi tiết giao nhận rồi liên hệ với bạn; chưa có hướng dẫn thanh toán ở bước này.</p><div class="cx-state-card"><dl><dt>Mã đơn hàng</dt><dd>'+esc(r.code)+'</dd><dt>Số dòng</dt><dd>'+r.lines.length+'</dd></dl>'
   +r.lines.map(l=>'<div class="cx-mini-item"><div class="cx-thumb"></div><div><div class="cx-sku">'+esc(l.brand)+' · '+esc(l.code)+'</div><div class="cx-name">'+esc(l.name)+'</div>'+(l.finish?'<small class="cx-muted">Màu: '+esc(l.finish)+'</small>':'')+'</div><div class="cx-price"><small class="cx-muted">SL '+l.qty+'</small><b>'+money(l.unitSellingVnd*l.qty)+'</b></div></div>').join('')
   +row('Tiền sản phẩm',money(r.merchandiseVnd))+row('Ưu đãi online','−'+money(r.voucherVnd))+row('Phí lắp đặt, vận chuyển','Chờ xác nhận')+row('Tạm tính',money(r.netVnd),'cx-total')+'</div>'
   +'<p class="cx-note">Mã đơn hàng chỉ xem được trong phiên này. Hãy lưu lại mã.</p><div class="cx-actions"><a class="cx-link" href="/danh-muc/T01">Tiếp tục mua sắm</a> '+btn('Đơn hàng của tôi','mine',false,'cx-button-link')+'</div>'
   +(co.mine!==null?'<section class="cx-block"><h2>Đơn hàng của tôi</h2>'+coMineHtml()+'</section>':'')+'</section></div>';
  return}
 const ls=coMerged(),f=co.form,d=co.check,s=d?.submit,t=d?.totals,orderOk=!!(s&&s.order&&t&&d.termsDigest)&&!co.changed&&!co.pending;
 if(!ls.length){root.innerHTML='<div class="cx-wrap">'+head('Đặt hàng','Chưa có sản phẩm để đặt')+'<div class="cx-empty"><h2>Chưa có sản phẩm để đặt hàng</h2><p>Chọn sản phẩm trong giỏ hàng hoặc dùng “Mua ngay” ở trang sản phẩm.</p><a class="cx-link" href="/gio-hang">Mở giỏ hàng</a></div>'+(co.mine&&co.mine.length?'<section class="cx-block"><h2>Đơn hàng của tôi</h2>'+coMineHtml()+'</section>':'')+'</div>';return}
 const why=co.loaded&&s&&!s.order?(s.reasons.includes('MIXED_SELECTION')?'Bạn chọn cả sản phẩm có giá và chưa có giá. Hệ thống không tự tách: hãy quay lại giỏ hàng để chọn lại.':s.reasons.includes('UNAVAILABLE_LINES')?'Có sản phẩm không còn khả dụng. Hãy quay lại giỏ hàng.':'Các sản phẩm đã chọn chưa đặt hàng trực tuyến được. Bạn có thể yêu cầu báo giá.'):'';
 const items=ls.map(l=>'<article class="cx-item" data-item="'+esc(l.sku)+'"'+(co.pending?' data-pending="1"':'')+'><div class="cx-item-top" style="grid-template-columns:minmax(64px,96px) minmax(0,1fr) auto">'+img(l)+identity(l)+'<div class="cx-price"><b>'+esc(priceText(l))+'</b><small class="cx-muted">SL '+l.qty+'</small>'+(l.buy&&l.unitPriceVnd?'<b>'+money(l.unitPriceVnd*l.qty)+'</b>':'')+'</div></div></article>').join('');
 const a=S.orderAttempt,note=a&&(a.state==='unknown'||a.state==='held')?'<div class="cx-notice" role="status">Có một lần gửi chưa hoàn tất. Gửi lại sẽ dùng cùng mã, không tạo đơn trùng.</div>':'';
 const ro=co.busy?' readonly':'';
 root.innerHTML='<div class="cx-wrap">'+head('Đặt hàng','Một trang · không cần tài khoản')
 +'<div class="cx-grid"><section><form id="cx-form" class="cx-form" autocomplete="on" novalidate'+(co.busy?' aria-busy="true"':'')+'><section class="cx-block"><h2>Sản phẩm</h2>'+items+'</section>'
 +'<section class="cx-block"><h2>Thông tin nhận hàng</h2><label class="cx-field">Họ và tên<input name="name" required minlength="2" maxlength="120" autocomplete="name"'+ro+' value="'+esc(f.name)+'"></label><label class="cx-field">Số điện thoại<input name="phone" type="tel" required inputmode="tel" autocomplete="tel"'+ro+' value="'+esc(f.phone)+'"></label><label class="cx-field">Địa chỉ nhận hàng<input name="address" required minlength="5" maxlength="300" autocomplete="street-address"'+ro+' value="'+esc(f.address)+'"></label><label class="cx-field">Email (không bắt buộc)<input name="email" type="email" maxlength="200" autocomplete="email"'+ro+' value="'+esc(f.email)+'"></label><label class="cx-field">Ghi chú (không bắt buộc)<textarea name="note" maxlength="1500" rows="3"'+ro+'>'+esc(f.note)+'</textarea></label></section>'
 +note+(co.changed?'<div class="cx-notice" role="alert">Giá hoặc ưu đãi đã thay đổi so với lúc bạn xem. Kiểm tra lại tổng bên phải rồi xác nhận.'+btn('Xác nhận giá mới','confirm-price')+'</div>':'')+(why?'<p class="cx-note" role="status">'+esc(why)+'</p>':'')
 +'<p class="cx-error" id="cx-form-error" role="alert">'+esc(co.error)+'</p>'+(co.busy?'<p class="cx-progress" id="cx-progress" role="status" aria-live="polite"><span class="cx-spin" aria-hidden="true"></span><span id="cx-progress-text">'+CO_COPY[0]+'</span></p>':'')
 +'<button class="cta" id="cx-submit" type="submit"'+(co.busy?' aria-disabled="true"':(!orderOk?' disabled':''))+'>'+(co.busy?'Đang gửi đơn hàng…':'Đặt hàng')+'</button> <a class="cx-link" href="/gio-hang">Quay lại giỏ hàng</a></form></section>'
 +'<aside class="cx-summary" aria-label="Tổng đơn hàng"'+(co.pending?' aria-busy="true"':'')+'><h2>Tổng đơn hàng</h2>'+(co.pending?'<p class="cx-progress" role="status" aria-live="polite"><span class="cx-spin" aria-hidden="true"></span>Đang cập nhật giá theo hệ thống…</p>':'')
 +row('Tiền sản phẩm',t?money(t.merchandiseVnd):'—')+row('Ưu đãi online',t?'−'+money(t.voucherVnd):'—')+row('Phí lắp đặt, vận chuyển','Chờ xác nhận')+row('Tạm tính',t?money(t.netVnd):'Chưa xác định','cx-total')
 +'<p class="cx-note">Đơn hàng được tiếp nhận để nhân viên xác nhận phí và chi tiết giao nhận. Chưa có hướng dẫn thanh toán và chưa tính là đơn hàng đã xác nhận. Giá và ưu đãi do hệ thống tính tại thời điểm gửi.</p><h2>Đơn hàng của tôi</h2>'+coMineHtml()+'</aside></div></div>';
}
function checkoutEvents(root){
 root.addEventListener('input',e=>{const el=e.target;if(el.name in co.form)co.form[el.name]=el.value});
 root.addEventListener('submit',e=>{
  if(e.target.id!=='cx-form')return;e.preventDefault();if(co.busy)return;
  const c=co.form,err=[];if(c.name.trim().length<2||c.name.length>120)err.push('Họ tên phải từ 2–120 ký tự.');if(!phoneOk(c.phone))err.push('Số điện thoại di động Việt Nam không hợp lệ.');if(c.address.trim().length<5||c.address.length>300)err.push('Địa chỉ nhận hàng phải từ 5–300 ký tự.');if(!emailOk(c.email.trim()))err.push('Email không hợp lệ.');if(c.note.length>1500)err.push('Ghi chú quá dài.');
  if(err.length){co.error=err.join(' ');render();return}
  submitOrder(c);
 });
}
function checkoutAction(a,key){
 if(a==='confirm-price'){co.changed=false;if(S.transfer&&co.check)S.transfer.termsDigest=co.check.termsDigest;save();render()}
 else if(a==='open')openOrder(key);
 else if(a==='mine')loadMineOrders();
}
function render(){
 paintBadge();if($('cx-mini')?.open)paintMini();
 const root=$('cx-app');if(!root)return;
 const focus=document.activeElement,id=focus&&root.contains(focus)?(focus.name||focus.id||focus.dataset?.desired&&('desired:'+focus.dataset.desired)):null,pos=focus&&typeof focus.selectionStart==='number'?focus.selectionStart:null;
 if(page==='cart')cartPage(root);else if(page==='rfq')rfqPage(root);else if(page==='checkout')checkoutPage(root);
 if(id){const el=root.querySelector('[name="'+CSS.escape(id)+'"],#'+CSS.escape(id))||(id.startsWith('desired:')?root.querySelector('[data-desired="'+CSS.escape(id.slice(8))+'"]'):null);if(el){el.focus({preventScroll:true});if(pos!==null&&typeof el.setSelectionRange==='function'){try{el.setSelectionRange(pos,pos)}catch{/* not text */}}}}
}
function boot(){
 wireMini();paintBadge();window.addEventListener('dpg:commerce',()=>{paintBadge();if($('cx-mini')?.open)paintMini()});
 const root=$('cx-app');page=root?.dataset.cxPage||'shell';
 /* Product-card CTA (listing, search, home, related): one delegated handler, capture phase so the design's demo handler never runs. */
 document.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-pl-action]');if(!b||!b.dataset.plSku)return;
  e.preventDefault();e.stopImmediatePropagation();
  const card=b.closest('[data-pl-card]'),text=sel=>card?.querySelector(sel)?.textContent?.trim()||'';
  const r=add(b.dataset.plSku,1,{code:b.dataset.plCode,brand:text('.pl-brand'),name:card?.querySelector('.pl-name')?.getAttribute('title')||text('.pl-name-text'),finish:text('.pl-finish'),image:card?.querySelector('.pl-photo img')?.src});
  toast(r.ok?'Đã thêm '+b.dataset.plCode+' vào giỏ hàng ('+r.count+').':r.message);
 },true);
 if(root){
  root.addEventListener('click',e=>{const b=e.target.closest('button[data-cx]');if(!b||b.disabled)return;(page==='cart'?cartAction:page==='checkout'?checkoutAction:rfqAction)(b.dataset.cx,b.dataset.key)});
  if(page==='cart'){
   root.addEventListener('change',e=>{const el=e.target;if(el.id==='cx-all'){S.cart.forEach(l=>l.sel=el.checked)}else if(el.dataset.select){const l=S.cart.find(x=>x.sku===el.dataset.select);if(l)l.sel=el.checked}else return;save();render();refreshSoon()});
   render();ensureSession().catch(()=>{});refresh();
  }else if(page==='rfq'){rfqEvents(root);render();loadMine();rfqCheck()}
  else if(page==='checkout'){checkoutEvents(root);render();ensureSession().catch(()=>{});coCheck();loadMineOrders()}
 }
 window.addEventListener('pageshow',e=>{if(e.persisted){S=read();render()}});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
window.DPGCommerceCore=Object.freeze({localTotals,priceChanged,normalize});
})();
