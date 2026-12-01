import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const script = await readFile(new URL('../assets/view-transitions.js', import.meta.url), 'utf8');

function createFixture(t) {
  const { window } = new JSDOM('', { runScripts: 'outside-only', url: 'https://example.test/' });
  t.after(() => window.close());
  window.matchMedia = () => ({ matches: false });
  Object.defineProperty(window.navigator, 'hardwareConcurrency', { value: 8 });
  window.eval(script);

  const transition = { types: new Set(), skips: 0, skipTransition() { this.skips++; } };
  const finished = Promise.withResolvers();
  transition.finished = finished.promise;
  const send = (type) => {
    const event = new window.Event(type);
    event.viewTransition = transition;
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
