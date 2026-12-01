import { withCartMutationLock } from '@theme/component-cart-items';
import { fetchConfig } from '@theme/utilities';
import { CartLinesUpdateEvent } from '@shopify/events';

const giftProperty = '_lv_gift_wrap';
const noteAttribute = 'Gift message';

function isGiftLine(line) {
  return line.properties?.[giftProperty] === '1';
}

function wrappingLines(cart, variant) {
  return cart.items.filter((line) => String(line.variant_id) === variant && isGiftLine(line));
}

async function cartRequest(path, payload) {
  const options = payload
    ? fetchConfig('json', { body: JSON.stringify(payload) })
    : { cache: 'no-store', headers: { Accept: 'application/json' } };
  const response = await fetch(path, { ...options, credentials: 'same-origin' });
  const result = await response.json();
  if (!response.ok || result.status || result.errors) throw new Error('Cart request failed');
  return result;
}

const readCart = () => cartRequest(Theme.routes.cart_url + '.js');

class LavishtaCartGiftWrap extends HTMLElement {
  static observedAttributes = ['data-wrapped', 'data-wrap-quantity', 'data-gift-checkout-held'];
  #pending = null;

  get #toggle() { return this.querySelector('[data-gift-toggle]'); }
  get #note() { return this.querySelector('[data-gift-note]'); }
  get #wrapped() { return this.dataset.wrapped === 'true'; }
  get #variant() { return this.dataset.variant; }

  connectedCallback() {
    this.addEventListener('change', this.#onChange);
    this.addEventListener('input', this.#onInput);
    this.#syncFields();
  }

  disconnectedCallback() {
    this.removeEventListener('change', this.#onChange);
    this.removeEventListener('input', this.#onInput);
  }

  attributeChangedCallback(name) {
    // A cart render can remove the client-only hold while an unsaved note is still in its textarea.
    if (name === 'data-gift-checkout-held') {
      this.#syncCheckoutHold();
      return;
    }
    this.#syncFields();
  }

  #syncFields() {
    if (this.#toggle) this.#toggle.checked = this.#wrapped;
    const message = this.querySelector('[data-gift-message]');
    if (message) message.hidden = !this.#wrapped;
    if (this.#note) this.#note.disabled = !this.#wrapped;
    this.#syncCheckoutHold();
  }

  #onInput = (event) => {
    if (event.target === this.#note) this.#syncCheckoutHold();
  };

  #syncCheckoutHold() {
    this.toggleAttribute('data-gift-checkout-held', Boolean(
      this.#pending || this.#hasNoteChange() || Number(this.dataset.wrapQuantity) > 1
    ));
  }

  #onChange = ({ target }) => {
    if (target === this.#toggle) {
      const checked = target.checked;
      if (!this.#pending) this.#start(() => this.#changeWrapping(checked), this.dataset.wrapError);
      this.#syncFields();
    } else if (target === this.#note && !this.#pending && this.#hasNoteChange()) {
      this.#saveNote();
    }
  };

  #hasNoteChange() {
    return this.#wrapped && this.#note && this.#note.value !== this.#note.defaultValue;
  }

  /** Returns a promise only when checkout needs to wait for gift wrapping. */
  prepareCheckout() {
    const duplicates = Number(this.dataset.wrapQuantity) > 1;
    if (!this.#pending && duplicates) return this.#start(() => this.#changeWrapping(true), this.dataset.wrapError);
    if (!this.#pending && !this.#hasNoteChange()) return null;
    return this.#finishBeforeCheckout();
  }

  async #finishBeforeCheckout() {
    if (this.#pending && await this.#pending) return true;
    if (this.#hasNoteChange()) return this.#saveNote();
    return false;
  }

  #start(action, failureMessage) {
    const error = this.querySelector('[data-gift-error]');
    if (error) error.hidden = true;
    this.setAttribute('aria-busy', 'true');
    this.#toggle?.setAttribute('aria-disabled', 'true');

    this.closest('cart-items-component')?.flushQuantityChanges?.();
    const actionPromise = withCartMutationLock(action);

    this.#pending = actionPromise.then(() => false).catch(() => {
      if (error) {
        error.textContent = failureMessage;
        error.hidden = false;
      }
      return true;
    }).finally(() => {
      this.#pending = null;
      this.removeAttribute('aria-busy');
      this.#toggle?.removeAttribute('aria-disabled');
      this.#syncCheckoutHold();
    });
    this.#syncCheckoutHold();
    return this.#pending;
  }

  #saveNote() {
    const note = this.#note.value;
    return this.#start(async () => {
      const cart = await readCart();
      if (!wrappingLines(cart, this.#variant).length) {
        this.#syncCart(cart);
        throw new Error('Gift wrapping was removed');
      }
      const updated = await cartRequest(Theme.routes.cart_update_url, { attributes: { [noteAttribute]: note } });
      if ((updated.attributes?.[noteAttribute] ?? '') !== note) throw new Error('Gift message was not saved');
      if (this.#note) this.#note.defaultValue = note;
    }, this.dataset.messageError);
  }

  async #clearOrphanedWrapping(cart, render) {
    if (cart.items.some((line) => !isGiftLine(line))) return null;
    const lines = wrappingLines(cart, this.#variant);
    if (!lines.length) return null;
    return cartRequest(Theme.routes.cart_update_url, {
      updates: Object.fromEntries(lines.map(({ key }) => [key, 0])),
      attributes: { [noteAttribute]: '' },
      ...render,
    });
  }

  async #changeWrapping(checked) {
    const cart = await readCart();
    const current = wrappingLines(cart, this.#variant);
    const sections = [...new Set([this.dataset.sectionId, ...Array.from(document.querySelectorAll(
      'cart-items-component[data-section-id]'
    ), (element) => element.dataset.sectionId)])].filter(Boolean).slice(0, 5);
    const render = { sections, sections_url: location.pathname };

    try {
      if (checked && !cart.items.some((line) => !isGiftLine(line))) throw new Error('No items to wrap');
      if (checked && !current.length) {
        const added = await cartRequest(Theme.routes.cart_add_url, {
          items: [{ id: this.#variant, quantity: 1, properties: { [giftProperty]: '1' } }],
          ...render,
        });
        const updated = await readCart();
        if (!updated.items.some((line) => !isGiftLine(line))) throw new Error('No items to wrap');
        this.#syncCart(updated, added.sections);
      } else {
        const updates = Object.fromEntries(current.flatMap((line, index) => {
          const quantity = checked && index === 0 ? 1 : 0;
          return quantity === line.quantity ? [] : [[line.key, quantity]];
        }));
        const attributes = !checked && cart.attributes?.[noteAttribute] ? { [noteAttribute]: '' } : null;
        if (!Object.keys(updates).length && !attributes) {
          this.#syncCart(cart);
          return;
        }
        const updated = await cartRequest(Theme.routes.cart_update_url, { updates, attributes: attributes ?? undefined, ...render });
        this.#syncCart(updated, updated.sections);
      }
    } catch (error) {
      // Read the authoritative cart after an uncertain mutation; repeating an add can double the charge.
      const recovered = await readCart().catch(() => null);
      if (recovered) {
        const cleaned = await this.#clearOrphanedWrapping(recovered, render).catch(() => null);
        const finalCart = cleaned ?? recovered;
        this.#syncCart(finalCart, cleaned?.sections);
        const count = wrappingLines(finalCart, this.#variant).reduce((total, line) => total + line.quantity, 0);
        if (count === Number(checked) && (!checked || finalCart.items.some((line) => !isGiftLine(line)))) return;
      }
      throw error;
    }
  }

  #syncCart(cart, sections) {
    const wrappingQuantity = wrappingLines(cart, this.#variant).reduce((total, line) => total + line.quantity, 0);
    this.dataset.wrapQuantity = String(wrappingQuantity);
    this.dataset.wrapped = String(wrappingQuantity > 0);
    if (this.#note && (!this.#wrapped || !this.#hasNoteChange())) {
      const note = this.#wrapped ? (cart.attributes?.[noteAttribute] ?? '') : '';
      this.#note.value = note;
      this.#note.defaultValue = note;
    }
    this.dispatchEvent(new CartLinesUpdateEvent({
      action: 'update',
      context: 'cart',
      lines: [{ merchandiseId: this.#variant, quantity: wrappingQuantity }],
      promise: Promise.resolve({
        cart: CartLinesUpdateEvent.createCartFromAjaxResponse(cart),
        detail: { items: cart.items, sections, itemCount: cart.item_count, source: 'lv-cart-gift-wrap' },
      }),
    }));
  }
}

if (!customElements.get('lv-cart-gift-wrap')) {
  customElements.define('lv-cart-gift-wrap', LavishtaCartGiftWrap);
}
