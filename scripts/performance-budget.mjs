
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
const extras={index:['lavishta-editorial-home.css'],collection:['lavishta-editorial-catalog.css','lavishta-editorial-filters.css'],product:['lavishta-editorial-product.css','lavishta-editorial-gallery.css','lavishta-pdp-community.css'],search:['lavishta-editorial-catalog.css','lavishta-editorial-filters.css','lavishta-editorial-search.css'],cart:['lavishta-cart-page.css'],page:['lavishta-purevea-discovery.css','lavishta-purevea-support.css','lavishta-purevea-native.css']};
const names=route=>[...stylesForRoute(manifest,route),motion,...extras[route]];
const caps={index:402000,collection:423000,product:448000,search:430000,cart:380000,page:440000};
const routes=Object.fromEntries(routeNames.map(route=>[route,{requests:names(route).length,...total(names(route)),cap:caps[route]}]));
const journeys={homeProduct:['index','product'],homeCollectionProduct:['index','collection','product'],searchProduct:['search','product']};
const cumulative=Object.fromEntries(Object.entries(journeys).map(([name,pages])=>{const assets=[...new Set(pages.flatMap(names))];return [name,{requests:assets.length,...total(assets),assets}]}));
const full=total([...manifest.map(c=>c.asset),motion]);
const jsNames=['lavishta.js','lavishta-commerce.js','lavishta-mobile.js','lavishta-refinement.js','lavishta-experience.js','lavishta-premium.js','lavishta-retail.js','lavishta-pages.js','lavishta-side-menu.js','lavishta-component-loader.js','lavishta-fragment-cache.js','lavishta-frame.js'];
const customJS=total(jsNames);
// These files were previously included in Shopify’s compiled stylesheet, outside the authored route CSS caps.
const relocatedSectionCss={earlyHeader:measure('lavishta-header-interactions.css'),carouselSystem:measure('lavishta-carousel-system.css'),cloudJS:measure('lavishta-rail-cloud.js'),desktopMotionJS:measure('lavishta-desktop-scroll.js'),nativeMenu:measure('lavishta-native-menu.css'),campaignPromotions:measure('lavishta-campaign-promotions.js'),optionalSections:total(['quick-order-list.css','product-hotspots.css','layered-slideshow.css'])};
const compiledParts=['sections','snippets','blocks'].flatMap(dir=>fs.readdirSync(path.join(root,'..',dir)).filter(name=>name.endsWith('.liquid')).flatMap(name=>[...fs.readFileSync(path.join(root,'..',dir,name),'utf8').matchAll(/{%-?\s*stylesheet\s*-?%}([\s\S]*?){%-?\s*endstylesheet\s*-?%}/g)].map(match=>match[1])));
const compiledSource=Buffer.from(compiledParts.join('\n'));
const nativeStyles={bytes:compiledSource.length,gzip:gzipSync(compiledSource).length,cap:435000,facets:measure('lavishta-native-facets.css')};
const report={nativeStyles,relocatedSectionCss,scope:'Offline source and codec estimates, not live transfer',roundTwo:{homeProductBytes:826112,homeBytes:394499,productBytes:438324},roundOne:{homeProductBytes:487942},source:total([...commonStyles,motion]),full,routes,cumulative,customJS:{...customJS,cap:116000}};
console.log(JSON.stringify(report,null,2));
if(nativeStyles.bytes>nativeStyles.cap)throw Error('Global native compiled CSS budget exceeded');
if(full.bytes>380000)throw Error('Shared CSS absolute budget exceeded');
for(const [route,budget] of Object.entries(routes))if(budget.bytes>budget.cap)throw Error(route+' CSS budget exceeded');
if(cumulative.homeProduct.bytes>=487942)throw Error('Cross-page cache regression relative to Round 1');
if(relocatedSectionCss.carouselSystem.gzip>2500)throw Error('Carousel system compressed CSS budget exceeded');
if(relocatedSectionCss.cloudJS.gzip>1200)throw Error('Cloud edge compressed JS budget exceeded');
if(relocatedSectionCss.desktopMotionJS.gzip>2000)throw Error('Desktop-only motion compressed JS budget exceeded');
if(relocatedSectionCss.campaignPromotions.bytes>2400)throw Error('Optional campaign script budget exceeded');
if(customJS.bytes>116000)throw Error('Global custom JS budget exceeded');
