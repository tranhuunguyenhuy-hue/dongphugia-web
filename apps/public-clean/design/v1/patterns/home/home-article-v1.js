/* Homepage Article v1.0 / R0.12.3. Latest Articles, no CMS mutation. */
(function(g){
'use strict';
const listing='../articles/index.html';
const clean=v=>typeof v==='string'?v.trim():'';
function safeURL(value,kind){try{const u=new URL(clean(value),g.location.href);if(!clean(value))return '';if(kind==='article')return u.origin===g.location.origin&&['http:','https:'].includes(u.protocol)?u.href:'';return ['http:','https:'].includes(u.protocol)?u.href:''}catch{return ''}}
function selectStories(input,{preview=false}={}){
 const records=Array.isArray(input)?input:[],seen=new Set();
 return records.map((raw,index)=>{
  if(!raw||typeof raw!=='object')return null;
  const title=clean(raw.title),date=clean(raw.published_at)||clean(raw.date),time=Date.parse(date),href=safeURL(raw.url||raw.href,'article');
  const legacy=preview&&raw.status==null;
  if(!title||!Number.isFinite(time)||(!legacy&&raw.status!=='published')||(!href&&!legacy))return null;
  return {id:clean(raw.id)||href||title+'|'+date,title,category:clean(raw.category),photo:safeURL(raw.cover||raw.photo,'image'),alt:clean(raw.alt),excerpt:clean(raw.excerpt),time,index,href:href||listing,previewLink:!href};
 }).filter(Boolean).sort((a,b)=>b.time-a.time||a.index-b.index).filter(s=>{if(seen.has(s.id))return false;seen.add(s.id);return true}).slice(0,4);
}
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n}
function card(s,featured){
 const link=el('a','ar-card '+(featured?'ar-featured':'ar-compact'));link.href=s.href;
 if(s.previewLink){link.title='Bản xem trước: trang Bài viết chung'}
 const media=el('div','ar-media'),fallback=el('span','ar-fallback','Ảnh chưa tải được');media.append(fallback);
 if(s.photo){const img=el('img');img.alt=s.alt;img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';img.width=featured?16:4;img.height=featured?9:3;img.addEventListener('error',()=>media.classList.add('ar-media-missing'),{once:true});media.append(img);img.src=s.photo;if(img.complete&&!img.naturalWidth)media.classList.add('ar-media-missing')}else media.classList.add('ar-media-missing');
 const copy=el('div','ar-copy');if(s.category)copy.append(el('span','ar-category',s.category));copy.append(el('h3','ar-title',s.title));if(s.excerpt)copy.append(el('p','ar-excerpt',s.excerpt));link.append(media,copy);return link;
}
function mount(section,input,options={}){
 if(!section)return [];const grid=section.querySelector('#hp-articles');if(!grid)return [];
 const stories=selectStories(input,options);grid.replaceChildren();grid.dataset.count=String(stories.length);section.hidden=stories.length===0;
 if(!stories.length)return stories;
 grid.append(card(stories[0],true));if(stories.length>1){const side=el('div','ar-side');stories.slice(1).forEach(s=>side.append(card(s,false)));grid.append(side)}return stories;
}
g.DPGHomeArticle=Object.freeze({selectStories,mount});
})(window);
