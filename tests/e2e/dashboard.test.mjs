import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { start, click, waitText, sleep, URLS, EXTENSION } from './harness.mjs';
import * as f from '../fixtures/pages.mjs';

/** @type {Awaited<ReturnType<typeof start>>} */ let x;
/** @type {import('puppeteer').Page} */ let d;
let downloads = '';
const hash = (i) => i.toString(16).padStart(32, '0');
const buy = (i, o = {}) => ({ ref: hash(i), match: hash(i + 1e9), store: i % 3 ? 'steam' : 'epic', date: `20${String(12 + (i % 15)).padStart(2, '0')}-0${1 + (i % 9)}-15`, kind: 'purchase', items: [{ name: `Made Up Game ${i}` }], amount: 1000 + (i % 700) * 10, cur: 'INR', ...o });
const settings = { consent: { version: 1, day: '2026-12-01' } };
const lib = (purchases, more = {}) => ({ settings, data: { schema: 1, purchases, owned: [], wishes: [], rules: [], reads: {}, since: '2026-12-01', ...more } });
// Always from a blank page, so a check can never look at the screen before.
const go = async (view) => { await d.bringToFront(); await d.goto('about:blank'); await d.goto(`chrome-extension://${x.id}/${view.endsWith('.html') ? view : `dashboard.html${view}`}`); await d.waitForSelector('main > *'); };

before(async () => {
  x = await start();
  downloads = path.join(x.temp, 'downloads');
  await mkdir(downloads);
  const cdp = await x.browser.target().createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await x.put(lib([]));
  d = await x.dashboard();
});
after(async () => { await x.stop(); });

const downloaded = async (start) => { for (let i = 0; i < 100; i++) { const f = (await readdir(downloads)).find((n) => n.startsWith(start) && !n.endsWith('.crdownload')); if (f) return readFile(path.join(downloads, f), 'utf8'); await sleep(50); } throw new Error(`No file ${start}`); };

test('installed with no access to any website', async () => {
  const got = await (await x.worker()).evaluate(() => chrome.permissions.getAll());
  assert.deepEqual(got.origins, []);
  assert.deepEqual([...got.permissions].sort(), ['activeTab', 'scripting', 'storage']);
});

test('3,000 purchases open, search and page quickly', async () => {
  await x.put(lib(Array.from({ length: 3000 }, (_, i) => buy(i))));
  for (const [view, sign] of [['#overview', 'you spent'], ['#library', '3,000 games'], ['#purchases', '3,000 transactions']]) {
    const t = Date.now();
    await go(view); await waitText(d, sign);
    assert.ok(Date.now() - t < 2500, `${view} took ${Date.now() - t} ms`);
  }
  assert.equal(await d.$$eval('tbody tr', (r) => r.length), 200);
  await click(d, 'Show more (2,800 left)');
  assert.equal(await d.$$eval('tbody tr', (r) => r.length), 400);
  await go('#library');
  await d.type('#q', 'Made Up Game 2999');
  await waitText(d, 'You own Made Up Game 2999');
});

test('a year with hundreds of purchases still fits on its shelf', async () => {
  await x.put(lib(Array.from({ length: 400 }, (_, i) => buy(i, { date: '2025-05-05' }))));
  await go('#overview'); await waitText(d, 'smaller purchases');
  const fit = await d.$eval('.books', (b) => ({ over: b.scrollWidth - b.clientWidth, n: b.children.length }));
  assert.ok(fit.over <= 1, `overflows by ${fit.over}`);
  assert.equal(fit.n, 80);
});

test('exports: safe spreadsheet, full backup, and the backup restores everything', async () => {
  const data = lib([buy(1, { items: [{ name: '=HYPERLINK("http://x")' }], amount: 129950 }), buy(2, { refunded: true, cur: 'JPY', amount: 1200 })], { owned: [{ match: hash(5), store: 'steam', name: 'Free Thing', date: '2024-01-01', how: 'free' }], wishes: [{ store: 'epic', key: 'p:a', name: 'Wish', points: [{ day: '2026-12-02', amount: 500, cur: 'INR' }] }], rules: [{ page: 'a', own: 'b', same: false, label: 'A / B' }] });
  await x.put(data);
  await go('#settings'); await waitText(d, 'Your data');
  await click(d, 'Export purchases (CSV)');
  const csv = await downloaded('spendshelf-purchases');
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")","1299.50","INR","yes"`), csv);
  assert.ok(csv.includes('"1200","JPY","no"'));
  await click(d, 'Export games (CSV)'); assert.ok((await downloaded('spendshelf-games')).includes('Free Thing'));
  await click(d, 'Export a backup (JSON)');
  const backup = await downloaded('spendshelf-backup');
  await click(d, 'Delete all data'); await waitText(d, 'Delete all data?');
  await d.evaluate(() => [...document.querySelectorAll('dialog button')].find((b) => b.textContent === 'Delete all data').click());
  await waitText(d, 'Before Spendshelf reads a page');
  assert.deepEqual(await x.stored(), {}, 'everything is gone');
  await d.click('#agree'); await click(d, 'Continue'); await waitText(d, 'Fill your shelf');
  const file = path.join(x.temp, 'backup.json');
  await writeFile(file, backup);
  await go('#settings');
  await (await d.$('#import')).uploadFile(file);
  await waitText(d, 'Import this backup?');
  await click(d, 'Import'); await waitText(d, 'Your corrections');
  assert.deepEqual((await x.stored()).data, data.data);
  await writeFile(file, '{"app":"spendshelf","schema":1,"purchases":[{"amount":-1}]}');
  await (await d.$('#import')).uploadFile(file);
  await waitText(d, 'Nothing was imported'); await click(d, 'Close');
  await sleep(200);
  assert.deepEqual((await x.stored()).data, data.data, 'a bad file changes nothing');
  await click(d, 'Undo'); await sleep(200);
  assert.deepEqual((await x.stored()).data.rules, []);
});

test('two windows saving at once lose nothing', async () => {
  await x.put(lib([]));
  const other = await x.dashboard();
  const add = (page, from) => page.evaluate(async (n) => { const { update } = await import(chrome.runtime.getURL('lib/store.js')); await Promise.all(Array.from({ length: 20 }, (_, i) => update(({ data }) => { data.rules.push({ page: `p${n + i}`, own: 'o', same: true, label: 'l' }); }))); }, from);
  await Promise.all([add(d, 0), add(other, 100)]);
  assert.equal((await x.stored()).data.rules.length, 40);
  await other.close();
});

test('a full library is refused with a message and nothing is lost', async () => {
  await x.put(lib([buy(1)]));
  const said = await d.evaluate(async () => { const { update } = await import(chrome.runtime.getURL('lib/store.js')); try { await update(({ data }) => { data.since = 'x'.repeat(8 * 1024 * 1024); }); return 'saved'; } catch (e) { return e.message; } });
  assert.match(said, /run out of room/);
  assert.equal((await x.stored()).data.purchases.length, 1);
});

test('a damaged library is not overwritten, and can be deleted', async () => {
  await x.put(lib([buy(1)]));
  await d.evaluate(async () => { const { update } = await import(chrome.runtime.getURL('lib/store.js')); await update(() => {}); });
  const { library } = await x.raw();
  const broken = `${library.slice(0, -8)}AAAAAAAA`;
  await (await x.worker()).evaluate((b) => chrome.storage.local.set({ library: b }), broken);
  await go('#overview'); await waitText(d, 'library is damaged');
  const said = await d.evaluate(async () => { const { update } = await import(chrome.runtime.getURL('lib/store.js')); return update(() => {}).then(() => 'saved', (e) => e.message); });
  assert.match(said, /damaged/);
  assert.equal((await x.raw()).library, broken);
  await click(d, 'Delete the damaged library'); await waitText(d, 'Delete all data?');
  await d.evaluate(() => [...document.querySelectorAll('dialog button')].find((b) => b.textContent === 'Delete all data').click());
  await waitText(d, 'Before Spendshelf reads a page');
  assert.deepEqual(await x.raw(), {});
});

test('a window left open after "Delete all data" cannot save again', async () => {
  await x.put(lib([buy(1)]));
  const page = await x.store(URLS.history, f.steamHistory(f.DEMO_STEAM));
  const popup = await x.popup(page);
  await click(popup, 'Read this page'); await waitText(popup, 'Found 24 rows');
  await (await x.worker()).evaluate(() => chrome.storage.local.clear());
  await click(popup, 'Save 24 new items'); await waitText(popup, 'data was deleted');
  assert.deepEqual(await x.raw(), {});
  await popup.close(); await page.close();
});

test('when the browser has taken away access to Steam, the page says so and the button asks for it', { skip: !existsSync(path.join(EXTENSION, 'stores.js')) }, async () => {
  const at = Date.now() - 3600000;
  await x.put(lib([buy(1)]));
  await (await x.worker()).evaluate((s) => chrome.storage.local.set({ settings: s }), { ...settings, auto: { steam: true }, sync: { steam: { at, full: at, state: 'ok', added: 3, unread: 0, short: false, ask: [], tries: 0 } } });
  const p = await x.dashboard();
  await waitText(p, 'your browser no longer lets Spendshelf open Steam');
  // No program can press Allow in Chrome's own question, so the answers are played here.
  await p.evaluate(() => { globalThis.asked = []; globalThis.answer = false; chrome.permissions.request = async (o) => { globalThis.asked.push(o); return globalThis.answer; }; });
  const want = () => p.evaluate(async () => (await chrome.storage.session.get('want')).want?.store);
  await click(p, 'Update Steam now');
  await sleep(300);
  assert.deepEqual(await p.evaluate(() => globalThis.asked), [{ origins: ['https://store.steampowered.com/*'] }]);
  assert.notEqual(await want(), 'steam', 'refused, so nothing is started');
  await waitText(p, 'your browser no longer lets Spendshelf open Steam');
  await p.evaluate(() => { globalThis.answer = true; chrome.permissions.contains = async () => true; });
  await click(p, 'Update Steam now');
  await waitText(p, 'Updated today');
  assert.equal(await want(), 'steam');
  await p.close();
});

test('a library from before 1.2 keeps its Epic items, but not its Epic settings', async () => {
  const old = { consent: settings.consent, auto: { steam: false, epic: true }, warn: { steam: false, epic: true }, sync: { epic: { at: 1, full: 1, state: 'ok', added: 0, unread: 2, short: false, ask: [{ symbol: '$', options: ['USD', 'MXN'] }] } }, symbols: { steam: {}, epic: { $: 'USD' } } };
  const one = [buy(1), buy(3)]; // one from each store
  await x.put({ settings: old, data: lib(one, { wishes: [{ store: 'epic', key: 'p:a', name: 'Old Epic wish', points: [{ day: '2026-12-02', amount: 500, cur: 'INR' }] }], reads: { 'epic-history': { day: '2026-12-02', rows: 1, added: 1 } } }).data });
  await go('#overview');
  const seen = await waitText(d, 'on Steam and');
  assert.match(seen, /on 2 purchases: ₹[\d,.]+ on Steam and ₹[\d,.]+ on Epic\./);
  assert.ok(!/Connect Epic|Update Epic|Epic transactions|Which currency/.test(seen));
  await go('#library'); await waitText(d, 'Both stores');
  await go('#wishlist'); await waitText(d, 'Old Epic wish');
  assert.equal(await d.$('main a[href*="epicgames"]'), null);
  await go('#settings'); assert.ok(!(await waitText(d, 'Your data')).includes('Epic'));
  // The next change saves the library without losing anything.
  await go('#wishlist'); await click(d, 'Remove');
  await waitText(d, 'No games yet');
  const now = await x.stored();
  assert.deepEqual(now.data.purchases, one);
  assert.deepEqual([now.settings.warn, now.settings.symbols], [{ steam: false }, { steam: {} }]);
  // The store version has no settings for automatic updates.
  if (existsSync(path.join(EXTENSION, 'stores.js'))) assert.deepEqual([now.settings.auto, now.settings.sync], [{ steam: false }, {}]);
  // A Steam-only library shows no trace of a second store.
  const heads = () => d.$$eval('main th', (l) => l.map((e) => e.textContent));
  await go('#purchases'); await waitText(d, 'Every transaction'); assert.ok((await heads()).includes('Store'));
  await x.put(lib([buy(1)])); await go('#library'); assert.ok(!(await waitText(d, 'Do you already own it?')).includes('Both stores'));
  await go('#purchases'); await waitText(d, 'Every transaction'); assert.deepEqual(await heads(), ['Date', 'Items', 'Type', 'Amount']);
});

test('strange addresses and broken names do not blank the page', async () => {
  await x.put(lib([buy(1)], { wishes: [{ store: 'epic', key: 'p:a', name: 'Bad \ud800', points: [] }] }));
  await go('#constructor'); await waitText(d, 'What your games cost');
  await go('#wishlist'); await waitText(d, 'Wishlist'); assert.ok(await d.$('#nav a'));
});

test('data from a newer version is left alone', async () => {
  await x.put({ settings, data: { schema: 99, purchases: [buy(1)] } });
  await go('#overview'); await waitText(d, 'newer version');
  assert.equal((await x.stored()).data.schema, 99);
});

test('keyboard only: agree, move around, open and close a dialog', async () => {
  await (await x.worker()).evaluate(() => chrome.storage.local.clear());
  await go(''); await waitText(d, 'I understand and agree');
  const active = () => d.evaluate(() => { const e = document.activeElement; return `${e.tagName}:${(e.id || e.textContent || '').trim().slice(0, 40)}`; });
  const tabTo = async (want) => { for (let i = 0; i < 40; i++) { await d.keyboard.press('Tab'); if ((await active()).includes(want)) return; } throw new Error(`Tab never reached ${want}`); };
  await tabTo('agree'); await d.keyboard.press('Space'); await tabTo('Continue'); await d.keyboard.press('Enter');
  await waitText(d, 'Fill your shelf');
  await tabTo('Settings'); await d.keyboard.press('Enter'); await waitText(d, 'Automatic duplicate warnings');
  await tabTo('warn-steam'); await d.keyboard.press('Space'); await waitText(d, 'Turn on warnings for Steam?');
  await d.keyboard.press('Escape');
  await d.waitForFunction(() => !document.querySelector('dialog'));
  assert.equal(await d.$eval('#warn-steam', (b) => b.checked), false);
  assert.equal((await x.stored()).settings.warn?.steam, false);
});

test('every control has a name, contrast is readable, and nothing spills out, light and dark, wide and narrow', async () => {
  await x.put(lib([...Array.from({ length: 12 }, (_, i) => buy(i)), buy(50, { cur: 'EUR' }), buy(51, { kind: 'refund' })], { wishes: [{ store: 'steam', key: 'app:1', name: 'Wish', points: [{ day: '2026-12-02', amount: 500, cur: 'INR' }] }], rules: [{ page: 'a', own: 'b', same: false, label: 'A / B' }], reads: { 'steam-history': { day: '2026-12-02', rows: 5, added: 5 } } }));
  /** @type {string[]} */ const bad = [];
  const seen = new Set();
  for (const scheme of ['light', 'dark']) for (const width of [1200, 360]) {
    await d.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
    await d.setViewport({ width, height: 800 });
    for (const view of ['#overview', '#library', '#purchases', '#wishlist', '#settings', 'privacy.html', 'help.html']) {
      await go(view);
      seen.add(await d.$eval('h1', (h) => h.textContent));
      const found = await d.evaluate(() => {
        const out = [];
        const rgb = (c) => (c.match(/[\d.]+/g) ?? []).map(Number);
        const lum = ([r, g, b]) => { const f = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
        const back = (e) => { for (; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length < 4 || c[3] > 0) return c; } return [255, 255, 255]; };
        for (const e of document.querySelectorAll('body *')) {
          if (!e.getClientRects().length || ![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;
          const [a, b] = [lum(rgb(getComputedStyle(e).color)), lum(back(e))].sort((p, q) => q - p);
          const s = getComputedStyle(e); const big = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && s.fontWeight >= 700);
          const ratio = (a + 0.05) / (b + 0.05);
          if (ratio < (big ? 3 : 4.5)) out.push(`contrast ${ratio.toFixed(2)}: ${e.textContent.trim().slice(0, 40)}`);
        }
        for (const e of document.querySelectorAll('button, a, input:not([type=file]), select')) { const name = e.getAttribute('aria-label') || e.labels?.[0]?.textContent || e.textContent; if (!name.trim()) out.push(`no name: ${e.outerHTML.slice(0, 80)}`); }
        if (document.documentElement.scrollWidth > innerWidth) out.push(`page is ${document.documentElement.scrollWidth}px wide`);
        if (document.querySelectorAll('h1').length !== 1) out.push('needs exactly one h1');
        if (!document.documentElement.lang || !document.title) out.push('no language or title');
        return out;
      });
      bad.push(...found.map((f) => `${scheme} ${width} ${view}: ${f}`));
    }
  }
  assert.deepEqual(bad, []);
  assert.equal(seen.size, 7, 'each screen was really checked');
  await d.setViewport({ width: 1200, height: 900 });
});

test('no network requests outside the extension and no errors', () => {
  assert.deepEqual(x.requests.filter((u) => !u.startsWith(`chrome-extension://${x.id}/`) && !u.startsWith(`blob:chrome-extension://${x.id}/`)), []);
  assert.deepEqual(x.errors, []);
});

test('the security policy really blocks a network request', async () => {
  const said = await d.evaluate(() => fetch('https://store.steampowered.com/').then(() => 'allowed', () => 'blocked'));
  assert.equal(said, 'blocked');
  assert.ok(x.errors.some((e) => /Content Security Policy/.test(e)), 'blocked by our policy, not only by the test network');
});
