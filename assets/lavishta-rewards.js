const rewardsMount = document.querySelector('[data-lv-rewards-styles]');

if (rewardsMount) {
  const styleCasa = () => {
    const host = rewardsMount.querySelector('#shadow-host');
    if (!host?.shadowRoot || host.shadowRoot.querySelector('[data-lv-casa-styles]')) return;

    const styles = document.createElement('link');
    styles.rel = 'stylesheet';
    styles.href = rewardsMount.dataset.lvRewardsStyles;
    styles.setAttribute('data-lv-casa-styles', '');
    host.shadowRoot.append(styles);
  };

  new MutationObserver(styleCasa).observe(rewardsMount, { childList: true });
  styleCasa();

  const sectionTitles = {
    earn: '.way-to-earn-content-heading',
    redeem: '.redeem-sec-content-title',
    referrals: '.get-points-sec-content-heading',
    vip: '.level-up-content-heading',
  };

  document.querySelector('[data-lv-rewards-nav]')?.addEventListener('click', (event) => {
    const link = event.target.closest('[data-rewards-section]');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;

    const root = rewardsMount.querySelector('#shadow-host')?.shadowRoot;
    const heading = root?.querySelector(sectionTitles[link.dataset.rewardsSection]);
    if (!heading) return;

    event.preventDefault();
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  });
}
