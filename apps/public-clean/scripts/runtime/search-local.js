/* Local search suggestions (#696 B-hybrid, Owner GO 7730309678; loaded inside /a/header.js after the shared feedback).
   - The compact public index (/api/search-index: code, name, brand, type, code aliases; NO price, voucher, availability or image) is fetched only on
     search intent (pointer/focus on the search control or the field, or the first keystroke): no cost for a page that never opens search.
   - query() reproduces the server suggestion read (searchRows) exactly: same Vietnamese fold, same code-prefix / name-token matching, same limits,
     representative option and ordering (the server ships its own code rank). Results are marked local: they never carry a price or an image.
   - An index is used for at most 300 s after it was built (the response's max-age); a failed load leaves the server path alone (no retry storm). */
(()=>{
if(window.DPGSearchLocal)return;
/* Local rows reuse the approved result-row geometry; their photo and price slots stay reserved and empty (no invented image, no price). */
const st=document.createElement('style');st.id='dpg-search-local-css';st.textContent='.result-row[data-dpg-local] .search-photo-fallback{visibility:hidden}.dpg-price-slot{display:inline-block;min-width:1px}'
 +'.dpg-search-note{margin:0 0 8px;padding:8px 0;font-size:13px;line-height:1.4;color:var(--dpg-semantic-color-text-secondary,#5f6b76)}.dpg-search-note .link{margin-left:6px}';(document.head||document.documentElement).append(st);
const FROM='àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ',TO='aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd';
const fold=t=>t.toLowerCase().normalize('NFC').replace(/./gu,ch=>{const i=FROM.indexOf(ch);return i>=0?TO[i]:ch});
const un=s=>s.replace(/\\(.)/g,(_,c)=>c==='n'?'\n':c==='r'?'\r':c==='t'?'\t':c);
function parse(text){
  const ln=text.split('\n');if(ln[0]!=='DPGIDX3')throw new Error('index format');
  let i=1;const nn=+ln[i++];const names=ln.slice(i,i+nn).map(un);i+=nn;
  const brands=ln[i++].split('|'),types=ln[i++].split('|'),fnames=names.map(fold),sku=[],codes=[];
  for(;i<ln.length;i++){const l=ln[i];if(!l)continue;
    if(l[0]==='='){const t=l.indexOf('\t');codes.push([un(l.slice(1,t)),parseInt(l.slice(t+1),16)]);continue}
    const f=l.split('\t'),k=sku.length,code=un(f[0]);
    sku.push({k,code,p:parseInt(f[1],16),n:parseInt(f[2],16),b:+f[3],t:parseInt(f[4],16),rep:f[5]==='1',c:parseInt(f[6],16),keyed:f[7]!=='x'});
    if(!f[7])codes.push([code.toUpperCase().replace(/\s+/g,''),k])}
  codes.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  const repOf=new Map();for(const s of sku)if(s.rep)repOf.set(s.p,s.k);
  return{names,fnames,brands,types,sku,codes,repOf}}
function lower(a,key){let lo=0,hi=a.length;while(lo<hi){const m=(lo+hi)>>1;if(a[m][0]<key)lo=m+1;else hi=m}return lo}
/* Same rows, same order as the server suggestion read for the same text (min 2 characters, first 80). */
function query(ix,text,limit){
  const s=String(text||'').trim().slice(0,80);if(s.length<2)return[];
  const tokens=fold(s).split(/\s+/).filter(Boolean).slice(0,6),key=s.toUpperCase().replace(/\s+/g,'');
  const hit=new Map();
  for(let j=lower(ix.codes,key);j<ix.codes.length&&ix.codes[j][0].startsWith(key);j++){const c=ix.codes[j];hit.set(c[1],hit.get(c[1])===true||c[0]===key)}
  const code=[...hit].map(([k,exact])=>({k,exact,src:0})).sort((a,b)=>(b.exact-a.exact)||(a.k-b.k)).slice(0,60);
  const taken=new Set(code.map(h=>ix.sku[h.k].p)),prods=new Set();
  for(const r of ix.sku){if(!r.keyed||taken.has(r.p)||prods.has(r.p))continue;const fn=ix.fnames[r.n];if(tokens.every(t=>fn.includes(t)))prods.add(r.p)}
  const name=[...prods].sort((a,b)=>a-b).slice(0,60).map(p=>ix.repOf.get(p)).filter(k=>k!==undefined).map(k=>({k,exact:false,src:1}));
  const all=code.concat(name).sort((a,b)=>(b.exact-a.exact)||(a.src-b.src)||(ix.sku[a.k].c-ix.sku[b.k].c));
  return all.slice(0,limit||24).map(h=>{const r=ix.sku[h.k];return{sku:r.code,name:ix.names[r.n],brand:ix.brands[r.b],price:null,old:null,type:ix.types[r.t],series:null,image:null,local:true}})}
let ix=null,until=0,loading=null,failedAt=0;const waiters=new Set(),stats={};
function load(){
  if(ix&&Date.now()<until)return Promise.resolve(ix);
  if(loading)return loading;
  if(failedAt&&Date.now()-failedAt<30000)return Promise.resolve(null);
  loading=fetch('/api/search-index',{headers:{accept:'text/plain'},credentials:'same-origin'}).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);
    const age=/max-age=(\d+)/.exec(r.headers.get('cache-control')||'');const ttl=age?Math.min(300,+age[1]):0;return r.text().then(t=>{const t0=performance.now();ix=parse(t);
      Object.assign(stats,{bytes:t.length,parseMs:Math.round(performance.now()-t0),version:r.headers.get('x-dpg-index-version'),cache:r.headers.get('x-dpg-cache')});
      until=Date.now()+ttl*1000;return ix})})
    .catch(()=>{failedAt=Date.now();return null}).finally(()=>{loading=null;for(const w of [...waiters]){waiters.delete(w);try{w()}catch{}}});
  return loading}
const ready=()=>!!ix&&Date.now()<until;
/* Search intent: the panel control, the field, the form. Capture phase, passive: never changes what the tap does. */
const INTENT='[data-search],#q,#search-form';
const intent=e=>{const t=e.target;if(t&&t.closest&&t.closest(INTENT))load()};
for(const ev of ['pointerdown','focusin','keydown'])document.addEventListener(ev,intent,{capture:true,passive:true});
window.DPGSearchLocal=Object.freeze({load,ready,query:(text,limit)=>ready()?query(ix,text,limit):null,onReady:f=>{if(ready())f();else{waiters.add(f);load()}},fold,_parse:parse,_query:query,stats});
})();
