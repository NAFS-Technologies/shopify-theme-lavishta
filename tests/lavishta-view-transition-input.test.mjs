import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const script = await readFile(new URL('../assets/view-transitions.js', import.meta.url), 'utf8');

function createFixture(t, url = 'https://example.test/') {
  const { window } = new JSDOM('<html data-page-transition-enabled="true"></html>', { runScripts: 'outside-only', url });
  t.after(() => window.close());
  window.matchMedia = () => ({ matches: false });
  Object.defineProperty(window.navigator, 'hardwareConcurrency', { value: 8 });
  window.eval(script);

  const transition = { types: new Set(), skips: 0, skipTransition() { this.skips++; } };
  const finished = Promise.withResolvers();
  transition.finished = finished.promise;
  const send = (type, properties) => {
    const event = Object.assign(new window.Event(type), { viewTransition: transition }, properties);
    window.dispatchEvent(event);
  };
  const input = (type) => window.document.dispatchEvent(new window.Event(type));
  return { window, transition, finished, send, input };
}

function tapThroughSnapshot(t, { window, send }, hit, { clickTarget, nativeClick = true } = {}) {
  const { document } = window;
  const listeners = t.mock.method(document, 'addEventListener');
  document.elementFromPoint = () => hit;
  const event = {
    target: document.documentElement,
    isTrusted: true,
    isPrimary: true,
    button: 0,
    pointerId: 1,
    pointerType: 'touch',
    clientX: 20,
    clientY: 20,
  };
  send('pagereveal');
  // jsdom cannot generate trusted pointer events. Invoke the capture callbacks
  // in the order Chromium reports them for a tap on the snapshot.
  for (const type of nativeClick ? ['pointerdown', 'pointerup', 'click'] : ['pointerdown', 'pointerup']) {
    for (const { arguments: [name, callback, options] } of listeners.mock.calls) {
      if (name === type && options?.signal && !options.signal.aborted) {
        const target = type === 'pointerup' ? hit : type === 'click' ? clickTarget ?? event.target : event.target;
        callback({ ...event, target });
      }
    }
  }
}

test('an interaction skips the incoming transition once and keeps the browser event live', (t) => {
  const { transition, send, input } = createFixture(t);
  send('pagereveal');
  assert.ok(transition.types.has('page-navigation'));
  assert.equal(input('pointerdown'), true);
  input('keydown');
  assert.equal(transition.skips, 1);
});

test('scrolling skips the transition without cancelling the gesture', (t) => {
  const { transition, send, input } = createFixture(t);
  send('pagereveal');
  assert.equal(input('wheel'), true);
  assert.equal(transition.skips, 1);
});

test('Back skips an incomplete snapshot and restores the saved offset after parsing', (t) => {
  const { window, transition, send } = createFixture(t);
  window.history.replaceState({ scrollTop: 640 }, '');
  Object.defineProperty(window, 'navigation', { value: { activation: { navigationType: 'traverse' } } });
  Object.defineProperty(window.document, 'readyState', { value: 'loading' });
  const scroller = { scrollTop: 0, scrollHeight: 800, clientHeight: 720, scrollTo: t.mock.fn() };
  Object.defineProperty(window.document, 'scrollingElement', { value: scroller });

  send('pagereveal');
  assert.equal(transition.skips, 1);
  assert.equal(scroller.scrollTo.mock.callCount(), 0);

  scroller.scrollHeight = 2400;
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  assert.equal(scroller.scrollTo.mock.callCount(), 1);
  assert.equal(scroller.scrollTo.mock.calls[0].arguments[0].top, 640);
});

test('a product transition must match the outgoing card link and arriving product', (t) => {
  const { window, transition, send } = createFixture(t);
  const product = 'https://example.test/products/lipstick';
  window.document.body.innerHTML = `
    <main data-product-transition="true">
      <product-card><a href="${product}" ref="productCardLink">Lipstick</a><p>Card copy</p>
        <div data-view-transition-triggered data-view-transition-type="product-image-transition"></div>
      </product-card>
    </main>`;
  const click = () => window.document.querySelector('p').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));

  click();
  send('pageswap', { activation: { entry: { url: 'https://example.test/collections/all' } } });
  assert.deepEqual([...transition.types], ['page-navigation']);
  click();
  send('pageswap', { activation: { entry: { url: product } } });
  assert.deepEqual([...transition.types], ['product-image-transition']);

  const incoming = createFixture(t, product);
  incoming.window.document.body.innerHTML = '<main data-template="product"><img data-view-transition-type="product-image-transition"></main>';
  const key = 'lv-product-transition-destination';
  incoming.window.sessionStorage.setItem(key, window.sessionStorage.getItem(key));
  incoming.send('pagereveal');
  assert.deepEqual([...incoming.transition.types], ['product-image-transition']);
  assert.equal(incoming.window.sessionStorage.getItem(key), null);
  incoming.send('pagereveal');
  assert.deepEqual([...incoming.transition.types], ['page-navigation']);
});

test('ordinary transitions work when session storage is unavailable', (t) => {
  const { window, transition, send } = createFixture(t);
  Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('Storage disabled'); } });
  send('pagereveal');
  assert.deepEqual([...transition.types], ['page-navigation']);
  window.document.documentElement.dataset.pageTransitionEnabled = 'false';
  send('pagereveal');
  assert.equal(transition.skips, 1);
});

test('finishing the incoming transition releases its temporary interaction listeners', async (t) => {
  const { transition, finished, send, input } = createFixture(t);
  send('pagereveal');
  finished.resolve();
  await finished.promise;
  input('pointerdown');
  input('keydown');
  assert.equal(transition.skips, 0);
});

test('the first tap on a product shade during an incoming transition selects it once and focuses the radio', (t) => {
  const fixture = createFixture(t);
  const { document } = fixture.window;
  document.body.innerHTML = `
    <main data-template="product">
      <variant-picker>
        <label class="variant-option__button-label"><input type="radio" name="shade"><span>Red</span></label>
      </variant-picker>
    </main>`;
  const input = document.querySelector('input');
  const change = t.mock.fn();
  input.addEventListener('change', change);
  tapThroughSnapshot(t, fixture, document.querySelector('label span'));
  assert.equal(input.checked, true);
  assert.equal(document.activeElement, input);
  assert.equal(change.mock.callCount(), 1);
  assert.equal(fixture.transition.skips, 1);
});

test('an incoming transition does not replay a tap on an unavailable shade', (t) => {
  const fixture = createFixture(t);
  const { document } = fixture.window;
  document.body.innerHTML = `
    <main data-template="product">
      <variant-picker>
        <label class="variant-option__button-label"><input type="radio" aria-disabled="true"><span>Red</span></label>
      </variant-picker>
    </main>`;
  const input = document.querySelector('input');
  tapThroughSnapshot(t, fixture, document.querySelector('label span'));
  assert.equal(input.checked, false);
  assert.equal(fixture.transition.skips, 1);
});

test('the gallery image opens even when a touch on the snapshot has no native click', async (t) => {
  const fixture = createFixture(t);
  const { document } = fixture.window;
  document.body.innerHTML = '<slideshow-slide data-lv-zoom-opener><img alt="Lipstick"></slideshow-slide>';
  const image = document.querySelector('img');
  const open = t.mock.fn();
  image.parentElement.addEventListener('click', open);
  tapThroughSnapshot(t, fixture, image, { nativeClick: false });
  await new Promise(resolve => fixture.window.setTimeout(resolve, 0));
  assert.equal(open.mock.callCount(), 1);
});

test('a click retargeted to body opens zoom once and cancels the fallback', async (t) => {
  const fixture = createFixture(t);
  const { document } = fixture.window;
  document.body.innerHTML = '<button data-lv-zoom-opener>Zoom</button>';
  const button = document.querySelector('button');
  const open = t.mock.fn();
  button.addEventListener('click', open);
  tapThroughSnapshot(t, fixture, button, { clickTarget: document.body });
  await new Promise(resolve => fixture.window.setTimeout(resolve, 0));
  assert.equal(open.mock.callCount(), 1);
});
