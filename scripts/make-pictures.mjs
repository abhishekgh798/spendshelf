// Takes the store pictures from the real extension, filled with made-up games.
// Usage: node scripts/make-pictures.mjs <folder> [--all]   (--all adds every screen, for a visual check)
// For the Chrome Web Store, run build-store.mjs first and set SPENDSHELF_DIR to dist/store.
import { access, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { start, click, waitText, sleep, URLS, EXTENSION } from '../tests/e2e/harness.mjs';
import * as f from '../tests/fixtures/pages.mjs';

const out = path.resolve(process.argv[2] ?? 'dist/pictures');
const all = process.argv.includes('--all');
await mkdir(out, { recursive: true });
const full = await access(path.join(EXTENSION, 'stores.js')).then(() => true, () => false);
const x = await start();
const file = (name) => path.join(out, `${name}.png`);
try {
  const look = (page, scheme) => page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
  const shot = async (page, name, scheme = 'light') => { await page.bringToFront(); await look(page, scheme); await sleep(150); await page.screenshot({ path: file(name) }); };
  const small = async (popup) => { await look(popup, 'light'); await popup.evaluate(() => { document.body.style.zoom = '1.294'; }); await sleep(200); const box = await popup.$('body'); const pic = await box.screenshot({ encoding: 'base64' }); await popup.evaluate(() => { document.body.style.zoom = ''; }); return `data:image/png;base64,${pic}`; };
  const icon = `data:image/png;base64,${await readFile(new URL('../extension/icons/128.png', import.meta.url), 'base64')}`;
  const compose = async (name, width, height, html) => {
    const page = await x.browser.newPage();
    await page.setViewport({ width, height });
    await page.setContent(`<!DOCTYPE html><style>*{box-sizing:border-box;margin:0}body{width:${width}px;height:${height}px;background:#e6ebef;color:#15273b;font-family:Bahnschrift,"DIN Alternate","Segoe UI",sans-serif;display:flex;align-items:center}h1{font-size:46px;line-height:1.1;font-weight:600}p{font:22px/1.45 "Segoe UI",sans-serif;margin-top:20px}img.pop{border-radius:10px;border:1px solid #c3ced8}</style>${html}`);
    await page.bringToFront(); await sleep(150);
    await page.screenshot({ path: file(name) }); await page.close();
  };

  const d = await x.dashboard('', 1280);
  await d.setViewport({ width: 1280, height: 800 });
  if (all) await shot(d, 'x-consent');
  await d.bringToFront(); await d.click('#agree'); await click(d, 'Continue'); await waitText(d, 'Fill your shelf');
  if (all) await shot(d, 'x-empty');

  const page = await x.store(URLS.history, f.steamHistory(f.DEMO_STEAM));
  const popup = await x.popup(page);
  await click(popup, 'Read this page'); await waitText(popup, 'Found 24 rows');
  const found = await small(popup);
  await click(popup, 'Save 24 new items'); await waitText(popup, '24 new items saved');
  await popup.close(); await page.close();
  for (const [url, html] of [[URLS.licenses, f.steamLicenses(f.DEMO_LICENSES)], [URLS.wishlist, f.steamWishlist(f.DEMO_WISHES)]]) await (await x.readAndSave(url, html)).page.close();
  const game = await x.store('https://store.steampowered.com/app/903/Paper_Comet_Club/', f.steamGame('903', 'Paper Comet Club', { price: '649', shown: '₹ 649' }));
  const own = await x.popup(game);
  await waitText(own, 'You own this');
  const owned = await small(own);
  await own.close(); await game.close();

  await compose('2-check-before-you-buy', 1280, 800, `<div style="width:560px;margin-left:110px"><h1>Check before you buy it twice</h1><p>Click Spendshelf on a Steam game page. It tells you if the game is already in your library, and what you paid.</p></div><img class="pop" src="${owned}" style="margin-left:70px">`);
  await compose('3-read-a-list', 1280, 800, `<img class="pop" src="${found}" style="margin-left:110px"><div style="width:560px;margin-left:80px"><h1>Read a list when you choose</h1><p>Open your purchase history on Steam, click Spendshelf, then “Read this page”. You see what it found first. Nothing is saved until you press Save.</p></div>`);
  await compose('promo-440x280', 440, 280, `<div style="margin:auto;text-align:center"><img src="${icon}" width="104"><h1 style="font-size:44px;margin-top:10px">Spendshelf</h1><p style="font-size:19px;margin-top:6px">See what your PC games cost</p></div>`);

  await d.bringToFront();
  const go = async (view) => { await d.goto('about:blank'); await d.goto(`chrome-extension://${x.id}/dashboard.html${view}`); await d.waitForSelector('main > *'); };
  for (const [view, name] of [['overview', '1-overview'], ['library', 'x-library'], ['purchases', 'x-purchases'], ['wishlist', '4-wishlist'], ['settings', '5-settings']]) {
    if (name.startsWith('x') && !all) continue;
    await go(`#${view}`);
    await shot(d, name);
    if (all) await shot(d, `x-${view}-dark`, 'dark');
  }
  if (full) {
  // Connected, for the picture only.
  await (await x.worker()).evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); const at = Date.now(); const one = { at, full: at, state: 'ok', unread: 0, short: false, ask: [] }; settings.auto = { steam: true }; settings.sync = { steam: { ...one, added: 3 } }; await chrome.storage.local.set({ settings }); });
  await go('#overview'); await waitText(d, 'Updated today'); await look(d, 'light'); await d.bringToFront(); await sleep(150);
  const stores = `data:image/png;base64,${await (await d.evaluateHandle(() => document.querySelector('#stores').closest('.sheet'))).screenshot({ encoding: 'base64' })}`;
  await compose('x-connect-once', 1280, 800, `<div style="margin:0 120px"><h1>Connect once. It keeps itself up to date</h1><p style="margin-bottom:44px">Spendshelf reads your own purchase lists in the background, at most once a day. Nothing leaves your computer.</p><img class="pop" src="${stores}"></div>`);
  if (all) { await click(d, 'Disconnect Steam'); await waitText(d, 'Connect Steam'); await click(d, 'Connect Steam'); await waitText(d, 'I accept'); await shot(d, 'x-connect'); }
  }
  if (all) { await d.setViewport({ width: 400, height: 800 }); await go('#overview'); await shot(d, 'x-narrow'); }
} finally { await x.stop(); }
