// Runs on the page you chose, or in the tab an automatic update opened. // full-only
// store-only: // Runs once, on the page you opened, after you click a Spendshelf button.
// It copies the few texts listed below and returns them. It does not click,
// scroll, load anything, change the page, or look at payment details.
(() => {
  const MAX_ROWS = 20000;
  let left = 2e7; // characters in all, so a broken page can't fill the memory
  /** @param {Element | null | undefined} el @param {number} [max] */
  const text = (el, max = 300) => {
    const s = (el?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, Math.min(max, left));
    left -= s.length;
    return s;
  };
  /** @param {Element | null} el */
  const shown = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  /** A copy of the element without the parts we must not read. @param {Element} el @param {string} selector */
  const without = (el, selector) => {
    const copy = /** @type {Element} */ (el.cloneNode(true));
    copy.querySelectorAll(selector).forEach((n) => n.remove());
    return copy;
  };
  const path = location.pathname.replace(/\/{2,}/g, '/');
  const out = { v: 1, url: location.origin + (/^\/wishlist(\/|$)/.test(path) ? '/wishlist/' : path), // a wishlist address holds a Steam name, so it stays here
    lang: document.documentElement.lang || '', signedOut: false, found: false, more: false, loading: false, pages: false, indexes: /** @type {number[]} */ ([]), rows: /** @type {any[]} */ ([]), game: /** @type {any} */ (null) };

  if (location.hostname === 'store.steampowered.com') {
    out.signedOut = /^\/login(\/|$)/.test(path);

    if (/^\/account\/history\/?$/.test(path)) {
      const table = document.querySelector('.wallet_history_table');
      // Every row normally names its payment method in this class, which is left out below. If the class
      // is gone, Steam has changed the page and private text could slip in, so nothing is read.
      out.found = !!table && (!table.querySelector('tr.wallet_table_row') || !!table.querySelector('.wth_payment'));
      out.more = shown(document.querySelector('#load_more_button'));
      out.loading = shown(document.querySelector('#wallet_history_loading'));
      for (const row of [...((out.found && table?.querySelectorAll('tr.wallet_table_row')) || [])].slice(0, MAX_ROWS)) {
        const items = row.querySelector('.wht_items');
        const type = row.querySelector('.wht_type');
        const total = row.querySelector('.wht_total');
        // .wth_payment holds payment methods, gift recipients and similar. It is removed before reading.
        const lines = items ? [...items.children].filter((d) => d.tagName === 'DIV' && !d.classList.contains('wth_payment')) : [];
        const names = lines.length
          ? lines.map((d) => ({ name: text(without(d, '.wth_payment')), refunded: d.matches('.wth_item_refunded') || !!d.querySelector('.wth_item_refunded') }))
          : items ? [{ name: text(without(items, '.wth_payment')), refunded: false }] : [];
        const order = (row.getAttribute('onclick') ?? row.querySelector('a[href*="transid="]')?.getAttribute('href') ?? '').match(/transid=(\d{5,25})/);
        out.rows.push({
          date: text(row.querySelector('.wht_date'), 60),
          items: names.filter((n) => n.name).slice(0, 200),
          type: type ? text(without(type, '.wth_payment'), 80) : '',
          total: total ? text(without(total, '.wth_payment'), 60) : '',
          // Only the plus or minus sign: it tells a wallet top-up from a purchase.
          wallet: (text(row.querySelector('.wht_wallet_change'), 40).match(/^[+\-−–]/) ?? [''])[0],
          order: order ? order[1] : '',
        });
      }
    } else if (/^\/account\/licenses\/?$/.test(path)) {
      const table = document.querySelector('.account_table');
      out.found = !!table;
      const next = document.querySelector('a.license_paginator_next');
      out.pages = shown(next) && !next?.hasAttribute('disabled') && next?.getAttribute('aria-disabled') !== 'true' && !/(^|[\s_-])disabled/i.test(next?.className ?? '');
      for (const row of [...(table?.querySelectorAll('tr') ?? [])].slice(0, MAX_ROWS)) {
        const date = row.querySelector('td.license_date_col') ?? null;
        if (!date) continue;
        const name = [...row.children].find((c) => c.tagName === 'TD' && c !== date && !c.classList.contains('license_acquisition_col'));
        out.rows.push({ date: text(date, 60), name: name ? text(without(name, 'div, a, button, script')) : '', how: text(row.querySelector('td.license_acquisition_col'), 80) });
      }
    } else if (/^\/wishlist(\/|$)/.test(path)) {
      const rows = [...document.querySelectorAll('[data-index]')].filter((r) => r.querySelector('a[href*="/app/"]')).slice(0, MAX_ROWS);
      out.found = rows.length > 0;
      // The place of each row in the list, also of rows Steam has not drawn yet.
      const place = (/** @type {Element} */ r) => { const n = r.getAttribute('data-index') ?? ''; return /^\d{1,6}$/.test(n) ? Number(n) : -1; };
      out.indexes = [...document.querySelectorAll('[data-index]')].slice(0, MAX_ROWS).map(place).filter((n) => n >= 0);
      for (const row of rows) {
        const links = [...row.querySelectorAll('a[href*="/app/"]')];
        const link = links.find((a) => text(a));
        const app = (link ?? links[0]).getAttribute('href')?.match(/\/app\/(\d{1,10})/);
        // Short texts with a number in them: the prices, and a few others that are left out later.
        const prices = [...row.querySelectorAll('*')].filter((e) => !e.childElementCount && /\d/.test(text(e, 40)) && text(e, 40).length < 24).map((e) => text(e, 40));
        out.rows.push({ app: app ? app[1] : '', name: text(link), prices: prices.slice(0, 12), index: place(row) });
      }
    } else {
      const m = path.match(/^\/(app|sub|bundle)\/(\d{1,10})/);
      if (m) {
        const app = m[1] === 'app';
        const name = text(document.querySelector(app ? '.apphub_AppName' : '.pageheader'));
        // The first buy box is for the page's own game. Add-ons come later in a separate list.
        const box = [...document.querySelectorAll('.game_area_purchase_game')].find((b) => !b.closest('.game_area_dlc_section'));
        const price = document.querySelector('meta[itemprop="price"]');
        out.found = !!name;
        out.game = {
          name,
          price: app ? price?.getAttribute('content') ?? '' : '',
          currency: app ? document.querySelector('meta[itemprop="priceCurrency"]')?.getAttribute('content') ?? '' : '',
          shown: text(box?.querySelector('.discount_final_price') ?? box?.querySelector('.game_purchase_price'), 40),
        };
      }
    }
  }
  return out;
})();
