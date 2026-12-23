// Money. Amounts are whole numbers of the smallest unit (paise, cents), so
// adding them never drifts. When a text is unclear the answer is "don't know",
// never a guess.

/** Digits after the decimal point, for currencies that do not use two. */
const DECIMALS = /** @type {Record<string, number>} */ ({
  JPY: 0, KRW: 0, VND: 0, CLP: 0, PYG: 0, ISK: 0, UGX: 0, XAF: 0, XOF: 0, XPF: 0,
  KWD: 3, BHD: 3, OMR: 3, JOD: 3, TND: 3, LYD: 3, IQD: 3,
});

const CODES = new Set(('AED ARS AUD BHD BRL CAD CHF CLP CNY COP CRC CZK DKK EGP EUR GBP HKD HUF IDR ILS INR ISK JOD JPY KRW ' +
  'KWD KZT MXN MYR NOK NZD OMR PEN PHP PLN PYG QAR RON RUB SAR SEK SGD THB TND TRY TWD UAH USD UYU VND ZAR').split(' '));

/** Symbols that mean exactly one currency. Longer symbols are tried first. */
const SYMBOLS = /** @type {[string, string][]} */ ([
  ['CDN$', 'CAD'], ['CA$', 'CAD'], ['C$', 'CAD'], ['Mex$', 'MXN'], ['MX$', 'MXN'], ['ARS$', 'ARS'], ['CLP$', 'CLP'], ['COL$', 'COP'],
  ['HK$', 'HKD'], ['NT$', 'TWD'], ['NZ$', 'NZD'], ['A$', 'AUD'], ['S$', 'SGD'], ['R$', 'BRL'], ['US$', 'USD'], ['$U', 'UYU'],
  ['S/.', 'PEN'], ['S/', 'PEN'], ['CN¥', 'CNY'], ['₹', 'INR'], ['€', 'EUR'], ['£', 'GBP'], ['₩', 'KRW'], ['₽', 'RUB'], ['pуб.', 'RUB'], ['руб.', 'RUB'],
  ['₺', 'TRY'], ['TL', 'TRY'], ['₴', 'UAH'], ['฿', 'THB'], ['₫', 'VND'], ['₪', 'ILS'], ['₱', 'PHP'], ['₸', 'KZT'], ['₡', 'CRC'],
  ['zł', 'PLN'], ['Kč', 'CZK'], ['Ft', 'HUF'], ['Rp', 'IDR'], ['RM', 'MYR'], ['SR', 'SAR'], ['QR', 'QAR'], ['KD', 'KWD'], ['円', 'JPY'], ['元', 'CNY'], ['원', 'KRW'], ['руб', 'RUB'], ['R', 'ZAR'], ['P', 'PHP'],
].sort((a, b) => b[0].length - a[0].length));

/** Symbols shared by several currencies. The person is asked which one it is. */
const SHARED = /** @type {Record<string, string[]>} */ ({
  '$': ['USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'MXN', 'ARS', 'CLP', 'COP', 'UYU'],
  '¥': ['JPY', 'CNY'],
  'kr': ['SEK', 'NOK', 'DKK', 'ISK'],
});

const FREE_WORDS = new Set(['free', 'free to play', 'gratis', 'kostenlos', 'gratuit', 'gratuito', 'grátis', 'bezpłatne', 'za darmo', 'бесплатно', '無料', '무료', '免费', '免費', 'ücretsiz', 'miễn phí', 'ฟรี']);

/** @param {string} cur */
export const isCurrency = (cur) => CODES.has(cur);

/** @param {string} cur */
export const decimals = (cur) => DECIMALS[cur] ?? 2;

/**
 * Turn "1.299,00" into a whole number of the smallest unit, or null if unclear.
 * @param {string} text digits and separators only
 * @param {number} places decimal places the currency uses
 */
export function parseNumber(text, places) {
  let s = text.normalize('NFKC').replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/٫/g, '.').replace(/٬/g, ',');
  s = s.replace(/([.,])(--?|—|–)$/, '$100').replace(/[\s'’]/g, ' ').trim();
  if (!/^\d[\d., ]*$/.test(s) || /[., ]$/.test(s)) return null;

  const seps = s.match(/[., ]/g) ?? [];
  const kinds = [...new Set(seps)];
  if (kinds.length > 2) return null;
  const last = seps[seps.length - 1];
  const tail = last ? s.length - s.lastIndexOf(last) - 1 : 0;

  let decimal = '';
  if (last && last !== ' ') {
    const once = seps.filter((x) => x === last).length === 1;
    if (once && kinds.length === 2) decimal = last;
    else if (once && (tail <= 2 || (tail === 3 && places === 3))) decimal = last;
  }
  const cut = decimal ? s.lastIndexOf(decimal) : s.length;
  const whole = s.slice(0, cut);
  let frac = decimal ? s.slice(cut + 1) : '';

  // Thousands groups: "1,234,567" or the Indian "12,34,567".
  const groups = whole.split(/[., ]/);
  if (groups.length > 1) {
    const [first, ...rest] = groups;
    const end = rest.pop();
    if (!first || first.length > 3 || end?.length !== 3) return null;
    const middle = new Set(rest.map((g) => g.length));
    if (middle.size > 1 || [...middle].some((n) => n !== 3 && n !== 2)) return null;
  }
  if (frac.length > places) {
    if (/[1-9]/.test(frac.slice(places))) return null;
    frac = frac.slice(0, places);
  }
  const value = Number(groups.join('') + frac.padEnd(places, '0'));
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * @typedef {{ ok: true, amount: number, cur: string | null }
 *   | { ok: false, reason: 'empty' | 'currency' | 'number' }
 *   | { ok: false, reason: 'ask', symbol: string, options: string[] }} Money
 */

/**
 * Read a price such as "₹ 1,299", "19,99€" or "Free".
 * @param {string} raw
 * @param {{ symbols?: Record<string, string>, dollar?: string }} [opts] answers the person already gave for shared symbols
 * @returns {Money}
 */
export function parseMoney(raw, opts = {}) {
  const text = String(raw ?? '').normalize('NFC').replace(/[\u00a0\u202f\u2009\u200e\u200f\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text || /^[-–—\s]+$/.test(text)) return { ok: false, reason: 'empty' };
  if (FREE_WORDS.has(text.toLowerCase())) return { ok: true, amount: 0, cur: null };

  const number = text.match(/[\d\u0660-\u0669](?:[\d\u0660-\u0669.,٫٬'’ ]*[\d\u0660-\u0669])?(?:[.,](?:--?|—|–))?/);
  if (!number) return { ok: false, reason: 'number' };
  if (/\d/.test(text.slice((number.index ?? 0) + number[0].length))) return { ok: false, reason: 'number' };
  const label = (text.slice(0, number.index) + ' ' + text.slice((number.index ?? 0) + number[0].length)).replace(/(^|\s)[-+–−]|[-+–−]($|\s)/g, ' ').replace(/\s+/g, ' ').trim();

  let cur = '';
  let symbol = '';
  const code = label.match(/(?:^|[^\p{L}])([A-Z]{3})(?![\p{L}$])/u)?.[1];
  if (code && CODES.has(code)) cur = code;
  if (!cur) {
    const hit = SYMBOLS.find(([s]) => label === s || label.split(' ').includes(s));
    if (hit) cur = hit[1];
  }
  if (!cur) {
    symbol = Object.keys(SHARED).find((s) => label === s || label === s + '.' || label.split(' ').includes(s)) ?? '';
    if (symbol) cur = opts.symbols?.[symbol] ?? (symbol === '$' ? opts.dollar ?? '' : '');
    if (symbol && !cur) return { ok: false, reason: 'ask', symbol, options: SHARED[symbol] };
  }
  if (!cur) {
    // "0" with no currency is still nothing paid.
    return !label && parseNumber(number[0], 2) === 0 ? { ok: true, amount: 0, cur: null } : { ok: false, reason: 'currency' };
  }
  const amount = parseNumber(number[0], decimals(cur));
  return amount === null ? { ok: false, reason: 'number' } : { ok: true, amount, cur };
}

/**
 * Show an amount in the reader's own style, e.g. ₹1,299.00.
 * @param {number} amount
 * @param {string} cur
 * @param {string} [locale]
 */
export function formatMoney(amount, cur, locale) {
  const places = decimals(cur);
  const whole = places > 0 && amount % 10 ** places === 0;
  return new Intl.NumberFormat(locale, {
    style: 'currency', currency: cur,
    minimumFractionDigits: whole ? 0 : places, maximumFractionDigits: places,
  }).format(amount / 10 ** places);
}

/** @param {number} amount @param {string} cur plain "1299.00" for files */
export function plainAmount(amount, cur) {
  return (amount / 10 ** decimals(cur)).toFixed(decimals(cur));
}

/** @param {string} cur @param {string} [locale] */
export function currencyName(cur, locale) {
  try {
    return new Intl.DisplayNames(locale ?? 'en', { type: 'currency' }).of(cur) ?? cur;
  } catch {
    return cur;
  }
}
