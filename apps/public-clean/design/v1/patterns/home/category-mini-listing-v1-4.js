/* Category Mini Listing v1.4 — scoped review fixtures and group/type/brand filters. */
(function(g){'use strict';
const curated={"T01":["CS302DE2#W","AC-2700VN/BW1"],"T05":["FBY1756PTGE#W"],"T03":["AL-2094VFC/BW1","LT523S#XW"],"T04":["TLG11201B","TBG11303V","TLG11307BA","TBG11304VA"]};
const batchSize=12,brands=['all','TOTO','INAX'];
function eligibleProducts(catalogue,group,ids){
 const byId=new Map(catalogue.map(p=>[p.id,p])),seen=new Set();
 return ids.map(id=>byId.get(id)).filter(p=>{
  if(!p||seen.has(p.id)||p.type?.slice(0,3)!==group||!brands.slice(1).includes(p.brand)||p.publicDisplay===false||p.active===false||!Array.isArray(p.options)||!p.options.some(o=>['buy','detail','quote','contact'].includes(o.eligibility)))return false;
  seen.add(p.id);return true;
 });
}
const groupDefinitions=[{"code":"T01","label":"Bồn cầu","cover":"./assets/category-covers-v1/t01-bon-cau.webp"},{"code":"T05","label":"Bồn tắm","cover":"./assets/category-covers-v1/t05-bon-tam.webp"},{"code":"T03","label":"Lavabo","cover":"./assets/category-covers-v1/t03-lavabo.webp"},{"code":"T04","label":"Vòi & sen","cover":"./assets/category-covers-v1/t04-voi-sen.webp"}];

// Local review filters; T05 installation contexts are provisional UI examples, not CA taxonomy edits.
const types=Object.freeze({"T01":[["T01/one_piece","Một khối"],["T01/two_piece","Hai khối"],["T01/wall_hung","Treo tường"],["T01/integrated","Thông minh tích hợp"]],"T05":[["T05/freestanding","Đặt sàn"],["T05/built_in","Lắp âm"]],"T03":[["T03.01","Chậu lavabo"],["T03.02","Tủ lavabo"],["T03.03","Bộ tủ chậu"]],"T04":[["T04.01","Vòi lavabo"],["T04.02","Bộ sen tắm"],["T04.03","Củ sen & bộ điều khiển sen"],["T04.04","Vòi xả bồn tắm"],["T04.05","Vòi bidet"],["T04.06","Vòi xịt vệ sinh"],["T04.07","Tay sen & bát sen"]]}), actualType=Object.freeze({"CS302DE2#W":"T01/two_piece","AC-2700VN/BW1":"T01/one_piece","FBY1756PTGE#W":"T05/freestanding","AL-2094VFC/BW1":"T03.01","LT523S#XW":"T03.01"});
function withReviewFixtures(def,original){
 const rows=original.map(p=>({...p,mlType:actualType[p.id]||p.type}));
 const prices={T01:5600000,T05:16800000,T03:2400000,T04:1900000};
 for(const [idx,[type,label]] of types[def.code].entries()){
  for(const brand of brands.slice(1)){
   const current=rows.filter(p=>p.mlType===type&&p.brand===brand).length;
   for(let n=current;n<2;n++){
    const id='ML-'+def.code.slice(1)+'-'+String(idx+1).padStart(2,'0')+'-'+brand[0]+(n+1);
    const price=prices[def.code]+idx*410000+n*270000+(brand==='TOTO'?690000:0);
    const name=(def.code==='T01'?'Bồn cầu '+label.toLowerCase():def.code==='T05'?'Bồn tắm '+label.toLowerCase():label)+' '+(n===0?'thiết kế tiêu chuẩn':'thiết kế hiện đại');
    rows.push({id,brand,name,type: def.code,mlType:type,uat:true,mlFixture:true,options:[{code:id,price,old:Math.round(price*1.25/1000)*1000,photo:def.cover,eligibility:'detail',spec:[],voucher:n===0?Math.round(price*.05/1000)*1000:0}]});
   }
  }
 }
 return rows;
}
function filterProducts(group,brand,type){return group.products.filter(p=>(brand==='all'||p.brand===brand)&&(type==='all'||p.mlType===type))}

function mount({root,allItems,card,align,grids,bindImages,reduce}){
 const wrap=root.querySelector('#hp-mini-listings');if(!wrap)return;
 const tabs=[...wrap.querySelectorAll('[data-ml-tab]')],panel=wrap.querySelector('#ml-panel'),banner=wrap.querySelector('#ml-banner'),typeSelect=wrap.querySelector('#ml-type'),allLink=wrap.querySelector('#ml-all'),main=wrap.querySelector('.ml-main'),layout=wrap.querySelector('.ml-group'),brandGroup=wrap.querySelector('.ml-brands'),rail=wrap.querySelector('.ml-rail'),bottom=wrap.querySelector('.ml-bottom'),progress=wrap.querySelector('.ml-progress span'),status=wrap.querySelector('.ml-status'),buttons=[...wrap.querySelectorAll('[data-ml-brand]')],prev=wrap.querySelector('[data-ml-step="-1"]'),next=wrap.querySelector('[data-ml-step="1"]');
 const groups=groupDefinitions.map(def=>({...def,products:withReviewFixtures(def,eligibleProducts(allItems,def.code,curated[def.code]||[]))})).filter(def=>def.products.length);
 tabs.forEach(tab=>tab.hidden=!groups.some(def=>def.code===tab.dataset.mlTab));
 wrap.hidden=!groups.length;if(!groups.length)return;
 grids.push(rail);
 let group=groups[0],selected='all',selectedType='all',items=[],rendered=0,frame=0;
 const productOption=p=>p.options.find(o=>['buy','detail','quote','contact'].includes(o.eligibility));
 function append(){const part=items.slice(rendered,rendered+batchSize);if(!part.length)return;const temp=document.createElement('div');temp.innerHTML=part.map(p=>card(p,productOption(p))).join('');temp.querySelectorAll('[data-pl-detail]').forEach(b=>{if(part.some(p=>p.mlFixture&&p.id===b.dataset.plDetail)){b.disabled=true;b.setAttribute('aria-label','Sản phẩm mẫu để kiểm tra giao diện');b.removeAttribute('data-pl-detail')}});bindImages(temp);rail.append(...temp.children);rendered+=part.length;align(rail)}
 function dimensions(){const cell=rail.querySelector('.pl-cell'),gap=parseFloat(getComputedStyle(rail).columnGap)||0,step=cell?cell.getBoundingClientRect().width+gap:rail.clientWidth;return {step,extent:Math.max(rail.scrollWidth,items.length*step-gap)}}
 function sync(){
  frame=0;if(!items.length){bottom.hidden=true;return}
  if(rendered<items.length&&rail.scrollLeft+rail.clientWidth>=rail.scrollWidth-rail.clientWidth*.7)append();
  const {extent}=dimensions(),max=Math.max(0,extent-rail.clientWidth);
  bottom.hidden=max<=2&&rendered>=items.length;
  prev.disabled=rail.scrollLeft<=2;next.disabled=rail.scrollLeft>=max-2&&rendered>=items.length;
  const fraction=Math.min(1,rail.clientWidth/Math.max(1,extent));
  progress.style.width=fraction*100+'%';progress.style.left=(max>0?Math.min(1,rail.scrollLeft/max)*(1-fraction)*100:0)+'%';
 }
 function fitBanner(){if(!matchMedia('(min-width:768px)').matches){layout.style.removeProperty('--ml-banner-width');return}const height=main.getBoundingClientRect().height;if(height>0){const width=Math.min(height/5,layout.clientWidth*.23),prevWidth=parseFloat(layout.style.getPropertyValue('--ml-banner-width'));if(!Number.isFinite(prevWidth)||Math.abs(prevWidth-width)>.75)layout.style.setProperty('--ml-banner-width',width.toFixed(2)+'px')}}
 function queue(){if(!frame)frame=requestAnimationFrame(()=>{sync();fitBanner()})}
 function step(dir){
  if(dir>0&&rendered<items.length&&rail.scrollLeft+rail.clientWidth>=rail.scrollWidth-rail.clientWidth*.7)append();
  rail.scrollBy({left:dir*dimensions().step,behavior:reduce.matches?'auto':'smooth'});queue();
 }
 function render(brand,animate){
  selected=brand;items=filterProducts(group,selected,selectedType);rendered=0;
  buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mlBrand===selected)));
  rail.replaceChildren();rail.scrollLeft=0;rail.classList.toggle('ml-empty-rail',!items.length);
  if(items.length)append();else{const empty=document.createElement('div');empty.className='ml-empty';const p=document.createElement('p');p.textContent='Không có sản phẩm phù hợp với bộ lọc.';empty.append(p);rail.append(empty)}
  status.textContent=group.label+' · '+items.length+' sản phẩm nổi bật'+(selected==='all'?'':' · '+selected);
  if(animate&&!reduce.matches){rail.classList.remove('ml-fade');void rail.offsetWidth;rail.classList.add('ml-fade')}
  sync();queue();
 }
 function selectGroup(code,animate=true){
  const found=groups.find(def=>def.code===code);if(!found)return;
  group=found;allLink.querySelector('span').textContent='Xem toàn bộ sản phẩm '+group.label;allLink.href='../unified-listing-uh02-r02/index.html?gn='+encodeURIComponent(code);tabs.forEach(t=>{const on=t.dataset.mlTab===code;t.setAttribute('aria-selected',String(on));t.tabIndex=on?0:-1});
  panel.dataset.mlGroup=code;panel.setAttribute('aria-labelledby','ml-tab-'+code);
  banner.parentElement?.classList.remove('hp-image-failed');banner.alt=group.label;
  if(banner.getAttribute('src')!==group.cover)banner.setAttribute('src',group.cover);
  selectedType='all';typeSelect.replaceChildren(new Option('Tất cả loại','all'),...types[code].map(([id,label])=>new Option(label,id)));typeSelect.value='all';
  brandGroup.setAttribute('aria-label','Lọc thương hiệu '+group.label);
  rail.setAttribute('aria-label','Sản phẩm nổi bật '+group.label);
  render('all',animate);
 }
 tabs.forEach(tab=>{tab.addEventListener('click',()=>{if(tab.dataset.mlTab!==group.code)selectGroup(tab.dataset.mlTab)});tab.addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();
  const active=tabs.filter(t=>!t.hidden),i=active.indexOf(tab),n=e.key==='Home'?0:e.key==='End'?active.length-1:(i+(e.key==='ArrowRight'?1:-1)+active.length)%active.length;
  selectGroup(active[n].dataset.mlTab);active[n].focus();
 })});
 buttons.forEach(b=>b.addEventListener('click',()=>{if(b.dataset.mlBrand!==selected)render(b.dataset.mlBrand,true)}));
 typeSelect.addEventListener('change',()=>{selectedType=typeSelect.value;render(selected,true)});
 prev.addEventListener('click',()=>step(-1));next.addEventListener('click',()=>step(1));
 rail.addEventListener('scroll',queue,{passive:true});
 rail.addEventListener('keydown',e=>{if(e.target!==rail)return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();step(e.key==='ArrowRight'?1:-1)}});
 if('ResizeObserver'in window){const observer=new ResizeObserver(queue);observer.observe(rail);observer.observe(main)}
 window.addEventListener('resize',queue,{passive:true});document.fonts?.ready.then(queue);
 selectGroup(group.code,false);
}
g.DPGCategoryMiniListing=Object.freeze({mount,eligibleProducts,curated,batchSize,groupDefinitions,types,withReviewFixtures,filterProducts});
})(window);
