import { prefersReducedMotion, yieldToMainThread } from '@theme/utilities';

const feedbackTimeouts = new WeakMap();

/** @param {Element | null} element */
function visibleRect(element) {
  if (!element?.isConnected || element.closest('[hidden], [inert], dialog:not([open])')) return null;
  if (element.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) return null;
  if (getComputedStyle(element).visibility !== 'visible') return null;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth || rect.top >= innerHeight) return null;
  return rect;
}

/**
 * Shows one acknowledgement for a confirmed add. Returns whether a visible source handled it.
 * @param {object} feedback
 * @param {HTMLButtonElement} feedback.button
 * @param {string} feedback.image
 * @param {'main' | 'quick' | 'sticky'} feedback.kind
 * @param {boolean} feedback.motionEnabled
 * @param {Element | null} [feedback.flightSource]
 */
export function showCartAddFeedback({ button, image, kind, motionEnabled, flightSource = button }) {
  const buttonRect = visibleRect(button);
  if (!buttonRect) return false;

  const animate = motionEnabled && !prefersReducedMotion();
  if (animate && image && !button.closest('dialog:modal')) {
    const source = flightSource === button ? buttonRect : visibleRect(flightSource);
    const destination = visibleRect(document.querySelector('.header-actions__cart-icon'));
    if (source && destination) {
      const flight = document.createElement('fly-to-cart');
      const startX = source.left + source.width / 2;
      const startY = source.top + source.height / 2;
      flight.className = `fly-to-cart--${kind}`;
      flight.setAttribute('aria-hidden', 'true');
      flight.style.setProperty('background-image', `url("${image}")`);
      flight.style.setProperty('--start-x', `${startX}px`);
      flight.style.setProperty('--start-y', `${startY}px`);
      flight.style.setProperty('--travel-x', `${destination.left + destination.width / 2 - startX}px`);
      flight.style.setProperty('--travel-y', `${destination.top + destination.height / 2 - startY}px`);
      if (kind === 'sticky') {
        flight.style.setProperty('--width', `${source.width}px`);
        flight.style.setProperty('--height', `${source.height}px`);
      } else {
        flight.style.setProperty('--start-opacity', '0');
      }
      document.body.append(flight);
      return true;
    }
  }

  clearTimeout(feedbackTimeouts.get(button));
  button.toggleAttribute('data-lv-static-cart-feedback', !animate);
  button.dataset.added = 'true';
  feedbackTimeouts.set(button, setTimeout(() => {
    delete button.dataset.added;
    button.removeAttribute('data-lv-static-cart-feedback');
    feedbackTimeouts.delete(button);
  }, 1000));
  return true;
}

class FlyToCart extends HTMLElement {
  async connectedCallback() {
    await yieldToMainThread();
    await Promise.allSettled(this.getAnimations().map((animation) => animation.finished));
    this.remove();
  }
}

if (!customElements.get('fly-to-cart')) {
  customElements.define('fly-to-cart', FlyToCart);
}
