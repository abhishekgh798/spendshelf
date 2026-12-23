// Fails if the extension breaks one of its own safety rules, or if private data gets into the repository.
import { readFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';

const bad = [];
const root = path.resolve(import.meta.dirname, '..');
const ext = path.join(root, 'extension');
const m = JSON.parse(await readFile(path.join(ext, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const same = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) bad.push(`${what}: ${JSON.stringify(a)}`); };

same(m.manifest_version, 3, 'manifest version');
same([...m.permissions].sort(), ['activeTab', 'scripting', 'storage'], 'permissions');
same([...m.optional_host_permissions].sort(), ['https://store.steampowered.com/*'], 'optional sites');
for (const k of ['host_permissions', 'content_scripts', 'web_accessible_resources', 'externally_connectable', 'optional_permissions', 'key', 'update_url']) same(m[k], undefined, `manifest ${k}`);
const csp = m.content_security_policy?.extension_pages ?? '';
for (const part of ["default-src 'none'", "script-src 'self'", "connect-src 'none'", "object-src 'none'"]) if (!csp.includes(part)) bad.push(`content security policy lacks ${part}`);
if (/unsafe|https?:|\*/.test(csp)) bad.push('content security policy allows too much');
same(m.version, pkg.version, 'versions differ');
if (Object.keys(pkg.dependencies ?? {}).length) bad.push('the extension must not ship packages');
for (const [n, v] of Object.entries(pkg.devDependencies)) if (!/^\d+\.\d+\.\d+$/.test(v)) bad.push(`${n} is not locked to one version`);

const files = (await readdir(ext, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
const ACTS = 'acts on a page';
const never = [
  [/\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|createContextualFragment|setHTML\w*)\b/, 'writes page text as HTML'],
  [/\beval\s*\(|new\s+Function|setTimeout\s*\(\s*['"`]/, 'runs text as code'],
  [/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|WebTransport|importScripts)\b/, 'can use the network'],
  [/document\.cookie|chrome\.cookies|localStorage|sessionStorage|indexedDB/, 'touches cookies or page storage'],
  [/\.(click|submit|requestSubmit|scrollIntoView)\s*\(|\b(scrollTo|scrollBy|dispatchEvent)\s*\(/, ACTS],
  [/\blocation(\.href)?\s*=[^=]|\blocation\.(assign|replace|reload)\s*\(|\bwindow\.open\b/, 'opens another page'],
  [/executeScript/, 'runs a script in a page'],
  [/chrome\.(runtime\.(onMessage|sendMessage|connect|onConnect)|tabs\.(create|update|reload|remove|sendMessage|connect)|windows)\b/, 'sends messages or drives tabs'],
];
// The only exceptions, as whole lines, each for one rule: saving an exported file, opening our own page,
// and automatic updates (sync.js), which open the store's own lists and close that tab again.
const allowed = [
  ['extension/background.js', 'sends messages or drives tabs', "if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });"],
  ['extension/dashboard.js', 'acts on a page', 'if (moved) { main.focus(); scrollTo(0, 0); }'],
  ['extension/dashboard.js', 'acts on a page', "h('div', { class: 'row' }, button('Export purchases (CSV)', () => exportPurchases(data)), button('Export games (CSV)', () => exportGames(data)), button('Export a backup (JSON)', () => save(`spendshelf-backup-${today()}.json`, 'application/json', makeBackup(data, today()))), button('Import a backup', () => file.click()), file),"],
  ['extension/dashboard.js', 'acts on a page', "h('a', { href: url, download: name }).click();"],
  ['extension/popup.js', 'sends messages or drives tabs', "const openDashboard = (hash = '') => { chrome.tabs.create({ url: chrome.runtime.getURL(`dashboard.html${hash}`) }); window.close(); };"],
  ['extension/lib/read.js', 'runs a script in a page', "const [result] = await chrome.scripting.executeScript({ target: { tabId }, files: ['reader.js'] });"],
  ['extension/lib/sync.js', 'sends messages or drives tabs', 'if (ours) await chrome.tabs.remove(id).catch(() => {});'],
  ['extension/lib/sync.js', 'sends messages or drives tabs', 'const { id } = await chrome.tabs.create({ url: guide.url, active: false });'],
  ['extension/lib/sync.js', 'runs a script in a page', "try { done = (await inTime(chrome.scripting.executeScript({ target: { tabId: id }, files: ['next.js'] })))[0]?.result; }"],
];
// The one file that may press buttons in a page is locked to its reviewed text.
// Changed it on purpose? Test it, have it reviewed, then put the new value here.
const NEXT = 'd453ddabd78041cae00bcb44234cf49da4457ef495886ac4efd52dad0b8f1576';
if (createHash('sha256').update((await readFile(path.join(ext, 'next.js'), 'utf8')).replaceAll('\r\n', '\n')).digest('hex') !== NEXT) bad.push('extension/next.js changed: review it, then update NEXT in scripts/check-rules.mjs');

/** The line without comments. Only whole comments are taken out, never code next to one. */
function codeOf(text) {
  let inside = false;
  return text.split('\n').map((line) => {
    let code = line.replace(/\/\*\*.*?\*\//g, ' ');
    if (inside) { const end = code.indexOf('*/'); if (end < 0) return ''; inside = false; code = code.slice(end + 2); }
    const open = code.match(/^\s*\/\*/);
    if (open && !code.includes('*/')) { inside = true; return ''; }
    return /^\s*\/\//.test(code) ? '' : code.trim();
  });
}
for (const f of files) {
  const rel = path.relative(root, f).replaceAll('\\', '/');
  if (!/\.(js|html|css|json|png)$/.test(f)) { bad.push(`${rel}: unexpected file`); continue; }
  if (f.endsWith('.png')) continue;
  const text = await readFile(f, 'utf8');
  if (f.endsWith('.js')) codeOf(text).forEach((code, i) => {
    for (const [re, why] of never) if (re.test(code) && !(why === ACTS && rel === 'extension/next.js') && !allowed.some(([file, rule, line]) => rel === file && rule === why && line === code)) bad.push(`${rel}:${i + 1} ${why}: ${code}`);
  });
  if (f.endsWith('.html') && (/<script(?![^>]*\bsrc=)/i.test(text) || /\son\w+\s*=/i.test(text) || /\sstyle\s*=|<style/i.test(text) || /(src|href)\s*=\s*["']?(https?:)?\/\/[^"']*\.(js|css|woff2?|png|jpg)/i.test(text))) bad.push(`${rel}: inline code or a file from another site`);
  if (f.endsWith('.css') && /url\(|@import/.test(text)) bad.push(`${rel}: loads a file`);
}

// Nothing private in any tracked or new file, or in any earlier version of one.
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
if (path.basename(git('rev-parse', '--show-toplevel').trim()) === path.basename(root)) {
  // Extra words to look for (your name, email) go in a file outside the repository: SPENDSHELF_PRIVATE=path
  const own = process.env.SPENDSHELF_PRIVATE ? (await readFile(process.env.SPENDSHELF_PRIVATE, 'utf8')).split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
  const secret = [/-----BEGIN [A-Z ]*PRIVATE KEY/, /\b(ghp|gho|github_pat|sk|xox[abp])[-_][A-Za-z0-9_-]{16,}/, /\bAKIA[0-9A-Z]{16}\b/, /\bAIza[0-9A-Za-z_-]{30,}/, /[\w.+-]+@(gmail|outlook|hotmail|yahoo|icloud|proton\w*)\.\w+/i, /[A-Za-z]:[\\/]+(Users|AI)[\\/]/];
  const look = (text, where) => { for (const re of secret) { const hit = re.exec(text); if (hit) bad.push(`${where}: looks private: ${hit[0].slice(0, 12)}…`); } own.forEach((w, i) => { if (text.toLowerCase().includes(w.toLowerCase())) bad.push(`${where}: contains private word ${i + 1}`); }); };
  for (const f of git('ls-files', '-co', '--exclude-standard').split('\n').filter(Boolean)) look(await readFile(path.join(root, f), 'latin1').catch(() => ''), f);
  let history = ''; try { history = git('log', '--all', '-p', '--format=%an %ae %cn %ce %B'); } catch { /* no commits yet */ }
  look(history, 'git history');
}

if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
console.log(`Rules hold in ${files.length} extension files.`);
