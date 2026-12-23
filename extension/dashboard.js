import { $, h, note, button, count } from './lib/dom.js';
import { load, update, deleteAll, agreed, CONSENT_VERSION, FullError, NewerDataError, DamagedError, NotAgreedError } from './lib/store.js';
import { GUIDE, STORE_NAMES, WARN_SITES, gameUrl } from './lib/pages.js';
import { SYNC_SITES } from './lib/pages.js'; // full-only
import { games, findOwned, spending, currencies, effect, undone } from './lib/library.js';
import { mergePurchases, mergeOwned, mergeWishes, lowest } from './lib/records.js';
import { formatMoney, currencyName, plainAmount } from './lib/money.js';
import { formatDate, today } from './lib/dates.js';
import { norm } from './lib/names.js';
import { toCsv } from './lib/csv.js';
import { makeBackup, readBackup, MAX_FILE } from './lib/backup.js';
import { checkRunning, connections } from './stores.js'; // full-only

/** @typedef {import('./lib/store.js').Data} Data */
/** @typedef {import('./lib/store.js').Settings} Settings */
/** @typedef {import('./lib/pages.js').Store} Store */
/** @typedef {import('./lib/records.js').Purchase} Purchase */

const main = $('#main');
const tip = $('#tip');
const VIEWS = /** @type {Record<string, [string, (data: Data, settings: Settings) => (Node | null)[]]>} */ ({
  overview: ['Overview', overview], library: ['Library', library], purchases: ['Purchases', purchases], wishlist: ['Wishlist', wishlist], settings: ['Settings', settingsView],
});
let query = '';
let focusAfter = '';
let drawing = 0;
/** @param {boolean} [moved] true when the person went to another page */
export async function render(moved = false) {
  tip.hidden = true;
  const mine = ++drawing;
  /** @type {{ data: Data, settings: Settings }} */ let now;
  try { now = await load(); } catch (e) {
    const damaged = e instanceof DamagedError;
    main.replaceChildren(h('h1', {}, 'Spendshelf can’t open your library'), note('bad', damaged || e instanceof NewerDataError ? e.message : 'Something went wrong', damaged ? 'Nothing was changed. If you have a backup, delete the damaged library, then import the backup in Settings.' : 'Nothing was changed. Update Spendshelf, then open this page again.', damaged && button('Delete the damaged library', () => askDelete(null), 'danger')));
    return;
  }
  await checkRunning(); // full-only
  if (mine !== drawing) return; // a newer drawing has started
  const ready = agreed(now.settings);
  $('#nav').hidden = !ready;
  const view = Object.hasOwn(VIEWS, location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
  document.title = ready ? `${VIEWS[view][0]} - Spendshelf` : 'Welcome - Spendshelf';
  $('#nav').replaceChildren(...Object.entries(VIEWS).map(([id, [label]]) => h('a', { href: `#${id}`, 'aria-current': id === view ? 'page' : null }, label)));
  try {
    main.replaceChildren(...(ready ? VIEWS[view][1](now.data, now.settings) : welcome()).filter((x) => x !== null));
  } catch {
    main.replaceChildren(h('h1', {}, VIEWS[view][0]), note('bad', 'This page could not be shown', 'Your data was not changed. The other pages and the backup in Settings still work.'));
  }
  if (moved) { main.focus(); scrollTo(0, 0); }
  if (focusAfter) { const el = document.getElementById(focusAfter); focusAfter = ''; el?.focus(); }
}

window.addEventListener('hashchange', () => render(true));
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && !document.querySelector('dialog[open]')) render(); });
render();

/** @param {string} heading @param {string} text @param {...Node} actions */
export function dialog(heading, text, ...actions) {
  const d = h('dialog', { class: 'stack', 'aria-labelledby': 'dialog-title' }, h('h2', { id: 'dialog-title' }, heading), ...text.split('\n').map((t) => h('p', {}, t)), h('div', { class: 'row' }, ...actions));
  d.addEventListener('close', () => { d.remove(); render(); });
  document.body.append(d);
  d.showModal();
  return d;
}

/** @param {unknown} e */
export const failed = (e) => { dialog('That did not work', e instanceof FullError || e instanceof NewerDataError || e instanceof DamagedError || e instanceof NotAgreedError ? e.message : 'Nothing was changed. Please try again.', button('Close', (x) => /** @type {HTMLElement} */ (x.target).closest('dialog')?.close(), 'main')); };

/**
 * @param {string} caption @param {[string, string?][]} heads @param {(Node | string)[][]} rows
 */
function table(caption, heads, rows) {
  return h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': caption }, h('table', {}, h('caption', {}, caption), h('thead', {}, h('tr', {}, ...heads.map(([t, c]) => h('th', { scope: 'col', class: c }, t)))),
    h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c, i) => h('td', { class: heads[i][1] }, c)))))));
}

const PAGE = 200;

/** A long table that shows more rows on request, so large libraries stay fast. @param {string} caption @param {[string, string?][]} heads @param {any[]} items @param {(item: any) => (Node | string)[]} line */
function longTable(caption, heads, items, line) {
  const box = h('div', { class: 'stack' }, table(caption, heads, items.slice(0, PAGE).map(line)));
  let shown = PAGE;
  if (items.length > shown) {
    const more = button('', () => {
      const from = shown;
      shown += PAGE;
      const body = box.querySelector('tbody');
      body?.append(...items.slice(from, shown).map((i) => h('tr', {}, ...line(i).map((c, n) => h('td', { class: heads[n][1] }, c)))));
      label();
    });
    const label = () => { more.hidden = shown >= items.length; more.textContent = `Show more (${(items.length - shown).toLocaleString()} left)`; };
    label();
    box.append(more);
  }
  return box;
}

// Welcome -------------------------------------------------------------------

function welcome() {
  const go = button('Continue', async () => {
    go.disabled = true;
    try { await update(({ settings }) => { settings.consent = { version: CONSENT_VERSION, day: today() }; }); } catch (e) { failed(e); }
  }, 'main');
  go.disabled = true;
  const box = h('input', { type: 'checkbox', id: 'agree' });
  box.addEventListener('change', () => { go.disabled = !box.checked; });
  return [h('div', { class: 'sheet read stack' },
    h('h1', {}, 'Before Spendshelf reads a page'),
    h('p', {}, 'When you open Spendshelf from Chrome’s toolbar, it checks the address of the page you are on. On a game page it also uses the title.'),
    h('p', {}, 'When you click “Read this page”, it reads that page. Purchase history: game names, dates, prices, types, order numbers, and whether your wallet balance went up or down. Licenses: game names, dates and how you got them. Wishlist: game names, game numbers and prices. It also reads the page’s language.'),
    // full-only {
    h('p', {}, 'Unless you connect Steam, you see what it found, and nothing is saved until you press Save. On a game page, “Save today’s price” reads and saves the game’s name, number and price in one click. Everything is kept on this computer to show your library, spending and saved prices. Order numbers are saved only as a scrambled code.'),
    h('p', {}, 'Automatic updates are off until you connect Steam. You will then see what they do and agree to them separately.'),
    // full-only }
    // store-only: h('p', {}, 'You see what it found, and nothing is saved until you press Save. On a game page, “Save today’s price” reads and saves the game’s name, number and price in one click. Everything is kept on this computer to show your library, spending and saved prices. Order numbers are saved only as a scrambled code.'),
    h('p', {}, 'It does not save payment methods, passwords or account details. Nothing is sent to us. If you click an IsThereAnyDeal link, that site sees which game you looked up.'),
    h('p', {}, 'Valve, the company behind Steam, did not make or approve Spendshelf. Steam’s agreement does not allow scripts or bots. Spendshelf runs a small script to copy the text when you click. We can’t promise how Valve will treat this, and it can restrict accounts.'),
    h('p', {}, h('a', { href: 'privacy.html', target: '_blank' }, 'Read the privacy policy')),
    h('label', { class: 'switch' }, box, h('span', {}, 'I understand and agree')),
    h('div', { class: 'row' }, go, button('Not now', () => window.close())))];
}

// Overview ------------------------------------------------------------------

/** @param {Data} data @param {Settings} settings */
function overview(data, settings) {
  const curs = currencies(data.purchases);
  // store-only: const start = 'Your purchases will appear here. Start with the first page in the list below.';
  const start = 'Connect Steam and Spendshelf fills this in by itself, as long as you are signed in there.'; // full-only
  return [curs.length ? shelves(data, curs.includes(settings.cur) ? settings.cur : curs[0], curs) : h('div', { class: 'sheet stack' }, h('h1', {}, 'Fill your shelf'), h('p', {}, start),
    h('p', { class: 'muted' }, 'Tip: click the puzzle piece in Chrome’s toolbar, then the pin next to Spendshelf, so its icon stays in view.')),
    connections(settings), // full-only
    steps(data)];
}

/** @param {Data} data @param {string} cur @param {string[]} curs */
function shelves(data, cur, curs) {
  const s = spending(data.purchases, cur);
  const epic = data.purchases.some((p) => p.store === 'epic'); // saved before 1.2
  /** @param {number} n */
  const money = (n) => formatMoney(n, cur);
  const select = h('select', { class: 'field', id: 'cur' }, ...curs.map((c) => h('option', { value: c, selected: c === cur }, `${currencyName(c)} (${c})`)));
  select.addEventListener('change', () => { focusAfter = 'cur'; update(({ settings }) => { settings.cur = select.value; }).catch(failed); });
  const biggest = Math.max(1, ...s.years.map((y) => y.items.reduce((a, p) => a + (effect(p) > 0 && !undone(p) ? p.amount : 0), 0)));
  const shelfBox = h('div', {}, ...s.years.map((y) => shelf(y, biggest, money)));
  const tableBox = h('div', { hidden: true }, table(`Spending by year in ${currencyName(cur)}`, [['Year'], ['Purchases', 'r'], .../** @type {[string, string][]} */ (epic ? [['Steam', 'r'], ['Epic', 'r']] : []), ['Total', 'r']], s.years.map((y) => [y.year, y.count.toLocaleString(), ...(epic ? [money(y.steam), money(y.epic)] : []), money(y.total)])));
  const toggle = button('Show as table', () => {
    tableBox.hidden = !tableBox.hidden; shelfBox.hidden = !tableBox.hidden;
    toggle.textContent = tableBox.hidden ? 'Show as table' : 'Show as shelves';
  });
  const free = data.purchases.filter((p) => p.kind === 'purchase' && p.amount === 0).length;
  const others = curs.filter((c) => c !== cur).map((c) => formatMoney(spending(data.purchases, c).total, c));
  const foot = [
    s.refundCount ? `${count(s.refundCount, 'refund')} of ${money(s.refunds)} in all ${s.refundCount === 1 ? 'is' : 'are'} already taken off.` : '',
    s.topups > 0 ? `Wallet top-ups of ${money(s.topups)} are not counted, because buying a game with them is.` : '',
    free ? `${count(free, 'free game')} ${free === 1 ? 'is' : 'are'} not on the shelf.` : '',
    others.length ? `You also spent ${others.join(' and ')}. Currencies are never added together.` : '',
  ].filter(Boolean).join(' ');
  return h('div', { class: 'sheet' },
    h('div', { class: 'row between' }, h('h1', {}, 'What your games cost'), curs.length > 1 && h('label', { class: 'row small' }, 'Currency ', select)),
    h('p', { class: 'lead' }, `In the lists read so far, you spent ${money(s.total)} on ${count(s.count, 'purchase')}${epic ? `: ${money(s.steam)} on Steam and ${money(s.epic)} on Epic` : ' on Steam'}.`),
    h('div', { class: 'legend' }, epic && h('span', {}, h('i', { class: 'key steam' }), 'Steam'), epic && h('span', {}, h('i', { class: 'key epic' }), 'Epic'), h('span', { class: 'muted' }, 'A thicker spine cost more')),
    shelfBox, tableBox,
    h('div', { class: 'row between foot' }, h('p', { class: 'small muted' }, foot), toggle));
}

const MOST = 80;

/** One year: each purchase is a book, as thick as its price. @param {{ year: string, total: number, count: number, items: Purchase[] }} y @param {number} biggest @param {(n: number) => string} money */
function shelf(y, biggest, money) {
  const bought = y.items.filter((p) => effect(p) > 0 && p.amount > 0 && !undone(p)).sort((a, b) => a.date.localeCompare(b.date));
  const big = bought.length > MOST ? new Set([...bought].sort((a, b) => b.amount - a.amount).slice(0, MOST - 1)) : null;
  const rest = big ? bought.filter((p) => !big.has(p)) : [];
  const books = h('div', { class: 'books', role: 'img', 'aria-label': `${y.year}: ${count(y.count, 'purchase')}, ${money(y.total)}` });
  /** @param {string} look @param {number} amount @param {string} name @param {string} line @param {number} i */
  const spine = (look, amount, name, line, i) => {
    const pct = (amount / biggest) * 100;
    const el = h('div', { class: `spine ${look} ${['tall', '', 'short'][i % 3]} ${pct > 17 ? 'wide' : ''}` }, pct > 4.5 && h('span', {}, name));
    el.style.width = `calc(${pct.toFixed(3)}% - 2px)`;
    el.addEventListener('mousemove', (e) => showTip(e, name, line));
    el.addEventListener('mouseleave', () => { tip.hidden = true; });
    books.append(el);
  };
  bought.filter((p) => !big || big.has(p)).forEach((p, i) => spine(p.store, p.amount, p.items.map((x) => x.name).join(', '), `${money(p.amount)} on ${STORE_NAMES[p.store]}, ${formatDate(p.date)}`, i));
  if (rest.length) spine('rest', rest.reduce((a, p) => a + p.amount, 0), count(rest.length, 'smaller purchase'), 'See them all under Purchases', 1);
  return h('div', { class: 'shelf' }, h('div', { class: 'year' }, y.year), books, h('div', { class: 'sum num' }, money(y.total)));
}

/** @param {MouseEvent} e @param {string} title @param {string} line */
function showTip(e, title, line) {
  tip.replaceChildren(h('b', {}, title), line);
  tip.hidden = false;
  tip.style.left = `${Math.max(8, Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8))}px`;
  tip.style.top = `${Math.max(8, e.clientY - tip.offsetHeight - 12)}px`;
}

/** Gives back access to the sites no setting uses any more. @param {Store} store */
export async function giveBack(store) {
  const { settings } = await load();
  // full-only {
  const needed = [...(settings.auto[store] ? SYNC_SITES[store] : []), ...(settings.warn[store] ? [WARN_SITES[store]] : [])];
  const origins = [...new Set([...SYNC_SITES[store], WARN_SITES[store]])].filter((o) => !needed.includes(o));
  // full-only }
  // store-only: const origins = settings.warn[store] ? [] : [WARN_SITES[store]];
  if (origins.length) await chrome.permissions.remove({ origins });
}

/** @param {Data} data */
function steps(data) {
  return h('details', { class: 'sheet' }, h('summary', {}, 'Read a page yourself instead'), // full-only
  // store-only: return h('div', { class: 'sheet' }, h('h2', {}, 'Bring it up to date'),
    h('p', { class: 'muted' }, 'Open a page and sign in if asked. Then click the Spendshelf icon in Chrome’s toolbar. You see what it found before anything is saved.'),
    h('ul', { class: 'steps' }, ...GUIDE.map((g) => {
      const r = data.reads[g.kind];
      return h('li', {}, h('span', { class: 'tick', 'aria-hidden': 'true' }, r ? '✓' : '○'),
        h('span', {}, h('b', {}, g.title), h('br'), h('span', { class: 'small muted' }, r ? `Last read on ${formatDate(r.day)}, ${count(r.rows, 'row')}. ` : 'Not read yet. ', g.tip)),
        h('a', { class: 'btn', href: g.url, target: '_blank', rel: 'noopener', 'aria-label': `Open ${g.title}` }, 'Open page'));
    })));
}

// Library -------------------------------------------------------------------

/** @param {Data} data */
function library(data) {
  const list = games(data.purchases, data.owned);
  const search = h('input', { class: 'field grow', id: 'q', type: 'search', placeholder: 'Type a game name', 'aria-label': 'Game name', value: query });
  const which = h('select', { class: 'field', 'aria-label': 'Store' }, h('option', { value: '' }, 'Both stores'), h('option', { value: 'steam' }, 'Steam'), h('option', { value: 'epic' }, 'Epic'));
  const both = list.some((g) => g.store === 'epic'); // saved before 1.2
  which.hidden = !both;
  const answer = h('div', { 'aria-live': 'polite', id: 'answer' });
  const results = h('div', { id: 'results' });
  const draw = () => {
    query = search.value;
    const q = norm(query);
    const rows = list.filter((g) => (!q || norm(g.name).includes(q)) && (!which.value || g.store === which.value));
    answer.replaceChildren(...(q ? [reply(findOwned(query, list, data.rules), rows.length)] : []));
    results.replaceChildren(rows.length ? longTable(count(rows.length, 'game'), [['Game'], .../** @type {[string, string?][]} */ (both ? [['Store']] : []), ['Added'], ['Paid', 'r']], rows, (/** @type {import('./lib/library.js').Game} */ g) => [g.name, ...(both ? [STORE_NAMES[g.store]] : []), formatDate(g.date), paid(g)]) : '');
  };
  /** @param {ReturnType<typeof findOwned>} hits @param {number} similar */
  const reply = (hits, similar) => {
    const sure = hits.filter((x) => x.level === 'same');
    if (sure.length) {
      const stores = [...new Set(sure.map((x) => STORE_NAMES[x.game.store]))];
      return note('warn', `You own ${sure[0].game.name} on ${stores.join(' and ')}`, stores.length > 1 ? 'You have it in both stores.' : `Added ${formatDate(sure[0].game.date)}.`);
    }
    if (hits.length) return note('warn', `You may own this: ${hits[0].game.name}`, 'It looks like another edition. Check before you buy.');
    if (similar) return note('plain', `${count(similar, 'game')} in your library ${similar === 1 ? 'has' : 'have'} a similar name`, 'Check the title below.');
    const read = GUIDE.filter((g) => /history|licenses/.test(g.kind) && data.reads[g.kind]).map((g) => `${g.title} on ${formatDate(data.reads[g.kind].day)}`);
    return note('plain', 'Not in your saved library', read.length ? `Last read: ${read.join(', ')}. Newer purchases don’t show yet.` : 'Read your purchase history first.');
  };
  search.addEventListener('input', draw);
  which.addEventListener('change', draw);
  draw();
  return [h('div', { class: 'sheet stack' }, h('h1', {}, 'Do you already own it?'), h('div', { class: 'row' }, search, which), answer,
    list.length ? results : note('plain', 'Your library is empty', h('a', { href: '#overview' }, 'Start by reading a page')),
    h('p', { class: 'small muted' }, '“Estimate” means the game came in a bundle, and the price is an equal share. Only the bundle’s real price counts in your totals.'))];
}

/** @param {import('./lib/library.js').Game} g */
function paid(g) {
  if (!g.paid) return 'Not known';
  if (!g.paid.amount || !g.paid.cur) return 'Free';
  return g.paid.estimate ? h('span', {}, `about ${formatMoney(g.paid.amount, g.paid.cur)} `, h('span', { class: 'tag' }, 'Estimate')) : formatMoney(g.paid.amount, g.paid.cur);
}

// Purchases -----------------------------------------------------------------

const KIND = /** @type {Record<Purchase['kind'], string>} */ ({ purchase: 'Purchase', gift: 'Gift you bought', ingame: 'In-game or subscription', refund: 'Refund', topup: 'Wallet top-up', market: 'Community Market' });

/** @param {Data} data */
function purchases(data) {
  const all = [...data.purchases].sort((a, b) => b.date.localeCompare(a.date));
  const both = all.some((p) => p.store === 'epic'); // saved before 1.2
  return [h('div', { class: 'sheet stack' }, h('h1', {}, 'Every transaction'),
    h('p', {}, 'Refunds are taken off your totals. Wallet top-ups and Community Market rows are listed here but not counted.'),
    all.length ? longTable(count(all.length, 'transaction'), [['Date'], ['Items'], .../** @type {[string, string?][]} */ (both ? [['Store']] : []), ['Type'], ['Amount', 'r']], all, (/** @type {Purchase} */ p) => [
      h('span', { class: 'num' }, formatDate(p.date)), p.items.map((i) => i.name + (i.refunded ? ' (refunded)' : '')).join(', '), ...(both ? [STORE_NAMES[p.store]] : []), p.refunded ? (p.kind === 'topup' ? 'Wallet top-up, refunded' : 'Refunded') : KIND[p.kind],
      !p.cur ? 'Free' : `${effect(p) < 0 ? '−' : ''}${formatMoney(p.amount, p.cur)}`,
    ]) : note('plain', 'Nothing saved yet', h('a', { href: '#overview' }, 'Start by reading a page')))];
}

// Wishlist ------------------------------------------------------------------

/** @param {Data} data */
function wishlist(data) {
  const list = games(data.purchases, data.owned);
  const wishes = [...data.wishes].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  return [h('div', { class: 'sheet stack' }, h('h1', {}, 'Wishlist'),
    h('p', {}, `Prices are from the days a page was read. “Lowest seen” means the lowest price saved${data.since ? ` since ${formatDate(data.since)}` : ''}, not the lowest ever.`),
    wishes.length ? longTable(count(wishes.length, 'game'), [['Game'], ['Last price', 'r'], ['Lowest seen', 'r'], ['Older prices'], ['']], wishes, (/** @type {import('./lib/records.js').Wish} */ w) => {
      const last = w.points[w.points.length - 1];
      const low = last && lowest(w.points).get(last.cur);
      const owned = findOwned(w.name, list, data.rules)[0];
      const url = gameUrl(w.store, w.key);
      const app = w.key.match(/^app:(\d+)$/)?.[1];
      /** @param {import('./lib/records.js').PricePoint} p */
      const at = (p) => h('span', {}, p.amount ? formatMoney(p.amount, p.cur) : 'Free', h('br'), h('span', { class: 'small muted' }, formatDate(p.day)));
      return [
        h('span', {}, url ? h('a', { href: url, target: '_blank', rel: 'noopener' }, w.name) : w.name, h('br'), h('span', { class: 'small muted' }, STORE_NAMES[w.store]), owned && h('span', {}, ' ', h('span', { class: 'tag' }, owned.level === 'same' ? `Owned on ${STORE_NAMES[owned.game.store]}` : 'Maybe owned'))),
        last ? at(last) : 'Not known', last && low ? (low.amount === last.amount ? h('span', { class: 'tag' }, 'Now') : at(low)) : 'Not known',
        h('a', { href: app ? `https://isthereanydeal.com/steam/app/${app}/` : `https://isthereanydeal.com/search/?q=${encodeURIComponent(w.name)}`, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Look up ${w.name} on IsThereAnyDeal` }, 'IsThereAnyDeal'),
        button('Remove', () => { update((now) => { now.data.wishes = now.data.wishes.filter((x) => x.store !== w.store || x.key !== w.key); }).catch(failed); }, 'quiet'),
      ];
    }) : note('plain', 'No games yet', 'Open your Steam wishlist, or any Steam game page, and click the Spendshelf icon.'),
    note('plain', 'Want older prices?', 'The links open IsThereAnyDeal in a new tab, which then sees the game you looked up. Spendshelf earns nothing from them.'))];
}

// Settings ------------------------------------------------------------------

/** @param {Data} data @param {Settings} settings */
function settingsView(data, settings) {
  /** @param {Store} store */
  const toggle = (store) => {
    const host = new URL(WARN_SITES[store].replace('*', '')).hostname;
    const box = h('input', { type: 'checkbox', id: `warn-${store}`, checked: settings.warn[store] });
    box.addEventListener('change', () => { if (box.checked) { box.checked = false; askWarn(store, host); } else stopWarn(store); });
    return h('label', { class: 'switch' }, box, h('span', {}, h('b', {}, `On ${STORE_NAMES[store]} game pages`), h('br'), h('span', { class: 'muted small' }, `Chrome will ask you to allow access to ${host}`)));
  };
  const file = h('input', { type: 'file', accept: '.json,application/json', id: 'import', 'aria-label': 'Choose a Spendshelf backup file' });
  file.hidden = true;
  file.addEventListener('change', () => { const f = file.files?.[0]; file.value = ''; if (f) importFile(f).catch(failed); });
  return [
    h('div', { class: 'sheet stack' }, h('h1', {}, 'Settings'), h('h2', {}, 'Automatic duplicate warnings'),
      h('p', { class: 'muted' }, 'When you open a game you own, the Spendshelf icon in Chrome’s toolbar shows OWN, or ? for a possible match. The store’s page is not changed. Pin the icon to see it.'),
      h('div', {}, toggle('steam'))),
    h('div', { class: 'sheet stack' }, h('h2', {}, 'Your data'),
      h('p', {}, 'Your library is saved only on this computer. It is encrypted, but the key is on this computer too, so anyone who can use your Chrome can open it. Exported files are not encrypted, so keep them private.'),
      h('div', { class: 'row' }, button('Export purchases (CSV)', () => exportPurchases(data)), button('Export games (CSV)', () => exportGames(data)), button('Export a backup (JSON)', () => save(`spendshelf-backup-${today()}.json`, 'application/json', makeBackup(data, today()))), button('Import a backup', () => file.click()), file),
      h('div', { class: 'row' }, button('Delete all data', () => askDelete(data), 'danger'))),
    data.rules.length ? h('div', { class: 'sheet stack' }, h('h2', {}, 'Your corrections'), h('ul', { class: 'steps' }, ...data.rules.map((r) => h('li', {}, h('span', { 'aria-hidden': 'true' }, r.same ? '=' : '≠'), h('span', {}, r.label, h('br'), h('span', { class: 'small muted' }, r.same ? 'Same game' : 'Not the same game')),
      button('Undo', () => { update((now) => { now.data.rules = now.data.rules.filter((x) => x.page !== r.page || x.own !== r.own); }).catch(failed); }))))) : null,
    h('div', { class: 'sheet stack' }, h('h2', {}, 'About'), h('p', {}, `Version ${chrome.runtime.getManifest().version}. Spendshelf is not affiliated with or endorsed by Valve. It is free software under the GPL-3.0 licence.`),
      h('p', { class: 'row' }, h('a', { href: 'privacy.html', target: '_blank' }, 'Privacy policy'), h('a', { href: 'help.html', target: '_blank' }, 'Help'))),
  ];
}

/** @param {Store} store @param {string} host */
function askWarn(store, host) {
  const d = dialog(`Turn on warnings for ${STORE_NAMES[store]}?`, `Spendshelf will see the address of each page you open on ${host}. On game pages it also uses the title, and checks both against your saved library. It does not save which pages you visit.\nChrome’s question will sound broader than that, because Chrome can only allow a whole site: ${host}.\nThis check runs by itself while it is on. It uses only the address and title Chrome gives it, and runs nothing in Steam’s page. Steam’s agreement does not allow scripts or bots, and Valve has not approved Spendshelf. Leave it off if that worries you.`,
    button('Agree and ask Chrome', async () => {
      try {
        // Must be called directly from the click, or Chrome refuses to ask.
        if (await chrome.permissions.request({ origins: [WARN_SITES[store]] })) await update(({ settings }) => { settings.warn[store] = true; });
        focusAfter = `warn-${store}`;
        d.close();
      } catch (e) { d.close(); failed(e); }
    }, 'main'), button('Keep it off', () => { focusAfter = `warn-${store}`; d.close(); }));
}

/** @param {Store} store */
async function stopWarn(store) {
  try {
    focusAfter = `warn-${store}`;
    await update(({ settings }) => { settings.warn[store] = false; });
    await giveBack(store);
  } catch (e) { failed(e); }
}

/** @param {string} name @param {string} type @param {string} text */
function save(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** @param {Data} data */
function exportPurchases(data) {
  save(`spendshelf-purchases-${today()}.csv`, 'text/csv', toCsv([['Date', 'Store', 'Type', 'Items', 'Amount', 'Currency', 'Counts as spending'],
    ...[...data.purchases].sort((a, b) => a.date.localeCompare(b.date)).map((p) => [p.date, STORE_NAMES[p.store], p.refunded ? (p.kind === 'topup' ? 'Wallet top-up, refunded' : 'Refunded') : KIND[p.kind], p.items.map((i) => i.name).join(' + '), p.cur ? plainAmount(p.amount, p.cur) : '0', p.cur ?? '', { 1: 'yes', 0: 'no', '-1': 'subtract' }[effect(p)]])]));
}

/** @param {Data} data */
function exportGames(data) {
  save(`spendshelf-games-${today()}.csv`, 'text/csv', toCsv([['Game', 'Store', 'Added', 'Paid', 'Currency', 'Estimate'],
    ...games(data.purchases, data.owned).map((g) => [g.name, STORE_NAMES[g.store], g.date, g.paid ? (g.paid.cur ? plainAmount(g.paid.amount, g.paid.cur) : '0') : '', g.paid?.cur ?? '', g.paid?.estimate ? 'yes' : 'no'])]));
}

/** @param {File} f */
async function importFile(f) {
  /** @param {string} t */
  const stop = (t) => { const d = dialog('Nothing was imported', t, button('Close', () => d.close(), 'main')); };
  if (f.size > MAX_FILE) { stop('This file is too large to be a Spendshelf backup.'); return; }
  const got = readBackup(await f.text());
  if (!got.ok) { stop(got.message); return; }
  const { data: now } = await load();
  /** @param {Data} d */
  const merge = (d) => ({ purchases: mergePurchases(d.purchases, got.data.purchases), owned: mergeOwned(d.owned, got.data.owned), wishes: mergeWishes(d.wishes, got.data.wishes, true) });
  const plan = merge(now);
  const d = dialog('Import this backup?', `It adds ${count(plan.purchases.added.length, 'transaction')}, ${count(plan.owned.added.length, 'license')} and ${count(plan.wishes.added.length, 'wishlist game')}${plan.purchases.changed + plan.wishes.changed ? `, and updates ${count(plan.purchases.changed + plan.wishes.changed, 'item')} with refunds or older prices` : ''}. Nothing you have is removed.${got.skipped ? `\n${count(got.skipped, 'row')} in the file could not be read and will be left out.` : ''}`,
    button('Import', async () => {
      try {
        await update(({ data }) => {
          const m = merge(data);
          data.purchases = m.purchases.all; data.owned = m.owned.all; data.wishes = m.wishes.all;
          data.rules = [...data.rules, ...got.data.rules.filter((r) => !data.rules.some((x) => x.page === r.page && x.own === r.own))];
          for (const [k, r] of Object.entries(got.data.reads)) if (!data.reads[k] || data.reads[k].day < r.day) data.reads[k] = r;
          if (got.data.since && (!data.since || got.data.since < data.since)) data.since = got.data.since;
        });
        d.close();
      } catch (e) { d.close(); failed(e); }
    }, 'main'), button('Cancel', () => d.close()));
}

/** @param {Data | null} data null when the library can't be opened */
function askDelete(data) {
  const d = dialog('Delete all data?', data ? `This removes ${count(data.purchases.length, 'transaction')}, ${count(data.owned.length, 'license')}, your wishlist, your corrections and your settings from this computer. It can’t be undone. Export a backup first if you may want them again.` : 'This removes the damaged library and your settings from this computer. It can’t be undone.',
    button('Delete all data', async () => {
      try {
        await deleteAll();
        await chrome.storage.session.remove(['want', 'waiting', 'running']); // full-only
        await chrome.permissions.remove({ origins: [...new Set([...Object.values(WARN_SITES), ...Object.values(SYNC_SITES).flat()])] }); // full-only
        // store-only: await chrome.permissions.remove({ origins: Object.values(WARN_SITES) });
        query = '';
        location.hash = '';
        d.close();
      } catch (e) { d.close(); failed(e); }
    }, 'danger'), button('Keep my data', () => d.close(), 'main'));
}
