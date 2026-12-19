import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { Liquid } from 'liquidjs';

const source = await readFile(new URL('../assets/lavishta-home.js', import.meta.url), 'utf8');
const tabsLiquid = (await readFile(new URL('../sections/lv-product-tabs.liquid', import.meta.url), 'utf8')).split('{% stylesheet %}')[0];

function heroMarkup({ count = 4, autoplay = true, fade = false } = {}) {
  return `<lv-hero data-autoplay="${autoplay}" data-interval="7000"${fade ? ' data-lv-hero-effect="fade"' : ''}>
    <div data-lv-hero-track>${Array.from({ length: count }, (_, index) => `<div data-lv-hero-slide><a href="/products/item-${index}">Item ${index}</a></div>`).join('')}</div>
    <div data-lv-hero-controls hidden>
      ${Array.from({ length: count }, (_, index) => `<button data-lv-hero-go="${index}" aria-pressed="false">Slide ${index + 1}</button>`).join('')}
      <button data-lv-hero-previous>Previous</button><button data-lv-hero-next>Next</button>
      <button data-lv-hero-pause><span data-lv-pause-icon></span></button>
    </div>
  </lv-hero>`;
}

/**
 * Real jsdom custom elements and DOM events; only layout, observers, and time are
 * controlled because jsdom does not implement browser layout or native scrolling.
 */
function environment(markup, { reducedMotion = false, designMode = false, purevea = false } = {}) {
  const dom = new JSDOM(`<!doctype html><html><body>${markup}<button id="outside">Outside</button></body></html>`, {
    url: 'https://lavishta.example/', runScripts: 'outside-only', pretendToBeVisual: true,
  });
  const { window } = dom;
  const { document } = window;
  let now = 0;
  let nextId = 0;
  let hidden = false;
  let width = 900;
  const timers = new Map();
  const frames = new Map();
  const intersections = [];
  const resizes = [];
  const scrolls = [];
  const media = new window.EventTarget();
  media.matches = reducedMotion;
  window.matchMedia = () => media;
  window.Shopify = { designMode };
  window.setTimeout = (callback, delay) => { const id = ++nextId; timers.set(id, { callback, at: now + delay }); return id; };
  window.clearTimeout = (id) => timers.delete(id);
  window.requestAnimationFrame = (callback) => { const id = ++nextId; frames.set(id, callback); return id; };
  window.cancelAnimationFrame = (id) => frames.delete(id);
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  window.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; intersections.push(this); }
    observe(element) { this.element = element; }
    disconnect() { this.disconnected = true; }
  };
  window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; resizes.push(this); }
    observe(element) { this.element = element; }
    disconnect() { this.disconnected = true; }
  };
  const track = document.querySelector('[data-lv-hero-track]');
  if (track) {
    track.getBoundingClientRect = () => ({ left: 0, width, right: width });
    [...track.children].forEach((slide, index) => {
      slide.getBoundingClientRect = () => ({ left: index * width - track.scrollLeft, width, right: (index + 1) * width - track.scrollLeft });
    });
    track.scrollTo = (options) => {
      scrolls.push(options);
      track.scrollLeft = options.left;
      track.dispatchEvent(new window.Event('scroll'));
    };
  }
  if (purevea) document.body.classList.add('lv-purevea');
  window.eval(source);
  const flushFrames = () => {
    while (frames.size) {
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach((callback) => callback(now));
    }
  };
  const api = {
    window, document, track, timers, frames, scrolls, intersections, resizes, flushFrames,
    hero: document.querySelector('lv-hero'),
    tabs: document.querySelector('lv-product-tabs'),
    advance(milliseconds) {
      const until = now + milliseconds;
      while (timers.size) {
        const [id, timer] = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (timer.at > until) break;
        timers.delete(id);
        now = timer.at;
        timer.callback();
        flushFrames();
      }
      now = until;
    },
    visibility(value) { hidden = value; document.dispatchEvent(new window.Event('visibilitychange')); },
    motion(value) { media.matches = value; media.dispatchEvent(new window.Event('change')); },
    intersection(ratio) { intersections[0].callback([{ isIntersecting: ratio > 0, intersectionRatio: ratio }]); },
    resize(value) { width = value; resizes[0].callback([]); flushFrames(); },
    click(selector) { document.querySelector(selector).click(); flushFrames(); },
    key(element, key) { element.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); flushFrames(); },
    close() { document.querySelectorAll('lv-hero,lv-product-tabs').forEach((element) => element.remove()); window.close(); },
  };
  return api;
}

async function renderTabs({ configured = false, designMode = false, count = 4, promotions = [] } = {}) {
  const blocks = Array.from({ length: count }, (_, index) => ({
    id: `collection-${index}`,
    type: 'collection',
    settings: {
      label: ['Discover beauty', 'Skincare', 'Makeup', 'Hair & body'][index],
      ...(configured ? { collection: { handle: `collection-${index}`, title: `Collection ${index}`, url: `/collections/collection-${index}`, products: [] } } : {}),
    },
  }));
  const fs = new Liquid().options.fs;
  const liquid = new Liquid({
    root: fileURLToPath(new URL('../snippets/', import.meta.url)),
    extname: '.liquid',
    globals: { request: { design_mode: designMode } },
    fs: {
      ...fs,
      async readFile(path) {
        const source = await fs.readFile(path);
        return source.replace(/{%-?\s*(doc|stylesheet)\s*-?%}[\s\S]*?{%-?\s*end\1\s*-?%}/g, '');
      },
    },
  });
  liquid.registerFilter('image_url', (image) => image);
  liquid.registerFilter('image_tag', (url) => `<img src="${url}" alt="">`);
  return liquid.parseAndRender(tabsLiquid, {
    section: { id: 'discover', blocks: [...blocks, ...promotions], settings: { heading: 'Beauty worth a closer look', product_limit: 8, empty_heading: 'More beauty soon', empty_text: 'Our collection is growing.' } },
    collections: { all: { products: [] } }, request: { design_mode: designMode }, routes: { all_products_collection_url: '/collections/all' },
  });
}

test('hero autoplay advances at the configured interval, wraps, and exposes only the active slide', () => {
  const env = environment(heroMarkup());
  try {
    const slides = [...env.document.querySelectorAll('[data-lv-hero-slide]')];
    const dots = [...env.document.querySelectorAll('[data-lv-hero-go]')];
    assert.equal(env.document.querySelector('[data-lv-hero-controls]').hidden, false);
    assert.equal(slides[0].inert, false);
    assert.equal(slides[1].getAttribute('aria-hidden'), 'true');
    env.advance(6999);
    assert.equal(env.scrolls.length, 0);
    env.advance(1);
    assert.equal(env.track.scrollLeft, 900);
    assert.equal(slides[1].inert, false);
    assert.equal(slides[0].inert, true);
    assert.equal(dots[1].getAttribute('aria-pressed'), 'true');
    assert.equal(dots[0].getAttribute('aria-pressed'), 'false');
    env.advance(21000);
    assert.equal(env.track.scrollLeft, 0, 'The fourth transition wraps to the first slide');
    assert.equal(env.timers.size, 1, 'Only one pending advance remains');
  } finally { env.close(); }
});

test('homepage fade advances without scrolling and shares active controls across touch and autoplay', () => {
  const env = environment(heroMarkup({ fade: true }), { purevea: true });
  try {
    const slides = [...env.track.children];
    const active = () => slides.findIndex((slide) => slide.classList.contains('is-active'));
    const pointer = (type, x, y) => Object.assign(new env.window.Event(type, { bubbles: true }), {
      pointerId: 1, pointerType: 'touch', clientX: x, clientY: y,
    });
    assert.equal(active(), 0);
    env.advance(7000);
    assert.equal(active(), 1);
    assert.equal(slides[0].inert, true);
    assert.equal(env.document.querySelector('[data-lv-hero-go="1"]').getAttribute('aria-pressed'), 'true');
    slides[1].dispatchEvent(pointer('pointerdown', 100, 100));
    env.document.dispatchEvent(pointer('pointerup', 95, 170));
    assert.equal(active(), 1, 'Vertical swipes leave the current slide in place');
    slides[1].dispatchEvent(pointer('pointerdown', 120, 100));
    env.document.dispatchEvent(pointer('pointerup', 60, 110));
    assert.equal(active(), 2);
    env.click('[data-lv-hero-go="0"]');
    assert.equal(active(), 0);
    assert.deepEqual(env.scrolls, []);
  } finally { env.close(); }
});

test('hero pauses for explicit pause, focus, pointer gestures, hidden tabs, and offscreen placement', () => {
  const env = environment(heroMarkup());
  try {
    env.click('[data-lv-hero-pause]');
    assert.equal(env.timers.size, 0);
    assert.equal(env.document.querySelector('[data-lv-hero-pause]').getAttribute('aria-label'), 'Play slideshow');
    env.visibility(true);
    env.visibility(false);
    env.advance(20000);
    assert.equal(env.scrolls.length, 0, 'Visibility changes do not override the shopper’s pause');
    env.click('[data-lv-hero-pause]');
    assert.equal(env.timers.size, 1);

    env.document.querySelector('[data-lv-hero-slide] a').focus();
    assert.equal(env.timers.size, 0, 'Reading or using slide content suspends rotation');
    env.document.querySelector('#outside').focus();
    assert.equal(env.timers.size, 1);

    env.track.dispatchEvent(new env.window.Event('pointerdown'));
    env.advance(9000);
    assert.equal(env.scrolls.length, 0, 'A touch gesture cannot be interrupted by autoplay');
    env.document.dispatchEvent(new env.window.Event('pointerup'));
    assert.equal(env.timers.size, 1);
    env.visibility(true);
    assert.equal(env.timers.size, 0);
    env.visibility(false);
    env.intersection(0.05);
    assert.equal(env.timers.size, 0, 'Less than 15% visible does not rotate');
    env.intersection(1);
    env.advance(7000);
    assert.equal(env.track.scrollLeft, 900);
  } finally { env.close(); }
});

test('reduced motion prevents autoplay and smooth scrolling, including when preference changes live', () => {
  const env = environment(heroMarkup(), { reducedMotion: true });
  try {
    assert.equal(env.timers.size, 0);
    assert.equal(env.document.querySelector('[data-lv-hero-pause]').hidden, true);
    env.click('[data-lv-hero-next]');
    assert.equal(env.track.scrollLeft, 900);
    assert.equal(env.scrolls.at(-1).behavior, 'auto');
    env.advance(30000);
    assert.equal(env.scrolls.length, 1);
    env.motion(false);
    assert.equal(env.document.querySelector('[data-lv-hero-pause]').hidden, false);
    env.advance(7000);
    assert.equal(env.track.scrollLeft, 1800);
    assert.equal(env.scrolls.at(-1).behavior, 'smooth');
    env.motion(true);
    assert.equal(env.timers.size, 0);
  } finally { env.close(); }
});

test('hero keyboard navigation preserves an accessible focus destination and resize preserves the selected slide', () => {
  const env = environment(heroMarkup({ autoplay: false }));
  try {
    const links = [...env.document.querySelectorAll('[data-lv-hero-slide] a')];
    links[0].focus();
    env.key(links[0], 'ArrowRight');
    assert.equal(env.track.scrollLeft, 900);
    assert.equal(env.document.activeElement, links[1], 'Focus must leave an inert previous slide');
    env.key(links[1], 'End');
    assert.equal(env.document.activeElement, links[3]);
    assert.equal(env.track.scrollLeft, 2700);
    env.resize(600);
    assert.equal(env.track.scrollLeft, 1800);
    assert.equal(env.hero.index, 3);
    env.key(links[3], 'Home');
    assert.equal(env.document.activeElement, links[0]);
    assert.equal(env.track.scrollLeft, 0);
    env.key(links[0], 'ArrowLeft');
    assert.equal(env.hero.index, 3, 'Previous wraps from the first slide to the last');
  } finally { env.close(); }
});

test('hero disconnect releases timers, observers and document listeners; reconnect does not duplicate advances', () => {
  const env = environment(heroMarkup());
  try {
    const hero = env.hero;
    hero.remove();
    assert.equal(env.timers.size, 0);
    assert.equal(env.intersections[0].disconnected, true);
    assert.equal(env.resizes[0].disconnected, true);
    env.visibility(true);
    env.visibility(false);
    env.document.dispatchEvent(new env.window.Event('pointerup'));
    assert.equal(env.timers.size, 0, 'Detached carousels cannot schedule from document events');
    env.document.body.prepend(hero);
    assert.equal(env.timers.size, 1);
    env.advance(7000);
    assert.equal(env.scrolls.length, 1);
    assert.equal(env.track.scrollLeft, 900);
    assert.equal(env.timers.size, 1);
  } finally { env.close(); }
});

test('hero scrolling reuses slide positions and leaves unchanged slide attributes alone', (t) => {
  const env = environment(heroMarkup({ autoplay: false }));
  try {
    const slides = [...env.track.children];
    const bounds = slides.map(slide => t.mock.method(slide, 'getBoundingClientRect'));
    const attributes = slides.map(slide => t.mock.method(slide, 'setAttribute'));
    const scroll = (position) => {
      env.track.scrollLeft = position;
      env.track.dispatchEvent(new env.window.Event('scroll'));
      env.flushFrames();
    };
    scroll(100);
    assert.deepEqual(bounds.map(probe => probe.mock.callCount()), [0, 0, 0, 0]);
    assert.deepEqual(attributes.map(probe => probe.mock.callCount()), [0, 0, 0, 0]);
    scroll(700);
    assert.equal(env.hero.index, 1);
    assert.deepEqual(attributes.map(probe => probe.mock.callCount()), [1, 1, 0, 0]);
  } finally {
    env.close();
  }
});

test('single-slide and theme-editor carousels never rotate automatically', () => {
  for (const options of [{ count: 1 }, { count: 4, designMode: true }]) {
    const env = environment(heroMarkup({ count: options.count }), { designMode: options.designMode });
    try {
      env.advance(60000);
      assert.equal(env.scrolls.length, 0);
      assert.equal(env.timers.size, 0);
    } finally { env.close(); }
  }
});

test('unconfigured collection tabs render one honest empty catalog panel and no redundant tab bar', async () => {
  const markup = await renderTabs();
  const env = environment(markup);
  try {
    assert.equal(env.document.querySelectorAll('[data-lv-tab]').length, 1);
    assert.equal(env.document.querySelectorAll('[data-lv-tab-panel]').length, 1);
    assert.equal(env.document.querySelector('[data-lv-tabs]').hidden, true);
    assert.equal(env.document.querySelector('[data-lv-tab-panel]').hidden, false);
    assert.equal(env.document.querySelector('.lv-catalog-empty__title').textContent, 'More beauty soon');
    assert.equal(env.document.querySelector('.lv-catalog-empty a').getAttribute('href'), '/collections/all');
    assert.equal(env.document.querySelectorAll('[data-lv-product-form]').length, 0);
    assert.equal(env.document.body.textContent.includes('Select a collection'), false, 'Admin setup instructions do not leak into the storefront');
  } finally { env.close(); }
});

test('configured collection tabs support keyboard focus, unique control relationships, and editor block selection', async () => {
  const markup = await renderTabs({ configured: true });
  const initial = new JSDOM(markup);
  try {
    assert.equal(initial.window.document.querySelector('[data-lv-tabs]').hidden, false);
    assert.equal(initial.window.document.querySelectorAll('[data-lv-tab-panel]:not([hidden])').length, 1);
    assert.equal(initial.window.document.querySelector('[data-lv-tab="collection-1"]').getAttribute('href'), '/collections/collection-1');
    const headerLink = initial.window.document.querySelector('.lv-section-heading [data-lv-tab-collection]:not([hidden])');
    assert.equal(headerLink.getAttribute('href'), '/collections/collection-0');
  } finally { initial.window.close(); }
  const env = environment(markup);
  try {
    const tabs = [...env.document.querySelectorAll('[data-lv-tab]')];
    const panels = [...env.document.querySelectorAll('[data-lv-tab-panel]')];
    assert.equal(tabs.length, 4);
    assert.equal(env.document.querySelector('[data-lv-tabs]').hidden, false);
    assert.equal(new Set([...env.document.querySelectorAll('[id]')].map((item) => item.id)).size, env.document.querySelectorAll('[id]').length);
    tabs.forEach((tab, index) => {
      assert.equal(tab.getAttribute('aria-controls'), panels[index].id);
      assert.equal(panels[index].getAttribute('aria-labelledby'), tab.id);
    });
    tabs[0].focus();
    env.key(tabs[0], 'ArrowRight');
    assert.equal(env.document.activeElement, tabs[1]);
    assert.equal(tabs[1].getAttribute('aria-selected'), 'true');
    assert.equal(panels[1].hidden, false);
    assert.equal(panels[0].hidden, true);
    const headerLinks = env.document.querySelectorAll('.lv-section-heading [data-lv-tab-collection]:not([hidden])');
    assert.equal(headerLinks.length, 1);
    assert.equal(headerLinks[0].getAttribute('href'), '/collections/collection-1');
    assert.equal(tabs.filter((tab) => tab.tabIndex === 0).length, 1);
    env.key(tabs[1], 'End');
    assert.equal(env.document.activeElement, tabs[3]);
    env.key(tabs[3], 'Home');
    assert.equal(env.document.activeElement, tabs[0]);
    panels[2].dispatchEvent(new env.window.CustomEvent('shopify:block:select', { bubbles: true }));
    assert.equal(tabs[2].getAttribute('aria-selected'), 'true');
    assert.equal(panels[2].hidden, false);
    env.tabs.remove();
    tabs[3].click();
    assert.equal(tabs[2].getAttribute('aria-selected'), 'true', 'Disconnected tabs no longer react');
    env.document.body.prepend(env.tabs);
    tabs[3].click();
    assert.equal(panels[3].hidden, false);
  } finally { env.close(); }
});

test('deferred collection markup requests only the activated tab and keeps distinct form IDs', async () => {
  const env = environment('<lv-product-tabs><div data-lv-tabs hidden><button data-lv-tab="a">A</button><button data-lv-tab="b">B</button></div><div id="a" data-lv-tab-panel="a"><p>First</p></div><div id="b" data-lv-tab-panel="b"><template data-lv-tab-template><div data-lv-tab-url="/collections/b" data-lv-tab-section="lv-tab-card-fragment" data-lv-tab-limit="1"></div></template></div></lv-product-tabs>');
  const calls=[];
  env.window.fetch=async url=>{calls.push(String(url));return {ok:true,text:async()=>'<div data-lv-tab-fragment><article><form id="purchase"><button form="purchase">Buy</button></form></article><article>Second</article></div>'}};
  try {
    assert.deepEqual(calls,[]);
    env.click('[data-lv-tab="b"]');
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(calls.length,1);
    assert.match(calls[0],/section_id=lv-tab-card-fragment/);
    assert.equal(env.document.querySelectorAll('#b article').length,1);
    assert.equal(env.document.querySelector('#b form').id,'b-purchase');
    assert.equal(env.document.querySelector('#b article button').getAttribute('form'),'b-purchase');
    env.click('[data-lv-tab="a"]');env.click('[data-lv-tab="b"]');
    assert.equal(calls.length,1);
  } finally {env.close()}
});

test('deferred shelves use collection counts without reading unrendered products', async () => {
  const editorialLiquid = (await readFile(new URL('../sections/lv-home-collection-tabs.liquid', import.meta.url), 'utf8')).replace(/{% style %}[\s\S]*?{% endstyle %}/g, '').split('{% schema %}')[0];
  const liquid = new Liquid();
  const deferredCollection = {
    url: '/collections/deferred',
    title: 'Deferred selection',
    products_count: 4,
    get products() { throw new Error('Inactive products should be fetched on activation'); },
  };
  const context = {
    section: {
      id: 'discover',
      settings: { product_limit: 3, available_first: true },
      blocks: [
        { id: 'initial', type: 'collection', settings: { collection: { products: [], url: '/collections/initial' } } },
        { id: 'deferred', type: 'collection', settings: { collection: deferredCollection } },
      ],
    },
    request: { design_mode: false },
    routes: { all_products_collection_url: '/collections/all' },
  };
  // The rail footer's arrow is the only included snippet in this empty-first fixture.
  liquid.registerTag('render', { render: () => '' });
  for (const [source, fragment] of [[tabsLiquid, 'lv-tab-available-fragment'], [editorialLiquid, 'lv-tab-editorial-fragment']]) {
    const html = await liquid.parseAndRender(source, context);
    assert.match(html, /data-lv-tab-url="\/collections\/deferred"/);
    assert.ok(html.includes(`data-lv-tab-section="${fragment}" data-lv-tab-limit="3"`));
    const doc = new JSDOM(html);
    try {
      const deferred = doc.window.document.querySelector('template[data-lv-tab-template]');
      assert.equal(deferred.content.querySelectorAll('[data-lv-tab-placeholder]').length, 3);
      assert.ok(deferred.closest('[data-lv-tab-panel]').hidden);
    } finally { doc.window.close(); }
  }
});

test('theme editor exposes unconfigured tabs for setup; a section with no blocks stays safe', async () => {
  const editor = environment(await renderTabs({ designMode: true }));
  try {
    assert.equal(editor.document.querySelectorAll('[data-lv-tab]').length, 4);
    assert.equal(editor.document.body.textContent.includes('Select a collection'), true);
  } finally { editor.close(); }
  const empty = environment(await renderTabs({ count: 0 }));
  try {
    assert.equal(empty.document.querySelectorAll('[data-lv-tab-panel]').length, 0);
    assert.equal(empty.document.querySelector('[data-lv-tabs]').hidden, true);
    assert.equal(empty.tabs.hasAttribute('data-lv-enhanced'), false);
  } finally { empty.close(); }
});


test('promotional cards target their tabs and load the inactive carousel only when opened', async () => {
  const promotions = [
    { id: 'first', type: 'promotion', settings: { image: '/first.jpg', heading: 'First shelf campaign' } },
    { id: 'second', type: 'promotion', settings: { image: '/second.jpg', heading: 'Another campaign' } },
    { id: 'makeup', type: 'promotion', settings: { target_collection: { handle: 'collection-2' }, image: '/makeup.jpg' } },
    { id: 'blank', type: 'promotion', settings: { heading: 'No artwork' } },
  ];
  const env = environment(await renderTabs({ configured: true, promotions }));
  try {
    const panels = [...env.document.querySelectorAll('[data-lv-tab-panel]')];
    assert.equal(env.document.querySelectorAll('[data-lv-tab]').length, 4);
    assert.deepEqual([...panels[0].querySelectorAll('.lv-tab-promo img')].map((image) => image.getAttribute('src')), ['/first.jpg', '/second.jpg']);
    assert.equal(panels[0].querySelectorAll('slideshow-arrows button').length, 2);
    assert.equal(panels[2].querySelector('.lv-tab-promo'), null);
    assert.ok(panels[2].querySelector('template'));
    env.click('[data-lv-tab="collection-2"]');
    assert.equal(panels[2].querySelector('.lv-tab-promo img').getAttribute('src'), '/makeup.jpg');
    assert.equal(panels[2].querySelector('slideshow-arrows'), null);
    env.click('[data-lv-tab="collection-1"]');
    assert.equal(panels[1].querySelector('.lv-tab-promo'), null);
  } finally { env.close(); }
});
