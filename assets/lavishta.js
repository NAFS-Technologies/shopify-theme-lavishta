/** Small progressive enhancements around Horizon's native storefront. */
import { lockScroll, unlockScroll } from '@theme/utilities';
import { campaignDeadline, campaignActive, campaignSeen, remainingUnits } from './lavishta-refinement-model.js';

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
  if (target.closest('a') && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
  const trigger = target.closest('[data-lv-dialog]');
  if (trigger) {
    const dialog = document.getElementById(trigger.dataset.lvDialog);
    if (dialog instanceof HTMLDialogElement && typeof dialog.showModal === 'function') {
      if (!dialog.open) {
        try { dialog.showModal(); lockScroll(dialog); }
        catch { unlockScroll(dialog); return; }
      }
      event.preventDefault();
      dialogTriggers.set(dialog, trigger);
      (dialog.querySelector('[data-lv-dialog-close]') || dialog.querySelector('input, button, a'))?.focus({ preventScroll: true });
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
    });
  });
}

function initializeCampaigns(root = document) {
  root.querySelectorAll('[data-lv-campaign]').forEach((dialog) => {
    if (dialog.dataset.lvCampaignReady || window.Shopify?.designMode || !dialog.dataset.lvCampaign) return;
    dialog.dataset.lvCampaignReady = 'true';
    const start = dialog.dataset.lvStartsAt;
    const end = dialog.dataset.lvEndsAt;
    const frequency = dialog.dataset.lvFrequency || 'session';
    const key = `lv-campaign:${dialog.dataset.lvCampaign}`;
    if (!campaignActive(start, end, Date.now())) return;
    let storage;
    try {
      storage = frequency === 'day' ? localStorage : sessionStorage;
      if (campaignSeen(storage.getItem(key), frequency, Date.now())) return;
    } catch { return; }
    setTimeout(() => {
      if (!dialog.isConnected || document.visibilityState !== 'visible' || document.querySelector('dialog[open], theme-drawer[open]') || document.activeElement?.matches('input:not([type="hidden"]),textarea,select,[contenteditable="true"]')) return;
      if (!campaignActive(start, end, Date.now())) return;
      try {
        if (campaignSeen(storage.getItem(key), frequency, Date.now())) return;
        storage.setItem(key, frequency === 'day' ? String(Date.now()) : 'seen');
        dialogTriggers.set(dialog, document.activeElement);
        dialog.showModal();
        lockScroll(dialog);
      } catch { unlockScroll(dialog); }
    }, Math.max(10, Number(dialog.dataset.lvDelay) || 20) * 1000);
  });
}

let countdownTimer;
function updateCountdowns() {
  let active = false;
  document.querySelectorAll('[data-lv-countdown]').forEach((timer) => {
    const endsAt = campaignDeadline(timer.dataset.lvCountdown);
    const remaining = remainingUnits(endsAt, Date.now());
    if (!remaining) { timer.hidden = true; closeDialog(timer.closest('dialog')); return; }
    active = true;
    timer.hidden = false;
    timer.querySelectorAll('[data-lv-time]').forEach((number, index) => { number.textContent = String(remaining[index]).padStart(2, '0'); });
  });
  clearTimeout(countdownTimer);
  if (active) countdownTimer = setTimeout(updateCountdowns, 1000);
}

initializeDialogs();
initializeCampaigns();
updateCountdowns();
document.addEventListener('visibilitychange', updateCountdowns);
document.addEventListener('shopify:section:load', (event) => { initializeDialogs(event.target); initializeCampaigns(event.target); updateCountdowns(); });
