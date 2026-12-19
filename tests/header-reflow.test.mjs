import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';

function fixture(markup) {
  const dom = new JSDOM('<!doctype html><body>' + markup, { pretendToBeVisual: true });
  const { window } = dom;
  const { document, HTMLElement, HTMLButtonElement, customElements } = window;
  const frames = new Map();
  const resizes = [];
  const intersections = [];
  let nextFrame = 0;

  class ResizeObserver {
    constructor(callback) {
      this.callback = callback;
      resizes.push(this);
    }

    observe() {}
    unobserve() {}
    disconnect() {}
  }

  class IntersectionObserver extends ResizeObserver {
    constructor(callback) {
      super(callback);
      resizes.pop();
      intersections.push(this);
    }
  }

  class Component extends HTMLElement {
    connectedCallback() {
      this.refs = Object.fromEntries(Array.from(this.querySelectorAll('[ref]'), (node) => [node.getAttribute('ref'), node]));
    }

    disconnectedCallback() {}
  }

  function advanceFrame() {
    const pending = Array.from(frames.values());
    frames.clear();
    for (const callback of pending) callback(16);
  }

  const globals = {
    window, document, HTMLElement, HTMLButtonElement, customElements, ResizeObserver, IntersectionObserver,
    Component, AbortController: window.AbortController, MutationObserver: window.MutationObserver,
    requestAnimationFrame(callback) {
      frames.set(++nextFrame, callback);
      return nextFrame;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    setTimeout,
    getScrollEventTarget: () => document,
    getIntersectionRoot: () => null,
    scrollContainerMediaQuery: new window.EventTarget(),
    onDocumentLoaded() {},
    StandardEvents: { productSelect: 'shopify:product:select' },
    ThemeEvents: { quantitySelectorUpdate: 'quantity:update' },
  };
  window.matchMedia = () => ({ matches: true });

  async function load(name) {
    const source = await readFile(new URL('../assets/' + name, import.meta.url), 'utf8');
    // Stub the theme's import-map modules, but run the real component and observer logic.
    runInNewContext(source.replace(/^import .*?;\n/gms, ''), globals);
  }

  return { dom, document, frames, load, advanceFrame, resizes, intersections };
}

function borderBox(target, height) {
  return { target, borderBoxSize: [{ blockSize: height }] };
}

test('header group sums cached sections when only one reported size changes', async () => {
  const { dom, document, load, resizes, advanceFrame } = fixture('<div id="header-group"><div id="top"></div><div id="middle"><header-component transparent></header-component></div><div id="after"></div></div>');
  try {
    for (const target of document.querySelectorAll('#header-group > div, header-component')) {
      Object.defineProperty(target, 'offsetHeight', { get() { throw new Error('unexpected layout read'); } });
    }
    document.body.style.setProperty('--header-group-height', '129px');
    await load('header.js');
    assert.equal(document.body.style.getPropertyValue('--header-group-height'), '129px');

    const group = resizes.at(-1);
    const top = document.querySelector('#top');
    const middle = document.querySelector('#middle');
    const after = document.querySelector('#after');
    const header = document.querySelector('header-component');
    group.callback([borderBox(top, 29.7), borderBox(middle, 0), borderBox(after, 16.1), borderBox(header, 82.7)]);
    assert.equal(document.body.style.getPropertyValue('--header-group-height'), '129px');
    group.callback([borderBox(top, 44.2)]);
    assert.equal(document.body.style.getPropertyValue('--header-group-height'), '143px');

    after.remove();
    await Promise.resolve();
    advanceFrame();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(document.body.style.getPropertyValue('--header-group-height'), '44px');
  } finally {
    dom.window.close();
  }
});

test('adaptive header uses reported sizes and keeps the top row fractional', async () => {
  const { dom, document, load, resizes } = fixture(`
    <div>
      <header-component sticky="always" data-lv-navigation data-lv-compact-enabled="true">
        <div class="header__row--top" ref="headerRowTop">
          <nav class="lv-desktop-navigation"><ul class="lv-department-nav"></ul></nav>
        </div>
      </header-component>
    </div>
  `);
  try {
    const header = document.querySelector('header-component');
    const row = header.querySelector('[ref=headerRowTop]');
    const nav = row.querySelector('nav');
    for (const target of [header, row, nav]) {
      Object.defineProperty(target, 'offsetHeight', { get() { throw new Error('unexpected layout read'); } });
    }
    await load('header.js');
    const observer = resizes[0];
    assert.equal(header.hasAttribute('data-lv-adaptive-header'), false);
    observer.callback([borderBox(header, 106), borderBox(row, 103.75), borderBox(nav, 48)]);
    assert.equal(header.style.getPropertyValue('--lv-nav-expanded-height'), '48px');
    assert.ok(header.hasAttribute('data-lv-adaptive-header'));
    assert.equal(header.style.getPropertyValue('--top-row-height'), '103.75px');
    assert.equal(document.body.style.getPropertyValue('--header-height'), '106px');

    observer.callback([borderBox(header, 110), borderBox(row, 107.75)]);
    assert.equal(header.parentElement.style.getPropertyValue('--lv-expanded-header-height'), '110px');
    assert.equal(header.style.getPropertyValue('--top-row-height'), '107.75px');
  } finally {
    dom.window.close();
  }
});

test('sticky cart coalesces initial position checks and reads the mobile footer only when the bar could show', async () => {
  const { dom, document, load, frames, advanceFrame, intersections } = fixture(`
    <div id="shopify-section-pdp" class="shopify-section">
      <product-form-component data-product-id="1"><button ref="addToCartButton">Buy</button></product-form-component>
      <sticky-add-to-cart data-product-id="1" data-variant-available="true">
        <div ref="stickyBar" data-stuck="false" inert><button ref="addToCartButton">Buy</button>
          <span ref="quantityDisplay"><span ref="quantityNumber">1</span></span>
        </div>
      </sticky-add-to-cart>
    </div>
    <footer></footer>
  `);
  const { window } = dom;
  const stickyBar = document.querySelector('[ref=stickyBar]');
  try {
    let purchaseReads = 0;
    let footerReads = 0;
    let buttonTop = 200;
    let footerTop = 800;
    document.querySelector('product-form-component button').getBoundingClientRect = () => {
      purchaseReads++;
      return { top: buttonTop, bottom: buttonTop + 48, height: 48 };
    };
    document.querySelector('footer').getBoundingClientRect = () => {
      footerReads++;
      return { top: footerTop };
    };

    await load('sticky-add-to-cart.js');
    assert.equal(purchaseReads, 0);
    intersections[0].callback([]);
    assert.equal(frames.size, 1);
    advanceFrame();
    assert.equal(purchaseReads, 1);
    assert.equal(footerReads, 0);
    assert.equal(stickyBar.dataset.stuck, 'false');

    buttonTop = -50;
    document.dispatchEvent(new window.Event('scroll'));
    advanceFrame();
    assert.equal(footerReads, 1);
    assert.equal(stickyBar.dataset.stuck, 'true');
    assert.equal(stickyBar.inert, false);
    assert.ok(document.body.hasAttribute('data-lv-sticky-purchase'));

    footerTop = 20;
    document.dispatchEvent(new window.Event('scroll'));
    advanceFrame();
    assert.equal(stickyBar.dataset.stuck, 'false');
    assert.equal(stickyBar.inert, true);
    assert.ok(!document.body.hasAttribute('data-lv-sticky-purchase'));

    footerTop = 800;
    document.dispatchEvent(new window.Event('scroll'));
    advanceFrame();
    assert.ok(document.body.hasAttribute('data-lv-sticky-purchase'));
    stickyBar.closest('sticky-add-to-cart').remove();
    assert.ok(!document.body.hasAttribute('data-lv-sticky-purchase'));
  } finally {
    dom.window.close();
  }
});
