// Answers built from the saved records: what do I own, what did I spend,
// and do I already have this game?

import { nameKey, compareNames, isExtra, tidy } from './names.js';

/** @typedef {import('./records.js').Purchase} Purchase */
/** @typedef {import('./records.js').Owned} Owned */
/** @typedef {import('./pages.js').SavedStore} Store */
/** @typedef {{ page: string, own: string, same: boolean, label: string }} Rule a correction made by the person */
/** @typedef {{ name: string, store: Store, date: string, paid: { amount: number, cur: string | null, estimate: boolean } | null, key: import('./names.js').NameKey }} Game */

const NOT_A_GAME = /wallet credit|steam wallet|gift card|guthaben|digital gift/i;

/**
 * One line per game and store.
 * @param {Purchase[]} purchases @param {Owned[]} owned @returns {Game[]}
 */
export function games(purchases, owned) {
  /** @type {Map<string, Game>} */ const map = new Map();
  /** @type {Map<string, string>} */ const refunded = new Map();
  /** @param {Store} store @param {string} name @param {string} date @param {Game['paid']} paid */
  const put = (store, name, date, paid) => {
    const key = nameKey(name);
    const id = `${store}|${key.full}`;
    const old = map.get(id);
    if (!old) map.set(id, { name: tidy(name), store, date, paid, key });
    else {
      if (date < old.date) old.date = date;
      if (paid && (!old.paid || (old.paid.estimate && !paid.estimate))) old.paid = paid;
    }
  };
  for (const p of purchases) {
    if (p.kind !== 'purchase') continue; // gifts went to someone else; in-game items are not games
    const list = p.items.filter((i) => !NOT_A_GAME.test(i.name));
    for (const item of list) {
      if (p.refunded || item.refunded) { refunded.set(`${p.store}|${nameKey(item.name).full}`, p.date); continue; }
      const alone = p.items.length === 1;
      put(p.store, item.name, p.date, { amount: alone ? p.amount : Math.round(p.amount / p.items.length), cur: p.cur, estimate: !alone && p.amount > 0 });
    }
  }
  for (const o of owned) {
    const id = `${o.store}|${nameKey(o.name).full}`;
    // A licence from the day of a purchase that was later refunded is not proof of owning it.
    if (!map.has(id) && refunded.get(id) === o.date) continue;
    put(o.store, o.name, o.date, o.how === 'free' ? { amount: 0, cur: null, estimate: false } : null);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
}

/**
 * Do I have this game already? Corrections made by the person come first.
 * @param {string} name @param {Game[]} list @param {Rule[]} [rules]
 */
export function findOwned(name, list, rules = []) {
  const key = nameKey(name);
  /** @type {{ game: Game, level: 'same' | 'maybe' }[]} */ const hits = [];
  if (!key.full) return hits;
  const mine = new Map(rules.filter((r) => r.page === key.full).map((r) => [r.own, r.same]));
  for (const game of list) {
    const rule = mine.get(game.key.full);
    const level = rule !== undefined ? (rule ? 'same' : null) : compareNames(key, game.key);
    if (level) hits.push({ game, level });
  }
  return hits.sort((a, b) => (a.level === b.level ? 0 : a.level === 'same' ? -1 : 1));
}

/** Does this row count as money spent? @param {Purchase} p @returns {number} 1 adds, -1 takes away, 0 is left out */
export const effect = (p) => (p.refunded || p.kind === 'topup' || p.kind === 'market' ? 0 : p.kind === 'refund' ? -1 : 1);

/** Everything in this purchase was refunded. Steam lists the money back in its own row. @param {Purchase} p */
export const undone = (p) => !!p.refunded || (p.kind !== 'refund' && p.items.every((i) => i.refunded));

/**
 * Totals for one currency. Currencies are never added together.
 * @param {Purchase[]} purchases @param {string} cur
 */
export function spending(purchases, cur) {
  const rows = purchases.filter((p) => p.cur === cur);
  /** @type {Map<string, { steam: number, epic: number, total: number, count: number, items: Purchase[] }>} */ const years = new Map();
  const sum = { steam: 0, epic: 0, total: 0, count: 0, refunds: 0, refundCount: 0, topups: 0 };
  for (const p of rows) {
    if (p.kind === 'topup') { sum.topups += p.refunded ? -p.amount : p.amount; continue; }
    if (p.refunded || p.kind === 'refund') { sum.refunds += p.amount; sum.refundCount++; }
    const sign = effect(p);
    if (!sign) continue;
    const year = p.date.slice(0, 4);
    const y = years.get(year) ?? { steam: 0, epic: 0, total: 0, count: 0, items: [] };
    y[p.store] += sign * p.amount; y.total += sign * p.amount;
    sum[p.store] += sign * p.amount; sum.total += sign * p.amount;
    if (sign > 0 && !undone(p)) { y.count++; sum.count++; }
    y.items.push(p);
    years.set(year, y);
  }
  return { ...sum, years: [...years].sort((a, b) => b[0].localeCompare(a[0])).map(([year, y]) => ({ year, ...y })) };
}

/** Currencies in use, the most used first. @param {Purchase[]} purchases */
export function currencies(purchases) {
  /** @type {Map<string, number>} */ const n = new Map();
  for (const p of purchases) if (p.cur && effect(p)) n.set(p.cur, (n.get(p.cur) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

export { isExtra };
