// Turns the raw texts from a page into records, and merges them with what is
// already saved. A row that is not fully understood is reported, not guessed.

import { parseDate, numericOrder } from './dates.js';
import { parseMoney, parseNumber, decimals, isCurrency } from './money.js';
import { fingerprint } from './hash.js';
import { norm } from './names.js';

/** @typedef {import('./pages.js').SavedStore} Store */
/** @typedef {'purchase' | 'gift' | 'ingame' | 'refund' | 'topup' | 'market'} Kind */
/** @typedef {{ name: string, refunded?: boolean }} Item */
/** @typedef {{ ref: string | null, match: string, store: Store, date: string, kind: Kind, items: Item[], amount: number, cur: string | null, refunded?: boolean }} Purchase */
/** @typedef {{ match: string, store: Store, name: string, date: string, how: 'store' | 'gift' | 'free' | 'key' | 'other' }} Owned */
/** @typedef {{ day: string, amount: number, cur: string }} PricePoint */
/** @typedef {{ store: Store, key: string, name: string, points: PricePoint[] }} Wish */
/** @typedef {{ reason: string, text: string }} Problem */
/** @typedef {{ lang: string, today: string, symbols: Record<string, string> }} Context */

// Words that show what a row is, in the languages Steam offers most.
// A type that matches nothing here is listed as "not read".
const WORDS = /** @type {[Kind, RegExp][]} */ ([
  ['refund', /refund|chargeback|reembols|devoluci|devoluç|rembours|r[üu]ckerstatt|erstattet|erstattung|rimbors|zwrot|zwrócon|возврат|возвращ|повернен|terugbet|iade|återbet|refusjon|refusion|tilbagebet|palaut|hyvitys|返金|환불|退款|hoàn tiền|คืนเงิน|vrácen/i],
  ['market', /market transaction|community market|mercado|marché|\bmarkt|mercato|rynek|rynku|торгов|ринк|pazar|マーケット|시장|장터|市场|市場/i],
  ['ingame', /in-?\s?game|subscription|recurring|im spiel|spielintern|en el juego|dentro del juego|en jeu|dans le jeu|no jogo|em jogo|in-?gioco|nel gioco|w grze|внутриигров|в игре|oyun içi|en juego|in het spel|i spelet|i spillet|ve hře|herní|pelin sisä|pelinsis|ในเกม|trong trò chơi|ゲーム内|게임 내|인게임|游戏内|遊戲內/i],
  ['gift', /gift|geschenk|regalo|cadeau|presente|\bprenda|prezent|подар|hediye|gåv|\bgave|dáre?k|\blahja|ของขวัญ|quà tặng|ギフト|선물|礼物|禮物/i],
  ['purchase', /purchase|\bpaid\b|completed|einkauf|\bkauf\b|gekauft|compra|acquisto|acquistat|achat|acheté|zakup|покуп|купл|придбан|aankoop|gekocht|satın al|köp|kjøp|køb|\bosto|購入|구매|구입|购买|購買|已购买|nákup|mua hàng|การซื้อ/i],
]);

// Words for something that did not happen, or not yet. Such a row is listed as "not read".
const NOT_DONE = /fail|cancel|declin|reject|pending|\bnot paid|unpaid|abgebroch|storniert|fehlgeschl|abgelehnt|ausstehend|annul|échou|refusé|en attente|rechazad|pendient|recusad|pendent|rifiutat|in attesa|anulowan|odrzucon|oczekuj|отмен|отклон|ожида|скасован|iptal|beklem|キャンセル|失敗|保留|취소|실패|대기|取消|失败|待处理|待處理/i;

/** @param {string} text @returns {Kind | null} */
export function kindOf(text) {
  const t = text.normalize('NFC').replace(/İ/g, 'I'); // JavaScript does not see the Turkish İ as an i
  if (NOT_DONE.test(t)) return null;
  return WORDS.find(([, words]) => words.test(t))?.[0] ?? null;
}

const REASONS = {
  date: 'The date is unclear',
  kind: 'The type of transaction is not one Spendshelf knows',
  name: 'There is no game name',
  currency: 'The currency is not one Spendshelf knows',
  number: 'The amount is unclear',
  empty: 'There is no amount',
};

/** Half of a two-part character (a cut emoji) would break links later, so it is replaced. @param {string} s @returns {string} */
export const whole = (s) => /** @type {any} */ (s).toWellFormed();
// Only a help: the sign of the wallet change shows a top-up in every language.
const WALLET = /wallet credit|guthaben|crédito (?:de|da|para) (?:la |a )?(?:cartera|carteira)|cr[ée]dit.{0,20}porte-?monnaie|credito.{0,20}portafoglio/i;

/** @param {unknown} v @param {number} [max] */
const str = (v, max = 300) => (typeof v === 'string' ? whole(v.slice(0, max)).trim() : '');

/**
 * Same content gives the same text, whatever language the page was in.
 * @param {Omit<Purchase, 'ref' | 'match'>} p
 */
const contentKey = (p) => [p.store, p.date, p.kind, p.items.map((i) => norm(i.name)).sort().join('+'), p.amount, p.cur ?? ''].join('|');

/**
 * Steam's purchase history.
 * @param {any[]} raw
 * @param {Context} ctx
 */
export async function readHistory(raw, ctx) {
  /** @type {Purchase[]} */ const rows = [];
  /** @type {Problem[]} */ const problems = [];
  /** @type {Map<string, string[]>} */ const ask = new Map();
  const order = numericOrder(raw.map((r) => str(r?.date, 60)));

  for (const r of raw) {
    const items = (Array.isArray(r?.items) ? r.items : [])
      .map((/** @type {any} */ i) => ({ name: str(i?.name), ...(i?.refunded === true ? { refunded: true } : {}) })).filter((/** @type {Item} */ i) => i.name);
    const label = [str(r?.date, 60), items.map((/** @type {Item} */ i) => i.name).join(', ').slice(0, 80)].filter(Boolean).join(': ') || 'A row with no text';
    const fail = (/** @type {keyof typeof REASONS} */ why) => { problems.push({ reason: REASONS[why], text: label }); };

    let kind = kindOf(str(r?.type, 80));
    if (!kind) { fail('kind'); continue; }
    if (!items.length) { fail('name'); continue; }
    const date = parseDate(str(r?.date, 60), { lang: ctx.lang, order, today: ctx.today });
    if (!date) { fail('date'); continue; }

    const priceText = str(r?.total, 60);
    const money = parseMoney(priceText, { symbols: ctx.symbols, dollar: 'USD' });
    if (!money.ok) {
      if (money.reason === 'ask') { ask.set(money.symbol, money.options); fail('currency'); } else fail(money.reason);
      continue;
    }

    let refunded = false;
    const sign = str(r?.wallet, 1);
    const credit = items.every((/** @type {Item} */ i) => WALLET.test(i.name));
    if (kind === 'refund' && sign !== '+' && (sign || credit)) { kind = 'topup'; refunded = true; } // a top-up given back: money leaves the wallet
    else if ((kind === 'purchase' && (sign === '+' || credit)) || (kind === 'gift' && sign === '+')) kind = 'topup';
    const body = { store: /** @type {const} */ ('steam'), date, kind, items, amount: money.amount, cur: money.amount === 0 ? null : money.cur, ...(refunded ? { refunded } : {}) };
    const id = str(r?.order, 80);
    rows.push({
      ...body,
      // A purchase and its refund share an order number on Steam, so the kind is part of the fingerprint.
      ref: id ? await fingerprint(`steam|${kind === 'refund' || refunded ? 'refund' : 'order'}|${id}`) : null,
      match: await fingerprint(contentKey(body)),
    });
  }
  return { rows, problems, ask: [...ask].map(([symbol, options]) => ({ symbol, options })) };
}

/** @param {string} how @returns {Owned['how']} */
function acquired(how) {
  if (/gift|guest|geschenk|regalo|cadeau|presente|prezent|подар|ギフト|선물|礼物|禮物/i.test(how)) return 'gift';
  if (/complimentary|free|kostenlos|gratis|gratuit|gratuit|gratuito|bezpłat|бесплат|無料|무료|免费|免費/i.test(how)) return 'free';
  if (/retail|key|cd|code|einzelhandel|clave|clé|chave|klucz|ключ/i.test(how)) return 'key';
  if (/steam store|store|shop|tienda|magasin|loja|negozio|sklep|магазин|ストア|상점|商店/i.test(how)) return 'store';
  return 'other';
}

/** @param {any[]} raw @param {Context} ctx */
export async function readLicenses(raw, ctx) {
  /** @type {Owned[]} */ const rows = [];
  /** @type {Problem[]} */ const problems = [];
  const order = numericOrder(raw.map((r) => str(r?.date, 60)));
  for (const r of raw) {
    const name = str(r?.name);
    const date = parseDate(str(r?.date, 60), { lang: ctx.lang, order, today: ctx.today });
    if (!name || !date) { problems.push({ reason: name ? REASONS.date : REASONS.name, text: [str(r?.date, 60), name.slice(0, 80)].filter(Boolean).join(': ') || 'A row with no text' }); continue; }
    rows.push({ store: 'steam', name, date, how: acquired(str(r?.how, 80)), match: await fingerprint(`steam|license|${date}|${norm(name)}`) });
  }
  return { rows, problems, ask: [] };
}

/** @param {any[]} raw @param {Context} ctx */
export function readWishlist(raw, ctx) {
  /** @type {Wish[]} */ const rows = [];
  /** @type {Problem[]} */ const problems = [];
  /** @type {Map<string, string[]>} */ const ask = new Map();
  for (const r of raw) {
    const name = str(r?.name);
    const app = str(r?.app, 10);
    if (!name || !/^\d{1,10}$/.test(app)) { problems.push({ reason: REASONS.name, text: name || 'A row with no text' }); continue; }
    /** @type {{ amount: number, cur: string }[]} */ const prices = [];
    for (const p of Array.isArray(r?.prices) ? r.prices.slice(0, 12) : []) {
      const m = parseMoney(str(p, 40), { symbols: ctx.symbols, dollar: 'USD' });
      if (m.ok && m.cur) prices.push({ amount: m.amount, cur: m.cur });
      else if (!m.ok && m.reason === 'ask') ask.set(m.symbol, m.options);
    }
    // One price, or the old price followed by a lower one. Anything else is unclear, so no price is kept.
    const last = prices[prices.length - 1];
    const clear = prices.length === 1 || (prices.length === 2 && prices[0].cur === last.cur && last.amount <= prices[0].amount);
    rows.push({ store: 'steam', key: `app:${app}`, name, points: clear ? [{ day: ctx.today, ...last }] : [] });
  }
  return { rows, problems, ask: [...ask].map(([symbol, options]) => ({ symbol, options })) };
}

/**
 * The price on one game page. Steam shows the price twice; both must agree.
 * @param {string} key @param {any} raw @param {Context} ctx
 * @returns {Wish | null}
 */
export function readGame(key, raw, ctx) {
  const name = str(raw?.name);
  if (!name) return null;
  const cur = str(raw?.currency, 3).toUpperCase();
  const number = str(raw?.price, 30);
  /** @type {PricePoint[]} */ let points = [];
  if (isCurrency(cur) && number) {
    const amount = parseNumber(/^\d+\.\d+$/.test(number) ? String(Number(Number(number).toFixed(decimals(cur)))) : number, decimals(cur));
    const seen = parseMoney(str(raw?.shown, 40), { symbols: ctx.symbols, dollar: cur });
    const agrees = !seen.ok || seen.cur === null || (seen.cur === cur && seen.amount === amount);
    if (amount !== null && agrees) points = [{ day: ctx.today, amount, cur }];
  }
  return { store: 'steam', key, name, points };
}

/**
 * Add new purchases. Reading a page twice adds nothing.
 * @param {Purchase[]} saved @param {Purchase[]} incoming
 */
export function mergePurchases(saved, incoming) {
  const all = saved.map((p) => ({ ...p }));
  /** @type {Map<string, number[]>} */ const rows = new Map();
  /** @param {string} key @param {number} i */
  const put = (key, i) => { const l = rows.get(key); if (l) l.push(i); else rows.set(key, [i]); };
  all.forEach((p, i) => { if (p.ref) put(`ref ${p.ref}`, i); else put(`no ref ${p.match}`, i); put(p.match, i); });
  // Each new row is paired with at most one saved row. One order number can have several rows
  // (a refund in two parts, a gift beside a game), so the number alone is not enough.
  /** @type {Set<number>} */ const used = new Set();
  /** @type {Map<Purchase, number>} */ const pair = new Map();
  /** @param {(p: Purchase) => string | null} key @param {(p: Purchase, old: Purchase) => boolean} [fits] */
  const match = (key, fits) => {
    for (const p of incoming) {
      const k = pair.has(p) ? null : key(p);
      const list = k === null ? undefined : rows.get(k);
      if (!list) continue;
      while (list.length && used.has(list[0])) list.shift();
      const i = list.find((n) => !used.has(n) && (!fits || fits(p, all[n])));
      if (i !== undefined) { used.add(i); pair.set(p, i); }
    }
  };
  const byOrder = (/** @type {Purchase} */ p) => (p.ref ? `ref ${p.ref}` : null);
  match(byOrder, (p, old) => p.match === old.match);
  // The page's language can change the names, and even the kind. The amount and date stay.
  match(byOrder, (p, old) => p.amount === old.amount && p.date === old.date);
  // An order is one purchase, whatever its date looks like. Two refunds of the same size can both be real.
  match(byOrder, (p, old) => p.amount === old.amount && p.kind !== 'refund' && old.kind !== 'refund');
  // Without an order number on one side, equal content counts as the same row, one for one.
  match((p) => (p.ref ? `no ref ${p.match}` : p.match));

  /** @type {Purchase[]} */ const added = [];
  let changed = 0;
  for (const p of incoming) {
    const at = pair.get(p);
    if (at === undefined) { all.push({ ...p }); added.push(p); continue; }
    const old = all[at];
    const next = { ...old, ref: old.ref ?? p.ref, items: markRefunds(old.items, p.items), ...(p.refunded || old.refunded ? { refunded: true } : {}) };
    if (JSON.stringify(next) !== JSON.stringify(old)) { all[at] = next; if (next.ref === old.ref) changed++; }
  }
  return { all, added, changed, same: incoming.length - added.length - changed };
}

/**
 * Copies refund marks to the saved items: by name, or by place when the page's language changed the names.
 * @param {Item[]} saved @param {Item[]} seen
 */
function markRefunds(saved, seen) {
  if (!seen.some((x) => x.refunded)) return saved;
  const names = saved.map((x) => norm(x.name));
  /** @type {Set<number>} */ const taken = new Set();
  /** @type {Set<number>} */ const marked = new Set();
  /** @param {Item} x @param {number} i */
  const pick = (x, i) => { taken.add(i); if (x.refunded) marked.add(i); };
  const left = seen.map((x, place) => ({ x, place })).filter(({ x }) => {
    const n = norm(x.name);
    const free = names.flatMap((name, i) => (name === n && !taken.has(i) ? [i] : []));
    const i = free.find((j) => !!saved[j].refunded === !!x.refunded) ?? free[0];
    if (i !== undefined) pick(x, i);
    return i === undefined;
  });
  for (const { x, place } of left) if (place < saved.length && !taken.has(place)) pick(x, place);
  return saved.map((x, i) => (marked.has(i) ? { ...x, refunded: true } : x));
}

/** @param {Owned[]} saved @param {Owned[]} incoming */
export function mergeOwned(saved, incoming) {
  const known = new Set(saved.map((o) => o.match));
  const added = incoming.filter((o) => !known.has(o.match) && known.add(o.match));
  return { all: [...saved, ...added], added, changed: 0, same: incoming.length - added.length };
}

const MAX_POINTS = 400;

/**
 * One price per day and currency: the latest reading of that day wins.
 * @param {Wish[]} saved @param {Wish[]} incoming
 * @param {boolean} [keep] for a backup: what is already saved wins instead
 */
export function mergeWishes(saved, incoming, keep = false) {
  const all = saved.map((w) => ({ ...w, points: [...w.points] }));
  const at = new Map(all.map((w, i) => [`${w.store}|${w.key}`, i]));
  /** @type {Wish[]} */ const added = [];
  let changed = 0;
  for (const w of incoming) {
    const i = at.get(`${w.store}|${w.key}`);
    if (i === undefined) {
      at.set(`${w.store}|${w.key}`, all.push({ ...w, points: [...w.points] }) - 1);
      added.push(w);
      continue;
    }
    const before = JSON.stringify(all[i]);
    const [first, second] = keep ? [all[i].points, w.points] : [w.points, all[i].points];
    const days = new Set(first.map((p) => p.day + p.cur));
    const points = first.concat(second.filter((p) => !days.has(p.day + p.cur))).sort((a, b) => a.day.localeCompare(b.day));
    all[i] = { ...all[i], name: keep ? all[i].name : w.name || all[i].name, points: trim(points) };
    if (JSON.stringify(all[i]) !== before) changed++;
  }
  return { all, added, changed, same: incoming.length - added.length - changed };
}

/** Very long price lists drop their oldest entries, but never the lowest price. @param {PricePoint[]} points */
function trim(points) {
  if (points.length <= MAX_POINTS) return points;
  const keep = new Set(lowest(points).values());
  const extra = points.length - MAX_POINTS;
  let dropped = 0;
  return points.filter((p) => keep.has(p) || dropped >= extra || !++dropped);
}

/** Lowest price seen, for each currency. @param {PricePoint[]} points @returns {Map<string, PricePoint>} */
export function lowest(points) {
  /** @type {Map<string, PricePoint>} */ const low = new Map();
  for (const p of points) { const l = low.get(p.cur); if (!l || p.amount < l.amount) low.set(p.cur, p); }
  return low;
}
