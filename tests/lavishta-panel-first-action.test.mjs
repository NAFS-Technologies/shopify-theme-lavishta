import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const script = await readFile(new URL('../assets/lv-panel-first-action.js', import.meta.url), 'utf8');

function createFixture(t) {
  const { window } = new JSDOM(`
    <button id="filters" aria-haspopup="dialog" on:click="#filters-drawer/open">Filters</button>
    <button id="cart" aria-haspopup="dialog" on:click="#cart-drawer/toggle">Cart</button>
    <button id="search" aria-haspopup="dialog" on:click="#search-modal/showDialog">Search</button>
    <button id="unrelated">Browse</button>
    <button id="slide-zoom" aria-haspopup="dialog" data-lv-zoom-opener on:click="#zoom-dialog-product/open/0">Zoom first image</button>
    <button id="grid-zoom" aria-haspopup="dialog" data-lv-zoom-opener on:click="/zoom/1">Zoom second image</button>
  `, { runScripts: 'outside-only' });
  t.after(() => window.close());
  const buttons = Array.from(window.document.querySelectorAll('button'));
  for (const button of buttons) button.getClientRects = () => [true];
  window.eval(script);

  const open = [];
  window.document.addEventListener('click', ({ target }) => {
    if (target.hasAttribute('data-lv-zoom-opener')) {
      const canOpen = window.customElements.get('zoom-dialog') &&
        (target.id === 'slide-zoom' || window.customElements.get('media-gallery'));
      if (canOpen) open.push(target.id);
      return;
    }
    const elementName = target.id === 'search' ? 'dialog-component' : 'theme-drawer';
    if (window.customElements.get(elementName)) open.push(target.id);
  });

  const define = async (name) => {
    window.customElements.define(name, class extends window.HTMLElement {});
    await setImmediate();
  };

  return { window, buttons, open, define };
}

test('an early opener runs once with its trigger focused after the module defines the drawer', async (t) => {
  const { window, buttons: [filters], open, define } = createFixture(t);
  filters.click();
  filters.click();
  assert.equal(filters.getAttribute('aria-busy'), 'true');
  await define('theme-drawer');
  assert.deepEqual(open, ['filters']);
  assert.equal(window.document.activeElement, filters);
  assert.equal(filters.getAttribute('aria-busy'), null);
  filters.click();
  assert.deepEqual(open, ['filters', 'filters']);
});

test('a newer panel request replaces the pending panel', async (t) => {
  const { buttons: [filters, , search], open, define } = createFixture(t);
  filters.click();
  search.click();
  assert.equal(filters.getAttribute('aria-busy'), null);
  await define('theme-drawer');
  await define('dialog-component');
  assert.deepEqual(open, ['search']);
});

test('moving away or cancelling prevents an early trigger from reopening a panel', async (t) => {
  for (const action of ['Escape', 'Tab', 'browse']) {
    const { window, buttons: [filters, , , browse], open, define } = createFixture(t);
    filters.click();
    if (action === 'browse') browse.click();
    else window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: action }));
    await define('theme-drawer');
    assert.deepEqual(open, []);
    assert.equal(filters.getAttribute('aria-busy'), null);
  }
});

test('the mobile gallery zoom waits for its viewer before replaying once', async (t) => {
  const { buttons, open, define } = createFixture(t);
  const slideZoom = buttons[4];
  slideZoom.click();
  assert.equal(slideZoom.getAttribute('aria-busy'), 'true');
  await define('zoom-dialog');
  assert.deepEqual(open, ['slide-zoom']);
  assert.equal(slideZoom.getAttribute('aria-busy'), null);
});

test('the desktop grid zoom waits for the gallery and its viewer', async (t) => {
  const { buttons, open, define } = createFixture(t);
  const gridZoom = buttons[5];
  gridZoom.click();
  await define('media-gallery');
  assert.deepEqual(open, []);
  assert.equal(gridZoom.getAttribute('aria-busy'), 'true');
  await define('zoom-dialog');
  assert.deepEqual(open, ['grid-zoom']);
  assert.equal(gridZoom.getAttribute('aria-busy'), null);
});

test('early homepage menu and wishlist clicks replay once, in order of latest intent', async t => {
  const { window } = new JSDOM(`<header id="header-component">
    <button data-lv-dialog="lv-menu-dialog" aria-haspopup="dialog">Menu</button>
    <button data-lv-open="wishlist" aria-haspopup="dialog">Wishlist</button>
  </header>`, { runScripts: 'outside-only' });
  t.after(() => window.close());
  const { document } = window;
  const [menu, wishlist] = document.querySelectorAll('button');
  for (const trigger of [menu, wishlist]) trigger.getClientRects = () => [true];
  window.eval(script);
  menu.click();
  wishlist.click();
  wishlist.click();
  assert.equal(menu.hasAttribute('aria-busy'), false);
  assert.equal(wishlist.getAttribute('aria-busy'), 'true');
  const opened = [];
  document.addEventListener('click', e => opened.push(e.target));
  await setImmediate();
  assert.deepEqual(opened, [wishlist]);
  assert.equal(document.activeElement, wishlist);
  assert.equal(wishlist.hasAttribute('aria-busy'), false);
  menu.click();
  assert.deepEqual(opened, [wishlist, menu]);
});
