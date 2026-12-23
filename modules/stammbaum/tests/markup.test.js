'use strict';
// A script asks for an element by its id, a view (or the script itself) provides it. When one
// of the two is renamed and the other is not, the page stops halfway with "null has no
// property" and nothing else says so. So: every id a module's scripts ask for is given by that
// module's views or made by its scripts.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MODULES = ['stammbuch', 'stammbaum', 'zahlen', 'personen', 'gedenktage', 'geschichten', 'aufgaben', 'dokumente'];
// elements of webtrees' own page layout
const FROM_WEBTREES = new Set(['quick-search']);

const read = (module, folder) => {
  const dir = path.join(__dirname, '..', '..', module, 'resources', folder);
  return fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).filter(f => /\.(js|phtml)$/.test(f)).map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n') : '';
};
const ids = (text, ...patterns) => new Set(patterns.flatMap(p => [...text.matchAll(p)].map(m => m[1])));

for (const module of MODULES) {
  test(`${module}: every element a script asks for by id is there`, () => {
    const scripts = read(module, 'js');
    const views = read(module, 'views');
    const asked = ids(scripts, /(?:getElementById|\$)\('([a-z][a-z0-9-]*)'\)/g);
    const given = ids(`${views}\n${scripts}`, /\bid="([a-z][a-z0-9-]*)"/g, /\bid: '([a-z][a-z0-9-]*)'/g, /\.id = '([a-z][a-z0-9-]*)'/g);
    assert.ok(asked.size > 0, 'the test reads the scripts');
    assert.deepEqual([...asked].filter(id => !given.has(id) && !FROM_WEBTREES.has(id)).sort(), []);
  });
}

// Leaflet reads a text handed to a tooltip or a popup as HTML. What our scripts hand over comes
// from data (a place's name, a story's title), so it always goes in as an element built with
// h(), which only sets text. The same holds for every other way to make HTML from a text.
for (const module of MODULES) {
  test(`${module}: no script makes HTML from a text`, () => {
    const scripts = read(module, 'js');
    const handed = [...scripts.matchAll(/\.bind(?:Tooltip|Popup)\(\s*([^)]*)/g)].map(m => m[1].trim());
    assert.deepEqual(handed.filter(arg => !/^(h\(|popup\()/.test(arg)), [], 'tooltips and popups get an element');
    assert.doesNotMatch(scripts.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''), /\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/);
  });
}
