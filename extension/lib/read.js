// From the raw texts of a page to records in the library.

import { readHistory, readLicenses, readWishlist, mergePurchases, mergeOwned, mergeWishes } from './records.js';

/** @typedef {import('./pages.js').PageKind} PageKind */
/** @typedef {import('./store.js').Data} Data */

/** Copies the listed texts from the page in this tab. @param {number} tabId */
export async function runReader(tabId) {
  const [result] = await chrome.scripting.executeScript({ target: { tabId }, files: ['reader.js'] });
  const raw = /** @type {any} */ (result?.result);
  if (!raw || raw.v !== 1 || !Array.isArray(raw.rows)) throw new Error('The page gave no answer');
  return raw;
}

/**
 * @param {PageKind} kind @param {any[]} rows @param {import('./records.js').Context} ctx
 * @returns {Promise<{ rows: any[], problems: import('./records.js').Problem[], ask: { symbol: string, options: string[] }[] }>}
 */
export async function understand(kind, rows, ctx) {
  return kind === 'steam-licenses' ? readLicenses(rows, ctx) : kind === 'steam-wishlist' ? readWishlist(rows, ctx) : readHistory(rows, ctx);
}

/** What the library would become. Nothing is changed. @param {PageKind} kind @param {Data} data @param {any[]} rows */
export const merge = (kind, data, rows) => (kind === 'steam-licenses' ? mergeOwned(data.owned, rows) : kind === 'steam-wishlist' ? mergeWishes(data.wishes, rows) : mergePurchases(data.purchases, rows));

/** Puts the rows in the library. @param {PageKind} kind @param {Data} data @param {any[]} rows @param {{ day: string, seen: number }} read */
export function put(kind, data, rows, { day, seen }) {
  const done = merge(kind, data, rows);
  if (kind === 'steam-licenses') data.owned = /** @type {any} */ (done.all);
  else if (kind === 'steam-wishlist') data.wishes = /** @type {any} */ (done.all);
  else data.purchases = /** @type {any} */ (done.all);
  data.since ||= day;
  data.reads[kind] = { day, rows: seen, added: done.added.length };
  return done;
}
