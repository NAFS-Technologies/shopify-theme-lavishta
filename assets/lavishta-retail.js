
/** V6 rail enhancement. Native scroll, focus and touch remain the baseline.
 * Mouse dragging activates only after horizontal intent, then suppresses the
 * resulting accidental click. No interception of form buttons or touch scroll.
 */
import { registerRailEnhancement, subscribeRail } from './lavishta-frame.js';
const selector = '.lv-product-rail,.lv-categories__rail,.lv-v6-edits,.lv-discovery-links__rail,.lv-beauty-pairings__grid,.lv-home-campaigns__track';
const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : {matches:true};
export function railProgress(scrollLeft, scrollWidth, clientWidth) {
  const range = Math.max(0, scrollWidth - clientWidth);
  return range > 1 ? Math.min(1, Math.max(0, Math.abs(scrollLeft) / range)) : 0;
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
  let previousVisible;
  let previousOffset;
  const update = ({ max: range, clientWidth, scrollWidth, scrollLeft }) => {
    const inactive = range < 4 || clientWidth === 0;
    if (reserved) meter.toggleAttribute('data-lv-rail-idle', inactive);
    else if (meter.hidden !== inactive) meter.hidden = inactive;
    const visible = scrollWidth ? Math.min(1,clientWidth / scrollWidth) : 1;
    const progress = railProgress(scrollLeft,scrollWidth,clientWidth);
    const offset = (1 - visible) * progress / Math.max(visible, .01) * 100;
    if (visible !== previousVisible) indicator.style.width = `${visible * 100}%`;
    if (offset !== previousOffset) indicator.style.transform = `translateX(${offset}%)`;
    previousVisible = visible;
    previousOffset = offset;
  };
  const release = subscribeRail(rail, update, {children:true});
  return {meter, reserved, release};
}
function mount(rail) {
  const controller = new AbortController();
  const {signal} = controller;
  const meter = rail.matches('[data-lv-home-rail],.lv-home-campaigns__track') ? null : mountMeter(rail);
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
  const dispose = () => {
    controller.abort();
    if (pointer?.drag) {
      rail.classList.remove('lv-v6-rail-dragging');
      if (rail.hasPointerCapture(pointer.id)) rail.releasePointerCapture(pointer.id);
    }
    if (meter) {
      meter.release();
      if (meter.reserved) meter.meter.setAttribute('data-lv-rail-idle', '');
      else meter.meter.remove();
    }
  };
  dispose.refresh = meter?.release.refresh;
  return dispose;
}
if (typeof document !== 'undefined' && document.body?.classList.contains('lv-v6')) {
  registerRailEnhancement({ selector, mount });
}
