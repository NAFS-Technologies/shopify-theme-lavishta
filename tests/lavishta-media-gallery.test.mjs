import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { pointFromCenter, sameMediaOrder } from '../assets/lavishta-shopping-model.js';

const source = (await readFile(new URL('../assets/media-gallery.js', import.meta.url), 'utf8'))
  .replace(/^import .*;$/gm, '')
  .replace('export class MediaGallery', 'class MediaGallery');

function galleryMarkup(ids, viewerOpen = false) {
  const photo = (id) => `<div class="product-media" data-media-id="${id}"><img class="product-media__image" src="/${id}.jpg"></div>`;
  const zoom = (index) => `<button data-lv-zoom-opener aria-label="Zoom media ${index + 1}">Zoom</button>`;
  return `<media-gallery data-lv-product-gallery data-presentation="grid">
    ${ids.map((id, index) => `<slideshow-slide aria-hidden="${index !== 0}">${photo(id)}${zoom(index)}</slideshow-slide>`).join('')}
    <ul class="media-gallery__grid">${ids.map((id, index) => `<li>${photo(id)}${zoom(index)}</li>`).join('')}</ul>
    <zoom-dialog><dialog ${viewerOpen ? 'open' : ''}></dialog></zoom-dialog>
  </media-gallery>`;
}

function setup(t, { decode, viewerOpen = false }) {
  const dom = new JSDOM(
    `<section class="shopify-section"><button id="shade">Select shade</button>${galleryMarkup(['old', 'detail'], viewerOpen)}</section>`,
    { url: 'https://lavishta.example/', pretendToBeVisual: true, runScripts: 'outside-only' }
  );
  t.after(() => dom.window.close());
  const { window } = dom;
  const { document } = window;
  Object.assign(window, {
    Component: class extends window.HTMLElement {
      connectedCallback() {
        const viewer = this.querySelector('zoom-dialog');
        viewer.refs = { dialog: viewer.querySelector('dialog') };
        this.refs = { zoomDialogComponent: viewer };
      }
      disconnectedCallback() {}
    },
    Image: class { decode() { return decode(); } },
    matchMedia: () => ({ matches: true }),
    StandardEvents: { productSelect: 'product:select' },
    SlideshowSelectEvent: { eventName: 'slideshow:select' },
    ThemeEvents: { zoomMediaSelected: 'zoom-media:selected' },
    sameMediaOrder,
  });
  window.eval(source);
  const section = document.querySelector('section');
  const gallery = section.querySelector('media-gallery');
  const shade = section.querySelector('#shade');
  const lead = () => section.querySelector('.media-gallery__grid > li .product-media')?.dataset.mediaId;
  const selectVariant = () => {
    const incoming = new window.DOMParser().parseFromString(galleryMarkup(['new', 'old', 'detail']), 'text/html');
    const event = new window.Event('product:select', { bubbles: true });
    event.promise = Promise.resolve({ detail: { html: incoming, newProduct: false } });
    shade.dispatchEvent(event);
  };
  const changed = () => new Promise((resolve) => {
    const observer = new window.MutationObserver(() => {
      observer.disconnect();
      resolve(section.querySelector('media-gallery'));
    });
    observer.observe(section, { childList: true });
  });
  return { window, document, gallery, shade, selectVariant, lead, changed };
}

test('a loaded shade swaps after decode without moving focus from the variant picker', { timeout: 2000 }, async (t) => {
  const image = Promise.withResolvers();
  const { document, gallery, shade, selectVariant, lead, changed } = setup(t, { decode: () => image.promise });
  shade.focus();
  const replacement = changed();
  selectVariant();
  await Promise.resolve();
  assert.equal(gallery.hasAttribute('data-lv-variant-pending'), true);
  assert.equal(lead(), 'old');
  image.resolve();
  assert.equal((await replacement).hasAttribute('data-lv-variant-arriving'), true);
  assert.equal(lead(), 'new');
  assert.equal(document.activeElement, shade);
});

for (const [behavior, decode] of [
  ['rejects', () => Promise.reject(new Error('Image unavailable'))],
  ['stalls', () => new Promise(() => {})],
]) {
  test(`new shade still becomes current when its lead image decode ${behavior}`, { timeout: 2000 }, async (t) => {
    const { selectVariant, lead, changed } = setup(t, { decode });
    const replacement = changed();
    selectVariant();
    const gallery = await replacement;
    assert.equal(lead(), 'new');
    assert.equal(gallery.hasAttribute('data-lv-variant-pending'), false);
    assert.equal(gallery.hasAttribute('data-lv-variant-arriving'), false);
  });
}

test('a deferred variant swap keeps the same photo focused after the fullscreen viewer closes', { timeout: 2000 }, async (t) => {
  const { window, document, gallery, selectVariant, lead, changed } = setup(t, { decode: () => Promise.resolve(), viewerOpen: true });
  const focusOptions = [];
  const originalFocus = window.HTMLElement.prototype.focus;
  window.HTMLElement.prototype.focus = function (options) {
    focusOptions.push(options);
    originalFocus.call(this, options);
  };
  const dialog = gallery.querySelector('dialog');
  const gridButtons = [...gallery.querySelectorAll('.media-gallery__grid button')];
  gridButtons[0].focus();
  dialog.addEventListener('close', () => window.requestAnimationFrame(() => gridButtons[1].focus()));
  const replacement = changed();
  selectVariant();
  await new Promise((resolve) => window.setTimeout(resolve, 0));
  assert.equal(lead(), 'old');
  dialog.removeAttribute('open');
  dialog.dispatchEvent(new window.Event('close'));
  await replacement;
  assert.equal(lead(), 'new');
  assert.equal(document.activeElement.getAttribute('aria-label'), 'Zoom media 3');
  assert.equal(focusOptions.at(-1)?.preventScroll, true);
});

test('a gallery swipe cannot turn the next touch into a double-tap zoom', async (t) => {
  const dom = new JSDOM(
    '<dialog class="lv-gallery-viewer" open><drag-zoom-wrapper><img></drag-zoom-wrapper></dialog>',
    { pretendToBeVisual: true, runScripts: 'outside-only' }
  );
  t.after(() => dom.window.close());
  const { window } = dom;
  Object.assign(window, {
    Component: class extends window.HTMLElement {
      connectedCallback() { this.refs = { image: this.querySelector('img') }; }
      disconnectedCallback() {}
    },
    ResizeObserver: class { observe() {} disconnect() {} },
    DialogCloseEvent: { eventName: 'dialog:close' },
    preventDefault: (event) => event.preventDefault(),
    pointFromCenter,
  });
  const dragZoom = (await readFile(new URL('../assets/drag-zoom-wrapper.js', import.meta.url), 'utf8'))
    .replace(/^import .*;$/gm, '')
    .replace('export class DragZoomWrapper', 'class DragZoomWrapper');
  window.eval(dragZoom);
  const wrapper = window.document.querySelector('drag-zoom-wrapper');
  const touch = (type, x) => wrapper.dispatchEvent(new window.TouchEvent(type, {
    touches: type === 'touchend' ? [] : [{ clientX: x, clientY: 100 }],
  }));
  const render = () => new Promise((resolve) => window.requestAnimationFrame(resolve));

  touch('touchstart', 180);
  touch('touchmove', 100);
  touch('touchend');
  touch('touchstart', 180);
  touch('touchend');
  await render();
  assert.equal(wrapper.hasAttribute('data-zoomed'), false);

  touch('touchstart', 180);
  touch('touchend');
  await render();
  assert.equal(wrapper.hasAttribute('data-zoomed'), true);
});
