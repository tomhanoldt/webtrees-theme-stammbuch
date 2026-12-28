'use strict';
// The checks of `make export-test`: an export of the made-up family (docs/screenshots/, with the
// second, unconnected family "Fremd") for one person, looked at as a folder, without a browser.
// Run by node in a throwaway container with the folder at /export.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = process.env.EXPORT || '/export';
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
// the data a page of the app carries: <script id="…" type="application/json">
const data = (html, id) => JSON.parse(html.match(new RegExp(`<script id="${id}" type="application/json">([\\s\\S]*?)</script>`))[1]);

test('the Start page and the tree are there', () => {
  assert.match(read('index.html'), /<title>[^<]+<\/title>/);
  assert.match(read('stammbaum.html'), /id="lupe-data"/);
});

test('the pages are read as a member of the family: someone alive is shown in full', () => {
  const ida = data(read('stammbaum.html'), 'lupe-data').people.find(p => p.id === 'I1');
  assert.equal(ida.private, false, 'a guest would get a protected person');
  assert.equal(ida.birth.year, 1984);
});
