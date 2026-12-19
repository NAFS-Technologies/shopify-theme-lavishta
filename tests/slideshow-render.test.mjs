import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';

test('slideshow coalesces visibility writes and still selects a morphed variant', async () => {
  const { window } = new JSDOM(`
    <slideshow-component initial-slide="0">
      <slideshow-container ref="slideshowContainer">
        <slideshow-slides ref="scroller">
          <slideshow-slide ref="slides[]" slide-id="initial" aria-hidden="false"></slideshow-slide>
          <slideshow-slide ref="slides[]" slide-id="variant" aria-hidden="true" hidden inert></slideshow-slide>
          <slideshow-slide ref="slides[]" slide-id="partial" aria-hidden="true" on:click="/select/2">
            <button inert>Partial slide</button>
          </slideshow-slide>
        </slideshow-slides>
      </slideshow-container>
    </slideshow-component>`, { runScripts: 'outside-only' });
  const { document } = window;
  const slideshow = document.querySelector('slideshow-component');
  const [initial, variant, partial] = slideshow.querySelectorAll('slideshow-slide');
  const updates = new Set();
  const queued = [];
  const frames = [];
  const intersections = [];
  const scrollTargets = [];
  Object.assign(window, {
    Component: class extends window.HTMLElement {
      connectedCallback() {
        this.refs = {
          slides: [...this.querySelectorAll('slideshow-slide')],
          scroller: this.querySelector('slideshow-slides'),
          slideshowContainer: this.querySelector('slideshow-container'),
        };
      }
    },
    IntersectionObserver: class {
      constructor(callback, options) { if (options.root) intersections.push(callback); }
      observe() {}
      takeRecords() { return []; }
    },
    ResizeObserver: class { observe() {} },
    Scroller: class { to(slide) { scrollTargets.push(slide); } },
    SlideshowSelectEvent: class extends window.Event {
      constructor(detail) { super('slideshow:select'); this.detail = detail; }
    },
    scheduler: { schedule: (advance) => updates.add(advance) },
    requestAnimationFrame: (advance) => frames.push(advance),
    queueMicrotask: (advance) => queued.push(advance),
    viewTransition: {},
    clamp: (value, min, max) => Math.min(max, Math.max(min, value)),
    prefersReducedMotion: () => false,
  });
  const source = await readFile(new URL('../assets/slideshow.js', import.meta.url), 'utf8');
  try {
    window.eval(source.replace(/^import .*?;\n/gms, '').replace('export class Slideshow', 'class Slideshow'));
    assert.equal(queued.length, 0);
    assert.equal(updates.size, 1);
    for (const update of updates) update();
    updates.clear();

    intersections[0]([
      { target: initial, intersectionRatio: 1 },
      { target: partial, intersectionRatio: 0.75 },
    ]);
    frames[0]();
    slideshow.refs.scroller.dispatchEvent(new window.Event('focusout'));
    assert.equal(updates.size, 1);
    for (const update of updates) update();
    assert.equal(partial.getAttribute('aria-hidden'), 'false');
    assert.equal(partial.firstElementChild.hasAttribute('inert'), false);

    const selections = [];
    slideshow.addEventListener('slideshow:select', (event) => selections.push(event.detail));
    slideshow.setAttribute('initial-slide', '1');
    variant.hidden = false;
    assert.equal(queued.length, 1);
    queued[0]();
    assert.deepEqual(scrollTargets, [variant]);
    assert.equal(slideshow.current, 1);
    assert.equal(selections[0].id, 'variant');
    assert.equal(selections[0].userInitiated, false);
  } finally {
    window.close();
  }
});
