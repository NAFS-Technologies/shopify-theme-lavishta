import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { createRailLifecycle, createRailMonitor } from '../assets/lavishta-frame.js';

test('rail features mount together across storefront responses, tabs and editor sections', async () => {
  const dom = new JSDOM('<main><section><div data-lv-tab-panel><ul class="rail"></ul></div></section></main>');
  const { document, Event } = dom.window;
  try {
    const section = document.querySelector('section');
    const panel = section.firstElementChild;
    const rail = panel.firstElementChild;
    const media = new dom.window.EventTarget();
    let desktop = true;
    let scheduled;
    const queue = callback => () => { scheduled = callback; };
    const flush = async () => {
      await Promise.resolve();
      const tick = scheduled;
      scheduled = null;
      tick?.();
    };
    const events = [];
    const mount = (feature) => element => {
      events.push(['mount', feature, element]);
      const release = () => events.push(['dispose', feature, element]);
      release.refresh = () => events.push(['refresh', feature, element]);
      return release;
    };
    const emit = (node, name) => node.dispatchEvent(new Event(name, { bubbles: true }));
    const count = (kind, feature, element) =>
      events.filter(event => event[0] === kind && event[1] === feature && event[2] === element).length;
    const register = createRailLifecycle(document, queue);
    register({ selector: '.rail', mount: mount('meter') });
    register({ selector: '.rail', mount: mount('fade'), includeHidden: true });
    register({ selector: '.rail', mount: mount('arrows'), enabled: () => desktop, media: [media] });
    assert.equal(events.length, 0);
    await flush();
    assert.deepEqual(events.map(event => event.slice(0, 2)), [['mount', 'meter'], ['mount', 'fade'], ['mount', 'arrows']]);

    panel.hidden = true;
    emit(section, 'lv:tab-change');
    await flush();
    assert.equal(count('dispose', 'meter', rail), 1);
    assert.equal(count('dispose', 'arrows', rail), 1);
    assert.equal(count('refresh', 'fade', rail), 1);

    panel.hidden = false;
    emit(section, 'lv:tab-change');
    await flush();
    assert.equal(count('mount', 'meter', rail), 2);
    assert.equal(count('mount', 'arrows', rail), 2);

    desktop = false;
    emit(media, 'change');
    await flush();
    assert.equal(count('dispose', 'arrows', rail), 2);
    assert.equal(count('dispose', 'meter', rail), 1);

    const before = events.length;
    rail.append(document.createElement('li'));
    await flush();
    assert.deepEqual(events.slice(before).map(event => event.slice(0, 2)), [['refresh', 'meter'], ['refresh', 'fade']]);

    // Editor unload can arrive before it removes the previous section.
    emit(section, 'shopify:section:unload');
    emit(section, 'lv:tab-change');
    await flush();
    assert.equal(count('dispose', 'fade', rail), 1);
    assert.equal(count('mount', 'fade', rail), 1);
    emit(section, 'shopify:section:load');
    await flush();
    assert.equal(count('mount', 'fade', rail), 2);

    const replacement = document.createElement('ul');
    replacement.className = 'rail';
    rail.replaceWith(replacement);
    await flush();
    assert.equal(count('dispose', 'fade', rail), 2);
    assert.equal(count('mount', 'fade', replacement), 1);
    assert.equal(count('mount', 'meter', replacement), 1);
  } finally {
    dom.window.close();
  }
});

test('rail monitor replaces observed children and releases all targets', () => {
  const targets = new Set();
  const first = {}, second = {};
  const rail = { children: [first], addEventListener() {}, removeEventListener() {} };
  class Resize {
    observe(node) { targets.add(node); }
    unobserve(node) { targets.delete(node); }
  }
  const monitor = createRailMonitor({ Resize });
  const release = monitor.subscribe(rail, () => {}, { children: true });
  assert.deepEqual(targets, new Set([rail, first]));
  rail.children = [second];
  release.refresh();
  assert.deepEqual(targets, new Set([rail, second]));
  release();
  assert.equal(targets.size, 0);
});

test('rail lifecycle scans a batch of nested insertions once', async (t) => {
  const { window } = new JSDOM('<main></main>');
  const { document } = window;
  try {
    let pending;
    const mounts = [];
    const register = createRailLifecycle(document, callback => () => { pending = callback; });
    register({ selector: '.rail', mount: rail => { mounts.push(rail); return () => {}; } });
    pending();

    const section = document.createElement('section');
    const panel = document.createElement('div');
    const rail = document.createElement('ul');
    rail.className = 'rail';
    const probes = [section, panel].flatMap(node => [
      t.mock.method(node, 'querySelector'),
      t.mock.method(node, 'querySelectorAll'),
    ]);
    document.querySelector('main').append(section);
    section.append(panel);
    panel.append(rail);
    await Promise.resolve();
    pending();
    assert.deepEqual(mounts, [rail]);
    assert.deepEqual(probes.map(probe => probe.mock.callCount()), [0, 1, 0, 0]);
  } finally {
    window.close();
  }
});

test('catalog carousel avoids geometry and selector reads during steady autoplay', async (t) => {
  const source = await readFile(new URL('../assets/lavishta-catalog-carousel.js', import.meta.url), 'utf8');
  const { window } = new JSDOM(`
    <lv-catalog-carousel><ul data-lv-catalog-scroll><li><a href="#first">First</a></li><li><a href="#second">Second</a></li></ul>
    <input type="range" data-lv-catalog-position hidden><button data-lv-catalog-playback data-play-label="Play" data-pause-label="Pause" hidden></button>
    </lv-catalog-carousel>`, { runScripts: 'outside-only', pretendToBeVisual: true });
  const { document, Event } = window;
  const carousel = document.querySelector('lv-catalog-carousel');
  const rail = carousel.firstElementChild;
  const position = carousel.querySelector('input');
  const playback = carousel.querySelector('button');
  const frames = new Map();
  let id = 0;
  let now = 0;
  let show;
  let resize;
  let width = 160;
  let geometryReads = 0;
  const flush = () => {
    now += 16;
    for (const handle of [...frames.keys()]) {
      const callback = frames.get(handle);
      frames.delete(handle);
      callback?.(now);
    }
  };
  window.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
  window.cancelAnimationFrame = handle => frames.delete(handle);
  const desktop = Object.assign(new window.EventTarget(), { matches: false });
  const touch = Object.assign(new window.EventTarget(), { matches: true });
  window.matchMedia = query => query.includes('pointer: coarse') ? touch : desktop;
  window.ResizeObserver = class { constructor(callback) { resize = callback; } observe() {} disconnect() {} };
  window.IntersectionObserver = class { constructor(callback) { show = callback; } observe() {} disconnect() {} };
  Object.defineProperties(rail, {
    clientWidth: { get() { geometryReads++; return width; } },
    scrollWidth: { get() { geometryReads++; return rail.children.length * 100; } },
  });
  rail.firstElementChild.getBoundingClientRect = () => { geometryReads++; return { width: 100 }; };
  const matches = t.mock.method(rail, 'matches');
  try {
    window.eval(source);
    show([{ isIntersecting: true }]);
    flush();
    const initialReads = geometryReads;
    const initialMatches = matches.mock.callCount();
    for (let index = 0; index < 5; index++) {
      flush();
      rail.dispatchEvent(new Event('scroll'));
    }
    assert.ok(rail.scrollLeft > 0);
    assert.equal(geometryReads, initialReads);
    assert.equal(matches.mock.callCount(), initialMatches);
    assert.equal(position.hidden, false);
    assert.equal(rail.querySelectorAll('[data-lv-catalog-copy] a[tabindex="-1"]').length, 2);

    playback.click();
    flush();
    assert.equal(playback.getAttribute('aria-label'), 'Play');
    position.value = '50';
    position.dispatchEvent(new Event('input'));
    assert.equal(rail.scrollLeft, 120);
    width = 240;
    resize();
    resize();
    flush();
    flush();
    assert.equal(rail.querySelectorAll('[data-lv-catalog-copy]').length, 4);

    desktop.matches = true;
    touch.matches = false;
    desktop.dispatchEvent(new Event('change'));
    touch.dispatchEvent(new Event('change'));
    flush();
    flush();
    assert.equal(position.hidden, true);
    playback.click();
    rail.dispatchEvent(new Event('pointerenter'));
    const hoveredOffset = rail.scrollLeft;
    flush();
    flush();
    assert.equal(rail.scrollLeft, hoveredOffset);
    rail.dispatchEvent(new Event('pointerleave'));
    flush();
    flush();
    assert.notEqual(rail.scrollLeft, hoveredOffset);

    desktop.matches = false;
    desktop.dispatchEvent(new Event('change'));
    flush();
    flush();
    assert.equal(playback.hidden, true);
    assert.equal(rail.querySelectorAll('[data-lv-catalog-copy]').length, 0);
  } finally {
    carousel.remove();
    assert.equal(frames.size, 0);
    assert.equal(rail.children.length, 2);
    window.close();
  }
});
