import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, cp, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, sleep, waitText, click, EXTENSION } from './harness.mjs';
import * as f from '../fixtures/pages.mjs';

const hash = 'b'.repeat(32);
const library = { schema: 1, purchases: [{ ref: null, match: hash, store: 'steam', date: '2023-05-19', kind: 'purchase', items: [{ name: 'Paper Comet Club' }], amount: 64900, cur: 'INR' }], owned: [], wishes: [], rules: [], reads: {}, since: '' };
const settings = (steam) => ({ consent: { version: 1, day: '2026-12-01' }, warn: { steam } });

/** @type {Awaited<ReturnType<typeof start>>} */ let x;
before(async () => { x = await start({ sites: true }); });
after(async () => { await x.stop(); });

/** The mark on the toolbar icon for the tab with this address. */
const mark = async (url) => (await x.worker()).evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((v) => v.url === u); return t ? { text: await chrome.action.getBadgeText({ tabId: t.id }), title: await chrome.action.getTitle({ tabId: t.id }) } : null; }, url);
const wait = async (url, want) => { let m; for (let i = 0; i < 60; i++) { m = await mark(url); if (m?.text === want) return m; await sleep(50); } assert.fail(`mark is ${JSON.stringify(m)}, wanted “${want}”`); };
const game = (id, name) => [`https://store.steampowered.com/app/${id}/${name.replace(/\W+/g, '_')}/`, f.steamGame(id, name)];

test('off by default: no mark even on a game you own', async () => {
  await x.put({ data: library, settings: settings(false) });
  const [url, html] = game('1', 'Paper Comet Club');
  const page = await x.store(url, html);
  await sleep(400);
  assert.equal((await mark(url)).text, '');
  await page.close();
});

test('on: OWN for the same game, ? for another edition, nothing for others', async () => {
  await x.put({ data: library, settings: settings(true) });
  for (const [id, name, want] of [['2', 'Paper Comet Club', 'OWN'], ['3', 'Paper Comet Club Deluxe Edition', '?'], ['4', 'Paper Comet Club 2', ''], ['5', 'Something Else', '']]) {
    const [url, html] = game(id, name);
    const page = await x.store(url, html);
    if (want) { const m = await wait(url, want); assert.match(m.title, /own this/); } else { await sleep(300); assert.equal((await mark(url)).text, '', name); }
    assert.equal(await page.evaluate(() => document.documentElement.outerHTML.includes('Spendshelf')), false, 'the page is untouched');
    await page.close();
  }
});

test('turning warnings off removes a mark that is showing', async () => {
  const [url, html] = game('30', 'Paper Comet Club');
  const page = await x.store(url, html);
  await wait(url, 'OWN');
  await (await x.worker()).evaluate((s) => chrome.storage.local.set({ settings: s }), settings(false));
  await wait(url, '');
  await page.close();
  await x.put({ data: library, settings: settings(true) });
});

test('no marks without your agreement to the current terms', async () => {
  await x.put({ data: library, settings: { ...settings(true), consent: { version: 0, day: '2026-01-01' } } });
  const [url, html] = game('20', 'Paper Comet Club');
  const page = await x.store(url, html);
  await sleep(400);
  assert.equal((await mark(url)).text, '');
  await page.close();
  await x.put({ data: library, settings: settings(true) });
});

test('the sample library works the way the store reviewer is told', async () => {
  await x.put({ settings: { consent: { version: 1, day: '2026-12-01' } } });
  const d = await x.dashboard('#settings');
  await (await d.$('#import')).uploadFile(fileURLToPath(new URL('../../docs/sample-library.json', import.meta.url)));
  await waitText(d, 'Import this backup?'); await click(d, 'Import');
  await d.waitForFunction(() => !document.querySelector('dialog'));
  await d.goto(`chrome-extension://${x.id}/dashboard.html#overview`); await waitText(d, 'you spent ₹23,640 on 21 purchases');
  await d.close();
  const s = await x.stored();
  await x.put({ data: s.data, settings: settings(true) });
  const url = 'https://store.steampowered.com/app/620/Portal_2/';
  const page = await x.store(url, f.steamGame('620', 'Portal 2', { title: 'Save 80% on Portal 2 on Steam' }));
  await wait(url, 'OWN');
  await page.close();
  await x.put({ data: library, settings: settings(true) });
});

test('the Back button brings the mark back when the address differs from the name', async () => {
  for (const [url, html, other, otherHtml] of [
    ['https://store.steampowered.com/app/77/', '<title>Paper Comet Club on Steam</title>', 'https://store.steampowered.com/app/78/', '<title>Other Game on Steam</title>'],
  ]) {
    x.pages[other] = otherHtml;
    const page = await x.store(url, html);
    await wait(url, 'OWN');
    await page.goto(other); await sleep(400);
    assert.equal((await mark(other)).text, '');
    await page.goBack(); await sleep(600);
    assert.equal((await mark(url)).text, 'OWN', url);
    await page.close();
  }
});

test('account, cart and other pages get no mark, and visits are not saved', async () => {
  const before = JSON.stringify(await x.stored());
  for (const url of ['https://store.steampowered.com/account/history/', 'https://store.steampowered.com/cart/', 'https://store.steampowered.com/account/']) {
    const page = await x.store(url, '<title>Paper Comet Club on Steam</title>');
    await sleep(200);
    assert.equal((await mark(url)).text, '', url);
    await page.close();
  }
  assert.equal(JSON.stringify(await x.stored()), before);
});

test('nothing runs inside store pages, and they cannot open the library', async () => {
  const src = await readFile(path.join(EXTENSION, 'background.js'), 'utf8');
  assert.ok(!/executeScript|registerContentScripts|insertCSS/.test(src));
  const manifest = JSON.parse(await readFile(path.join(EXTENSION, 'manifest.json'), 'utf8'));
  for (const k of ['content_scripts', 'web_accessible_resources', 'externally_connectable', 'host_permissions']) assert.equal(manifest[k], undefined, k);
  const [url, html] = game('9', 'Paper Comet Club');
  const page = await x.store(url, html);
  // Even code of our own running in the page cannot read the saved data.
  const said = await (await x.worker()).evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((v) => v.url === u); const [r] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => chrome.storage.local.get().then(() => 'open', (e) => `closed: ${e.message}`) }); return r.result; }, url);
  assert.match(said, /^closed/);
  assert.equal(await page.evaluate(() => typeof globalThis.chrome?.storage), 'undefined');
  await page.close();
});

test('an update from an older version keeps the data', async () => {
  // Version 0.9 had no wishlist and no schema number. Load it, save data with it, then update the same folder.
  const dir = path.join(x.temp, 'upgrade'); const profile = path.join(x.temp, 'upgrade-profile');
  await mkdir(profile, { recursive: true });
  await cp(EXTENSION, dir, { recursive: true });
  const file = path.join(dir, 'manifest.json');
  const m = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, JSON.stringify({ ...m, version: '0.9.0' }));
  let y = await start({ dir, profile });
  await y.put({ data: { purchases: library.purchases, reads: {} }, settings: { consent: { version: 1, day: '2026-12-01' } } });
  await sleep(500);
  await y.browser.close();
  await writeFile(file, JSON.stringify(m));
  y = await start({ dir, profile });
  try {
    const version = await (await y.worker()).evaluate(() => chrome.runtime.getManifest().version);
    assert.equal(version, m.version);
    const d = await y.dashboard();
    await waitText(d, 'you spent ₹649 on 1 purchase on Steam.');
    const page = await y.store('https://store.steampowered.com/app/91/New_One/', f.steamGame('91', 'New One'));
    const popup = await y.popup(page);
    await click(popup, 'Save today’s price'); await waitText(popup, 'Saved:');
    const s = await y.stored();
    assert.deepEqual([s.data.schema, s.data.purchases.length, s.data.wishes.length], [1, 1, 1]);
  } finally { await y.stop(); }
});
