function change(source, anchor, replacement) {
  if (!source.includes(anchor)) throw new Error('Missing commerce anchor: ' + anchor)
  return source.replace(anchor, () => replacement)
}

export function composeModel(source) {
  return change(source, 'summarize,setQuantity', 'summarize:lines=>P05Commerce.summarize(lines,{validPrice,validQty,fee}),setQuantity')
}

export function composeCommerce(source) {
  source = source.replace(/^const M=globalThis\.DPGCommerceModel, fixture=.*$/m, `
const M=globalThis.DPGCommerceModel,
  fixture=window.P05Catalogue.options.filter(row=>row.fixture).map(row=>({
    ...row, prior:row.old, key:row.key, service:'none', quantity:1, selected:false,
    voucher:row.voucher??0, voucherAllowed:row.voucher>0,
  })),
  storageKey='dpg-p05-m2-commerce-v1';
`)
  source = change(source, 'const baseline={lines:clone(fixture)', 'const baseline={lines:[]')
  source = change(source, "voucher!==(source.voucherAllowed?source.voucher:0)", "voucher!==source.voucher")
  source = change(source, "next.transfer={kind,origin:'direct',lines:[draft]}", "next.transfer={intent:crypto.randomUUID(),kind,origin:'direct',lines:[draft]}")
  source = change(source, 'state.transfer={kind,origin,lines:clone(items)}', 'state.transfer={intent:crypto.randomUUID(),kind,origin,lines:clone(items)}')
  source = change(source, "fixture[a==='direct'?0:3]", "fixture.find(row=>a==='direct'?row.buy:row.quote&&!row.buy)")
  source = change(source, "state.lines[0].voucher=state.lines[0].price+1", "Object.assign(state.lines[0],{selected:true,voucher:state.lines[0].price+1,stack:true})")
  source = change(source, "state.lines[0].buy=false;state.lines[0].quote=false", "Object.assign(state.lines[0],{selected:true,buy:false,quote:false})")
  source = change(source, "if(a==='changed')state.lines[0].price+=100000", "if(a==='changed')Object.assign(state.lines[0],{selected:true,price:state.lines[0].price+100000})")
  source = change(source, "if(submitting)return;const tr=state.transfer;if(!tr)return;",
    "if(submitting)return;state=readState();const tr=state.transfer;if(!tr)return;if(state.receipts?.[tr.intent])return receipt(state.receipts[tr.intent]);")
  source = change(source, "code:order?'UAT-ORDER':'UAT-RFQ'", "code:(order?'M2-ORDER-':'M2-RFQ-')+tr.intent.slice(0,8)")
  source = change(source, "if(order){state.receipt=r;state.quote=null}", "state.receipts={...(state.receipts??{}),[tr.intent]:r};if(order){state.receipt=r;state.quote=null}")
  source = change(source, "if(tr.origin==='cart'&&!M.matchesSnapshot", "if(tr.origin==='direct'&&!M.matchesSnapshot(tr.lines.map(line=>({...fixture.find(row=>row.sku===line.sku&&row.brand===line.brand),key:line.key,service:line.service,quantity:line.quantity,selected:true})),tr.lines))errors.push('SKU hoặc điều kiện mô phỏng đã thay đổi.');if(tr.origin==='cart'&&!M.matchesSnapshot")
  return composePrivateTransactions(source)
}
function composePrivateTransactions(source) {
  source = change(source, 'let state=readState();', `
const customerSession=sessionStorage.getItem('dpg-p05-m2-session')||crypto.randomUUID();
sessionStorage.setItem('dpg-p05-m2-session',customerSession);
let state=readState();
`)
  source = change(source, "count:tr.lines.length,total:order?t.total:null", "session:customerSession,count:tr.lines.length,total:order?t.total:null")
  source = change(source, "code:'UAT-ORDER',count:1", "code:'UAT-ORDER',session:customerSession,count:1")
  source = change(source, 'function tracking(){const r=state.receipt||state.quote?.receipt;if(!r)',
    'function tracking(){const r=state.receipt||state.quote?.receipt;if(!P05Commerce.hasAccess(r,customerSession))')
  source = change(source, 'function quoteDetail(){const q=state.quote;if(!q.version)',
    "function quoteDetail(){const q=state.quote;if(!P05Commerce.hasAccess(q.receipt,customerSession))return blank('Báo giá riêng tư','Phiên này không có quyền. Kênh xác minh và khôi phục quyền sở hữu chưa khả dụng.');if(!q.version)")
  source = change(source, 'valid=M.canAccept(v,q.active,Date.now(),q.accepted)', 'valid=P05Commerce.canAccept(q,v.id,customerSession,Date.now())')
  source = change(source, "+button('Báo giá hết hạn','expired-demo')", "+button('Báo giá hết hạn','expired-demo')+button('Thay báo giá','replace-offer')+button('Thu hồi báo giá','withdraw-offer')+button('Nhân viên được phân công, thiếu quyền','assigned-only')+button('Thiếu bằng chứng chấp nhận ngoài hệ thống','external-denied')+button('Mất quyền của phiên mẫu','revoke-session')")
  source = change(source, "row('Dịch vụ',money(v.services))", "row('Chiết khấu',money(v.discount??0))+row('Dịch vụ',money(v.services))")
  source = change(source, "+' · Thời hạn giả lập. Không áp dụng voucher bán lẻ.", "+' · '+esc(v.conditions||'Điều khoản mẫu')+'. Không áp dụng voucher bán lẻ.")
  source = change(source, "else if(a==='accept-quote')return acceptQuote();", `
else if(a==='accept-quote')return acceptQuote(el.dataset.key);
else if(a==='replace-offer')return demoQuote(false);
else if(a==='withdraw-offer'||a==='assigned-only'||a==='external-denied'||a==='revoke-session'){
 const q=state.quote;
 if(a==='revoke-session'){sessionStorage.removeItem('dpg-p05-m2-session');return location.reload()}
 if(!q||q.accepted)return;
 if(a==='withdraw-offer'&&q.version)q.version={...q.version,state:'withdrawn'};
 if(a==='assigned-only')return demoQuote(false,{canIssue:false,assigned:true});
 if(a==='external-denied')return acceptQuote(q.active,{canRecord:true,customerVerified:false});
}
`)
  source = change(source, "+button('Chấp nhận báo giá','accept-quote',!valid,'cta')",
    "+button('Chấp nhận báo giá','accept-quote',!valid,'cta').replace('data-cx=', 'data-key=\"'+esc(v.id)+'\" data-cx=')")
  source = source.replace(/^function acceptQuote\(\).*$/m, `
function acceptQuote(intent,external){
 state=readState();
 const q=state.quote;
 if(!P05Commerce.accept(q,intent,customerSession,Date.now(),external))return render();
 state.receipt={kind:'order',code:'M2-QUOTE-ORDER-'+q.receipt.code,count:q.lines.length,
   session:customerSession,total:q.accepted.terms.total,payment:null};
 state.trackingRequest=null;save();receipt(state.receipt)
}`)
  return source.replace(/^function demoQuote\(expired\).*$/m, `
function demoQuote(expired,actor={canIssue:true}){
 if(!actor.canIssue)return render();
 const q=state.quote??{
  receipt:{kind:'quote',code:'M2-RFQ-'+crypto.randomUUID().slice(0,8),count:1,session:customerSession},
  lines:[{...fixture.find(row=>row.quote&&!row.buy),selected:true}],
 };
 if(!P05Commerce.hasAccess(q.receipt,customerSession))return render();
 const now=Date.now(), merchandise=1800000;
 const terms={merchandise,services:0,shipping:100000,discount:0,total:merchandise+100000,
   expiresAt:now+86400000,conditions:'Điều khoản mẫu · phí giao nhận cần xác nhận'};
 if(!P05Commerce.issue(q,actor,terms,now))return render();
 if(expired)q.version={...q.version,expiresAt:now-1};
 state.transfer=null;state.receipt=q.receipt;state.quote=q;save();nav('quote')
}`)
}
