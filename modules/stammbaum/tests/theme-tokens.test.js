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

const MODULE_STYLES = ['stammbaum/resources/css/lupe.css', 'stammbaum/resources/css/belege.css', 'zahlen/resources/css/zahlen.css', 'personen/resources/css/personen.css', 'gedenktage/resources/css/gedenktage.css', 'geschichten/resources/css/geschichten.css', 'aufgaben/resources/css/aufgaben.css', 'dokumente/resources/css/dokumente.css'];

for (const file of MODULE_STYLES) {
  test(`${file} reads only tokens the theme defines`, () => {
    const used = new Set([...read(file).matchAll(/var\((--fb-[a-z0-9-]+)/g)].map(m => m[1]));
    assert.deepEqual([...used].filter(t => !defined.has(t)).sort(), []);
  });
}

// A text is one of the theme's sizes (--fb-text-xs to -2xl) or the page title. A stylesheet that
// picks a size of its own lets the pages drift apart: 48 different sizes had grown that way.
// Allowed besides: a size relative to its surroundings (em, %), paper (pt), and a graphic sized
// from its box (calc). The map of the Stammbaum sizes its own labels in the script, with the zoom.
for (const file of ['stammbuch/resources/css/theme.css', ...MODULE_STYLES]) {
  test(`${file} takes its text sizes from the theme's scale`, () => {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
    const sizes = [...css.matchAll(/(?<![-\w])font-size:\s*([^;}]+)/g)].map(m => m[1].trim());
    const fine = v => /^var\(--fb-(text-(xs|sm|md|base|lg|xl|2xl)|title-size)[,)]/.test(v) || /^(inherit|[\d.]+em|[\d.]+%|[\d.]+pt|calc\(.+\))$/.test(v);
    assert.deepEqual(sizes.filter(v => !fine(v)), []);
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
