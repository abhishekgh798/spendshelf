// "Keep it up to date" on the overview: connect a store, see how its automatic updates are doing, disconnect.
// The Chrome Web Store version of Spendshelf does not contain this file.

import { h, button, count } from './lib/dom.js';
import { update } from './lib/store.js';
import { STORE_NAMES, SYNC_SITES } from './lib/pages.js';
import { currencyName } from './lib/money.js';
import { formatDate, today } from './lib/dates.js';
import { ask, allowed } from './lib/sync.js';
import { render, dialog, failed, giveBack } from './dashboard.js';

/** @typedef {import('./lib/store.js').Settings} Settings */
/** @typedef {import('./lib/pages.js').Store} Store */

/** The automatic update going on now. @type {{ store: Store, title: string, rows: number, at: number } | null} */
let running = null;
/** Whether the browser still lets Spendshelf open the store. Without that, no update can run. */
let access = true;
/** Looks up whether an update is going on, and whether one can. */
export async function checkRunning() {
  const live = /** @type {any} */ ((await chrome.storage.session.get('running')).running);
  running = live && Date.now() - live.at < 90000 ? live : null; // older means Chrome stopped it
  access = await allowed('steam');
}
chrome.storage.session.onChanged.addListener((changes) => {
  if (!changes.running || document.querySelector('dialog[open]')) return;
  const now = /** @type {any} */ (changes.running.newValue);
  const line = now && running?.store === now.store ? document.getElementById(`status-${now.store}`) : null;
  // While it counts, only the text changes, so buttons stay where they are.
  if (line) { running = now; line.textContent = reading(now); } else render();
});
ask(''); // update what is due

const ABOUT = /** @type {Record<Store, { lists: string, home: string }>} */ ({
  steam: { lists: 'purchase history, licenses and wishlist', home: 'https://store.steampowered.com/login/' },
});

/** How automatic updates are doing. @param {Settings} settings */
export function connections(settings) {
  return h('div', { class: 'sheet' }, h('h2', {}, 'Keep it up to date'),
    h('ul', { class: 'steps', id: 'stores' }, .../** @type {Store[]} */ (['steam']).map((s) => {
      const on = settings.auto[s];
      const busy = running?.store === s;
      return h('li', {}, h('span', { class: 'tick', 'aria-hidden': 'true' }, on && access && settings.sync[s]?.state === 'ok' ? '✓' : '○'),
        h('span', {}, h('b', {}, STORE_NAMES[s]), h('br'), h('span', { class: 'small muted', role: 'status', id: `status-${s}` }, on ? progress(s, settings) : `Not connected. Connect once, and your ${ABOUT[s].lists} stay up to date.`), ...(on ? currencyQuestions(s, settings) : [])),
        h('span', { class: 'row' },
          !on && button(`Connect ${STORE_NAMES[s]}`, () => askConnect(s), 'main'),
          on && access && !busy && settings.sync[s]?.state === 'signin' && h('a', { class: 'btn main', href: ABOUT[s].home, target: '_blank', rel: 'noopener' }, `Sign in to ${STORE_NAMES[s]}`),
          on && !busy && button(`Update ${STORE_NAMES[s]} now`, () => { updateNow(s).catch(failed); }),
          on && button(`Disconnect ${STORE_NAMES[s]}`, () => disconnect(s), 'quiet')));
    })));
}

/** @param {Store} store */
async function updateNow(store) {
  // Asks only if access is missing. Must be called directly from the click, or Chrome refuses to ask.
  if (await chrome.permissions.request({ origins: SYNC_SITES[store] })) await ask(store);
  await render();
}

/** @param {{ title: string, rows: number }} now */
const reading = (now) => `Reading ${now.title}: ${count(now.rows, 'row')} so far. You can keep using Chrome.`;

/** @param {Store} s @param {Settings} settings */
function progress(s, settings) {
  if (running?.store === s) return reading(running);
  const r = settings.sync[s];
  const name = STORE_NAMES[s];
  if (!access) return `Not updating: your browser no longer lets Spendshelf open ${name}. Press “Update ${name} now”, then choose Allow. Your saved data is safe.`;
  if (!r) return 'Connected. The first update starts in a moment.';
  const day = new Date(r.at);
  const when = `${day.toLocaleDateString() === new Date().toLocaleDateString() ? 'today' : `on ${formatDate(today(day))}`} at ${day.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  const text = {
    ok: `Updated ${when}: ${r.added ? count(r.added, 'new item') : 'nothing new'}.`,
    signin: `You are signed out of ${name}. Sign in, and Spendshelf carries on by itself.`,
    missing: `Spendshelf could not find a list on ${name}’s page ${when}. If your account has purchases, ${name} may have changed its page. Your saved data is safe.`,
    stopped: `The last update was stopped ${when}. Press “Update ${name} now” to try again.`,
    failed: `The last update did not work ${when}. Your saved data is safe.`,
  }[r.state];
  return [text, r.short && r.state === 'ok' && 'The list did not load to the end, so older items may be missing.',
    r.unread > 0 && `${count(r.unread, 'row')} could not be read and ${r.unread === 1 ? 'is' : 'are'} not counted. To see which, open the page and click the Spendshelf icon.`].filter(Boolean).join(' ');
}

/** @param {Store} s @param {Settings} settings */
function currencyQuestions(s, settings) {
  return (settings.sync[s]?.ask ?? []).filter((a) => !settings.symbols[s][a.symbol]).map(({ symbol, options }) => {
    const id = `ask-${s}-${symbol.codePointAt(0)}`;
    const select = h('select', { class: 'field', id }, h('option', { value: '' }, 'Choose…'), ...options.map((c) => h('option', { value: c }, `${currencyName(c)} (${c})`)));
    select.addEventListener('change', () => { if (select.value) update((now) => { now.settings.symbols[s][symbol] = select.value; const r = now.settings.sync[s]; if (r) r.full = 0; }).then(() => ask(s)).catch(failed); });
    return h('span', { class: 'row small' }, h('label', { for: id }, `Which currency is “${symbol}”?`), select);
  });
}

/** @param {Store} store */
function askConnect(store) {
  const name = STORE_NAMES[store];
  const sites = 'store.steampowered.com';
  const d = dialog(`Connect ${name}?`, [
    `Spendshelf opens your ${name} ${ABOUT[store].lists} in a background tab and reads game names, dates, prices, types and order numbers. It saves them on this computer without asking each time, and closes the tab. Order numbers are saved only as a scrambled code. After that it checks by itself, at most once a day, when you start Chrome, open the Spendshelf dashboard or open a page on ${sites}.`,
    `To know when to update, Spendshelf sees the address and title of each page you open on ${sites}. It does not save which pages you visit.`,
    `You must be signed in to ${name} in this browser. Spendshelf never signs in for you and never sees your password. It presses only “Load more” and “Next”, and scrolls your wishlist. Nothing is sent to us or anyone else.`,
    `Please know the risk: Steam’s agreement does not allow scripts or bots, and Valve can restrict or close an account that uses them. This runs by itself, so it is riskier than reading a page yourself. Valve has not approved Spendshelf.`,
    `Chrome will ask you to allow ${sites}. Its question sounds broader, because Chrome can only allow a whole site.`,
  ].join('\n'),
  button(`I accept, connect ${name}`, async () => {
    try {
      // Must be called directly from the click, or Chrome refuses to ask.
      if (await chrome.permissions.request({ origins: SYNC_SITES[store] })) {
        await update(({ settings }) => { settings.auto[store] = true; delete settings.sync[store]; });
        await ask(store);
      }
      d.close();
    } catch (e) { d.close(); failed(e); }
  }, 'main'), button('Not now', () => d.close()));
}

/** @param {Store} store */
async function disconnect(store) {
  try {
    await update(({ settings }) => { settings.auto[store] = false; delete settings.sync[store]; });
    await giveBack(store);
  } catch (e) { failed(e); }
}
