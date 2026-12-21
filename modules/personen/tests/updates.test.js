'use strict';
// What is new in the tree: the import tool that notes what an import changed, and what the page
// makes of those notes for one member. All data here is made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../tools/updates.js');
const U = require('../resources/js/updates.js');
const { person, family, raw } = require('../../stammbaum/tests/fixtures.js');
const G = require('../../stammbaum/resources/js/graph.js');

const OLD = `0 HEAD
0 @I1@ INDI
1 NAME Paul /Becker/
1 BIRT
2 DATE 1870
1 CHAN
2 DATE 1 JAN 2026
1 _TODO Ask the archive
0 @I2@ INDI
1 NAME Anna /Vogel/
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
0 @S1@ SOUR
1 TITL Parish register
0 TRLR
`;
const NEW = `0 HEAD
0 @I1@ INDI
1 NAME Paul /Becker/
1 BIRT
2 DATE 3 MAR 1870
2 SOUR @S1@
1 OBJE @M1@
1 CHAN
2 DATE 2 FEB 2026
1 _TODO Ask the archive again
0 @I2@ INDI
1 NAME Anna /Vogel/
0 @I3@ INDI
1 NAME Karl /Becker/
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
1 MARR
2 DATE 1895
0 @S1@ SOUR
1 TITL Parish register of Eichental
0 TRLR
`;

test('an import is noted per person and family: new ones, and what changed at the others', () => {
  assert.deepEqual(T.diff(OLD, NEW), [
    { xref: 'I1', type: 'INDI', kind: 'changed', tags: ['BIRT', 'OBJE'], people: ['I1'] },
    { xref: 'I3', type: 'INDI', kind: 'new', tags: [], people: ['I3'] },
    { xref: 'F1', type: 'FAM', kind: 'changed', tags: ['MARR'], people: ['I1', 'I2'] },
  ]);
});

test('tasks, change dates and a new child alone are no news; the same file twice changes nothing', () => {
  assert.deepEqual(T.diff(NEW, NEW), []);
  assert.deepEqual(T.diff(OLD, OLD.replace('Ask the archive', 'Ask someone else').replace('1 JAN 2026', '5 MAY 2026')), []);
  assert.deepEqual(T.diff('0 @F1@ FAM\n1 HUSB @I1@\n', '0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I9@\n'), []);
});

test('the notes are kept newest first, with the time of the import, up to a limit', () => {
  const first = T.merge([], T.diff(OLD, NEW), '2026-12-01T10:00:00Z');
  assert.equal(first.length, 3);
  assert.equal(first[0].at, '2026-12-01T10:00:00Z');
  const second = T.merge(first, [{ xref: 'I2', type: 'INDI', kind: 'changed', tags: ['DEAT'], people: ['I2'] }], '2026-12-05T10:00:00Z', 3);
  assert.deepEqual(second.map(e => [e.xref, e.at.slice(0, 10)]), [['I2', '2026-12-05'], ['I1', '2026-12-01'], ['I3', '2026-12-01']]);
});

/* ---------- on the page ---------- */

// ME's parents VA=MU, grandparents GV=GM, an uncle ON with a cousin CO; PA is ME's partner, XX a stranger
function kinship() {
  const people = ['GV', 'GM', 'VA', 'MU', 'ME', 'ON', 'CO', 'PA', 'KI', 'XX'].map(id => person(id, id, 'Test'));
  const families = [family('F1', 'GV', 'GM', ['VA', 'ON']), family('F2', 'VA', 'MU', ['ME']), family('F3', 'ON', '', ['CO']), family('F4', 'ME', 'PA', ['KI'])];
  return G.buildModel(raw(people, families, 'ME'));
}

test('my tree: my ancestors and everyone who descends from them, my partner and my children', () => {
  assert.deepEqual([...U.kin(kinship(), 'ME')].sort(), ['CO', 'GM', 'GV', 'KI', 'ME', 'MU', 'ON', 'PA', 'VA']);
  assert.deepEqual([...U.kin(kinship(), '')], []);
  assert.deepEqual([...U.kin(kinship(), 'nobody')], []);
});

test('news for me: what touches someone of my tree; without a person of my own, everything', () => {
  const news = [
    { at: '2026-12-05T10:00:00Z', kind: 'changed', tags: ['DEAT'], people: ['XX'] },
    { at: '2026-12-04T10:00:00Z', kind: 'changed', tags: ['MARR'], people: ['XX', 'CO'] },
    { at: '2026-12-01T10:00:00Z', kind: 'new', tags: [], people: ['KI'] },
  ];
  const model = kinship();
  assert.deepEqual(U.mine(news, U.kin(model, 'ME')).map(n => n.people[0]), ['XX', 'KI']);
  assert.equal(U.mine(news, U.kin(model, '')).length, 3);
});

test('what is new, in words the page can translate: at most three, the telling ones first', () => {
  assert.deepEqual(U.what({ kind: 'new', tags: [] }), ['new']);
  assert.deepEqual(U.what({ kind: 'changed', tags: ['OBJE', 'BIRT', 'SOUR'] }), ['birth', 'media', 'source']);
  assert.deepEqual(U.what({ kind: 'changed', tags: ['RESI', 'CHR', 'BAPM', 'DEAT', 'BURI', 'NOTE'] }), ['baptism', 'death', 'burial']);
  assert.deepEqual(U.what({ kind: 'changed', tags: ['_XYZ', 'REFN'] }), ['details']);
});
