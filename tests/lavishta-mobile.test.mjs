import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readFile } from 'node:fs/promises';
import { initMobileExperience } from '../assets/lavishta-mobile.js';

function fixture(markup) {
  const dom = new JSDOM('<!doctype html><html><body>'+markup+'</body></html>', {url:'https://lavishta.test/bn/',pretendToBeVisual:true});
  const media = {matches:true, addEventListener(){}};
  dom.window.matchMedia = () => media;
  return {dom, doc:dom.window.document, win:dom.window, media};
}
test('mobile layout keeps native server links, a single header bag and desktop-only secondary product imagery',async()=>{
  const shell=await readFile(new URL('../snippets/lv-navigation-shell.liquid',import.meta.url),'utf8');
  const card=await readFile(new URL('../snippets/lv-product-card.liquid',import.meta.url),'utf8');
  const css=await readFile(new URL('../assets/lavishta.css',import.meta.url),'utf8');
  assert.doesNotMatch(shell,/data-lv-cart-count|routes\.cart_url/);
  assert.match(shell,/render 'lv-side-menu'/);
  assert.match(shell,/routes\.all_products_collection_url/);
  assert.match(shell,/routes\.account_url/);
  assert.match(shell,/data-lv-chat/);
  assert.match(shell,/pages\['lavishta-rewards'\]/);
  assert.match(card,/media="\(hover: hover\) and \(pointer: fine\)"/);
  assert.match(css,/data-lv-keyboard-open/);assert.ok(css.includes('.lv-product-rail:where(:not(.lv-merch-rail))'));assert.match(css,/prefers-reduced-motion:reduce/);
});

test('keyboard state samples viewport updates together before the next paint',()=>{
  const {dom,doc,win,media}=fixture('<input type="search"><button type="button">Close</button>');
  try {
    let viewportHeight = win.innerHeight;
    let heightReads = 0;
    let offsetReads = 0;
    const frames = [];
    const timers = [];
    win.requestAnimationFrame = callback => frames.push(callback);
    win.setTimeout = callback => timers.push(callback);
    const flush = () => {
      for (const callback of frames.splice(0)) callback();
      for (const callback of timers.splice(0)) callback();
    };
    const viewport = new win.EventTarget();
    viewport.scale = 1;
    let viewportTop = 0;
    Object.defineProperties(viewport, {
      height: { get() { heightReads++; return viewportHeight; } },
      offsetTop: { get() { offsetReads++; return viewportTop; } },
    });
    const emit = (target, type) => target.dispatchEvent(new win.Event(type));
    Object.defineProperty(win,'visualViewport',{value:viewport});
    initMobileExperience(doc,win);
    assert.equal(heightReads, 0);
    flush();
    assert.equal(heightReads, 0);
    emit(viewport, 'scroll');
    flush();
    assert.equal(heightReads, 0);
    assert.equal(offsetReads, 0);

    doc.querySelector('input').focus();
    assert.equal(doc.body.hasAttribute('data-lv-keyboard-open'),false);
    viewportHeight = win.innerHeight - 220;
    viewportTop = 12;
    emit(viewport, 'resize');
    emit(viewport, 'scroll');
    emit(win, 'resize');
    assert.equal(heightReads, 0);
    assert.equal(frames.length, 1);
    frames.shift()();
    assert.equal(timers.length, 0);
    assert.equal(heightReads, 1);
    assert.equal(doc.body.hasAttribute('data-lv-keyboard-open'),true);
    assert.equal(doc.body.style.getPropertyValue('--lv-visible-height'),viewportHeight+'px');
    assert.equal(doc.body.style.getPropertyValue('--lv-visible-top'),'12px');
    viewportTop = 18;
    emit(viewport, 'scroll');
    flush();
    assert.equal(heightReads, 1);
    assert.equal(doc.body.style.getPropertyValue('--lv-visible-top'),'18px');

    doc.querySelector('button').focus();
    flush();
    assert.equal(doc.body.hasAttribute('data-lv-keyboard-open'),false);
    assert.equal(doc.body.style.getPropertyValue('--lv-visible-height'),viewportHeight+'px');
    viewport.scale=1.5;
    emit(viewport, 'resize');
    flush();
    assert.equal(doc.body.style.getPropertyValue('--lv-visible-height'),'');
    viewport.scale=1;
    doc.querySelector('input').focus();
    flush();
    const fullHeight = win.innerHeight;
    viewportHeight = win.innerHeight = fullHeight - 270;
    emit(win, 'resize');
    flush();
    assert.equal(doc.body.hasAttribute('data-lv-keyboard-open'),true);
    viewportHeight = win.innerHeight = fullHeight;
    emit(win, 'resize');
    flush();
    assert.equal(doc.body.hasAttribute('data-lv-keyboard-open'),false);
    media.matches=false;
    doc.querySelector('input').focus();
    emit(viewport, 'resize');
    flush();
    assert.equal(doc.body.hasAttribute('data-lv-keyboard-open'),false);
  }finally{dom.window.close();}
});

test('an input focused before startup still gets the initial keyboard height', () => {
  const {dom,doc,win}=fixture('<input type="search">');
  try {
    const view = Object.assign(new win.EventTarget(), {scale:1, height:win.innerHeight-220, offsetTop:3});
    Object.defineProperty(win,'visualViewport',{value:view});
    const frames=[];
    win.requestAnimationFrame = callback => frames.push(callback);
    doc.querySelector('input').focus();
    initMobileExperience(doc,win);
    assert.equal(frames.length,1);
    frames.shift()();
    assert.equal(doc.body.hasAttribute('data-lv-keyboard-open'),true);
    assert.equal(doc.body.style.getPropertyValue('--lv-visible-height'),view.height+'px');
    assert.equal(doc.body.style.getPropertyValue('--lv-visible-top'),'3px');
  } finally { dom.window.close(); }
});
