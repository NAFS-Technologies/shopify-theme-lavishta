import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const source = await readFile(new URL('../assets/lv-inline-zoom.js', import.meta.url), 'utf8');

function gallery(t) {
  const imageTile = (index) => `
    <slideshow-slide class="product-media-container--image">
      <div class="product-media"><img class="product-media__image" alt="Product ${index}"></div>
      <lv-inline-zoom data-image-url="/zoom-${index}.jpg">
        <button type="button" aria-pressed="false">Detail zoom</button>
      </lv-inline-zoom>
    </slideshow-slide>
  `;
  const dom = new JSDOM(`<media-gallery>${imageTile(1)}${imageTile(2)}</media-gallery>`, {
    url: 'https://lavishta.example/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const { document } = window;
  t.after(() => dom.window.close());

  const desktop = new window.EventTarget();
  desktop.matches = true;
  window.matchMedia = () => desktop;
  const requests = [];
  window.Image = function () {
    const image = document.createElement('img');
    requests.push(image);
    return image;
  };
  window.eval(source);

  const buttons = [...document.querySelectorAll('button')];
  const items = [...document.querySelectorAll('.product-media')];
  const container = document.querySelector('media-gallery');
  return { window, desktop, container, buttons, items, requests };
}

test('detail zoom pans by keyboard and leaves the native carousel click available', (t) => {
  const { window, desktop, container, buttons, items, requests } = gallery(t);
  const [button] = buttons;
  const [media] = items;
  let galleryClicks = 0;
  container.addEventListener('click', () => galleryClicks++);

  assert.equal(requests.length, 0);
  button.click();
  assert.equal(galleryClicks, 0);
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  assert.equal(requests[0].getAttribute('src'), '/zoom-1.jpg');
  button.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert.equal(media.style.getPropertyValue('--lv-zoom-origin'), '62% 50%');
  button.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  assert.equal(media.style.getPropertyValue('--lv-zoom-origin'), '');

  desktop.matches = false;
  button.click();
  assert.equal(galleryClicks, 1);
  assert.equal(requests.length, 1);
});

test('switching images and replacing gallery markup discard pending detail downloads', (t) => {
  const { window, container, buttons, items, requests } = gallery(t);
  buttons[0].click();
  buttons[1].click();
  requests[0].dispatchEvent(new window.Event('load'));
  assert.equal(items[0].childElementCount, 1);
  assert.equal(buttons[0].getAttribute('aria-pressed'), 'false');

  requests[1].dispatchEvent(new window.Event('load'));
  assert.equal(items[1].querySelector('.lv-inline-zoom__preview')?.getAttribute('aria-hidden'), 'true');
  container.dispatchEvent(new window.CustomEvent('slideshow:select', {
    detail: { index: 0, previousIndex: 1 },
  }));
  assert.equal(items[1].childElementCount, 1);

  buttons[0].click();
  container.remove();
  requests[2].dispatchEvent(new window.Event('load'));
  assert.equal(items[0].childElementCount, 1);
  assert.equal(items[0].hasAttribute('data-lv-detail-zoom'), false);
});
