/* Homepage R0.14.2 - compact native disclosures; existing UAT handlers unchanged. */
(function(g){
'use strict';
function mount(section){
 if(!section||section.dataset.cfMounted==='true')return;
 section.dataset.cfMounted='true';
 const intake=section.querySelector('#cf-intake'),phone=section.querySelector('#hp-phone'),status=section.querySelector('#hp-contact-status'),title=section.querySelector('#hp-contact-title'),reduce=g.matchMedia('(prefers-reduced-motion:reduce)');
 // Open before the existing root-level data-hp-consult handler focuses the phone.
 section.addEventListener('click',e=>{if(intake&&e.target.closest('[data-hp-consult]'))intake.open=true},true);
 if(phone&&status){const initial=status.textContent;phone.addEventListener('input',()=>{phone.removeAttribute('aria-invalid');status.textContent=initial})}
 let animation=null,observer=null;
 function stop(){if(reduce.matches){animation?.cancel();observer?.disconnect()}}
 reduce.addEventListener('change',stop);
 if(title&&!reduce.matches&&'IntersectionObserver'in g&&typeof title.animate==='function'){
  observer=new IntersectionObserver(entries=>{if(!entries.some(e=>e.isIntersecting))return;observer.disconnect();if(!reduce.matches)animation=title.animate([{opacity:.82},{opacity:1}],{duration:800,easing:'ease-out'})},{threshold:.1});observer.observe(title);
 }
}
g.DPGHomeClosing=Object.freeze({mount});
})(window);
