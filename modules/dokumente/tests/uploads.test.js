'use strict';
// Uploading documents: files grouped into documents, the people picker, the state of an
// upload. Made-up data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../resources/js/uploads.js');
const S = require('../../personen/resources/js/suggest.js');

const doc = (id, files, extra = {}) => ({ id, files, persons: [], text: '', ...extra });

test('merge: chosen documents become one (front and back), in the order chosen', () => {
  const docs = [doc('a', ['f1']), doc('b', ['f2'], { persons: ['I1'], text: 'Rückseite' }), doc('c', ['f3'], { persons: ['I2', 'I1'] })];
  const out = U.merge(docs, ['a', 'c']);
  assert.deepEqual(out.map(d => d.files), [['f1', 'f3'], ['f2']]);
  assert.deepEqual(out[0].persons, ['I2', 'I1'], 'people of both, each once');
  assert.equal(out[0].id, 'a');
  assert.deepEqual(U.merge(docs, ['b', 'a'])[0].text, 'Rückseite', 'the first text that is there');
  assert.deepEqual(U.merge(docs, ['a']), docs, 'one alone: nothing to merge');
});

test('split: a document of several files becomes one document per file again', () => {
  const docs = [doc('a', ['f1', 'f3'], { persons: ['I1'], text: 'Urkunde' }), doc('b', ['f2'])];
  const out = U.split(docs, 'a');
  assert.deepEqual(out.map(d => d.files), [['f1'], ['f3'], ['f2']]);
  assert.deepEqual(out.map(d => d.persons), [['I1'], ['I1'], []]);
  assert.deepEqual(new Set(out.map(d => d.id)).size, 3, 'each its own id');
});

test('remove: a file goes, an empty document with it', () => {
  const docs = [doc('a', ['f1', 'f3']), doc('b', ['f2'])];
  assert.deepEqual(U.remove(docs, 'f2').map(d => d.files), [['f1', 'f3']]);
  assert.deepEqual(U.remove(docs, 'f1').map(d => d.files), [['f3'], ['f2']]);
});

test('people: what fits the typed name, the own lines first, at most the limit', () => {
  const people = [
    { id: 'I1', label: 'Anna Beispiel' }, { id: 'I2', label: 'Anna Muster' }, { id: 'I3', label: 'Annemarie Beispiel' },
    { id: 'I4', label: 'Bernd Beispiel' }, { id: 'I5', label: 'Clara Probe', private: true },
  ];
  const lines = new Set(['I3']);
  assert.deepEqual(U.people(people, 'anna', lines, S.suggest).map(p => p.id), ['I3', 'I1', 'I2'], 'Annemarie is in my lines (a typo away from "anna")');
  assert.deepEqual(U.people(people, 'beispiel', lines, S.suggest, 2).map(p => p.id), ['I3', 'I1']);
  assert.deepEqual(U.people(people, '', lines, S.suggest), []);
  assert.deepEqual(U.people(people, 'clara', lines, S.suggest), [], 'private people stay out');
});

test('state: received, entered or a question back', () => {
  assert.equal(U.state({ pending: true, linked: [], unassigned: false, question: null }), 'received');
  assert.equal(U.state({ pending: false, linked: ['INDI'], unassigned: true, question: null }), 'received', 'still at the uploader only');
  assert.equal(U.state({ pending: false, linked: [], unassigned: false, question: null }), 'received', 'nowhere yet');
  assert.equal(U.state({ pending: false, linked: ['INDI'], unassigned: false, question: null }), 'entered');
  assert.equal(U.state({ pending: false, linked: ['SOUR'], unassigned: false, question: null }), 'entered');
  assert.equal(U.state({ pending: true, linked: [], unassigned: false, question: { id: 't1' } }), 'question', 'a question comes first');
});

test('accepted files: pictures and PDF, by type or name; nothing else', () => {
  assert.ok(U.accepted({ type: 'image/jpeg', name: 'a.jpg', size: 10 }));
  assert.ok(U.accepted({ type: '', name: 'IMG_0001.HEIC', size: 10 }), 'phones often give no type for HEIC');
  assert.ok(U.accepted({ type: 'application/pdf', name: 'scan.pdf', size: 10 }));
  assert.ok(!U.accepted({ type: 'text/plain', name: 'notes.txt', size: 10 }));
  assert.ok(!U.accepted({ type: 'image/jpeg', name: 'huge.jpg', size: 49 * 1024 * 1024 }), 'over 48 MB');
});
