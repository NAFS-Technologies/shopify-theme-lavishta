import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cloudEdges } from '../assets/lavishta-rail-cloud.js';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');

test('mobile header aligns logo and actions with 44px targets and 64px row',async()=>{
  const css=await read('assets/lavishta-header-interactions.css');
  assert.match(css,/grid-template-columns: 44px minmax\(0, 1fr\) 44px 44px/);
  assert.match(css,/min-height: 64px/);
  assert.match(css,/align-self: center;\s*align-items: center;/);
  assert.match(css,/min-block-size: 44px/);
  assert.match(css,/--cart-bubble-top: -5px/);
  assert.match(css,/min-block-size: 48px/);
});
test('header rail has directional cloud states and focus/forced-colors bypass',async()=>{
  const [css,script,markup,header]=await Promise.all(['assets/lavishta-header-interactions.css','assets/lavishta-rail-cloud.js','blocks/_header-menu.liquid','assets/header.js'].map(read));
  assert.match(script,/\.menu-list--mobile \.menu-list__scroll-container,\.lv-department-nav/);
  assert.match(css,/\.lv-department-nav\[data-lv-cloud='both'\]/);
  assert.match(script,/subscribeRail\(rail/);
  assert.match(header,/performance\.getEntriesByType\('navigation'\)\[0\]\?\.type === 'back_forward'/);
  assert.match(markup,/aria-current="page"/);
  for(const edge of ['start','end','both'])assert.ok(css.includes("[data-lv-cloud='"+edge+"']"));
  assert.match(css,/\.menu-list--mobile \[data-lv-cloud\]:focus-within\s*\{\s*mask-image: none/);
  assert.match(css,/@media \(forced-colors: active\)/);
  assert.equal(cloudEdges({max:200,clientWidth:320,scrollLeft:0}),'end');
  assert.equal(cloudEdges({max:200,clientWidth:320,scrollLeft:100}),'both');
  assert.equal(cloudEdges({max:200,clientWidth:320,scrollLeft:200}),'start');
  assert.equal(cloudEdges({max:0,clientWidth:320,scrollLeft:0}),'');
});
