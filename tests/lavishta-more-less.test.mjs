import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

test('product summaries fit two lines with the toggle and restore full text across resizing', async () => {
  const dom = new JSDOM('', { runScripts: 'outside-only' });
  const { window } = dom;
  let columns = 60;
  let inlineReads = 0;
  let fontScale = 1;
  const observers = [];
  const targets = [];
  window.CSS = { supports: () => true };
  window.document.fonts = new window.EventTarget();
  window.ResizeObserver = class {
    constructor(callback) { observers.push(callback); }
    observe(node) { targets.push(node); }
    unobserve() {}
    disconnect() {}
  };
  window.getComputedStyle = () => ({ fontFamily: '"Instrument Sans", Arial', lineHeight: '20px', getPropertyValue: () => '2.7' });
  function contentHeight(target) {
    const button = target.querySelector('button');
    const label = button && !button.hidden ? (button.getAttribute('aria-expanded') === 'true' ? 'Show less' : 'Show more') : '';
    const text = [...target.childNodes].filter(node => node.nodeType === 3).map(node => node.textContent).join('');
    return Math.ceil((text.length + label.length) * fontScale / columns) * 20;
  }
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    assert.equal(this.parentElement?.style.contain, 'strict', 'measure only inside the contained copy');
    inlineReads++;
    if (this.tagName === 'SPAN') return { width: 11 * fontScale * 8 };
    return { height: contentHeight(this), top: 0, left: 0, right: columns * 8 };
  };
  window.Range.prototype.getBoundingClientRect = function () {
    const end = this.endOffset * fontScale;
    const top = Math.floor((end - 0.01) / columns) * 20;
    return { top, bottom: top + 20, right: (end - top / 20 * columns) * 8 };
  };
  try {
    window.eval(await readFile(new URL('../assets/lv-more-less.js', import.meta.url), 'utf8'));
    const full = 'A serum that supports brighter and smoother looking skin. '.repeat(8).trim();
    window.document.body.innerHTML = `<lv-more-less class="lv-pdp-pilot__summary"><div class="lv-more-less__viewport"><div class="lv-more-less__text">${full}</div></div><button aria-expanded="false" hidden><span>Show more</span><span>Show less</span></button></lv-more-less>`;
    const component = window.document.querySelector('lv-more-less');
    const text = component.querySelector('.lv-more-less__text');
    const button = component.querySelector('button');
    const resize = () => observers[0]([{ contentRect: { width: columns * 8, height: contentHeight(text) } }]);
    assert.equal(targets[0].style.blockSize, '0px');
    assert.equal(targets[0].getAttribute('aria-hidden'), 'true');
    assert.equal(inlineReads, 0);
    const probe = targets[0];
    const changes = new window.MutationObserver(() => {});
    changes.observe(probe, {subtree: true, childList: true, characterData: true});
    assert.ok(component.hasAttribute('data-lv-measuring'));
    resize();
    assert.ok(!component.hasAttribute('data-lv-measuring'));
    assert.equal(button.parentElement, text);
    assert.equal(changes.takeRecords().length, 0, 'the measuring copy stays immutable through fitting');
    assert.equal(button.hidden, false);
    assert.ok(contentHeight(text) <= 40);
    assert.ok(text.firstChild.textContent.endsWith('… '));
    const initial = text.firstChild.textContent;
    const initialReads = inlineReads;
    resize();
    assert.equal(inlineReads, initialReads);
    const loaded = family => window.document.fonts.dispatchEvent(
      Object.assign(new window.Event('loadingdone'), { fontfaces: [{ family }] })
    );
    loaded('Reviews Icons');
    assert.equal(inlineReads, initialReads, 'unrelated app fonts do not refit product text');
    fontScale = 1.2;
    loaded('Instrument Sans');
    assert.ok(text.firstChild.textContent.length < initial.length);
    const fontReads = inlineReads;
    button.focus();
    button.click();
    assert.equal(text.firstChild.textContent.trim(), full);
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    assert.equal(window.document.activeElement, button);
    button.click();
    assert.equal(inlineReads, fontReads, 'cached text makes both toggle states layout independent');
    columns = 35;
    resize();
    assert.ok(text.firstChild.textContent.length < initial.length);
    assert.ok(contentHeight(text) <= 40);
    columns = 1000;
    resize();
    assert.equal(button.hidden, true);
    assert.equal(text.firstChild.textContent.trim(), full);
    assert.equal(changes.takeRecords().length, 0, 'no measurement writes on resize or font load');
    changes.disconnect();
    const collection = window.document.createElement('lv-more-less');
    collection.innerHTML = `<div class="lv-more-less__viewport"><div class="lv-more-less__text">${full}</div></div><button aria-expanded="false" hidden><span>Show more</span><span>Show less</span></button>`;
    window.document.body.append(collection);
    assert.equal(collection.querySelector('button').parentElement, collection);
    assert.equal(collection.querySelector('.lv-more-less__text').textContent, full);
  } finally {
    dom.window.close();
  }
});

test('catalog cards share an observer and do no synchronous layout work while hidden', async () => {
  const dom = new JSDOM('', { runScripts:'outside-only' });
  const {window} = dom;
  try {
    const observed = new Set();
    const callbacks = [];
    let reads = 0;
    window.CSS = {supports:()=>true};
    window.ResizeObserver = class {
      constructor(callback) { callbacks.push(callback); }
      observe(node) { observed.add(node); }
      unobserve(node) { observed.delete(node); }
    };
    window.HTMLElement.prototype.getBoundingClientRect = () => assert.fail('forced layout');
    window.getComputedStyle = () => {
      reads++;
      assert.equal(window.document.querySelector('[data-collapsible]'), null, 'finish reads before writes');
      return {lineHeight:'20px',getPropertyValue:()=>'2.7'};
    };
    window.eval(await readFile(new URL('../assets/lv-more-less.js',import.meta.url),'utf8'));
    window.document.body.innerHTML = '<lv-more-less><div class="lv-more-less__viewport"><div class="lv-more-less__text">Details</div></div><button hidden aria-expanded="false">More</button></lv-more-less>'.repeat(48);
    assert.equal(callbacks.length,1);
    assert.equal(observed.size,48);
    const entries = [...observed].map(target=>({target,borderBoxSize:[{blockSize:0}]}));
    callbacks[0](entries);
    assert.equal(reads,0);
    entries[0].borderBoxSize[0].blockSize = 100;
    entries[1].borderBoxSize[0].blockSize = 40;
    callbacks[0](entries);
    assert.equal(reads,2);
    const first = window.document.body.firstElementChild;
    assert.equal(first.style.getPropertyValue('--lv-more-less-height'),'100px');
    assert.equal(first.querySelector('button').hidden,false);
    assert.equal(first.nextElementSibling.querySelector('button').hidden,true);
    first.querySelector('button').click();
    assert.ok(first.hasAttribute('data-expanded'));
    first.remove();
    assert.equal(observed.size,47);
    window.document.body.replaceChildren();
    assert.equal(observed.size,0);
  } finally { dom.window.close(); }
});
