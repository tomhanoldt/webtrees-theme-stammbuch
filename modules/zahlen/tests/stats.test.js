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

/* ---------- anniversaries ---------- */

const on = (year, day, place = '') => ({ year, day, text: '', place });

function calendar() {
  const people = [
    person('A', 'Karl', 'Alt', { birth: on(1900, '03-10'), death: on(1970, '12-24') }),
    person('B', 'Anna', 'Berg', { birth: on(1905, '03-12') }),
    person('C', 'Carl', 'Cramer', { birth: on(1930, '03-10'), dead: false }),
    person('D', 'Dora', 'Dorn', { birth: { year: 1910, day: null, text: '', place: '' } }),
    person('P', 'Vertraulich', '', { private: true, birth: on(1950, '03-10') }),
    person('L', 'Lea', 'Leap', { birth: on(1904, '02-29') }),
  ];
  const families = [{ ...family('F1', 'A', 'B', []), marriage: on(1925, '03-11') }];
  return raw(people, families, 'A');
}

test('anniversaries: today first, then the coming days, with the years since', () => {
  const list = S.anniversaries(calendar(), { year: 2026, month: 3, day: 10 }, 3);
  assert.deepEqual(list.map(a => [a.kind, a.ids.join('+'), a.inDays, a.years]), [
    ['birth', 'A', 0, 126],
    ['birth', 'C', 0, 96],
    ['marriage', 'A+B', 1, 101],
    ['birth', 'B', 2, 121],
  ]);
});

test('anniversaries skip vague dates and private people, and wrap around the new year', () => {
  const list = S.anniversaries(calendar(), { year: 2026, month: 12, day: 20 }, 90);
  assert.deepEqual(list.map(a => [a.kind, a.ids.join('+'), a.inDays]), [
    ['death', 'A', 4], ['birth', 'L', 71], ['birth', 'A', 80], ['birth', 'C', 80], ['marriage', 'A+B', 81], ['birth', 'B', 82],
  ]);
  assert.ok(!list.some(a => a.ids.includes('D') || a.ids.includes('P')));
});

test('a 29 February is remembered on 1 March in other years', () => {
  const list = S.anniversaries(calendar(), { year: 2027, month: 3, day: 1 }, 0);
  assert.deepEqual(list.map(a => a.ids[0]), ['L']);
});

test('proofs and pictures: every source citation at an event counts, every picture or document once', () => {
  const ev = (sources, media = []) => ({ tag: 'BIRT', sources: sources.map(source => ({ source, quay: 3 })), media });
  const people = [
    person('A', 'Karl', 'Alt', { events: [ev(['S1', 'S2'], ['M1']), ev(['S1'])], media: ['M1', 'M2'] }),
    person('B', 'Anna', 'Berg', { events: [ev([])] }),
    person('P', 'Vertraulich', '', { private: true, events: [ev(['S9'], ['M9'])], media: ['M8'] }),
  ];
  const fam = { ...family('F1', 'A', 'B', []), events: [ev(['S3'], ['M3'])] };
  const s = S.familyStats(raw(people, [fam], 'A'));
  assert.deepEqual(s.proofs, { citations: 4, sources: 3 });
  assert.equal(s.media, 3, 'M1 once, M2, M3; nothing of the private person');
  assert.deepEqual(S.familyStats(village()).proofs, { citations: 0, sources: 0 });
  assert.equal(S.familyStats(village()).media, 0);
});
