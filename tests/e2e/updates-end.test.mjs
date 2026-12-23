// Does an automatic update know when it has the whole list? Every page here is made up.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { URLS, waitText } from './harness.mjs';
import { connected } from './auto.mjs';
import * as f from '../fixtures/pages.mjs';

let t; let x;
const rows = Array.from({ length: 50 }, (_, i) => ({ date: `${28 - (i % 28)} ${['Jun', 'May'][Math.floor(i / 28)]}, 2025`, items: [`Made up game ${i}`], type: 'Purchase', total: '₹ 100', order: String(8000000 - i) }));
const count = async () => (await x.stored()).data.purchases.length;

before(async () => {
  t = await connected(); x = t.x;
  Object.assign(x.pages, { [URLS.licenses]: f.steamLicenses(f.DEMO_LICENSES), 'https://store.steampowered.com/wishlist/': f.steamWishlist(f.DEMO_WISHES) });
});
after(() => x?.stop());

test('a list that stops loading is saved and reported as not complete', async () => {
  x.pages[URLS.history] = f.steamHistoryGrowing(rows, 20, { stuck: true });
  const s = await t.run('steam');
  assert.equal(await count(), 20);
  assert.equal(s.short, true); assert.equal(s.full, 0, 'so the whole list is tried again next time');
  const d = await x.dashboard();
  await waitText(d, 'older items may be missing');
  await d.close();
});

test('a slow list that hides its button while loading is read to the end', async () => {
  x.pages[URLS.history] = f.steamHistoryGrowing(rows, 20).replace('</body>', `<script>
    const more = document.querySelector('#load_more_button'); const body = document.querySelector('tbody'); let hold = false;
    more.addEventListener('click', (e) => { if (hold) return; e.stopImmediatePropagation(); more.style.display = 'none'; setTimeout(() => { hold = true; more.click(); hold = false; setTimeout(() => { if (body.children.length < 50) more.style.display = ''; }, 1500); }, 2000); }, true);
  </script></body>`);
  const s = await t.run('steam');
  assert.equal(s.state, 'ok'); assert.equal(s.short, false);
  assert.equal(await count(), 50);
});

test('a part of the wishlist that Steam never draws is reported', async () => {
  const wishes = Array.from({ length: 30 }, (_, i) => [String(2000 + i), `Slow wish ${i}`, `₹ ${100 + i}`]);
  const WISHLIST = 'https://store.steampowered.com/wishlist/';
  // Places 10 to 13 stay empty boxes.
  x.pages[WISHLIST] = f.steamWishlistVirtual(wishes).replace('.map((r, i) =>', ".map((r, i) => a + i > 9 && a + i < 14 ? '<div data-index=\"' + (a + i) + '\"></div>' :");
  assert.ok(x.pages[WISHLIST].includes('a + i > 9'));
  await t.change((s) => { delete s.sync.steam; });
  const s = await t.run('steam');
  assert.equal(s.state, 'ok'); assert.equal(s.short, true);
  assert.equal((await x.stored()).data.wishes.filter((w) => w.name.startsWith('Slow')).length, 26);
  x.pages[WISHLIST] = f.steamWishlistVirtual(wishes);
  assert.equal((await t.run('steam')).short, false);
  assert.equal((await x.stored()).data.wishes.filter((w) => w.name.startsWith('Slow')).length, 30);
});
