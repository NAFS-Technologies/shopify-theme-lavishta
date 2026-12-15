import { createSavedLists, LIST_LIMITS, STORAGE_PREFIX, validHandle } from './lavishta-commerce-model.js';
import { lockScroll, unlockScroll } from '@theme/utilities';
import { getIntersectionRoot, scrollContainerMediaQuery } from '@theme/scroll-container';
import { createFragmentCache } from './lavishta-fragment-cache.js';
import { hasComparisonDifference } from './lavishta-premium-model.js';

const config = document.querySelector('[data-lv-commerce-config]')?.dataset || {};
const copy = (en, bn) => config.locale === 'bn' ? bn : en;
const compareNumber = new Intl.NumberFormat(copy('en', 'bn-u-nu-beng'));
const comparisonFields = new Map([['Brand','ব্র্যান্ড'],['Price','মূল্য'],['Category','ক্যাটাগরি'],['Skin types','ত্বকের ধরন'],['Concerns','ত্বকের সমস্যা'],['Key ingredients','প্রধান উপাদান'],['Texture','টেক্সচার'],['Size','পরিমাণ'],['Availability','স্টক']]);
const root = `${config.root || window.Shopify?.routes?.root || '/'}`.replace(/\/?$/, '/');
let storage;
try { storage = window.localStorage; } catch { /* Private browsing can disable storage. */ }
const saved = createSavedLists(storage);
const cardCache = createFragmentCache({ aliases: fragment => [fragment.dataset.handle] });
const compareCache = createFragmentCache({ aliases: fragment => [fragment.dataset.handle], maxEntries: 16 });
const previousFocus = new WeakMap();
const quickViewSearch = new WeakMap();
let noticeTimer;
let noticeSource;
let suggestionsTimer;
let suggestionsController;
let cloneSequence = 0;
let quickController;
let quickRevision = 0;
const enabled = (kind) => config[kind] !== 'false';

function announce(message, { cart = false, kind, source } = {}) {
  const notice = document.querySelector('[data-lv-notice]');
  if (!notice) return;
  const status = notice.querySelector('[role="status"]') || notice;
  const viewCart = notice.querySelector('[data-lv-notice-cart]');
  clearTimeout(noticeTimer);
  status.textContent = message;
  if (viewCart) viewCart.hidden = !cart;
  const action = notice.querySelector('[data-lv-notice-action]');
  noticeSource = source;
  if (action) {
    action.hidden = !kind;
    if (kind) {
      action.dataset.lvOpen = kind;
      action.setAttribute('aria-controls', `lv-${kind}-dialog`);
      action.textContent = kind === 'wishlist'
        ? copy('View wishlist', 'পছন্দের তালিকা দেখুন')
        : copy('View compare list', 'তুলনার তালিকা দেখুন');
    }
  }
  notice.dataset.visible = 'true';

  const hideAfterDelay = () => {
    noticeTimer = setTimeout(() => {
      if (!notice.matches(':hover, :focus-within')) delete notice.dataset.visible;
      else hideAfterDelay();
    }, 6000);
  };
  hideAfterDelay();
}

document.addEventListener('lv:cart-notice', ({ detail }) => {
  const message = detail.unconfirmed
    ? copy('Check your cart before trying again.', 'আবার চেষ্টা করার আগে কার্ট দেখুন।')
    : detail.message || config.copyAdded || 'Added to cart.';
  announce(message, { cart: detail.cart });
});

function refreshControls(scope = document) {
  for (const [kind, attribute] of [['wishlist', 'data-lv-save'], ['compare', 'data-lv-compare']]) {
    const handles = saved.read(kind);
    const activeHandles = new Set(handles);
    const controls = [...scope.querySelectorAll(`[${attribute}]`)];
    if (scope.matches?.(`[${attribute}]`)) controls.unshift(scope);
    controls.forEach((button) => {
      const active = activeHandles.has(button.getAttribute(attribute));
      if (button.getAttribute('aria-pressed') !== String(active)) button.setAttribute('aria-pressed', String(active));
      if (button.classList.contains('is-saved') !== active) button.classList.toggle('is-saved', active);
      if (!button.dataset.lvOriginalLabel) button.dataset.lvOriginalLabel = button.getAttribute('aria-label') || '';
      const original = button.dataset.lvOriginalLabel;
      if (kind === 'wishlist' && button.dataset.lvRemoveLabel) {
        const label = active ? button.dataset.lvRemoveLabel : original;
        if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
      } else if (kind === 'wishlist' && original.startsWith('Save ')) {
        const label = active ? original.replace(/^Save /, 'Remove ').replace(/ to wishlist$/, ' from wishlist') : original;
        if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
      }
    });
    document.querySelectorAll(`[data-lv-count="${kind}"]`).forEach((counter) => {
      const count = counter.dataset.lvCountFormat === 'parentheses'
        ? ` (${compareNumber.format(handles.length)})`
        : String(handles.length);
      if (counter.textContent !== count) counter.textContent = count;
      if (counter.hidden !== (handles.length === 0)) counter.hidden = handles.length === 0;
    });
    if (kind === 'compare') {
      const dock = document.querySelector('[data-lv-compare-dock]');
      if (dock) dock.hidden = !enabled(kind) || handles.length === 0;
    }
  }
}

function refreshLists(kind) {
  refreshControls();
  document.querySelectorAll('lv-saved-products').forEach((element) => {
    if ((!kind || element.dataset.mode === kind) && !element.closest('dialog:not([open])')) element.requestRender();
  });
  if (!kind || kind === 'compare') refreshComparePreviews();
}

let previewLoad;
function refreshComparePreviews() {
  const previews = document.querySelectorAll('lv-compare-preview');
  if (!previews.length) return;
  if (customElements.get('lv-compare-preview')) {
    previews.forEach(preview => preview.render());
    return;
  }
  if (!document.body.hasAttribute('data-lv-comparing')) return;
  previewLoad ||= import(config.comparePreviewModule || './lavishta-compare-preview.js').then(async ({ registerComparePreview }) => {
    if (config.comparePreviewStyle && !document.querySelector('[data-lv-compare-style]')) {
      await new Promise(resolve => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = config.comparePreviewStyle;
        link.dataset.lvCompareStyle = '';
        link.addEventListener('load', resolve, { once: true });
        link.addEventListener('error', resolve, { once: true });
        document.head.append(link);
      });
    }
    registerComparePreview({ compareCache, compareNumber, copy, element, enabled, fetchProduct, mapLimited, refreshLists, rememberRemovalFocus, root, saved });
  }).catch(error => { previewLoad = undefined; console.warn('[Lavishta] Compare preview initialization failed', error); });
}

async function fetchProduct(handle, signal, purpose = 'card') {
  const fresh = purpose === 'quick';
  const cache = purpose === 'compare' ? compareCache : cardCache;
  if (!validHandle(handle)) throw new Error(copy("This product is no longer available.","পণ্যটি আর পাওয়া যাচ্ছে না।"));
  const fragment = await cache.read(handle, async requestSignal => {
    const url = new URL(`${root}products/${encodeURIComponent(handle)}`, location.origin);
    url.searchParams.set('section_id', 'lv-product-' + purpose + '-fragment');
    const response = await fetch(url, { signal: requestSignal, ...(fresh ? { cache: 'no-store' } : {}), credentials: 'same-origin', headers: { Accept: 'text/html' } });
    if (!response.ok) throw new Error(response.status === 404 ? copy("This product is no longer available.","পণ্যটি আর পাওয়া যাচ্ছে না।") : copy("Could not load this product.","পণ্যটি লোড করা যায়নি।"));
    if (response.url && new URL(response.url).origin !== location.origin) throw new Error(copy("This product is not available in this storefront.","এই স্টোরে পণ্যটি পাওয়া যাচ্ছে না।"));
    const html = new DOMParser().parseFromString(await response.text(), 'text/html');
    const fragment = html.querySelector('[data-lv-product-fragment]');
    if (!fragment || !validHandle(fragment.dataset.handle)) throw new Error(copy("This product is no longer available.","পণ্যটি আর পাওয়া যাচ্ছে না।"));
    return fragment;
  }, { signal, fresh });
  // Shopify can redirect translated or renamed handles. Its rendered product is canonical.
  reconcileCanonicalHandle(handle, fragment.dataset.handle);
  return fragment;
}

function reconcileCanonicalHandle(previous, canonical) {
  if (previous === canonical) return;
  for (const kind of Object.keys(LIST_LIMITS)) {
    const handles = saved.read(kind);
    if (handles.includes(previous)) saved.write(kind, handles.map((handle) => handle === previous ? canonical : handle));
  }
}

async function mapLimited(items, worker, limit = 4, signal) {
  const results = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length && !signal?.aborted) {
      const index = cursor++;
      try { results[index] = { value: await worker(items[index]) }; }
      catch (error) { results[index] = { error }; }
    }
  }));
  return results;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function rememberRemovalFocus(content, attribute) {
  const active = document.activeElement;
  const handle = active?.getAttribute(attribute);
  if (!handle || !content.contains(active)) return;
  const selector = `[${attribute}]`;
  const index = [...content.querySelectorAll(selector)].indexOf(active);
  return (fallback) => {
    const controls = [...content.querySelectorAll(selector)];
    const same = controls.find((control) => control.getAttribute(attribute) === handle);
    const destination = same ?? controls[Math.min(index, controls.length - 1)] ?? fallback;
    if (destination?.closest('.lv-comparison-scroll')) {
      destination.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }
    destination?.focus();
  };
}

/** Section HTML can appear in the page and a saved-products dialog simultaneously. */
function uniqueClone(node) {
  const clone = node.cloneNode(true);
  const prefix = `lv-saved-${++cloneSequence}-`;
  const ids = new Map();
  clone.querySelectorAll('[id]').forEach((child) => {
    const original = child.id;
    child.id = prefix + original;
    ids.set(original, child.id);
  });
  clone.querySelectorAll('[for], [aria-labelledby], [aria-describedby], [aria-controls], [form]').forEach((child) => {
    for (const attribute of ['for', 'aria-labelledby', 'aria-describedby', 'aria-controls', 'form']) {
      if (!child.hasAttribute(attribute)) continue;
      child.setAttribute(attribute, child.getAttribute(attribute).split(/\s+/).map((id) => ids.get(id) || id).join(' '));
    }
  });
  return clone;
}

class SavedProducts extends HTMLElement {
  controller;
  revision = 0;

  connectedCallback() {
    if (!this.closest('dialog:not([open])')) this.requestRender();
  }

  disconnectedCallback() {
    this.controller?.abort();
    this.stopObserving();
  }

  stopObserving() {
    this.visibilityObserver?.disconnect();
    this.visibilityObserver = null;
    scrollContainerMediaQuery.removeEventListener('change', this.rebindObserver);
  }

  rebindObserver = () => {
    this.stopObserving();
    this.requestRender();
  };

  handlesFor(mode) {
    if (!enabled(mode)) return [];
    const limit = mode === 'wishlist' ? LIST_LIMITS.wishlist : Math.min(Number(this.dataset.limit) || LIST_LIMITS[mode], LIST_LIMITS[mode]);
    return saved.read(mode).filter((handle) => mode !== 'recent' || handle !== config.product).slice(0, limit);
  }

  reserveProducts(content, count) {
    if (!content || content.firstElementChild) return;
    if (content.classList.contains('lv-saved-grid')) {
      const placeholder = element('div', 'lv-card lv-retail-card lv-saved-placeholder');
      placeholder.dataset.lvCardLayout = config.cardLayout || 'standard';
      placeholder.setAttribute('aria-hidden', 'true');
      placeholder.append(element('div', 'lv-card__media'), element('div', 'lv-card__details'));
      content.append(...Array.from({ length: count }, () => placeholder.cloneNode(true)));
    } else if (content.classList.contains('lv-comparison-scroll')) {
      const placeholder = element('div', 'lv-comparison-placeholder');
      placeholder.setAttribute('aria-hidden', 'true');
      placeholder.classList.toggle('lv-comparison-placeholder--with-tools', count > 1 && config.compareDifferences !== 'false');
      placeholder.classList.toggle('lv-comparison-placeholder--single', count === 1 && Boolean(this.querySelector('[data-lv-compare-single]')));
      content.append(placeholder);
    }
  }

  requestRender() {
    if (!this.hasAttribute('data-lv-defer-recent') || this.hasLoaded || !('IntersectionObserver' in window)) return this.render();
    const handles = this.handlesFor('recent');
    const section = this.closest('[data-lv-saved-section]');
    if (!handles.length) return this.render();
    if (section && this.hasAttribute('data-hide-empty')) section.hidden = false;
    if (this.visibilityObserver) return;
    this.reserveProducts(this.querySelector('[data-lv-list-content]'), handles.length);
    const observer = new window.IntersectionObserver(entries => {
      if (this.visibilityObserver === observer && entries.some(entry => entry.isIntersecting)) this.render();
    }, { root: getIntersectionRoot(), rootMargin: '500px 0px' });
    this.visibilityObserver = observer;
    observer.observe(section || this);
    scrollContainerMediaQuery.addEventListener('change', this.rebindObserver);
  }

  async render() {
    this.stopObserving();
    this.hasLoaded = true;
    const revision = ++this.revision;
    this.controller?.abort();
    this.controller = new AbortController();
    const mode = this.dataset.mode || 'wishlist';
    const handles = this.handlesFor(mode);
    const status = this.querySelector('[data-lv-list-status]');
    const content = this.querySelector('[data-lv-list-content]');
    const empty = this.querySelector('[data-lv-list-empty]');
    if (!content || !status || !empty) return;
    const single = this.querySelector('[data-lv-compare-single]');
    if (single) single.hidden = handles.length !== 1;
    const removalAttribute = mode === 'compare' ? 'data-lv-compare' : 'data-lv-save';
    const section = this.closest('[data-lv-saved-section]');
    if (section && this.hasAttribute('data-hide-empty')) section.hidden = handles.length === 0;
    this.hidden = !enabled(mode) && !this.hasAttribute('data-lv-show-unavailable');
    if (!handles.length) {
      const restoreFocus = rememberRemovalFocus(content, removalAttribute);
      content.replaceChildren();
      status.textContent = '';
      status.classList.remove('visually-hidden');
      empty.hidden = false;
      content.removeAttribute('aria-busy');
      restoreFocus?.(empty.querySelector('a[href]'));
      return;
    }
    empty.hidden = true;
    this.reserveProducts(content, handles.length);
    content.setAttribute('aria-busy', 'true');
    // Keep updates to the live region from shifting the cards already on screen.
    status.classList.toggle('visually-hidden', content.matches('.lv-saved-grid, .lv-comparison-scroll'));
    status.textContent = (config.copyLoadingProducts || 'Loading your products…');
    const signal = this.controller.signal;
    const purpose = mode === 'compare' || this.hasAttribute('data-lv-menu-recent') ? 'compare' : 'card';
    const results = await mapLimited(handles, (handle) => fetchProduct(handle, signal, purpose), 4, signal);
    if (revision !== this.revision || !this.isConnected) return;
    const restoreFocus = rememberRemovalFocus(content, removalAttribute);
    const comparisonOffset = mode === 'compare' ? content.scrollLeft : 0;
    content.replaceChildren();
    const loaded = [...new Map(results.flatMap((result) => result.value ? [[result.value.dataset.handle, result.value]] : [])).values()];
    if (mode === 'compare' && loaded.length) {
      if (single && handles.length === 1) {
        const details = loaded[0].querySelector('template[data-lv-comparison]')?.content;
        const heading = details?.querySelector('[data-lv-product-heading]');
        if (heading) {
          const card = heading.cloneNode(true);
          card.classList.add('lv-comparison-single');
          const price = details.querySelector('[data-lv-field="Price"]');
          if (price) card.querySelector('a')?.append(element('span', '', price.textContent));
          content.append(card);
        }
      } else {
        content.append(this.comparison(loaded));
      }
    }
    if (mode !== 'compare') {
      const renderedHandles = new Set();
      results.forEach((result, index) => {
        if (result.value) {
          const canonical = result.value.dataset.handle;
          if (renderedHandles.has(canonical) || (mode === 'recent' && canonical === config.product)) return;
          renderedHandles.add(canonical);
          if (mode === 'recent' && this.hasAttribute('data-lv-menu-recent')) {
            // Menu previews are links only: never nest a quick-add or cart action in the drawer.
            const link = result.value.querySelector('template[data-lv-comparison]')?.content.querySelector('[data-lv-product-heading] > a');
            if (link) content.append(uniqueClone(link));
          } else {
            const card = result.value.querySelector('[data-lv-product-card]');
            if (card) content.append(...uniqueClone(card).childNodes);
          }
        } else if (result.error?.name !== 'AbortError') {
          content.append(this.failure(handles[index], mode, result.error.message));
        }
      });
    } else {
      results.forEach((result, index) => {
        if (result.error && result.error.name !== 'AbortError') content.append(this.failure(handles[index], mode, result.error.message));
      });
    }
    const failures = results.some((result) => result.error);
    if (!content.children.length && !failures) {
      empty.hidden = false;
      if (section && this.hasAttribute('data-hide-empty')) section.hidden = true;
    }
    if (comparisonOffset) content.scrollLeft = comparisonOffset;
    status.textContent = failures ? copy("Some products could not be loaded. Your saved list is still here.","কিছু পণ্য লোড করা যায়নি। আপনার সংরক্ষিত তালিকা রয়েছে।") : '';
    status.classList.remove('visually-hidden');
    if (failures) {
      const retry = element('button', 'lv-text-button', copy("Try again","আবার চেষ্টা করুন"));
      retry.type = 'button';
      retry.addEventListener('click', () => this.render(), { once: true });
      status.append(' ', retry);
    }
    content.removeAttribute('aria-busy');
    refreshControls(this);
    restoreFocus?.(empty.querySelector('a[href]'));
  }

  failure(handle, mode, message) {
    const card = element('div', 'lv-saved-unavailable');
    card.append(element('p', '', handle.replace(/-/g, ' ')), element('p', 'lv-list-note', message));
    if (mode === 'wishlist' || mode === 'compare') {
      const remove = element('button', 'lv-text-button', copy("Remove from list","তালিকা থেকে সরান"));
      remove.type = 'button';
      remove.setAttribute(mode === 'wishlist' ? 'data-lv-save' : 'data-lv-compare', handle);
      remove.setAttribute('aria-pressed', 'true');
      card.append(remove);
    }
    return card;
  }

  comparison(products) {
    const table = element('table', 'lv-comparison-table');
    table.append(element('caption', 'visually-hidden', copy('Compare selected beauty products','নির্বাচিত বিউটি পণ্যের তুলনা')));
    const data = products.map((product) => product.querySelector('template[data-lv-comparison]')?.content);
    const head = document.createElement('thead');
    const headerRow = document.createElement('tr');
    const label = element('th', '', copy('Product','পণ্য'));
    label.scope = 'col';
    headerRow.append(label);
    data.forEach((product) => {
      const cell = document.createElement('th');
      cell.scope = 'col';
      const heading = product?.querySelector('[data-lv-product-heading]');
      if (heading) cell.append(heading.cloneNode(true));
      headerRow.append(cell);
    });
    head.append(headerRow);
    table.append(head);
    const body = document.createElement('tbody');
    for (const [field, translated] of comparisonFields) {
      const row = document.createElement('tr');
      const name = element('th', '', copy(field, translated));
      name.scope = 'row';
      row.append(name);
      const values = data.map(product => product?.querySelector(`[data-lv-field="${field}"]`)?.textContent || copy('Not specified','উল্লেখ নেই'));
      values.forEach(value => row.append(element('td', '', value)));
      if (!hasComparisonDifference(values)) row.dataset.lvSame = 'true';
      body.append(row);
    }
    table.append(body);
    if (products.length < 2 || config.compareDifferences === 'false') return table;
    const wrapper = element('div','lv-comparison-wrap');
    const controls = element('div','lv-comparison-tools');
    const toggle = element('button','lv-comparison-toggle',copy('Differences only','শুধু পার্থক্য'));
    toggle.type = 'button';
    const note = element('p','lv-comparison-note',copy('No differences in the displayed fields.','প্রদর্শিত তথ্যের মধ্যে কোনো পার্থক্য নেই।'));
    note.setAttribute('role','status');
    const refresh = () => {
      toggle.setAttribute('aria-pressed', String(Boolean(this.differencesOnly)));
      const same = [...body.querySelectorAll('[data-lv-same]')];
      same.forEach(row => row.hidden = Boolean(this.differencesOnly));
      note.hidden = !this.differencesOnly || same.length !== body.children.length;
    };
    toggle.addEventListener('click', () => { this.differencesOnly = !this.differencesOnly; refresh(); });
    controls.append(toggle,note);
    wrapper.append(controls,table);
    refresh();
    return wrapper;
  }
}


function closeCommerceDialogs() {
  document.querySelectorAll('dialog.lv-commerce-dialog[open]').forEach((dialog) => {
    quickViewSearch.delete(dialog);
    dialog.close();
  });
}

/** One mutation only. A failed response is never retried automatically. */
async function addItems(items, source) {
  const confirm = () => {
    closeCommerceDialogs();
    announce(config.copyAdded || 'Added to cart.', { cart: true });
  };

  if (window.Shopify?.actions?.updateCart) {
    const result = await window.Shopify.actions.updateCart({
      lines: items.map((item) => ({
        merchandiseId: String(item.id), quantity: item.quantity,
        ...(item.properties ? { attributes: Object.entries(item.properties).map(([key, value]) => ({ key, value: String(value) })) } : {}),
        ...(item.selling_plan ? { sellingPlanId: String(item.selling_plan) } : {}),
      })),
    }, { event: { context: 'product', detail: { source: 'lavishta-commerce' } } });
    if (result.userErrors?.length) throw new Error(result.userErrors.map((error) => error.message).join(' '));
    confirm();
  } else {
    // Use the same standard events and section response contract as Horizon's product form.
    const { CartLinesUpdateEvent, CartErrorEvent } = await import('@shopify/events');
    const deferred = CartLinesUpdateEvent.createPromise();
    deferred.promise.catch(() => {});
    const sectionIds = [...new Set([...document.querySelectorAll('cart-items-component[data-section-id]')].map((node) => node.dataset.sectionId))].slice(0, 5);
    source.dispatchEvent(new CartLinesUpdateEvent({
      action: 'add', context: 'product', lines: items.map((item) => ({ merchandiseId: String(item.id), quantity: item.quantity })), promise: deferred.promise,
    }));
    let result;
    try {
      const response = await fetch(config.add || `${root}cart/add.js`, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ items, sections: sectionIds, sections_url: location.pathname }),
      });
      result = await response.json();
      if (!response.ok || result.status) throw new Error(result.description || result.message || copy("This item could not be added to your bag.","পণ্যটি ব্যাগে যোগ করা যায়নি।"));
    } catch (error) {
      deferred.reject(error);
      source.dispatchEvent(new CartErrorEvent({ error: error.message || copy("Could not update your bag.","ব্যাগ আপডেট করা যায়নি।"), code: 'INVALID' }));
      throw error;
    }

    confirm();
    const cart = await fetch(`${root}cart.js`, { credentials: 'same-origin', cache: 'no-store' })
      .then((response) => response.ok ? response.json() : null)
      .catch(() => null);

    deferred.resolve({
      cart: cart ? CartLinesUpdateEvent.createCartFromAjaxResponse(cart) : null,
      detail: { items: cart?.items, sections: result.sections, source: 'lavishta-commerce', didError: false, cartFeedbackShown: true },
    });
  }
}

// Restore only eligible, server-confirmed removals. No timer or automatic
// retry of an uncertain add. Prices and discounts are recalculated by Shopify.
let activeUndo;
function clearUndo() { activeUndo?.remove(); activeUndo=undefined; }
document.addEventListener('shopify:cart:lines-update',()=>clearUndo());
document.addEventListener('lv:cart-removed',event=>{
  const {id,quantity,sectionId}=event.detail||{};
  if (!/^\d+$/.test(String(id)) || !Number.isSafeInteger(quantity) || quantity<1) return;
  clearUndo();
  const currentHost=()=>[...document.querySelectorAll('cart-items-component')].find(node=>node.dataset.sectionId===sectionId && node.getClientRects().length);
  const host=currentHost();
  if (!host) return;
  const box=element('div','lv-cart-undo');
  const status=element('p','',copy('Item removed from your bag.','পণ্যটি ব্যাগ থেকে সরানো হয়েছে।'));
  status.setAttribute('role','status');
  const undo=element('button','lv-text-button',copy('Undo','ফিরিয়ে আনুন'));undo.type='button';
  const dismiss=element('button','lv-text-button',copy('Dismiss','বন্ধ করুন'));dismiss.type='button';
  dismiss.addEventListener('click',clearUndo);
  undo.addEventListener('click',async()=>{
    if (undo.disabled) return;
    undo.disabled=true;
    try { await addItems([{id:String(id),quantity}],host); clearUndo(); }
    catch (error) {
      clearUndo();
      const message=element('div','lv-cart-undo');
      const note=element('p','',copy('Could not restore this item. Review your bag before trying again.','পণ্যটি ফিরিয়ে আনা যায়নি। আবার চেষ্টা করার আগে ব্যাগটি দেখুন।'));
      note.setAttribute('role','alert');
      const link=element('a','lv-text-link',copy('Refresh bag','ব্যাগ রিফ্রেশ করুন'));link.href=config.cart||root+'cart';
      message.append(note,link);
      const current=currentHost();
      if(current){(current.querySelector('.cart-items__wrapper')||current).prepend(message);activeUndo=message;}
      else announce(note.textContent);
    }
  });
  box.append(status,undo,dismiss);(host.querySelector('.cart-items__wrapper')||host).prepend(box);activeUndo=box;
});

async function openQuickView(trigger, dialog) {
  const revision = ++quickRevision;
  quickController?.abort();
  quickController = new AbortController();
  const returnFocus = trigger.dataset.lvQuickReturn && document.getElementById(trigger.dataset.lvQuickReturn);
  previousFocus.set(dialog, returnFocus || trigger);
  const search = !returnFocus && trigger.closest('[data-search-inline]');
  if (search) quickViewSearch.set(dialog, search);
  else quickViewSearch.delete(dialog);
  const status = dialog.querySelector('[data-lv-quick-status]');
  const body = dialog.querySelector('[data-lv-quick-body]');
  body.replaceChildren();
  status.textContent = (config.copyLoadPreview || 'Loading product…');
  if (!dialog.open) {
    try { dialog.showModal(); lockScroll(dialog); }
    catch { unlockScroll(dialog); location.assign(trigger.href); return; }
  }
  search?.closeInline?.();
  dialog.querySelector('[data-lv-close]')?.focus();
  try {
    // Quick view must not reuse stale inventory/pricing from saved lists.
    const handle = trigger.dataset.lvQuickView;
    const fragment = await fetchProduct(handle, quickController.signal, 'quick');
    if (revision !== quickRevision || !dialog.open) return;
    const content = fragment.querySelector('template[data-lv-quick-content]');
    if (!content) throw new Error(copy("Preview unavailable.","প্রিভিউ পাওয়া যাচ্ছে না।"));
    const quickOptions = content.content.querySelector('lv-quick-options');
    if (quickOptions instanceof HTMLElement) {
      await import(quickOptions.dataset.module || './lavishta-quick-options.js').then(module => module.prepareQuickOptions(quickOptions.dataset.stylesheet)).catch(() => {});
      if (revision !== quickRevision || !dialog.open) return;
    }
    body.replaceChildren(uniqueClone(content.content));
    status.textContent = '';
    body.scrollTop = 0;
    syncQuickVariant(body, true);
  } catch (error) {
    if (error.name === 'AbortError' || revision !== quickRevision || !dialog.open) return;
    status.textContent = (config.copyFailedPreview || 'Could not load product preview.');
    const link = element('a', 'lv-text-link', (config.copyOpenProduct || 'Open product page'));
    link.href = trigger.href;
    body.replaceChildren(link);
  }
}

function syncQuickVariant(scope, initial = false) {
  const select = scope.querySelector('[data-lv-quick-variant]');
  const option = select?.selectedOptions[0];
  const quantity = scope.querySelector('input[name="quantity"]');
  if (!option || !quantity) return;
  quantity.min = option.dataset.min || '1';
  quantity.step = option.dataset.step || '1';
  if (option.dataset.max) quantity.max = option.dataset.max;
  else quantity.removeAttribute('max');
  if (initial || !quantity.value || !quantity.validity.valid) quantity.value = quantity.min;
  const picker = quantity.closest('quantity-selector-component');
  if (picker) {
    picker.dataset.variantId = option.value;
    quantity.dataset.cartQuantity = option.dataset.cartQuantity || '0';
    picker.updateButtonStates?.();
  }
  if (!initial) {
    const error = scope.querySelector('[data-lv-form-error]');
    if (error) error.hidden = true;
  }
  const price = scope.querySelector('[data-lv-quick-price]');
  if (price) price.textContent = option.dataset.price;
  const original = scope.querySelector('[data-lv-quick-original]');
  if (original) { original.hidden = !option.dataset.comparePrice; original.querySelector('s').textContent = option.dataset.comparePrice || ''; }
  const detail = scope.querySelector('[data-lv-quick-detail]');
  if (detail) { const url = new URL(detail.href,location.origin); url.searchParams.set('variant',option.value); detail.href = url.pathname + url.search; }
  const image = scope.querySelector('.lv-quick-image');
  if (image && option.dataset.image) {
    // The server already selected the correct responsive image on first open.
    // Updating its src at that point would initiate an unnecessary second request.
    if (!initial && image.getAttribute('src') !== option.dataset.image) {
      if (option.dataset.imageSrcset) image.srcset = option.dataset.imageSrcset;
      else image.removeAttribute('srcset');
      if (option.dataset.imageWidth && option.dataset.imageHeight) {
        image.width = Number(option.dataset.imageWidth);
        image.height = Number(option.dataset.imageHeight);
      }
      image.src = option.dataset.image;
    }
    image.alt = option.dataset.imageAlt || '';
  }
  scope.querySelectorAll('[data-lv-quick-choice]').forEach((choice) => choice.setAttribute('aria-pressed', String(choice.dataset.lvQuickChoice === option.value)));
  const button = scope.querySelector('[type="submit"]');
  if (button) button.disabled = option.disabled;
}

document.addEventListener('keydown', (event) => {
  const region = event.target;
  if (!(region instanceof HTMLElement) || region !== document.activeElement ||
    !region.matches('.lv-comparison-scroll[tabindex="0"]') || region.scrollWidth <= region.clientWidth ||
    event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

  const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
  if (!direction) return;
  const previous = region.scrollLeft;
  region.scrollBy({ left: direction * Math.min(96, region.clientWidth / 2), behavior: 'instant' });
  if (region.scrollLeft !== previous) event.preventDefault();
});

document.addEventListener('change', (event) => {
  if (event.target instanceof Element && event.target.matches('[data-lv-quick-variant]')) {
    const dialog = event.target.closest('#lv-quick-view-dialog');
    if (dialog) syncQuickVariant(dialog);
  }
});

// Capture before Horizon card navigation and product view-transition listeners.
document.addEventListener('click', (event) => {
  const trigger = event.target instanceof Element ? event.target.closest('[data-lv-quick-view]') : null;
  const dialog = document.getElementById('lv-quick-view-dialog');
  if (!trigger || !dialog || typeof dialog.showModal !== 'function' || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  event.stopPropagation();
  openQuickView(trigger, dialog);
}, true);

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const choice = target?.closest('[data-lv-quick-choice]');
  if (choice && !choice.disabled) {
    const select = choice.closest('#lv-quick-view-dialog')?.querySelector('[data-lv-quick-variant]');
    if (select && [...select.options].some(option => option.value === choice.dataset.lvQuickChoice && !option.disabled)) {
      select.value = choice.dataset.lvQuickChoice;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return;
  }
  const saveButton = target?.closest('[data-lv-save], [data-lv-compare]');
  if (saveButton) {
    event.preventDefault();
    event.stopPropagation();
    const kind = saveButton.hasAttribute('data-lv-save') ? 'wishlist' : 'compare';
    if (!enabled(kind)) return;
    const handle = saveButton.getAttribute(kind === 'wishlist' ? 'data-lv-save' : 'data-lv-compare');
    const result = saved.toggle(kind, handle);
    if (!result.changed) {
      if (result.reason === 'limit') announce(copy(`You can ${kind === 'wishlist' ? 'save' : 'compare'} up to ${LIST_LIMITS[kind]} products. Remove a product to make room.`,`সর্বোচ্চ ${LIST_LIMITS[kind]}টি পণ্য রাখা যাবে। একটি পণ্য সরিয়ে নিন।`));
      return;
    }
    refreshLists(kind);
    const message = kind === 'wishlist'
      ? copy(result.added ? 'Added to wishlist.' : 'Removed from wishlist.', result.added ? 'পছন্দের তালিকায় যোগ হয়েছে।' : 'পছন্দের তালিকা থেকে সরানো হয়েছে।')
      : copy(result.added ? 'Added to compare list.' : 'Removed from compare list.', result.added ? 'তুলনার তালিকায় যোগ হয়েছে।' : 'তুলনার তালিকা থেকে সরানো হয়েছে।');
    announce(message + (saved.persistent ? '' : copy(' Saved for this visit.', ' শুধু এই ভিজিটের জন্য সংরক্ষিত।')), { kind: result.added ? kind : undefined, source: saveButton });
    return;
  }
  const opener = target?.closest('[data-lv-open]');
  if (opener) {
    const kind = opener.dataset.lvOpen;
    const dialog = document.getElementById(`lv-${kind}-dialog`);
    if (!dialog || typeof dialog.showModal !== 'function') return;
    event.preventDefault();
    const notice = opener.closest('[data-lv-notice]');
    const menu = opener.closest('details.lv-nav-disclosure');
    previousFocus.set(dialog, notice ? noticeSource : menu?.querySelector('summary') || opener);
    if (!dialog.open) {
      lockScroll(dialog);
      try { dialog.showModal(); }
      catch { unlockScroll(dialog); return; }
    }
    if (menu) menu.open = false;
    if (notice) {
      clearTimeout(noticeTimer);
      delete notice.dataset.visible;
    }
    dialog.querySelector('lv-saved-products')?.render();
  }
  if (target?.closest('[data-lv-close]')) target.closest('dialog')?.close();
  if (target?.matches('dialog.lv-commerce-dialog')) {
    const rect = target.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) target.close();
  }
});

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('[data-lv-product-form]') || form.closest('product-form-component')) return;
  event.preventDefault();
  if (form.hasAttribute('aria-busy') || !form.reportValidity()) return;
  const button = form.querySelector('[type="submit"]');
  const error = form.querySelector('[data-lv-form-error]');
  const content = button && [...button.childNodes];
  const data = new FormData(form);
  const quickControls = form.closest('#lv-quick-view-dialog')
    ? form.querySelectorAll(':is([data-lv-quick-variant], [data-lv-quick-choice], [data-lv-picker-toggle], [data-lv-picker-search], [data-lv-picker-choice], .quantity-selector button, input[name="quantity"]):enabled')
    : [];
  form.setAttribute('aria-busy', 'true');
  quickControls.forEach(control => { control.disabled = true; });
  if (button) { button.disabled = true; button.textContent = (config.copyAdding || 'Adding…'); }
  if (error) error.hidden = true;
  try {
    const id = String(data.get('id') || '');
    const quantity = Number(data.get('quantity') || 1);
    if (!/^\d+$/.test(id) || !Number.isSafeInteger(quantity) || quantity < 1) throw new Error(copy("Choose a product option before adding to bag.","ব্যাগে যোগ করার আগে পণ্যের অপশন বেছে নিন।"));
    const item = { id, quantity };
    if (data.get('selling_plan')) item.selling_plan = data.get('selling_plan');
    for (const [key, value] of data) {
      const match = key.match(/^properties\[(.+)\]$/);
      if (match && typeof value === 'string') { item.properties ||= {}; item.properties[match[1]] = value; }
    }
    await addItems([item], form);
  } catch (failure) {
    const message = failure.message || copy("Could not add this product. Please try again.","পণ্যটি যোগ করা যায়নি। আবার চেষ্টা করুন।");
    if (error) { error.textContent = message; error.hidden = false; }
    announce(message);
  } finally {
    form.removeAttribute('aria-busy');
    quickControls.forEach(control => { control.disabled = false; });
    if (button) { button.disabled = false; button.replaceChildren(...content); }
  }
});

document.querySelectorAll('dialog.lv-commerce-dialog').forEach((dialog) => {
  dialog.addEventListener('close', () => {
    // An unrelated drawer can keep its own scroll lock after this owner closes.
    if (dialog.open) return;
    if (dialog.id === 'lv-quick-view-dialog') { quickRevision++; quickController?.abort(); }
    unlockScroll(dialog);
    const trigger = previousFocus.get(dialog);
    const search = quickViewSearch.get(dialog);
    quickViewSearch.delete(dialog);
    if (search && !document.querySelector('dialog[open]')) {
      const activeSearch = search.isConnected ? search : document.querySelector('[data-search-inline]');
      if (activeSearch?.restoreQuickViewFocus?.(trigger)) return;
    }
    const active = document.activeElement;
    // Native dialog close can already return focus before the close event is dispatched.
    // Keep a focus target the shopper has moved to in the meantime.
    if (active && active !== document.body && active !== trigger && !dialog.contains(active) && !active.closest('[data-lv-notice]')) return;
    const destination = trigger?.disabled && trigger.matches('.lv-compare-preview__open')
      ? trigger.closest('lv-compare-preview')?.headerControl()
      : trigger;
    if (trigger?.closest('[data-lv-compare-dock][hidden]') || trigger?.closest('.lv-compare-preview:not([data-has-selection]) .lv-compare-preview__shortcut')) {
      const fallback = trigger.closest('lv-compare-preview')?.headerControl() || document.querySelector('[data-lv-compare-mode]');
      fallback?.focus({ preventScroll: true });
    } else if (destination?.isConnected) {
      destination.focus({ preventScroll: true });
    }
  });
});

window.addEventListener('storage', (event) => {
  if (!event.key || event.key.startsWith(STORAGE_PREFIX)) refreshLists();
});
window.addEventListener('pageshow', event => { if (event.persisted) refreshLists(); });
document.addEventListener('shopify:section:load', (event) => refreshControls(event.target));
document.addEventListener('shopify:section:reorder', () => refreshControls());
// Native filtering, pagination and variant rendering can insert fresh card controls.
for (const name of ['shopify:collection:update', 'shopify:search:update', 'shopify:product:select']) {
  document.addEventListener(name, (event) => {
    if (event.promise) event.promise.then(() => refreshControls()).catch(() => {});
    else refreshControls();
  });
}
const mainContent = document.getElementById('MainContent');
if (mainContent) {
  let refreshQueued = false;
  const inserted = new Set();
  new MutationObserver((changes) => {
    for (const change of changes) {
      for (const node of change.addedNodes) {
        if (node instanceof Element && (node.matches('lv-beauty-bundle') || node.querySelector('lv-beauty-bundle'))) loadBeautyBundle(node);
        if (node instanceof Element && (node.matches('[data-lv-save], [data-lv-compare]') || node.querySelector('[data-lv-save], [data-lv-compare]'))) inserted.add(node);
      }
    }
    if (refreshQueued || !inserted.size) return;
    refreshQueued = true;
    queueMicrotask(() => {
      refreshQueued = false;
      const roots = [...inserted].filter(node => node.isConnected);
      inserted.clear();
      for (const node of roots) if (!roots.some(other => other !== node && other.contains(node))) refreshControls(node);
    });
  }).observe(mainContent, { childList: true, subtree: true });
}
document.addEventListener('shopify:cart:lines-update', (event) => {
  event.promise?.then(result => {
    clearTimeout(suggestionsTimer);
    suggestionsController?.abort();
    const controller = new AbortController();
    suggestionsController = controller;
    suggestionsTimer = setTimeout(async () => {
      const suggestions = [...document.querySelectorAll('[data-lv-cart-recommendations], [data-lv-cart-samples]')];
      const sectionId = node => node.dataset.lvCartRecommendations || node.dataset.lvCartSamples;
      function applySection(section,htmlText) {
        if(!section.isConnected||typeof htmlText!=='string')return;
        const html=new DOMParser().parseFromString(htmlText,'text/html');
        const replacement=html.querySelector(section.hasAttribute('data-lv-cart-samples')?'[data-lv-cart-samples]':'[data-lv-cart-recommendations]');
        if(replacement){section.replaceWith(replacement);refreshControls(replacement)}
        else section.hidden=true;
      }
      const supplied=result?.detail?.sections||result?.sections||{};
      // Reuse HTML bundled with the confirmed cart update; only missing
      // sections need a separate read. Never retry cart mutations.
      for(const section of suggestions)if(typeof supplied[sectionId(section)]==='string')applySection(section,supplied[sectionId(section)]);
      const ids = [...new Set(suggestions.filter(section=>typeof supplied[sectionId(section)]!=='string').map(sectionId).filter(Boolean))];
      // Shopify Section Rendering API supports up to five sections per request.
      for (let offset = 0; offset < ids.length && !controller.signal.aborted; offset += 5) {
        const batch = ids.slice(offset, offset + 5);
        try {
          const url = new URL(location.pathname, location.origin);
          url.searchParams.set('sections', batch.join(','));
          const response = await fetch(url, { signal: controller.signal, credentials: 'same-origin', cache: 'no-store' });
          if (!response.ok || controller.signal.aborted) continue;
          const sections = await response.json();
          if (controller.signal.aborted) return;
          for (const section of suggestions) {
            const id = sectionId(section);
            if (!section.isConnected || !batch.includes(id) || typeof sections?.[id] !== 'string') continue;
            applySection(section,sections[id]);
          }
        } catch { /* Keep the previous suggestions on a read failure. */ }
      }
    }, 180);
  }).catch(() => {});
});

if (enabled('recent') && validHandle(config.product)) saved.record(config.product);
if (!customElements.get('lv-saved-products')) customElements.define('lv-saved-products', SavedProducts);
let bundleLoad;
function loadBeautyBundle(scope = document) {
  if (customElements.get('lv-beauty-bundle')) return Promise.resolve();
  if (!scope.matches?.('lv-beauty-bundle') && !scope.querySelector('lv-beauty-bundle')) return Promise.resolve();
  return bundleLoad ||= import(config.bundleModule || './lavishta-bundle.js').then(module => {
    module.registerBeautyBundle({ config, copy, root, addItems });
  }).catch(error => { bundleLoad = undefined; console.warn('[Lavishta] Bundle initialization failed', error); });
}
export const initialBundleReady = loadBeautyBundle();
document.addEventListener('shopify:section:load', event => loadBeautyBundle(event.target));
document.addEventListener('lv:tab-change', event => loadBeautyBundle(event.target));
document.addEventListener('lv:compare-mode-change', refreshComparePreviews);
document.documentElement.classList.add('lv-commerce-ready');
refreshControls();
