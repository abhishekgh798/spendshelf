// Backup files. An import is untrusted: every field is checked and rebuilt, and
// anything unknown is left out.

import { isCurrency } from './money.js';
import { SCHEMA } from './store.js';
import { whole } from './records.js';

/** @typedef {import('./store.js').Data} Data */

export const MAX_FILE = 20 * 1024 * 1024; // larger than any library Chrome lets us save
const MAX_ROWS = 50000;
const MAX_RULES = 2000;
const KINDS = new Set(['purchase', 'gift', 'ingame', 'refund', 'topup', 'market']);
const HOW = new Set(['store', 'gift', 'free', 'key', 'other']);
const PAGES = new Set(['steam-history', 'steam-licenses', 'steam-wishlist', 'epic-history']);

/** @param {Data} data @param {string} day */
export function makeBackup(data, day) {
  return JSON.stringify({ app: 'spendshelf', schema: SCHEMA, exported: day, purchases: data.purchases, owned: data.owned, wishes: data.wishes, rules: data.rules, reads: data.reads, since: data.since });
}

/** @param {unknown} v @param {number} [max] */
const text = (v, max = 300) => (typeof v === 'string' && v.trim() && v.length <= max ? whole(v.trim()) : null);
/** @param {unknown} v */
const day = (v) => (typeof v === 'string' && /^20\d\d-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v && Date.parse(v) < Date.now() + 36e5 * 36 ? v : null);
/** @param {unknown} v */
const hash = (v) => (typeof v === 'string' && /^[0-9a-f]{32}$/.test(v) ? v : null);
/** @param {unknown} v */
const store = (v) => /** @type {import('./pages.js').SavedStore | null} */ (v === 'steam' || v === 'epic' ? v : null);
/** @param {unknown} v */
const amount = (v) => (Number.isSafeInteger(v) && /** @type {number} */ (v) >= 0 ? /** @type {number} */ (v) : null);

/**
 * @param {string} file
 * @returns {{ ok: true, data: Data, skipped: number } | { ok: false, message: string }}
 */
export function readBackup(file) {
  /** @param {string} message */
  const no = (message) => /** @type {const} */ ({ ok: false, message });
  if (file.length > MAX_FILE) return no('This file is too large to be a Spendshelf backup.');
  /** @type {any} */ let raw;
  try { raw = JSON.parse(file.replace(/^\uFEFF/, '')); } catch { return no('This file is not a Spendshelf backup.'); }
  if (!raw || typeof raw !== 'object' || raw.app !== 'spendshelf') return no('This file is not a Spendshelf backup.');
  if (!Number.isInteger(raw.schema) || raw.schema < 1) return no('This backup is damaged.');
  if (raw.schema > SCHEMA) return no('This backup is from a newer version of Spendshelf. Update Spendshelf first.');

  let skipped = 0;
  /** @template T @param {unknown} list @param {(r: any) => T | null} read @param {number} [max] @returns {T[]} */
  const rows = (list, read, max = MAX_ROWS) => {
    if (!Array.isArray(list)) return [];
    /** @type {T[]} */ const out = [];
    for (const r of list.slice(0, max)) {
      const ok = r && typeof r === 'object' ? read(r) : null;
      if (ok) out.push(ok); else skipped++;
    }
    skipped += Math.max(0, list.length - max);
    return out;
  };

  const purchases = rows(raw.purchases, (r) => {
    const items = (Array.isArray(r.items) ? r.items.slice(0, 200) : []).map((/** @type {any} */ i) => ({ name: text(i?.name) ?? '', ...(i?.refunded === true ? { refunded: true } : {}) })).filter((/** @type {any} */ i) => i.name);
    const [s, d, m, a] = [store(r.store), day(r.date), hash(r.match), amount(r.amount)];
    if (!s || !d || !m || a === null || !KINDS.has(r.kind) || !items.length || !(a === 0 ? r.cur === null || isCurrency(r.cur) : isCurrency(r.cur))) return null;
    return { ref: hash(r.ref), match: m, store: s, date: d, kind: r.kind, items, amount: a, cur: r.cur, ...(r.refunded === true ? { refunded: true } : {}) };
  });
  const owned = rows(raw.owned, (r) => {
    const [s, d, m, n] = [store(r.store), day(r.date), hash(r.match), text(r.name)];
    return s && d && m && n && HOW.has(r.how) ? { match: m, store: s, name: n, date: d, how: r.how } : null;
  });
  const wishes = rows(raw.wishes, (r) => {
    const [s, n] = [store(r.store), text(r.name)];
    const key = typeof r.key === 'string' && /^(?:(?:app|sub|bundle):\d{1,10}|(?:p|bundles):[a-z0-9][a-z0-9-]{0,150})$/.test(r.key) ? r.key : null;
    if (!s || !n || !key) return null;
    const points = (Array.isArray(r.points) ? r.points.slice(0, 400) : []).flatMap((/** @type {any} */ p) => {
      const [d, a] = [day(p?.day), amount(p?.amount)];
      return d && a !== null && isCurrency(p?.cur) ? [{ day: d, amount: a, cur: p.cur }] : [];
    });
    return { store: s, key, name: n, points };
  });
  const rules = rows(raw.rules, (r) => {
    const [page, own, label] = [text(r.page), text(r.own), text(r.label, 700)];
    return page && own && label && typeof r.same === 'boolean' ? { page, own, same: r.same, label } : null;
  }, MAX_RULES);
  /** @type {Data['reads']} */ const reads = {};
  if (raw.reads && typeof raw.reads === 'object') {
    for (const [k, r] of Object.entries(raw.reads)) {
      const [d, n, a] = [day(r?.day), amount(r?.rows), amount(r?.added)];
      if (PAGES.has(k) && d && n !== null && a !== null) reads[k] = { day: d, rows: n, added: a };
    }
  }
  if (!purchases.length && !owned.length && !wishes.length) return no('There is nothing in this file to import.');
  return { ok: true, skipped, data: { schema: SCHEMA, purchases, owned, wishes, rules, reads, since: day(raw.since) ?? '' } };
}
