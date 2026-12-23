// Makes two ZIPs from extension/: dist/spendshelf-<version>.zip for GitHub, and dist/spendshelf-store-<version>.zip
// for the Chrome Web Store, without automatic updates (see editions.mjs). The same files always give the same ZIP,
// so anyone can rebuild it and compare the SHA-256 with the one in the release.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { deflateRawSync, crc32 } from 'node:zlib';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { filesOf } from './editions.mjs';

const root = path.resolve(import.meta.dirname, '..');
const dir = path.join(root, 'extension');
const { version } = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'));
for (const edition of /** @type {const} */ (['full', 'store'])) {
  const entries = await filesOf(edition);
  entries.push({ name: 'LICENSE', data: Buffer.from((await readFile(path.join(root, 'LICENSE'), 'utf8')).replaceAll('\r\n', '\n')) });

  const parts = []; const list = []; let at = 0;
  for (const { name, data } of entries) {
    const n = Buffer.from(name); const z = deflateRawSync(data, { level: 9 });
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x0800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(0x5c21, 8); // 1 Jan 2026
    h.writeUInt32LE(crc32(data), 10); h.writeUInt32LE(z.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(n.length, 22);
    parts.push(Buffer.from('PK\x03\x04'), h, n, z);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10);
    list.push(Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), h, tail, n);
    at += 30 + n.length + z.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(entries.length, 4); end.writeUInt16LE(entries.length, 6); end.writeUInt32LE(directory.length, 8); end.writeUInt32LE(at, 12);
  const zip = Buffer.concat([...parts, directory, Buffer.from('PK\x05\x06'), end]);
  await mkdir(path.join(root, 'dist'), { recursive: true });
  const file = path.join(root, 'dist', `spendshelf-${edition === 'store' ? 'store-' : ''}${version}.zip`);
  await writeFile(file, zip);
  console.log(`${file}\n${entries.length} files, ${zip.length} bytes\nSHA-256 ${createHash('sha256').update(zip).digest('hex')}`);
}
