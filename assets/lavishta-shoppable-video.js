document.addEventListener('focusin', ({ target }) => {
  if (!(target instanceof HTMLElement)) return;
  const tile = target.closest('[data-lv-shoppable-videos] .lv-video-tile');
  const rail = tile?.parentElement;
  if (!rail?.classList.contains('lv-video-rail') || rail.scrollWidth <= rail.clientWidth) return;

  const left = rail.getBoundingClientRect().left + rail.clientLeft;
  const right = left + rail.clientWidth;
  const control = target.getBoundingClientRect();
  if (control.left >= left - 1 && control.right <= right + 1) return;

  const tileBounds = tile.getBoundingClientRect();
  const align = getComputedStyle(rail).direction === 'rtl' ? tileBounds.right - right : tileBounds.left - left;
  rail.scrollBy({ left: align, behavior: 'instant' });
});

function playbackStatus(video) {
  return video instanceof HTMLVideoElement && video.matches('[data-lv-shoppable-videos] .lv-video-tile__video')
    ? video.closest('.lv-video-tile')?.querySelector('[data-lv-video-status]')
    : null;
}

document.addEventListener('error', ({ target }) => {
  const video = target instanceof HTMLSourceElement ? target.parentElement : target;
  const status = playbackStatus(video);
  if (!status) return;

  // A source can fail while the browser continues selecting another one.
  requestAnimationFrame(() => {
    if (video.networkState === HTMLMediaElement.NETWORK_NO_SOURCE || video.error?.code >= MediaError.MEDIA_ERR_NETWORK) {
      status.hidden = false;
    }
  });
}, true);

document.addEventListener('loadeddata', ({ target }) => {
  const status = playbackStatus(target);
  if (status) status.hidden = true;
}, true);
