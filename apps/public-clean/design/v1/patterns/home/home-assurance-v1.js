/* Homepage Assurance v1.0 / R0.13.1 - single-open accordion and lazy media. */
(function(g){
'use strict';
function mount(section){
 if(!section||section.dataset.asMounted==='true')return;
 const buttons=[...section.querySelectorAll('.as-trigger')],panels=[...section.querySelectorAll('.as-panel')],slides=[...section.querySelectorAll('.as-slide')],media=section.querySelector('.as-media');
 if(buttons.length!==4||panels.length!==4||slides.length!==4||!media)return;
 section.dataset.asMounted='true';
 let active=0,visible=0,request=0;
 const pending=new Map();
 function load(i){
  if(pending.has(i))return pending.get(i);
  const slide=slides[i];
  const promise=new Promise(resolve=>{
   let img=slide.querySelector('img'),created=false,finished=false;
   if(!img){img=document.createElement('img');img.alt='';img.decoding='async';img.loading='eager';img.referrerPolicy='no-referrer';slide.prepend(img);created=true}
   const finish=ok=>{if(finished)return;finished=true;slide.dataset.status=ok?'ready':'error';resolve(ok)};
   const loaded=()=>{if(typeof img.decode==='function')img.decode().then(()=>finish(true),()=>finish(img.naturalWidth>0));else finish(img.naturalWidth>0)};
   img.addEventListener('load',loaded,{once:true});img.addEventListener('error',()=>finish(false),{once:true});
   if(created){if(!slide.dataset.photo){finish(false);return}img.src=slide.dataset.photo}
   if(img.complete){if(img.naturalWidth>0)loaded();else finish(false)}
  });
  pending.set(i,promise);return promise;
 }
 function display(i){
  const ticket=++request;media.setAttribute('aria-busy','true');
  load(i).then(()=>{if(ticket!==request||active!==i)return;slides.forEach((slide,n)=>{slide.classList.toggle('is-visible',n===i);slide.setAttribute('aria-hidden',String(n!==i))});visible=i;media.dataset.visible=String(visible);media.removeAttribute('aria-busy')});
 }
 function select(i){
  if(!Number.isInteger(i)||i<0||i>=buttons.length||i===active)return;
  active=i;section.dataset.active=String(i);
  buttons.forEach((button,n)=>{const on=n===i;button.setAttribute('aria-expanded',String(on));button.setAttribute('aria-disabled',String(on));panels[n].setAttribute('aria-hidden',String(!on))});
  display(i);
 }
 buttons.forEach((button,i)=>{
  button.addEventListener('click',()=>select(i));
  button.addEventListener('keydown',e=>{let next;if(e.key==='ArrowDown')next=(i+1)%buttons.length;else if(e.key==='ArrowUp')next=(i+buttons.length-1)%buttons.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=buttons.length-1;else return;e.preventDefault();buttons[next].focus({preventScroll:true})});
 });
 section.dataset.active='0';media.dataset.visible='0';display(0);
}
g.DPGHomeAssurance=Object.freeze({mount});
})(window);
