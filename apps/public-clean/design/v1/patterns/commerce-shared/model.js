/* Pure calculations; prototype fixtures only. */
(function(root){
const validPrice=n=>Number.isSafeInteger(n)&&n>0;
const validQty=n=>Number.isSafeInteger(n)&&n>=1&&n<=99;
function serviceOptions(l){const a=[{id:'none',fee:0,label:'Không cần lắp đặt'}];if(l.buy&&validPrice(l.price)&&validPrice(l.install)){a.push({id:'install',fee:l.install,label:'Lắp mới'});if(validPrice(l.remove))a.push({id:'replace',fee:l.install+l.remove,label:'Tháo cũ & lắp mới'})}return a}
function fee(l){return serviceOptions(l).find(x=>x.id===l.service)?.fee??null}
function summarize(lines){const selected=lines.filter(l=>l.selected);let merchandise=0,services=0,voucher=0,invalidVoucher=false,invalidService=false;const eligible=selected.length>0&&selected.every(l=>l.buy&&validPrice(l.price)&&validQty(l.quantity));for(const l of selected){if(!l.buy||!validPrice(l.price)||!validQty(l.quantity))continue;merchandise+=l.price*l.quantity;const f=fee(l);if(f===null)invalidService=true;else services+=f*l.quantity;if(l.voucherAllowed){if(!Number.isSafeInteger(l.voucher)||l.voucher<0||l.voucher>=l.price){invalidVoucher=true;continue}voucher+=l.voucher*l.quantity}}const orderable=eligible&&!invalidVoucher&&!invalidService,quotable=selected.length>0&&selected.every(l=>l.quote&&validQty(l.quantity));return {selected:selected.length,merchandise,services,voucher,invalidVoucher,invalidService,orderable,quotable,total:orderable?merchandise+services-voucher:null}}
function setQuantity(l,n){return validQty(n)?{...l,quantity:n}:l}
function setService(l,id){return serviceOptions(l).some(x=>x.id===id)?{...l,service:id}:l}
function selectedLines(lines){return lines.filter(l=>l.selected).map(l=>({...l}))}
function matchesSnapshot(lines,snapshot){const current=lines.filter(l=>l.selected);if(current.length!==snapshot.length)return false;const fields=['key','sku','price','quantity','service','install','remove','voucher','voucherAllowed','buy','quote'];return snapshot.every(s=>current.some(l=>fields.every(f=>l[f]===s[f])))}
function consume(lines,snapshot,origin){if(origin!=='cart')return lines.map(l=>({...l}));const keys=new Set(snapshot.map(l=>l.key));return lines.filter(l=>!keys.has(l.key))}
function canAccept(version,activeVersion,now,alreadyAccepted){return !alreadyAccepted&&version.id===activeVersion&&version.state==='issued'&&Number.isFinite(version.expiresAt)&&version.expiresAt>now&&validPrice(version.total)}
function contactErrors(c,order){const e=[];if(c.name.trim().length<2||c.name.length>120)e.push('Họ tên phải từ 2–120 ký tự.');if(!/^0[35789][0-9]{8}$/.test(c.phone.replace(/[\s().-]/g,'')))e.push('Số điện thoại di động Việt Nam không hợp lệ.');if(c.email&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)||c.email.length>200))e.push('Email không hợp lệ.');if(order&&(c.address.trim().length<5||c.address.length>400))e.push('Địa chỉ giao hàng chưa đầy đủ.');if(c.note.length>1500)e.push('Ghi chú quá dài.');return e}
root.DPGCommerceModel={validPrice,validQty,serviceOptions,fee,summarize,setQuantity,setService,selectedLines,matchesSnapshot,consume,canAccept,contactErrors};
})(globalThis);
