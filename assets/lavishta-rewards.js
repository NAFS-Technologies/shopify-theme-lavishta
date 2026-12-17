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
}
