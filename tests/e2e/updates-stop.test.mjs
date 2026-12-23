// Slow, stuck and moved pages during automatic updates. Every page here is made up.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { sleep, URLS } from './harness.mjs';
import { connected } from './auto.mjs';
import * as f from '../fixtures/pages.mjs';

let t; let x;
const WISHLIST = 'https://store.steampowered.com/wishlist/';
const rows = Array.from({ length: 50 }, (_, i) => ({ date: `${28 - (i % 28)} ${['Jun', 'May'][Math.floor(i / 28)]}, 2025`, items: [`Made up game ${i}`], type: 'Purchase', total: '₹ 100', order: String(8000000 - i) }));
const hangs = f.steamHistory(rows).replace('</body>', '<script>addEventListener("load", () => setTimeout(() => { for (;;); }, 50));</script></body>');
const good = () => Object.assign(x.pages, { [URLS.history]: f.steamHistoryGrowing(rows, 20), [URLS.licenses]: f.steamLicenses(f.DEMO_LICENSES), [WISHLIST]: f.steamWishlist(f.DEMO_WISHES) });
const count = async () => (await x.stored()).data.purchases.length;

before(async () => { t = await connected(); x = t.x; good(); });
after(() => x?.stop());

test('a gap is filled: after an update that was cut off, the whole list is read again', async () => {
  x.pages[URLS.history] = f.steamHistory(rows.slice(40));
  assert.ok((await t.run('steam')).full);
  assert.equal(await count(), 10);
  x.pages[URLS.history] = f.steamHistoryGrowing(rows, 20, { stuck: true });
  const cut = await t.run('steam');
  assert.equal(cut.short, true); assert.equal(cut.full, 0);
  assert.equal(await count(), 30, 'twenty are still missing between the new and the old ones');
  good();
  const s = await t.run('steam');
  assert.equal(s.short, false); assert.ok(s.full);
  assert.equal(await count(), 50);
});

test('a tab taken to another page stops the update, stays open, and nothing runs in it', async () => {
  x.pages['https://store.steampowered.com/account/'] = '<!DOCTYPE html><title>Account</title><p>PRIVATE_BALANCE</p>';
  x.pages[URLS.history] = f.steamHistory([], { tableClass: 'renamed' });
  const had = await count();
  await t.ask('steam');
  const tab = await t.tab(URLS.history);
  await sleep(1500);
  await (await x.worker()).evaluate(() => { const real = chrome.scripting.executeScript.bind(chrome.scripting); globalThis.ran = 0; chrome.scripting.executeScript = (o) => { globalThis.ran++; return real(o); }; });
  await tab.goto('https://store.steampowered.com/account/');
  await (await x.worker()).evaluate(() => { globalThis.ran = 0; });
  await t.idle();
  assert.equal((await t.last('steam')).state, 'stopped');
  assert.equal(await (await x.worker()).evaluate(() => globalThis.ran), 0);
  assert.ok(!tab.isClosed(), 'the tab is yours now');
  assert.equal(await count(), had);
  await tab.close();
});

test('someone else\'s wishlist in that tab is not saved as yours', async () => {
  good();
  x.pages[URLS.history] = f.steamHistory(f.DEMO_STEAM);
  x.pages[WISHLIST] = f.steamWishlistVirtual(Array.from({ length: 60 }, (_, i) => [String(1000 + i), `My wish ${i}`, `₹ ${100 + i}`]));
  x.pages['https://store.steampowered.com/wishlist/id/me/'] = x.pages[WISHLIST]; x.pages[WISHLIST] = { redirect: 'https://store.steampowered.com/wishlist/id/me/' };
  x.pages['https://store.steampowered.com/wishlist/id/friend/'] = f.steamWishlist([['999', 'Wish of a friend', '₹ 1']]);
  await t.ask('steam');
  const tab = await t.tab('https://store.steampowered.com/wishlist/id/me/', 30000);
  await sleep(1500);
  await tab.goto('https://store.steampowered.com/wishlist/id/friend/');
  await t.idle();
  assert.ok(!tab.isClosed()); await tab.close();
  assert.ok(!(await x.stored()).data.wishes.some((w) => w.name === 'Wish of a friend'));
  assert.equal((await t.last('steam')).state, 'stopped');
});

test('a page that hangs is given up, and the next update works', async () => {
  good();
  x.pages[URLS.history] = hangs;
  const from = Date.now();
  assert.equal((await t.run('steam')).state, 'stopped');
  assert.ok(Date.now() - from < 30000);
  good();
  assert.equal((await t.run('steam')).state, 'ok');
  x.pages[URLS.history] = hangs;
});

test('disconnecting closes a hanging page at once', async () => {
  await t.ask('steam');
  await t.tab(URLS.history); await sleep(2000);
  await t.change((s) => { s.auto.steam = false; delete s.sync.steam; });
  const from = Date.now();
  const open = () => x.browser.targets().some((q) => q.url() === URLS.history);
  while (open() && Date.now() - from < 8000) await sleep(50);
  assert.ok(!open(), 'the tab is closed');
  await t.idle();
  assert.equal(await t.last('steam'), undefined);
});
