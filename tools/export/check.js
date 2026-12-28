'use strict';
// The checks of `make export-test`: an export of the made-up family (docs/screenshots/) for I4,
// looked at as a folder, without a browser. The family comes with people an export for I4 has to
// leave out, tied to I4 in every way that is not a family link (demo-gedcom.js strangers,
// fixture-stories.js). Run by node in a throwaway container with the folder at /export.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = process.env.EXPORT || '/export';
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const files = (dir = '') => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap(e => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
// what is written for people to read or for scripts to load, as text
const texts = () => files().filter(f => /\.(html|js|json|ged|css|txt)$/.test(f));
// the data a page of the app carries: <script id="…" type="application/json">
const data = (html, id) => JSON.parse(html.match(new RegExp(`<script id="${id}" type="application/json">([\\s\\S]*?)</script>`))[1]);
// an id as a word of its own: X1, not AX1 or X12
const word = id => new RegExp(`(?<![A-Za-z0-9_])${id}(?![A-Za-z0-9_])`);

test('the Start page and the tree are there', () => {
  assert.match(read('index.html'), /<title>[^<]+<\/title>/);
  assert.match(read('stammbaum.html'), /id="lupe-data"/);
});

test('the pages are read as a member of the family: someone alive is shown in full', () => {
  const ida = data(read('stammbaum.html'), 'lupe-data').people.find(p => p.id === 'I1');
  assert.equal(ida.private, false, 'a guest would get a protected person');
  assert.equal(ida.birth.year, 1984);
});

test('who is in: everyone the person can reach over family links, and nobody else', () => {
  const people = data(read('stammbaum.html'), 'lupe-data').people.map(p => p.id);
  assert.equal(people.length, 141, 'the family of docs/screenshots/demo-family.js');
  assert.deepEqual(people.filter(id => id.startsWith('X')), []);
});

test('nobody outside is anywhere: not by id, not by name, place, occupation or source', () => {
  for (const file of texts()) {
    const text = read(file);
    for (const id of ['X1', 'X2', 'X3', 'X4', 'FX1', 'SX1']) {
      assert.doesNotMatch(text, word(id), `${file} names ${id}`);
    }
    for (const said of ['Fremd', 'Fernstadt', 'Anderland', 'Uhrmacher', 'uhrmacher-von-fernstadt']) {
      assert.ok(!text.includes(said), `${file} says "${said}"`);
    }
  }
});

test('someone with the name of a person outside is still one person', () => {
  const fritz = data(read('stammbaum.html'), 'lupe-data').people.filter(p => p.label === 'Fritz Becker');
  assert.deepEqual(fritz.map(p => p.id), ['I4', 'I15'], 'the two of the family, not X4');
});

test('a story of the family that names someone outside stays, without them', () => {
  const stories = data(read('geschichten.html'), 'gs-data').stories;
  const kept = stories.find(s => s.schluessel === 'ein-lehrerhaus');
  assert.ok(kept, 'the story is there');
  assert.deepEqual(kept.personen.map(p => p.id).filter(id => id.startsWith('X')), []);
  assert.equal(stories.some(s => s.schluessel === 'der-uhrmacher-von-fernstadt'), false, 'a story about someone outside is not');
});

test('nothing about accounts: a task that is taken does not say by whom', () => {
  const tasks = data(read('aufgaben.html'), 'au-data');
  const taken = tasks.tasks.find(t => t.title === 'Nach dem alten Fotoalbum fragen');
  assert.equal(taken.user, '*');
  assert.deepEqual(taken.for, [], 'it was meant for someone outside');
  assert.deepEqual(tasks.users, []);
  assert.equal(tasks.me, '');
});

test('the tree as it is accepted: nothing that waits to be checked', () => {
  for (const file of texts()) {
    assert.doesNotMatch(read(file), /WARTETNOCH|WARTENDEAUFGABE/, file);
  }
  assert.deepEqual(data(read('stammbaum.html'), 'lupe-data').pending, { xrefs: [], mine: [] });
});
