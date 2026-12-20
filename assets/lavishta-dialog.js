import { lockScroll, unlockScroll } from '@theme/utilities';

const openers = new WeakMap();

export function plainClick(event) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function backdropClick(event, dialog) {
  if (event.target !== dialog) return false;
  const { left, top, right, bottom } = dialog.getBoundingClientRect();
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
}

export function showPanel(dialog, trigger) {
  if (typeof dialog?.showModal !== 'function') return false;
  if (!dialog.open) {
    try {
      dialog.showModal();
    } catch {
      releasePanel(dialog);
      return false;
    }
    lockScroll(dialog);
  }
  // A modal makes everything outside it inert. Keep the same four controls
  // in the active dialog so they retain their listeners and tab order.
  const bar = trigger?.closest?.('.lv-mobile-bar');
  if (bar) {
    dialog.append(bar);
    trigger.setAttribute('aria-expanded', 'true');
  }
  openers.set(dialog, trigger);
  return true;
}

export function releasePanel(dialog) {
  // A close event can arrive after the same dialog has already reopened.
  if (dialog.open || !openers.has(dialog)) return;
  unlockScroll(dialog);
  const trigger = openers.get(dialog);
  const bar = trigger?.closest?.('.lv-mobile-bar');
  if (bar && bar.parentNode === dialog) {
    document.getElementById('lv-profile').after(bar);
    trigger.setAttribute('aria-expanded', 'false');
  }
  openers.delete(dialog);
  return trigger;
}
