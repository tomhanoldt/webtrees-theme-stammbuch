'use strict';
// The header search's suggestions: forgiving about accents, umlauts written
// out, word order, unfinished words and small typos, best matches first.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../resources/js/suggest.js');

const people = [
  { id: 'I1', label: 'Anna Müller', life: '1901–1980' },
  { id: 'I2', label: 'Johann Christoph Brandt', life: '*1802' },
  { id: 'I3', label: 'Johanna Brand', life: '' },
  { id: 'I4', label: 'Ingeburg Schönfelder', life: '*1941', aka: ['Inge Krause'] },
  { id: 'I5', label: 'Hans Joachim Köhler', life: '' },
  { id: 'I6', label: 'Ilse Lang', life: '' },
];
const ids = (q, opts) => S.suggest(people, q, opts).map(p => p.id);

test('normalize folds accents, ß and written-out umlauts the same way', () => {
  assert.equal(S.normalize('Schönfelder'), S.normalize('Schoenfelder'));
  assert.equal(S.normalize('Müller'), S.normalize('MUELLER'));
  assert.equal(S.normalize('Straße'), 'strasse');
  assert.equal(S.normalize('José'), 'jose');
});

test('every word of the query has to match, in any order', () => {
  assert.deepEqual(ids('christoph brandt'), ['I2']);
  assert.equal(ids('brandt johann')[0], 'I2');
  assert.deepEqual(ids('anna xyz'), []);
  assert.deepEqual(ids(''), []);
  assert.deepEqual(ids('   '), []);
});

test('whole words before beginnings of words before parts of words', () => {
  assert.deepEqual(ids('brand'), ['I3', 'I2'], 'Brand is the whole name, Brandt only starts with it');
  assert.deepEqual(ids('johann'), ['I2', 'I3']);
  assert.deepEqual(ids('lang'), ['I6']);
  assert.deepEqual(ids('felder'), ['I4'], 'a part of a word still counts');
});

test('small typos are forgiven, more in longer words', () => {
  assert.deepEqual(ids('Schönffelder'), ['I4']);
  assert.deepEqual(ids('Schoenfelder'), ['I4']);
  assert.deepEqual(ids('Muler'), ['I1']);
  assert.deepEqual(ids('Kohler'), ['I5']);
  assert.deepEqual(ids('Joahnn'), ['I2', 'I3'], 'two letters swapped');
  assert.deepEqual(ids('Ilsa'), ['I6']);
  assert.deepEqual(ids('Ila'), [], 'three letters: no typo allowed');
});

test('exact matches beat forgiven typos', () => {
  const list = [{ id: 'A', label: 'Karl Bring' }, { id: 'B', label: 'Karl Brink' }];
  assert.deepEqual(S.suggest(list, 'brink').map(p => p.id), ['B', 'A']);
});

test('other names count too, and the list is cut at the limit', () => {
  assert.deepEqual(ids('krause'), ['I4']);
  assert.equal(ids('j', { limit: 1 }).length, 1);
  assert.equal(S.suggest(Array.from({ length: 30 }, (_, i) => ({ id: `X${i}`, label: `Max Mann ${i}` })), 'max').length, 8);
});

test('private people without a name never show up', () => {
  assert.deepEqual(S.suggest([{ id: 'P', label: '', private: true }], 'p').map(p => p.id), []);
});
