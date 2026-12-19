import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createComponentLoader } from '../assets/lavishta-component-loader.js';
import { createRailLifecycle, createRailMonitor, frameTask, outermostElements } from '../assets/lavishta-frame.js';

function frames() {
  const callbacks = new Set();
  const frame = callback => frameTask(callback, {
    request: next => { callbacks.add(next); return next; },
    cancel: scheduled => callbacks.delete(scheduled),
  });
  function flush() {
    const batch = [...callbacks];
    callbacks.clear();
    for (const callback of batch) callback();
  }
  return { frame, flush };
}

test('post-render frame tasks coalesce while awaiting the timer and can be cancelled', async () => {
  let pending;
  let runs = 0;
  const schedule = frameTask(() => { runs++; }, {
    request: callback => { pending = callback; return callback; },
    postRender: true,
  });
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  schedule();
  pending();
  assert.equal(runs, 0);
  const scheduledFrame = pending;
  schedule();
  assert.equal(pending, scheduledFrame);
  await tick();
  assert.equal(runs, 1);

  schedule();
  pending();
  schedule.cancel();
  await tick();
  assert.equal(runs, 1);
});

test('unchanged rail geometry does not repeat visual writes', () => {
  const { frame, flush } = frames();
  let resize;
  class Resize {
    constructor(callback) { resize = callback; }
    observe() {}
    unobserve() {}
  }
  const monitor = createRailMonitor({ Resize, frame, deferInitial: true });
  const rail = Object.assign(new EventTarget(), {
    children: [], clientWidth: 100, scrollWidth: 400, scrollLeft: 0,
  });
  const offsets = [];
  const subscription = monitor.subscribe(rail, geometry => offsets.push(geometry.scrollLeft));
  flush();
  resize([{ target: rail }]);
  flush();
  assert.deepEqual(offsets, [0]);
  rail.scrollLeft = 100;
  rail.dispatchEvent(new Event('scroll'));
  flush();
  assert.deepEqual(offsets, [0, 100]);
  subscription.refresh();
  flush();
  assert.deepEqual(offsets, [0, 100, 100]);
  subscription();
});

test('rail app updates measure overflow without rebuilding child subscriptions or repainting unchanged states', async () => {
  const { window } = new JSDOM('<ul class="rail"><li><span>Initial</span></li></ul>');
  const { document } = window;
  const { frame, flush } = frames();
  const watched = new Set();
  const visualUpdates = [];
  let childrenReads = 0;
  let width = 400;
  const rail = document.querySelector('.rail');
  const child = rail.firstElementChild;
  const getChildren = Object.getOwnPropertyDescriptor(window.Element.prototype, 'children').get;
  Object.defineProperties(rail, {
    children: { get() { childrenReads++; return getChildren.call(this); } },
    clientWidth: { value: 100 },
    scrollWidth: { get() { return width; } },
  });
  class Resize {
    observe(node) { watched.add(node); }
    unobserve(node) { watched.delete(node); }
  }

  try {
    const monitor = createRailMonitor({ Resize, frame, deferInitial: true });
    const register = createRailLifecycle(document, frame);
    register({ selector: '.rail', mount: node => monitor.subscribe(node, ({ max }) => visualUpdates.push(max), { children: true }) });
    async function render() {
      await Promise.resolve();
      flush();
      flush();
    }
    await render();
    assert.equal(childrenReads, 1);
    assert.deepEqual(visualUpdates, [300]);
    assert.deepEqual(watched, new Set([rail, child]));

    child.append(document.createElement('div'));
    await render();
    assert.equal(childrenReads, 1);
    assert.deepEqual(visualUpdates, [300]);

    width = 450;
    child.append(document.createElement('div'));
    await render();
    assert.equal(childrenReads, 1);
    assert.deepEqual(visualUpdates, [300, 350]);

    const replacement = document.createElement('li');
    child.replaceWith(replacement);
    await render();
    assert.equal(childrenReads, 2);
    assert.deepEqual(visualUpdates, [300, 350, 350]);
    assert.deepEqual(watched, new Set([rail, replacement]));
  } finally {
    window.close();
  }
});

test('rail discovery ignores text churn and searches inserted subtrees with children', async (t) => {
  const { window } = new JSDOM('<main><div class="rail"><span>Initial</span></div></main>');
  const { document } = window;
  window.ResizeObserver = class {};
  const { frame, flush } = frames();
  const mounts = [];
  const refresh = t.mock.fn();
  try {
    const register = createRailLifecycle(document, frame);
    register({
      selector: '.rail',
      mount: rail => {
        mounts.push(rail);
        return Object.assign(() => {}, { refresh });
      },
    });
    flush();
    const main = document.querySelector('main');
    const leaf = document.createElement('div');
    const searchLeaf = t.mock.method(leaf, 'querySelectorAll');
    main.append(leaf);
    document.querySelector('.rail span').textContent = 'Updated';
    await Promise.resolve();
    flush();
    assert.equal(searchLeaf.mock.callCount(), 0);
    assert.equal(refresh.mock.callCount(), 0);
    const section = document.createElement('section');
    section.innerHTML = '<div class="rail"><span>New</span></div>';
    main.append(section);
    await Promise.resolve();
    flush();
    assert.deepEqual(mounts, [main.firstElementChild, section.firstElementChild]);
  } finally {
    window.close();
  }
});

test('optional component discovery finds multiple modules in one subtree scan', async (t) => {
  const { window } = new JSDOM('<main><lv-discovery-finder></lv-discovery-finder><video-background-component></video-background-component></main>');
  try {
    const calls = [];
    const rules = [
      { selector: 'lv-discovery-finder', url: 'discovery.js' },
      { selector: 'video-background-component', url: 'video.js' },
      { selector: 'lv-more-less', url: 'more-less.js' },
    ];
    const root = window.document.querySelector('main');
    const search = t.mock.method(root, 'querySelectorAll');
    const loader = createComponentLoader(rules, async url => calls.push(url));
    await loader.prepare(root);
    assert.equal(search.mock.callCount(), 1);
    assert.deepEqual(calls, ['discovery.js', 'video.js']);
    root.append(window.document.createElement('lv-more-less'));
    await loader.prepare(root);
    assert.equal(search.mock.calls[1].arguments[0], 'lv-more-less');
    assert.deepEqual(calls, ['discovery.js', 'video.js', 'more-less.js']);
  } finally {
    window.close();
  }
});

test('reveal discovery defers hidden subtrees and preserves a moved target', async () => {
  const { window } = new JSDOM(`
    <body data-lv-motion="true" class="lv-purevea"><div class="page-wrapper">
      <main><section hidden><h2 class="lv-section-heading"></h2></section>
        <section><div class="lv-category"><span>Initial</span></div></section>
      </main>
    </div></body>`, { runScripts: 'outside-only' });
  const { document } = window;
  const { frame, flush } = frames();
  const observed = new Set();
  const unobserved = new Set();
  window.IntersectionObserver = class {
    observe(node) { observed.add(node); }
    unobserve(node) { unobserved.add(node); observed.delete(node); }
  };
  Object.assign(window, {
    frameTask: frame,
    outermostElements,
    getIntersectionRoot: () => null,
    scrollContainerMediaQuery: new window.EventTarget(),
  });
  const source = await readFile(new URL('../assets/lavishta-refinement.js', import.meta.url), 'utf8');
  try {
    window.eval(source.replace(/^import .+;$/gm, ''));
    const [hidden, visible] = document.querySelectorAll('section');
    const heading = hidden.firstElementChild;
    const category = visible.firstElementChild;
    assert.deepEqual([...observed], [category]);
    category.firstElementChild.textContent = 'Updated';
    visible.append(category);
    hidden.hidden = false;
    await Promise.resolve();
    flush();
    assert.deepEqual([...observed], [category, heading]);
    assert.equal(unobserved.size, 0);
    visible.remove();
    await Promise.resolve();
    flush();
    assert.deepEqual([...unobserved], [category]);
  } finally {
    window.close();
  }
});

test('reveal uses the recorded scrollport geometry and preserves the lead and stagger', async () => {
  const { window } = new JSDOM(`
    <body data-lv-motion="true" class="lv-purevea"><div class="page-wrapper">
      <main><div class="lv-product-rail">
        <article class="lv-retail-card"></article><article class="lv-retail-card"></article>
        <article class="lv-retail-card"></article><article class="lv-retail-card"></article>
      </div></main>
    </div></body>`, { runScripts: 'outside-only' });
  const { document } = window;
  let reveal;
  const observed = new Set();
  const root = document.querySelector('.page-wrapper');
  window.IntersectionObserver = class {
    constructor(callback, options) {
      reveal = (entries) => callback(entries, this);
      assert.equal(options.root, root);
      assert.equal(options.rootMargin, '0px 0px 10% 0px');
    }
    observe(node) { observed.add(node); }
    unobserve(node) { observed.delete(node); }
  };
  for (const dimension of ['innerWidth', 'innerHeight']) {
    Object.defineProperty(window, dimension, {
      get() { assert.fail('Reveal should reuse intersection geometry'); },
    });
  }
  Object.assign(window, {
    frameTask,
    outermostElements,
    getIntersectionRoot: () => root,
    scrollContainerMediaQuery: new window.EventTarget(),
  });
  const source = await readFile(new URL('../assets/lavishta-refinement.js', import.meta.url), 'utf8');
  try {
    window.eval(source.replace(/^import .+;$/gm, ''));
    const [visible, near, secondNear, far] = observed;
    const entry = (target, top, isIntersecting = true) => ({
      target, isIntersecting,
      rootBounds: { top: 20, bottom: 900, left: 0, right: 400, width: 400, height: 880 },
      boundingClientRect: { top, bottom: top + 200, left: 0, right: 100, width: 100, height: 200 },
    });
    reveal([entry(visible, 819), entry(near, 821), entry(secondNear, 821), entry(far, 901, false)]);
    assert.equal(visible.hasAttribute('data-lv-entering'), false);
    assert.equal(near.style.getPropertyValue('--lv-store-reveal-delay'), '0');
    assert.equal(secondNear.style.getPropertyValue('--lv-store-reveal-delay'), '1');
    assert.deepEqual([...observed], [far]);

    // This target was already below the lead area at registration and should animate
    // when it enters the scrollport, even if it is inside the visible portion by then.
    reveal([entry(far, 750)]);
    assert.equal(far.hasAttribute('data-lv-entering'), true);
    const animationEnd = new window.Event('animationend');
    Object.defineProperty(animationEnd, 'animationName', { value: 'lv-store-reveal' });
    far.dispatchEvent(animationEnd);
    assert.equal(far.hasAttribute('data-lv-entering'), false);
    assert.equal(far.style.getPropertyValue('--lv-store-reveal-delay'), '');
  } finally {
    window.close();
  }
});

test('fade hero positions controls from caption resize entries', async () => {
  const { window } = new JSDOM(`
    <body class="lv-purevea"><lv-hero data-lv-hero-effect="fade">
      <div data-lv-hero-track>
        <article data-lv-hero-slide><div class="lv-v6-hero-copy"></div></article>
        <article data-lv-hero-slide><div class="lv-v6-hero-copy"></div></article>
      </div>
    </lv-hero></body>`, { runScripts: 'outside-only', pretendToBeVisual: true });
  const { document } = window;
  const hero = document.querySelector('lv-hero');
  const captions = [...hero.querySelectorAll('.lv-v6-hero-copy')];
  const tracked = [];
  let resize;
  window.matchMedia = () => new window.EventTarget();
  window.ResizeObserver = class {
    constructor(callback) { resize = callback; }
    observe(target) { tracked.push(target); }
    disconnect() {}
  };
  for (const caption of captions) {
    Object.defineProperty(caption, 'offsetHeight', {
      get() { assert.fail('A border-box measurement should avoid reading offsetHeight'); },
    });
  }
  const source = await readFile(new URL('../assets/lavishta-home.js', import.meta.url), 'utf8');
  try {
    window.eval(source);
    assert.deepEqual(tracked, captions);
    resize(captions.map((target, index) => ({ target, borderBoxSize: [{ blockSize: 200 + index * 50 }] })));
    assert.equal(hero.style.getPropertyValue('--lv-home-controls-clearance'), '282px');
    resize([{ target: captions[1], borderBoxSize: [{ blockSize: 180 }] }]);
    assert.equal(hero.style.getPropertyValue('--lv-home-controls-clearance'), '232px');
  } finally {
    window.close();
  }
});
