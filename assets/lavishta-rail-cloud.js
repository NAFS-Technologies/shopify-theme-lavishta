import {registerRailEnhancement, subscribeRail} from './lavishta-frame.js';
const selector='.lv-product-rail,.lv-video-rail,.lv-guide-rail,.lv-discovery-links__rail,.lv-categories__rail,.lv-brands__rail:not(.lv-v6-brand-grid),.lv-beauty-pairings__grid,.lv-product-ingredients__rail,.lv-v6-edits,.lv-directory-marquee ul,.lv-bundle-grid,.lv-routine__choices,.lv-featured-brands,.lv-routine-gallery__track,.resource-list__carousel > slideshow-container > slideshow-slides,.lv-purevea-collection-rail:not(.lv-purevea-collection-rail--drawer) > slideshow-component > slideshow-container > slideshow-slides,.lv-review-track,.rt-watch-buy .rt-track';
export function cloudEdges({max,scrollLeft,clientWidth}) {
  if(max<3||!clientWidth)return '';
  const pos=Math.min(max,Math.abs(scrollLeft));
  return pos<2?'end':max-pos<2?'start':'both';
}
const headerSelector='#header-component[data-lv-navigation] :is(.menu-list--mobile .menu-list__scroll-container,.lv-department-nav)';
if (typeof document !== 'undefined' && document.body) {
  const compactHeader = matchMedia('(max-width: 991px), (hover: none), (pointer: coarse)');
  registerRailEnhancement({
    selector: selector + ',' + headerSelector,
    enabled: rail => !!rail.parentElement?.closest('main,#header-group'),
    includeHidden: true,
    media: [compactHeader],
    mount(rail) {
      const department = rail.matches('.lv-department-nav');
      const release = subscribeRail(rail, geometry => {
        const next = department && !compactHeader.matches ? '' : cloudEdges(geometry);
        const current = rail.dataset.lvCloud;
        if (next && current !== next) rail.dataset.lvCloud = next;
        else if (!next && current !== undefined) delete rail.dataset.lvCloud;
      }, { children: rail.matches(headerSelector) });
      const dispose = () => {
        release();
        delete rail.dataset.lvCloud;
      };
      dispose.refresh = release.refresh;
      return dispose;
    },
  });
}
