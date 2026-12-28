'use strict';
// The one place a page asks the instance for data: by fetching on the site, by loading a file in
// a static export. Without a DOM: what fetches and what loads a file are handed in.
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../resources/js/data.js');

const answer = (value, ok = true, status = 200) => ({ ok, status, json: async () => value });

test('on the site: the address is fetched, as the signed-in member, and its JSON is the data', async () => {
  const asked = [];
  const data = D.make({ frozen: false, fetch: async (url, options) => { asked.push([url, options]); return answer({ a: 1 }); } });
  assert.deepEqual(await data.load('/tree/t/stammbaum-person/I4'), { a: 1 });
  assert.deepEqual(asked, [['/tree/t/stammbaum-person/I4', { credentials: 'same-origin', headers: { accept: 'application/json' } }]]);
});

test('on the site: an answer that is not a page of data is an error with its status', async () => {
  const data = D.make({ frozen: false, fetch: async () => answer(null, false, 404) });
  await assert.rejects(data.load('/x'), /404/);
});

test('in an export: the file is loaded as a script, and what it hands over is the data', async () => {
  const loaded = [];
  const data = D.make({ frozen: true, script: (url, failed) => { loaded.push(url); } });
  const asked = data.load('../daten/person-I4.js');
  assert.deepEqual(loaded, ['../daten/person-I4.js']);
  data.give('person-I4', { a: 1 });
  assert.deepEqual(await asked, { a: 1 });
});

test('in an export: a file is loaded once, however often it is asked for', async () => {
  const loaded = [];
  const data = D.make({ frozen: true, script: url => { loaded.push(url); } });
  const first = data.load('../daten/namen.js');
  const second = data.load('../daten/namen.js');
  data.give('namen', [1, 2]);
  assert.deepEqual(await first, [1, 2]);
  assert.deepEqual(await second, [1, 2]);
  assert.deepEqual(await data.load('../daten/namen.js'), [1, 2]);
  assert.equal(loaded.length, 1);
});

test('in an export: a file that is not there is an error, and may be asked for again', async () => {
  let fail;
  let loads = 0;
  const data = D.make({ frozen: true, script: (url, failed) => { loads++; fail = failed; } });
  const asked = data.load('../daten/person-I9.js');
  fail();
  await assert.rejects(asked, /person-I9/);
  data.load('../daten/person-I9.js').catch(() => {});
  assert.equal(loads, 2);
});

test('in an export: what a file is known by is its name, without folder, type or what follows', () => {
  assert.equal(D.name('../daten/person-I4.js'), 'person-I4');
  assert.equal(D.name('daten/geschichte-ein-lehrerhaus.js?x=1#y'), 'geschichte-ein-lehrerhaus');
  assert.equal(D.name('namen.js'), 'namen');
});

test('in an export: data nobody asked for is ignored', () => {
  const data = D.make({ frozen: true, script: () => {} });
  assert.doesNotThrow(() => data.give('person-I4', {}));
});
