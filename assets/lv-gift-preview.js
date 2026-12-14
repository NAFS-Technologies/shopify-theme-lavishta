(() => {
  const main = document.getElementById('MainContent');
  const template = document.getElementById('lv-gift-preview-template');
  if (!main || !template) return;

  const make = selector => template.content.querySelector(selector).cloneNode(true);
  const preview = make('.lv-gift-preview');
  const amount = preview.querySelector('[data-gift-amount]');
  let media;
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
  }

  let frame = 0;
  const schedule = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; update(); });
  };
  // Summarise filled fields when a buyer folds them up. Closing keeps the message and date.
  main.addEventListener('input', event => {
    const extra = event.target.closest('.lv-gift-extra');
    if (!extra) return;
    const label = extra.querySelector('summary span');
    if (extra.hasAttribute('data-lv-date')) {
      const date = extra.querySelector('input').valueAsDate;
      label.textContent = date
        ? 'Delivery on ' + date.toLocaleDateString('en-GB', { dateStyle: 'medium', timeZone: 'UTC' })
        : 'Schedule delivery';
    } else {
      const filled = [...extra.querySelectorAll('input, textarea')].some(field => field.value.trim());
      label.textContent = filled ? 'Edit personal message' : 'Add a personal message';
    }
  });
  main.addEventListener('change', schedule);
  main.addEventListener('load', schedule, true);
  const observer = new MutationObserver(records => {
    if (records.some(record => !preview.contains(record.target))) schedule();
  });
  observer.observe(main, { childList: true, subtree: true });
  schedule();
})();
