/** Optional desktop wheel easing. Native touch, precise trackpads, keyboard,
 * scroll restoration, and nested scroll regions keep their browser behavior. */
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
export function wheelDelta(event,height){
  const {deltaY:y,deltaX:x,deltaMode:m}=event;
  if(!Number.isFinite(y)||!y||event.defaultPrevented||event.cancelable===false||
     event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||Math.abs(x)>Math.abs(y)*.35)return 0;
  if(m===1)return y*16;
  if(m===2)return y*height;
  // Precise, fractional trackpad deltas already have native momentum.
  return Math.abs(y)>=80&&y%20===0?y:0;
}
export function easedPosition(current,target,elapsed){
  const difference=target-current;
  if(Math.abs(difference)<=1)return target;
  return current+difference*(1-Math.exp(-clamp(elapsed,8,40)/68));
}
const media=typeof matchMedia==='function'&&matchMedia('(min-width:990px) and (hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)');
if(media&&typeof document!=='undefined'){
  let cleanup;
  const sync=()=>{
    cleanup?.();cleanup=null;
    if(!media.matches||document.body?.dataset.lvMotion!=='true'||window.Shopify?.designMode)return;
    const root=document.querySelector('.page-wrapper');
    if(!root)return;
    const controller=new AbortController(),{signal}=controller;
    let frame=0,target=null,expected=null,last=0;
    const cancel=()=>{cancelAnimationFrame(frame);frame=0;target=expected=null;last=0};
    const excluded='dialog,theme-drawer,input,select,textarea,[contenteditable],slideshow-slides,.rt-track,.lv-product-rail,.lv-video-rail,.lv-review-track,.lv-guide-rail,.lv-categories__rail,.lv-discovery-links__rail,.lv-catalog-directory,.lv-directory-marquee,.lv-featured-brands,.lv-routine-gallery__track,.lv-beauty-pairings__grid,.lv-product-ingredients__rail';
    const nested=event=>{
      for(const el of event.composedPath()){
        if(el===root)break;
        if(!(el instanceof Element))continue;
        if(el.matches(excluded))return true;
        if(el.scrollHeight>el.clientHeight+2&&/auto|scroll|overlay/.test(getComputedStyle(el).overflowY))return true;
      }
      return Boolean(document.querySelector('dialog[open]'));
    };
    const step=time=>{
      frame=0;
      const position=root.scrollTop;
      if(target===null||expected!==null&&Math.abs(position-expected)>3){cancel();return}
      const next=easedPosition(position,target,last?time-last:16);
      last=time;
      const movement=Math.abs(next-position)<1?position+Math.sign(target-position)*Math.min(1,Math.abs(target-position)):next;
      root.scrollTo({top:Math.abs(target-movement)<=1?target:movement,behavior:'instant'});
      expected=root.scrollTop;
      if(Math.abs(target-expected)<=1||Math.abs(expected-position)<.5){cancel();return}
      frame=requestAnimationFrame(step);
    };
    root.addEventListener('wheel',event=>{
      const delta=wheelDelta(event,root.clientHeight);
      if(!delta||nested(event)){cancel();return}
      const current=root.scrollTop,max=Math.max(0,root.scrollHeight-root.clientHeight);
      if((delta<0&&current<=1)||(delta>0&&current>=max-1)){cancel();return}
      const base=target!==null&&Math.sign(delta)===Math.sign(target-current)?target:current;
      target=clamp(base+delta,0,max);
      expected=current;
      event.preventDefault();
      if(!frame){last=0;frame=requestAnimationFrame(step)}
    },{passive:false,signal});
    for(const event of ['pointerdown','keydown','touchstart','focusin'])document.addEventListener(event,cancel,{capture:true,passive:true,signal});
    window.addEventListener('pagehide',cancel,{signal});
    window.addEventListener('resize',cancel,{passive:true,signal});
    document.addEventListener('visibilitychange',cancel,{signal});
    cleanup=()=>{cancel();controller.abort()};
  };
  sync();media.addEventListener('change',sync);
}
