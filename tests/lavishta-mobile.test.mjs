import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readFile } from 'node:fs/promises';
import { initMobileExperience, cartCountFromUpdate } from '../assets/lavishta-mobile.js';

function fixture(markup) {
  const dom = new JSDOM('<!doctype html><html><body>'+markup+'</body></html>', {url:'https://lavishta.test/bn/',pretendToBeVisual:true});
  const media = {matches:true, addEventListener(){}};
  dom.window.matchMedia = () => media;
  return {dom, doc:dom.window.document, win:dom.window, media};
}
test('mobile bag uses the confirmed absolute cart quantity, not optimistic deltas',async()=>{
  const {dom,doc,win}=fixture('<nav class="lv-mobile-bar"><a href="/bn/cart" data-lv-cart-label="Bag"><span data-lv-cart-count="0" hidden>0</span></a></nav>');
  try {
    initMobileExperience(doc,win);
    const badge=doc.querySelector('[data-lv-cart-count]');
    let complete;
    const first=new win.Event('shopify:cart:lines-update');first.promise=new Promise(resolve=>{complete=resolve});
    doc.dispatchEvent(first);
    const second=new win.Event('shopify:cart:lines-update');second.promise=Promise.resolve({cart:{totalQuantity:5}});
    doc.dispatchEvent(second);await second.promise;await Promise.resolve();
    assert.equal(badge.textContent,'5');assert.equal(badge.hidden,false);
    complete({cart:{totalQuantity:2}});await first.promise;await Promise.resolve();
    assert.equal(badge.textContent,'5');
    const invalid=new win.Event('shopify:cart:lines-update');invalid.promise=Promise.resolve({cart:{}});
    doc.dispatchEvent(invalid);await invalid.promise;await Promise.resolve();assert.equal(badge.textContent,'5');
    const zero=new win.Event('shopify:cart:lines-update');zero.promise=Promise.resolve({detail:{itemCount:0}});
    doc.dispatchEvent(zero);await zero.promise;await Promise.resolve();assert.equal(badge.hidden,true);
  }finally{dom.window.close();}
});
test('cart quantity validation rejects missing and malformed data',()=>{
  assert.equal(cartCountFromUpdate({cart:{totalQuantity:0}}),0);
  assert.equal(cartCountFromUpdate({detail:{itemCount:101}}),101);
  assert.equal(cartCountFromUpdate({cart:{totalQuantity:-1}}),null);
  assert.equal(cartCountFromUpdate({cart:{totalQuantity:'2'}}),null);
  assert.equal(cartCountFromUpdate({}),null);
});
test('mobile layout keeps native server links, real cart count and desktop-only secondary product imagery',async()=>{
  const shell=await readFile(new URL('../snippets/lv-navigation-shell.liquid',import.meta.url),'utf8');
  const card=await readFile(new URL('../snippets/lv-product-card.liquid',import.meta.url),'utf8');
  const css=await readFile(new URL('../assets/lavishta.css',import.meta.url),'utf8');
  assert.match(shell,/data-lv-cart-count/);assert.match(shell,/cart\.item_count/);
  assert.match(shell,/render 'lv-side-menu'/);assert.match(shell,/routes\.cart_url/);
  assert.match(card,/media="\(hover: hover\) and \(pointer: fine\)"/);
  assert.match(css,/data-lv-keyboard-open/);assert.ok(css.includes('.lv-product-rail:where(:not(.lv-merch-rail))'));assert.match(css,/prefers-reduced-motion:reduce/);
});

test('keyboard state reacts only to mobile text entry and a shrunken visual viewport',()=>{
  const {dom,doc,win,media}=fixture('<input type="search"><button type="button">Close</button>');
  try {
    let listener;
    const viewport={height:win.innerHeight,scale:1,offsetTop:0,addEventListener(type,callback){if(type==='resize')listener=callback;}};
    Object.defineProperty(win,'visualViewport',{value:viewport});
    initMobileExperience(doc,win);
    doc.querySelector('input').focus();
    assert.equal(doc.body.hasAttribute('data-lv-keyboard-open'),false);
    viewport.height=win.innerHeight-220;
    viewport.offsetTop=12;
    listener();
    assert.equal(doc.body.hasAttribute('data-lv-keyboard-open'),true);
    assert.equal(doc.body.style.getPropertyValue('--lv-visible-height'),viewport.height+'px');
    assert.equal(doc.body.style.getPropertyValue('--lv-visible-top'),'12px');
    doc.querySelector('button').focus();
    assert.equal(doc.body.hasAttribute('data-lv-keyboard-open'),false);
    assert.equal(doc.body.style.getPropertyValue('--lv-visible-height'),viewport.height+'px');
    viewport.scale=1.5;listener();
    assert.equal(doc.body.style.getPropertyValue('--lv-visible-height'),'');
    viewport.scale=1;
    media.matches=false;doc.querySelector('input').focus();listener();
    assert.equal(doc.body.hasAttribute('data-lv-keyboard-open'),false);
  }finally{dom.window.close();}
});
