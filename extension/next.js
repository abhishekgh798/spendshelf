// Runs only during automatic updates, in the tab Spendshelf opened itself.
// It asks the list for more: "Load more", "Next", or a scroll on the wishlist.
// It presses nothing else. The answer is true if it pressed or scrolled, and false if the list
// can't go further now.
(() => {
  const path = location.pathname;
  /** @param {Element | null | undefined} el @returns {el is HTMLElement} */
  const usable = (el) => el instanceof HTMLElement && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
    && !el.hasAttribute('disabled') && el.getAttribute('aria-disabled') !== 'true' && !/(^|[\s_-])disabled/i.test(el.className);
  /** A control that keeps you on this page: it sends no form, opens no new tab and no other address. @param {Element} el */
  const stays = (el) => {
    const control = el.closest('button, input');
    if ((control instanceof HTMLButtonElement || control instanceof HTMLInputElement) && control.form) return false;
    const link = el.closest('a[href]');
    if (!(link instanceof HTMLAnchorElement)) return !link;
    if (link.hasAttribute('download') || (link.target && link.target !== '_self')) return false;
    // Script links that also have a click handler work. Chrome blocks the others: then no new rows come,
    // and the list is reported as not complete.
    if (link.protocol === 'javascript:') return true;
    return link.origin === location.origin && link.pathname.replace(/\/$/, '') === path.replace(/\/$/, '');
  };
  /** @param {Element | null | undefined} el */
  const press = (el) => { if (!usable(el) || !stays(el)) return false; el.click(); return true; };

  if (location.hostname === 'store.steampowered.com') {
    if (/^\/account\/history\/?$/.test(path)) return press(document.querySelector('#load_more_button'));
    if (/^\/account\/licenses\/?$/.test(path)) return press(document.querySelector('a.license_paginator_next'));
    if (/^\/wishlist(\/|$)/.test(path)) {
      const from = scrollY;
      scrollTo(0, from + Math.max(innerHeight, 600) * 0.7);
      dispatchEvent(new Event('scroll')); // a tab in the background gets no scroll events of its own
      return scrollY > from;
    }
    return false;
  }
  return false;
})();
