import { campaignActive, campaignDeadline, nextCampaignDelay, remainingUnits } from './lavishta-refinement-model.js';

let timer;
function updateDeadlines() {
  const sections = document.querySelectorAll('[data-lv-deadline]');
  const now = Date.now();
  const schedules = [];
  let active = false;
  for (const section of sections) {
    const start = section.dataset.lvDeadlineStart;
    const end = section.dataset.lvDeadline;
    schedules.push({ start, end });
    const remaining = campaignActive(start, end, now) ? remainingUnits(campaignDeadline(end), now) : null;
    const clock = section.querySelector('[data-lv-deadline-clock]');
    if (!remaining) {
      section.hidden = !window.Shopify?.designMode;
      if (clock) clock.hidden = true;
      continue;
    }
    active = true;
    if (section.hidden) section.hidden = false;
    if (clock) {
      if (clock.hidden) clock.hidden = false;
      clock.querySelectorAll('[data-lv-deadline-unit]').forEach((node, index) => {
        const value = String(remaining[index]).padStart(2, '0');
        if (node.textContent !== value) node.textContent = value;
      });
    }
  }
  clearTimeout(timer);
  const delay = active ? 1000 : nextCampaignDelay(schedules, now);
  if (delay !== null && !document.hidden) timer = setTimeout(updateDeadlines, delay);
}
updateDeadlines();
document.addEventListener('shopify:section:load', updateDeadlines);
document.addEventListener('shopify:section:unload', () => queueMicrotask(updateDeadlines));
document.addEventListener('visibilitychange', updateDeadlines);
window.addEventListener('pageshow', updateDeadlines);
