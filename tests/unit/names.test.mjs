import test from 'node:test';
import assert from 'node:assert/strict';
import { compareNames, nameKey, norm } from '../../extension/lib/names.js';

const cmp = (a, b) => compareNames(nameKey(a), nameKey(b));

test('same game, written differently', () => {
  for (const [a, b] of [['Rustwater: Junction™', 'RUSTWATER JUNCTION'], ['Moss & Machinery', 'Moss and Machinery'], ['Café Comet', 'Cafe Comet'], ['Saga II', 'Saga 2'], ["Keeper's Orchard", 'Keepers Orchard'], ['Orbit Farmhand - Standard Edition', 'Orbit Farmhand'],
    ['Orbit Farmhand (Retail)', 'Orbit Farmhand'], ['Orbit Farmhand - Limited Free Promotional Package - Dec 2023', 'Orbit Farmhand'], ['夜の電車', '夜の電車']]) assert.equal(cmp(a, b), 'same', `${a} / ${b}`);
});
test('another edition is only a maybe', () => {
  for (const [a, b] of [['Orbit Farmhand Deluxe Edition', 'Orbit Farmhand'], ['Orbit Farmhand: Game of the Year Edition', 'Orbit Farmhand'], ['Orbit Farmhand Remastered', 'Orbit Farmhand'], ['Orbit Farmhand - Digital Deluxe Edition', 'Orbit Farmhand Ultimate Edition']]) assert.equal(cmp(a, b), 'maybe', `${a} / ${b}`);
});
test('different things never match', () => {
  for (const [a, b] of [['Rustwater Junction', 'Rustwater Junction 2'], ['Saga II', 'Saga III'], ['Orbit Farmhand Demo', 'Orbit Farmhand'], ['Orbit Farmhand Soundtrack', 'Orbit Farmhand'], ['Orbit Farmhand - Season Pass', 'Orbit Farmhand'], ['Portal', 'Portal Knights'], ['', ''], ['™', '®'], ['!!!', '???']]) assert.equal(cmp(a, b), null, `${a} / ${b}`);
});
test('a name made only of edition words is kept', () => { assert.ok(nameKey('Final').full); assert.equal(cmp('Gold', 'Premium'), null); });
test('names in every script keep their letters', () => { assert.equal(norm('Ведьмак 3'), 'ведьмак3'); assert.ok(norm('원신')); });

test('names that look like code words, and names made of symbols', () => {
  assert.equal(norm('Constructor Plus'), 'constructorplus');
  assert.equal(norm('toString valueOf'), 'tostringvalueof');
  assert.equal(cmp('N++', 'N++'), 'same');
  assert.equal(cmp('???', '!!!'), null);
  assert.equal(cmp('???', '???'), 'same');
  assert.equal(cmp('Game + Bonus', 'Game'), 'maybe');
});

test('a plus sign is a hint, not proof', () => {
  assert.equal(cmp('PAC-MAN Championship Edition DX+', 'PACMAN Championship Edition DX'), 'maybe');
  assert.equal(cmp('DX+: All You Can Eat', 'DX+ All You Can Eat'), 'same');
  assert.equal(cmp('N+', 'N++'), 'maybe');
});
