'use strict';
// The charts take their colours from the Familienbuch theme (--fb-*) and only
// fall back to their own values under another theme. A token the theme does
// not define silently uses the fallback, also in dark mode, so every --fb-*
// a chart reads must exist in the theme.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8');
const defined = new Set([...read('myTheme/resources/css/theme.css').matchAll(/(--fb-[a-z0-9-]+)\s*:/g)].map(m => m[1]));

for (const file of ['stammbaum/resources/css/lupe.css', 'zahlen/resources/css/zahlen.css', 'personen/resources/css/personen.css', 'gedenktage/resources/css/gedenktage.css', 'buch/resources/css/buch.css']) {
  test(`${file} reads only tokens the theme defines`, () => {
    const used = new Set([...read(file).matchAll(/var\((--fb-[a-z0-9-]+)/g)].map(m => m[1]));
    assert.deepEqual([...used].filter(t => !defined.has(t)).sort(), []);
  });
}
