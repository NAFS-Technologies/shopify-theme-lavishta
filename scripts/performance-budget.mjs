
/** Route-specific and complete shopping journey budgets; offline source/codec estimates. */
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync,brotliCompressSync } from 'node:zlib';
import { commonStyles,commonBundle } from './build-style-bundle.mjs';
import { routeNames } from './route-styles.mjs';
import { stylesForRoute } from './shared-styles.mjs';
import { headAssetGraph } from './asset-graph.mjs';
const root=path.resolve(import.meta.dirname,'..','assets');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'../scripts/style-manifest.json'),'utf8'));
const measured=new Map();
const measure=name=>{if(!measured.has(name)){const data=fs.readFileSync(path.join(root,name));measured.set(name,{bytes:data.length,gzip:gzipSync(data).length,brotli:brotliCompressSync(data).length})}return measured.get(name)};
const total=names=>[...new Set(names)].map(measure).reduce((sum,value)=>Object.fromEntries(Object.keys(value).map(k=>[k,sum[k]+value[k]])),{bytes:0,gzip:0,brotli:0});
const motion='lavishta-purevea-motion.css';
const extras={index:['lavishta-editorial-home.css'],collection:['lavishta-editorial-catalog.css','lavishta-editorial-filters.css'],product:['lavishta-purevea-discovery.css','lavishta-editorial-product.css','lavishta-editorial-gallery.css'],search:['lavishta-editorial-catalog.css','lavishta-editorial-filters.css','lavishta-editorial-search.css'],cart:[],page:['lavishta-purevea-discovery.css','lavishta-purevea-support.css','lavishta-purevea-native.css']};
const names=route=>[...stylesForRoute(manifest,route),motion,...extras[route]];
const caps={index:402000,collection:423000,product:448000,search:430000,cart:380000,page:440000};
const routes=Object.fromEntries(routeNames.map(route=>[route,{requests:names(route).length,...total(names(route)),cap:caps[route]}]));
const journeys={homeProduct:['index','product'],homeCollectionProduct:['index','collection','product'],searchProduct:['search','product']};
const cumulative=Object.fromEntries(Object.entries(journeys).map(([name,pages])=>{const assets=[...new Set(pages.flatMap(names))];return [name,{requests:assets.length,...total(assets),assets}]}));
const full=total([...manifest.map(c=>c.asset),motion]);
const jsNames=['lavishta.js','lavishta-commerce.js','lavishta-mobile.js','lavishta-refinement.js','lavishta-experience.js','lavishta-premium.js','lavishta-retail.js','lavishta-pages.js','lavishta-side-menu.js','lavishta-component-loader.js','lavishta-fragment-cache.js','lavishta-frame.js'];
const customJS=total(jsNames);
const scriptSource=fs.readFileSync(path.join(root,'../snippets/scripts.liquid'),'utf8');
const layoutSource=fs.readFileSync(path.join(root,'../layout/theme.liquid'),'utf8');
const current=JSON.parse(fs.readFileSync(path.join(root,'../config/settings_data.json'),'utf8').replace(/^\s*\/\*[\s\S]*?\*\/\s*/, '')).current;
const nativeGraph=Object.fromEntries(routeNames.map(route=>[route,headAssetGraph(root,scriptSource,layoutSource,route,current)]));
const sectionStyleBytes=total(['lavishta-editorial-reviews.css','lavishta-quick-view-drawer.css']);
const graphCap={index:490000,collection:535000,product:555000,search:535000,cart:490000,page:490000};
const report={scope:'Offline source and codec estimates, not live transfer',roundTwo:{homeProductBytes:826112,homeBytes:394499,productBytes:438324},roundOne:{homeProductBytes:487942},source:total([...commonStyles,motion]),full,routes,cumulative,customJS:{...customJS,cap:116000},sectionStyleBytes,nativeGraph,graphCap};
console.log(JSON.stringify(report,null,2));
if(full.bytes>380000)throw Error('Shared CSS absolute budget exceeded');
for(const [route,budget] of Object.entries(routes))if(budget.bytes>budget.cap)throw Error(route+' CSS budget exceeded');
if(cumulative.homeProduct.bytes>=487942)throw Error('Cross-page cache regression relative to Round 1');
if(customJS.bytes>116000)throw Error('Global custom JS budget exceeded');
for(const [route,graph] of Object.entries(nativeGraph)){
  if(graph.bytes>graphCap[route])throw Error(route+' static head dependency graph budget exceeded: '+graph.bytes);
  if(graph.missing.length)throw Error(route+' unresolved local module aliases: '+graph.missing.join(', '));
}
if(sectionStyleBytes.bytes>18000)throw Error('Editorial and quick-view section CSS budget exceeded');
