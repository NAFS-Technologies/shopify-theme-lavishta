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
  const backToTop = document.querySelector('[data-lv-scroll-top]');
  if (backToTop) import('@theme/scroll-container').then(({ getScrollContainer, getScrollEventTarget, scrollContainerMediaQuery }) => {
    let frame;
    let scrollTarget;
    const updatePosition = () => {
      frame = undefined;
      const scroller = getScrollContainer();
      const offset = Math.max(0, scroller.scrollTop);
      if (offset <= 200) {
        backToTop.removeAttribute('data-visible');
        backToTop.style.removeProperty('--lv-scroll-progress');
        return;
      }
      const range = scroller.scrollHeight - scroller.clientHeight;
      const progress = range > 0 ? Math.min(1, offset / range) : 0;
      backToTop.toggleAttribute('data-visible', true);
      backToTop.style.setProperty('--lv-scroll-progress', `${progress * 360}deg`);
    };
    const scheduleUpdate = () => {
      frame ??= requestAnimationFrame(updatePosition);
    };
    const bindScroll = (change) => {
      scrollTarget?.removeEventListener('scroll', scheduleUpdate);
      scrollTarget = getScrollEventTarget();
      scrollTarget.addEventListener('scroll', scheduleUpdate, { passive: true });
      if (change) scheduleUpdate();
    };
    backToTop.hidden = false;
    bindScroll();
    scrollContainerMediaQuery.addEventListener('change', bindScroll);
    window.addEventListener('resize', scheduleUpdate);
    // Handle scroll restoration and scrolling before the module loaded without
    // measuring the whole document immediately after revealing the button.
    const initialPosition = new ResizeObserver((_, observer) => {
      observer.disconnect();
      if (frame === undefined) updatePosition();
    });
    initialPosition.observe(backToTop);
    window.addEventListener('pageshow', event => { if (event.persisted) scheduleUpdate(); });
    backToTop.addEventListener('click', () => {
      document.getElementById('MainContent')?.focus({ preventScroll: true });
      getScrollContainer().scrollTo({ top: 0, behavior: reducedMotion.matches ? 'instant' : 'smooth' });
    });
  });

  document.addEventListener('click',e=>{
    const link=e.target.closest?.('[data-lv-disclosure-jump]');
    if(link&&!e.defaultPrevented&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&openDisclosure(link))e.preventDefault();
  });
}
