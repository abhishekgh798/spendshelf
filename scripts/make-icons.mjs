// Draws the icons and saves them as PNG files. Run it only when the icon changes.
import puppeteer from 'puppeteer';
import { writeFile, mkdir } from 'node:fs/promises';

const out = new URL('../extension/icons/', import.meta.url);
await mkdir(out, { recursive: true });
// Three books on a shelf. The one in the middle stands out: the game you already own.
const svg = (books, pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="100%" height="100%">
  <rect x="${pad}" y="${pad}" width="${16 - 2 * pad}" height="${16 - 2 * pad}" rx="${3 - pad / 2}" fill="#15273b"/>
  <g transform="translate(8 8) scale(${(16 - 2 * pad) / 16}) translate(-8 -8)">${books}<rect x="2" y="12" width="12" height="2" fill="#e6ecef"/></g></svg>`;
const books = '<rect x="3" y="5" width="3" height="7" fill="#5b9ef0"/><rect x="7" y="2" width="3" height="10" fill="#ffd166"/><rect x="11" y="4" width="2" height="8" fill="#f47230"/>';

const browser = await puppeteer.launch();
const page = await browser.newPage();
for (const size of [16, 32, 48, 128]) {
  await page.setViewport({ width: size, height: size });
  // Chrome asks for a little empty space around the 128 pixel store icon.
  await page.setContent(`<style>*{margin:0}body{width:${size}px;height:${size}px;overflow:hidden}svg{display:block}</style>${svg(books, size === 128 ? 2 : 0)}`);
  await writeFile(new URL(`${size}.png`, out), await page.screenshot({ omitBackground: true }));
}
await browser.close();
