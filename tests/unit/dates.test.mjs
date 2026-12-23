import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDate, numericOrder } from '../../extension/lib/dates.js';

const today = '2026-12-23';
const read = (t, lang, order) => parseDate(t, { lang, order, today });

test('reads the formats stores use, in many languages', () => {
  for (const [t, lang, want] of [
    ['12 Jun, 2024', 'en', '2024-06-12'], ['Jun 12, 2024', 'en', '2024-06-12'], ['June 12, 2024', 'en-US', '2024-06-12'], ['5 Sept, 2023', 'en', '2023-09-05'], ['12. Juni 2024', 'de', '2024-06-12'], ['3. März 2024', 'de', '2024-03-03'], ['3 Mrz. 2024', 'de', '2024-03-03'],
    ['12 juin 2024', 'fr', '2024-06-12'], ['12 juil. 2024', 'fr', '2024-07-12'], ['1 août 2023', 'fr', '2023-08-01'], ['12 févr. 2024', 'fr', '2024-02-12'], ['12 de junio de 2024', 'es', '2024-06-12'], ['12 JUN 2024', 'es', '2024-06-12'], ['12/dez./2024', 'pt-BR', null],
    ['12 de dez. de 2024', 'pt-br', '2024-12-12'], ['12 giu 2024', 'it', '2024-06-12'], ['12 czerwca 2024', 'pl', '2024-06-12'], ['12 cze 2024', 'pl', '2024-06-12'], ['3 paź 2024', 'pl', '2024-10-03'], ['12 июн. 2024 г.', 'ru', '2024-06-12'], ['3 мая 2024', 'ru', '2024-05-03'], ['12 черв. 2024', 'uk', '2024-06-12'],
    ['12 Haz 2024', 'tr', '2024-06-12'], ['5 Ağu 2024', 'tr', '2024-08-05'], ['2024年6月12日', 'ja', '2024-06-12'], ['2024 年 6 月 12 日', 'zh-cn', '2024-06-12'], ['2024년 6월 12일', 'ko', '2024-06-12'], ['12 jun 2024', 'nl', '2024-06-12'], ['2024-06-12', 'sv', '2024-06-12'],
  ]) if (want) assert.equal(read(t, lang), want, `${t} (${lang})`);
});

test('a page in one language with English dates still works', () => assert.equal(read('12 Jun, 2024', 'fr'), '2024-06-12'));

test('all-number dates need proof of their order', () => {
  assert.equal(read('03/04/2024', 'en'), null);
  assert.equal(read('03/04/2024', ''), null);
  assert.equal(read('23/04/2024', 'en'), '2024-04-23');
  assert.equal(read('04/23/2024', 'en'), '2024-04-23');
  assert.equal(numericOrder(['03/04/2024', '23/04/2024']), 'dmy');
  assert.equal(numericOrder(['03/04/2024', '04/23/2024']), 'mdy');
  assert.equal(numericOrder(['23/04/2024', '04/23/2024']), null);
  assert.equal(read('03/04/2024', 'en', 'dmy'), '2024-04-03');
  assert.equal(read('03/04/2024', 'en-US'), '2024-03-04');
  assert.equal(read('03.04.2024', 'de'), '2024-04-03');
});

test('impossible or future dates are refused', () => {
  for (const t of ['31 Feb, 2024', '12 Jun, 2099', '12 Jun, 1999', '12 Foo, 2024', '12 ju 2024', 'yesterday', '', null, '2567年6月12日', '45/45/2024']) assert.equal(read(t, 'en'), null, String(t));
  assert.equal(read('12 jui 2024', 'fr'), null, 'could be June or July');
});
