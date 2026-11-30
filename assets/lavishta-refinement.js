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

// Never hide content before JavaScript runs. Animate only lower sections entering the viewport,
// skip the hero and above-the-fold content, and opt out when motion is reduced or in the editor.
const motionPreference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
let sectionObserver;
function stopSectionMotion() {
  sectionObserver?.disconnect();
  sectionObserver = undefined;
  document.querySelectorAll('.lv-entering').forEach((section) => section.classList.remove('lv-entering'));
}
function observeSections(root = document) {
  if (document.body.dataset.lvMotion !== 'true' || motionPreference?.matches || window.Shopify?.designMode || !('IntersectionObserver' in window)) return;
  sectionObserver ||= new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      if (!entry.target.isConnected || motionPreference?.matches) continue;
      entry.target.classList.add('lv-entering');
      entry.target.addEventListener('animationend', () => entry.target.classList.remove('lv-entering'), { once: true });
    }
  }, { threshold: .08 });
  root.querySelectorAll('.lv-section:not(.lv-hero):not(.lv-entering)').forEach((section) => {
    if (!section.hidden && section.getBoundingClientRect().top > window.innerHeight + 40) sectionObserver.observe(section);
  });
}
observeSections();
motionPreference?.addEventListener('change', () => {
  if (motionPreference.matches) stopSectionMotion();
  else observeSections();
});
document.addEventListener('shopify:section:load', (event) => observeSections(event.target));
document.addEventListener('shopify:section:unload', (event) => {
  event.target.querySelectorAll('.lv-section').forEach((section) => sectionObserver?.unobserve(section));
});
