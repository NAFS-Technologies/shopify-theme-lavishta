import { Component } from '@theme/component';

/**
 * Handles copying text to clipboard, from an event like a click.
 * Optionally, reveals a success message after copying.
 * @extends {Component}
 */
class CopyToClipboardComponent extends Component {
  async copyToClipboard() {
    const copyContent = this.getAttribute('text-to-copy');

    if (!copyContent) return;

    const hint = this.querySelector('[data-copy-help]');
    if (hint instanceof HTMLElement) hint.hidden = true;
    this.refs.copySuccessMessage?.classList.add('visually-hidden');
    try {
      await navigator.clipboard.writeText(copyContent);
    } catch {
      if (hint instanceof HTMLElement) hint.hidden = false;
      return;
    }

    const copySuccessMessage = this.refs.copySuccessMessage;

    if (copySuccessMessage instanceof Element) {
      copySuccessMessage.classList.remove('visually-hidden');
    }
  }
}

if (!customElements.get('copy-to-clipboard-component')) {
  customElements.define('copy-to-clipboard-component', CopyToClipboardComponent);
}
