/** Page-level progressive enhancements. Shopify components retain commerce state. */
const reducedMotion=typeof matchMedia==='function'?matchMedia('(prefers-reduced-motion: reduce)'):{matches:true};
export function openDisclosure(link,root=document){
  const hash=link.getAttribute('href');
  if(!hash?.startsWith('#'))return false;
  const details=root.getElementById(hash.slice(1));
  if(!details||details.tagName!=='DETAILS')return false;
  details.open=true;
  details.querySelector('summary')?.focus({preventScroll:true});
  details.scrollIntoView?.({block:'start',behavior:reducedMotion.matches?'auto':'smooth'});
  return true;
}
if(typeof document!=='undefined'){
  document.addEventListener('click',e=>{
    const link=e.target.closest?.('[data-lv-disclosure-jump]');
    if(link&&!e.defaultPrevented&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&openDisclosure(link))e.preventDefault();
  });
}
