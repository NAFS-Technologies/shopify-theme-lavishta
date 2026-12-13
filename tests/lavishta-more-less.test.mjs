import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

test('product summaries fit two lines with the toggle and restore full text across resizing', async () => {
  const dom = new JSDOM('', { runScripts: 'outside-only' });
  const { window } = dom;
  let columns = 60;
  const observers = [];
  window.CSS = { supports: () => true };
  window.ResizeObserver = class {
    constructor(callback) { observers.push(callback); }
    observe() {}
    disconnect() {}
  };
  window.getComputedStyle = () => ({ lineHeight: '20px', getPropertyValue: () => '2.7' });
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    const button = this.querySelector('button');
    const label = button && !button.hidden && button.style.position !== 'absolute' ? (button.getAttribute('aria-expanded') === 'true' ? 'Show less' : 'Show more') : '';
    const text = [...this.childNodes].filter(node => node.nodeType === 3).map(node => node.textContent).join('');
    return { width: columns * 8, height: Math.ceil((text.length + label.length) / columns) * 20 };
  };
  try {
    window.eval(await readFile(new URL('../assets/lv-more-less.js', import.meta.url), 'utf8'));
    const full = 'A serum that supports brighter and smoother looking skin. '.repeat(8).trim();
    window.document.body.innerHTML = `<lv-more-less class="lv-pdp-pilot__summary"><div class="lv-more-less__viewport"><div class="lv-more-less__text">${full}</div></div><button aria-expanded="false" hidden><span>Show more</span><span>Show less</span></button></lv-more-less>`;
    const component = window.document.querySelector('lv-more-less');
    const text = component.querySelector('.lv-more-less__text');
    const button = component.querySelector('button');
    assert.equal(button.parentElement, text);
    assert.equal(button.hidden, false);
    assert.ok(text.getBoundingClientRect().height <= 40);
    assert.ok(text.firstChild.textContent.endsWith('… '));
    const initial = text.firstChild.textContent;
    button.focus();
    button.click();
    assert.equal(text.firstChild.textContent.trim(), full);
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    assert.equal(window.document.activeElement, button);
    button.click();
    columns = 35;
    observers.forEach(callback => callback());
    assert.ok(text.firstChild.textContent.length < initial.length);
    assert.ok(text.getBoundingClientRect().height <= 40);
    columns = 1000;
    observers.forEach(callback => callback());
    assert.equal(button.hidden, true);
    assert.equal(text.firstChild.textContent.trim(), full);
    const collection = window.document.createElement('lv-more-less');
    collection.innerHTML = `<div class="lv-more-less__viewport"><div class="lv-more-less__text">${full}</div></div><button aria-expanded="false" hidden><span>Show more</span><span>Show less</span></button>`;
    window.document.body.append(collection);
    assert.equal(collection.querySelector('button').parentElement, collection);
    assert.equal(collection.querySelector('.lv-more-less__text').textContent, full);
  } finally {
    dom.window.close();
  }
});
