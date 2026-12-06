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
  return source
}
