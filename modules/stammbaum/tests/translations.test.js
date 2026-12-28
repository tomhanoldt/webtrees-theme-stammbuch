'use strict';
// The code speaks English; each module brings its German as resources/lang/de.json
// (source text => translation, see modules/stammbaum/ModuleTranslations.php). These tests keep
// code and translations in step: every text the code shows is translated, no translation is
// left over, placeholders match, and no German is left in the code itself.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const MODULES = ['stammbuch', 'stammbaum', 'zahlen', 'personen', 'gedenktage', 'geschichten', 'aufgaben', 'dokumente'];

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return ['tests', 'lang', 'tools'].includes(e.name) ? [] : files(p);
    return /\.(php|phtml|js)$/.test(e.name) ? [p] : [];
  });
}

// the string literal right after a call like I18N::translate( or t(
const unquote = (q, body) => body.replace(new RegExp('\\\\' + q, 'g'), q).replace(/\\\\/g, '\\');
function used(source, isJs) {
  const calls = isJs ? /(?<![\w.])t\(\s*(['"])((?:\\.|(?!\1).)*)\1/g : /I18N::translate\(\s*(['"])((?:\\.|(?!\1).)*)\1/g;
  return [...source.matchAll(calls)].map(m => unquote(m[1], m[2]));
}

// lines of code (comments aside) with a German letter in them
function german(source) {
  return source.split('\n')
    .map((line, i) => [i + 1, line.replace(/\/\/.*$|^\s*\*.*$|^\s*\/\*.*$|#.*$/, '')])
    .filter(([, line]) => /[äöüÄÖÜß]/.test(line));
}

const placeholders = s => (s.match(/%s/g) || []).length;

for (const mod of MODULES) {
  const dir = path.join(ROOT, mod);
  const langFile = path.join(dir, 'resources', 'lang', 'de.json');

  test(`${mod}: every text the code shows has a German translation, and no translation is unused`, () => {
    const de = JSON.parse(fs.readFileSync(langFile, 'utf8'));
    const texts = new Set(files(dir).flatMap(f => used(fs.readFileSync(f, 'utf8'), f.endsWith('.js'))));
    assert.deepEqual([...texts].filter(t => !(t in de)).sort(), [], 'missing in de.json');
    assert.deepEqual(Object.keys(de).filter(t => !texts.has(t)).sort(), [], 'in de.json but not used');
    for (const [k, v] of Object.entries(de)) assert.equal(placeholders(v), placeholders(k), `placeholders differ: ${k}`);
  });

  // German holds every text (the test above). Any other language a module brings has to hold
  // exactly the same texts, each with the same number of values to fill in: a text it lacks would
  // show in English, and one with a value too many or too few breaks the sentence it stands in.
  const others = fs.readdirSync(path.join(dir, 'resources', 'lang')).filter(f => /^[a-z]{2}\.json$/.test(f) && f !== 'de.json');
  for (const file of others) {
    test(`${mod}: ${file} translates every text, with the values of each`, () => {
      const de = JSON.parse(fs.readFileSync(langFile, 'utf8'));
      const other = JSON.parse(fs.readFileSync(path.join(dir, 'resources', 'lang', file), 'utf8'));
      assert.deepEqual(Object.keys(de).filter(t => !(t in other)).sort(), [], `missing in ${file}`);
      assert.deepEqual(Object.keys(other).filter(t => !(t in de)).sort(), [], `in ${file} but not in de.json`);
      for (const [k, v] of Object.entries(other)) {
        assert.ok(typeof v === 'string' && v.trim() !== '', `empty: ${k}`);
        assert.deepEqual(v.match(/%s|%%/g) || [], k.match(/%s|%%/g) || [], `values differ: ${k}`);
        // (what a text starts and ends with, a space for joining words, is part of it)
        assert.equal(/^\s/.test(v), /^\s/.test(k), `leading space: ${k}`);
        assert.equal(/\s$/.test(v), /\s$/.test(k), `trailing space: ${k}`);
      }
    });
  }

  test(`${mod}: no German left in the code`, () => {
    const found = files(dir).flatMap(f => german(fs.readFileSync(f, 'utf8')).map(([n, l]) => `${path.relative(ROOT, f)}:${n}: ${l.trim()}`));
    assert.deepEqual(found, []);
  });
}

// Translations are global in webtrees: the same English text in two modules gets one translation,
// whichever module loads last. So the same text must mean the same in every module, in each language.
test('the same English text has the same translation in every module', () => {
  const seen = new Map();
  const clashes = [];
  for (const mod of MODULES) {
    const dir = path.join(ROOT, mod, 'resources', 'lang');
    for (const file of fs.readdirSync(dir).filter(f => /^[a-z]{2}\.json$/.test(f))) {
      for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')))) {
        const key = `${file} ${k}`;
        if (seen.has(key) && seen.get(key).v !== v) clashes.push(`${file} "${k}": ${seen.get(key).mod} "${seen.get(key).v}", ${mod} "${v}"`);
        else if (!seen.has(key)) seen.set(key, { mod, v });
      }
    }
  }
  assert.deepEqual(clashes, []);
});
