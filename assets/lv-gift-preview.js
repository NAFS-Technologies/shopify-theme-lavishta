(() => {
  const main = document.getElementById('MainContent');
  const template = document.getElementById('lv-gift-preview-template');
  if (!main || !template) return;

  const make = selector => template.content.querySelector(selector).cloneNode(true);
  const preview = make('.lv-gift-preview');
  const suggestions = make('.lv-gift-suggestions');
  const examples = new Set([...suggestions.querySelectorAll('[data-gift-suggestion]')].map(button => button.dataset.giftSuggestion));
  const hasPersonalNote = input => input.value.trim() !== '' && !examples.has(input.value);
  const amount = preview.querySelector('[data-gift-amount]');
  const note = preview.querySelector('[data-gift-note]');
  const name = preview.querySelector('[data-gift-name]');
  const message = preview.querySelector('[data-gift-message]');
  let media;
  const compact = matchMedia('(max-width: 749px)');
  const resize = new ResizeObserver(() => {
    if (media) preview.style.setProperty('--lv-gift-media', media.offsetHeight + 'px');
  });

  function update() {
    const grid = main.querySelector('.lv-page-pdp-grid');
    const gallery = grid?.querySelector('.lv-page-pdp-gallery');
    if (!gallery) return;
    if (preview.parentElement !== gallery) gallery.append(preview);

    const galleryMedia = gallery.querySelector('media-gallery');
    if (media !== galleryMedia) {
      resize.disconnect();
      media = galleryMedia;
      if (media) resize.observe(media);
    }
    if (media) preview.style.setProperty('--lv-gift-media', media.offsetHeight + 'px');
    const image = media && [...media.querySelectorAll('img.product-media__image')].find(img => img.offsetWidth > 0);
    amount.hidden = !image?.complete || !image.naturalWidth;

    const selected = grid.querySelector('variant-picker .variant-option input:checked');
    if (selected) amount.textContent = selected.value.replace(/\.00$/, '');

    const fields = grid.querySelector('.recipient-fields:not([hidden])');
    const messageInput = fields?.querySelector('[name="properties[Message]"]');
    const messageField = messageInput?.closest('.field');
    if (messageField && suggestions.nextElementSibling !== messageField) messageField.before(suggestions);
    if (messageInput) {
      suggestions.hidden = hasPersonalNote(messageInput);
    }
    if (messageField && compact.matches) {
      if (note.previousElementSibling !== messageField) messageField.after(note);
    } else if (note.parentElement !== preview) {
      preview.append(note);
    }

    name.textContent = fields?.querySelector('[name="properties[Recipient name]"]')?.value.trim() || '';
    message.textContent = messageInput?.value.trim() || '';
    name.hidden = !name.textContent;
    message.hidden = !message.textContent;
    note.hidden = name.hidden && message.hidden;
  }

  let frame = 0;
  const schedule = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; update(); });
  };
  main.addEventListener('input', schedule);
  main.addEventListener('change', schedule);
  main.addEventListener('load', schedule, true);
  compact.addEventListener('change', schedule);
  suggestions.addEventListener('click', event => {
    const choice = event.target.closest('[data-gift-suggestion]');
    const input = main.querySelector('.recipient-fields:not([hidden]) [name="properties[Message]"]');
    if (!choice || !input) return;
    if (hasPersonalNote(input)) {
      input.focus();
      return;
    }
    input.value = choice.dataset.giftSuggestion;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  });
  const observer = new MutationObserver(records => {
    if (records.some(record => !preview.contains(record.target) && !note.contains(record.target) && !suggestions.contains(record.target))) schedule();
  });
  observer.observe(main, { childList: true, subtree: true });
  schedule();
})();
