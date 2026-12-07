/* Canonical Listing v1.0.1 Product Card */
(function(g){'use strict';function create({html,state,eligible}){
const validPrice=o=>typeof o.price==='number'&&Number.isFinite(o.price)&&o.price>0;
const displayName=(name,brand,code)=>{const key=v=>String(v||'').normalize('NFC').toUpperCase().replace(/[^\p{L}\p{N}]/gu,'');const exact=key(code),base=key(String(code||'').split(/[\/#]/)[0]);const codes=new Set([exact,base].filter(v=>/\d/.test(v)&&/[A-Z]/.test(v)&&v.length>=5));const brandKey=['TOTO','INAX'].includes(key(brand))?key(brand):'';const original=String(name||'');const words=original.split(/\s+/).filter(w=>{const k=key(w);return !(k&&(k===brandKey||codes.has(k)))});const result=words.join(' ').trim();return result||original;};
const shortName=name=>{const chars=Array.from(name);if(chars.length<=76)return name;const cut=chars.slice(0,75).join('');const word=cut.replace(/\s+\S*$/,'');return (word.length>=55?word:cut)+'…'};
const discountLabel=o=>{if(!validPrice(o)||typeof o.old!=='number'||!Number.isFinite(o.old)||o.old<=o.price)return '';const n=Math.floor((o.old-o.price)/o.old*100+1e-9);return n<1?' <1%'.trim():'−'+n+'%'};
const moneyFmt=n=>typeof n==='number'?new Intl.NumberFormat('vi-VN').format(n)+' ₫':'';
const action=(p,o,label,cl,extra='')=>'<button type="button" class="'+cl+'" data-pl-action="'+html(label)+'" data-pl-id="'+html(p.id)+'" data-pl-code="'+html(o.code)+'" aria-label="'+html(label+' · '+o.code)+'">'+extra+'</button>';
const cartIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 3h3l3 12h11l3-9H6"/><circle cx="10" cy="20" r="1.5"/><circle cx="19" cy="20" r="1.5"/></svg>';
const ticketIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4zM14 6v3m0 3v1m0 3v2"/></svg>';
const attributeMap={
T01:[{label:'Kiểu thoát',asset:'dpg-tech-outlet.svg'},{label:'Loại nắp',asset:'dpg-seat-oblique.svg'}],
T02:[{label:'Loại nắp',asset:'dpg-seat-oblique.svg'},{label:'Màu sắc',path:'<circle cx="12" cy="12" r="8"/><path d="M12 4v16"/>'}],
T05:[{label:'Kích thước',path:'<path d="M4 7h16v10H4zM7 7v4m4-4v3m4-3v4m4-4v3"/>'},{label:'Vật liệu',path:'<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>'}],
T03:[{label:'Kích thước',path:'<path d="M4 7h16v10H4zM7 7v4m4-4v3m4-3v4m4-4v3"/>'},{label:'Vật liệu',path:'<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>'}],
T04:[{label:'Nguồn nước',path:'<path d="M8 3C6 7 3 10 3 14a5 5 0 0 0 10 0c0-4-3-7-5-11ZM17 5c-1.5 2.5-3 4.5-3 7a3.5 3.5 0 0 0 7 0c0-2.5-2-4.5-4-7Z"/>'},{label:'Lắp đặt',path:'<path d="M3 16h18M5 19h14M8 16V7h7v4h-4"/>'}]
};
const specMarkup=(p,o)=>(attributeMap[p.type.slice(0,3)]||[]).map((a,i)=>{
const value=o.spec[i];if(!value||value.includes('chưa xác định'))return '<span class="pl-attribute" aria-hidden="true"></span>';
const glyph=a.asset?'<img src="../../foundations/s3-v1/svg/'+html(a.asset)+'" alt="" aria-hidden="true">':'<svg viewBox="0 0 24 24" aria-hidden="true">'+a.path+'</svg>';
return '<span class="pl-attribute" title="'+html(a.label+': '+value)+'">'+glyph+'<span class="pl-sr-only">'+html(a.label)+': </span><span class="pl-value">'+html(value)+'</span></span>';
}).join('');

const card=(p,o)=>{
const priced=validPrice(o),discount=discountLabel(o),sale=!!discount;
const hasCTA=state.cta==='compact'&&o.eligibility==='buy'&&priced;
const rail=hasCTA?action(p,o,'Thêm vào giỏ hàng','cta pl-cart',cartIcon+'<span class="pl-cart-label">Thêm vào giỏ hàng</span>'):'';
const choices=eligible(p);
const flag=sale?'<span class="pl-sale-flag" role="img" aria-label="Giảm giá '+html(discount.replace('−',''))+'">'+'<span class="pl-sale-flag-label">'+html(discount)+'</span></span>':'';
return '<div class="pl-cell"><article class="pl-card'+(hasCTA?' pl-has-cta':'')+'" data-pl-card="'+html(p.id)+'">'+flag+'<div class="pl-media"><button class="pl-photo" type="button" data-pl-detail="'+html(p.id)+'" aria-label="Xem chi tiết '+html(o.code)+(o.photo?'':' · Chưa có ảnh')+'">'+(o.photo?'<img alt="'+html(p.name)+'" src="'+html(o.photo)+'" decoding="async" loading="lazy" referrerpolicy="no-referrer">':'<span class="pl-noimg">Chưa có ảnh</span>')+'</button>'+(hasCTA?'<button class="pl-touch" type="button" data-pl-disclose aria-label="Thao tác mua '+html(o.code)+'" aria-expanded="false"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg></button><div class="pl-rail">'+rail+'</div>':'')+'</div>'+
'<div class="pl-finish-slot">'+(p.options.length>1?'<div class="pl-swatches" role="group" aria-label="Hoàn thiện">'+choices.map(v=>'<button class="pl-swatch" type="button" data-pl-choice="'+html(v.code)+'" data-pl-id="'+html(p.id)+'" aria-pressed="'+(v.code===o.code)+'" aria-label="'+html(v.finish+' · '+v.code+' · '+(moneyFmt(v.price)||'Báo giá'))+'" title="'+html(v.finish+' · '+v.code+' · '+(moneyFmt(v.price)||'Báo giá'))+'"><span style="background:'+html(v.color)+'"></span></button>').join('')+'</div><div class="pl-finish">'+html(o.finish)+'</div>':'')+'</div>'+
'<div class="pl-meta">'+(p.uat?'<span class="pl-uat-label">UAT</span>':'')+'<span class="pl-brand">'+html(p.brand)+'</span><span aria-hidden="true">·</span><span class="pl-code" title="'+html(o.code)+'">'+html(o.code)+'</span></div><button type="button" class="pl-name" data-pl-detail="'+html(p.id)+'" title="'+html(p.name)+'"><span class="pl-name-text">'+html(shortName(displayName(p.name,p.brand,o.code)))+'</span></button><div class="pl-spec">'+specMarkup(p,o)+'</div><div class="pl-commerce">'+(priced?'<div class="pl-price"><strong class="'+(sale?'pl-sale':'')+'">'+moneyFmt(o.price)+'</strong>'+(sale?'<del>'+moneyFmt(o.old)+'</del>':'')+'</div>'+(o.voucher?'<span class="pl-voucher">'+ticketIcon+'Voucher '+moneyFmt(o.voucher)+'</span>':''):'')+'</div></article></div>';
};
return card;
}g.DPGProductCard=Object.freeze({create});})(window);
