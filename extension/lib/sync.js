// Automatic updates. Off until the person connects a store. Spendshelf then opens
// that store's own list pages in a background tab, reads them, saves, and closes the tab.
// It never signs in, and it leaves the tab alone if you take it to another page. If the store asks for a sign-in, it stops and says so.

import { load, update, agreed } from './store.js';
import { GUIDE, SYNC_SITES, detect, signInPage } from './pages.js';
import { runReader, understand, merge, put } from './read.js';
import { today } from './dates.js';

/** @typedef {import('./pages.js').Store} Store */
/** @typedef {import('./pages.js').PageKind} PageKind */

const DAY = 24 * 36e5;
const FULL_AGAIN = 30 * DAY; // a whole list again once a month, to catch late refunds
const WAIT = 20000; // the longest wait for a page to show something
const HANG = 12000; // the longest wait for a page that does not answer
const QUIET = 5000; // how long "nothing more to press" must last before it counts as the end
const LONGEST = 15 * 60e3; // the longest update
const PAUSE = 600;
const MOST_STEPS = 400;
const EXTRA = 2; // more updates in a day after you signed in

const sleep = (/** @type {number} */ ms) => new Promise((r) => { setTimeout(r, ms); });

/** Ask the background worker for an update. Without a store, it checks what is due. @param {Store | ''} store */
export const ask = (store) => chrome.storage.session.set({ want: { store, at: Date.now() } });

/** @param {Store} store */
export const allowed = (store) => chrome.permissions.contains({ origins: SYNC_SITES[store] });

/** The tab is gone, moved or stuck, or the person turned updates off. */
class Stopped extends Error {}

/** A page that hangs must not hold everything up. @template T @param {Promise<T>} answer @returns {Promise<T>} */
function inTime(answer) {
  /** @type {any} */ let timer;
  return Promise.race([answer, new Promise((_, no) => { timer = setTimeout(() => no(new Stopped()), HANG); })]).finally(() => clearTimeout(timer));
}

/**
 * @param {Store} store
 * @param {'due' | 'asked' | 'signin'} why once a day, a press on a button, or the sign-in it was waiting for
 */
export function sync(store, why) {
  // One store at a time, so there is never more than one extra tab.
  return navigator.locks.request('spendshelf-sync', async () => {
    const { settings } = await load();
    if (!agreed(settings) || !settings.auto[store] || !(await allowed(store))) return;
    const before = settings.sync[store];
    const start = Date.now();
    // A time in the future means the clock was wrong, so it does not count.
    if (why === 'due' && before && before.at <= start && start - before.at < DAY) return;
    const tries = why === 'signin' ? (before?.tries ?? 0) + 1 : 0;
    if (why === 'signin' && (before?.state !== 'signin' || tries > EXTRA)) return;
    await closeOld();

    const whole = !before?.full || before.full > start || start - before.full > FULL_AGAIN;
    const sum = { at: start, full: 0, state: /** @type {import('./store.js').SyncState} */ ('ok'), added: 0, unread: 0, short: false, ask: /** @type {{ symbol: string, options: string[] }[]} */ ([]), tries };
    await chrome.storage.session.set({ running: { store, title: GUIDE.find((g) => g.kind.startsWith(store))?.title, rows: 0, at: start } });
    // Noted before it starts, so a crash can't make it open tabs again and again. "full" stays 0 until
    // the end, so an update cut off halfway is followed by a whole one that fills the gap.
    await update((now) => { now.settings.sync[store] = { ...sum, state: 'stopped' }; });
    const end = performance.now() + LONGEST;
    try {
      for (const g of GUIDE.filter((x) => x.kind.startsWith(store))) {
        const state = await page(store, g, whole, sum, end);
        if (state === 'signin') { sum.state = 'signin'; break; }
        // An empty wishlist looks like a missing one, so only the other lists count as a problem.
        if (state === 'missing' && g.kind !== 'steam-wishlist') sum.state = 'missing';
      }
      if (!sum.short) sum.full = !whole ? before.full : sum.state === 'ok' ? start : 0;
    } catch (e) {
      sum.state = e instanceof Stopped ? 'stopped' : 'failed';
    }
    await update((now) => { if (now.settings.auto[store]) now.settings.sync[store] = sum; }).catch(() => {}); // refused after "Delete all data"
    await chrome.storage.session.remove(['running', 'tab']);
  });
}

/** Closes the update tab, unless it now shows something else. @param {number} id @param {Store} store */
async function close(id, store) {
  const tab = await chrome.tabs.get(id).catch(() => null);
  if (!tab) return;
  const at = tab.url || tab.pendingUrl;
  // Without access to the site, Chrome hides the address. Then only a tab nobody is looking at is closed.
  const ours = at ? GUIDE.some((g) => g.kind === detect(at)?.kind) || !!signInPage(at) : !tab.active && !(await allowed(store));
  if (ours) await chrome.tabs.remove(id).catch(() => {});
}

/** The tab of an update that was cut off, by Chrome or by turning updates off. */
export async function closeOld() {
  const { tab, running } = /** @type {any} */ (await chrome.storage.session.get(['tab', 'running']));
  if (typeof tab === 'number' && running && !(await chrome.tabs.get(tab).catch(() => null))?.active) await close(tab, running.store);
  await chrome.storage.session.remove('tab');
}

/**
 * Reads one list, all of it or only what is new.
 * @param {Store} store @param {typeof GUIDE[number]} guide @param {boolean} whole
 * @param {{ added: number, unread: number, short: boolean, ask: { symbol: string, options: string[] }[] }} sum
 * @param {number} end when the whole update must be over
 * @returns {Promise<'ok' | 'signin' | 'missing'>}
 */
async function page(store, guide, whole, sum, end) {
  const { kind } = guide;
  const { id } = await chrome.tabs.create({ url: guide.url, active: false });
  if (id === undefined) throw new Stopped();
  await chrome.storage.session.set({ tab: id });
  let seen = 0;
  let list = ''; // the address of the list, once it is there. Kept in memory only.
  let moved = false;
  const say = () => chrome.storage.session.set({ running: { store, title: guide.title, rows: seen, at: Date.now() } });
  const late = (/** @type {number} */ i) => i >= MOST_STEPS || performance.now() > end;

  /** Looks at the address before any script runs in the tab. @returns {Promise<'list' | 'signin' | 'wait'>} */
  const where = async () => {
    const tab = await chrome.tabs.get(id).catch(() => { throw new Stopped(); });
    if (!(await load()).settings.auto[store]) throw new Stopped();
    if (tab.status !== 'complete') return 'wait';
    if (signInPage(tab.url) === store) return 'signin';
    const path = tab.url && detect(tab.url)?.kind === kind ? new URL(tab.url).pathname.replace(/\/$/, '') : '';
    // Someone else's wishlist has another address. /wishlist itself leads to your own.
    if (list && (!path || (kind === 'steam-wishlist' && path !== list && list !== '/wishlist'))) { moved = true; throw new Stopped(); }
    if (!path) return 'wait';
    list = path;
    return 'list';
  };
  /** Wait until the page shows what we need. @param {(raw: any) => boolean} ready @param {number} [most] */
  const look = async (ready, most = WAIT) => {
    const until = performance.now() + most;
    let raw = null;
    do {
      await sleep(PAUSE);
      const at = await where();
      if (at === 'signin') return { signedOut: true, rows: [] };
      if (at === 'wait') continue;
      try { raw = await inTime(runReader(id)); } catch (e) { if (e instanceof Stopped) throw e; continue; } // the page is still changing
      if (raw.signedOut) return raw;
      if (detect(raw.url)?.kind !== kind) { raw = null; continue; }
      if (ready(raw)) return { ...raw, ready: true };
    } while (performance.now() < until);
    return raw;
  };
  /** Asks the list for more. A button can be hidden or off while the page loads, so "no" must last a while. @returns {Promise<boolean>} */
  const more = async () => {
    const until = performance.now() + QUIET;
    for (;;) {
      const at = await where();
      if (at === 'signin') return true; // the next look finds it
      /** @type {any} */ let done = false;
      if (at === 'list') {
        try { done = (await inTime(chrome.scripting.executeScript({ target: { tabId: id }, files: ['next.js'] })))[0]?.result; }
        catch (e) { if (e instanceof Stopped) throw e; return true; } // it may have been pressed, so wait for new rows
      }
      if (done === true) return true;
      if (performance.now() > until) return false;
      await sleep(PAUSE);
    }
  };
  /** @param {any} raw @param {any[]} rows @param {boolean} last */
  const keep = async (raw, rows, last) => {
    if (whole && !last) return false;
    const { settings, data } = await load();
    const got = await understand(kind, rows, { lang: String(raw.lang), today: today(), symbols: settings.symbols[store] });
    const known = merge(kind, data, got.rows).added.length < got.rows.length;
    if (!last && !known) return false;
    await update((now) => {
      if (!now.settings.auto[store]) throw new Stopped();
      sum.added += put(kind, now.data, got.rows, { day: today(), seen }).added.length;
    });
    sum.unread += got.problems.length;
    for (const a of got.ask) if (!sum.ask.some((x) => x.symbol === a.symbol)) sum.ask.push(a);
    return known;
  };

  try {
    await say();
    let raw = await look((r) => r.found);
    if (raw?.signedOut) return 'signin';
    if (!raw?.found) return 'missing';

    if (kind === 'steam-wishlist') {
      // Steam draws only the part of the list in view, so the parts are collected while scrolling.
      /** @type {Map<string, any>} */ const all = new Map();
      /** @type {Set<number>} */ const have = new Set(); let far = -1;
      const collect = (/** @type {any} */ r) => { for (const n of r.indexes) far = Math.max(far, n); for (const x of r.rows) have.add(x.index); for (const x of r.rows) if (!((all.get(x.app)?.prices.length ?? -1) > x.prices.length)) all.set(x.app, x); seen = all.size; };
      // Rows can be empty for a moment. Rows above the first game are headings.
      const drawn = (/** @type {any} */ r) => r.rows.length > 0 && r.indexes.every((/** @type {number} */ n) => n < r.rows[0].index || r.rows.some((/** @type {any} */ x) => x.index === n));
      collect(raw);
      for (let i = 0; ; i++) {
        if (late(i)) { sum.short = true; break; }
        if (!(await more())) {
          const last = await look(drawn, QUIET);
          if (!last || last.signedOut) sum.short = true; else collect(last);
          break;
        }
        const next = await look(drawn, QUIET);
        if (!next || next.signedOut) { sum.short = true; break; }
        collect(next);
        await say();
      }
      // A place in the list that never showed its game: part of the wishlist is missing.
      have.delete(-1);
      for (let n = Math.min(...have); n <= far; n++) if (!have.has(n)) { sum.short = true; break; }
      await keep(raw, [...all.values()], true);
      return 'ok';
    }

    if (kind === 'steam-history') {
      // One growing list, newest first. After the first time, stop as soon as a saved purchase shows up.
      for (let i = 0; ; i++) {
        seen = raw.rows.length;
        await say();
        if (await keep(raw, raw.rows, false)) return 'ok';
        if (late(i)) { sum.short = true; break; }
        const count = raw.rows.length;
        if (!(await more())) {
          // Normally the end. But if the button is still there and can't be pressed, rows are missing.
          const last = await look(() => true);
          if (last?.found && last.rows.length > count) { raw = last; continue; }
          sum.short = !last?.found || last.more || last.loading; break;
        }
        const next = await look((r) => r.rows.length > count);
        // No new rows and no button either: that was the end. With a button, the list got stuck.
        if (!next?.ready) { sum.short = !next?.found || next.more || next.loading; break; }
        raw = next;
      }
      await keep(raw, raw.rows, true);
      return 'ok';
    }

    // Licenses come in pages. Each page is saved before the next one opens.
    for (let i = 0; ; i++) {
      seen += raw.rows.length;
      await say();
      const known = await keep(raw, raw.rows, true);
      if (known && !whole) break;
      if (late(i)) { sum.short = true; break; }
      const first = JSON.stringify(raw.rows);
      if (!(await more())) {
        // The same second look: a "Next" that is still there means there are more pages.
        const last = await look(() => true);
        if (last?.found && last.rows.length && JSON.stringify(last.rows) !== first) { raw = last; continue; }
        if (!last?.found || last.pages) sum.short = true;
        break;
      }
      const next = await look((r) => r.rows.length > 0 && JSON.stringify(r.rows) !== first);
      if (!next?.ready) { sum.short = true; break; }
      raw = next;
    }
    return 'ok';
  } finally {
    if (!moved) await close(id, store);
    await chrome.storage.session.remove('tab');
  }
}
