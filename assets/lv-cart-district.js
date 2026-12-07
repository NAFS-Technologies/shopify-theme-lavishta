import { Component } from '@theme/component';
import { withCartMutationLock } from '@theme/component-cart-items';
import { fetchConfig } from '@theme/utilities';

const attribute = 'Lavishta district code';
let pendingSelection = null;

class LavishtaCartDistrict extends Component {
  connectedCallback() {
    super.connectedCallback();
    this.addEventListener('change', this.#saveDistrict);
    this.#syncSelection();
  }

  disconnectedCallback() {
    this.removeEventListener('change', this.#saveDistrict);
    super.disconnectedCallback();
  }

  updatedCallback() {
    super.updatedCallback();
    this.#syncSelection();
  }

  #syncSelection() {
    const input = this.querySelector('select');
    if (input) input.value = pendingSelection?.code ?? this.dataset.savedDistrict;
    if (pendingSelection) this.setAttribute('aria-busy', 'true');
    else this.removeAttribute('aria-busy');
  }

  prepareCheckout() {
    return pendingSelection ? this.#waitForLatestSelection() : null;
  }

  async #waitForLatestSelection() {
    let failed = false;
    while (pendingSelection) failed = await pendingSelection.done;
    return failed;
  }

  #saveDistrict = ({ target }) => {
    if (target !== this.querySelector('select')) return;
    const code = target.value;
    if (!pendingSelection && code === this.dataset.savedDistrict) return;
    const selectors = () => document.querySelectorAll('lv-cart-district');
    const selection = { code, done: null };
    pendingSelection = selection;
    for (const widget of selectors()) {
      widget.querySelector('[role="alert"]').hidden = true;
      widget.#syncSelection();
    }
    this.closest('cart-items-component')?.flushQuantityChanges?.();

    selection.done = withCartMutationLock(async () => {
      if (pendingSelection !== selection) return false;
      const config = fetchConfig('json', { body: JSON.stringify({ attributes: { [attribute]: code } }) });
      const response = await fetch(Theme.routes.cart_update_url, { ...config, credentials: 'same-origin' });
      const cart = await response.json();
      if (!response.ok || cart.status || cart.errors || !cart.attributes || (cart.attributes[attribute] ?? '') !== code) {
        throw new Error('Delivery district was not saved');
      }
      for (const widget of selectors()) widget.dataset.savedDistrict = code;
      return false;
    }).catch(() => {
      if (pendingSelection === selection) {
        for (const widget of selectors()) widget.querySelector('[role="alert"]').hidden = false;
      }
      return true;
    }).finally(() => {
      if (pendingSelection === selection) {
        pendingSelection = null;
        for (const widget of selectors()) widget.#syncSelection();
      }
    });
  };
}

if (!customElements.get('lv-cart-district')) customElements.define('lv-cart-district', LavishtaCartDistrict);
