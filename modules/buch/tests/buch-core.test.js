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
