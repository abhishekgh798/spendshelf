// Writes the Chrome Web Store version to dist/store, checks its types, and with --test runs the browser tests on it.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { filesOf } from './editions.mjs';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'dist', 'store');
await rm(out, { recursive: true, force: true });
for (const { name, data } of await filesOf('store')) { const f = path.join(out, name); await mkdir(path.dirname(f), { recursive: true }); await writeFile(f, data); }
await writeFile(path.join(root, 'dist', 'tsconfig.store.json'), JSON.stringify({ extends: '../tsconfig.json', compilerOptions: { typeRoots: ['../node_modules/@types'] }, include: ['store/**/*.js'] }));
const run = (/** @type {string[]} */ args) => { const r = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, SPENDSHELF_DIR: out } }); if (r.status) process.exit(r.status); };
run(['node_modules/typescript/bin/tsc', '-p', 'dist/tsconfig.store.json']);
console.log('The store version is in dist/store.');
if (process.argv.includes('--test')) run(['--test', '--test-concurrency=2', ...['reading', 'dashboard', 'warnings'].map((n) => `tests/e2e/${n}.test.mjs`), 'tests/store/store.test.mjs']);
