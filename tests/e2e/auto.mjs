// Shared by the tests of automatic updates: a browser with Steam already connected.
import { start, sleep } from './harness.mjs';

export async function connected() {
  const x = await start({ sites: true });
  await x.catchTabs();
  await (await x.agree()).close();
  const t = {
    x,
    /** @param {(s: any) => void} fn */
    async change(fn) { const s = (await x.raw()).settings; fn(s); await (await x.worker()).evaluate((v) => chrome.storage.local.set({ settings: v }), s); },
    /** Like a press on "Update now". */
    async ask(store) { await (await x.worker()).evaluate((s) => chrome.storage.session.set({ want: { store: s, at: Date.now() } }), store); },
    async last(store) { return (await x.raw()).settings?.sync?.[store]; },
    async idle(ms = 60000) {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (!(await (await x.worker()).evaluate(() => chrome.storage.session.get('running'))).running) return;
      throw new Error('Still running');
    },
    /** One whole update, and how it ended. */
    async run(store) { const was = (await t.last(store))?.at ?? 0; await t.ask(store); await t.ended(store, was); return t.last(store); },
    async ended(store, was) {
      for (const end = Date.now() + 60000; Date.now() < end; await sleep(50)) if (((await t.last(store))?.at ?? 0) > was) return t.idle();
      throw new Error('It did not start');
    },
    /** The open tab at this address. */
    async tab(url, ms = 10000) {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) { const target = x.browser.targets().find((q) => q.type() === 'page' && q.url() === url); if (target) return target.page(); }
      throw new Error(`No tab at ${url}`);
    },
  };
  await t.change((s) => { s.auto.steam = true; });
  return t;
}
