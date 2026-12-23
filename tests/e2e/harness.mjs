// Starts a real Chrome with the extension. Store addresses are answered with
// made-up pages, and every other address is blocked, so no test can reach the internet.
import puppeteer from 'puppeteer';
import { cp, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// SPENDSHELF_DIR tests another copy, such as the extracted release ZIP.
export const EXTENSION = process.env.SPENDSHELF_DIR ?? fileURLToPath(new URL('../../extension', import.meta.url));
const { unseal } = await import(new URL(`file:///${EXTENSION.replaceAll('\\', '/').replace(/^\//, '')}/lib/vault.js`).href);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @param {{ sites?: boolean, dir?: string, profile?: string, pages?: Record<string, any>, width?: number, scheme?: string }} [opts] */
export async function start(opts = {}) {
  const temp = await mkdtemp(path.join(tmpdir(), 'spendshelf-'));
  let dir = opts.dir ?? EXTENSION;
  if (opts.sites) {
    // A TEST COPY whose site access is granted at install, because no program can press
    // "Allow" in Chrome's own question. The shipped manifest is never changed.
    dir = path.join(temp, 'extension');
    await cp(EXTENSION, dir, { recursive: true });
    const m = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'));
    m.host_permissions = m.optional_host_permissions;
    delete m.optional_host_permissions;
    await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(m));
  }
  const browser = await puppeteer.launch({
    enableExtensions: [dir], protocolTimeout: 15000, userDataDir: opts.profile ?? path.join(temp, 'profile'),
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-first-run', '--lang=en-IN', '--disable-component-update', '--disable-background-networking'],
    env: { ...process.env, LANGUAGE: 'en_IN' },
  });
  const worker = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('/background.js'), { timeout: 15000 });
  const id = new URL(worker.url()).host;
  const pages = { ...opts.pages };
  /** @type {string[]} */ const requests = []; // what the extension's own pages and worker asked for
  /** @type {string[]} */ const errors = [];

  /** Answers every store address with the made-up page. @param {import('puppeteer').Page} page */
  async function answer(page) {
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const got = typeof pages[r.url()] === 'function' ? pages[r.url()]() : pages[r.url()];
      if (got === undefined) return r.respond({ status: 404, body: '' });
      if (got.redirect) return r.respond({ status: 302, headers: { location: got.redirect } });
      return r.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: got });
    });
  }

  const ctx = {
    /** Every tab the extension opened by itself, and whether it was in the background. @type {{ url: string, active: boolean }[]} */
    opened: [],
    /** Tabs the extension opens start empty, so the test can answer them before they load. */
    async catchTabs() {
      const w = await ctx.worker();
      await w.evaluate(() => {
        const real = chrome.tabs.create.bind(chrome.tabs);
        globalThis.opened = [];
        chrome.tabs.create = (o) => { globalThis.opened.push({ url: o.url, active: o.active }); return real({ ...o, url: `about:blank#${encodeURIComponent(o.url)}` }); };
      });
      browser.on('targetcreated', async (t) => {
        if (!t.url().startsWith('about:blank#')) return;
        const url = decodeURIComponent(t.url().slice(12));
        try { const page = await t.asPage(); await answer(page); await page.goto(url).catch(() => {}); } catch { /* closed */ }
      });
    },
    async openedTabs() { return (await ctx.worker()).evaluate(() => globalThis.opened.splice(0).filter((o) => !o.url.startsWith('chrome-extension:'))); },
    browser, id, pages, requests, errors, temp,
    worker: async () => (await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().includes(id))).worker(),
    /** Open a store address and answer it with the made-up page. @param {string} url @param {string} [html] */
    async store(url, html) {
      if (html !== undefined) pages[url] = html;
      const page = await browser.newPage();
      await answer(page);
      await page.goto(url);
      return page;
    },
    /** Click the toolbar icon on this tab, like a person would, and return the popup. @param {import('puppeteer').Page} page */
    async popup(page) {
      await page.bringToFront();
      const isPopup = (t) => t.url() === `chrome-extension://${id}/popup.html`;
      for (const old of browser.targets().filter(isPopup)) await (await old.asPage()).close().catch(() => {});
      const extension = (await browser.extensions()).get(id);
      // Right after Chrome starts on a slow computer, a click on the icon can open nothing. Then click again.
      let found = null;
      for (let i = 0; i < 3 && !found; i++) {
        const next = browser.waitForTarget(isPopup, { timeout: 8000 }).catch(() => null);
        await page.bringToFront();
        await extension.triggerAction(page);
        found = await next;
      }
      if (!found) throw new Error('The popup did not open after three clicks');
      const popup = await found.asPage();
      // Chrome closes a popup by itself when it loses focus. Closing it again is then no failure.
      const close = popup.close.bind(popup);
      popup.close = () => close().catch((e) => { if (!/No target with given id|Target closed|Session closed/.test(String(e))) throw e; });
      watch(popup);
      await popup.waitForSelector('main > *');
      return popup;
    },
    /** @param {string} [hash] @param {number} [width] */
    async dashboard(hash = '', width = 1200) {
      const page = await browser.newPage();
      watch(page);
      await page.setViewport({ width, height: 900 });
      await page.goto(`chrome-extension://${id}/dashboard.html${hash}`);
      await page.waitForSelector('main > *');
      return page;
    },
    async agree() {
      const d = await ctx.dashboard();
      await d.click('#agree');
      await click(d, 'Continue');
      await d.waitForSelector('#nav:not([hidden])');
      return d;
    },
    /** Exactly what is in Chrome's storage. */
    async raw() { return (await ctx.worker()).evaluate(() => chrome.storage.local.get()); },
    /** The same, with the library opened. @returns {Promise<any>} */
    async stored() { const { library, key, ...rest } = await ctx.raw(); return library ? { ...rest, data: await unseal(library, key) } : rest; },
    /** @param {any} data */
    async put(data) { await (await ctx.worker()).evaluate(async (d) => { await chrome.storage.local.clear(); await chrome.storage.local.set(d); }, data); },
    /** Read a page and press Save. @param {string} url @param {string} [html] */
    async readAndSave(url, html) {
      const page = await ctx.store(url, html);
      const popup = await ctx.popup(page);
      await click(popup, 'Read this page');
      await waitText(popup, 'Found ');
      await clickStart(popup, 'Save ');
      const said = await waitText(popup, /new items? saved|items? updated|Everything was already saved/);
      await popup.close().catch(() => {});
      return { page, said };
    },
    async stop() { await browser.close(); await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); },
  };
  /** @param {import('puppeteer').Page} page */
  function watch(page) {
    page.on('request', (r) => requests.push(r.url()));
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  }
  return ctx;
}

const text = (page) => page.evaluate(() => document.body.innerText);
export { text };

/** @param {import('puppeteer').Page} page @param {string | RegExp} want */
export async function waitText(page, want, timeout = 8000) {
  const end = Date.now() + timeout;
  let last = '';
  while (Date.now() < end) {
    last = await text(page).catch(() => last);
    if (typeof want === 'string' ? last.includes(want) : want.test(last)) return last;
    await sleep(40);
  }
  throw new Error(`Did not see ${want}. The page said:\n${last}`);
}

/** @param {import('puppeteer').Page} page @param {(label: string) => boolean} match */
async function clickBy(page, match, what) {
  for (const b of await page.$$('button, a.btn')) {
    const label = await b.evaluate((e) => (e.getClientRects().length ? e.textContent.trim() : ''));
    if (label && match(label)) { await b.click(); return; }
  }
  throw new Error(`No button “${what}”. The page said:\n${await text(page)}`);
}
/** @param {import('puppeteer').Page} page @param {string} label */
export const click = (page, label) => clickBy(page, (t) => t === label, label);
/** @param {import('puppeteer').Page} page @param {string} label */
export const clickStart = (page, label) => clickBy(page, (t) => t.startsWith(label), `${label}…`);

export const URLS = {
  history: 'https://store.steampowered.com/account/history/', licenses: 'https://store.steampowered.com/account/licenses/', wishlist: 'https://store.steampowered.com/wishlist/profiles/1/',
};
