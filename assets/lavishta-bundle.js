import { prepareCartLines } from './lavishta-commerce-model.js';
import { selectedSubtotal } from './lavishta-premium-model.js';

export function registerBeautyBundle({ config, copy, root, addItems }) {
  if (customElements.get('lv-beauty-bundle')) return;
  const bengaliCount = new Intl.NumberFormat('bn-BD');
  class BeautyBundle extends HTMLElement {
    controller;
  
    connectedCallback() {
      this.controller?.abort();
      this.controller = new AbortController();
      this.querySelectorAll('[data-lv-bundle-add]').forEach((button) => { button.hidden = false; });
      this.addEventListener('change', () => this.update(), { signal: this.controller.signal });
      this.addEventListener('input', event => { if (event.target.matches('[data-lv-quantity]')) this.update(); }, { signal: this.controller.signal });
      this.addEventListener('click', (event) => {
        if (event.target.closest('[data-lv-bundle-add]')) this.add();
      }, { signal: this.controller.signal });
      this.update();
    }
  
    disconnectedCallback() { this.controller?.abort(); }
  
    update() {
      let count = 0;
      let invalid = false;
      const lines = [];
      this.querySelectorAll('[data-lv-bundle-row]').forEach((row) => {
        const selected = row.querySelector('[data-lv-include]')?.checked;
        const variant = row.querySelector('[data-lv-variant]');
        const option = variant?.selectedOptions[0];
        const price = row.querySelector('[data-lv-bundle-price]');
        if (price && option?.dataset.priceLabel) price.textContent = option.dataset.priceLabel;
        const quantity = row.querySelector('[data-lv-quantity]');
        if (option && quantity) {
          const min = option.dataset.min || '1';
          const increment = option.dataset.increment || '1';
          const max = option.dataset.max || '';
          if (quantity.dataset.variant !== option.value) {
            quantity.value = min;
            quantity.dataset.variant = option.value;
          }
          quantity.min = min;
          quantity.step = increment;
          if (max) quantity.max = max;
          else quantity.removeAttribute('max');
        }
        row.classList.toggle('is-selected', Boolean(selected));
        if (selected && option && !option.disabled) {
          count++;
          if (!quantity || !quantity.checkValidity()) invalid = true;
          lines.push({price:option.dataset.price,quantity:quantity?.value});
        } else if (selected) invalid = true;
      });
      const button = this.querySelector('[data-lv-bundle-add]');
      const min = Number(this.dataset.minPicks) || 1;
      const max = Number(this.dataset.maxPicks) || Infinity;
      const subtotal = this.querySelector('[data-lv-bundle-subtotal]');
      if (subtotal) {
        const value = selectedSubtotal(lines);
        try {
          subtotal.hidden = !count || invalid || value === null;
          if (!subtotal.hidden) subtotal.querySelector('strong').textContent = new Intl.NumberFormat(config.locale === 'bn' ? 'bn-BD' : 'en-BD',{style:'currency',currency:this.dataset.currency || config.currency}).format(value/100);
        } catch { subtotal.hidden = true; }
      }
      const hint = this.querySelector('[data-lv-bundle-hint]');
      if (hint) {
        if (count < min) {
          hint.textContent = copy(
            `Choose at least ${min} ${min === 1 ? 'product' : 'products'}.`,
            `কমপক্ষে ${bengaliCount.format(min)}টি পণ্য বেছে নিন।`
          );
        } else if (count > max) {
          hint.textContent = copy(
            `Choose no more than ${max} products.`,
            `সর্বোচ্চ ${bengaliCount.format(max)}টি পণ্য বেছে নিন।`
          );
        } else {
          hint.textContent = invalid ? copy('Check your quantities.','পরিমাণ যাচাই করুন।') : '';
        }
      }
      if (button && !this.hasAttribute('aria-busy')) {
        button.disabled = count < min || count > max || invalid;
        button.textContent = count
          ? copy(`Add ${count} ${count === 1 ? 'pick' : 'picks'} to bag`, `${bengaliCount.format(count)}টি পণ্য ব্যাগে যোগ করুন`)
          : copy('Choose your products', 'পণ্য বেছে নিন');
      }
    }
  
    async add() {
      if (this.hasAttribute('aria-busy')) return;
      const button = this.querySelector('[data-lv-bundle-add]');
      const error = this.querySelector('[data-lv-bundle-error]');
      if (!button || !error) return;
      this.update();
      if (button.disabled) return;
      error.hidden = true;
      this.setAttribute('aria-busy', 'true');
      button.disabled = true;
      button.textContent = (config.copyAddingPicks || 'Adding your picks…');
      try {
        const selections = [...this.querySelectorAll('[data-lv-bundle-row]')].filter((row) => row.querySelector('[data-lv-include]')?.checked).map((row) => {
          const variant = row.querySelector('[data-lv-variant]')?.selectedOptions[0];
          const quantity = row.querySelector('[data-lv-quantity]');
          return { id: variant?.value, quantity: quantity?.value, available: !variant?.disabled, min: variant?.dataset.min, max: variant?.dataset.max, increment: variant?.dataset.increment, title: row.dataset.productTitle };
        });
        if (selections.length < (Number(this.dataset.minPicks) || 1) || selections.length > (Number(this.dataset.maxPicks) || Infinity)) throw new Error(copy('Choose the required number of products.','প্রয়োজনীয় সংখ্যক পণ্য বেছে নিন।'));
        if (this.hasAttribute('data-lv-sample-products') && (selections.length !== 1 || Number(selections[0].quantity) !== 1)) throw new Error(copy('Choose one sample.','একটি স্যাম্পল বেছে নিন।'));
        const response = await fetch(`${root}cart.js`, { cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) throw new Error(copy("Could not check your bag. Please try again.","ব্যাগ যাচাই করা যায়নি। আবার চেষ্টা করুন।"));
        const cart = await response.json();
        if (this.hasAttribute('data-lv-sample-products')) {
          const samples = new Set(this.dataset.lvSampleProducts.split(','));
          if (cart.items.some(line => samples.has(String(line.product_id)))) throw new Error(copy('A sample is already in your bag.','আপনার ব্যাগে ইতিমধ্যে একটি স্যাম্পল আছে।'));
          if (!cart.items.length) throw new Error(copy('Add your shopping products first.','প্রথমে কেনাকাটার পণ্য যোগ করুন।'));
        }
        const items = prepareCartLines(selections, cart.items);
        await addItems(items, this);
      } catch (failure) {
        error.textContent = failure.message || copy("Could not add your picks. Please try again.","পছন্দের পণ্য যোগ করা যায়নি। আবার চেষ্টা করুন।");
        error.hidden = false;
        error.focus();
      } finally {
        this.removeAttribute('aria-busy');
        this.update();
      }
    }
  }
  
  
  customElements.define('lv-beauty-bundle', BeautyBundle);
}
