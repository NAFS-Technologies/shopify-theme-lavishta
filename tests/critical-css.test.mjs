import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Liquid } from 'liquidjs';
import { buildCommonStyles, nativeInteractionsBundle, styleGroups } from '../scripts/build-style-bundle.mjs';
import { optimizeStylesheet } from '../scripts/route-styles.mjs';
import { planSharedStyles, stylesForRoute } from '../scripts/shared-styles.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const readAsset = name => read('assets/' + name);

test('catalog head styles leave out the route-locked run on other pages', () => {
  const plan = planSharedStyles(buildCommonStyles(readAsset)).chunks;
  const storefrontCss = (route, designMode) => {
    const assets = stylesForRoute(plan, route, designMode);
    return plan.filter(({asset}) => assets.includes(asset)).map(({css}) => css).join('');
  };
  for (const route of ['collection', 'search']) {
    const css = storefrontCss(route);
    assert.match(css, /\.lv-page-catalog-results \.facets-controls-wrapper\{/);
    assert.match(css, /#filters-drawer \.facets-drawer__filters\{/);
    assert.match(css, /\.lv-page-search-head\{max-width:/);
    assert.ok(css.indexOf('.lv-page-search-head{max-width:') < css.indexOf('.lv-page-search-result{'));
  }
  for (const route of ['index', 'product', 'cart', 'page', 'blog', 'article', 'list-collections', 'policy', '404']) {
    const css = storefrontCss(route);
    assert.doesNotMatch(css, /\.lv-page-catalog-results \.facets-controls-wrapper\{/);
    assert.doesNotMatch(css, /#filters-drawer \.facets-drawer__filters\{/);
    assert.doesNotMatch(css, /\.lv-page-search-head\{max-width:/);
    assert.match(css, /\.lv-page-search-result \.resource-card__title\{/);
  }
  for (const css of [storefrontCss('index', true), storefrontCss('other')]) {
    assert.match(css, /\.lv-page-catalog-results \.facets-controls-wrapper\{/);
    assert.match(css, /#filters-drawer \.facets-drawer__filters\{/);
    assert.match(css, /\.lv-page-search-head\{max-width:/);
    assert.match(css, /\.lv-page-pdp-grid/);
  }
});

test('native navigation keeps search, carousels and mixed selectors in cascade order', () => {
  const sources = styleGroups['lavishta-interactions.bundle.css'];
  const options = { nativeNavigation: true };
  const custom = buildCommonStyles(readAsset, sources);
  const native = buildCommonStyles(readAsset, sources, options);
  assert.ok(Buffer.byteLength(native) < Buffer.byteLength(custom));
  assert.match(custom, /#header-component\[data-lv-navigation\]\[data-menu-style='drawer'\] \.lv-desktop-navigation\{/);
  assert.doesNotMatch(native, /#header-component\[data-lv-navigation\]\[data-menu-style='drawer'\] \.lv-desktop-navigation\{/);
  assert.ok(native.indexOf('.dialog-modal.lv-search-panel{') < native.indexOf('.section--page-width > .resource-list.resource-list__carousel{'));
  const shared = `.any[data-example="#header-component[data-lv-navigation]"] { color: pink; }
    body:not(#header-component[data-lv-navigation]) { color: red; }
    #header-component[data-lv-navigation], .native-menu { display: block; }`;
  assert.equal(optimizeStylesheet(shared, null, options), optimizeStylesheet(shared));
});

test('route styles load exactly one interaction bundle and keep native menu styles', () => {
  const engine = new Liquid();
  engine.registerFilter('asset_url', name => name);
  engine.registerFilter('stylesheet_tag', name => name + '\n');
  const snippet = read('snippets/lv-route-styles.liquid').replace(/{% doc %}[\s\S]*?{% enddoc %}/g, '');
  const stylesheetLinks = (lv_custom_navigation, design_mode) => engine.parseAndRenderSync(snippet, {
    settings: { lv_custom_navigation }, request: { page_type: 'index', design_mode }
  }).trim().split(/\s+/);
  for (const config of [[true, false], [true, true], [false, true]]) {
    const links = stylesheetLinks(...config);
    assert.ok(links.includes('lavishta-interactions.bundle.css'));
    assert.ok(!links.includes(nativeInteractionsBundle));
  }
  const links = stylesheetLinks(false, false);
  assert.ok(!links.includes('lavishta-interactions.bundle.css'));
  assert.ok(links.includes(nativeInteractionsBundle));
  assert.ok(links.includes('lavishta-native-menu.css'));
});
