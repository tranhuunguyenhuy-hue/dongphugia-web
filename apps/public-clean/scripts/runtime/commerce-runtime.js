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
 try{await ensureSession();const r=await api('/submissions',{method:'GET'});rfqUi.mine=r.status===200?(r.data.items||[]).filter(i=>i.kind!=='order'):[]}catch{rfqUi.mine=[]}
 render();
}
async function openMine(code){
 try{const r=await api('/rfqs/'+encodeURIComponent(code),{method:'GET'});rfqUi.detail=r.status===200?r.data.rfq:{error:true};rfqUi.detailOrder=null}catch{rfqUi.detail={error:true}}
 render();if(rfqUi.detail&&rfqUi.detail.offer==='accepted')loadRfqOrder(code);
}
const STATUS={new:'Chờ xử lý',processing:'Đang xử lý',done:'Đã xử lý',cancelled:'Đã hủy'};
const linesList=ls=>ls.map(l=>'<div class="cx-mini-item"><div class="cx-thumb"></div><div><div class="cx-sku">'+esc(l.brand)+' · '+esc(l.code)+'</div><div class="cx-name">'+esc(l.name)+'</div>'+(l.finish?'<small class="cx-muted">Màu: '+esc(l.finish)+'</small>':'')+'</div><div class="cx-price"><small class="cx-muted">SL '+esc(l.qty)+'</small>'+((l.desired||l.desiredUnitVnd)?'<small class="cx-muted">Giá mong muốn '+money(l.desired||l.desiredUnitVnd)+'</small>':'')+'</div></div>').join('');
function mineHtml(){
 if(rfqUi.mine===null)return '<p class="cx-note">Đang tải…</p>';
 if(!rfqUi.mine.length)return '<p class="cx-note">Phiên này chưa có yêu cầu báo giá nào.</p>';
 return rfqUi.mine.map(i=>'<div class="cx-line"><span>'+esc(i.code)+' · '+esc(STATUS[i.status]||i.status)+'</span>'+btn('Xem','open',false,'cx-button-link',i.code)+'</div>').join('')
  +(rfqUi.detail&&!rfqUi.detail.error?'<div class="cx-state-card"><dl><dt>Mã yêu cầu</dt><dd>'+esc(rfqUi.detail.code)+'</dd><dt>Trạng thái</dt><dd>'+esc(STATUS[rfqUi.detail.status]||rfqUi.detail.status)+'</dd></dl>'+linesList(rfqUi.detail.lines||[])+((rfqUi.detail.history||[]).length?'<ul class="cx-note">'+rfqUi.detail.history.map(h=>'<li>'+esc(h.kind==='submitted'?'Đã tiếp nhận':h.kind==='status_changed'?'Cập nhật trạng thái':'Cập nhật')+(h.at?' · '+esc(new Date(h.at).toLocaleString('vi-VN')):'')+'</li>').join('')+'</ul>':'')+opsRfqHtml(rfqUi.detail)+'</div>':rfqUi.detail?.error?'<p class="cx-error" role="alert">Không mở được yêu cầu này.</p>':'');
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
  +(co.detail&&!co.detail.error?orderDetailHtml(co.detail):co.detail?'<p class="cx-error" role="alert">Không mở được đơn hàng này.</p>':'');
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
/* ---------- #704 S2-S4: quote versions, order tracking, change/cancel requests, adjustments ----------
   Every asynchronous action here is local and scoped: its own button/panel shows the busy state (<=100 ms, no global overlay), a duplicate click is ignored while busy,
   long-wait copy is truthful, and success is shown only from the server's committed answer. A timeout or network failure is UNKNOWN (pending verification): the same
   Idempotency-Key is kept, nothing is auto-resubmitted, and the person chooses "check status" or "retry with the same code". No amount is ever sent: the server owns every price. */
const ops={busy:{},err:{},unknown:{},last:{},keys:{},text:{},confirm:null,orders:{},rfqOrder:{},form:{}};
const OPS_COPY=['Đang gửi…','Hệ thống đang ghi nhận. Vui lòng giữ trang này mở.','Vẫn đang chờ xác nhận từ hệ thống. Thao tác sẽ không bị thực hiện hai lần nếu bạn thử lại.'];
const OPS_ERR={...ERR,OFFER_EXPIRED:'Báo giá này đã hết hạn. Hãy liên hệ nhân viên để nhận báo giá mới.',OFFER_WITHDRAWN:'Báo giá này đã được thu hồi.',OFFER_REPLACED:'Đã có báo giá mới thay thế báo giá này.',OFFER_DECLINED:'Báo giá này đã bị từ chối.',OFFER_ACCEPTED:'Báo giá này đã được chấp nhận.',RFQ_CLOSED:'Yêu cầu này đã đóng.',NOT_CONVERTED:'Chưa có đơn hàng từ báo giá này.',CONSENT_STALE:'Đề xuất đã thay đổi. Hãy xem lại đề xuất mới nhất rồi xác nhận.',STATE_NOT_ALLOWED:'Đơn hàng không còn ở trạng thái cho phép thao tác này.',NOT_FOUND_OR_DENIED:'Không tìm thấy mục này trong phiên hiện tại.',VALIDATION_FAILED:'Nội dung chưa hợp lệ. Vui lòng kiểm tra lại.'};
const randKey=()=>'op-'+[...crypto.getRandomValues(new Uint8Array(12))].map(x=>x.toString(16).padStart(2,'0')).join('');
const opsKey=id=>{if(!ops.keys[id]){ops.keys[id]=randKey();try{localStorage.setItem('dpg.ops.keys',JSON.stringify(ops.keys))}catch{/* memory only */}}return ops.keys[id]};
const opsKeyDone=id=>{delete ops.keys[id];try{localStorage.setItem('dpg.ops.keys',JSON.stringify(ops.keys))}catch{/* memory only */}};
try{const k=JSON.parse(localStorage.getItem('dpg.ops.keys')||'{}');if(k&&typeof k==='object')for(const [a,b] of Object.entries(k))if(/^op-[0-9a-f]{24}$/.test(b))ops.keys[a]=b}catch{/* none */}
let opsTimer=0;
function opsTick(){clearInterval(opsTimer);opsTimer=setInterval(()=>{const ids=Object.keys(ops.busy);if(!ids.length){clearInterval(opsTimer);return}for(const id of ids){const el=document.querySelector('[data-ops-progress="'+CSS.escape(id)+'"]');if(!el)continue;const s=(Date.now()-ops.busy[id].t0)/1000,i=s>=12?2:s>=4?1:0;if(el.textContent!==OPS_COPY[i])el.textContent=OPS_COPY[i]}},500)}
const opsPending=id=>ops.busy[id]?'<p class="cx-progress" role="status" aria-live="polite"><span class="cx-spin" aria-hidden="true"></span><span data-ops-progress="'+esc(id)+'">'+OPS_COPY[0]+'</span></p>':'';
const opsStatus=(id,recheck)=>opsPending(id)+(ops.err[id]?'<p class="cx-error" role="alert">'+esc(ops.err[id])+'</p>':'')+(ops.unknown[id]&&!ops.busy[id]?'<p class="cx-actions">'+btn('Kiểm tra trạng thái','ops-check',false,'cx-secondary',recheck)+' '+btn('Thử lại với cùng mã','ops-retry',false,'cx-button-link',id)+'</p>':'');
const opsBtn=(id,label,busyLabel,action,key,kind)=>'<button type="button" class="'+(kind||'cx-secondary')+'" data-cx="'+action+'" data-key="'+esc(key)+'"'+(ops.busy[id]?' aria-disabled="true" aria-busy="true"':'')+'>'+(ops.busy[id]?busyLabel:label)+'</button>';
async function opsRun(id,path,body,done,reload){
 if(ops.busy[id])return;
 ops.last[id]={path,body,done,reload};ops.busy[id]={t0:Date.now()};ops.err[id]='';ops.unknown[id]=false;opsTick();render();
 try{
  await ensureSession();
  const r=await api(path,{body,headers:{'Idempotency-Key':opsKey(id)},timeoutMs:20000});
  if(r.status===200||r.status===201){opsKeyDone(id);ops.confirm=null;done(r.data)}
  else{
   const c=r.error?.code,retry=r.error?.retry;
   if(r.status>=500&&c==='INTERNAL_ERROR'){ops.unknown[id]=true;ops.err[id]='Chưa rõ kết quả. Hãy kiểm tra trạng thái trước khi thử lại.'}
   else{ops.err[id]=OPS_ERR[c]||'Không thực hiện được. Vui lòng thử lại.';if(retry!=='safe')opsKeyDone(id);if(retry==='after_reload'&&reload)reload()}
  }
 }catch{ops.unknown[id]=true;ops.err[id]='Chưa nhận được xác nhận từ hệ thống. Kết quả có thể đã được ghi nhận: hãy kiểm tra trạng thái trước khi thử lại.'}
 finally{delete ops.busy[id];render()}
}
const setOrder=o=>{if(!o||!o.code)return;ops.orders[o.code]=o;if(co.detail&&co.detail.code===o.code)co.detail=o;if(rfqUi.detailOrder&&rfqUi.detailOrder.code===o.code)rfqUi.detailOrder=o};
async function reloadOrder(code){try{const r=await api('/orders/'+encodeURIComponent(code),{method:'GET'});if(r.status===200)setOrder(r.data.order)}catch{/* keep what is shown */}render()}
async function reloadRfq(code){try{const r=await api('/rfqs/'+encodeURIComponent(code),{method:'GET'});if(r.status===200)rfqUi.detail=r.data.rfq}catch{/* keep */}render()}
async function loadRfqOrder(code){try{const r=await api('/rfqs/'+encodeURIComponent(code)+'/order',{method:'GET'});rfqUi.detailOrder=r.status===200?r.data.order:null;if(rfqUi.detailOrder)ops.orders[rfqUi.detailOrder.code]=rfqUi.detailOrder}catch{rfqUi.detailOrder=null}render()}

const VSTATE={issued:'Đang chờ bạn phản hồi',expired:'Đã hết hạn',replaced:'Đã được thay bằng báo giá mới',withdrawn:'Đã thu hồi',declined:'Bạn đã từ chối',accepted:'Bạn đã chấp nhận'};
const PAYS={not_requested:'Chưa có hướng dẫn thanh toán',awaiting:'Chờ thanh toán',recorded:'Đã ghi nhận thanh toán'},FULS={not_started:'Chưa bắt đầu',in_progress:'Đang thực hiện',completed:'Hoàn tất'};
const CHGS={requested:'Đã gửi, chờ nhân viên xử lý',rejected:'Nhân viên không chấp nhận',cancel_accepted:'Đã chấp nhận hủy đơn',proposed:'Có đề xuất mới, cần bạn xác nhận',consented:'Bạn đã đồng ý đề xuất',declined:'Bạn đã từ chối đề xuất'};
const EVT={submitted:'Đã tiếp nhận',status_changed:'Cập nhật trạng thái',fees_confirmed:'Đã xác nhận phí',payment_instruction_issued:'Đã có hướng dẫn thanh toán',payment_instruction_voided:'Hướng dẫn thanh toán đã bị thu hồi',payment_recorded:'Đã ghi nhận thanh toán',fulfilment_recorded:'Cập nhật thực hiện đơn',quote_issued:'Có báo giá mới',quote_replaced:'Báo giá được thay mới',quote_withdrawn:'Báo giá bị thu hồi',quote_declined:'Bạn đã từ chối báo giá',quote_accepted:'Báo giá đã được chấp nhận',order_from_quote:'Đơn hàng được tạo từ báo giá',adjustment_requested:'Bạn đề nghị điều chỉnh',adjustment_answered:'Nhân viên đã phản hồi điều chỉnh',adjustment_declined:'Nhân viên không điều chỉnh',negotiation_note:'Nhân viên ghi chú',change_requested:'Bạn gửi yêu cầu đổi/hủy',change_rejected:'Yêu cầu đổi/hủy không được chấp nhận',change_cancel_accepted:'Đã chấp nhận hủy đơn',change_proposed:'Có đề xuất thay đổi',change_consented:'Bạn đã đồng ý đề xuất',change_declined:'Bạn đã từ chối đề xuất'};
const when=a=>a?' · '+esc(new Date(a).toLocaleString('vi-VN')):'';
const historyHtml=h=>(h||[]).length?'<ul class="cx-note">'+h.map(x=>'<li>'+esc(EVT[x.kind]||'Cập nhật')+when(x.at)+'</li>').join('')+'</ul>':'';
const feeText=f=>!f?'Chờ xác nhận':f.state==='confirmed'?money(f.vnd):f.state==='none'?'Không có':'Chờ xác nhận';
function msgForm(id,label,placeholder,submit,busyLabel,required){
 const t=ops.text[id]||'';
 return '<form data-ops-form="'+esc(id)+'" class="cx-form"'+(ops.busy[id]?' aria-busy="true"':'')+'><label class="cx-field">'+esc(label)+'<textarea id="ops-msg-'+esc(id)+'" data-ops-input="'+esc(id)+'" maxlength="1500" rows="3"'+(required?' required':'')+(ops.busy[id]?' readonly':'')+' placeholder="'+esc(placeholder)+'">'+esc(t)+'</textarea></label>'
  +opsStatus(id,id)+'<button class="cx-secondary" type="submit"'+(ops.busy[id]?' aria-disabled="true" aria-busy="true"':'')+'>'+(ops.busy[id]?busyLabel:submit)+'</button></form>';
}
/* ---- RFQ: quote versions (COM-07/08/09/11) ---- */
function versionHtml(rfq,v){
 const id='dec:'+rfq.code+':'+v.version,open=v.state==='issued'&&rfq.currentVersion===v.version,c=ops.confirm;
 let h='<div class="cx-state-card" data-version="'+v.version+'"><h3>Báo giá lần '+v.version+'</h3><p class="cx-status">'+esc(VSTATE[v.state]||v.state)+'</p>'
  +(v.expiresAt?'<p class="cx-note">Hiệu lực đến '+esc(new Date(v.expiresAt).toLocaleString('vi-VN'))+'</p>':'')
  +(v.lines||[]).map(l=>'<div class="cx-mini-item"><div class="cx-thumb"></div><div><div class="cx-sku">'+esc(l.brand)+' · '+esc(l.code)+'</div><div class="cx-name">'+esc(l.name)+'</div>'+(l.finish?'<small class="cx-muted">Màu: '+esc(l.finish)+'</small>':'')+'</div><div class="cx-price"><small class="cx-muted">SL '+l.qty+'</small><b>'+money(l.unitVnd*l.qty)+'</b></div></div>').join('')
  +row('Tạm tính',money(v.subtotalVnd))+(v.discountVnd?row('Giảm giá','−'+money(v.discountVnd)):'')+row('Phí lắp đặt, vận chuyển',v.fees&&v.fees.state==='confirmed'?money(v.fees.vnd):'Không có')+row('Tổng cộng',money(v.totalVnd),'cx-total')
  +(v.terms?'<p class="cx-note">'+esc(v.terms)+'</p>':'');
 if(open){
  if(c&&c.id===id)h+='<div class="cx-notice" role="alertdialog" aria-label="Xác nhận"><p>'+(c.accept?'Bạn đồng ý chấp nhận đúng báo giá lần '+v.version+' với tổng cộng '+money(v.totalVnd)+'. Hệ thống sẽ tạo đơn hàng từ báo giá này.':'Bạn từ chối báo giá lần '+v.version+'. Bạn vẫn có thể liên hệ để nhận báo giá khác.')+'</p>'+opsBtn(id,c.accept?'Xác nhận chấp nhận':'Xác nhận từ chối',OPS_COPY[0],'ops-do',id,'cta')+' '+(ops.busy[id]?'':btn('Quay lại','ops-cancel',false,'cx-button-link'))+'</div>'+opsStatus(id,rfq.code)
  else h+='<div class="cx-actions">'+btn('Chấp nhận báo giá','ops-accept',false,'cx-secondary',id)+' '+btn('Từ chối','ops-decline',false,'cx-button-link',id)+'</div>'+opsStatus(id,rfq.code)
 }
 return h+'</div>'
}
function opsRfqHtml(rfq){
 const vs=(rfq.versions||[]).slice().reverse(),adjId='adj:'+rfq.code;
 let h='<section class="cx-block"><h3>Báo giá từ nhân viên</h3>'+(vs.length?vs.map(v=>versionHtml(rfq,v)).join(''):'<p class="cx-note">Chưa có báo giá. Nhân viên sẽ liên hệ khi có.</p>')+'</section>';
 if(rfq.offer==='accepted'){
  h+='<section class="cx-block"><h3>Đơn hàng từ báo giá</h3>'+(rfqUi.detailOrder?orderDetailHtml(rfqUi.detailOrder):'<p class="cx-note">Đang tải đơn hàng…</p>')+'</section>';
 }else if(rfq.status!=='cancelled'&&rfq.status!=='done'){
  h+='<section class="cx-block"><h3>Đề nghị điều chỉnh</h3>'+(ops.form[adjId]?'<p class="cx-notice" role="status">'+esc(ops.form[adjId])+'</p>':'')+msgForm(adjId,'Nội dung đề nghị','Ví dụ: đề nghị điều chỉnh số lượng hoặc giá…','Gửi đề nghị','Đang gửi đề nghị…',true)+'<p class="cx-note">Đề nghị này không làm thay đổi báo giá hiện có cho tới khi nhân viên phát hành báo giá mới.</p></section>';
 }
 return h;
}
/* ---- Order detail: fees, payment, fulfilment, change requests with exact-digest consent (COM-05/12/13) ---- */
function proposalHtml(c){
 const p=c.proposal;if(!p)return '';
 return '<div class="cx-state-card"><h4>Đề xuất của nhân viên</h4>'+(p.lines||[]).map(l=>'<div class="cx-line"><span>'+esc(l.code||l.sku)+' · '+esc(l.name)+' × '+l.qty+'</span><b>'+money(l.unitSellingVnd*l.qty)+'</b></div>').join('')
  +row('Tạm tính',money(p.netVnd))+row('Phí lắp đặt, vận chuyển',feeText(p.fees))+row('Cần thanh toán',p.payableVnd==null?'Chờ xác nhận':money(p.payableVnd),'cx-total')+'<p class="cx-note">Đồng ý chỉ áp dụng cho đúng đề xuất này. Nếu đề xuất thay đổi, bạn sẽ phải xem và xác nhận lại.</p></div>';
}
function changeHtml(o,c){
 const id='cons:'+o.code+':'+c.ref,cf=ops.confirm;
 let h='<li data-change="'+esc(c.ref)+'"><b>'+(c.kind==='cancel'?'Yêu cầu hủy đơn':'Yêu cầu thay đổi')+'</b> · '+esc(CHGS[c.state]||c.state)+when(c.createdAt);
 if(c.state==='proposed'&&c.proposal){
  h+=proposalHtml(c);
  if(cf&&cf.id===id)h+='<div class="cx-notice" role="alertdialog" aria-label="Xác nhận"><p>'+(cf.accept?'Bạn đồng ý với đúng đề xuất ở trên. Đơn hàng sẽ được cập nhật theo đề xuất này.':'Bạn từ chối đề xuất này.')+'</p>'+opsBtn(id,cf.accept?'Xác nhận đồng ý':'Xác nhận từ chối',OPS_COPY[0],'ops-do',id,'cta')+' '+(ops.busy[id]?'':btn('Quay lại','ops-cancel',false,'cx-button-link'))+'</div>'
  else h+='<div class="cx-actions">'+btn('Đồng ý đề xuất','ops-consent',false,'cx-secondary',id)+' '+btn('Từ chối đề xuất','ops-refuse',false,'cx-button-link',id)+'</div>';
  h+=opsStatus(id,o.code)
 }
 return h+'</li>'
}
function orderDetailHtml(o){
 const live=o.status==='new'||o.status==='processing',openReq=(o.changeRequests||[]).some(c=>c.state==='requested'||c.state==='proposed'),reqId='chg:'+o.code,k=ops.form[reqId]||'change';
 return '<div class="cx-state-card" data-order="'+esc(o.code)+'"><dl><dt>Mã đơn hàng</dt><dd>'+esc(o.code)+'</dd><dt>Trạng thái</dt><dd>'+esc(ORDER_STATUS[o.status]||o.status)+'</dd><dt>Phí lắp đặt, vận chuyển</dt><dd>'+esc(feeText(o.fees))+'</dd><dt>Thanh toán</dt><dd>'+esc(PAYS[o.payment]||o.payment)+'</dd><dt>Thực hiện</dt><dd>'+esc(FULS[o.fulfilment]||o.fulfilment)+'</dd></dl>'
  +(o.lines||[]).map(l=>'<div class="cx-mini-item"><div class="cx-thumb"></div><div><div class="cx-sku">'+esc(l.brand)+' · '+esc(l.code)+'</div><div class="cx-name">'+esc(l.name)+'</div>'+(l.finish?'<small class="cx-muted">Màu: '+esc(l.finish)+'</small>':'')+'</div><div class="cx-price"><small class="cx-muted">SL '+l.qty+'</small><b>'+money(l.unitSellingVnd*l.qty)+'</b></div></div>').join('')
  +row('Tiền sản phẩm',money(o.merchandiseVnd))+(o.voucherVnd?row('Ưu đãi online','−'+money(o.voucherVnd)):'')+(o.discountVnd?row('Giảm giá báo giá','−'+money(o.discountVnd)):'')+row('Phí lắp đặt, vận chuyển',esc(feeText(o.fees)))+row('Cần thanh toán',o.payableVnd==null?'Chờ xác nhận phí':money(o.payableVnd),'cx-total')
  +(o.paymentInstruction?'<p class="cx-notice" role="status">Nhân viên sẽ hướng dẫn bạn chuyển khoản trực tiếp qua kênh liên hệ của đơn hàng này ('+esc(contact().hotline.label)+'). Website không công bố số tài khoản hay mã QR: chỉ chuyển khoản theo hướng dẫn của nhân viên và giữ chứng từ. Thanh toán chỉ được ghi nhận sau khi nhân viên kiểm tra chứng từ.</p>':o.payableVnd===0?'<p class="cx-note">Đơn này không có số tiền cần thanh toán.</p>':o.payment==='not_requested'&&o.fees&&o.fees.state==='pending'?'<p class="cx-note">Hướng dẫn thanh toán chỉ có sau khi nhân viên xác nhận phí.</p>':o.payment==='not_requested'?'<p class="cx-note">Bạn có thể thanh toán khi nhận hàng (COD) hoặc chuyển khoản theo hướng dẫn trực tiếp của nhân viên.</p>':'')
  +historyHtml(o.history)
  +((o.changeRequests||[]).length?'<h4>Yêu cầu đổi/hủy</h4><ul class="cx-note">'+o.changeRequests.map(c=>changeHtml(o,c)).join('')+'</ul>':'')
  +(live&&!openReq?'<section class="cx-block"><h4>Đổi hoặc hủy đơn</h4><fieldset class="cx-field"><legend>Loại yêu cầu</legend><label><input type="radio" name="chg-kind" data-ops-kind="'+esc(reqId)+'" value="change"'+(k==='change'?' checked':'')+'> Thay đổi</label> <label><input type="radio" name="chg-kind" data-ops-kind="'+esc(reqId)+'" value="cancel"'+(k==='cancel'?' checked':'')+'> Hủy đơn</label></fieldset>'+msgForm(reqId,k==='cancel'?'Lý do (không bắt buộc)':'Nội dung cần thay đổi','Mô tả ngắn gọn…','Gửi yêu cầu','Đang gửi yêu cầu…',k==='change')+'<p class="cx-note">Yêu cầu chỉ được thực hiện sau khi nhân viên xem xét thủ công theo chính sách thực tế của doanh nghiệp; chưa có gì thay đổi khi bạn gửi. Hệ thống không tự hoàn tiền và không xóa dữ liệu; phần đã thanh toán (nếu có) do nhân viên xử lý trực tiếp với bạn.</p></section>':'')
  +'</div>';
}
function opsAction(a,key,el){
 if(a==='ops-accept'||a==='ops-decline'||a==='ops-consent'||a==='ops-refuse'){ops.confirm={id:key,accept:a==='ops-accept'||a==='ops-consent'};render();return}
 if(a==='ops-cancel'){ops.confirm=null;render();return}
 if(a==='ops-check'){const m=/(BG|DH)-[0-9A-F]{10}/.exec(key);if(m)m[1]==='BG'?reloadRfq(m[0]):reloadOrder(m[0]);return}
 if(a==='ops-retry'){const l=ops.last[key];if(l)opsRun(key,l.path,l.body,l.done,l.reload);return}
 if(a==='ops-do'){
  const p=key.split(':');
  if(p[0]==='dec'){const rfq=p[1],ver=Number(p[2]),acc=ops.confirm&&ops.confirm.accept;
   opsRun(key,'/rfqs/'+rfq+'/versions/'+ver+'/'+(acc?'accept':'decline'),{},d=>{if(d.order)setOrder(d.order);if(d.order)rfqUi.detailOrder=d.order;if(d.rfq)rfqUi.detail=d.rfq;if(acc&&d.order)rfqUi.detail={...rfqUi.detail,offer:'accepted'};reloadRfq(rfq).then(()=>acc&&loadRfqOrder(rfq))},()=>reloadRfq(rfq))}
  else if(p[0]==='cons'){const code=p[1],ref=p[2],acc=ops.confirm&&ops.confirm.accept,o=ops.orders[code]||co.detail||rfqUi.detailOrder,c=o&&(o.changeRequests||[]).find(x=>x.ref===ref);
   const body=acc?{decision:'consent',termsDigest:c&&c.proposal&&c.proposal.termsDigest}:{decision:'decline'};
   opsRun(key,'/orders/'+code+'/change-requests/'+ref+'/decision',body,d=>{if(d.order)setOrder(d.order)},()=>reloadOrder(code))}
  return}
}
function opsSubmit(form){
 const id=form.dataset.opsForm,p=id.split(':'),msg=(ops.text[id]||'').trim();
 if(p[0]==='adj'){
  if(!msg){ops.err[id]='Hãy nhập nội dung đề nghị.';render();return}
  opsRun(id,'/rfqs/'+p[1]+'/adjustments',{message:msg},d=>{ops.text[id]='';ops.form[id]='Đã gửi đề nghị điều chỉnh. Nhân viên sẽ phản hồi trong mục Báo giá.';if(d.rfq)rfqUi.detail=d.rfq},()=>reloadRfq(p[1]))
 }else if(p[0]==='chg'){
  const kind=ops.form[id]||'change';
  if(kind==='change'&&!msg){ops.err[id]='Hãy mô tả nội dung cần thay đổi.';render();return}
  opsRun(id,'/orders/'+p[1]+'/change-requests',{kind,...(msg?{message:msg}:{})},d=>{ops.text[id]='';if(d.order)setOrder(d.order)},()=>reloadOrder(p[1]))
 }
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
  root.addEventListener('click',e=>{const b=e.target.closest('button[data-cx]');if(!b||b.disabled)return;if(b.getAttribute('aria-disabled')==='true')return;if(b.dataset.cx.startsWith('ops-'))return opsAction(b.dataset.cx,b.dataset.key,b);(page==='cart'?cartAction:page==='checkout'?checkoutAction:rfqAction)(b.dataset.cx,b.dataset.key)});
  root.addEventListener('input',e=>{const el=e.target;if(el.dataset&&el.dataset.opsInput)ops.text[el.dataset.opsInput]=el.value});
  root.addEventListener('change',e=>{const el=e.target;if(el.dataset&&el.dataset.opsKind){ops.form[el.dataset.opsKind]=el.value;render()}});
  root.addEventListener('submit',e=>{const f=e.target;if(f.dataset&&f.dataset.opsForm){e.preventDefault();opsSubmit(f)}});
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
