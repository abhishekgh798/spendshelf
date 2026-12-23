import { $, h, note, button, count } from './lib/dom.js';
import { load, update, agreed, FullError, NewerDataError, DamagedError, NotAgreedError } from './lib/store.js';
import { detect, signInPage, pageTitle, GUIDE, STORE_NAMES } from './lib/pages.js';
import { checkTab, headline } from './lib/check.js';
import { readGame, mergeWishes } from './lib/records.js';
import { runReader, understand, merge as mergeRows, put } from './lib/read.js';
import { nameKey } from './lib/names.js';
import { formatMoney, currencyName } from './lib/money.js';
import { formatDate, today } from './lib/dates.js';

const main = $('#main');
/** @param {...(Node | string | null | false)} kids */
const show = (...kids) => main.replaceChildren(...kids.filter((k) => k !== null && k !== false).map((k) => /** @type {Node | string} */ (k)));
/** @param {string} text */
const p = (text) => h('p', {}, text);
/** @param {string} [hash] */
const openDashboard = (hash = '') => { chrome.tabs.create({ url: chrome.runtime.getURL(`dashboard.html${hash}`) }); window.close(); };
const dashboardButton = (look = '') => button('Open dashboard', () => openDashboard(), look);

start().catch(problem);

/** @param {unknown} error */
function problem(error) {
  if (error instanceof NewerDataError || error instanceof FullError || error instanceof DamagedError || error instanceof NotAgreedError) show(note('bad', error.message, 'Nothing was changed.'), dashboardButton());
  else show(note('bad', 'Something went wrong', 'Nothing was changed. Close this and try again.'), dashboardButton());
}

async function start() {
  const { data, settings } = await load();
  if (!agreed(settings)) {
    show(h('h1', {}, 'Set up Spendshelf first'), p('Before it reads anything, please see what it reads and what it saves.'), button('Set up', () => openDashboard(), 'main'));
    return;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const signIn = signInPage(tab?.url);
  if (signIn) { signedOut(signIn); return; }
  const page = detect(tab?.url);
  if (!page || tab.id === undefined) { nothingHere(); return; }
  if (page.kind === 'steam-game') { gamePage(tab, page, data); return; }

  const guide = GUIDE.find((g) => g.kind === page.kind);
  const read = button('Read this page', () => readPage(/** @type {number} */ (tab.id), page).catch(problem), 'main');
  show(h('h1', {}, pageTitle(page.kind)), p(guide?.tip ?? ''), read, dashboardButton());
  read.focus();
}

/** @param {import('./lib/pages.js').Store} store */
function signedOut(store) {
  show(note('warn', `Please sign in to ${STORE_NAMES[store]}`, 'Sign in on the page, then click Spendshelf again. Your saved data is safe.'), dashboardButton());
}

function nothingHere() {
  show(h('h1', {}, 'Nothing to read here'), p('Spendshelf can read these pages, and the price on a Steam game page:'),
    h('ul', { class: 'links' }, ...GUIDE.map((g) => h('li', {}, h('a', { href: g.url, target: '_blank', rel: 'noopener' }, g.title)))), dashboardButton());
}

/** @param {any} raw @param {import('./lib/pages.js').Page} page */
const samePage = (raw, page) => { const now = detect(raw.url); return now?.kind === page.kind && now.key === page.key; };

/** @param {number} tabId @param {import('./lib/pages.js').Page} page */
async function readPage(tabId, page) {
  show(h('p', { role: 'status' }, 'Reading…'));
  let raw;
  try { raw = await runReader(tabId); } catch {
    show(note('bad', 'Spendshelf could not read this page', 'Nothing was changed. Reload the page, then try again.'), dashboardButton());
    return;
  }
  if (raw.signedOut) { signedOut(page.store); return; }
  if (!samePage(raw, page)) { show(note('warn', 'The page changed while reading', 'Nothing was changed. Close this and click Spendshelf again.')); return; }
  if (!raw.found) { changedLayout(page, raw); return; }
  if (!raw.rows.length) {
    show(note('plain', 'This list is empty', 'If you expected items here, wait for the page to finish loading and try again. Nothing was changed.'), dashboardButton());
    return;
  }
  await preview(tabId, page, raw, {});
}

/** @param {import('./lib/pages.js').Page} page @param {any} raw */
function changedLayout(page, raw) {
  const wish = page.kind === 'steam-wishlist';
  show(note('bad', wish ? 'No games found on this page' : `Spendshelf can’t find your list on this ${STORE_NAMES[page.store]} page`,
    wish ? 'Wait for the list to appear, then try again. Nothing was changed.' : 'Wait for the list to appear and try again. If it is already there, the store may have changed its page. Nothing was changed.'),
  report(page, raw, []), dashboardButton());
}

/**
 * A short text for a bug report. It holds the version, page type, language and counts: no games, prices or dates.
 * @param {import('./lib/pages.js').Page} page @param {any} raw @param {import('./lib/records.js').Problem[]} problems
 */
function report(page, raw, problems) {
  /** @type {Record<string, number>} */ const reasons = {};
  for (const x of problems) reasons[x.reason] = (reasons[x.reason] ?? 0) + 1;
  const text = JSON.stringify({ spendshelf: chrome.runtime.getManifest().version, page: page.kind, language: String(raw.lang).slice(0, 12), listFound: raw.found === true, rows: raw.rows.length, notRead: reasons });
  const b = button('Copy details for a bug report', async () => {
    try { await navigator.clipboard.writeText(text); b.textContent = 'Copied: version, page type, language and counts. No games or prices'; } catch { b.replaceWith(h('textarea', { readonly: true, 'aria-label': 'Details for a bug report', rows: 4 }, text)); }
  }, 'quiet');
  return b;
}

/**
 * Shows what was found. Nothing is saved until Save is pressed.
 * @param {number} tabId @param {import('./lib/pages.js').Page} page @param {any} raw @param {Record<string, string>} picked currencies chosen just now
 */
async function preview(tabId, page, raw, picked) {
  const { data, settings } = await load();
  const ctx = { lang: String(raw.lang), today: today(), symbols: { ...settings.symbols[page.store], ...picked } };
  const kind = page.kind;
  const result = await understand(kind, raw.rows, ctx);
  const { problems, rows } = result;
  const plan = mergeRows(kind, data, rows);

  const pick = result.ask.map(({ symbol, options }) => {
    const select = h('select', { class: 'field', id: `cur-${symbol.codePointAt(0)}` }, h('option', { value: '' }, 'Choose…'), ...options.map((c) => h('option', { value: c }, `${currencyName(c)} (${c})`)));
    select.addEventListener('change', () => { if (select.value) preview(tabId, page, raw, { ...picked, [symbol]: select.value }).catch(problem); });
    return h('div', { class: 'note warn' }, h('label', { for: select.id }, h('b', {}, `Which currency is “${symbol}”?`), 'More than one currency uses this sign, so Spendshelf won’t guess.'), select);
  });

  if (!rows.length && !pick.length) {
    const odd = problems.filter((x) => /date|type/.test(x.reason)).length > problems.length / 2;
    show(note('warn', odd ? 'Spendshelf can’t read this language yet' : 'Spendshelf could not read these rows', odd ? 'Nothing was saved. Switch the store’s page to English and try again.' : 'Nothing was saved.'), problemList(problems), report(page, raw, problems), dashboardButton());
    return;
  }

  const save = button(plan.added.length ? `Save ${count(plan.added.length, 'new item')}` : plan.changed ? `Save ${count(plan.changed, 'update')}` : 'Done', async () => {
    save.disabled = true;
    try {
      let added = 0;
      let changed = 0;
      await update((now) => {
        const done = put(kind, now.data, rows, { day: ctx.today, seen: raw.rows.length });
        added = done.added.length; changed = done.changed;
        Object.assign(now.settings.symbols[page.store], picked);
      });
      show(note('good', added ? `${count(added, 'new item')} saved` : changed ? `${count(changed, 'item')} updated` : 'Everything was already saved', nextStep(page, raw)), dashboardButton('main'));
    } catch (e) { problem(e); }
  }, 'main');

  show(h('h1', {}, `Found ${count(raw.rows.length, 'row')}`),
    h('dl', { class: 'counts' }, ...[['New', plan.added.length], ...(plan.changed ? [['Updated', plan.changed]] : []), ['Already saved', plan.same], ['Not read', problems.length]].flatMap(([k, v]) => [h('dt', {}, String(k)), h('dd', {}, Number(v).toLocaleString())])),
    ...pick,
    raw.more && note('warn', 'This list is not complete', 'Press “Load more transactions” on the page until it disappears, then read again. You can also save what was found.'),
    raw.pages && kind === 'steam-licenses' && note('plain', 'There are more pages', 'Go to the next page of the list and read it too.'),
    kind === 'steam-wishlist' && note('plain', 'Is this your own wishlist?', 'Steam may show only part of a long list. Scroll down and read again to add the rest.'),
    newList(plan.added, kind),
    problemList(problems),
    ...(plan.added.length || plan.changed ? [save, button('Cancel', () => window.close())] : rows.length ? [save, dashboardButton()] : [report(page, raw, problems), dashboardButton()]));
}

/** @param {import('./lib/pages.js').Page} page @param {any} raw */
function nextStep(page, raw) {
  if (page.kind === 'steam-licenses' && raw.pages) return 'Open the next page of the list and read it too.';
  return 'Your dashboard is up to date.';
}

const SHOWN = 100;

/** @param {any[]} added @param {string} kind */
function newList(added, kind) {
  if (!added.length) return null;
  const line = (/** @type {any} */ r) => {
    if (kind === 'steam-licenses') return [formatDate(r.date), r.name];
    if (kind === 'steam-wishlist') return [r.points[0] ? formatMoney(r.points[0].amount, r.points[0].cur) : 'No price', r.name];
    const price = r.cur ? formatMoney(r.amount, r.cur) : 'Free';
    return [formatDate(r.date), `${r.items.map((/** @type {any} */ i) => i.name).join(', ')}: ${price}${r.kind === 'refund' || r.refunded ? ' (refund)' : r.kind === 'topup' ? ' (wallet top-up, not spending)' : ''}`];
  };
  return h('details', {}, h('summary', {}, 'See the new items'), h('ul', { class: 'mini' }, ...added.slice(0, SHOWN).map((r) => h('li', {}, h('span', { class: 'muted' }, line(r)[0]), ' ', line(r)[1])), added.length > SHOWN && h('li', {}, `and ${(added.length - SHOWN).toLocaleString()} more`)));
}

/** @param {import('./lib/records.js').Problem[]} problems */
function problemList(problems) {
  if (!problems.length) return null;
  return h('details', {}, h('summary', {}, `See what was not read (${problems.length.toLocaleString()})`), h('ul', { class: 'mini' }, ...problems.slice(0, SHOWN).map((x) => h('li', {}, x.text, h('br'), h('span', { class: 'muted' }, x.reason))), problems.length > SHOWN && h('li', {}, `and ${(problems.length - SHOWN).toLocaleString()} more`)));
}

/** @param {chrome.tabs.Tab} tab @param {import('./lib/pages.js').Page} page @param {import('./lib/store.js').Data} data */
function gamePage(tab, page, data) {
  const found = checkTab(tab, data);
  const name = found?.name ?? '';
  const hits = found?.hits ?? [];
  const never = !data.purchases.length && !data.owned.length;
  /** @type {(Node | null)[]} */ const answer = [];
  if (hits.length) {
    answer.push(note('warn', headline(hits), h('ul', { class: 'plain' }, ...hits.slice(0, 4).map(({ game, level }) => {
      const paid = game.paid?.cur && !game.paid.estimate && game.paid.amount ? ` for ${formatMoney(game.paid.amount, game.paid.cur)}` : '';
      const label = `${name} / ${game.name}`;
      /** @param {boolean} same */
      const rule = (same) => fix({ page: nameKey(name).full, own: game.key.full, same, label });
      return h('li', {}, `${game.name}, ${STORE_NAMES[game.store]}, ${formatDate(game.date)}${paid}`, h('div', { class: 'row' }, level === 'maybe' && button('Same game', () => rule(true), 'quiet'), button('Not the same game', () => rule(false), 'quiet')));
    }))));
  } else if (never) answer.push(note('plain', 'Your library is empty', 'Read your purchase history first, so Spendshelf can check for duplicates.'));
  else {
    const read = Object.entries(data.reads).filter(([k]) => /^steam-(history|licenses)$/.test(k)).map(([k, r]) => `${pageTitle(/** @type {any} */ (k))}: ${formatDate(r.day)}`);
    answer.push(note('plain', 'Not in your saved library', `Newer purchases don’t show yet. Last read: ${read.join(', ') || 'from a backup'}.`));
  }
  const price = page.key && !/^(sub|bundle)/.test(page.key) ? button('Save today’s price', () => savePrice(/** @type {number} */ (tab.id), page).catch(problem), hits.length ? '' : 'main') : null;
  show(h('h1', {}, name || pageTitle(page.kind)), ...answer, price, dashboardButton());
}

/** @param {import('./lib/library.js').Rule} rule */
async function fix(rule) {
  try {
    await update(({ data }) => { data.rules = [...data.rules.filter((r) => r.page !== rule.page || r.own !== rule.own), rule]; });
    show(note('good', rule.same ? 'Saved as the same game' : 'Saved as a different game', 'You can undo this in Settings.'), dashboardButton('main'));
  } catch (e) { problem(e); }
}

/** @param {number} tabId @param {import('./lib/pages.js').Page} page */
async function savePrice(tabId, page) {
  const raw = await runReader(tabId);
  const { settings } = await load();
  const wish = raw.found && raw.game && page.key && samePage(raw, page) ? readGame(page.key, raw.game, { lang: String(raw.lang), today: today(), symbols: settings.symbols[page.store] }) : null;
  if (!wish?.points.length) {
    show(note('warn', 'Spendshelf could not find a clear price', 'Nothing was saved. The game may not be on sale yet, or the page may need a reload.'), report(page, raw, []), dashboardButton());
    return;
  }
  const point = wish.points[0];
  await update(({ data }) => { data.wishes = mergeWishes(data.wishes, [wish]).all; data.since ||= today(); });
  show(note('good', `Saved: ${point.amount ? formatMoney(point.amount, point.cur) : 'Free'}`, `${wish.name} is on your Spendshelf wishlist.`), button('Open wishlist', () => openDashboard('#wishlist'), 'main'));
}
