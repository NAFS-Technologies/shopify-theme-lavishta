import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {wheelDelta,easedPosition} from '../assets/lavishta-desktop-scroll.js';
const wheel=(deltaY,extra={})=>({deltaY,deltaX:0,deltaMode:0,cancelable:true,...extra});
test('desktop wheel easing preserves precise trackpad, horizontal, zoom and modifier events',()=>{
  assert.equal(wheelDelta(wheel(120),900),120);
  assert.equal(wheelDelta(wheel(-3,{deltaMode:1}),900),-48);
  assert.equal(wheelDelta(wheel(1,{deltaMode:2}),900),900);
  for(const event of [wheel(3.2),wheel(83),wheel(120,{deltaX:130}),wheel(120,{ctrlKey:true}),wheel(120,{shiftKey:true}),wheel(120,{cancelable:false}),wheel(120,{defaultPrevented:true})])assert.equal(wheelDelta(event,900),0);
});
test('eased position converges without overshooting in either direction',()=>{
  let up=0,down=600;
  for(let i=0;i<80;i++){
    const next=easedPosition(up,600,16),prev=easedPosition(down,0,16);
    assert.ok(next>=up&&next<=600&&prev<=down&&prev>=0);
    up=next;down=prev;
  }
  assert.equal(up,600);assert.equal(down,0);
});
test('desktop motion is gated and mobile reveals retain native accessibility',async()=>{
  const [source,layout,css]=await Promise.all(['assets/lavishta-desktop-scroll.js','layout/theme.liquid','assets/lavishta-purevea-motion.css'].map(p=>readFile(new URL('../'+p,import.meta.url),'utf8')));
  assert.match(source,/min-width:990px.*pointer:fine.*prefers-reduced-motion:no-preference/);
  assert.match(source,/event\.preventDefault\(\)/);
  assert.match(source,/nested\(event\)/);
  assert.match(source,/behavior:'instant'/);
  assert.match(layout,/media\.matches.*import\(/);
  assert.match(css,/--lv-store-reveal-duration: 300ms/);
  assert.match(css,/--lv-store-reveal-duration: 500ms/);
  assert.match(css,/prefers-reduced-motion: no-preference/);
  assert.match(css,/:not\(:focus-within\)/);
});
