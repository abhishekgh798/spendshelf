import test from 'node:test';
import assert from 'node:assert/strict';
import { readHistory, readLicenses, readWishlist, readGame, mergePurchases, mergeOwned, mergeWishes, lowest, kindOf } from '../../extension/lib/records.js';
import { games, findOwned, spending, currencies } from '../../extension/lib/library.js';

const ctx = { lang: 'en', today: '2026-12-23', symbols: {} };
const row = (o = {}) => ({ date: '12 Jun, 2024', items: [{ name: 'Rustwater Junction', refunded: false }], type: 'Purchase', total: '₹ 1,499', wallet: '', order: '1234567890123456789', ...o });
/** As saved by versions before 1.2, which also read Epic. */
const epic = (o = {}) => ({ ref: 'a'.repeat(32), match: 'b'.repeat(32), store: 'epic', date: '2024-06-12', kind: 'purchase', items: [{ name: 'Orbit Farmhand' }], amount: 44900, cur: 'INR', ...o });

test('Steam rows become the right kinds', async () => {
  const { rows, problems } = await readHistory([
    row(), row({ type: 'Gift Purchase', order: '2000000' }), row({ type: 'In-Game Purchase', order: '3000000' }), row({ type: 'Refund', order: '1234567890123456789' }), row({ wallet: '+', items: [{ name: 'Purchased ₹ 1,000 Wallet Credit' }], order: '4000000' }), row({ type: 'Market Transaction', order: '5000000' }),
  ], ctx);
  assert.deepEqual(rows.map((r) => r.kind), ['purchase', 'gift', 'ingame', 'refund', 'topup', 'market']);
  assert.equal(problems.length, 0);
  assert.notEqual(rows[0].ref, rows[3].ref, 'a refund does not replace its purchase');
});

test('order numbers are never kept, only a fingerprint', async () => {
  const { rows } = await readHistory([row()], ctx);
  assert.match(rows[0].ref, /^[0-9a-f]{32}$/);
  assert.ok(!JSON.stringify(rows).includes('1234567890123456789'));
});

test('types in other languages', () => {
  for (const [t, k] of [['Einkauf', 'purchase'], ['Rückerstattung', 'refund'], ['Compra', 'purchase'], ['Reembolso', 'refund'], ['Achat', 'purchase'], ['Remboursement', 'refund'], ['Покупка', 'purchase'], ['Возврат', 'refund'], ['購入', 'purchase'], ['返金', 'refund'], ['购买', 'purchase'], ['退款', 'refund'], ['Zakup', 'purchase'], ['Compra de regalo', 'gift'], ['Compra en el juego', 'ingame']]) assert.equal(kindOf(t), k, t);
  assert.equal(kindOf('Zorgblat'), null);
});

test('an unknown type, date, currency or amount is reported and not saved', async () => {
  const { rows, problems, ask } = await readHistory([row({ type: 'Zorgblat' }), row({ date: '03/04/2024' }), row({ total: 'XYZ 5' }), row({ total: '' }), row({ items: [] }), row({ total: '¥ 100' }), null, 5, {}], ctx);
  assert.equal(rows.length, 0);
  assert.equal(problems.length, 9);
  assert.deepEqual(ask.map((a) => a.symbol), ['¥']);
});

test('what was saved from Epic before 1.2 is kept, counted, and still found', async () => {
  const saved = [epic(), epic({ ref: 'c'.repeat(32), match: 'd'.repeat(32), refunded: true })];
  const { rows } = await readHistory([row(), row({ items: [{ name: 'Orbit Farmhand' }], order: '555555' })], ctx);
  const m = mergePurchases(saved, rows);
  assert.equal(m.added.length, 2, 'the same game bought on Steam is a purchase of its own');
  assert.deepEqual(m.all.slice(0, 2), saved);
  const s = spending(m.all, 'INR');
  assert.deepEqual([s.epic, s.steam, s.total], [44900, 299800, 344700]);
  assert.deepEqual(findOwned('Orbit Farmhand', games(m.all, [])).map((h) => h.game.store).sort(), ['epic', 'steam']);
});

test('reading the same page twice adds nothing', async () => {
  const { rows } = await readHistory([row(), row({ order: '222222' }), row({ order: '' }), row({ order: '' })], ctx);
  const once = mergePurchases([], rows);
  assert.equal(once.added.length, 4, 'two equal rows without order numbers are two purchases');
  const twice = mergePurchases(once.all, rows);
  assert.deepEqual([twice.added.length, twice.changed, twice.same, twice.all.length], [0, 0, 4, 4]);
});

test('the same page in another language adds nothing', async () => {
  const a = await readHistory([row({ order: '' })], ctx);
  const b = await readHistory([row({ order: '', date: '12. Juni 2024', type: 'Einkauf', total: '1.499,00 ₹' })], { ...ctx, lang: 'de' });
  assert.equal(mergePurchases(a.rows, b.rows).added.length, 0);
});

test('if a store stops showing order numbers, nothing is doubled', async () => {
  const withRef = (await readHistory([row()], ctx)).rows;
  const without = (await readHistory([row({ order: '' })], ctx)).rows;
  assert.equal(mergePurchases(withRef, without).added.length, 0);
  const back = mergePurchases(without, withRef);
  assert.equal(back.added.length, 0);
  assert.equal(back.all[0].ref, withRef[0].ref);
});

test('a later refund updates the saved order', async () => {
  const s = mergePurchases((await readHistory([row()], ctx)).rows, (await readHistory([row({ items: [{ name: 'Rustwater Junction', refunded: true }] })], ctx)).rows);
  assert.equal(s.changed, 1);
  assert.equal(games(s.all, []).length, 0);
});

test('merging does not change the lists it was given', async () => {
  const saved = (await readHistory([row()], ctx)).rows;
  const copy = structuredClone(saved);
  mergePurchases(saved, (await readHistory([row({ items: [{ name: 'Rustwater Junction', refunded: true }] })], ctx)).rows);
  assert.deepEqual(saved, copy);
});

test('totals: refunds off, top-ups and market out, currencies apart', async () => {
  const { rows } = await readHistory([row({ order: '10000' }), row({ order: '20000', date: '1 Jan, 2025', total: '₹ 500' }), row({ order: '20000', type: 'Refund', date: '3 Jan, 2025', total: '₹ 500' }), row({ order: '30000', wallet: '+', total: '₹ 9,999' }), row({ order: '40000', type: 'Market Transaction' }), row({ order: '50000', total: '€9,99' }), row({ order: '60000', type: 'Gift Purchase', total: '₹ 1' })], ctx);
  const s = spending(rows, 'INR');
  assert.deepEqual([s.total, s.count, s.refunds, s.topups, s.years.map((y) => [y.year, y.total])], [150000, 3, 50000, 999900, [['2025', 0], ['2024', 150000]]]);
  assert.equal(spending(rows, 'EUR').total, 999);
  assert.deepEqual(currencies(rows), ['INR', 'EUR']);
});

test('bundle: one real total, shares are estimates', async () => {
  const { rows } = await readHistory([row({ items: ['A Quiet Maze', 'Clockwork Hill', 'Tide Tables'].map((name) => ({ name })), total: '₹ 1,000' })], ctx);
  const g = games(rows, []);
  assert.equal(g.length, 3);
  assert.deepEqual(g[0].paid, { amount: 33333, cur: 'INR', estimate: true });
  assert.equal(spending(rows, 'INR').total, 100000);
});

test('owning: gifts for others, in-game items and refunds are not owned; licences are', async () => {
  const { rows } = await readHistory([row({ type: 'Gift Purchase', items: [{ name: 'Gifted Game' }], order: '10001' }), row({ type: 'In-Game Purchase', items: [{ name: 'Online Game' }], order: '10002' }), row({ items: [{ name: 'Refunded Game', refunded: true }], order: '10003' })], ctx);
  const lic = (await readLicenses([{ date: '12 Jun, 2024', name: 'Refunded Game', how: 'Steam Store' }, { date: '5 May, 2022', name: 'Free Thing', how: 'Complimentary' }, { date: '1 May, 2022', name: 'Key Game', how: 'Retail' }], ctx)).rows;
  const g = games(rows, lic);
  assert.deepEqual(g.map((x) => x.name), ['Free Thing', 'Key Game']);
  assert.deepEqual(lic.map((l) => l.how), ['store', 'free', 'key']);
  assert.equal(mergeOwned(lic, lic).added.length, 0);
});

test('the duplicate check, and corrections by the person', async () => {
  const g = games([epic()], []);
  assert.equal(findOwned('Orbit Farmhand™', g)[0].level, 'same');
  assert.equal(findOwned('Orbit Farmhand Deluxe Edition', g)[0].level, 'maybe');
  assert.equal(findOwned('Orbit Farmhand 2', g).length, 0);
  const rule = (page, same) => [{ page, own: 'orbitfarmhand', same, label: 'x' }];
  assert.equal(findOwned('Orbit Farmhand', g, rule('orbitfarmhand', false)).length, 0);
  assert.equal(findOwned('Orbit Farmhand Deluxe Edition', g, rule('orbitfarmhanddeluxeedition', true))[0].level, 'same');
});

test('wishlist prices: current price only when it is clear', () => {
  const { rows } = readWishlist([
    { app: '10', name: 'Fjord Mechanic', prices: ['₹ 1,299'] }, { app: '11', name: 'Storm Museum', prices: ['-50%', '₹ 900', '₹ 450', '3 Dec, 2026'] }, { app: '12', name: 'Odd', prices: ['₹ 450', '₹ 900'] }, { app: '13', name: 'Soon', prices: [] }, { app: 'x', name: 'Bad', prices: [] },
  ], ctx);
  assert.deepEqual(rows.map((r) => r.points[0]?.amount ?? null), [129900, 45000, null, null]);
});

test('wishlist history: one price a day, lowest kept', () => {
  const w = (day, amount) => ({ store: 'steam', key: 'app:1', name: 'A', points: [{ day, amount, cur: 'INR' }] });
  let all = [];
  for (const x of [w('2026-12-01', 500), w('2026-12-02', 300), w('2026-12-03', 700), w('2026-12-03', 650)]) all = mergeWishes(all, [x]).all;
  assert.deepEqual(all[0].points.map((p) => p.amount), [500, 300, 650]);
  assert.equal(lowest(all[0].points).get('INR').day, '2026-12-02');
  for (let i = 0; i < 600; i++) all = mergeWishes(all, [w(new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10), 1000 + i)]).all;
  assert.equal(all[0].points.length, 400);
  assert.equal(lowest(all[0].points).get('INR').amount, 300, 'the lowest price is never dropped');
});

test('game page: price must agree with the one shown', () => {
  const g = (o) => readGame('app:1', { name: 'A', price: '102', currency: 'INR', shown: '₹ 102', ...o }, ctx)?.points[0]?.amount ?? null;
  assert.equal(g({}), 10200);
  assert.equal(g({ shown: '₹ 509' }), null);
  assert.equal(g({ price: '148.75', shown: '' }), 14875);
  assert.equal(g({ price: '19,99', currency: 'EUR', shown: '19,99€' }), 1999);
  assert.equal(g({ price: '0', shown: 'Free To Play' }), 0);
  assert.equal(g({ price: '', shown: '' }), null);
  assert.equal(g({ currency: 'ZZZ' }), null);
});

test('5,000 rows are read and merged quickly', async () => {
  const raw = Array.from({ length: 5000 }, (_, i) => row({ order: String(10 ** 9 + i), items: [{ name: `Game number ${i}` }] }));
  const t = performance.now();
  const { rows } = await readHistory(raw, ctx);
  const all = mergePurchases(mergePurchases([], rows).all, rows).all;
  const g = games(all, []);
  findOwned('Game number 4999', g);
  const ms = performance.now() - t;
  assert.equal(g.length, 5000);
  assert.ok(ms < 3000, `${Math.round(ms)} ms`);
});

test('one order number with several rows keeps every row', async () => {
  const part = (total, o = {}) => row({ order: '555555', total, ...o });
  const { rows } = await readHistory([part('₹ 1,000'), part('₹ 400', { type: 'Refund' }), part('₹ 600', { type: 'Refund' })], ctx);
  const m = mergePurchases([], rows);
  assert.equal(m.added.length, 3);
  assert.equal(spending(m.all, 'INR').total, 0);
  const again = mergePurchases(m.all, rows);
  assert.deepEqual([again.added.length, again.changed, again.same], [0, 0, 3]);
  const gift = mergePurchases([], (await readHistory([part('₹ 1,000'), part('₹ 300', { type: 'Gift Purchase' })], ctx)).rows);
  assert.equal(spending(gift.all, 'INR').total, 130000);
  const twice = mergePurchases([], (await readHistory([part('₹ 1,000'), part('₹ 500', { type: 'Refund' }), part('₹ 500', { type: 'Refund' })], ctx)).rows);
  assert.equal(spending(twice.all, 'INR').total, 0, 'two equal part refunds are both real');
  // A part refund that appears later is new, and the first one is not added again.
  const later = mergePurchases(mergePurchases([], rows.slice(0, 2)).all, rows);
  assert.deepEqual([later.added.length, spending(later.all, 'INR').total], [1, 0]);
});

test('the same order with a translated name is still one purchase', async () => {
  const a = (await readHistory([row()], ctx)).rows;
  const b = (await readHistory([row({ items: [{ name: 'ラストウォーター' }], type: '購入', date: '2024年6月12日', total: '₹ 1,499' })], { ...ctx, lang: 'ja' })).rows;
  assert.equal(b.length, 1);
  assert.equal(mergePurchases(a, b).added.length, 0);
});

test('a refunded wallet top-up changes nothing you spent', async () => {
  const credit = [{ name: 'Purchased ₹ 1,000 Wallet Credit' }];
  for (const wallet of ['-', '−', '']) {
    const { rows } = await readHistory([row({ items: credit, wallet: '+', total: '₹ 1,000', order: '71000' }), row({ items: credit, type: 'Refund', wallet, total: '₹ 1,000', order: '71000' }), row({ order: '72000', total: '₹ 200' })], ctx);
    const s = spending(mergePurchases([], rows).all, 'INR');
    assert.deepEqual([s.total, s.topups, s.refundCount, s.count], [20000, 0, 0, 1], `sign “${wallet}”`);
  }
  // A game refunded to the wallet is a normal refund.
  const { rows } = await readHistory([row({ order: '73000' }), row({ order: '73000', type: 'Refund', wallet: '+' })], ctx);
  assert.equal(spending(rows, 'INR').total, 0);
});

test('things that did not happen are not counted', () => {
  for (const t of ['Purchase failed', 'Purchase cancelled', 'Purchase Pending', 'Not paid', 'Refund declined', 'Storniert', 'Отменено']) assert.equal(kindOf(t), null, t);
});

test('a gift card you received is not spending', async () => {
  const { rows } = await readHistory([row({ type: 'Gift Card', wallet: '+' })], ctx);
  assert.equal(rows[0].kind, 'topup');
});

test('importing a backup keeps your own prices and names', () => {
  const w = (name, day, amount) => ({ store: 'steam', key: 'app:1', name, points: [{ day, amount, cur: 'INR' }] });
  const m = mergeWishes([w('Mine', '2026-12-02', 500)], [w('Theirs', '2026-12-02', 1), w('Theirs', '2026-11-01', 700)], true);
  assert.equal(m.all[0].name, 'Mine');
  assert.deepEqual(m.all[0].points.map((p) => p.amount), [700, 500]);
});

test('40,000 games and thousands of corrections stay quick to search', () => {
  const list = games(Array.from({ length: 40000 }, (_, i) => ({ ref: null, match: String(i), store: 'steam', date: '2024-01-01', kind: 'purchase', items: [{ name: `Game ${i}` }], amount: 1, cur: 'INR' })), []);
  const rules = Array.from({ length: 50000 }, (_, i) => ({ page: 'game5', own: `x${i}`, same: true, label: '' }));
  const t = performance.now();
  for (let i = 0; i < 20; i++) findOwned('Game 5', list, rules);
  assert.ok(performance.now() - t < 1500, `${Math.round(performance.now() - t)} ms`);
});

test('reading the same order in another language never doubles it', async () => {
  const pairs = [['Gift Purchase', 'Gåvoköp', 'sv'], ['In-Game Purchase', 'Oyun İçi Satın Alma', 'tr'], ['In-Game Purchase', 'Köp', 'sv'], ['Purchase', 'Satın Alma', 'tr']];
  for (const [en, other, lang] of pairs) {
    const a = (await readHistory([row({ type: en, date: '1 Jun, 2024' })], ctx)).rows;
    const got = await readHistory([row({ type: other, date: lang === 'sv' ? '1 jun, 2024' : '1 Haz 2024', items: [{ name: 'Annat namn' }] })], { ...ctx, lang });
    assert.equal(got.rows.length, 1, other);
    const m = mergePurchases(a, got.rows);
    assert.equal(m.added.length, 0, other);
  }
  const base = (await readHistory([row({ type: 'Gift Purchase' })], ctx)).rows;
  const swedish = [{ ...base[0], kind: 'purchase', match: 'other', items: [{ name: 'Annat' }] }];
  assert.equal(mergePurchases(base, swedish).added.length, 0);
});

test('types in more languages', () => {
  const want = { 'Satın Alma İadesi': 'refund', 'İade': 'refund', 'Devolução': 'refund', 'Oyun İçi Satın Alma': 'ingame', 'Compra en juego': 'ingame', 'ซื้อในเกม': 'ingame', 'Gåvoköp': 'gift', 'Gavekøb': 'gift', 'Gavekjøp': 'gift', 'Dárek': 'gift', 'ซื้อของขวัญ': 'gift', 'Lahjaosto': 'gift', 'Satın Alma': 'purchase', 'Köp': 'purchase', 'İptal Edildi': null };
  for (const [text, kind] of Object.entries(want)) assert.equal(kindOf(text), kind, text);
});

test('two refunds of the same size keep their own dates', () => {
  const r = (date, name) => ({ ref: 'r'.repeat(32), match: date + name, store: 'steam', date, kind: 'refund', items: [{ name }], amount: 50000, cur: 'INR' });
  const m = mergePurchases([r('2024-12-30', 'Game')], [r('2025-01-02', 'Spiel'), r('2024-12-30', 'Spiel')]);
  assert.deepEqual(m.all.map((p) => p.date).sort(), ['2024-12-30', '2025-01-02']);
  assert.equal(mergePurchases([r('2024-12-30', 'Game')], [r('2025-01-02', 'Spiel')]).added.length, 1);
});

test('a refund mark goes to the right game when the order of the items changes', () => {
  const order = (items) => ({ ref: 'a'.repeat(32), match: 'm', store: 'steam', date: '2024-06-01', kind: 'purchase', items, amount: 1, cur: 'INR' });
  const marks = (saved, seen) => mergePurchases([order(saved)], [order(seen)]).all[0].items.map((i) => !!i.refunded);
  const R = (name) => ({ name, refunded: true });
  assert.deepEqual(marks([{ name: 'A' }, { name: 'B' }], [R('B'), { name: 'A' }]), [false, true]);
  assert.deepEqual(marks([{ name: 'A' }, { name: 'B' }], [{ name: 'Ä1' }, R('B1')]), [false, true]);
  assert.deepEqual(marks([R('A'), { name: 'A' }], [{ name: 'A' }, R('A')]), [true, false]);
});

test('50,000 equal rows merge quickly', () => {
  const rows = () => Array.from({ length: 50000 }, () => ({ ref: null, match: 'm', store: 'steam', date: '2024-06-01', kind: 'purchase', items: [{ name: 'A' }], amount: 1, cur: 'INR' }));
  const t = performance.now();
  assert.equal(mergePurchases(rows(), rows()).added.length, 0);
  assert.ok(performance.now() - t < 2000, `${Math.round(performance.now() - t)} ms`);
});
