/* Public Listing runtime. Reuses the approved Listing markup/classes (Design Lab unified-listing-uh02-r02, Filter F07,
   Product Card) and replaces only the fixture data source with the read-only catalogue API (server-side paging/filtering). */
(()=>{
const boot=window.DPGListing;
if(!boot)return;
const __go=(u,b)=>window.DPGNav?DPGNav.go(u,b):location.assign(u);
let tap=null,busyTok=null;
const el=id=>document.getElementById(id);
if(boot.mode==='search'){
  const card=window.DPGProductCard.create({html:v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),state:{cta:'compact'},eligible:p=>p.options});
  el('gn').hidden=true;el('ff-filter-home').hidden=true;document.querySelector('.pl-filter-toggle').hidden=true;document.querySelector('.pl-toolbar-right').hidden=true;
  document.querySelector('.pl-layout').style.display='block';
  const cards=boot.result.cards;el('pl-heading').textContent='Kết quả cho “'+boot.q+'”';el('pl-heading').classList.remove('pl-sr-only');
  el('pl-count').textContent=cards.length?cards.length+' sản phẩm'+(cards.length>=24?' (hiển thị tối đa 24)':''):'';
  el('pl-grid').innerHTML=cards.length?cards.map(p=>card(p,p.options[0])).join(''):'<div class="ff-empty"><strong>Không tìm thấy sản phẩm phù hợp</strong><p>'+(boot.q.length<2?'Nhập ít nhất 2 ký tự để tìm kiếm.':'Thử tên hoặc mã sản phẩm khác.')+'</p></div>';
  el('pl-grid').querySelectorAll('img').forEach(img=>{const fail=()=>{const t=document.createElement('span');t.className='pl-noimg';t.textContent='Ảnh chưa tải được';img.replaceWith(t)};img.addEventListener('error',fail,{once:true});if(img.complete&&!img.naturalWidth)fail()});
  const mark=()=>{const grid=el('pl-grid'),cells=[...grid.querySelectorAll('.pl-cell')];const cols=Math.max(1,getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length);cells.forEach((c,i)=>{c.classList.toggle('pl-div-right',i%cols!==cols-1&&i+1<cells.length);c.classList.toggle('pl-div-bottom',i+cols<cells.length)})};
  mark();if(typeof ResizeObserver!=='undefined')new ResizeObserver(mark).observe(el('pl-grid'));
  el('pl').addEventListener('click',e=>{const b=e.target.closest('[data-pl-detail]');if(!b)return;const p=cards.find(x=>x.id===b.dataset.plDetail);if(p)__go('/san-pham/'+encodeURIComponent(p.options[0].code),b)});
  document.title='Kết quả cho “'+boot.q+'” — Đông Phú Gia';
  return;
}
const html=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fold=v=>String(v??'').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/đ/gi,'d').toLowerCase();
const validNumber=n=>typeof n==='number'&&Number.isFinite(n);
const ICONS='/d/foundations/s3-v1/';
const CONTEXTS=window.DPG_CONTEXTS||{};
const HEADER_GROUPS=typeof groups!=='undefined'?groups:[];
const BRANDS=['TOTO','INAX'];
/* Two source facets share the label "Lắp đặt" (faucet vs shower); disambiguate in UI only. */
const FACET_LABELS={faucet_mounting:'Lắp đặt vòi',shower_installation:'Lắp đặt sen'};
const gnAllIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>';
const gnGroupIcons={T02:'svg/dpg-seat-oblique.svg',T03:'svg/dpg-group-T03.svg',T04:'svg/dpg-group-T04.svg',T05:'svg/tabler-bath.svg',T06:'svg/dpg-group-T06.svg',T07:'svg/dpg-group-T07.svg',T08:'svg/dpg-group-T08.svg',T09:'svg/dpg-type-T09.svg',T10:'svg/dpg-group-T10.svg'};

/* ---------- state ---------- */
const blank=()=>({sel:{brand:new Set()},priceMin:null,priceMax:null});
const snapshot=q=>({sel:Object.fromEntries(Object.entries(q.sel).map(([k,v])=>[k,new Set(v)])),priceMin:q.priceMin,priceMax:q.priceMax});
const fromQuery=in_=>{const q=blank();for(const b of in_.brand||[])q.sel.brand.add(b);for(const [k,v] of Object.entries(in_.facets||{}))q.sel[k]=new Set(v);q.priceMin=in_.minPrice??null;q.priceMax=in_.maxPrice??null;return q};
const state={cta:'compact',offer:boot.query.offer||null,category:boot.category,label:boot.label,q:fromQuery(boot.query),sort:boot.query.sort||'default',page:boot.result.page||1,result:boot.result,phase:'ready',hasResult:true};
let draft=snapshot(state.q),pending=null,requestSeq=0,searches={},expanded=new Set(),facetOpen=new Set(),facetDefaultsReady=false,layout='sidebar',lockBefore='';
const facetDefs=()=>[{key:'brand',label:'Hãng',control:'check',values:BRANDS.map(b=>({value:b,label:b}))},
  ...state.result.facets.map(f=>({key:f.key,label:FACET_LABELS[f.key]||f.label,control:f.values.length<=8&&f.values.every(v=>v.label.length<=22)?'chip':'check',values:[...f.values].sort((a,b)=>(a.value==='_none')-(b.value==='_none')||a.label.localeCompare(b.label,'vi',{numeric:true}))})),
  {key:'price',label:'Khoảng giá',control:'range'}];
const labelFor=k=>facetDefs().find(f=>f.key===k)?.label||k;
const valueLabel=(k,v)=>facetDefs().find(f=>f.key===k)?.values?.find(x=>x.value===v)?.label||v;
const groupId=()=>state.category.slice(0,3);
const headerGroup=()=>HEADER_GROUPS.find(g=>g.id===groupId());
const editState=()=>layout==='sidebar'?(pending?snapshot(pending):snapshot(state.q)):snapshot(draft);
const activeCount=q=>Object.values(q.sel).reduce((n,s)=>n+s.size,0)+(q.priceMin!==null||q.priceMax!==null?1:0);
const validBounds=q=>(q.priceMin===null||validNumber(q.priceMin)&&q.priceMin>=0)&&(q.priceMax===null||validNumber(q.priceMax)&&q.priceMax>=0)&&(q.priceMin===null||q.priceMax===null||q.priceMin<=q.priceMax);
const sel=(q,k)=>q.sel[k]??(q.sel[k]=new Set());

/* ---------- URL / API ---------- */
function params(category,q,sort,page){const p=new URLSearchParams();if(q.sel.brand?.size)p.set('brand',[...q.sel.brand].join(','));for(const [k,s] of Object.entries(q.sel)){if(k==='brand')continue;for(const v of s)p.append('f.'+k,v)}if(q.priceMin!==null)p.set('min',String(q.priceMin));if(q.priceMax!==null)p.set('max',String(q.priceMax));if(state.offer)p.set('offer',state.offer);if(sort&&sort!=='default')p.set('sort',sort);if(page>1)p.set('page',String(page));return p}
/* R04 #783: a brand page (/thuong-hieu/TOTO/bon-cau) keeps its own URL for its pages and heading while the visitor has not changed anything but the page. */
const atBase=()=>{if(!boot.base)return false;const t=params(state.category,state.q,state.sort,1);t.delete('page');return state.category===boot.category&&t.toString()==='brand='+encodeURIComponent(boot.brand)};
const pageUrl=(category,q,sort,page)=>{const t=params(category,q,sort,page);if(boot.base&&category===boot.category){const c=new URLSearchParams(t);c.delete('page');if(c.toString()==='brand='+encodeURIComponent(boot.brand))return boot.base+(page>1?'?page='+page:'')}const s=t.toString();return '/danh-muc/'+(category==='ALL'?'tat-ca':encodeURIComponent(category))+(s?'?'+s:'')};
async function fetchResult(category,q,sort,page){const p=params(category,q,sort,page);p.set('type',category);
  /* #696 round 2: inside the same group the facet definitions do not change with the selection; the page already holds them, so the server skips that read and payload. */
  const reuse=category===state.category&&category!=='ALL'&&Array.isArray(state.result.facets)&&state.result.facets.length>0;if(reuse)p.set('facets','0');
  const r=await fetch('/api/browse?'+p,{headers:{accept:'application/json'}});if(!r.ok)throw new Error('HTTP '+r.status);const out=await r.json();if(reuse&&(!out.facets||!out.facets.length))out.facets=state.result.facets;return out}

/* ---------- group navigation (GN tabs) ---------- */
const ctxKeyOf=id=>CONTEXTS[id];
function gnItems(){const g=headerGroup();if(!g)return [];const counts=state.result.typeCounts||{};
  const kids=[...g.types,...(g.contexts||[])].filter(t=>t.id!==g.id&&(t.id.includes('/')||(counts[t.id]||0)>0||t.id===state.category)).map(t=>({...t,icon:t.icon||gnGroupIcons[g.id]}));
  return kids.length?[{id:g.id,label:'Tất cả '+g.label.toLowerCase(),icon:gnGroupIcons[g.id],all:true},...kids]:[]}
function activeTab(){const g=headerGroup();if(!g)return '';if(state.category!==g.id)return state.category;
  for(const c of g.contexts||[]){const r=ctxKeyOf(c.id);if(!r)continue;const s=state.q.sel[r[1]];if(s&&s.size===r[2].length&&r[2].every(v=>s.has(v))&&activeCount(state.q)-state.q.sel.brand.size===s.size)return c.id}
  return g.id}
function categories(){const nav=el('pl-categories'),items=gnItems(),cur=activeTab();el('gn').hidden=!items.length;
  nav.innerHTML=items.map(t=>'<button type="button" class="pl-cat" data-pl-cat="'+html(t.id)+'" '+(cur===t.id?'aria-current="page"':'')+' aria-label="'+html(t.label)+'" title="'+html(t.label)+'">'+(t.icon?'<span class="gn-glyph" data-mask aria-hidden="true" style="--gn-glyph:url('+ICONS+html(t.icon)+')"></span>':'<span class="gn-glyph" aria-hidden="true">'+gnAllIcon+'</span>')+'<span class="gn-label"><span>'+html(t.label)+'</span></span></button>').join('');gnSync();requestAnimationFrame(gnScrollActive)}
function currentLabel(){if(boot.heading&&atBase())return boot.heading;const g=headerGroup();if(!g)return state.label;const t=activeTab();if(t===g.id)return g.label;return [...g.types,...(g.contexts||[])].find(x=>x.id===t)?.label||state.label}
function gnIdentity(){const text=currentLabel();el('pl-heading').textContent=text;document.title=boot.title&&!state.touched?boot.title:text+' — Đông Phú Gia';const id=groupId();document.querySelectorAll('#review-header .uh-entry [data-list]').forEach(b=>{if(b.dataset.list===id)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});requestAnimationFrame(()=>{const rail=document.querySelector('.uh-rail'),active=rail?.querySelector('[aria-current=page]');if(!active)return;const r=rail.getBoundingClientRect(),a=active.getBoundingClientRect();if(a.left<r.left)rail.scrollLeft+=a.left-r.left;else if(a.right>r.right)rail.scrollLeft+=a.right-r.right})}
function gnScrollActive(){const nav=el('pl-categories'),a=nav.querySelector('[aria-current=page]');if(!a||el('gn').hidden)return;const n=nav.getBoundingClientRect(),r=a.getBoundingClientRect();if(r.left<n.left+4)nav.scrollLeft+=r.left-n.left-4;else if(r.right>n.right-4)nav.scrollLeft+=r.right-n.right+4}
let gnReserveTimer=0,gnMeasuredHeight=0;
function gnSync(){const root=el('gn'),nav=el('pl-categories'),compact=el('review-header').classList.contains('is-condensed');if(root.dataset.compact!==String(compact))root.dataset.compact=String(compact);if(root.hidden){clearTimeout(gnReserveTimer);gnMeasuredHeight=0;root.style.removeProperty('--gn-reserved');document.documentElement.style.setProperty('--gn-visible-height','0px');return}const next=el('gn').querySelector('[data-gn-next]');next.hidden=nav.scrollWidth<=root.clientWidth+1;const height=Math.ceil(nav.getBoundingClientRect().height);if(height!==gnMeasuredHeight){gnMeasuredHeight=height;document.documentElement.style.setProperty('--gn-visible-height',height+'px')}clearTimeout(gnReserveTimer);if(!compact&&height>0){if(!root.style.getPropertyValue('--gn-reserved'))root.style.setProperty('--gn-reserved',height+'px');gnReserveTimer=setTimeout(()=>{if(!root.hidden&&root.dataset.compact==='false'){const stable=Math.ceil(nav.getBoundingClientRect().height);if(stable>0&&root.style.getPropertyValue('--gn-reserved')!==stable+'px')root.style.setProperty('--gn-reserved',stable+'px')}},1000)}}

/* ---------- filter panel (F07) ---------- */
const rangeBounds=()=>{const r=state.result.priceRange;if(!r)return null;const step=100000,lo=Math.floor(r.min/step)*step,hi=Math.max(lo+step,Math.ceil(r.max/step)*step);return {lo,hi,step}};
const facetSummary=(f,q)=>f.control==='range'?(q.priceMin!==null||q.priceMax!==null?'Đã chọn khoảng':''):((q.sel[f.key]?.size||0)?q.sel[f.key].size+' đã chọn':'');
const facetSection=(f,q,body)=>{const id='ff-section-'+f.key,open=facetOpen.has(f.key),summary=facetSummary(f,q);return '<section class="ff-facet ff-accordion" aria-labelledby="'+id+'-toggle"><button type="button" class="ff-section-toggle" id="'+id+'-toggle" data-ff-section="'+f.key+'" aria-expanded="'+open+'" aria-controls="'+id+'-body"><span class="ff-section-label">'+html(f.label)+'</span>'+(summary?'<span class="ff-section-summary">'+html(summary)+'</span>':'')+'<svg class="ff-section-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button><div class="ff-section-body" id="'+id+'-body" role="group" aria-labelledby="'+id+'-toggle" '+(open?'':'hidden')+'>'+body+'</div></section>'};
const rangeMarkup=(f,q)=>{const bounds=rangeBounds();if(!bounds)return '';const {lo,hi,step}=bounds,k='price',min=q.priceMin,max=q.priceMax,a=Math.max(lo,Math.min(hi,min??lo)),b=Math.max(lo,Math.min(hi,max??hi)),pct=n=>100*(n-lo)/(hi-lo);return facetSection(f,q,'<div class="ff-range"><div class="ff-range-track"><div class="ff-range-fill" style="--ff-low:'+pct(a)+'%;--ff-high:'+(100-pct(b))+'%"></div></div><input type="range" id="ff-'+k+'-low" data-ff-slider="priceMin" aria-label="'+html(f.label)+' tối thiểu" min="'+lo+'" max="'+hi+'" step="'+step+'" value="'+a+'"><input type="range" id="ff-'+k+'-high" data-ff-slider="priceMax" aria-label="'+html(f.label)+' tối đa" min="'+lo+'" max="'+hi+'" step="'+step+'" value="'+b+'"></div><div class="ff-range-fields"><label>Từ (₫)<input class="pl-control" id="ff-'+k+'-min" type="number" inputmode="numeric" min="0" step="1" data-ff-bound="priceMin" placeholder="'+lo+'" value="'+(min??'')+'"></label><label>Đến (₫)<input class="pl-control" id="ff-'+k+'-max" type="number" inputmode="numeric" min="0" step="1" data-ff-bound="priceMax" placeholder="'+hi+'" value="'+(max??'')+'"></label></div><p class="ff-range-note">Để trống nếu không giới hạn. Giá bán niêm yết, chưa gồm ưu đãi.</p>')};
const seedFacetDefaults=(config,q)=>{if(facetDefaultsReady)return;const visible=config.filter(f=>f.control==='range'?!!rangeBounds():f.values.length>=2||(q.sel[f.key]?.size||0));if(!visible.length)return;facetDefaultsReady=true;visible.slice(0,2).forEach(f=>facetOpen.add(f.key))};
const filterRender=()=>{const q=editState(),config=facetDefs();seedFacetDefaults(config,q);let out='';
 for(const f of config){if(f.control==='range'){out+=rangeMarkup(f,q);continue}
  const set=q.sel[f.key]||new Set(),values=f.values;if(values.length<2&&!set.size)continue;
  const more=expanded.has(f.key),search=searches[f.key]||'',visible=values.filter(v=>fold(v.label).includes(fold(search)));
  let body=(more&&values.length>6?'<input id="ff-search-'+f.key+'" class="pl-control ff-search" type="search" placeholder="Tìm trong nhóm" aria-label="Tìm '+html(f.label)+'" data-ff-search="'+f.key+'" value="'+html(search)+'">':'')+'<div class="'+(f.control==='chip'?'ff-chip-list':'')+'">';
  for(const v of visible.slice(0,more?visible.length:6)){const selected=set.has(v.value),id='ff-opt-'+f.key+'-'+values.indexOf(v);
   if(f.control==='chip')body+='<button type="button" id="'+id+'" class="ff-chip-option" data-ff-value="'+html(v.value)+'" data-ff-key="'+f.key+'" aria-pressed="'+selected+'">'+(selected?'<svg class="ff-choice-tick" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8 3 3 6-6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>':'')+'<span class="ff-option-label">'+html(v.label)+'</span></button>';
   else body+='<label class="ff-option"><input type="checkbox" id="'+id+'" data-ff-key="'+f.key+'" value="'+html(v.value)+'" '+(selected?'checked':'')+'><span class="ff-check-mark" aria-hidden="true"></span><span class="ff-option-label">'+html(v.label)+'</span></label>'}
  body+='</div>'+(!visible.length?'<p class="ff-caption">Không có giá trị phù hợp.</p>':'')+(values.length>6?'<button type="button" class="ff-text-action" data-ff-more="'+f.key+'">'+(more?'Thu gọn lựa chọn':'Xem thêm '+(values.length-6)+' lựa chọn')+'</button>':'');out+=facetSection(f,q,body)}
 el('pl-filter-inner').innerHTML=out+'<p class="ff-caption" id="ff-validation" role="alert" hidden></p>';el('ff-apply').textContent='Xem kết quả';el('ff-apply').disabled=!validBounds(q);el('ff-toggle-label').textContent='Bộ lọc'+(activeCount(state.q)?' ('+activeCount(state.q)+')':'')};
const renderChips=()=>{const items=[],q=state.q;for(const [k,s] of Object.entries(q.sel))for(const v of s)items.push([k,v,labelFor(k)+': '+valueLabel(k,v),valueLabel(k,v)]);
 if(q.priceMin!==null||q.priceMax!==null){const a=q.priceMin,b=q.priceMax,amount=(a===null?'≤ '+b.toLocaleString('vi-VN'):b===null?'≥ '+a.toLocaleString('vi-VN'):a.toLocaleString('vi-VN')+'–'+b.toLocaleString('vi-VN'))+' ₫';items.push(['price','',labelFor('price')+': '+amount,'Giá: '+amount])}
 if(state.offer==='voucher')items.unshift(['offer','voucher','Ưu đãi: Ưu đãi độc quyền online','Ưu đãi online']);if(state.offer==='sale')items.unshift(['offer','sale','Ưu đãi: Sản phẩm đang khuyến mãi','Đang khuyến mãi']);
 const root=el('ff-chips');root.hidden=!items.length;const frequencies=new Map();for(const item of items)frequencies.set(item[3],(frequencies.get(item[3])||0)+1);
 root.innerHTML=items.map(([k,v,t,short])=>'<button type="button" class="ff-active-chip" data-ff-remove="'+k+'" data-ff-value="'+html(v)+'" aria-label="Bỏ '+html(t)+'" title="'+html(t)+'"><span class="ff-tag-label">'+html(frequencies.get(short)>1?t:short)+'</span><svg class="ff-tag-remove" viewBox="0 0 16 16" aria-hidden="true"><path d="m5 5 6 6m0-6-6 6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>').join('')+(items.length?'<button type="button" class="ff-text-action ff-clear-compact" data-ff-clear>Xóa tất cả</button>':'')};
const withFocus=(id,fn)=>{const t=id&&el(id),pos=t&&t.type==='search'?t.selectionStart:null;fn();const n=id&&el(id);if(n){n.focus({preventScroll:true});if(pos!==null&&n.type==='search')n.setSelectionRange(pos,pos)}};

/* ---------- product grid ---------- */
const card=window.DPGProductCard.create({html,state,eligible:p=>p.options});
function markDividers(){const grid=el("pl-grid"),cells=[...grid.querySelectorAll(".pl-cell")];const cols=Math.max(1,getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length),slots=[['.pl-finish-slot','--pl-finish-slot'],['.pl-meta','--pl-meta-row'],['.pl-spec','--pl-spec-row'],['.pl-price','--pl-price-row']];cells.forEach((c,i)=>{c.classList.toggle("pl-div-right",i%cols!==cols-1&&i+1<cells.length);c.classList.toggle("pl-div-bottom",i+cols<cells.length);for(const [,prop] of slots)c.style.removeProperty(prop)});for(let i=0;i<cells.length;i+=cols){const row=cells.slice(i,i+cols),sizes=slots.map(([selector,prop])=>[prop,Math.max(0,...row.map(c=>{const n=c.querySelector(selector);return !n?0:selector==='.pl-finish-slot'?[...n.children].reduce((sum,child)=>sum+child.offsetHeight,0):n.scrollHeight}))]);for(const c of row)for(const [prop,height] of sizes)c.style.setProperty(prop,height+'px')}}
if(typeof ResizeObserver!=="undefined")new ResizeObserver(markDividers).observe(el("pl-grid"));window.addEventListener("resize",markDividers,{passive:true});
const pager=()=>{let n=el('pl-pager');if(!n){n=document.createElement('nav');n.id='pl-pager';n.className='pl-pager';n.setAttribute('aria-label','Phân trang');el('pl-grid').after(n)}return n};
function renderPager(){const r=state.result,pages=Math.max(1,Math.ceil(r.total/r.pageSize)),cur=r.page,n=pager();n.hidden=pages<=1;if(pages<=1){n.innerHTML='';return}
 const list=[];for(let i=1;i<=pages;i++)if(i===1||i===pages||Math.abs(i-cur)<=1)list.push(i);const out=[];let last=0;for(const i of list){if(i-last>1)out.push('<span class="pl-pager-gap" aria-hidden="true">…</span>');out.push('<a class="pl-control pl-pager-btn" href="'+html(pageHref(i))+'" data-pl-page="'+i+'" '+(i===cur?'aria-current="page"':'')+' aria-label="Trang '+i+'">'+i+'</a>');last=i}
 const step=(to,off,label,glyph)=>off?'<button type="button" class="pl-control pl-pager-btn" data-pl-page="'+to+'" disabled aria-label="'+label+'">'+glyph+'</button>':'<a class="pl-control pl-pager-btn" href="'+html(pageHref(to))+'" data-pl-page="'+to+'" aria-label="'+label+'">'+glyph+'</a>';
 n.innerHTML=step(cur-1,cur<=1,'Trang trước','‹')+out.join('')+step(cur+1,cur>=pages,'Trang sau','›')}
/* R04 #698: every page number is a real link (crawlable ?page=N, same filters as the shown result); a plain click keeps the in-page refresh (handler below). */
const pageHref=n=>pageUrl(state.category,state.q,state.sort,n);
function renderGrid(){const r=state.result,cards=r.cards;el('pl-count').textContent=r.total.toLocaleString('vi-VN')+' sản phẩm';
 el('pl-grid').innerHTML=cards.length?cards.map(p=>card(p,p.options[0])).join(''):'<div class="ff-empty"><strong>'+(activeCount(state.q)?'Không tìm thấy sản phẩm phù hợp':'Chưa có sản phẩm trong nhóm này')+'</strong>'+(activeCount(state.q)?'<p>Thử bỏ từng điều kiện ở thanh bộ lọc hoặc xóa tất cả để mở rộng kết quả.</p><button type="button" class="pl-control" data-ff-clear>Xóa tất cả bộ lọc</button>':'<p>Danh mục đang được cập nhật.</p>')+'</div>';
 el('pl-grid').querySelectorAll('img').forEach(img=>{const fail=()=>{const t=document.createElement('span');t.className='pl-noimg';t.textContent='Ảnh chưa tải được';img.replaceWith(t)};img.addEventListener('error',fail,{once:true});if(img.complete&&!img.naturalWidth)fail()});renderPager();markDividers()}
function statusRender(){const node=el('ff-result-status'),grid=el('pl-grid');node.hidden=state.phase==='ready';grid.setAttribute('aria-busy',String(state.phase==='loading'));grid.toggleAttribute('data-dpg-stale',state.phase==='loading');if(state.phase!=='loading'&&busyTok){window.DPGNav&&DPGNav.end(busyTok);busyTok=null}
 if(state.phase==='loading'){node.innerHTML='<strong>Đang cập nhật kết quả…</strong><p class="ff-caption">Đang hiển thị kết quả đã áp dụng trước đó.</p><div class="ff-progress" aria-hidden="true"></div>'}
 else if(state.phase==='error'){node.innerHTML='<strong>Chưa thể cập nhật kết quả</strong><p class="ff-caption">Danh sách bên dưới là kết quả tải thành công trước đó.</p><div class="ff-status-actions"><button class="cta" type="button" data-ff-retry>Thử lại</button><button type="button" class="pl-control" data-ff-cancel>Hủy thay đổi</button></div>'}
 else node.innerHTML=''}
function render(){categories();gnIdentity();filterRender();renderChips();renderGrid();el('pl-sort').value=state.sort}

/* ---------- navigation ---------- */
let next=null;
async function go({category=state.category,q=state.q,sort=state.sort,page=1,push=true,focus=null}={}){
  if(!validBounds(q))return;const seq=++requestSeq;next={category,q:snapshot(q),sort,page};pending=snapshot(q);state.phase='loading';statusRender();{const tk=tap;tap=null;if(window.DPGNav){if(busyTok)DPGNav.end(busyTok);busyTok=DPGNav.start(tk&&tk.isConnected?tk:null,{timeout:20000})}}withFocus(document.activeElement?.id,filterRender);
  try{let result=await fetchResult(category,q,sort,page);if(seq!==requestSeq)return;
    /* stale page (filters shrank the result): fall back to the last valid page instead of an empty grid */
    if(!result.cards.length&&result.total>0&&page>1){page=Math.max(1,Math.ceil(result.total/result.pageSize));result=await fetchResult(category,q,sort,page);if(seq!==requestSeq)return}
    if(category!==state.category)facetDefaultsReady=false;
    Object.assign(state,{category,q:snapshot(q),sort,page:result.page,result,phase:'ready',hasResult:true,touched:true});pending=null;next=null;
    if(category!==boot.category)state.label=currentLabel();
    {const url=pageUrl(category,q,sort,page);if(url!==location.pathname+location.search)history[push?'pushState':'replaceState'](null,'',url)}
    const f=document.activeElement?.id,wasChip=!!document.activeElement?.closest('#ff-chips'),wasStatus=!!document.activeElement?.closest('#ff-result-status');
    withFocus(f,()=>render());if(wasChip||wasStatus)(el('ff-chips').querySelector('button')||el('pl-count')).focus({preventScroll:true});statusRender();
    if(page!==1||focus==='top'){el('pl').scrollIntoView({block:'start'})}
  }catch(e){if(seq!==requestSeq)return;state.phase='error';statusRender()}
}
function fromLocation(){const url=new URL(location.href),m=/^\/danh-muc\/([^/]+)/.exec(url.pathname),category=m?(m[1]==='tat-ca'?'ALL':decodeURIComponent(m[1]).toUpperCase()):state.category,sp=url.searchParams,q=blank();
  for(const b of sp.getAll('brand').flatMap(x=>x.split(',')))if(BRANDS.includes(b))q.sel.brand.add(b);
  for(const [k,v] of sp)if(k.startsWith('f.'))sel(q,k.slice(2)).add(v);
  const n=k=>/^\d{1,12}$/.test(sp.get(k)||'')?Number(sp.get(k)):null;q.priceMin=n('min');q.priceMax=n('max');
  return {category,q,sort:['asc','desc'].includes(sp.get('sort'))?sp.get('sort'):'default',page:Math.max(1,n('page')||1)}}
const applyFromChip=(k,v)=>{if(k==='offer'){if(state.category==='ALL'){location.assign('/');return}state.offer=null;return go({q:state.q})}const q=snapshot(pending||state.q);if(k==='price'){q.priceMin=null;q.priceMax=null}else q.sel[k]?.delete(v);go({q})};
function edit(q,focus){if(!validBounds(q)){const n=el('ff-validation');n.hidden=false;n.textContent='Giá trị từ không được lớn hơn giá trị đến.';el('ff-apply').disabled=true;return}if(layout!=='sidebar'){draft=snapshot(q);withFocus(focus,filterRender)}else go({q})}
function selectTab(id){const g=headerGroup();if(!g)return;const q=snapshot(state.q);
  if(id===g.id){for(const c of g.contexts||[]){const r=ctxKeyOf(c.id);if(r)delete q.sel[r[1]]}return go({category:g.id,q})}
  const r=ctxKeyOf(id);if(r){const keep=blank();keep.sel.brand=new Set(q.sel.brand);keep.sel[r[1]]=new Set(r[2]);return go({category:g.id,q:keep})}
  const keep=blank();keep.sel.brand=new Set(q.sel.brand);go({category:id,q:keep})}

/* ---------- layout (sidebar / drawer / sheet) ---------- */
const isOverlay=()=>layout!=='sidebar';
function openFilter(){if(!isOverlay()||el('ff-dialog').open)return;draft=snapshot(pending||state.q);const dialog=el('ff-dialog');dialog.append(el('pl-filters'));lockBefore=document.documentElement.style.overflow;document.documentElement.style.overflow='hidden';filterRender();dialog.showModal();el('pl').querySelector('.pl-filter-toggle').setAttribute('aria-expanded','true');dialog.querySelector('.ff-close').focus()}
function closeFilter(){const dialog=el('ff-dialog');if(dialog.open)dialog.close();el('ff-filter-home').append(el('pl-filters'));document.documentElement.style.overflow=lockBefore;draft=snapshot(state.q);el('pl').querySelector('.pl-filter-toggle').setAttribute('aria-expanded','false');filterRender();el('pl').querySelector('.pl-filter-toggle').focus()}
function measure(){const root=el('pl'),cs=getComputedStyle(root),w=root.clientWidth-parseFloat(cs.paddingLeft||0)-parseFloat(cs.paddingRight||0),nxt=w>=820?'sidebar':w>=540?'drawer':'sheet';if(nxt!==layout&&el('ff-dialog').open)closeFilter();layout=nxt;root.dataset.ffLayout=nxt;filterRender();markDividers()}
el('ff-dialog').addEventListener('cancel',e=>{e.preventDefault();closeFilter()});
el('ff-dialog').addEventListener('click',e=>{if(e.target===el('ff-dialog'))closeFilter()});
let toastTimer;function toast(message){el('pl-status').textContent=message;el('pl-status').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{el('pl-status').hidden=true},4500)}
el('pl').addEventListener('click',e=>{const b=e.target.closest('button,a[data-pl-detail],a[data-pl-page]'),a=b?.dataset||{};if(!b)return;
 if('gnNext'in a){const nav=el('pl-categories');const end=nav.scrollLeft+nav.clientWidth>=nav.scrollWidth-2;nav.scrollTo({left:end?0:nav.scrollLeft+Math.max(44,nav.clientWidth-44),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});return}
 if('plCat'in a){if(activeTab()!==a.plCat){if(el('ff-dialog').open)closeFilter();tap=b;selectTab(a.plCat);if(window.scrollY>24)el('pl').scrollIntoView({block:'start'})}}
 else if('plFilterToggle'in a)openFilter();
 else if('ffClose'in a)closeFilter();
 else if('ffApply'in a){const q=snapshot(draft);if(validBounds(q)){closeFilter();go({q})}}
 else if('ffReset'in a){if(isOverlay()){draft=blank();filterRender()}else go({q:blank()})}
 else if('ffClear'in a)go({q:blank()});
 else if('ffRemove'in a){tap=b;applyFromChip(a.ffRemove,a.ffValue)}
 else if('ffSection'in a){const k=a.ffSection,opening=!facetOpen.has(k);if(opening)facetOpen.add(k);else facetOpen.delete(k);withFocus(b.id,filterRender);if(opening)el('ff-section-'+k+'-body')?.classList.add('ff-opening')}
 else if('ffMore'in a){if(expanded.has(a.ffMore)){expanded.delete(a.ffMore);delete searches[a.ffMore]}else expanded.add(a.ffMore);filterRender();[...el('pl-filter-inner').querySelectorAll('[data-ff-more]')].find(x=>x.dataset.ffMore===a.ffMore)?.focus()}
 else if('ffKey'in a&&'ffValue'in a){const q=editState(),set=sel(q,a.ffKey);if(set.has(a.ffValue))set.delete(a.ffValue);else set.add(a.ffValue);edit(q,b.id)}
 else if('ffRetry'in a)go(next||{});
 else if('ffCancel'in a){requestSeq++;pending=null;next=null;state.phase='ready';statusRender();filterRender()}
 else if('plPage'in a){const n=Number(a.plPage);if(n>=1){tap=b;go({q:state.q,sort:state.sort,page:n,focus:'top'})}}
 else if('plDetail'in a){if(state.phase!=='ready'){toast('Kết quả trước đó; hãy thử lại hoặc hủy thay đổi.');return}const p=state.result.cards.find(x=>x.id===a.plDetail);if(p)__go('/san-pham/'+encodeURIComponent(p.options[0].code),b)}
});
const readBounds=q=>{for(const side of ['Min','Max']){const t=el('ff-price-'+side.toLowerCase());if(t)q['price'+side]=t.validity.badInput?NaN:t.value===''?null:t.valueAsNumber}return q};
const syncSlider=t=>{const low=el('ff-price-low'),high=el('ff-price-high');if(Number(low.value)>Number(high.value)){if(t.dataset.ffSlider.endsWith('Min'))low.value=high.value;else high.value=low.value}const a=Number(low.value),b=Number(high.value),lo=Number(low.min),hi=Number(low.max);el('ff-price-min').value=a===lo?'':String(a);el('ff-price-max').value=b===hi?'':String(b);const fill=t.parentElement.querySelector('.ff-range-fill');fill.style.setProperty('--ff-low',100*(a-lo)/(hi-lo)+'%');fill.style.setProperty('--ff-high',100*(hi-b)/(hi-lo)+'%')};
el('pl').addEventListener('change',e=>{const t=e.target;if(t.id==='pl-sort'){tap=t;go({sort:t.value})}else if(t.dataset.ffKey&&t.type==='checkbox'){const q=editState(),set=sel(q,t.dataset.ffKey);if(t.checked)set.add(t.value);else set.delete(t.value);edit(q,t.id)}else if(t.dataset.ffBound||t.dataset.ffSlider){edit(readBounds(editState()),t.id)}});
el('pl').addEventListener('input',e=>{const t=e.target;if(t.dataset.ffSearch){searches[t.dataset.ffSearch]=t.value;withFocus(t.id,filterRender)}else if(t.dataset.ffSlider)syncSlider(t)});
if(typeof ResizeObserver!=='undefined'){const o=()=>{const root=el('pl'),cs=getComputedStyle(root),w=root.clientWidth-parseFloat(cs.paddingLeft||0)-parseFloat(cs.paddingRight||0),nxt=w>=820?'sidebar':w>=540?'drawer':'sheet';if(root.dataset.ffLayout!==nxt)measure()};new ResizeObserver(o).observe(el('pl'));window.addEventListener('resize',o,{passive:true})}
const gnHeader=el('review-header');
new MutationObserver(gnSync).observe(gnHeader,{attributes:true,attributeFilter:['class']});
if(typeof ResizeObserver!=='undefined'){const observer=new ResizeObserver(gnSync);observer.observe(el('pl-categories'));observer.observe(gnHeader)}
window.addEventListener('resize',()=>{gnSync();gnScrollActive()},{passive:true});
window.addEventListener('popstate',()=>{{const o=new URL(location.href).searchParams.get('offer');state.offer=o==='voucher'||o==='sale'?o:null}const s=fromLocation();go({...s,push:false});window.scrollTo({top:0,behavior:'auto'})});
history.replaceState(null,'',pageUrl(state.category,state.q,state.sort,state.page));
render();measure();
/* First paint shows the finished layout: the page stays invisible (no layout shift counted) until the initial render is done; a CSS fallback reveals it if this script never gets here. */
el('pl').setAttribute('data-ready','1');
if(!state.result.cards.length&&state.result.total>0&&state.page>1)go({page:Math.ceil(state.result.total/state.result.pageSize),push:false});
})();
