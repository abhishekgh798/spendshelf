// Made-up store pages. The layouts copy the parts Spendshelf looks for; every
// game, price, date and order number is invented.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const doc = (lang, title, body) => `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><title>${esc(title)}</title></head><body>${body}</body></html>`;

/** Rows: { date, items: [name | {name, refunded, note}], type, pay, total, change, balance, order } */
export function steamHistory(rows, { lang = 'en', more = false, tableClass = 'wallet_history_table', raw = '' } = {}) {
  const tr = (r) => `<tr class="wallet_table_row wallet_table_row_amt_change" ${r.order ? `onclick="location.href='https://help.steampowered.com/en/wizard/HelpWithMyPurchase?transid=${r.order}'"` : ''}>
    <td class="wht_date">${esc(r.date)}</td>
    <td class="wht_items">${r.items.map((i) => (typeof i === 'string' ? `<div>${esc(i)}</div>` : `<div class="${i.refunded ? 'wth_item_refunded' : ''}">${esc(i.name)}</div>${i.note ? `<div class="wth_payment">${esc(i.note)}</div>` : ''}`)).join('\n\t\t')}</td>
    <td class="wht_type"><div>${esc(r.type)}</div><div class="wth_payment">${esc(r.pay ?? 'Visa **1234')}</div></td>
    <td class="wht_base_price">${esc(r.total)}</td><td class="wht_tax"></td>
    <td class="wht_total ">\n\t\t${esc(r.total)}\t</td>
    <td class="wht_wallet_change">${esc(r.change ?? '')}</td><td class="wht_wallet_balance">${esc(r.balance ?? '₹ 7,777.77')}</td></tr>`;
  return doc(lang, 'Purchase History', `<div id="global_header"><span id="account_pulldown">PRIVATE_ACCOUNT_NAME</span></div>${raw}
    <table class="${tableClass}"><thead><tr><th class="wht_date">Date</th></tr></thead><tbody>${rows.map(tr).join('')}</tbody></table>
    <div id="load_more_button" style="${more ? '' : 'display:none'}">Load more transactions</div>`);
}

export function steamLicenses(rows, { lang = 'en', next = false } = {}) {
  return doc(lang, 'Licenses', `<table class="account_table"><tbody><tr><th>Date</th><th>Item</th><th>Acquisition Method</th></tr>${rows.map(([d, n, a]) => `<tr><td class="license_date_col">${esc(d)}</td><td><div class="free_license_remove_link"><a href="javascript:RemoveFreeLicense(1,'x')">Remove</a></div>\n\t${esc(n)}</td><td class="license_acquisition_col">${esc(a)}</td></tr>`).join('')}</tbody></table>${next ? '<a class="license_paginator_next" href="?p=2">Next</a>' : ''}`);
}

export function steamWishlist(rows) {
  return doc('en', 'Wishlist', `<section>${rows.map(([app, name, ...prices], i) => `<div data-index="${i}"><a href="https://store.steampowered.com/app/${app}/x/"><img alt=""></a><div><a href="https://store.steampowered.com/app/${app}/x/">${esc(name)}</a><div><span>Very Positive</span><span>3 Dec, 2025</span></div>${prices.map((p) => `<div>${esc(p)}</div>`).join('')}</div></div>`).join('')}</section>`);
}

export function steamGame(app, name, { price = '1299', cur = 'INR', shown = '₹ 1,299', title } = {}) {
  return doc('en', title ?? `${name} on Steam`, `<div class="apphub_AppName">${esc(name)}</div><div class="game_area_purchase_game"><h2>Buy ${esc(name)}</h2><div class="game_purchase_price price">${esc(shown)}</div></div><meta itemprop="priceCurrency" content="${cur}"><meta itemprop="price" content="${price}">`);
}

export const signIn = doc('en', 'Sign In', '<form><input type="password" value="PRIVATE_PASSWORD"></form>');

const T = 'Purchase';
/** A believable library, used for the main run and the store pictures. */
export const DEMO_STEAM = [
  ['14 Nov, 2026', ['Fathom Street Racers'], T, '₹ 2,199'], ['26 Jun, 2026', ['Lighthouse Accountant'], T, '₹ 459'], ['12 Mar, 2026', ['Rustwater Junction 2'], T, '₹ 3,999'],
  ['28 Nov, 2025', ['Night Tram to Ostrava'], T, '₹ 849'], ['9 Aug, 2025', ['Umbrella Smugglers'], 'Refund', '₹ 649'], ['8 Aug, 2025', [{ name: 'Umbrella Smugglers', refunded: true }], T, '₹ 649'], ['3 Jul, 2025', ['Copper Parrot Heist'], T, '₹ 1,599'],
  ['8 Feb, 2025', ['Quiet Hedge Maze', 'Quiet Clockwork', 'Quiet Tide Tables'], T, '₹ 749'], ['11 Oct, 2024', [{ name: 'Quarry Kings Online', note: '500 Quarry Coins' }], 'In-Game Purchase', '₹ 399'], ['28 Jun, 2024', ['Cinder Route 88'], T, '₹ 999'],
  ['20 Apr, 2024', ['Purchased ₹ 1,000 Wallet Credit'], T, '₹ 1,000', '+₹ 1,000'], ['14 Feb, 2024', [{ name: 'Tiny Dynamo Repair', note: 'PRIVATE_FRIEND_NAME' }], 'Gift Purchase', '₹ 199'], ['22 Nov, 2023', ['Kite Division Nine'], T, '₹ 2,499'],
  ['1 Jul, 2023', ['Saltglass Diver'], T, '₹ 329'], ['17 Mar, 2023', ['Moss & Machinery'], T, '₹ 1,299'], ['23 Nov, 2022', ['Rustwater Junction'], T, '₹ 1,499'], ['24 Jun, 2022', ['Lantern Harbour Tales'], T, '₹ 899'],
  ['21 May, 2026', ['Beekeeper Tactics'], T, '₹ 899'], ['16 May, 2025', ['Glacier Post Office'], T, '₹ 1,199'], ['15 Aug, 2024', ['Orchard Drift'], T, '₹ 0'], ['30 Jun, 2024', ['Velvet Antler Hotel'], T, '₹ 549'],
  ['5 Jan, 2024', ['The Ninth Orchard Keeper'], T, '₹ 1,799'], ['19 May, 2023', ['Paper Comet Club'], T, '₹ 649'], ['20 Dec, 2022', ['Orbit Farmhand'], T, '₹ 449'],
].map(([date, items, type, total, change], i) => ({ date, items, type, total, change, order: type === 'Refund' ? '7000000000000000005' : String(7000000000000000000n + BigInt(i)) }))
  .sort((a, b) => Date.parse(b.date.replace(',', '')) - Date.parse(a.date.replace(',', '')));

export const DEMO_LICENSES = [['28 Nov, 2025', 'Night Tram to Ostrava', 'Steam Store'], ['8 Aug, 2025', 'Umbrella Smugglers', 'Steam Store'], ['24 Dec, 2023', 'Snowglobe Detective - Limited Free Promotional Package - Dec 2023', 'Complimentary'], ['2 Feb, 2022', 'Harbour Radio 1986', 'Retail']];
export const DEMO_WISHES = [['901', 'Fjord Mechanic', '₹ 1,299'], ['902', 'Museum of Small Storms', '-50%', '₹ 898', '₹ 449'], ['903', 'Moss & Machinery Complete Edition', '₹ 649'], ['904', 'Teacup Cartographer']];

// Pages that show their list bit by bit, as the real ones do. The scripts below are part of the made-up store.
const cut = (html, tag) => [...html.matchAll(tag)].map((m) => m[0]);

/** Steam history that adds `step` rows for each press of "Load more transactions". `log` counts the presses in the title. */
export function steamHistoryGrowing(rows, step, { stuck = false } = {}) {
  const all = cut(steamHistory(rows), /<tr class="wallet_table_row[\s\S]*?<\/tr>/g);
  return steamHistory(rows.slice(0, step), { more: rows.length > step }).replace('</body>', `<script>
    const all = ${JSON.stringify(all).replace(/</g, '\\u003c')}; let shown = ${step};
    document.querySelector('#load_more_button').addEventListener('click', (e) => setTimeout(() => {
      if (${stuck}) return;
      document.querySelector('tbody').insertAdjacentHTML('beforeend', all.slice(shown, shown += ${step}).join(''));
      if (shown >= all.length) e.target.style.display = 'none';
    }, 100));
  </script></body>`);
}

/** A wishlist that keeps only the rows in view on the page, like Steam's. */
export function steamWishlistVirtual(rows) {
  const all = cut(steamWishlist(rows), /<div data-index[\s\S]*?<\/div><\/div>(?=<div data-index|<\/section>)/g);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Wishlist</title></head><body style="margin:0"><section style="position:relative;height:${rows.length * 150}px"></section><script>
    const all = ${JSON.stringify(all).replace(/</g, '\\u003c')}; const box = document.querySelector('section');
    const draw = () => { const a = Math.max(0, Math.floor(scrollY / 150) - 1); box.innerHTML = all.slice(a, a + 8).map((r, i) => '<div style="position:absolute;top:' + (a + i) * 150 + 'px">' + r + '</div>').join(''); };
    addEventListener('scroll', draw); draw();
  </script></body></html>`;
}
