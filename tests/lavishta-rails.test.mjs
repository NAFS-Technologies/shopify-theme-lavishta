import assert from 'node:assert/strict';
import test from 'node:test';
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
