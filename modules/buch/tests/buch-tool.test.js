'use strict';
// The import tool for the family books. All data here is made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const T = require('../tools/buch.js');

const META = { person: 'I26', titel: 'Das Buch von Erika Muster', erzeugt_am: '2026-12-21', stand: 'abc1234', modell: 'test-modell' };

// a book folder on disk: { 'name': content | null (folder) }
function folder(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buch-'));
  for (const [name, content] of Object.entries(files)) {
    const p = path.join(dir, name);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    if (content !== null) fs.writeFileSync(p, content);
  }
  return dir;
}
const good = (extra = {}) => ({
  'meta.json': JSON.stringify(META),
  '00-personenkreis.md': '# Personenkreis\n',
  '01-vorwort.md': '# Vorwort\n\nFür Erika. ![Kirchenbuch](bilder/kb-1.jpg)\n',
  '02a-muster.md': '# Linie Muster\n',
  'orte.geojson': '{"type":"FeatureCollection","features":[]}',
  'bilder/kb-1.jpg': 'jpg',
  ...extra,
});

test('a complete book passes and lists its chapters in file-name order', () => {
  const r = T.check(folder(good()), 'I26');
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.chapters, ['00-personenkreis.md', '01-vorwort.md', '02a-muster.md']);
});

test('missing pieces are named', () => {
  const files = good();
  delete files['meta.json'];
  delete files['orte.geojson'];
  const r = T.check(folder(files), 'I26');
  assert.ok(r.errors.some(e => e.includes('meta.json')));
  assert.ok(r.errors.some(e => e.includes('orte.geojson')));
  const none = T.check(folder({ 'meta.json': JSON.stringify(META), 'orte.geojson': '{}' }), 'I26');
  assert.ok(none.errors.some(e => e.includes('chapters')));
});

test('meta.json must belong to the person and say everything', () => {
  assert.ok(T.check(folder(good({ 'meta.json': JSON.stringify({ ...META, person: 'I13' }) })), 'I26').errors.some(e => e.includes('I13')));
  assert.deepEqual(T.check(folder(good({ 'meta.json': JSON.stringify({ ...META, person: '@I26@' }) })), 'I26').errors, [], 'the @ around an xref are fine');
  const { modell, ...short } = META;
  assert.ok(T.check(folder(good({ 'meta.json': JSON.stringify(short) })), 'I26').errors.some(e => e.includes('modell')));
  assert.ok(T.check(folder(good({ 'meta.json': '{kaputt' })), 'I26').errors.some(e => e.includes('meta.json')));
});

test('only the known kinds of files, and pictures only in bilder/', () => {
  for (const bad of ['notiz.txt', 'seite.html', 'bilder/logo.svg', 'bilder/unter/tief.jpg', 'tabelle.json', '10-x.MD']) {
    const r = T.check(folder(good({ [bad]: 'x' })), 'I26');
    assert.ok(r.errors.length, `${bad} should be refused`);
  }
  assert.deepEqual(T.check(folder(good({ 'bilder/akte.pdf': 'pdf', 'bilder/foto.webp': 'w' })), 'I26').errors, []);
});

test('links in the chapters stay inside the book and point at pictures that are there', () => {
  assert.ok(T.check(folder(good({ '03-legenden.md': '![x](bilder/fehlt.jpg)' })), 'I26').errors.some(e => e.includes('bilder/fehlt.jpg')));
  assert.ok(T.check(folder(good({ '03-legenden.md': '![x](../../geheim.jpg)' })), 'I26').errors.some(e => e.includes('../../geheim.jpg')));
  assert.deepEqual(T.check(folder(good({ '03-legenden.md': '[Quelle](https://example.org/x) und [K3](#k3)' })), 'I26').errors, []);
});

test('symlinks are refused, so nothing outside the folder can come in', () => {
  const dir = folder(good());
  fs.symlinkSync('/etc/hosts', path.join(dir, 'bilder', 'link.jpg'));
  assert.ok(T.check(dir, 'I26').errors.some(e => e.includes('link.jpg')));
});

test('the person must look like an xref', () => {
  assert.ok(T.check(folder(good()), '../I26').errors.length);
  assert.ok(T.check(folder(good()), '').errors.length);
});

test('import adds a new version and keeps the older ones; list and remove work on them', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'buecher-'));
  const src = folder(good());
  const v1 = T.importBook(src, 'I26', out, new Date(Date.UTC(2026, 11, 21, 18, 0, 0)));
  const v2 = T.importBook(src, 'I26', out, new Date(Date.UTC(2026, 11, 21, 19, 30, 5)));
  assert.equal(v1, '20261221-180000');
  assert.equal(v2, '20261221-193005');
  assert.ok(fs.existsSync(path.join(out, 'I26', v1, 'bilder', 'kb-1.jpg')));
  const list = T.list(out);
  assert.deepEqual(list.map(b => [b.person, b.fassungen.map(f => f.fassung)]), [['I26', [v2, v1]]]);
  assert.equal(list[0].fassungen[0].titel, META.titel);
  T.remove(out, 'I26', v1);
  assert.deepEqual(T.list(out)[0].fassungen.map(f => f.fassung), [v2]);
  assert.throws(() => T.remove(out, 'I26', '../I26'), /version/);
  assert.throws(() => T.remove(out, 'I26', '20200101-000000'), /does not exist/);
});

test('a refused book writes nothing', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'buecher-'));
  const files = good();
  delete files['orte.geojson'];
  assert.throws(() => T.importBook(folder(files), 'I26', out, new Date()), /orte.geojson/);
  assert.deepEqual(fs.readdirSync(out), []);
});

// tests/demo-buch is a small book in the format the research repo writes today (numbered places,
// "Auf der Karte", "Woher wir das wissen"), with the made-up family; it is also what the page is
// looked at with.
test('the demo book passes the import check, and each of its places names one of its chapters', () => {
  const dir = path.join(__dirname, 'demo-buch');
  const r = T.check(dir, 'I1');
  assert.deepEqual(r.errors, []);
  const places = JSON.parse(fs.readFileSync(path.join(dir, 'orte.geojson'), 'utf8')).features.map(f => f.properties);
  assert.deepEqual(places.filter(p => !r.chapters.includes(p.kapitel) || !Number.isInteger(p.nummer)), []);
  for (const file of new Set(places.map(p => p.kapitel))) assert.match(fs.readFileSync(path.join(dir, file), 'utf8'), /^Auf der Karte: Nr\. \d+ /m);
});
