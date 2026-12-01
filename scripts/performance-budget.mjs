
/** Absolute source and compression budgets. Fixture/offline only, not real-store CWV. */
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { commonStyles, commonBundle } from './build-style-bundle.mjs';
import { routeNames, routeBundleName } from './route-styles.mjs';
const root=path.resolve(import.meta.dirname,'..','assets');
const measure=name=>{const data=fs.readFileSync(path.join(root,name));return {bytes:data.length,gzip:gzipSync(data).length,brotli:brotliCompressSync(data).length}};
const total=names=>names.map(measure).reduce((sum,value)=>Object.fromEntries(Object.keys(value).map(k=>[k,sum[k]+value[k]])),{bytes:0,gzip:0,brotli:0});
const motion='lavishta-purevea-motion.css';
const routeExtras={index:['lavishta-editorial-home.css'],collection:['lavishta-editorial-catalog.css','lavishta-editorial-filters.css'],product:['lavishta-purevea-discovery.css','lavishta-editorial-product.css','lavishta-editorial-gallery.css'],search:['lavishta-editorial-catalog.css','lavishta-editorial-filters.css','lavishta-editorial-search.css'],cart:[],page:['lavishta-purevea-discovery.css','lavishta-purevea-support.css','lavishta-purevea-native.css']};
const caps={index:400000,collection:420000,product:440000,search:430000,cart:380000,page:435000};
const routes=Object.fromEntries(routeNames.map(route=>[route,{requests:2+routeExtras[route].length,...total([routeBundleName(route),motion,...routeExtras[route]]),cap:caps[route]}]));
const common=total([commonBundle,motion]);
const original=total([...commonStyles,motion]);
const jsNames=['lavishta.js','lavishta-commerce.js','lavishta-mobile.js','lavishta-refinement.js','lavishta-experience.js','lavishta-premium.js','lavishta-retail.js','lavishta-pages.js','lavishta-side-menu.js','lavishta-component-loader.js','lavishta-fragment-cache.js','lavishta-frame.js'];
const customJS=total(jsNames);
const report={scope:'Uncompressed source and offline compression estimates; not live transfer or timing',roundOneGlobal:{bytes:393130,gzip:66970,brotli:52400},original:{requests:11,...original},optimized:{requests:2,...common},routes,customJS:{...customJS,cap:116000,files:jsNames.length}};
console.log(JSON.stringify(report,null,2));
if(common.bytes>385000||common.gzip>66970)throw Error('Common CSS absolute budget exceeded');
for(const [route,budget] of Object.entries(routes))if(budget.bytes>budget.cap)throw Error(route+' CSS budget exceeded');
if(customJS.bytes>116000)throw Error('Global custom JS budget exceeded');
