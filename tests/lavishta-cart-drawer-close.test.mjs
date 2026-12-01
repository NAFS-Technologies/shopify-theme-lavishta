import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const drawerScript = (await readFile(new URL('../assets/theme-drawer.js', import.meta.url), 'utf8'))
  .replace(/^import .*\n/gm, '')
  .replace(/^export /gm, '');

const cartHeader = `
  <form id="cart-drawer-close-form" method="dialog" data-theme-drawer-close hidden></form>
  <button class="theme-drawer__close-button" type="submit" form="cart-drawer-close-form">
    <svg aria-hidden="true"></svg>
  </button>
`;

function fixture(t) {
  const { window } = new JSDOM(`
    <button id="cart-trigger" aria-controls="cart-drawer">Cart</button>
    <theme-drawer id="cart-drawer" overlay>
      <dialog ref="panel">
        <div class="theme-drawer__header">${cartHeader}</div>
        <form id="cart-order"><button type="submit">Checkout</button></form>
        <dialog><form method="dialog" data-theme-drawer-close></form></dialog>
      </dialog>
    </theme-drawer>
  `, { runScripts: 'outside-only' });
  t.after(() => window.close());
  window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; };

  // Deliberately omit Component's document click delegation.
  window.eval(`
    class Component extends HTMLElement {
      get refs() { return { panel: this.querySelector('dialog') }; }
      connectedCallback() {}
      disconnectedCallback() {}
    }
    function trapFocus() {}
    function removeTrapFocus() {}
    function lockScroll(owner) { owner.ownerDocument.documentElement.setAttribute('scroll-lock', ''); }
    function unlockScroll(owner) { owner.ownerDocument.documentElement.removeAttribute('scroll-lock'); }
    function isClickedOutside() { return false; }
    function getScrollTop() { return 0; }
    function scrollTo() {}
    function onAnimationEnd(element, callback) { return Promise.resolve(window.drawerAnimation).then(callback); }
    ${drawerScript}
  `);
  const document = window.document;
  const drawer = document.querySelector('theme-drawer');
  const trigger = document.querySelector('#cart-trigger');
  const dialog = drawer.querySelector('dialog');
  const open = () => {
    trigger.focus();
    drawer.open();
    assert.equal(dialog.open, true);
  };
  return { window, document, drawer, dialog, trigger, open };
}

test('the cart X closes and restores focus even without click delegation, including after a section replaces its header', async (t) => {
  const { document, drawer, dialog, trigger, open } = fixture(t);

  for (const refreshed of [false, true]) {
    open();
    if (refreshed) dialog.querySelector('.theme-drawer__header').innerHTML = cartHeader;
    const closeButton = dialog.querySelector('.theme-drawer__close-button');
    assert.equal(closeButton.form.getAttribute('method'), 'dialog');

    closeButton.click();
    await setImmediate();
    assert.equal(drawer.isOpen, false);
    assert.equal(dialog.open, false);
    assert.equal(document.activeElement, trigger);
    assert.equal(document.documentElement.hasAttribute('scroll-lock'), false);
  }
});

test('the modal locks page scroll until its exit completes', async (t) => {
  const { window, document, drawer, dialog, open } = fixture(t);
  open();

  let finishAnimation;
  window.drawerAnimation = new Promise((resolve) => { finishAnimation = resolve; });
  const closing = drawer.close();
  assert.equal(dialog.open, true);
  assert.equal(document.documentElement.hasAttribute('scroll-lock'), true);

  finishAnimation();
  await closing;
  assert.equal(dialog.open, false);
  assert.equal(document.documentElement.hasAttribute('scroll-lock'), false);
});

test('a checkout submit or a marked form inside a nested dialog cannot close its parent drawer', async (t) => {
  const { window, document, drawer, dialog, open } = fixture(t);
  open();

  for (const form of [document.querySelector('#cart-order'), dialog.querySelector(':scope > dialog form')]) {
    const submit = new window.SubmitEvent('submit', { bubbles: true, cancelable: true });
    assert.equal(form.dispatchEvent(submit), true);
    await setImmediate();
    assert.equal(drawer.isOpen, true);
    assert.equal(dialog.open, true);
  }
});
