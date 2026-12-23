// Everything Spendshelf keeps, in Chrome's local storage on this computer.
// "library" is the encrypted library, "key" opens it, "settings" are your choices.

import { newKey, seal, unseal } from './vault.js';

export const SCHEMA = 1;
export const CONSENT_VERSION = 1;
const LIMIT = 9.5 * 1024 * 1024; // Chrome allows 10 MB

/** @typedef {import('./records.js').Purchase} Purchase */
/** @typedef {import('./records.js').Owned} Owned */
/** @typedef {import('./records.js').Wish} Wish */
/** @typedef {import('./library.js').Rule} Rule */
/** @typedef {import('./pages.js').Store} Store */
/** @typedef {{ day: string, rows: number, added: number }} Read */
/** @typedef {{ schema: number, purchases: Purchase[], owned: Owned[], wishes: Wish[], rules: Rule[], reads: Record<string, Read>, since: string }} Data */
/** @typedef {{ consent: { version: number, day: string } | null, warn: Record<Store, boolean>, auto: Record<Store, boolean>, sync: Partial<Record<Store, Sync>>, symbols: Record<Store, Record<string, string>>, cur: string }} Settings */ // full-only
// store-only: /** @typedef {{ consent: { version: number, day: string } | null, warn: Record<Store, boolean>, symbols: Record<Store, Record<string, string>>, cur: string }} Settings */
/** @typedef {'ok' | 'signin' | 'missing' | 'stopped' | 'failed'} SyncState */ // full-only
/** @typedef {{ at: number, full: number, state: SyncState, added: number, unread: number, short: boolean, ask: { symbol: string, options: string[] }[], tries?: number }} Sync how the last update of a store went. "tries" counts the extra ones after a sign-in */ // full-only

/** @returns {Data} */
export const emptyData = () => ({ schema: SCHEMA, purchases: [], owned: [], wishes: [], rules: [], reads: {}, since: '' });
/** @returns {Settings} */
const emptySettings = () => ({ consent: null, warn: { steam: false }, auto: { steam: false }, sync: {}, symbols: { steam: {} }, cur: '' }); // full-only
// store-only: const emptySettings = () => ({ consent: null, warn: { steam: false }, symbols: { steam: {} }, cur: '' });

export class NewerDataError extends Error {}
export class FullError extends Error {}
export class DamagedError extends Error {}
export class NotAgreedError extends Error {}

/**
 * Bring data from any earlier version up to date. Never throws data away.
 * @param {any} old @returns {Data}
 */
export function upgrade(old) {
  if (!old || typeof old !== 'object') return emptyData();
  if (Number(old.schema) > SCHEMA) throw new NewerDataError('This library was saved by a newer version of Spendshelf.');
  const base = emptyData();
  /** @param {any} v */
  const list = (v) => (Array.isArray(v) ? v : []);
  // Unknown fields are kept, so nothing is lost if a step is missing here.
  return { ...old, schema: SCHEMA, purchases: list(old.purchases), owned: list(old.owned), wishes: list(old.wishes), rules: list(old.rules), reads: old.reads && typeof old.reads === 'object' ? old.reads : base.reads, since: typeof old.since === 'string' ? old.since : '' };
}

/** @returns {Promise<{ data: Data, settings: Settings }>} */
export async function load() {
  const { settings, data } = await read();
  return { settings, data };
}

async function read() {
  const got = await chrome.storage.local.get(['library', 'key', 'data', 'settings']);
  // "data" is how versions before 1.0 saved the library. It is encrypted at the next change.
  let saved = got.data;
  if (got.library !== undefined) {
    try { saved = await unseal(/** @type {string} */ (got.library), /** @type {string} */ (got.key)); } catch { throw new DamagedError('Your saved library is damaged and could not be opened.'); }
  }
  const s = /** @type {any} */ (got.settings ?? {});
  const base = emptySettings();
  return {
    key: typeof got.key === 'string' ? got.key : newKey(),
    data: upgrade(saved),
    // Choices about Epic from before 1.2 are left behind here.
    settings: { ...base, ...s, warn: { steam: s.warn?.steam === true }, auto: { steam: s.auto?.steam === true }, sync: s.sync?.steam ? { steam: s.sync.steam } : {}, symbols: { steam: { ...s.symbols?.steam } } }, // full-only
    // store-only: settings: { ...base, ...s, warn: { steam: s.warn?.steam === true }, symbols: { steam: { ...s.symbols?.steam } } },
  };
}

/**
 * Change saved data. Only one change runs at a time, so the popup and the
 * dashboard cannot overwrite each other.
 * @param {(now: { data: Data, settings: Settings }) => void} change
 */
export function update(change) {
  return navigator.locks.request('spendshelf', async () => {
    const { key, ...now } = await read();
    change(now);
    // A window left open after "Delete all data" must not bring anything back.
    if (!now.settings.consent) throw new NotAgreedError('Spendshelf’s data was deleted. Set it up again first.');
    const library = await seal(now.data, key);
    if (library.length > LIMIT) throw new FullError('Spendshelf has run out of room. Export a backup, then remove data you no longer need.');
    await chrome.storage.local.set({ library, key, settings: now.settings });
    await chrome.storage.local.remove('data');
    return now;
  });
}

/** Removes everything, including your settings and agreement. */
export function deleteAll() {
  return navigator.locks.request('spendshelf', () => chrome.storage.local.clear());
}

/** @param {Settings} settings */
export const agreed = (settings) => settings.consent?.version === CONSENT_VERSION;
