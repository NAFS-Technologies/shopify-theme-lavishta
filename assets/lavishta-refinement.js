import { campaignDeadline, remainingUnits } from './lavishta-refinement-model.js';

let timer;
function updateDeadlines() {
  const sections = document.querySelectorAll('[data-lv-deadline]');
  let active = false;
  for (const section of sections) {
    const end = campaignDeadline(section.dataset.lvDeadline);
    const remaining = remainingUnits(end, Date.now());
    const clock = section.querySelector('[data-lv-deadline-clock]');
    if (!remaining) {
      section.hidden = !window.Shopify?.designMode;
      if (clock) clock.hidden = true;
      continue;
    }
    active = true;
    section.hidden = false;
    if (clock) {
      clock.hidden = false;
      clock.querySelectorAll('[data-lv-deadline-unit]').forEach((node, index) => { node.textContent = String(remaining[index]).padStart(2, '0'); });
    }
  }
  clearTimeout(timer);
  if (active) timer = setTimeout(updateDeadlines, 1000);
}
updateDeadlines();
document.addEventListener('shopify:section:load', updateDeadlines);
document.addEventListener('shopify:section:unload', () => queueMicrotask(updateDeadlines));
document.addEventListener('visibilitychange', updateDeadlines);

// Pause other videos when a shopper starts playing one. Never autoplay.
document.addEventListener('play', (event) => {
  if (!(event.target instanceof HTMLVideoElement) || !event.target.matches('.lv-video-tile__video')) return;
  document.querySelectorAll('.lv-video-tile__video').forEach((video) => { if (video !== event.target && !video.paused) video.pause(); });
}, true);
