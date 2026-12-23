// Makes docs/sample-library.json: a backup full of made-up purchases, for trying Spendshelf without a store account.
// "Portal 2" is the one real name in it, so the duplicate check can be tried on a real Steam page. Nobody's purchases are used.
import { writeFile } from 'node:fs/promises';
import * as f from '../tests/fixtures/pages.mjs';
import { readHistory, readLicenses, readWishlist } from '../extension/lib/records.js';
import { makeBackup, readBackup } from '../extension/lib/backup.js';

const day = '2026-12-01';
const ctx = { lang: 'en', today: '2026-12-23', symbols: {} };
const steam = f.DEMO_STEAM.map((r) => ({ date: r.date, type: r.type, total: r.total, order: r.order, wallet: r.change ? '+' : '', items: r.items.map((i) => (typeof i === 'string' ? { name: i } : { name: i.name, refunded: !!i.refunded })) }));
steam.push({ date: '5 Jul, 2023', type: 'Purchase', total: '₹ 120', order: '7000000000000000099', wallet: '', items: [{ name: 'Portal 2' }] });
const a = await readHistory(steam, ctx);
const c = await readLicenses(f.DEMO_LICENSES.map(([date, name, how]) => ({ date, name, how })), ctx);
const w = readWishlist(f.DEMO_WISHES.map(([app, name, ...prices]) => ({ app, name, prices })), { ...ctx, today: day });
const text = makeBackup({ schema: 1, purchases: a.rows, owned: c.rows, wishes: w.rows, rules: [], reads: {}, since: day }, day);
const back = readBackup(text);
if (!back.ok || back.skipped || a.problems.length + c.problems.length + w.problems.length) throw new Error('The sample is not complete');
await writeFile(new URL('../docs/sample-library.json', import.meta.url), `${text}\n`);
console.log(`${a.rows.length} transactions, ${c.rows.length} licenses, ${w.rows.length} wishlist games`);
