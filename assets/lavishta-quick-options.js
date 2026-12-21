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
    #openListeners;

    connectedCallback() {
      this.addEventListener('click', this.#onClick);
      this.addEventListener('input', this.#onSearch);
      this.addEventListener('keydown', this.#onKeydown);
    }

    disconnectedCallback() {
      const panel = this.querySelector('[data-lv-picker-panel]');
      if (panel && !panel.hidden) this.#close(this.querySelector('[data-lv-picker-toggle]'), panel, false);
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
          button.disabled = option.disabled || (option.dataset.optionAvailable === 'false' && !option.hasAttribute('data-lv-restock-option'));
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
        // Keep the native select index for selection, even when the display order changes.
        const unavailable = row => {
          const option = select.options[Number(row.dataset.lvPickerChoice)];
          return option.disabled || option.dataset.optionAvailable === 'false';
        };
        if (search) {
          const count = rows.filter(row => !unavailable(row)).length;
          search.placeholder = search.getAttribute('aria-label') + ' · ' + count + (document.documentElement.lang === 'bn' ? 'টি স্টকে' : ' in stock');
        }
        results.replaceChildren(...rows.slice().sort((a, b) => Number(unavailable(a)) - Number(unavailable(b))));
        this.#filter(panel, '');
        this.#position(toggle, panel, 0);
        panel.style.removeProperty('--lv-picker-space');
        // The top layer keeps choices reachable inside Quick View's scrolling dialog.
        if (panel.showPopover && window.CSS?.supports('selector(:popover-open)')) {
          panel.setAttribute('popover', 'manual');
        }
        panel.hidden = false;
        if (panel.hasAttribute('popover')) panel.showPopover();
        const preferredHeight = panel.offsetHeight;
        this.#position(toggle, panel, preferredHeight);
        toggle.setAttribute('aria-expanded', 'true');
        this.#watchOpen(toggle, panel, preferredHeight);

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

    #position(toggle, panel, preferredHeight) {
      const anchor = toggle.getBoundingClientRect();
      const viewport = window.visualViewport;
      const top = (viewport?.offsetTop ?? 0) + 8;
      const bottom = top + (viewport?.height ?? window.innerHeight) - 16;
      const left = (viewport?.offsetLeft ?? 0) + 8;
      const right = left + (viewport?.width ?? document.documentElement.clientWidth) - 16;
      const spaceAbove = anchor.top - top - 8;
      const spaceBelow = bottom - anchor.bottom - 8;
      const above = spaceBelow < preferredHeight && spaceAbove > spaceBelow;
      const width = Math.min(anchor.width, Math.max(0, right - left));
      panel.toggleAttribute('data-lv-picker-above', above);
      panel.style.setProperty('--lv-picker-space', `${Math.max(0, above ? spaceAbove : spaceBelow)}px`);
      panel.style.setProperty('--lv-picker-top', `${anchor.bottom + 8}px`);
      panel.style.setProperty('--lv-picker-bottom', `${window.innerHeight - anchor.top + 8}px`);
      panel.style.setProperty('--lv-picker-left', `${Math.max(left, Math.min(anchor.left, right - width))}px`);
      panel.style.setProperty('--lv-picker-width', `${width}px`);
    }

    #watchOpen(toggle, panel, preferredHeight) {
      this.#openListeners = new AbortController();
      const { signal } = this.#openListeners;
      const dialog = this.closest('dialog');
      const dismiss = event => {
        // Safari can briefly focus the modal itself when a choice is clicked.
        if (event.type === 'focusin' && event.target === dialog) return;
        if (!event.composedPath().includes(this)) this.#close(toggle, panel, false);
      };
      const reposition = event => {
        if (!event.composedPath().includes(panel)) this.#position(toggle, panel, preferredHeight);
      };
      document.addEventListener('pointerdown', dismiss, { capture: true, signal });
      document.addEventListener('focusin', dismiss, { capture: true, signal });
      window.addEventListener('scroll', reposition, { capture: true, passive: true, signal });
      window.addEventListener('resize', reposition, { signal });
      window.visualViewport?.addEventListener('resize', reposition, { signal });
      window.visualViewport?.addEventListener('scroll', reposition, { passive: true, signal });
      dialog?.addEventListener('close', () => this.#close(toggle, panel, false), { signal });
      if (window.IntersectionObserver) {
        const observer = new window.IntersectionObserver(([entry]) => {
          if (!entry.isIntersecting) this.#close(toggle, panel, false);
        });
        observer.observe(toggle);
        signal.addEventListener('abort', () => observer.disconnect(), { once: true });
      }
    }

    #close(toggle, panel, restoreFocus = true) {
      this.#openListeners?.abort();
      if (panel.hasAttribute('popover')) panel.hidePopover();
      panel.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      if (restoreFocus) toggle.focus({ preventScroll: true });
    }
  });
}
