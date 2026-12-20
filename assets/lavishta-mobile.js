const textInput = 'input:is(:not([type]),[type=text],[type=search],[type=email],[type=tel],[type=number],[type=password],[type=url]),textarea,[contenteditable=true],shopify-chat[open]';

export function initMobileExperience(doc = document, win = window) {
  const media = win.matchMedia('(max-width: 749px)');
  const view = win.visualViewport;
  if (!view) return;
  let queued = false, resize = true, gap = 0;
  function setDimension(key, value) {
    const { style } = doc.body;
    if (style.getPropertyValue(key) !== value) style.setProperty(key, value);
  }
  function sample() {
    queued = false;
    const { body } = doc;
    if (resize) {
      resize = false;
      const height = view.scale === 1 ? view.height : 0;
      gap = height ? win.innerHeight - height : 0;
      setDimension('--lv-visible-height', gap > 1 ? height + 'px' : '');
    }
    setDimension('--lv-visible-top', gap > 1 ? view.offsetTop + 'px' : '');
    body.toggleAttribute('data-lv-keyboard-open', !!(media.matches && gap > 120 && doc.activeElement?.matches(textInput)));
  }
  function queue(event) {
    if (event.type === 'resize' || event.type === 'change') resize = true;
    if (queued || (event.type === 'scroll' && gap <= 1)) return;
    queued = true;
    win.requestAnimationFrame(sample);
  }
  view.addEventListener('resize', queue);
  view.addEventListener('scroll', queue, { passive: true });
  doc.addEventListener('focusin', queue);
  doc.addEventListener('focusout', queue);
  win.addEventListener('resize', queue);
  media.addEventListener?.('change', queue);
  // The panels use 100dvh until the keyboard or viewport actually changes.
  // Cover autofocus and restored inputs that predate these listeners.
  if (doc.activeElement?.matches(textInput)) queue({ type: 'focusin' });
}

if (typeof document !== 'undefined') initMobileExperience();
