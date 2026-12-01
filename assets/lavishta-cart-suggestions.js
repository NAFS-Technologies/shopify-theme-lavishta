let suggestionsTimer,suggestionsController;
export function refreshCartSuggestions(result,refreshControls){
    clearTimeout(suggestionsTimer);
    suggestionsController?.abort();
    const controller = new AbortController();
    suggestionsController = controller;
    suggestionsTimer = setTimeout(async () => {
      const suggestions = [...document.querySelectorAll('[data-lv-cart-recommendations], [data-lv-cart-samples]')];
      const sectionId = node => node.dataset.lvCartRecommendations || node.dataset.lvCartSamples;
      function applySection(section,htmlText) {
        if(!section.isConnected||typeof htmlText!=='string')return;
        const html=new DOMParser().parseFromString(htmlText,'text/html');
        const replacement=html.querySelector(section.hasAttribute('data-lv-cart-samples')?'[data-lv-cart-samples]':'[data-lv-cart-recommendations]');
        if(replacement){section.replaceWith(replacement);refreshControls(replacement)}
        else section.hidden=true;
      }
      const supplied=result?.detail?.sections||result?.sections||{};
      // Reuse HTML bundled with the confirmed cart update; only missing
      // sections need a separate read. Never retry cart mutations.
      for(const section of suggestions)if(typeof supplied[sectionId(section)]==='string')applySection(section,supplied[sectionId(section)]);
      const ids = [...new Set(suggestions.filter(section=>typeof supplied[sectionId(section)]!=='string').map(sectionId).filter(Boolean))];
      // Shopify Section Rendering API supports up to five sections per request.
      for (let offset = 0; offset < ids.length && !controller.signal.aborted; offset += 5) {
        const batch = ids.slice(offset, offset + 5);
        try {
          const url = new URL(location.pathname, location.origin);
          url.searchParams.set('sections', batch.join(','));
          const response = await fetch(url, { signal: controller.signal, credentials: 'same-origin', cache: 'no-store' });
          if (!response.ok || controller.signal.aborted) continue;
          const sections = await response.json();
          if (controller.signal.aborted) return;
          for (const section of suggestions) {
            const id = sectionId(section);
            if (!section.isConnected || !batch.includes(id) || typeof sections?.[id] !== 'string') continue;
            applySection(section,sections[id]);
          }
        } catch { /* Keep the previous suggestions on a read failure. */ }
      }
    }, 180);
}
