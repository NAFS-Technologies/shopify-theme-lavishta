import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const source = await readFile(new URL('../assets/fly-to-cart.js', import.meta.url), 'utf8');

function mount({ reduced = false, visible = true, showDestination = true } = {}) {
  const dom = new JSDOM('<!doctype html><header><div class="header-actions__cart-icon"></div></header><button>Add to cart</button>', {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const { document } = window;
  const button = document.querySelector('button');
  const destination = document.querySelector('.header-actions__cart-icon');
  const rect = (left, top) => new window.DOMRect(left, top, 40, 40);
  button.getBoundingClientRect = () => rect(20, visible ? 80 : window.innerHeight + 60);
  destination.getBoundingClientRect = () => rect(showDestination ? 80 : window.innerWidth + 60, 20);
  window.HTMLElement.prototype.getAnimations = () => [];
  window.prefersReducedMotion = () => reduced;
  window.yieldToMainThread = () => Promise.resolve();
  const show = window.eval(`${source.replace(/^import .*\n/, '').replace('export function', 'function')}\nshowCartAddFeedback;`);
  return { document, button, show, close: () => window.close() };
}

test('visible flight acknowledges the add without also changing the button or focus', () => {
  const { document, button, show, close } = mount();
  try {
    button.focus();
    assert.equal(show({ button, image: '/blush.webp', kind: 'quick', motionEnabled: true }), true);
    assert.equal(document.querySelectorAll('fly-to-cart.fly-to-cart--quick').length, 1);
    assert.equal(button.hasAttribute('data-added'), false);
    assert.equal(document.activeElement, button);
  } finally {
    close();
  }
});

test('reduced motion and the merchant setting each retain a static confirmation', () => {
  for (const options of [{ reduced: true, motionEnabled: true }, { reduced: false, motionEnabled: false }]) {
    const { document, button, show, close } = mount({ reduced: options.reduced });
    try {
      assert.equal(show({ button, image: '/blush.webp', kind: 'main', motionEnabled: options.motionEnabled }), true);
      assert.equal(document.querySelector('fly-to-cart'), null);
      assert.equal(button.dataset.added, 'true');
      assert.equal(button.hasAttribute('data-lv-static-cart-feedback'), true);
    } finally {
      close();
    }
  }
});

test('an offscreen button leaves acknowledgement to the header', () => {
  const { document, button, show, close } = mount({ visible: false });
  try {
    assert.equal(show({ button, image: '/blush.webp', kind: 'sticky', motionEnabled: true }), false);
    assert.equal(document.querySelector('fly-to-cart'), null);
    assert.equal(button.hasAttribute('data-added'), false);
  } finally {
    close();
  }
});

test('a visible button confirms the add when the header destination is offscreen', () => {
  const { document, button, show, close } = mount({ showDestination: false });
  try {
    assert.equal(show({ button, image: '/blush.webp', kind: 'main', motionEnabled: true }), true);
    assert.equal(document.querySelector('fly-to-cart'), null);
    assert.equal(button.dataset.added, 'true');
  } finally {
    close();
  }
});
