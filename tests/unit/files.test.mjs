import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, toCsv } from '../../extension/lib/csv.js';
import { makeBackup, readBackup } from '../../extension/lib/backup.js';
import { upgrade, emptyData, NewerDataError } from '../../extension/lib/store.js';
import { detect, nameFromTab, gameUrl, signInPage } from '../../extension/lib/pages.js';

test('spreadsheet formulas are neutralised', () => {
  for (const s of ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '  =1', '\r=1', '＝1+1', '=HYPERLINK("http://x","y")']) assert.ok(csvCell(s).startsWith(`"'`), s);
  assert.equal(csvCell('He said "hi", ok'), '"He said ""hi"", ok"');
  assert.equal(toCsv([['a', 1]]), '\uFEFF"a","1"\r\n');
});

const hash = 'a'.repeat(32);
const data = () => ({ ...emptyData(), purchases: [{ ref: null, match: hash, store: 'steam', date: '2024-06-12', kind: 'purchase', items: [{ name: '<img src=x onerror=alert(1)>' }], amount: 100, cur: 'INR' }], owned: [{ match: hash, store: 'steam', name: 'B', date: '2024-06-12', how: 'free' }], wishes: [{ store: 'epic', key: 'p:b', name: 'B', points: [{ day: '2024-06-12', amount: 5, cur: 'INR' }] }], rules: [{ page: 'a', own: 'b', same: true, label: 'a / b' }], reads: { 'steam-history': { day: '2024-06-12', rows: 1, added: 1 } }, since: '2024-06-12' });

test('a backup comes back exactly as it was', () => {
  const got = readBackup(makeBackup(data(), '2026-12-23'));
  assert.ok(got.ok);
  assert.deepEqual(got.data, data());
  assert.equal(got.skipped, 0);
});

test('hostile or broken imports are refused or cleaned', () => {
  for (const f of ['', '{', '[]', 'null', '5', '{"app":"other"}', '{"app":"spendshelf"}', '{"app":"spendshelf","schema":99,"purchases":[]}', '{"app":"spendshelf","schema":1,"purchases":"x"}', ' '.repeat(20 * 1024 * 1024 + 1)]) assert.equal(readBackup(f).ok, false, f.slice(0, 50));
  const bad = data();
  const p = bad.purchases[0];
  bad.purchases.push({ ...p, amount: -5 }, { ...p, amount: 1.5 }, { ...p, amount: 1e300 }, { ...p, store: '__proto__' }, { ...p, date: '2024-02-31' }, { ...p, kind: 'toString' }, { ...p, cur: 'javascript' }, { ...p, items: [] }, { ...p, match: '../../x' }, null, [], 7);
  bad.wishes.push({ store: 'steam', key: 'app:1/../../evil', name: 'x', points: [] }, { store: 'steam', key: 'javascript:alert(1)', name: 'x', points: [] });
  const file = JSON.parse(makeBackup(bad, '2026-12-23'));
  file.extra = 'x'; file.purchases[0].extra = 'x'; file.settings = { consent: { version: 9 } };
  const got = readBackup(JSON.stringify(file).replace('{', '{"__proto__":{"polluted":true},'));
  assert.ok(got.ok);
  assert.deepEqual(got.data, data());
  assert.equal(got.skipped, 14);
  assert.equal({}.polluted, undefined);
});

test('older data is kept when Spendshelf is updated, newer data is refused', () => {
  const old = { purchases: data().purchases, note: 'from 0.9' };
  const up = upgrade(old);
  assert.deepEqual(up.purchases, old.purchases);
  assert.equal(up.schema, 1);
  assert.equal(up.note, 'from 0.9', 'unknown fields are not thrown away');
  assert.deepEqual(up.wishes, []);
  assert.throws(() => upgrade({ schema: 2, purchases: [] }), NewerDataError);
  assert.deepEqual(upgrade(undefined), emptyData());
});

test('only the exact store pages are recognised', () => {
  const kind = (u) => detect(u)?.kind ?? null;
  assert.equal(kind('https://store.steampowered.com/account/history/'), 'steam-history');
  assert.equal(kind('https://store.steampowered.com/account/licenses/?l=german'), 'steam-licenses');
  assert.equal(kind('https://store.steampowered.com/wishlist/id/someone/'), 'steam-wishlist');
  assert.deepEqual(detect('https://store.steampowered.com/app/620/Portal_2/?l=german'), { kind: 'steam-game', store: 'steam', key: 'app:620', slug: 'Portal_2' });
  for (const u of ['http://store.steampowered.com/account/history/', 'https://store.steampowered.com.evil.example/account/history/', 'https://evil.example/store.steampowered.com/app/1', 'https://store.steampowered.com:8443/app/1/', 'https://store.steampowered.com/account/', 'https://store.steampowered.com/cart/', 'https://store.steampowered.com/checkout/', 'https://www.epicgames.com/account/transactions', 'https://store.epicgames.com/p/hades', 'https://steamcommunity.com/app/620', 'javascript:alert(1)', 'about:blank', '', undefined, 'chrome://settings']) assert.equal(detect(u), null, String(u));
  assert.equal(signInPage('https://store.steampowered.com/login/?redir=account%2Fhistory%2F'), 'steam');
  assert.equal(signInPage('https://www.epicgames.com/id/login?x=1'), null);
});

test('names from the address and title', () => {
  const n = (u, t) => nameFromTab(detect(u), t);
  assert.equal(n('https://store.steampowered.com/app/620/Portal_2/', 'Save 80% on Portal 2 on Steam'), 'Portal 2');
  assert.equal(n('https://store.steampowered.com/app/620/Portal_2/', 'Sparen Sie 80 % bei Portal 2 auf Steam'), 'Portal 2');
});

test('saved links can only lead to a store', () => {
  assert.equal(gameUrl('steam', 'app:620'), 'https://store.steampowered.com/app/620/');
  for (const k of ['app:1/../x', 'javascript:alert(1)', 'p:x?y', 'p:../../x', '']) { assert.equal(gameUrl('steam', k), ''); assert.equal(gameUrl('epic', k), ''); }
});

test('the backup of a full library can always be imported again', () => {
  const big = data();
  const p = big.purchases[0];
  big.purchases = Array.from({ length: 34500 }, (_, i) => ({ ...p, ref: i.toString(16).padStart(32, '0'), items: [{ name: `Made up game number ${i}` }] }));
  const got = readBackup(makeBackup(big, '2026-12-23'));
  assert.ok(got.ok);
  assert.equal(got.data.purchases.length, 34500);
});

test('a backup cannot bring in broken letters, future dates or endless corrections', () => {
  const bad = data();
  bad.wishes[0].name = 'Bad \ud800';
  bad.wishes[0].points.push({ day: '2099-01-01', amount: 1, cur: 'INR' });
  bad.rules = Array.from({ length: 5000 }, (_, i) => ({ page: `p${i}`, own: 'x', same: true, label: 'l' }));
  const got = readBackup(makeBackup(bad, '2026-12-23'));
  assert.ok(got.ok);
  assert.doesNotThrow(() => encodeURIComponent(got.data.wishes[0].name));
  assert.equal(got.data.wishes[0].points.length, 1);
  assert.equal(got.data.rules.length, 2000);
  assert.equal(got.skipped, 3000);
});
