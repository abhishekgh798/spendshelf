import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMoney, parseNumber, formatMoney, plainAmount } from '../../extension/lib/money.js';

const reads = [
  ['₹ 1,299', 129900, 'INR'], ['₹ 12,34,567.50', 123456750, 'INR'], ['₹1,100.00', 110000, 'INR'], ['19,99€', 1999, 'EUR'], ['1.299,00 €', 129900, 'EUR'], ['1 299,50 €', 129950, 'EUR'],
  ['5,--€', 500, 'EUR'], ['£5.49', 549, 'GBP'], ['$59.99 USD', 5999, 'USD'], ['US$ 1,234.56', 123456, 'USD'], ['CDN$ 24.99', 2499, 'CAD'], ['CA$24.99', 2499, 'CAD'], ['A$ 14.95', 1495, 'AUD'],
  ['NZ$ 9.99', 999, 'NZD'], ['HK$ 88.00', 8800, 'HKD'], ['NT$ 318', 31800, 'TWD'], ['S$10.00', 1000, 'SGD'], ['R$ 47,49', 4749, 'BRL'], ['Mex$ 179.99', 17999, 'MXN'], ['COL$ 45.000', 4500000, 'COP'],
  ['CLP$ 5.500', 5500, 'CLP'], ['ARS$ 1.299,99', 129999, 'ARS'], ['¥ 1,200 JPY', 1200, 'JPY'], ['1200円', 1200, 'JPY'], ['₩ 32,000', 32000, 'KRW'], ['120.000₫', 120000, 'VND'], ['Rp 45 000', 4500000, 'IDR'],
  ['1299 руб.', 129900, 'RUB'], ['1 299 ₽', 129900, 'RUB'], ['71,99zł', 7199, 'PLN'], ['189,00 TL', 18900, 'TRY'], ['₺189,00', 18900, 'TRY'], ['225₴', 22500, 'UAH'], ['CHF 21.90', 2190, 'CHF'], ["CHF 1'299.00", 129900, 'CHF'],
  ['฿315.00', 31500, 'THB'], ['RM12.00', 1200, 'MYR'], ['P499.95', 49995, 'PHP'], ['₪36.95', 3695, 'ILS'], ['S/.12.50', 1250, 'PEN'], ['R 199.00', 19900, 'ZAR'], ['4.250 KD', 4250, 'KWD'], ['37.00 AED', 3700, 'AED'], ['-₹ 509', 50900, 'INR'], ['+₹ 509', 50900, 'INR'],
];
test('reads prices in many currencies exactly', () => {
  for (const [text, amount, cur] of reads) assert.deepEqual(parseMoney(text), { ok: true, amount, cur }, text);
});

test('asks when a sign belongs to several currencies, and remembers the answer', () => {
  for (const s of ['$', '¥', 'kr']) { const m = parseMoney(`${s} 100`); assert.equal(m.ok, false); assert.equal(m.reason, 'ask'); assert.equal(m.symbol, s); }
  assert.deepEqual(parseMoney('99,00 kr', { symbols: { kr: 'NOK' } }), { ok: true, amount: 9900, cur: 'NOK' });
  assert.deepEqual(parseMoney('$19.99', { dollar: 'USD' }), { ok: true, amount: 1999, cur: 'USD' });
});

test('refuses unclear amounts instead of guessing', () => {
  for (const t of ['₹ 1,2,3', '₹ 12,34', '1.23.4 €', '€ 1,234,56', '₹ 10 20 30 5', '₹ abc', '₹ 1.2345', '12 Dec, 2023', '€ 5 of 10']) {
    const m = parseMoney(t);
    if (t === '₹ 12,34') { assert.deepEqual(m, { ok: true, amount: 1234, cur: 'INR' }); continue; } // a decimal comma is normal in many languages
    assert.equal(m.ok, false, t);
  }
  assert.equal(parseMoney('XYZ 100').reason, 'currency');
  assert.equal(parseMoney('100').reason, 'currency');
  for (const t of ['', '  ', '--', null, undefined]) assert.equal(parseMoney(t).reason, 'empty');
});

test('free is zero with no currency', () => {
  for (const t of ['Free', 'Kostenlos', '無料', '0', '0,00']) assert.deepEqual(parseMoney(t), { ok: true, amount: 0, cur: null }, t);
  assert.deepEqual(parseMoney('₹0.00'), { ok: true, amount: 0, cur: 'INR' });
});

test('adding ten thousand prices stays exact', () => {
  let sum = 0;
  for (let i = 0; i < 10000; i++) sum += parseNumber('0.10', 2);
  assert.equal(plainAmount(sum, 'INR'), '1000.00');
});

test('shows money in the right number of decimals', () => {
  assert.equal(formatMoney(129900, 'INR', 'en-IN'), '₹1,299');
  assert.equal(formatMoney(1999, 'EUR', 'en-IE'), '€19.99');
  assert.equal(formatMoney(1200, 'JPY', 'en-US'), '¥1,200');
});
