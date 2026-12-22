'use strict';
// The charts take their colours from the Stammbuch theme (--fb-*) and only
// fall back to their own values under another theme. A token the theme does
// not define silently uses the fallback, also in dark mode, so every --fb-*
// a chart reads must exist in the theme.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8');
const defined = new Set([...read('stammbuch/resources/css/theme.css').matchAll(/(--fb-[a-z0-9-]+)\s*:/g)].map(m => m[1]));

for (const file of ['stammbaum/resources/css/lupe.css', 'zahlen/resources/css/zahlen.css', 'personen/resources/css/personen.css', 'gedenktage/resources/css/gedenktage.css', 'geschichten/resources/css/geschichten.css', 'aufgaben/resources/css/aufgaben.css', 'dokumente/resources/css/dokumente.css']) {
  test(`${file} reads only tokens the theme defines`, () => {
    const used = new Set([...read(file).matchAll(/var\((--fb-[a-z0-9-]+)/g)].map(m => m[1]));
    assert.deepEqual([...used].filter(t => !defined.has(t)).sort(), []);
  });
}

// The person page's section links: they scroll smoothly (not with reduced
// motion), and a section without data is greyed out, link and section, but
// stays a link and a section, so someone can add the missing data there.
test('person page: smooth section links, empty sections greyed out but usable', () => {
  const view = read('stammbuch/resources/views/individual-page-tabs.phtml');
  const css = read('stammbuch/resources/css/theme.css');
  assert.match(view, /wt-stack-link--empty/);
  assert.match(view, /wt-stack-section--empty/);
  assert.doesNotMatch(view, /text-muted/, 'one way to grey out, from the theme');
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\)\s*{\s*html:has\(\.wt-stack\)\s*{\s*scroll-behavior: smooth;/);
  const rule = sel => (css.match(new RegExp(sel.replace(/[.\-]/g, m => '\\' + m) + '\\s*{([^}]*)}')) || [])[1] || '';
  assert.match(rule('.wt-stack-link--empty'), /color: var\(--fb-muted\)/);
  assert.match(rule('.wt-stack-section--empty .wt-stack-title'), /color: var\(--fb-muted\)/);
  for (const sel of ['.wt-stack-link--empty', '.wt-stack-section--empty']) {
    assert.doesNotMatch(rule(sel), /pointer-events:\s*none/, `${sel} stays clickable`);
  }
});
