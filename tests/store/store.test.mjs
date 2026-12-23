// The Chrome Web Store version: does it really read only on a click? Run with "npm run test:store".
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { start, sleep, text, waitText, EXTENSION, URLS } from '../e2e/harness.mjs';
import * as f from '../fixtures/pages.mjs';

let x;
before(async () => { x = await start({ sites: true }); await x.catchTabs(); });
after(() => x?.stop());

test('it contains nothing that runs by itself', async () => {
  const files = (await readdir(EXTENSION, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
  assert.ok(files.length > 20);
  for (const file of files) {
    assert.ok(!/(^|[\\/])(auto|stores|next|sync)\.js$/.test(file), file);
    if (file.endsWith('.png')) continue;
    const said = await readFile(file, 'utf8');
    if (file.endsWith('.js')) assert.ok(!/SYNC_SITES|SyncState|\bauto\b|'waiting'/.test(said), file);
    for (const word of [/(full|store)-only/, /automatic update/i, /\bconnect (steam|epic|a store)/i, /load_more_button|license_paginator_next['"]\)\.click|\bscrollBy\b/, /epicgames/, /onStartup|chrome\.alarms/, /tabs\.create\(\{ url: (?!chrome\.runtime\.getURL)/]) if (!(file.endsWith('reader.js') && /load_more/.test(String(word)))) assert.ok(!word.test(said), `${path.basename(file)}: ${word}`);
  }
});

test('nothing opens or reads by itself, even with settings from the GitHub version', async () => {
  const d = await x.agree();
  assert.ok(!/connect steam|update steam/i.test(await text(d)));
  await waitText(d, 'Bring it up to date');
  await (await x.worker()).evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, auto: { steam: true } } }); });
  const w = await x.worker();
  await w.evaluate(() => { const real = chrome.scripting.executeScript.bind(chrome.scripting); globalThis.ran = 0; chrome.scripting.executeScript = (o) => { globalThis.ran++; return real(o); }; });
  await d.reload();
  const page = await x.store(URLS.history, f.steamHistory(f.DEMO_STEAM));
  await page.goto(URLS.history);
  await sleep(1500);
  assert.deepEqual(await x.openedTabs(), []);
  assert.equal(await w.evaluate(() => globalThis.ran), 0);
  assert.equal((await x.stored()).data.purchases.length, 0);
  await page.close(); await d.close();
});
