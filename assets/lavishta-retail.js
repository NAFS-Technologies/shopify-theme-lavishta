
/** V6 rail enhancement. Native scroll, focus and touch remain the baseline.
 * Mouse dragging activates only after horizontal intent, then suppresses the
 * resulting accidental click. No interception of form buttons or touch scroll.
 */
import { subscribeRail } from './lavishta-frame.js';
const selector = '.lv-product-rail,.lv-categories__rail,.lv-v6-edits,.lv-discovery-links__rail,.lv-beauty-pairings__grid,.lv-home-campaigns__track';
const rails = new Map();
const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : {matches:true};
export function railProgress(scrollLeft, scrollWidth, clientWidth) {
  const range = Math.max(0, scrollWidth - clientWidth);
  return range > 1 ? Math.min(1, Math.max(0, Math.abs(scrollLeft) / range)) : 0;
}
function dispose(rail) {
  const state = rails.get(rail);
  if (!state) return;
  state.controller.abort();
  state.release?.();
  if (state.meter) {
    if (state.reserved) state.meter.setAttribute('data-lv-rail-idle', '');
    else state.meter.remove();
  }
  rails.delete(rail);
}
function mountMeter(rail) {
  const reserved = rail.nextElementSibling?.matches('.lv-v6-rail-meter[data-lv-rail-idle]');
  const meter = reserved ? rail.nextElementSibling : document.createElement('div');
  if (!reserved) {
    meter.className = 'lv-v6-rail-meter';
    meter.setAttribute('aria-hidden','true');
    meter.append(document.createElement('i'));
    rail.after(meter);
  }
  const indicator = meter.firstElementChild;
  const update = ({ max: range, clientWidth, scrollWidth, scrollLeft }) => {
    const inactive = range < 4 || clientWidth === 0;
    if (reserved) meter.toggleAttribute('data-lv-rail-idle', inactive);
    else meter.hidden = inactive;
    const visible = scrollWidth ? Math.min(1,clientWidth / scrollWidth) : 1;
    const progress = railProgress(scrollLeft,scrollWidth,clientWidth);
    indicator.style.width = (visible * 100) + '%';
    indicator.style.transform = 'translateX(' + ((1-visible) * progress / Math.max(visible,.01) * 100) + '%)';
  };
  const release = subscribeRail(rail, update, {children:true});
  return {meter, reserved, release};
}
function mount(rail) {
  if (rails.has(rail) || rail.closest('[data-lv-tab-panel][hidden]')) return;
  const controller = new AbortController();
  const {signal} = controller;
  const state = rail.matches('[data-lv-home-rail],.lv-home-campaigns__track') ? {release: null} : mountMeter(rail);
  rails.set(rail, {controller, ...state});
  if (!rail.hasAttribute('tabindex')) rail.tabIndex=0;
  let pointer=null, suppress=false;
  rail.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='mouse'||e.button!==0||e.target.closest('button,input,select,textarea,summary,[contenteditable]'))return;
    suppress=false;
    pointer={id:e.pointerId,x:e.clientX,y:e.clientY,left:rail.scrollLeft,drag:false};
  },{signal});
  rail.addEventListener('pointermove',e=>{
    if(!pointer||pointer.id!==e.pointerId)return;
    const dx=e.clientX-pointer.x,dy=e.clientY-pointer.y;
    if(!pointer.drag){
      if(Math.abs(dy)>10&&Math.abs(dy)>Math.abs(dx)){pointer=null;return}
      if(Math.abs(dx)<8)return;
      pointer.drag=true;
      rail.setPointerCapture(e.pointerId);
      rail.classList.add('lv-v6-rail-dragging');
    }
    e.preventDefault();
    rail.scrollLeft=pointer.left-dx;
  },{signal});
  function finish(e){
    if(!pointer||pointer.id!==e.pointerId)return;
    suppress=pointer.drag;
    pointer=null;
    rail.classList.remove('lv-v6-rail-dragging');
    if(rail.hasPointerCapture(e.pointerId))rail.releasePointerCapture(e.pointerId);
  }
  rail.addEventListener('pointerup',finish,{signal});
  rail.addEventListener('pointercancel',finish,{signal});
  rail.addEventListener('lostpointercapture',finish,{signal});
  rail.addEventListener('pointerleave',e=>{if(pointer&&!pointer.drag)finish(e)},{signal});
  rail.addEventListener('dragstart',e=>{if(pointer)e.preventDefault()},{signal});
  rail.addEventListener('click',e=>{if(suppress&&e.detail!==0){e.preventDefault();e.stopImmediatePropagation();suppress=false}},{capture:true,signal});
  rail.addEventListener('keydown',e=>{
    if(e.target!==rail||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    const range=rail.scrollWidth-rail.clientWidth;
    if(range<4)return;
    e.preventDefault();
    const rtl=getComputedStyle(rail).direction==='rtl';
    const behavior=reduced.matches?'auto':'smooth';
    if(e.key==='Home'||e.key==='End')rail.scrollTo({left:e.key==='Home'?0:range*(rtl?-1:1),behavior});
    else rail.scrollBy({left:(e.key==='ArrowRight'?1:-1)*rail.clientWidth*.8,behavior});
  },{signal});
}
function refresh(root=document){
  for(const rail of rails.keys())if(!rail.isConnected||rail.closest('[data-lv-tab-panel][hidden]'))dispose(rail);
  root.querySelectorAll(selector).forEach(mount);
}
if(typeof document!=='undefined'&&document.body?.classList.contains('lv-v6')){
  refresh();
  document.addEventListener('shopify:section:load',e=>refresh(e.target));
  document.addEventListener('shopify:section:unload',e=>e.target.querySelectorAll(selector).forEach(dispose));
  document.addEventListener('lv:tab-change',event=>refresh(event.target));
}
