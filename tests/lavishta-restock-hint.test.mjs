import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Liquid } from 'liquidjs';

const layout = readFileSync(new URL('../layout/theme.liquid', import.meta.url), 'utf8');
const head = layout.match(/<head>([\s\S]*?)<\/head>/)[1];
const liquid = new Liquid();
liquid.registerTag('render', { render: () => '' });
liquid.registerTag('style', { render: () => '' });
liquid.registerTag('endstyle', { render: () => '' });

const appHeader = '<script data-jme-widget="back-in-stock"></script>';
const renderHead = (page_type, product) => liquid.parseAndRenderSync(head, {
  request: { page_type, design_mode: false },
  product,
  settings: {},
  content_for_header: appHeader,
});

test('product head resolves Judge.me DNS without opening a connection and keeps restock fallback', () => {
  for (const available of [true, false]) {
    const html = renderHead('product', {
      'gift_card?': false,
      selected_or_first_available_variant: { available },
    });
    assert.match(html, /<link rel="dns-prefetch" href="https:\/\/api\.emails\.judge\.me">/);
    assert.doesNotMatch(html, /<link[^>]*rel="preconnect"[^>]*api\.emails\.judge\.me/);
    assert.match(html, /<noscript><style>[\s\S]*data-lv-restock-shell[\s\S]*data-lv-restock-state='sold-out'[\s\S]*<\/style><\/noscript>/);
    assert.ok(html.includes(appHeader));
  }
});

test('the theme omits the restock hint and fallback on gift cards and other pages', () => {
  for (const html of [renderHead('product', { 'gift_card?': true }), renderHead('collection')]) {
    assert.doesNotMatch(html, /api\.emails\.judge\.me|data-lv-restock-state/);
    assert.ok(html.includes(appHeader));
  }
});
