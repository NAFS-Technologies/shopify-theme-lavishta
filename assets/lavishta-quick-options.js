let stylesheetReady;

export async function prepareQuickOptions(href) {
  if (href) {
    stylesheetReady ||= new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.onload = resolve;
      link.onerror = () => {
        link.remove();
        stylesheetReady = undefined;
        reject(new Error('Quick View option styles could not load.'));
      };
      document.head.append(link);
    });
    await stylesheetReady;
  }
  defineQuickOptions();
}

// Keep the real select in charge of Shopify's variant and cart updates.
function defineQuickOptions() {
  if (customElements.get('lv-quick-options')) return;

  customElements.define('lv-quick-options', class extends HTMLElement {
    connectedCallback() {
      this.addEventListener('click', this.#onClick);
      this.addEventListener('input', this.#onSearch);
      this.addEventListener('keydown', this.#onKeydown);
    }

    disconnectedCallback() {
      this.removeEventListener('click', this.#onClick);
      this.removeEventListener('input', this.#onSearch);
      this.removeEventListener('keydown', this.#onKeydown);
    }

    #onClick = event => {
      const select = this.querySelector('select');
      const toggle = this.querySelector('[data-lv-picker-toggle]');
      const panel = this.querySelector('[data-lv-picker-panel]');
      if (select.disabled) return;

      if (event.target.closest('[data-lv-picker-toggle]')) {
        if (!panel.hidden) {
          this.#close(toggle, panel);
          return;
        }
        const search = panel.querySelector('[data-lv-picker-search]:not([hidden])');
        if (search) search.value = '';
        const rows = [...select.options].map(option => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'lv-quick-picker__choice';
          button.dataset.lvPickerChoice = String(option.index);
          button.disabled = option.disabled || option.dataset.optionAvailable === 'false';
          button.setAttribute('aria-pressed', String(option.selected));
          if (option.dataset.lvPickerImage) {
            const image = document.createElement('img');
            image.src = option.dataset.lvPickerImage;
            image.alt = '';
            image.loading = 'lazy';
            image.width = image.height = 32;
            button.append(image);
          } else if (option.dataset.lvPickerColor) {
            const swatch = document.createElement('span');
            swatch.className = 'lv-quick-picker__swatch';
            swatch.style.backgroundColor = option.dataset.lvPickerColor;
            swatch.setAttribute('aria-hidden', 'true');
            button.append(swatch);
          }
          const name = document.createElement('span');
          name.className = 'lv-quick-picker__choice-name';
          name.textContent = option.textContent.trim();
          button.append(name);
          return button;
        });
        const results = panel.querySelector('[data-lv-picker-results]');
        results.replaceChildren(...rows);
        panel.hidden = false;
        toggle.setAttribute('aria-expanded', 'true');
        this.#filter(panel, '');

        const selected = rows[select.selectedIndex];
        if (selected) {
          const bottom = selected.getBoundingClientRect().bottom;
          results.scrollTop = Math.max(0, bottom - results.getBoundingClientRect().bottom);
        }
        if (search && (event.detail === 0 || window.matchMedia?.('(pointer: fine)').matches)) {
          search.focus({ preventScroll: true });
        }
        return;
      }

      const choice = event.target.closest('[data-lv-picker-choice]');
      if (!choice || choice.disabled) return;
      const index = Number(choice.dataset.lvPickerChoice);
      if (select.selectedIndex === index) {
        this.#close(toggle, panel);
        return;
      }
      select.selectedIndex = index;
      toggle.querySelector('[data-lv-picker-value]').textContent = select.selectedOptions[0].textContent.trim();
      this.#close(toggle, panel);
      select.dispatchEvent(new Event('change', { bubbles: true }));
    };

    #onSearch = event => {
      if (event.target.matches('[data-lv-picker-search]')) {
        this.#filter(this.querySelector('[data-lv-picker-panel]'), event.target.value);
      }
    };

    #filter(panel, query) {
      const terms = query.trim().toLocaleLowerCase().split(/\s+/);
      let any = false;
      for (const row of panel.querySelectorAll('[data-lv-picker-choice]')) {
        const label = row.textContent.toLocaleLowerCase();
        row.hidden = !terms.every(term => label.includes(term));
        any ||= !row.hidden;
      }
      const results = panel.querySelector('[data-lv-picker-results]');
      results.hidden = !any;
      results.scrollTop = 0;
      panel.querySelector('.lv-quick-picker__empty').hidden = any;
    }

    #onKeydown = event => {
      const panel = this.querySelector('[data-lv-picker-panel]');
      if (panel.hidden) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.#close(this.querySelector('[data-lv-picker-toggle]'), panel);
        return;
      }
      const search = panel.querySelector('[data-lv-picker-search]:not([hidden])');
      if (event.target === search && event.key === 'Enter') {
        event.preventDefault();
        panel.querySelector('[data-lv-picker-choice]:enabled:not([hidden])')?.click();
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const rows = [...panel.querySelectorAll('[data-lv-picker-choice]:enabled:not([hidden])')];
      const index = rows.indexOf(event.target);
      const toggle = this.querySelector('[data-lv-picker-toggle]');
      if (event.target !== search && event.target !== toggle && index < 0) return;
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? rows[index + 1] : rows[index - 1] || search || toggle;
      next?.focus();
    };

    #close(toggle, panel) {
      panel.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      toggle.focus({ preventScroll: true });
    }
  });
}
