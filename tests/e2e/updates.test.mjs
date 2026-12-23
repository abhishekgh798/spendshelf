// Automatic updates, in a real Chrome, on made-up pages. The test copy of the
// extension already has access to the sites, because no program can press Chrome's "Allow".
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { start, sleep, waitText, click, URLS } from './harness.mjs';
import * as f from '../fixtures/pages.mjs';

let x; let d;
const WISHLIST = 'https://store.steampowered.com/wishlist/';
const LOGIN = 'https://store.steampowered.com/login/?goto=account';
const wishes = Array.from({ length: 40 }, (_, i) => [String(1000 + i), `Made up wish ${i}`, `₹ ${100 + i}`]);
const rows = Array.from({ length: 95 }, (_, i) => ({ date: `${28 - (i % 28)} ${['Jun', 'May', 'Apr', 'Mar'][Math.floor(i / 28)]}, 2025`, items: [`Made up game ${i}`], type: 'Purchase', total: '₹ 100', order: String(8000000 - i) }));

const good = () => Object.assign(x.pages, {
  [URLS.history]: f.steamHistoryGrowing(rows, 20), [URLS.licenses]: f.steamLicenses(f.DEMO_LICENSES.slice(0, 2), { next: true }), [`${URLS.licenses}?p=2`]: f.steamLicenses(f.DEMO_LICENSES.slice(2)), [WISHLIST]: f.steamWishlistVirtual(wishes),
});
/** Waits for the button first: the page is drawn again when an update ends. */
const press = async (label) => { await d.bringToFront(); await waitText(d, label); await click(d, label); };
/** Wait for the update to end. */
async function ended(store, was = 0) {
  for (let i = 0; i < 700; i++) {
    const s = (await x.raw()).settings?.sync?.[store];
    const { running } = await (await x.worker()).evaluate(() => chrome.storage.session.get('running'));
    if (s && s.at > was && !running) return s;
    await sleep(50);
  }
  throw new Error(`The update did not end: ${JSON.stringify((await x.raw()).settings)}`);
}
const tabs = async () => (await x.browser.pages()).map((p) => p.url()).filter((u) => /steampowered/.test(u));
const change = async (fn, arg) => { const s = (await x.raw()).settings; fn(s, arg); await (await x.worker()).evaluate((v) => chrome.storage.local.set({ settings: v }), s); };

before(async () => { x = await start({ sites: true }); await x.catchTabs(); good(); d = await x.agree(); });
after(() => x?.stop());

test('nothing happens by itself before Steam is connected', async () => {
  await (await x.store('https://store.steampowered.com/app/5/', f.steamGame(5, 'Some Game'))).close();
  await sleep(600);
  assert.deepEqual(await x.openedTabs(), []);
  assert.deepEqual((await x.raw()).settings.auto, { steam: false });
});

test('connecting asks first, with the risk in plain words, and "Not now" changes nothing', async () => {
  await press('Connect Steam');
  const said = await waitText(d, 'Connect Steam?');
  for (const part of ['background tab', 'at most once a day', 'does not allow scripts or bots', 'restrict or close an account', 'never signs in']) assert.ok(said.includes(part), part);
  await click(d, 'Not now');
  await sleep(300);
  assert.deepEqual(await x.openedTabs(), []);
});

test('one press reads the whole Steam list, licenses and wishlist, in the background', async () => {
  await press('Connect Steam'); await waitText(d, 'Connect Steam?'); await click(d, 'I accept, connect Steam');
  await waitText(d, 'Reading Steam purchase history');
  const s = await ended('steam');
  assert.equal(s.state, 'ok', JSON.stringify(s)); assert.equal(s.short, false); assert.equal(s.unread, 0); assert.ok(s.full);
  const { data } = await x.stored();
  assert.equal(data.purchases.length, 95);
  assert.equal(data.owned.length, 4, 'both pages of the licenses');
  assert.equal(data.wishes.length, 40, 'every part of the long wishlist');
  assert.deepEqual(await x.openedTabs(), [URLS.history, URLS.licenses, WISHLIST].map((url) => ({ url, active: false })));
  assert.deepEqual(await tabs(), [], 'the tabs are closed again');
  await waitText(d, 'Updated today');
  assert.ok(!JSON.stringify(data).includes('PRIVATE'));
});

test('it does not run twice on one day, and later it stops at the first known purchase', async () => {
  await d.reload(); await sleep(700);
  assert.deepEqual(await x.openedTabs(), []);
  const was = (await x.raw()).settings.sync.steam.at;
  x.pages[URLS.history] = f.steamHistoryGrowing([{ ...rows[0], date: '1 Jul, 2025', items: ['Brand New Game'], order: '9000001' }, ...rows], 20, { stuck: true });
  await change((s) => { s.sync.steam.at -= 25 * 36e5; });
  await d.reload();
  const s = await ended('steam', was);
  assert.equal(s.state, 'ok'); assert.equal(s.short, false, '"Load more" was not needed');
  assert.equal(s.added, 1);
  assert.equal((await x.stored()).data.purchases.length, 96);
  await x.openedTabs();
});

test('signed out: it stops, says so, and carries on after you sign in', async () => {
  let was = (await x.raw()).settings.sync.steam.at;
  x.pages[URLS.history] = { redirect: LOGIN }; x.pages[LOGIN] = f.signIn;
  await press('Update Steam now');
  let s = await ended('steam', was);
  assert.equal(s.state, 'signin');
  assert.equal((await x.openedTabs()).length, 1, 'it does not try the other pages');
  await waitText(d, 'You are signed out of Steam');
  assert.equal((await x.stored()).data.purchases.length, 96);
  was = s.at;
  good();
  const page = await x.store(LOGIN, f.signIn);
  await page.goto('https://store.steampowered.com/app/5/');
  s = await ended('steam', was);
  assert.equal(s.state, 'ok');
  await page.close(); await x.openedTabs();
});

test('closing the tab or disconnecting stops it, and saved data stays', async () => {
  const count = (await x.stored()).data.purchases.length;
  x.pages[URLS.history] = f.steamHistory([], { tableClass: 'renamed' });
  let was = (await x.raw()).settings.sync.steam.at;
  await press('Update Steam now');
  let tab;
  for (let i = 0; i < 60 && !tab; i++) { await sleep(50); tab = (await x.browser.pages()).find((p) => p.url() === URLS.history); }
  await sleep(300); await tab.close();
  const s = await ended('steam', was);
  assert.equal(s.state, 'stopped');
  await waitText(d, 'was stopped');
  await press('Update Steam now'); await waitText(d, 'Reading Steam');
  // Chrome refuses to take back the test copy's built-in access, so only the request is checked.
  await d.evaluate(() => { chrome.permissions.remove = async (o) => { globalThis.gaveBack = o.origins; return true; }; });
  await press('Disconnect Steam');
  for (let i = 0; i < 60 && (await tabs()).length; i++) await sleep(50);
  assert.deepEqual(await tabs(), []);
  // The stopped update needs a moment to end. Connecting again before that would mix up the two.
  const busy = async () => (await (await x.worker()).evaluate(() => chrome.storage.session.get('running'))).running;
  for (let i = 0; i < 300 && (await busy()); i++) await sleep(50);
  assert.equal(await busy(), undefined);
  const now = await x.stored();
  assert.equal(now.settings.auto.steam, false); assert.equal(now.settings.sync.steam, undefined);
  assert.equal(now.data.purchases.length, count);
  assert.deepEqual(await d.evaluate(() => globalThis.gaveBack), ['https://store.steampowered.com/*']);
  good();
});

test('an unclear currency is asked once, then the list is read', async () => {
  x.pages[URLS.history] = f.steamHistory([{ date: '21 May, 2026', items: ['Krona Game'], type: 'Purchase', total: '99,00 kr', order: '9100001' }]);
  await press('Connect Steam'); await waitText(d, 'Connect Steam?'); await click(d, 'I accept, connect Steam');
  const s = await ended('steam');
  assert.equal(s.ask[0].symbol, 'kr'); assert.equal(s.unread, 1);
  await waitText(d, 'Which currency is “kr”?');
  await d.select('[id^="ask-steam"]', 'SEK');
  await ended('steam', s.at);
  assert.equal((await x.stored()).data.purchases.find((p) => p.items[0].name === 'Krona Game').cur, 'SEK');
});

test('after "Delete all data" nothing comes back', async () => {
  await press('Update Steam now'); await waitText(d, 'Reading Steam');
  await (await x.worker()).evaluate(() => chrome.storage.local.clear());
  await sleep(2500);
  assert.deepEqual(await x.raw(), {});
  assert.deepEqual(await tabs(), []);
});

test('the extension itself asked for nothing outside, and no page reported an error', () => {
  assert.deepEqual(x.requests.filter((u) => !u.startsWith(`chrome-extension://${x.id}/`)), []);
  assert.deepEqual(x.errors, []);
});
