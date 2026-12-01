undefined
test('rail monitor observes asynchronously inserted children and releases removed ones',async()=>{
  const {createRailMonitor}=await import('../assets/lavishta-frame.js');
  let changed,seen=[],removed=[],updates=0,disconnected=false;
  const rail={children:[],clientWidth:100,scrollWidth:100,scrollLeft:0,addEventListener(){},removeEventListener(){}};
  const first={},second={};
  const monitor=createRailMonitor({Resize:class{observe(target){seen.push(target)}unobserve(target){removed.push(target)}},Mutate:class{constructor(fn){changed=fn}observe(){}disconnect(){disconnected=true}},frame:fn=>Object.assign(()=>fn(),{cancel(){}})});
  const off=monitor.subscribe(rail,()=>updates++,{children:true});
  rail.children=[first];rail.scrollWidth=240;changed();
  assert.ok(seen.includes(first));assert.equal(updates,2);
  rail.children=[second];changed();assert.ok(removed.includes(first));assert.ok(seen.includes(second));
  off();assert.equal(disconnected,true);assert.ok(removed.includes(second));
});
test('fragment byte ceiling, invalidation and stale in-flight reads remain bounded',async()=>{
  const cache=createFragmentCache({maxEntries:20,maxBytes:12,sizeOf:s=>s.length});
  await cache.read('a',async()=> '12345678');await cache.read('b',async()=> '12345678');
  assert.equal(cache.peek('a'),undefined);assert.equal(cache.peek('b'),'12345678');
  await cache.read('large',async()=> '0123456789012345');assert.equal(cache.peek('large'),undefined);
  let resolve;const pending=cache.read('stale',()=>new Promise(done=>resolve=done));
  cache.clear();resolve('old');await pending;
  assert.equal(cache.peek('stale'),undefined);assert.equal(cache.peek('b'),undefined);
});

test('source consolidation removes repeated identical declarations without discarding fallback values',async()=>{
  const {planSharedStyles}=await import('../scripts/shared-styles.mjs');
  const source='.item{color:red;padding:2px;} .item{color:blue;} .item{color:red;margin:1px;} @media(min-width:750px){.item{color:red;}}';
  const plan=planSharedStyles(source),css=plan.chunks.map(c=>c.css).join('');
  assert.equal(plan.duplicateDeclarations,1);
  assert.match(css,/\.item\{padding:2px;/);
  assert.match(css,/color:blue/);assert.match(css,/color:red;margin:1px/);
  assert.match(css,/@media\(min-width:750px\)/);
});
