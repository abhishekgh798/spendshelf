// What automatic updates may press, and how often they may run. Every page here is made up.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { sleep, URLS } from './harness.mjs';
import { connected } from './auto.mjs';
import * as f from '../fixtures/pages.mjs';

let t; let x; const pressed = [];
const trap = (what) => `onclick="fetch('https://store.steampowered.com/pressed-${what}')"`;
const LOGIN = 'https://store.steampowered.com/login/';
const GAME = 'https://store.steampowered.com/app/5/';
const good = () => Object.assign(x.pages, { [URLS.history]: f.steamHistory(f.DEMO_STEAM), [URLS.licenses]: f.steamLicenses(f.DEMO_LICENSES), 'https://store.steampowered.com/wishlist/': f.steamWishlist(f.DEMO_WISHES) });

before(async () => {
  t = await connected(); x = t.x;
  good();
  for (const what of ['buy', 'form', 'other', 'tab']) x.pages[`https://store.steampowered.com/pressed-${what}`] = () => { pressed.push(what); return 'ok'; };
});
after(() => x?.stop());

test('only the list\'s own controls are pressed, and never one in a form', async () => {
  const others = `<button class="btn next" ${trap('buy')}>Buy now</button><a class="next" href="/pressed-other">Next</a>`;
  x.pages[URLS.history] = f.steamHistory(f.DEMO_STEAM).replace('<div id="load_more_button" style="display:none">Load more transactions</div>', `${others}<form action="/pressed-form"><button id="load_more_button" ${trap('form')}>Load more transactions</button></form>`);
  x.pages[URLS.licenses] = f.steamLicenses(f.DEMO_LICENSES).replace('</body>', `${others}<a class="license_paginator_next" target="_blank" href="/pressed-tab">Next</a></body>`);
  assert.ok(x.pages[URLS.history].includes('pressed-form'));
  assert.equal((await t.run('steam')).state, 'ok');
  assert.deepEqual(pressed, []);
  const { data } = await x.stored();
  assert.deepEqual([data.purchases.length, data.owned.length], [24, 4]);
  assert.equal((await t.last('steam')).short, true, 'more rows were there, so it says so');
});

test('every page of the licenses is read, and a link Chrome blocks is reported as not complete', async () => {
  const page = (i) => [['2 Feb, 2020', `Made up licence ${i}`, 'Retail']];
  x.pages[URLS.licenses] = f.steamLicenses(page(1)).replace('</body>', '<a class="license_paginator_next" href="?p=2">Next</a></body>');
  x.pages[`${URLS.licenses}?p=2`] = f.steamLicenses(page(2)).replace('</body>', `<a class="license_paginator_next" href="#" onclick="go();return false">Next</a><script>
    const go = () => setTimeout(() => { const a = document.querySelector('.license_paginator_next'); a.removeAttribute('onclick'); a.href = 'javascript:never()'; const c = document.querySelector('.license_date_col').parentNode.cells[1]; c.textContent = 'Made up licence 3'; }, 100);</script></body>`);
  x.pages[URLS.history] = f.steamHistory(f.DEMO_STEAM);
  await t.change((s) => { delete s.sync.steam; });
  const s = await t.run('steam');
  assert.equal(s.state, 'ok'); assert.equal(s.short, true);
  assert.deepEqual((await x.stored()).data.owned.map((o) => o.name).filter((n) => n.startsWith('Made up')).sort(), [1, 2, 3].map((i) => `Made up licence ${i}`));
  good();
});

test('a Steam "next" that leads to another address is not followed', async () => {
  let gone = 0;
  x.pages['https://store.steampowered.com/account/removeall'] = () => { gone++; return 'gone'; };
  x.pages[URLS.history] = f.steamHistory(f.DEMO_STEAM);
  x.pages[URLS.licenses] = f.steamLicenses(f.DEMO_LICENSES).replace('</body>', '<a class="license_paginator_next" href="/account/removeall">Next</a></body>');
  x.pages['https://store.steampowered.com/wishlist/'] = f.steamWishlist(f.DEMO_WISHES);
  const s = await t.run('steam');
  assert.equal(gone, 0);
  assert.equal(s.state, 'ok');
  assert.equal(s.short, true, 'there was another page, so it says so');
  // Shown but switched off: that is the last page.
  x.pages[URLS.licenses] = f.steamLicenses(f.DEMO_LICENSES).replace('</body>', '<a class="license_paginator_next disabled" href="?p=9">Next</a></body>');
  assert.equal((await t.run('steam')).short, false);
});

test('signing in again starts at most two more updates a day', async () => {
  await x.openedTabs();
  await t.change((s) => { s.sync.steam.state = 'signin'; });
  x.pages[URLS.history] = { redirect: LOGIN }; x.pages[LOGIN] = f.signIn; x.pages[GAME] = f.steamGame(5, 'Some Game');
  const tab = await x.store(LOGIN);
  for (let i = 0; i < 4; i++) { await tab.goto(LOGIN); await sleep(200); await tab.goto(GAME); await sleep(400); await t.idle(); }
  assert.equal((await x.openedTabs()).length, 2);
  await tab.close();
});

test('two store tabs that finish together after a sign-in start one update', async () => {
  x.pages[URLS.history] = f.steamHistory(f.DEMO_STEAM); x.pages[URLS.licenses] = f.steamLicenses(f.DEMO_LICENSES);
  await t.change((s) => { s.sync.steam = { ...s.sync.steam, state: 'signin', tries: 0 }; });
  const b = await x.store('https://store.steampowered.com/about/', '<title>About</title>'); await sleep(300); await t.idle();
  const a = await x.store(LOGIN);
  await sleep(200); await x.openedTabs();
  await Promise.all([a.goto(GAME), b.goto(GAME)]);
  await sleep(500); await t.idle(); await sleep(500); await t.idle();
  assert.equal((await x.openedTabs()).length, 3, 'three lists, once');
  await a.close(); await b.close();
});

test('a clock that was once wrong does not stop updates', async () => {
  const later = Date.now() + 365 * 24 * 36e5;
  await t.change((s) => { s.sync.steam.at = later; s.sync.steam.full = later; });
  await t.ask('');
  await sleep(500); await t.idle();
  const s = await t.last('steam');
  assert.ok(s.at < later && s.full && s.full < later, JSON.stringify(s));
});
