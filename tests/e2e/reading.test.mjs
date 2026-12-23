import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { start, click, waitText, URLS } from './harness.mjs';
import * as f from '../fixtures/pages.mjs';

/** @type {Awaited<ReturnType<typeof start>>} */ let x;
before(async () => { x = await start(); });
after(async () => { await x.stop(); });

test('nothing can be read before you agree, and Continue waits for the tick', async () => {
  const d = await x.dashboard();
  assert.equal(await d.$eval('.btn.main', (b) => b.disabled), true);
  const page = await x.store(URLS.history, f.steamHistory(f.DEMO_STEAM));
  const popup = await x.popup(page);
  await waitText(popup, 'Set up Spendshelf first');
  assert.deepEqual(await x.stored(), {});
  await popup.close(); await page.close();
  await d.bringToFront(); // Chrome does not run clicks in a hidden tab
  await d.click('#agree');
  await click(d, 'Continue');
  await waitText(d, 'Fill your shelf');
  assert.equal((await x.stored()).settings.consent.version, 1);
  await d.close();
});

test('Steam history: preview first, save second, nothing private kept', async () => {
  const page = await x.store(URLS.history);
  const before = await page.content();
  const popup = await x.popup(page);
  await click(popup, 'Read this page');
  const seen = await waitText(popup, 'Found 24 rows');
  assert.match(seen, /New\s*24/);
  assert.match(seen, /Not read\s*0/);
  assert.deepEqual((await x.stored()).data.purchases, [], 'not saved before Save');
  await click(popup, 'Save 24 new items');
  await waitText(popup, '24 new items saved');
  assert.equal(await page.content(), before, 'the store page was not changed');
  const raw = JSON.stringify(await x.raw());
  for (const name of ['Rustwater', 'Fathom', 'purchases']) assert.ok(!raw.includes(name), `“${name}” is stored as plain text`);
  const saved = JSON.stringify(await x.stored());
  assert.ok(saved.includes('Rustwater'));
  for (const secret of ['PRIVATE', 'Visa', '1234', '7,777', '7777', '7000000000000000005', 'Quarry Coins']) assert.ok(!saved.includes(secret), `kept “${secret}”`);
  await popup.close(); await page.close();
});

test('reading the same page again adds nothing', async () => {
  const page = await x.store(URLS.history);
  const popup = await x.popup(page);
  await click(popup, 'Read this page');
  const seen = await waitText(popup, 'Found 24 rows');
  assert.match(seen, /New\s*0/); assert.match(seen, /Already saved\s*24/);
  await popup.close(); await page.close();
});

test('licenses and wishlist', async () => {
  const l = await x.readAndSave(URLS.licenses, f.steamLicenses(f.DEMO_LICENSES));
  assert.match(l.said, /4 new items saved/); await l.page.close();
  const w = await x.readAndSave(URLS.wishlist, f.steamWishlist(f.DEMO_WISHES));
  assert.match(w.said, /4 new items saved/); await w.page.close();
  const saved = await x.stored();
  assert.ok(!/PRIVATE|private@/.test(JSON.stringify(saved)));
  assert.deepEqual(saved.data.wishes.map((v) => v.points[0]?.amount ?? null), [129900, 44900, 64900, null]);
  assert.deepEqual(saved.data.owned.map((o) => o.name), ['Night Tram to Ostrava', 'Umbrella Smugglers', 'Snowglobe Detective - Limited Free Promotional Package - Dec 2023', 'Harbour Radio 1986']);
});

test('dashboard totals match the made-up pages exactly', async () => {
  const d = await x.dashboard();
  const seen = await waitText(d, 'you spent');
  // Added by hand from the made-up pages. The refunded pair cancels out, and is not counted as a purchase.
  assert.match(seen, /In the lists read so far, you spent ₹23,520 on 20 purchases on Steam\./);
  assert.ok(!/Epic/.test(seen));
  assert.match(seen, /1 refund of ₹649 in all is already taken off/);
  assert.match(seen, /Wallet top-ups of ₹1,000 are not counted/);
  assert.match(seen, /1 free game is not on the shelf/);
  await d.goto(`chrome-extension://${x.id}/dashboard.html#library`);
  await waitText(d, 'Do you already own it?');
  await d.type('#q', 'moss and machinery');
  await waitText(d, 'You own Moss & Machinery on Steam');
  for (const [name, reply] of [['Umbrella Smugglers', 'Not in your saved library'], ['Tiny Dynamo Repair', 'Not in your saved library'], ['Paper Comet Club Deluxe Edition', 'You may own this: Paper Comet Club'], ['Rustwater', '2 games in your library have a similar name'], ['snowglobe detective', 'You own Snowglobe Detective on Steam']]) {
    await d.$eval('#q', (i) => { i.value = ''; }); await d.type('#q', name); await waitText(d, reply);
  }
  await d.goto(`chrome-extension://${x.id}/dashboard.html#wishlist`);
  await waitText(d, 'Maybe owned');
  await d.close();
});

test('unfinished lists are pointed out', async () => {
  const page = await x.store(URLS.history, f.steamHistory(f.DEMO_STEAM.slice(0, 3), { more: true }));
  const popup = await x.popup(page);
  await click(popup, 'Read this page');
  await waitText(popup, 'This list is not complete');
  await popup.close(); await page.close();
});

test('signed out, changed layout, empty and unknown language: a clear message, and old data stays', async () => {
  const kept = JSON.stringify((await x.stored()).data);
  const login = 'https://store.steampowered.com/login/?redir=account%2Fhistory%2F&redir_ssl=1';
  x.pages[login] = f.signIn;
  const cases = [
    [URLS.history, { redirect: login }, null, 'Please sign in to Steam'],
    [URLS.history, f.steamHistory(f.DEMO_STEAM, { tableClass: 'brand_new_table' }), 1, 'can’t find your list'],
    [URLS.history, f.steamHistory(f.DEMO_STEAM).replaceAll('wth_payment', 'renamed_class'), 1, 'can’t find your list'], // private text would no longer be recognised
    [URLS.licenses, '<html lang="en"><title>x</title><table><tbody><tr><td>new layout</td></tr></tbody></table></html>', 1, 'can’t find your list'],
    [URLS.history, f.steamHistory([]), 1, 'This list is empty'],
    [URLS.history, f.steamHistory([{ date: '12 Blorp 2024', items: ['A Game'], type: 'Snorf', total: '₹ 5', order: '99999' }], { lang: 'xx' }), 1, 'can’t read this language yet'],
    [URLS.wishlist, f.steamWishlist([]), 1, 'No games found on this page'],
    ['https://store.steampowered.com/cart/', '<title>Cart</title>', null, 'Nothing to read here'],
  ];
  for (const [url, html, press, want] of cases) {
    const page = await x.store(url, html);
    const popup = await x.popup(page);
    if (press) await click(popup, 'Read this page');
    await waitText(popup, want);
    await popup.close(); await page.close();
  }
  assert.equal(JSON.stringify((await x.stored()).data), kept);
});

test('a mixed page saves the clear rows and lists the others', async () => {
  const page = await x.store(URLS.history, f.steamHistory([{ date: '1 Dec, 2026', items: ['Clear Game'], type: 'Purchase', total: '₹ 10', order: '88881' }, { date: '03/04/2026', items: ['Unclear Date'], type: 'Purchase', total: '₹ 10', order: '88882' }]));
  const popup = await x.popup(page);
  await click(popup, 'Read this page');
  const seen = await waitText(popup, 'Found 2 rows');
  assert.match(seen, /New\s*1/); assert.match(seen, /Not read\s*1/); assert.match(seen, /See what was not read \(1\)/);
  await popup.close(); await page.close();
});

test('a shared currency sign is asked about', async () => {
  const page = await x.store(URLS.history, f.steamHistory([{ date: '1 Dec, 2026', items: ['Krona Game'], type: 'Purchase', total: '199,00 kr', order: '88001' }]));
  const popup = await x.popup(page);
  await click(popup, 'Read this page');
  await waitText(popup, 'Which currency is “kr”?');
  await popup.select('select', 'SEK');
  await waitText(popup, 'Save 1 new item');
  await click(popup, 'Save 1 new item');
  await waitText(popup, '1 new item saved');
  const s = await x.stored();
  assert.equal(s.data.purchases.at(-1).cur, 'SEK');
  assert.equal(s.settings.symbols.steam.kr, 'SEK');
  await popup.close(); await page.close();
});

test('hostile names stay harmless text everywhere', async () => {
  const bad = '<img src=x onerror="document.title=\'HACKED\'"><script>document.title="HACKED"</script>=1+1';
  const r = await x.readAndSave(URLS.history, f.steamHistory([{ date: '2 Dec, 2026', items: [bad], type: 'Purchase', total: '₹ 5', order: '77771' }]));
  await r.page.close();
  const d = await x.dashboard('#purchases');
  for (const view of ['#purchases', '#library', '#overview']) {
    await d.goto(`chrome-extension://${x.id}/dashboard.html${view}`);
    await d.waitForSelector('main > *');
    if (view !== '#overview') await waitText(d, '<img src=x'); // shown as plain text
    assert.equal(await d.$('main img, main script'), null);
    assert.ok(!(await d.title()).includes('HACKED'));
  }
  await d.close();
});

test('game page: owned notice, corrections, and price saving', async () => {
  let page = await x.store('https://store.steampowered.com/app/555/Orbit_Farmhand/', f.steamGame('555', 'Orbit Farmhand'));
  let popup = await x.popup(page);
  await waitText(popup, 'You own this on Steam');
  await click(popup, 'Save today’s price');
  await waitText(popup, 'Saved: ₹1,299');
  await popup.close();
  popup = await x.popup(page);
  await click(popup, 'Not the same game');
  await waitText(popup, 'Saved as a different game');
  await popup.close();
  popup = await x.popup(page);
  await waitText(popup, 'Not in your saved library');
  await popup.close(); await page.close();
  // Steam shows the price twice. If they differ, nothing is saved.
  page = await x.store('https://store.steampowered.com/app/556/New_Game/', f.steamGame('556', 'New Game', { price: '999' }));
  popup = await x.popup(page);
  await click(popup, 'Save today’s price');
  await waitText(popup, 'could not find a clear price');
  await popup.close(); await page.close();
});

test('the extension asked for nothing outside itself, and no page reported an error', () => {
  assert.ok(x.requests.length > 20);
  assert.deepEqual(x.requests.filter((u) => !u.startsWith(`chrome-extension://${x.id}/`)), []);
  assert.deepEqual(x.errors, []);
});
