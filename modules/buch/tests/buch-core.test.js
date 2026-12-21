'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../resources/js/buch-core.js');

const REFS = { K3: '/note/N1', K23: '/note/N2', METHODIK: '/note/N9' };

test('chain numbers and METHODIK become links, the rest stays text', () => {
  assert.deepEqual(C.linkRefs('Siehe K23 und K3, dazu METHODIK.', REFS), [
    { text: 'Siehe ' }, { text: 'K23', href: '/note/N2' }, { text: ' und ' }, { text: 'K3', href: '/note/N1' },
    { text: ', dazu ' }, { text: 'METHODIK', href: '/note/N9' }, { text: '.' },
  ]);
});

test('only whole words count, and unknown chains stay text', () => {
  assert.deepEqual(C.linkRefs('K230 BK3 K3a K99', REFS), [{ text: 'K230 BK3 K3a K99' }]);
  assert.deepEqual(C.linkRefs('(K3)', REFS), [{ text: '(' }, { text: 'K3', href: '/note/N1' }, { text: ')' }]);
  assert.deepEqual(C.linkRefs('', REFS), []);
});

test('headings get unique, readable anchors', () => {
  const used = new Set();
  assert.equal(C.slug('Die Linie Musterfeld', used), 'die-linie-musterfeld');
  assert.equal(C.slug('Die Linie Musterfeld', used), 'die-linie-musterfeld-2');
  assert.equal(C.slug('Größe & Ämter', used), 'groesse-aemter');
  assert.equal(C.slug('!!!', used), 'abschnitt');
});

/* ---------- the map of a book (orte.geojson), with the made-up family ---------- */

const point = (lng, lat, properties) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties });
const BOOK = {
  type: 'FeatureCollection',
  features: [
    point(11.5, 51.9, { nummer: 3, name: '3 · Eichental 1902', kapitel: '03-eichental.md', text: 'Paul Becker takes over the mill.' }),
    point(12.25, 52.4, { nummer: 2, name: '2 · Rosenau 1871', kapitel: '02-rosenau.md', text: 'Anna Vogel is born.' }),
    point(11.50001, 51.90001, { nummer: 5, name: '5 · Eichental 1946', kapitel: '05-heimkehr.md', text: 'Karl Becker comes home.' }),
    point(13.1, 52.6, { nummer: 3, name: '3 · Lindenberg 1910', kapitel: '03-eichental.md', text: 'The family moves.' }),
    { type: 'Feature', geometry: { type: 'LineString', coordinates: [[1, 2], [3, 4]] }, properties: { name: 'a way' } },
    point('x', 51, { name: 'broken' }),
  ],
};
const CHAPTERS = [
  { file: '01-prolog.md', title: 'A letter in the attic' },
  { file: '02-rosenau.md', title: 'The girl from Rosenau' },
  { file: '03-eichental.md', title: 'The miller of Eichental' },
  { file: '05-heimkehr.md', title: 'Coming home' },
];

test('the points of a book: only points with coordinates, with their chapter and number', () => {
  const pts = C.places(BOOK);
  assert.equal(pts.length, 4);
  assert.deepEqual(pts[0], { lat: 51.9, lng: 11.5, nummer: 3, name: '3 · Eichental 1902', kapitel: '03-eichental.md', text: 'Paul Becker takes over the mill.' });
  assert.equal(C.numbered(pts), true);
  assert.deepEqual(C.places(null), []);
  assert.deepEqual(C.places({ features: 'no list' }), []);
});

test('an older book without numbers is not numbered; its names still show', () => {
  const pts = C.places({ features: [point(11, 52, { name: 'Eichental' }), point(12, 52, { ort: 'Rosenau' }), point(13, 52, { nummer: 'three' })] });
  assert.equal(C.numbered(pts), false);
  assert.deepEqual(pts.map(p => [p.name, p.nummer]), [['Eichental', null], ['Rosenau', null], ['', null]]);
});

test('points at the same place are bundled and show all their numbers, in order', () => {
  const groups = C.bundle(C.places(BOOK));
  assert.deepEqual(groups.map(g => g.numbers), [[2], [3, 5], [3]]);
  assert.deepEqual(groups[1].points.map(p => p.name), ['3 · Eichental 1902', '5 · Eichental 1946']);
  assert.deepEqual([groups[1].lat, groups[1].lng], [51.9, 11.5]);
  // two points of the same chapter at one place: the number shows once
  assert.deepEqual(C.bundle(C.places({ features: [point(1, 2, { nummer: 4 }), point(1, 2, { nummer: 4 })] }))[0].numbers, [4]);
});

test('the legend: number, chapter title and the places of each chapter', () => {
  assert.deepEqual(C.legend(C.places(BOOK), CHAPTERS), [
    { nummer: 2, file: '02-rosenau.md', title: 'The girl from Rosenau', places: ['Rosenau 1871'] },
    { nummer: 3, file: '03-eichental.md', title: 'The miller of Eichental', places: ['Eichental 1902', 'Lindenberg 1910'] },
    { nummer: 5, file: '05-heimkehr.md', title: 'Coming home', places: ['Eichental 1946'] },
  ]);
  // a chapter the book does not have keeps its number and places, without a title or link
  assert.deepEqual(C.legend(C.places({ features: [point(1, 2, { nummer: 9, name: '9 · Weidenfeld', kapitel: '09-gone.md' })] }), CHAPTERS),
    [{ nummer: 9, file: '', title: '', places: ['Weidenfeld'] }]);
  assert.equal(C.placeName('3 · Eichental 1902', 3), 'Eichental 1902');
  assert.equal(C.placeName('Eichental 1902', 3), 'Eichental 1902');
  assert.equal(C.placeName('30 · Eichental', 3), '30 · Eichental');
});

test('a chapter gets the points that name its file', () => {
  assert.deepEqual(C.forChapter(C.places(BOOK), '03-eichental.md').map(p => p.name), ['3 · Eichental 1902', '3 · Lindenberg 1910']);
  assert.deepEqual(C.forChapter(C.places(BOOK), '01-prolog.md'), []);
});

test('the lines the book format marks: where it is on the map, and how we know', () => {
  assert.equal(C.isMapLine('Auf der Karte: Nr. 3 – Eichental, Lindenberg'), true);
  assert.equal(C.isMapLine('  Auf der Karte: Nr. 3'), true);
  assert.equal(C.isMapLine('Eichental liegt auf der Karte: weit im Osten'), false);
  assert.equal(C.isSourcesLine('Woher wir das wissen: K23, @S7@'), true);
  assert.equal(C.isSourcesLine('Wir wissen es nicht.'), false);
  // place and map line written as one paragraph are told apart
  assert.deepEqual(C.splitHead('Eichental, 1902–1910\nAuf der Karte: Nr. 3 – Eichental'), { where: 'Eichental, 1902–1910', map: 'Auf der Karte: Nr. 3 – Eichental' });
  assert.equal(C.splitHead('Auf der Karte: Nr. 3'), null);
  assert.equal(C.splitHead('Eichental, 1902–1910'), null);
});
