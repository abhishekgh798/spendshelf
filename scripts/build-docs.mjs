// The website's privacy and help pages are exact copies of the ones in the Chrome Web Store version, so they can
// never say something different. privacy-github.html is the one of the version with automatic updates.
// "node scripts/build-docs.mjs" copies them. With --check it only compares, and fails if they differ.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { filesOf } from './editions.mjs';

const root = path.resolve(import.meta.dirname, '..');
const check = process.argv.includes('--check');
let bad = 0;
for (const [edition, from, to] of /** @type {const} */ ([['store', 'privacy.html', 'privacy.html'], ['full', 'privacy.html', 'privacy-github.html'], ['store', 'help.html', 'support.html'], ['full', 'style.css', 'style.css'], ['full', 'icons/128.png', 'icon.png']])) {
  let want = (await filesOf(edition)).find((f) => f.name === from)?.data ?? Buffer.alloc(0);
  if (edition === 'full' && from.endsWith('.html')) want = Buffer.from(want.toString('utf8').replace(/ <!-- full-only -->$/gm, '').replace(/^<!-- store-only: .* -->\n/gm, ''));
  const file = path.join(root, 'docs', to);
  if (!check) await writeFile(file, want);
  else { const have = await readFile(file).catch(() => Buffer.alloc(0)); if (!(to.endsWith('.png') ? have : Buffer.from(have.toString('utf8').replaceAll('\r\n', '\n'))).equals(want)) { console.error(`docs/${to} is out of date. Run: npm run docs`); bad = 1; } }
}
if (check && !bad) console.log('The website pages match the extension.');
process.exit(bad);
