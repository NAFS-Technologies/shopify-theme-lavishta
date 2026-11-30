import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readFile } from 'node:fs/promises';
import { enhanceMobileMenu, initMobileExperience, cartCountFromUpdate } from '../assets/lavishta-mobile.js';

function fixture(markup) {
  const dom = new JSDOM('<!doctype html><html><body>'+markup+'</body></html>', {url:'https://lavishta.test/bn/',pretendToBeVisual:true});
  const media = {matches:true, addEventListener(){}};
  dom.window.matchMedia = () => media;
  return {dom, doc:dom.window.document, win:dom.window, media};
}
const menuHTML = '<dialog id="lv-menu-dialog" data-lv-menu-explore="Explore"><div class="lv-dialog-heading"><p id="lv-menu-title">Lavishta</p><button type="button" hidden data-lv-menu-back>Back</button><p hidden id="lv-menu-panel-title" data-lv-menu-panel-title></p><button data-lv-dialog-close>Close</button></div><nav><ul class="lv-nav-list--mobile"><li><details class="lv-nav-disclosure"><summary>Skincare</summary><div class="lv-mega-panel"><a href="/collections/skincare" class="lv-mega-all">Explore</a><div class="lv-mega-columns"><div class="lv-mega-column"><a class="lv-mega-title" href="/collections/serum">Serum</a><ul><li><a href="/collections/vitamin-c">Vitamin C</a></li></ul></div><div class="lv-mega-column"><a class="lv-mega-title" href="/collections/cleanser">Cleanser</a></div></div></div></details></li><li><a href="/collections/makeup">Makeup</a></li></ul></nav></dialog>';
test('mobile menu drills into existing merchant links and returns focus through both levels', () => {
  const {dom,doc,media,win}=fixture(menuHTML);
  try {
    const menu=doc.querySelector('dialog'), summary=menu.querySelector('summary'), back=menu.querySelector('[data-lv-menu-back]');
    menu.open=true;
    enhanceMobileMenu(menu,media);
    assert.equal(menu.dataset.lvMenuLevel,'0');
    summary.click();
    assert.equal(menu.dataset.lvMenuLevel,'1');
    assert.equal(menu.querySelector('[data-lv-menu-panel-title]').textContent,'Skincare');
    assert.equal(doc.activeElement,back);
    const trigger=menu.querySelector('.lv-menu-child-trigger');
    assert.equal(trigger.hidden,false);
    trigger.click();
    assert.equal(menu.dataset.lvMenuLevel,'2');
    assert.equal(menu.querySelector('[data-lv-menu-panel-title]').textContent,'Serum');
    assert.equal(menu.querySelector('a[href="/collections/vitamin-c"]').textContent,'Vitamin C');
    assert.equal(menu.querySelector('a[href="/collections/serum"]').textContent,'Serum');
    const cancel=new win.Event('cancel',{cancelable:true});
    menu.dispatchEvent(cancel);
    assert.equal(cancel.defaultPrevented,true);
    assert.equal(menu.dataset.lvMenuLevel,'1');
    assert.equal(doc.activeElement,trigger);
    back.click();
    assert.equal(menu.dataset.lvMenuLevel,'0');
    assert.equal(doc.activeElement,summary);
    assert.equal(menu.querySelector('details').open,false);
    summary.click();
    menu.dispatchEvent(new win.Event('close'));
    assert.equal(menu.dataset.lvMenuLevel,'0');
  } finally {dom.window.close();}
});
test('desktop disclosure links remain usable without mobile drill-down',()=>{
  const {dom,doc,media}=fixture(menuHTML);
  try {
    media.matches=false;
    const menu=doc.querySelector('dialog');enhanceMobileMenu(menu,media);
    const summary=menu.querySelector('summary');summary.click();
    assert.equal(menu.dataset.lvMenuEnhanced,'false');
    assert.equal(menu.querySelector('details').open,true);
    assert.equal(menu.querySelector('.lv-menu-child-trigger').hidden,true);
    assert.equal(menu.querySelector('a[href="/collections/serum"]').getAttribute('href'),'/collections/serum');
  }finally{dom.window.close();}
});
test('mobile bag uses the confirmed absolute cart quantity, not optimistic deltas',async()=>{
  const {dom,doc,win}=fixture('<nav class="lv-mobile-bar"><a href="/bn/cart" data-lv-cart-label="Bag"><span data-lv-cart-count hidden>0</span></a></nav>');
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
  const css=await readFile(new URL('../assets/lavishta-premium.css',import.meta.url),'utf8');
  assert.match(shell,/data-lv-cart-count/);assert.match(shell,/cart\.item_count/);
  assert.match(shell,/data-lv-menu-back/);assert.match(shell,/routes\.cart_url/);
  assert.match(card,/media="\(hover: hover\) and \(pointer: fine\)"/);
  assert.match(css,/data-lv-keyboard-open/);assert.match(css,/prefers-reduced-motion:reduce/);
});
