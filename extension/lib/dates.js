// Dates in many languages. Returns "YYYY-MM-DD", or null when unclear.

/** Short month names stores use that a plain prefix match would miss. */
const EXTRA = /** @type {Record<string, Record<string, number>>} */ ({
  de: { mrz: 3 }, fr: { avr: 4, juil: 7 }, pl: { paz: 10, sty: 1 }, ru: { 'мая': 5 }, tr: { agu: 8 }, vi: {},
});

/** @param {string} s */
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC').toLowerCase().replace(/ı/g, 'i').replace(/ł/g, 'l').replace(/[^\p{L}]/gu, '');

/** @type {Map<string, string[][]>} */
const cache = new Map();

/** @param {string} lang @returns {string[][]} for each month, its known names */
function monthNames(lang) {
  const known = cache.get(lang);
  if (known) return known;
  const months = Array.from({ length: 12 }, (_, m) => {
    const names = new Set();
    for (const month of /** @type {const} */ (['long', 'short'])) {
      for (const day of [undefined, /** @type {const} */ ('numeric')]) {
        const part = new Intl.DateTimeFormat(`${lang}-u-ca-gregory`, { month, day, timeZone: 'UTC' })
          .formatToParts(Date.UTC(2023, m, 15)).find((p) => p.type === 'month');
        if (part && !/\d/.test(part.value)) names.add(plain(part.value));
      }
    }
    for (const [name, number] of Object.entries(EXTRA[lang.slice(0, 2)] ?? {})) if (number === m + 1) names.add(plain(name));
    return [...names].filter(Boolean);
  });
  cache.set(lang, months);
  return months;
}

/** @param {string} word @param {string} lang */
function monthNumber(word, lang) {
  const w = plain(word);
  if (!w) return 0;
  const months = monthNames(lang);
  const exact = months.flatMap((names, i) => (names.includes(w) ? [i + 1] : []));
  if (exact.length === 1) return exact[0];
  if (w.length < 3) return 0;
  const starts = months.flatMap((names, i) => (names.some((n) => n.startsWith(w)) ? [i + 1] : []));
  return starts.length === 1 ? starts[0] : 0;
}

/** @param {string} tag @returns {string} a language Intl knows, or "en" */
export function safeLang(tag) {
  const steam = /** @type {Record<string, string>} */ ({ 'zh-cn': 'zh-Hans', 'zh-tw': 'zh-Hant', schinese: 'zh-Hans', tchinese: 'zh-Hant' });
  const t = String(tag ?? '').trim().toLowerCase().replace(/_/g, '-');
  try {
    const found = Intl.DateTimeFormat.supportedLocalesOf(steam[t] ?? t);
    return found[0] ?? 'en';
  } catch {
    return 'en';
  }
}

/** @param {number} y @param {number} m @param {number} d @param {string} today */
function check(y, m, d, today) {
  // Steam opened in 2003. A later year than now means we misread it.
  const date = new Date(Date.UTC(y, m - 1, d));
  if (y < 2003 || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  const iso = date.toISOString().slice(0, 10);
  const limit = new Date(Date.parse(today) + 2 * 86400000).toISOString().slice(0, 10);
  return iso <= limit ? iso : null;
}

/**
 * Work out whether all-number dates on one page put the day or the month first.
 * One date such as 23/12/2026 settles it for the whole page.
 * @param {string[]} texts
 * @returns {'dmy' | 'mdy' | null}
 */
export function numericOrder(texts) {
  let day = false;
  let month = false;
  for (const t of texts) {
    const m = String(t).match(/^\D*(\d{1,2})[./\-\s]+(\d{1,2})[./\-\s]+(\d{4})(?!\d)/);
    if (!m) continue;
    if (Number(m[1]) > 12) day = true;
    if (Number(m[2]) > 12) month = true;
  }
  return day === month ? null : day ? 'dmy' : 'mdy';
}

/**
 * @param {string} raw
 * @param {{ lang?: string, order?: 'dmy' | 'mdy' | null, today?: string }} [opts]
 * @returns {string | null}
 */
export function parseDate(raw, opts = {}) {
  const text = String(raw ?? '').normalize('NFKC').replace(/[\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim();
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const lang = safeLang(opts.lang ?? 'en');

  // 2026-12-23, 2026/12/23, 2026年12月23日, 2026년 12월 23일
  let m = text.match(/(?<!\d)(\d{4})\s*[-/.年년]\s*(\d{1,2})\s*[-/.月월]\s*(\d{1,2})(?!\d)/);
  if (m) return check(+m[1], +m[2], +m[3], today);

  // 23 Dec 2026, 23. Dezember 2026, 23 de dezembro de 2026, 23 tháng 12, 2026
  m = text.match(/(?<!\d)(\d{1,2})(?:st|nd|rd|th|\.)?,?\s*(?:de\s+)?([\p{L}\p{M}][\p{L}\p{M}.]*)\.?,?\s*(?:de\s+|del\s+)?(\d{4})(?!\d)/u);
  if (m) return named(m[2], +m[1], +m[3]);

  // Dec 23, 2026
  m = text.match(/([\p{L}\p{M}][\p{L}\p{M}.]*)\s*(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d)/u);
  if (m) return named(m[1], +m[2], +m[3]);

  // 23/12/2026 or 12/23/2026: only when we know the order
  m = text.match(/(?<!\d)(\d{1,2})[./-]\s?(\d{1,2})[./-]\s?(\d{4})(?!\d)/);
  if (m) {
    const [a, b, y] = [+m[1], +m[2], +m[3]];
    const order = a > 12 ? 'dmy' : b > 12 ? 'mdy' : a === b ? 'dmy' : opts.order ?? regionOrder(opts.lang);
    if (order === 'dmy') return check(y, b, a, today);
    if (order === 'mdy') return check(y, a, b, today);
  }
  return null;

  /** @param {string} word @param {number} d @param {number} y */
  function named(word, d, y) {
    const month = monthNumber(word, lang) || monthNumber(word, 'en');
    return month ? check(y, month, d, today) : null;
  }
}

/** Only a language tag that names a country, or a language with one habit, settles the order. @param {string} [tag] */
function regionOrder(tag) {
  const t = String(tag ?? '');
  if (/^(en|es|pt|ar)$/i.test(t) || !t) return null;
  try {
    const parts = new Intl.DateTimeFormat(safeLang(t), { day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(0).map((p) => p.type).filter((x) => x === 'day' || x === 'month' || x === 'year');
    if (parts.join() === 'day,month,year') return 'dmy';
    if (parts.join() === 'month,day,year') return 'mdy';
  } catch { /* unknown tag */ }
  return null;
}

/** @param {string} iso @param {string} [locale] */
export function formatDate(iso, locale) {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z'));
}

/** Today where the person is. */
export function today(d = new Date()) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
