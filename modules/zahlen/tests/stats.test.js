'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../resources/js/stats.js');
const { person, family, raw } = require('../../stammbaum/tests/fixtures.js');

const born = (year, place = '') => ({ year, text: String(year), place });

// Two families over three generations, plus edge cases: a private person, a
// person without dates, occupations with separators, unknown surnames.
function village() {
  const people = [
    person('A', 'Karl Friedrich', 'Alt', { sex: 'M', birth: born(1801, 'Dorf, Kreis, Land'), death: born(1890), occupation: 'Bauer; Schmied' }),
    person('B', 'Anna', 'Berg', { sex: 'F', birth: born(1805, 'Stadt, Land'), death: born(1850) }),
    person('C', 'Karl', 'Alt', { sex: 'M', birth: born(1830, 'Dorf, Kreis, Land'), death: born(1831) }),
    person('D', 'Marie', 'Alt', { sex: 'F', birth: born(1832, 'Dorf, Kreis, Land'), death: born(1925), occupation: 'Lehrerin, Bäuerin' }),
    person('E', 'Paul', 'Alt', { sex: 'M', birth: born(1858, 'Stadt, Land'), dead: false, occupation: 'Bauer' }),
    person('F', 'Anna Maria', 'Cramer', { sex: 'F', birth: born(1860) }),
    person('G', '', '@N.N.', { sex: 'U' }),
    person('P', 'Vertraulich', '', { sex: 'U', private: true, dead: false }),
  ];
  const families = [
    family('F1', 'A', 'B', ['C', 'D', 'E']),
    family('F2', 'E', 'F', []),
  ];
  return raw(people, families, 'A');
}

test('totals count everyone the viewer may see, private people only as a number', () => {
  const s = S.familyStats(village());
  assert.equal(s.people, 8);
  assert.equal(s.families, 2);
  assert.equal(s.hidden, 1);
  assert.deepEqual(s.sex, { M: 3, F: 3, U: 2 });
  assert.equal(s.dead, 6, "as webtrees decides it, dates or not");
  assert.deepEqual(s.span, { from: 1801, to: 1925 });
});

test('births per decade cover the whole range, empty decades included', () => {
  const s = S.familyStats(village());
  assert.deepEqual(s.birthsByDecade, [
    { decade: 1800, count: 2 }, { decade: 1810, count: 0 }, { decade: 1820, count: 0 },
    { decade: 1830, count: 2 }, { decade: 1840, count: 0 }, { decade: 1850, count: 1 }, { decade: 1860, count: 1 },
  ]);
});

test('ages at death in ten-year bands, with the average and the oldest', () => {
  const s = S.familyStats(village());
  // A 89, B 45, C 1, D 93
  assert.equal(s.ages.count, 4);
  assert.equal(s.ages.average, 57);
  assert.deepEqual(s.ages.bands.map(b => b.count), [1, 0, 0, 0, 1, 0, 0, 0, 1, 1]);
  assert.deepEqual(s.ages.bands[0], { from: 0, to: 9, count: 1 });
  assert.deepEqual(s.ages.oldest.map(o => [o.id, o.age]), [['D', 93], ['A', 89], ['B', 45]]);
});

test('name lists rank by count, then alphabetically, and skip unknown names', () => {
  const s = S.familyStats(village());
  assert.deepEqual(s.surnames, [{ name: 'Alt', count: 4 }, { name: 'Berg', count: 1 }, { name: 'Cramer', count: 1 }]);
  assert.deepEqual(s.givenNames.M, [{ name: 'Karl', count: 2 }, { name: 'Paul', count: 1 }]);
  assert.deepEqual(s.givenNames.F, [{ name: 'Anna', count: 2 }, { name: 'Marie', count: 1 }]);
});

test('occupations split on ; and , and are counted once per person', () => {
  const s = S.familyStats(village());
  assert.deepEqual(s.occupations, [
    { name: 'Bauer', count: 2 }, { name: 'Bäuerin', count: 1 }, { name: 'Lehrerin', count: 1 }, { name: 'Schmied', count: 1 },
  ]);
});

test('birth places by their first part, the place itself', () => {
  const s = S.familyStats(village());
  assert.deepEqual(s.birthPlaces, [{ name: 'Dorf', count: 3 }, { name: 'Stadt', count: 2 }]);
  assert.equal(s.places, 2);
});

test('children per family: average over families with children, and the largest', () => {
  const s = S.familyStats(village());
  assert.equal(s.children.average, 3);
  assert.deepEqual(s.children.largest, { id: 'F1', count: 3, parents: ['A', 'B'] });
});

test('top lists stop at the limit', () => {
  const s = S.familyStats(village(), { top: 1 });
  assert.equal(s.surnames.length, 1);
  assert.equal(s.occupations.length, 1);
});

test('an empty tree gives zeros and empty lists, not errors', () => {
  const s = S.familyStats(raw([], [], ''));
  assert.equal(s.people, 0);
  assert.equal(s.span, null);
  assert.deepEqual(s.birthsByDecade, []);
  assert.equal(s.ages.average, null);
  assert.equal(s.children.largest, null);
});
