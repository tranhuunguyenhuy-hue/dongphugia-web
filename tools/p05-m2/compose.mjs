import { composeCommerce, composeModel } from './commerce-compose.mjs'

const selectionScript = '<script src="/m2/catalogue.js"></script><script src="/m2/commerce-policy.js"></script>'

function replace(source, old, replacement) {
  if (!source.includes(old)) throw new Error('Missing accepted source anchor: ' + old)
  return source.replace(old, () => replacement)
}

function search(source) {
  if (!source.includes('const searchFixtures=')) return source
  return source
    .replaceAll("'Kết quả từ bộ dữ liệu mẫu R0.5; chưa kết nối API.'", 'window.P05Catalogue.notice')
    .replace(/^const searchFixtures=.*$/m, 'const searchFixtures=window.P05Catalogue.options.map(p=>({...p,series:null}));')
    .replace("searchFixtures.filter(p=>norm(p.sku)===n)", "window.P05Catalogue.exact(query, searchFixtures)")
    .replaceAll("data-product=\"'+esc(p.sku)+'\"", "data-product=\"'+esc(p.key)+'\"")
    .replace("searchMedia[p.sku]?'<img class=\"search-photo\" src=\"https://dpg-products.b-cdn.net/'+esc(searchMedia[p.sku])", "p.media?'<img class=\"search-photo\" src=\"'+esc(p.media)")
}

function listing(source) {
  source = replace(source, 'p=>p.options.filter(o=>matches(p,o,state))',
    'p=>p.options.filter(o=>(!state.searchOptions||state.searchOptions.has(o.key))&&matches(p,o,state))')
  source = replace(source, 'state.subset=subset;state.lhCustom=custom;', 'state.subset=subset;state.lhCustom=custom;state.searchOptions=null;')
  source = replace(source, "else navigate('',new Set(ps.map(p=>p.sku)),name,{route:false});", `else if(window.P05Catalogue.status==='test-snapshot'){
    const keys=new Set(ps.map(p=>p.key));
    const cards=window.P05Catalogue.cards.filter(card=>card.options.some(option=>keys.has(option.key)));
    navigate('',new Set(cards.map(card=>card.id)),name,{route:false});
    state.searchOptions=keys;renderGrid();
  }else navigate('',new Set(ps.map(p=>p.sku)),name,{route:false});`)
  source = replace(source, "const activeSource=()=>state.mode==='reference'?refs:[...uatRefs,...demo];", 'const activeSource=()=>window.P05Catalogue.cards;')
  source = replace(source, "query:'',forceEmpty:false,sort:'default'", "query:new URLSearchParams(location.search).get('q')||'',forceEmpty:false,sort:'default'")
  source = replace(source, "el('pl-count').textContent=entries.length+' sản phẩm mẫu';", `
const total=entries.length, pageSize=2, params=new URLSearchParams(location.search);
const page=Math.max(1,Math.min(Math.ceil(total/pageSize)||1,Number.parseInt(params.get('page')??'1',10)||1));
const controls=el('p05-pages'); controls.replaceChildren();
for(const [label,current] of [['Trang trước',page-1],['Trang sau',page+1]]){
  const control=document.createElement('button'); control.type='button';control.className='pl-control';
  control.textContent=label;control.disabled=current<1||(current-1)*pageSize>=total;
  control.onclick=()=>{const url=new URL(location.href);url.searchParams.set('page',current);history.replaceState(null,'',url);renderGrid()};
  controls.append(control);
}
el('pl-count').textContent=total+' sản phẩm · Trang '+page;
entries=entries.slice((page-1)*pageSize,page*pageSize);`)
  source = replace(source, 'function assign(q){Object.assign', "function assign(q){const pageUrl=new URL(location.href);pageUrl.searchParams.delete('page');history.replaceState(null,'',pageUrl);Object.assign")
  return replace(source, "function render(){categories();", "function render(){if(!el('p05-pages')){const nav=document.createElement('nav');nav.id='p05-pages';nav.setAttribute('aria-label','Phân trang');el('pl-grid').after(nav);}categories();")
    .replace(/el\('pl-note'\)\.textContent=state\.mode==='reference'\?'[^']+':'[^']+';/, "el('pl-note').textContent=window.P05Catalogue.notice;")
}

function detail(source) {
  source = replace(source, 'const refs=searchFixtures.filter(p=>!p.searchOnly&&media(p));const reference=sku=>refs.find(p=>p.sku===sku)||refs[0];',
    "const refs=searchFixtures;const reference=sku=>refs.find(p=>p.sku===sku)||refs[0]||{sku:'',type:'T04.01',name:'',price:null};")
  source = replace(source, 'const priceValid=()=>Number.isFinite(p.price)&&p.price>0,photo=()=>p.photo||media(p),actionMarkup=()=>priceValid()?', 'const priceValid=()=>Number.isFinite(p.price)&&p.price>0,photo=()=>p.photo,actionMarkup=()=>p.fixture&&p.buy&&priceValid()?')
  source = replace(source, "':'<button class=\"cta\" data-pdp-action=\"quote\">Yêu cầu báo giá</button>';", "':p.fixture&&p.quote?'<button class=\"cta\" data-pdp-action=\"quote\">Yêu cầu báo giá</button>':'<span class=\"p-muted\">Giao dịch không khả dụng cho dữ liệu đối chiếu</span>';")
  source = replace(source, 'const mapped=product.mock', "if(product.fixture && product.install){return {install:['fixture','Lắp mới','install',product.install],remove:['fixture-remove','Tháo cũ','remove',product.remove]}}\n const mapped=product.mock")
  source = replace(source, 'coupon=valid&&p.voucher>0&&p.voucher<p.price',
    'coupon=valid&&P05Commerce.voucherOffered({...p,voucherAllowed:p.voucher>0})&&p.voucher<p.price')
  source = replace(source, "const related=refs.filter(v=>v.sku!==p.sku&&v.type.slice(0,3)===p.type.slice(0,3)).slice(0,4);", 'const related=[];')
  source = replace(source, "renderSelections();renderInstallation();q('quote-link').hidden=!priceValid();", `
renderSelections();renderInstallation();q('install').hidden=!p.fixture||!p.buy;q('quote-link').hidden=!p.fixture||!p.quote||!priceValid();
const note=document.getElementById('p05-option-note')||document.createElement('p');
note.id='p05-option-note';note.className='p-muted';
note.textContent=(p.quote&&!p.buy?'Chỉ báo giá · ':'')+(p.generic?'Ảnh tham chiếu chung · Chưa xác minh theo hoàn thiện. ':'')+
  (p.finish?'Hoàn thiện: '+p.finish:(p.fixture&&p.variant?p.variant:'Chưa xác minh nhãn hoàn thiện · '+p.sku));
q('price').after(note);
q('configuration').hidden=variants.length<2;
if(variants.length>1){
 q('config-group').hidden=false;q('color-group').hidden=true;
 q('config-label').textContent='SKU';
 q('options').replaceChildren(...variants.map(option=>{
  const link=document.createElement('a'); link.className='p-choice';
  link.href=window.P05Catalogue.url(option);
  link.textContent=option.finish||option.variant||option.sku;
  link.setAttribute('aria-current',String(option.key===p.key));return link;
 }));
}
`)
  return source.replace(/^const params=new URLSearchParams\(location.search\),c=params.get\('case'\);.*$/m, `
const params=new URLSearchParams(location.search);
const items=params.has('key')?window.P05Catalogue.options.filter(row=>row.key===params.get('key'))
   :window.P05Catalogue.exact(params.get('sku')??'');
document.getElementById('preview').hidden=true;
if(items.length!==1){
  document.getElementById('pdp').hidden=true;
  const unavailable=document.createElement('p');unavailable.className='p-wrap p-muted';unavailable.setAttribute('role','status');
  unavailable.textContent=items.length?'Mã trùng. Hãy chọn đúng kết quả từ tìm kiếm.':'SKU không khả dụng trong bộ đối chiếu.';
  document.getElementById('pdp').after(unavailable);
}else{
 p={...items[0],photo:items[0].media,mock:items[0].fixture};
 variants=window.P05Catalogue.options.filter(row=>row.product===p.product&&row.brand===p.brand&&row.market===p.market);
 mode='single';render();followContentHash();
}
`)
}

export function compose(path, source) {
  if (path.endsWith('/commerce-shared/model.js')) return composeModel(source)
  if (path.endsWith('/commerce-shared/commerce.js')) return composeCommerce(source)
  if (path.endsWith('/public-shell-v1/shell.js')) {
    return source.replace(/window\.DPGPreviewRoutes=Object\.freeze\(\{pdpUrl:.*?\}\);/, 'window.DPGPreviewRoutes={pdpUrl:sku=>window.P05Catalogue.url(sku)};')
  }
  if (path.endsWith('/shared-product-card/product-card-v1.js')) {
    source = replace(source, "'+specMarkup(p,o)+'</div>", "'+specMarkup(p,o)+(o.generic?'<small>Ảnh tham chiếu chung</small>':'')+'</div>")
    return replace(source, "(o.voucher?'<span", "(P05Commerce.voucherOffered({...o,voucherAllowed:o.voucher>0})?'<span")
  }
  if (path.endsWith('/commerce-shared/header.js')) return search(source)
  if (!path.endsWith('.html') || !path.includes('/patterns/')) return source
  source = replace(source, '</head>', selectionScript + '</head>')
  source = search(source)
  if (path.includes('/unified-listing-uh02-r02/')) source = listing(source)
  if (path.includes('/product-detail/')) source = detail(source)
  if (path.includes('/home/')) {
    source = replace(source, 'window.DPGHomeCatalogue.catalogue', 'window.P05Catalogue.cards')
    source = source.replace(/curatedIds=\[[^\]]+\]/, 'curatedIds=allItems.map(card=>card.id)')
  }
  return source
}
