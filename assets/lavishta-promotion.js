import { showPanel } from './lavishta-dialog.js';
import { insertedRoots } from './lavishta-frame.js';
import { campaignDeadline, campaignActive, campaignSeen, remainingUnits } from './lavishta-refinement-model.js';

const initialized = new WeakSet();
const campaigns = new Map();
const countdowns = new Set();
const selector = '[data-lv-campaign],[data-lv-countdown]';
let countdownTimer;

function scheduleCampaign(dialog) {
  if (initialized.has(dialog) || window.Shopify?.designMode || !dialog.dataset.lvCampaign) return;
  initialized.add(dialog);
  const { lvCampaign, lvStartsAt, lvEndsAt, lvFrequency = 'session', lvDelay } = dialog.dataset;
  const key = `lv-campaign:${lvCampaign}`;
  if (!campaignActive(lvStartsAt, lvEndsAt, Date.now())) return;
  let storage;
  try {
    storage = lvFrequency === 'day' ? localStorage : sessionStorage;
    if (campaignSeen(storage.getItem(key), lvFrequency, Date.now())) return;
  } catch { return; }
  const timer = setTimeout(() => {
    campaigns.delete(dialog);
    if (!dialog.isConnected || document.visibilityState !== 'visible' || document.querySelector('dialog[open], theme-drawer[open]') ||
      document.activeElement?.matches('input:not([type="hidden"]),textarea,select,[contenteditable="true"]') ||
      !campaignActive(lvStartsAt, lvEndsAt, Date.now())) return;
    try {
      if (campaignSeen(storage.getItem(key), lvFrequency, Date.now())) return;
      storage.setItem(key, lvFrequency === 'day' ? String(Date.now()) : 'seen');
      showPanel(dialog, document.activeElement);
    } catch { /* Storage may be disabled. */ }
  }, Math.max(10, Number(lvDelay) || 20) * 1000);
  campaigns.set(dialog, timer);
}

function updateCountdowns() {
  clearTimeout(countdownTimer);
  const now = Date.now();
  for (const timer of countdowns) {
    if (!timer.isConnected) {
      countdowns.delete(timer);
      continue;
    }
    const remaining = remainingUnits(campaignDeadline(timer.dataset.lvCountdown), now);
    timer.hidden = !remaining;
    if (!remaining) {
      const dialog = timer.closest('dialog');
      if (dialog?.open) dialog.close();
      countdowns.delete(timer);
      continue;
    }
    timer.querySelectorAll('[data-lv-time]').forEach((number, index) => {
      const value = String(remaining[index]).padStart(2, '0');
      if (number.textContent !== value) number.textContent = value;
    });
  }
  if (countdowns.size && !document.hidden) countdownTimer = setTimeout(updateCountdowns, 1000);
}

function initialize(root) {
  const elements = [...root.querySelectorAll(selector)];
  if (root.matches?.(selector)) elements.unshift(root);
  for (const element of elements) {
    if (element.hasAttribute('data-lv-campaign')) scheduleCampaign(element);
    if (element.hasAttribute('data-lv-countdown')) countdowns.add(element);
  }
  return elements.length > 0;
}

initialize(document);
updateCountdowns();
document.addEventListener('visibilitychange', updateCountdowns);
const observer = new MutationObserver(records => {
  let changed = false;
  for (const root of insertedRoots(records)) {
    if (initialize(root)) changed = true;
  }
  if (records.some(record => [...record.removedNodes].some(node => node.nodeType === 1))) {
    for (const [dialog, timer] of campaigns) {
      if (!dialog.isConnected) {
        clearTimeout(timer);
        campaigns.delete(dialog);
        initialized.delete(dialog);
      }
    }
    if ([...countdowns].some(timer => !timer.isConnected)) changed = true;
  }
  if (changed) updateCountdowns();
});
observer.observe(document.body, { childList: true, subtree: true });
