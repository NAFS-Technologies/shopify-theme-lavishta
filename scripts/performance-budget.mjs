import { Liquid } from 'liquidjs';
import { parse } from 'jsonc-parser';

/** Route-specific and complete shopping journey budgets; offline source/codec estimates. */
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync,brotliCompressSync } from 'node:zlib';
import { commonStyles,commonBundle } from './build-style-bundle.mjs';
import { routeNames } from './route-styles.mjs';
import { stylesForRoute } from './shared-styles.mjs';
const root=path.resolve(import.meta.dirname,'..','assets');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'../scripts/style-manifest.json'),'utf8'));
const measured=new Map();
const measure=name=>{if(!measured.has(name)){const data=fs.readFileSync(path.join(root,name));measured.set(name,{bytes:data.length,gzip:gzipSync(data).length,brotli:brotliCompressSync(data).length})}return measured.get(name)};
const total=names=>[...new Set(names)].map(measure).reduce((sum,value)=>Object.fromEntries(Object.keys(value).map(k=>[k,sum[k]+value[k]])),{bytes:0,gzip:0,brotli:0});
const motion='lavishta-purevea-motion.css';
// Use the same Liquid as the layout and QA fixtures. Retain the original
// authored CSS limits and report the complete common + route links separately.
const engine = new Liquid();
engine.registerFilter('asset_url', name => name);
engine.registerFilter('stylesheet_tag', name => name + '\n');
const policy = fs.readFileSync(path.join(root,'../snippets/lv-route-styles.liquid'),'utf8')
  .replace(/{% doc %}[\s\S]*?{% enddoc %}/g,'');
const parsed = engine.parse(policy);
const routeAssets = route => [false,true].flatMap(after_header => engine.renderSync(parsed, {
  after_header, request: {page_type:route, design_mode:false}, settings:{lv_custom_navigation:true}
}).trim().split(/\s+/).filter(Boolean));
const links = Object.fromEntries(routeNames.map(route=>[route,[...stylesForRoute(manifest,route),...routeAssets(route)]]));
const baseStyle = engine.parse(fs.readFileSync(path.join(root,'../snippets/stylesheets.liquid'),'utf8'));
const baseLinks = engine.renderSync(baseStyle, {request:{}, settings:{lv_custom_navigation:true}}).trim().split(/\s+/);
const headLinks = Object.fromEntries(routeNames.map(route=>[route,[...baseLinks,...links[route]]]));
const headStyles = Object.fromEntries(routeNames.map(route=>[route,{...total(headLinks[route]),assets:headLinks[route]}]));
const cartControls = 'lavishta-cart-controls.css';
const names = route => links[route].filter(name=>name!=='lavishta-native-facets.css' && name!==cartControls)
  .map(name=>name==='lavishta-interactions.bundle.css'?motion:name);
const caps={index:402000,collection:423000,product:448000,search:430000,cart:380000,page:440000};
const routes=Object.fromEntries(Object.entries(caps).map(([route,cap])=>[route,{requests:names(route).length,...total(names(route)),cap}]));
const journeys={homeProduct:['index','product'],homeCollectionProduct:['index','collection','product'],searchProduct:['search','product']};
const cumulative=Object.fromEntries(Object.entries(journeys).map(([name,pages])=>{const assets=[...new Set(pages.flatMap(names))];return [name,{requests:assets.length,...total(assets),assets}]}));
const headJourneys=Object.fromEntries(Object.entries(journeys).map(([name,pages])=>{
  const assets=[...new Set(pages.flatMap(route=>headLinks[route]))];
  return [name,{requests:assets.length,...total(assets),assets}];
}));
const headCaps = {
  index: [8, 70200], collection: [9, 76700], product: [7, 73500],
  search: [9, 76400], cart: [8, 66000], page: [9, 73600]
};
const journeyCaps = {homeProduct:[9,79000],homeCollectionProduct:[12,92000],searchProduct:[10,85500]};
const full=total([...manifest.map(c=>c.asset),motion]);
const jsNames=['lavishta.js','lavishta-dialog.js','lavishta-commerce.js','lavishta-mobile.js','lavishta-refinement.js','lavishta-experience.js','lavishta-premium.js','lavishta-retail.js','lavishta-pages.js','lavishta-side-menu.js','lavishta-component-loader.js','lavishta-fragment-cache.js','lavishta-frame.js'];
const customJS=total(jsNames);
// These files were previously included in Shopify’s compiled stylesheet, outside the authored route CSS caps.
const optionalAssets = {
  'hero':'hero.css', 'media-with-content':'media-with-content.css', 'slideshow':'slideshow-section.css',
  'collection-links':'collection-links.css', 'lv-promo-grid':'lv-promo-grid.css'
};
const optionalLayouts = total(Object.values(optionalAssets));
const optionalLinks = file => {
  const location = path.join(root, '..', file);
  if (!fs.existsSync(location)) return [];
  const { sections } = parse(fs.readFileSync(location,'utf8'));
  return Object.values(sections ?? {}).filter(section => !section.disabled)
    .map(section => optionalAssets[section.type]).filter(Boolean);
};
// Count the drawer sheet once across navigations even when it is outside the head.
const groups = ['header-group','footer-group'].flatMap(name => optionalLinks('sections/'+name+'.json'));
const storefront = pages => {
  const assets = [...new Set([cartControls,...groups,...pages.flatMap(route =>
    [...headLinks[route],...optionalLinks('templates/'+route+'.json')])])];
  return {requests:assets.length,...total(assets),assets};
};
const storefrontRoutes = Object.fromEntries(routeNames.map(route => [route,storefront([route])]));
const storefrontJourneys = Object.fromEntries(Object.entries(journeys).map(([key,pages]) => [key,storefront(pages)]));
const relocatedSectionCss={optionalLayouts,cartControls:measure(cartControls),earlyHeader:measure('lavishta-header-interactions.css'),carouselSystem:measure('lavishta-carousel-system.css'),cloudJS:measure('lavishta-rail-cloud.js'),desktopMotionJS:measure('lavishta-desktop-scroll.js'),nativeMenu:measure('lavishta-native-menu.css'),campaignPromotions:measure('lavishta-campaign-promotions.js'),optionalSections:total(['quick-order-list.css','product-hotspots.css','layered-slideshow.css'])};
const compiledParts=['sections','snippets','blocks'].flatMap(dir=>fs.readdirSync(path.join(root,'..',dir)).filter(name=>name.endsWith('.liquid')).flatMap(name=>[...fs.readFileSync(path.join(root,'..',dir,name),'utf8').matchAll(/{%-?\s*stylesheet\s*-?%}([\s\S]*?){%-?\s*endstylesheet\s*-?%}/g)].map(match=>match[1])));
const compiledSource=Buffer.from(compiledParts.join('\n'));
const nativeStyles={bytes:compiledSource.length,gzip:gzipSync(compiledSource).length,cap:435000,facets:measure('lavishta-native-facets.css')};
const interactions=measure('lavishta-interactions.bundle.css');
const originalInteractions=total([motion, 'lavishta-header-interactions.css', 'lavishta-carousel-system.css']);
if(interactions.gzip >= originalInteractions.gzip)throw Error('Interaction CSS did not reduce compressed bytes');
const report={headStyles,headJourneys,storefrontRoutes,storefrontJourneys,interactions,originalInteractions,nativeStyles,relocatedSectionCss,scope:'Offline source and codec estimates for linked stylesheets and compiled source',roundTwo:{homeProductBytes:826112,homeBytes:394499,productBytes:438324},roundOne:{homeProductBytes:487942},source:total([...commonStyles,motion]),full,routes,cumulative,customJS:{...customJS,cap:116000}};
console.log(JSON.stringify(report,null,2));
if(nativeStyles.bytes>360000)throw Error('Shared section CSS budget exceeded');
if(relocatedSectionCss.cartControls.brotli>7400)throw Error('Cart controls compressed CSS budget exceeded');
if(nativeStyles.bytes+relocatedSectionCss.cartControls.bytes+optionalLayouts.bytes>nativeStyles.cap)throw Error('Global native compiled CSS budget exceeded');
if(full.bytes>380000)throw Error('Shared CSS absolute budget exceeded');
for(const [route,budget] of Object.entries(routes))if(budget.bytes>budget.cap)throw Error(route+' CSS budget exceeded');
for(const [route,measurement] of Object.entries(headStyles)){
  const [requests,brotli] = headCaps[route] ?? [7, 68000];
  // The full totals above include cart controls. They stay charged against the
  // native budget they came from, including when the drawer link is in the body.
  const linked = total(measurement.assets.filter(name => name !== cartControls));
  if(measurement.assets.length>requests||linked.brotli>brotli)throw Error(route+' linked stylesheet budget exceeded');
}
for(const [journey,measurement] of Object.entries(headJourneys)){
  const [requests,brotli] = journeyCaps[journey];
  if(measurement.requests>requests||measurement.brotli>brotli)throw Error(journey+' linked stylesheet budget exceeded');
}
for (const [key,measurement] of Object.entries({...storefrontRoutes,...storefrontJourneys})) {
  const [requests,brotli] = journeyCaps[key] ?? headCaps[key] ?? [7,68000];
  if(measurement.requests>requests+1 || measurement.brotli>brotli+7400)throw Error(key+' linked CSS including drawer exceeds budget');
}
if(cumulative.homeProduct.bytes>=487942)throw Error('Cross-page cache regression relative to Round 1');
if(relocatedSectionCss.carouselSystem.gzip>2500)throw Error('Carousel system compressed CSS budget exceeded');
if(relocatedSectionCss.cloudJS.gzip>1200)throw Error('Cloud edge compressed JS budget exceeded');
if(relocatedSectionCss.desktopMotionJS.gzip>2000)throw Error('Desktop-only motion compressed JS budget exceeded');
if(relocatedSectionCss.campaignPromotions.bytes>2400)throw Error('Optional campaign script budget exceeded');
if(customJS.bytes>116000)throw Error('Global custom JS budget exceeded');
