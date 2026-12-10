import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {cloudEdges} from '../assets/lavishta-rail-cloud.js';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('rail cloud only fades the edge with more content, including RTL and overscroll',()=>{
  assert.equal(cloudEdges({max:0,clientWidth:100,scrollLeft:0}),'');
  assert.equal(cloudEdges({max:100,clientWidth:0,scrollLeft:0}),'');
  assert.equal(cloudEdges({max:100,clientWidth:100,scrollLeft:0}),'end');
  assert.equal(cloudEdges({max:100,clientWidth:100,scrollLeft:40}),'both');
  assert.equal(cloudEdges({max:100,clientWidth:100,scrollLeft:-40}),'both');
  assert.equal(cloudEdges({max:100,clientWidth:100,scrollLeft:100}),'start');
  assert.equal(cloudEdges({max:100,clientWidth:100,scrollLeft:-101}),'start');
});
test('cloud preserves focus and compact PDP heading remains in normal flow',async()=>{
  const [cloud,pdp]=await Promise.all(['assets/lavishta-carousel-system.css','assets/lavishta-editorial-product.css'].map(read));
  assert.match(cloud,/\[data-lv-cloud\]:focus-within\s*\{ mask-image: none/);
  assert.match(cloud,/@media \(forced-colors: active\)/);
  assert.match(pdp,/\.lv-pdp-compact-details \.lv-beauty-details__intro\s*\{\s*position: static/);
  assert.match(pdp,/lv-pdp-compact-details \.lv-beauty-details__accordions\) > \.lv-detail::details-content/);
  assert.match(pdp,/prefers-reduced-motion: no-preference/);
});
