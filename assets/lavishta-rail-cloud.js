import {subscribeRail,frameTask} from './lavishta-frame.js';
const selector='.lv-product-rail,.lv-video-rail,.lv-guide-rail,.lv-discovery-links__rail,.lv-categories__rail,.lv-brands__rail:not(.lv-v6-brand-grid),.lv-beauty-pairings__grid,.lv-product-ingredients__rail,.lv-v6-edits,.lv-catalog-directory ul,.lv-catalog-categories ul,.lv-directory-marquee ul,.lv-bundle-grid,.lv-routine__choices,.lv-featured-brands,.lv-routine-gallery__track,.resource-list__carousel > slideshow-container > slideshow-slides,.lv-purevea-collection-rail:not(.lv-purevea-collection-rail--drawer) > slideshow-component > slideshow-container > slideshow-slides,.lv-review-track,.rt-watch-buy .rt-track';
export function cloudEdges({max,scrollLeft,clientWidth}) {
  if(max<3||!clientWidth)return '';
  const pos=Math.min(max,Math.abs(scrollLeft));
  return pos<2?'end':max-pos<2?'start':'both';
}
const headerSelector='#header-component[data-lv-navigation] :is(.menu-list--mobile .menu-list__scroll-container,.lv-department-nav)';
const roots=typeof document!=='undefined'?[document.querySelector('main'),document.querySelector('#header-group')].filter(Boolean):[];
if(roots.length){
  const railSelector=selector+','+headerSelector;
  const compactHeader=matchMedia('(max-width: 991px), (hover: none), (pointer: coarse)');
  const rails=new Map();
  const update=(rail,geometry={clientWidth:rail.clientWidth,max:rail.scrollWidth-rail.clientWidth,scrollLeft:rail.scrollLeft})=>{
    const next=rail.matches('.lv-department-nav')&&!compactHeader.matches?'':cloudEdges(geometry);
    if(next){if(rail.dataset.lvCloud!==next)rail.dataset.lvCloud=next}
    else delete rail.dataset.lvCloud;
  };
  const refresh=frameTask(()=>{
    for(const [rail,release] of rails)if(!rail.isConnected){release();rails.delete(rail)}
    for(const root of roots)for(const rail of root.querySelectorAll(railSelector)){
      const header=rail.matches(headerSelector);
      if(!rails.has(rail))rails.set(rail,subscribeRail(rail,geometry=>update(rail,geometry),{children:header}));
      else rails.get(rail).refresh();
    }
  });
  refresh();
  compactHeader.addEventListener('change',refresh);
  const observer=new MutationObserver(records=>{
    if(records.some(r=>r.target.closest?.(railSelector)||[...r.addedNodes].some(n=>n.nodeType===1&&(n.matches(railSelector)||n.querySelector(railSelector)))))refresh();
  });
  for(const root of roots)observer.observe(root,{childList:true,subtree:true});
}
