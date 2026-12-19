import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const widgetSnippet = readFileSync(new URL('../snippets/lv-rewards-widget.liquid', import.meta.url), 'utf8');
const referralBridge = widgetSnippet.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const flushMutations = () => Promise.resolve();

test('Casa referral bridge labels a delayed referral view and skips other widget updates', async (t) => {
  const dom = new JSDOM('<template id="lv-referral-labels" data-copy="Copy referral link" data-share="Share on WhatsApp"></template>', {
    runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const { document, KeyboardEvent } = dom.window;
  dom.window.eval(referralBridge);

  const widget = document.createElement('div');
  widget.id = 'casa-widget';
  widget.innerHTML = '<div data-home></div>';
  let controlScans = 0;
  const querySelectorAll = widget.querySelectorAll.bind(widget);
  widget.querySelectorAll = (selector) => {
    controlScans++;
    return querySelectorAll(selector);
  };
  document.body.append(widget);
  await flushMutations();
  assert.equal(controlScans, 1);

  widget.querySelector('[data-home]').append(document.createElement('div'));
  await flushMutations();
  assert.equal(controlScans, 1);

  widget.insertAdjacentHTML('beforeend', `
    <div><div class="casa_referral-logged-in">
      <div class="casa_share-link-holder">
        <span class="casa_csr-pntr"></span>
        <button class="casa_csr-pntr">Native copy</button>
      </div>
      <span class="casa_share-icon-item" data-share></span>
    </div></div>`);
  await flushMutations();
  const copy = widget.querySelector('span.casa_csr-pntr');
  const share = widget.querySelector('[data-share]');
  assert.equal(copy.getAttribute('aria-label'), 'Copy referral link');
  assert.equal(copy.getAttribute('tabindex'), '0');
  assert.equal(copy.getAttribute('role'), 'button');
  assert.equal(widget.querySelector('button').hasAttribute('data-lv-referral-action'), false);
  assert.equal(share.hasAttribute('data-lv-referral-action'), false);

  share.insertAdjacentHTML('beforeend', '<img alt="Whatsapp_share_icon">');
  await flushMutations();
  assert.equal(share.getAttribute('aria-label'), 'Share on WhatsApp');

  let clicks = 0;
  share.addEventListener('click', () => clicks++);
  for (const key of ['Enter', ' ']) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    share.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
  }
  assert.equal(clicks, 2);
});
