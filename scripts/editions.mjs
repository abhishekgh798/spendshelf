// Two versions come from the same code.
// "full":  extension/ as it is, with automatic updates. For GitHub.
// "store": the same without automatic updates, for the Chrome Web Store. It reads a page only when you click.
//          The code for automatic updates is left out, not switched off.
// Marks in the code:  // full-only       this line is left out of the store version
//                     // full-only { }   so are the lines between these two
//                     // store-only: x   x is used only in the store version
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dir = path.join(root, 'extension');
const LEFT_OUT = ['auto.js', 'stores.js', 'next.js', 'lib/sync.js'];

/** @param {string} text @param {string} name */
export function storeText(text, name) {
  const out = []; let skip = false;
  for (const line of text.split('\n')) {
    if (/^\s*\/\/ full-only \{$/.test(line)) { if (skip) throw new Error(`${name}: a mark inside a mark`); skip = true; continue; }
    if (/^\s*\/\/ full-only \}$/.test(line)) { if (!skip) throw new Error(`${name}: an end without a start`); skip = false; continue; }
    if (skip || /(\/\/ full-only|<!-- full-only -->)$/.test(line)) continue;
    out.push(line.replace(/^(\s*)(?:\/\/ store-only: (.*)|<!-- store-only: (.*) -->)$/, (_, space, js, html) => space + (js ?? html)));
  }
  if (skip) throw new Error(`${name}: a start without an end`);
  const done = out.join('\n');
  if (/(full|store)-only/.test(done)) throw new Error(`${name}: a mark was not understood`);
  return done;
}

/** @param {'full' | 'store'} edition @returns {Promise<{ name: string, data: Buffer }[]>} */
export async function filesOf(edition) {
  const names = (await readdir(dir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile())
    .map((f) => path.relative(dir, path.join(f.parentPath, f.name)).replaceAll('\\', '/')).sort();
  if (edition === 'store') for (const n of LEFT_OUT) if (!names.includes(n)) throw new Error(`${n} is missing`);
  return Promise.all(names.filter((n) => edition === 'full' || !LEFT_OUT.includes(n)).map(async (name) => {
    const raw = await readFile(path.join(dir, name));
    if (name.endsWith('.png')) return { name, data: raw };
    // Windows may save text with other line ends; make them equal everywhere.
    let text = raw.toString('utf8').replaceAll('\r\n', '\n');
    if (edition === 'store') text = storeText(text, name);
    return { name, data: Buffer.from(text) };
  }));
}
