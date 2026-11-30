/** Small progressive enhancements around Horizon's native storefront. */
import { lockScroll, unlockScroll } from '@theme/utilities';

document.documentElement.classList.add('lv-js');

const dialogTriggers = new WeakMap();

function closeDialog(dialog) {
  if (!dialog?.open) return;
  dialog.close();
  dialogTriggers.get(dialog)?.focus();
}

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const trigger = target.closest('[data-lv-dialog]');
  if (trigger) {
    const dialog = document.getElementById(trigger.dataset.lvDialog);
    if (dialog instanceof HTMLDialogElement && typeof dialog.showModal === 'function') {
      event.preventDefault();
      dialogTriggers.set(dialog, trigger);
      if (!dialog.open) { dialog.showModal(); lockScroll(dialog); }
      dialog.querySelector('input, button, a')?.focus();
    }
  }
  const close = target.closest('[data-lv-dialog-close]');
  if (close) closeDialog(close.closest('dialog'));
  const search = target.closest('[data-lv-search]');
  if (search) {
    const modal = document.querySelector('#search-modal');
    if (typeof modal?.showDialog === 'function') { event.preventDefault(); modal.showDialog(); }
  }
  const cart = target.closest('[data-lv-cart]');
  if (cart) {
    const drawer = document.querySelector('theme-drawer#cart-drawer');
    if (typeof drawer?.open === 'function') { event.preventDefault(); drawer.open(); }
  }
  if (!target.closest('.lv-nav-disclosure')) {
    document.querySelectorAll('.lv-nav-list--desktop details[open]').forEach((item) => { item.open = false; });
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  document.querySelectorAll('.lv-nav-list--desktop details[open]').forEach((item) => { item.open = false; item.querySelector('summary')?.focus(); });
});

document.addEventListener('toggle', (event) => {
  const details = event.target;
  if (!(details instanceof HTMLDetailsElement) || !details.open || !details.matches('.lv-nav-list--desktop .lv-nav-disclosure')) return;
  details.closest('ul')?.querySelectorAll(':scope > li > details[open]').forEach((other) => { if (other !== details) other.open = false; });
}, true);

function initializeDialogs(root = document) {
  root.querySelectorAll('[data-lv-native-dialog]').forEach((dialog) => {
    if (dialog.dataset.lvReady) return;
    dialog.dataset.lvReady = 'true';
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeDialog(dialog);
    });
    dialog.addEventListener('close', () => {
      unlockScroll(dialog);
      dialogTriggers.get(dialog)?.focus();
      if (dialog.dataset.lvCampaign) { try { sessionStorage.setItem(`lv-campaign:${dialog.dataset.lvCampaign}`, 'seen'); } catch { /* No persistence in restricted browsers. */ } }
    });
  });
}

function initializeCampaigns(root = document) {
  root.querySelectorAll('[data-lv-campaign]').forEach((dialog) => {
    if (dialog.dataset.lvCampaignReady || window.Shopify?.designMode) return;
    dialog.dataset.lvCampaignReady = 'true';
    const endsAt = Date.parse(dialog.dataset.lvEndsAt);
    if (dialog.dataset.lvEndsAt && (!Number.isFinite(endsAt) || endsAt <= Date.now())) return;
    let seen = true;
    try { seen = sessionStorage.getItem(`lv-campaign:${dialog.dataset.lvCampaign}`) === 'seen'; } catch { /* Skip automatic popups without frequency storage. */ }
    if (!seen) setTimeout(() => {
      if (!dialog.isConnected || document.visibilityState !== 'visible' || document.querySelector('dialog[open], theme-drawer[open]')) return;
      if (Number.isFinite(endsAt) && endsAt <= Date.now()) return;
      try { sessionStorage.setItem(`lv-campaign:${dialog.dataset.lvCampaign}`, 'seen'); } catch { return; }
      dialogTriggers.set(dialog, document.activeElement);
      dialog.showModal();
      lockScroll(dialog);
    }, Math.max(10, Number(dialog.dataset.lvDelay) || 20) * 1000);
  });
}

function updateCountdowns() {
  document.querySelectorAll('[data-lv-countdown]').forEach((timer) => {
    const endsAt = Date.parse(timer.dataset.lvCountdown);
    if (!Number.isFinite(endsAt)) { timer.hidden = true; return; }
    const remaining = Math.max(0, Math.floor((endsAt - Date.now()) / 1000));
    if (remaining === 0) { timer.hidden = true; closeDialog(timer.closest('dialog')); return; }
    const values = [Math.floor(remaining / 86400), Math.floor(remaining % 86400 / 3600), Math.floor(remaining % 3600 / 60), remaining % 60];
    timer.querySelectorAll('[data-lv-time]').forEach((number, index) => { number.textContent = String(values[index]).padStart(2, '0'); });
  });
}

initializeDialogs();
initializeCampaigns();
updateCountdowns();
if (document.querySelector('[data-lv-countdown]')) setInterval(updateCountdowns, 1000);
document.addEventListener('shopify:section:load', (event) => { initializeDialogs(event.target); initializeCampaigns(event.target); updateCountdowns(); });
