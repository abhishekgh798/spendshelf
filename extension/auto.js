// When automatic updates run (lib/sync.js does the work). Off until a store is connected.
// The Chrome Web Store version of Spendshelf does not contain this file.

import { load, update } from './lib/store.js';
import { SYNC_SITES, signInPage } from './lib/pages.js';
import { sync, closeOld } from './lib/sync.js';

/** @typedef {import('./lib/pages.js').Store} Store */

// When Chrome starts, when the dashboard asks, and after you sign in to a store.
/** @param {'due' | 'asked' | 'signin'} why @param {Store[]} stores */
async function updateAll(why, stores) { for (const s of stores) await sync(s, why).catch(() => {}); }
const STORES = /** @type {Store[]} */ (Object.keys(SYNC_SITES));

chrome.runtime.onStartup.addListener(() => { setTimeout(() => updateAll('due', STORES), 5000); });
chrome.storage.session.onChanged.addListener(({ want }) => {
  const w = /** @type {any} */ (want?.newValue);
  if (w) updateAll(STORES.includes(w.store) ? 'asked' : 'due', STORES.includes(w.store) ? [w.store] : STORES);
});
// Disconnect and "Delete all data" stop an update at once, even on a page that hangs.
chrome.storage.local.onChanged.addListener(async ({ settings }) => {
  if (!settings) return;
  const { running } = /** @type {any} */ (await chrome.storage.session.get('running'));
  if (running && !(/** @type {any} */ (settings.newValue)?.auto?.[running.store])) await closeOld();
});
chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== 'complete' || !tab.url) return;
  const { tab: own, waiting } = /** @type {any} */ (await chrome.storage.session.get(['tab', 'waiting']));
  if (own === tabId) return;
  const store = signInPage(tab.url);
  if (store) { await chrome.storage.session.set({ waiting: store }); return; }
  const at = STORES.find((s) => SYNC_SITES[s].some((site) => tab.url?.startsWith(site.slice(0, -1))));
  if (!at) return;
  const { settings } = await load();
  if (!settings.auto[at]) return;
  if (waiting === at) await chrome.storage.session.remove('waiting');
  await updateAll(waiting === at && settings.sync[at]?.state === 'signin' ? 'signin' : 'due', [at]);
});

// If the permission is taken away anywhere in Chrome, updates stop.
chrome.permissions.onRemoved.addListener(async ({ origins = [] }) => {
  const stop = STORES.filter((s) => SYNC_SITES[s].some((o) => origins.includes(o)));
  if (!stop.length) return;
  const { settings } = await load();
  if (stop.some((s) => settings.auto[s])) await update((now) => { for (const s of stop) now.settings.auto[s] = false; });
});
