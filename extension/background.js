// The background worker. It opens the welcome page after install. Only if you turn them on,
// it marks the toolbar icon on game pages you own. It never sends anything.

import { load, update, agreed } from './lib/store.js';
import { WARN_SITES, detect } from './lib/pages.js';
import { checkTab, headline } from './lib/check.js';
import './auto.js'; // full-only

/** @typedef {import('./lib/pages.js').Store} Store */

// Scripts running inside web pages cannot open the saved library.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
});

/** @type {Map<number, number>} */
const turn = new Map();

/** @param {number} tabId */
async function clearMark(tabId) {
  await chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
  await chrome.action.setTitle({ tabId, title: 'Spendshelf' }).catch(() => {});
}

chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  // Without your permission for the site, Chrome hides the address and we stop here.
  if (!tab.url || (!change.url && !change.title && !change.status)) return;
  const mine = (turn.get(tabId) ?? 0) + 1;
  turn.set(tabId, mine);
  // Your agreement and your choice come first. Until then the address is not looked at.
  const { settings } = /** @type {{ settings?: import('./lib/store.js').Settings }} */ (await chrome.storage.local.get('settings'));
  if (!settings || !agreed(settings) || settings.warn?.steam !== true) return;
  if (change.url) { await clearMark(tabId); return; }
  if (detect(tab.url)?.kind !== 'steam-game') return;

  const { data } = await load();
  const now = await chrome.tabs.get(tabId).catch(() => null);
  if (!now || turn.get(tabId) !== mine) return;
  const found = checkTab(now, data);
  if (!found?.hits.length) { await clearMark(tabId); return; }
  await chrome.action.setBadgeBackgroundColor({ tabId, color: '#ffd166' }).catch(() => {});
  await chrome.action.setBadgeTextColor({ tabId, color: '#15273b' }).catch(() => {});
  await chrome.action.setBadgeText({ tabId, text: found.hits[0].level === 'same' ? 'OWN' : '?' }).catch(() => {});
  await chrome.action.setTitle({ tabId, title: `Spendshelf: ${headline(found.hits)}` }).catch(() => {});
});

// Turning warnings off, or deleting all data, removes the marks that are still showing.
chrome.storage.local.onChanged.addListener(async ({ settings }) => {
  const on = (/** @type {any} */ s) => s?.warn?.steam === true;
  if (!on(settings?.oldValue) || on(settings?.newValue)) return;
  for (const tab of await chrome.tabs.query({})) if (tab.id !== undefined) await clearMark(tab.id);
});

chrome.tabs.onRemoved.addListener((tabId) => { turn.delete(tabId); });

// If the permission is taken away anywhere in Chrome, the setting follows.
chrome.permissions.onRemoved.addListener(async ({ origins = [] }) => {
  const off = /** @type {Store[]} */ (Object.keys(WARN_SITES)).filter((s) => origins.includes(WARN_SITES[s]));
  if (!off.length) return;
  const { settings } = await load();
  if (off.some((s) => settings.warn[s])) await update((now) => { for (const s of off) now.settings.warn[s] = false; });
  for (const tab of await chrome.tabs.query({})) if (tab.id !== undefined) await clearMark(tab.id);
});
