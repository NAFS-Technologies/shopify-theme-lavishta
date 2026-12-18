import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

test('shared dialogs release only their lock and ignore a stale close after reopen', async () => {
  const dom = new JSDOM('<button id="open"></button><button id="switch"></button><dialog id="menu"></dialog><dialog id="saved"></dialog>', { runScripts: 'outside-only' });
  const { window } = dom;
  const locks = new Set();
  try {
    window.lockScroll = dialog => locks.add(dialog);
    window.unlockScroll = dialog => locks.delete(dialog);
    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    const source = (await readFile(new URL('../assets/lavishta-dialog.js', import.meta.url), 'utf8'))
      .replace(/^import .*;$/gm, '').replace(/export function /g, 'function ');
    const { showPanel, releasePanel, backdropClick, plainClick } = window.eval(source + '\n({showPanel, releasePanel, backdropClick, plainClick})');
    const [opener, handoff, menu, saved] = window.document.body.children;
    assert.equal(showPanel(menu, opener), true);
    assert.equal(showPanel(saved, handoff), true);
    assert.deepEqual(locks, new Set([menu, saved]));
    assert.equal(releasePanel(saved), undefined);
    saved.open = false;
    assert.equal(showPanel(saved, opener), true);
    assert.equal(releasePanel(saved), undefined);
    saved.open = false;
    assert.equal(releasePanel(saved), opener);
    assert.deepEqual(locks, new Set([menu]));
    saved.showModal = () => { throw new Error('Native modal failed'); };
    assert.equal(showPanel(saved, handoff), false);
    assert.deepEqual(locks, new Set([menu]));
    menu.open = false;
    assert.equal(releasePanel(menu), opener);
    assert.equal(locks.size, 0);
    menu.getBoundingClientRect = () => ({ left: 10, right: 100, top: 10, bottom: 100 });
    assert.equal(backdropClick({ target: menu, clientX: 9, clientY: 50 }, menu), true);
    assert.equal(backdropClick({ target: menu, clientX: 50, clientY: 50 }, menu), false);
    assert.equal(backdropClick({ target: opener, clientX: 9, clientY: 50 }, menu), false);
    assert.equal(plainClick(new window.MouseEvent('click')), true);
    assert.equal(plainClick(new window.MouseEvent('click', { ctrlKey: true })), false);
  } finally {
    window.close();
  }
});
