'use strict';
// The import tool for the stories. All data here is made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const T = require('../tools/geschichten.js');

const STORY = {
  schluessel: 'die-muehle', titel: 'Die Mühle am Bach', untertitel: 'Ein Kauf im März', art: 'szene',
  grundlage: 'gemischt', herkunft: 'So erzählt es Anna.', gewicht: 2,
  personen: [{ id: 'I21', rolle: 'haupt' }, { id: 'I22', rolle: 'neben' }, { id: 'I25', rolle: 'genannt' }],
  kanten: ['I21>I16', 'I21=I22'], familien: ['F10'], linien: ['Becker'],
  orte: [{ ort: 'eichental', name: 'Eichental', jahr: 1902, text: 'Die Mühle.', lat: 51.93, lon: 11.74 }],
  zeit: { von: '1902-03', bis: '1910', von_jahr: 1902, bis_jahr: 1910 },
  belege: ['K86', 'S7'], bild: { datei: 'bilder/brief.png', text: 'Der Brief.' },
  kurz: 'Paul kauft die Mühle.', woerter: 850, status: 'fertig', stand: 'abc1234', text: 'texte/die-muehle.html',
};

// a stories folder on disk: { 'name': content }
function folder(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'geschichten-'));
  for (const [name, content] of Object.entries(files)) {
    const p = path.join(dir, name);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  }
  return dir;
}
const good = (stories = [STORY], extra = {}) => ({
  'geschichten.json': JSON.stringify(stories),
  'texte/die-muehle.html': '<p>Im März 1902 kaufte @I21@ die Mühle.</p><p><img src="bilder/brief.png" alt="Der Brief"></p>',
  'bilder/brief.png': 'png',
  ...extra,
});
const errorsOf = (story, extra) => T.check(folder(good([{ ...STORY, ...story }], extra))).errors;

test('a complete folder passes and returns its stories', () => {
  const r = T.check(folder(good()));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.stories.map(s => s.schluessel), ['die-muehle']);
});

test('a story needs only key, title, kind, basis, people, state and text', () => {
  const { schluessel, titel, art, grundlage, status, text } = STORY;
  assert.deepEqual(T.check(folder(good([{ schluessel, titel, art, grundlage, status, text, personen: [] }]))).errors, []);
});

test('geschichten.json must be there, valid and a list', () => {
  const files = good();
  delete files['geschichten.json'];
  assert.ok(T.check(folder(files)).errors.some(e => e.includes('geschichten.json is missing')));
  assert.ok(T.check(folder(good([], { 'geschichten.json': '{kaputt' }))).errors.some(e => e.includes('not valid JSON')));
  assert.ok(T.check(folder(good([], { 'geschichten.json': '{"a":1}' }))).errors.some(e => e.includes('list')));
});

test('the key names the story: lower case, unique, and it names the text file', () => {
  assert.ok(errorsOf({ schluessel: 'Die Mühle' }).some(e => e.includes('schluessel')));
  assert.ok(errorsOf({ schluessel: '../x' }).some(e => e.includes('schluessel')));
  assert.ok(T.check(folder(good([STORY, STORY]))).errors.some(e => e.includes('twice')));
  assert.ok(errorsOf({ text: 'texte/andere.html' }).some(e => e.includes('texte/die-muehle.html')));
  const files = good();
  delete files['texte/die-muehle.html'];
  assert.ok(T.check(folder(files)).errors.some(e => e.includes('texte/die-muehle.html') && e.includes('missing')));
});

test('the fixed words are checked: kind, basis, state, role, weight', () => {
  assert.ok(errorsOf({ art: 'roman' }).some(e => e.includes('art')));
  assert.ok(errorsOf({ grundlage: 'geraten' }).some(e => e.includes('grundlage')));
  assert.ok(errorsOf({ status: 'halb' }).some(e => e.includes('status')));
  assert.ok(errorsOf({ gewicht: 5 }).some(e => e.includes('gewicht')));
  assert.ok(errorsOf({ personen: [{ id: 'I21', rolle: 'held' }] }).some(e => e.includes('rolle')));
  assert.ok(errorsOf({ personen: [{ id: '@I21@', rolle: 'haupt' }] }).some(e => e.includes('id')));
  assert.ok(errorsOf({ titel: '' }).some(e => e.includes('titel')));
});

test('links between people, the time and the places must make sense', () => {
  assert.ok(errorsOf({ kanten: ['I21-I16'] }).some(e => e.includes('kanten')));
  assert.deepEqual(errorsOf({ kanten: ['I21>I16', 'I21=I22'] }), []);
  assert.ok(errorsOf({ zeit: { von_jahr: 1910, bis_jahr: 1902 } }).some(e => e.includes('zeit')));
  assert.ok(errorsOf({ zeit: { von_jahr: '1902', bis_jahr: 1910 } }).some(e => e.includes('zeit')));
  assert.ok(errorsOf({ orte: [{ ort: 'eichental', name: 'Eichental', lat: 51.9 }] }).some(e => e.includes('orte')));
  assert.ok(errorsOf({ orte: [{ ort: 'eichental', name: 'Eichental', lat: 151.9, lon: 11 }] }).some(e => e.includes('orte')));
  assert.deepEqual(errorsOf({ orte: [{ ort: 'eichental', name: 'Eichental' }] }), [], 'a place without coordinates is fine, it is just not on the map');
  assert.ok(errorsOf({ orte: [{ name: 'Eichental' }] }).some(e => e.includes('orte')));
  assert.deepEqual(errorsOf({ orte: [{ ort: 'eichental', name: 'Eichental', land: 'Nordland', region: 'Talkreis' }] }), [], 'country and region are for the place filter');
  assert.ok(errorsOf({ orte: [{ ort: 'eichental', name: 'Eichental', land: 7 }] }).some(e => e.includes('orte')));
  assert.ok(errorsOf({ orte: [{ ort: 'eichental', name: 'Eichental', region: 'Talkreis' }] }).some(e => e.includes('orte')), 'a region needs its country');
});

test('pictures: the tile picture and every picture in a text must be in bilder/', () => {
  assert.ok(errorsOf({ bild: { datei: 'bilder/fehlt.png' } }).some(e => e.includes('bilder/fehlt.png')));
  assert.ok(errorsOf({ bild: { datei: 'brief.png' } }).some(e => e.includes('bild')));
  assert.ok(errorsOf({}, { 'texte/die-muehle.html': '<p><img src="bilder/nicht-da.jpg"></p>' }).some(e => e.includes('bilder/nicht-da.jpg')));
  assert.ok(errorsOf({}, { 'texte/die-muehle.html': '<p><img src="../geheim.jpg"></p>' }).some(e => e.includes('leads out')));
  assert.ok(errorsOf({}, { 'texte/die-muehle.html': '<p><a href="/etc/passwd">x</a></p>' }).some(e => e.includes('leads out')));
  assert.deepEqual(errorsOf({}, { 'texte/die-muehle.html': '<p><a href="https://example.org/a">x</a> <a href="#fn1">1</a> <a href=\'mailto:a@example.org\'>m</a></p>' }), []);
});

test('stories lead to each other: G:<schluessel> in a text and "verwandt" must name a story of the folder', () => {
  const haus = { ...STORY, schluessel: 'das-haus', text: 'texte/das-haus.html', bild: null };
  const both = (story, text) => T.check(folder(good([{ ...STORY, ...story }, haus], { 'texte/das-haus.html': '<p>Das Haus.</p>', ...(text ? { 'texte/die-muehle.html': text } : {}) }))).errors;
  assert.deepEqual(both({ verwandt: ['das-haus'] }, '<p>Siehe <a href="G:das-haus">das Haus</a>.</p>'), []);
  assert.deepEqual(both({ verwandt: [] }), []);
  assert.ok(both({}, '<p><a href="G:gibt-es-nicht">x</a></p>').some(e => e.includes('G:gibt-es-nicht') && e.includes('no story')));
  assert.ok(both({}, '<p><a href="G:das-haus#oben">x</a></p>').some(e => e.includes('G:das-haus#oben')), 'a key and nothing else');
  assert.ok(both({ verwandt: ['gibt-es-nicht'] }).some(e => e.includes('verwandt') && e.includes('gibt-es-nicht')));
  assert.ok(both({ verwandt: ['die-muehle'] }).some(e => e.includes('verwandt') && e.includes('itself')));
  assert.ok(both({ verwandt: 'das-haus' }).some(e => e.includes('verwandt')));
  assert.ok(both({ verwandt: ['das-haus', 'das-haus'] }).some(e => e.includes('verwandt') && e.includes('twice')));
});

/* ---------- epochs, pictures of a time, the lexicon ---------- */

const EPOCHS = [
  { schluessel: 'kaiserreich', name: 'Kaiserreich', von: 1871, bis: 1918, region: 'Nordland', kurz: 'Ein Kaiser, viele Uniformen.' },
  { schluessel: 'republik', name: 'Erste Republik', von: 1918, bis: 1933 },
];
const TERMS = [
  { schluessel: 'vollspaenner', begriff: 'Vollspänner', varianten: ['Vollspänner', 'Vollspännerin'], text: '<p>Ein Bauer mit ganzem Gespann, siehe auch <a href="L:kossat">Kossat</a>.</p>',
    epoche: ['kaiserreich'], region: 'Nordland', quellen: [{ titel: 'Ein Wörterbuch', url: 'https://example.org/vollspaenner' }], geschichten: ['die-muehle'] },
  { schluessel: 'kossat', begriff: 'Kossat', text: '<p>Ein Kleinbauer.</p>' },
];
const taught = (story = {}, epochs = EPOCHS, terms = TERMS, text) => T.check(folder(good([{ ...STORY, epochen: ['Kaiserreich'], ...story }], {
  ...(epochs ? { 'epochen.json': JSON.stringify(epochs) } : {}),
  ...(terms ? { 'lexikon.json': JSON.stringify(terms) } : {}),
  ...(text ? { 'texte/die-muehle.html': text } : {}),
}))).errors;

test('epochs: epochen.json names the times, and the stories only use these names', () => {
  assert.deepEqual(taught(), []);
  assert.deepEqual(taught({ epochen: ['Irgendwann'] }, null, null), [], 'without epochen.json the stories may name any time');
  assert.ok(taught({ epochen: ['Irgendwann'] }).some(e => e.includes('epochen') && e.includes('Irgendwann')));
  assert.ok(taught({}, [{ ...EPOCHS[0], von: 1918, bis: 1871 }]).some(e => e.includes('epochen.json') && e.includes('von')));
  assert.ok(taught({}, [{ ...EPOCHS[0], schluessel: 'Kaiser Reich' }]).some(e => e.includes('epochen.json') && e.includes('schluessel')));
  assert.ok(taught({}, [EPOCHS[0], { ...EPOCHS[1], schluessel: 'kaiserreich' }]).some(e => e.includes('twice')));
  assert.ok(taught({}, [EPOCHS[0], { ...EPOCHS[1], name: 'Kaiserreich' }]).some(e => e.includes('twice')));
  assert.ok(taught({}, [{ schluessel: 'kaiserreich', von: 1871, bis: 1918 }]).some(e => e.includes('name')));
  assert.ok(taught({}, { kaiserreich: {} }).some(e => e.includes('epochen.json') && e.includes('list')));
});

test('general sources: "quellen" is a list of titles with addresses on the web', () => {
  assert.deepEqual(taught({ art: 'zeit', quellen: [{ titel: 'Ein Buch über die Zeit', url: 'https://example.org/buch' }] }), []);
  assert.ok(taught({ quellen: [{ titel: 'Ohne Adresse' }] }).some(e => e.includes('quellen')));
  assert.ok(taught({ quellen: [{ titel: 'Böse', url: 'javascript:alert(1)' }] }).some(e => e.includes('quellen')));
  assert.ok(taught({ quellen: 'https://example.org' }).some(e => e.includes('quellen')));
});

test('the lexicon: lexikon.json explains words; its epochs, stories and links must be there', () => {
  assert.deepEqual(taught({}, EPOCHS, TERMS, '<p>Er war <a href="L:vollspaenner">Vollspänner</a>.</p>'), []);
  assert.ok(taught({}, EPOCHS, TERMS, '<p>Er war <a href="L:halbspaenner">Halbspänner</a>.</p>').some(e => e.includes('L:halbspaenner') && e.includes('lexikon')));
  assert.ok(taught({}, EPOCHS, null, '<p>Er war <a href="L:vollspaenner">Vollspänner</a>.</p>').some(e => e.includes('L:vollspaenner')), 'no lexicon, no words to explain');
  const one = change => taught({}, EPOCHS, [{ ...TERMS[0], ...change }, TERMS[1]]);
  assert.ok(one({ begriff: '' }).some(e => e.includes('begriff')));
  assert.ok(one({ text: '' }).some(e => e.includes('text')));
  assert.ok(one({ schluessel: 'Voll Spänner' }).some(e => e.includes('schluessel')));
  assert.ok(one({ schluessel: 'kossat' }).some(e => e.includes('twice')));
  assert.ok(one({ varianten: 'Vollspännerin' }).some(e => e.includes('varianten')));
  assert.ok(one({ epoche: ['mittelalter'] }).some(e => e.includes('epoche') && e.includes('mittelalter')));
  assert.ok(one({ geschichten: ['gibt-es-nicht'] }).some(e => e.includes('geschichten') && e.includes('gibt-es-nicht')));
  assert.ok(one({ quellen: [{ titel: 'x', url: 'ftp://example.org' }] }).some(e => e.includes('quellen')));
  assert.ok(one({ text: '<p><a href="L:gibt-es-nicht">x</a></p>' }).some(e => e.includes('L:gibt-es-nicht')));
  assert.ok(one({ text: '<p><a href="/etc/passwd">x</a></p>' }).some(e => e.includes('leads out')));
  assert.ok(taught({}, null, [{ ...TERMS[0] }, TERMS[1]]).some(e => e.includes('epoche')), 'an epoch needs epochen.json');
});

// a story in two languages: the original says which language it is in, the translation lies beside it
const ENGLISH = { titel: 'The mill at the brook', untertitel: 'A purchase in March', kurz: 'Paul buys the mill.', woerter: 790, text: 'texte/die-muehle.en.html' };
const ENGLISH_TEXT = '<p>In March 1902 @I21@ bought the mill.</p><p><img src="bilder/brief.png" alt="The letter"></p>';
const spoken = (version = {}, story = {}, text = ENGLISH_TEXT, code = 'en') => T.check(folder(good(
  [{ ...STORY, sprache: 'de', sprachen: { [code]: { ...ENGLISH, ...version } }, ...story }],
  text === null ? {} : { 'texte/die-muehle.en.html': text },
))).errors;

test('languages: a story may come with translations, each with its own text beside the original', () => {
  assert.deepEqual(spoken(), []);
  assert.deepEqual(spoken({ herkunft: 'So Anna tells it.', bild: { text: 'The letter.' }, orte: [{ ort: 'eichental', text: 'The mill.' }] }), []);
  assert.deepEqual(errorsOf({ sprache: 'de' }), [], 'a language without translations is fine');
  assert.deepEqual(errorsOf({ sprache: 'pt-BR' }), []);
  const { titel, text } = ENGLISH;
  assert.deepEqual(T.check(folder(good([{ ...STORY, sprache: 'de', sprachen: { en: { titel, text } } }], { 'texte/die-muehle.en.html': ENGLISH_TEXT }))).errors, [], 'a translation needs only its title and its text');
});

test('languages: the codes are those of webtrees, the original names its own, and no language is there twice', () => {
  assert.ok(errorsOf({ sprache: 'Deutsch' }).some(e => e.includes('"sprache"')));
  assert.ok(errorsOf({ sprachen: { en: ENGLISH } }, { 'texte/die-muehle.en.html': ENGLISH_TEXT }).some(e => e.includes('"sprachen"') && e.includes('"sprache"')), 'translations of what?');
  assert.ok(errorsOf({ sprache: 'de', sprachen: [ENGLISH] }).some(e => e.includes('"sprachen"')));
  assert.ok(errorsOf({ sprache: 'de', sprachen: { EN: ENGLISH } }).some(e => e.includes('"EN"')));
  assert.ok(errorsOf({ sprache: 'de', sprachen: { de: { ...ENGLISH, text: 'texte/die-muehle.de.html' } } }, { 'texte/die-muehle.de.html': '<p>x</p>' }).some(e => e.includes('"de"') && e.includes('original')));
});

test('languages: a translation is checked like the story: its fields, its text, where its links lead', () => {
  assert.ok(spoken({ titel: '' }).some(e => e.includes('"en"') && e.includes('"titel"')));
  assert.ok(spoken({ untertitel: 7 }).some(e => e.includes('"untertitel"')));
  assert.ok(spoken({ woerter: 'many' }).some(e => e.includes('"woerter"')));
  assert.ok(spoken({ text: 'texte/die-muehle.html' }).some(e => e.includes('texte/die-muehle.en.html')), 'the text of a translation carries its code');
  assert.ok(spoken({}, {}, null).some(e => e.includes('texte/die-muehle.en.html') && e.includes('missing')));
  assert.ok(spoken({ bild: { datei: 'bilder/other.png', text: 'x' } }).some(e => e.includes('"bild"')), 'the picture is the story\'s; a translation only says what stands under it');
  assert.ok(spoken({ orte: [{ ort: 'rosenau', text: 'The market.' }] }).some(e => e.includes('"orte"') && e.includes('rosenau')), 'only places the story has');
  assert.ok(spoken({ orte: [{ ort: 'eichental' }] }).some(e => e.includes('"orte"')));
  assert.deepEqual(spoken({ orte: [{ ort: 'eichental', jahr: 1902, text: 'The mill.' }] }), [], 'the year tells apart the notes of a place the story names twice');
  assert.ok(spoken({ orte: [{ ort: 'eichental', jahr: 1950, text: 'The mill.' }] }).some(e => e.includes('"orte"') && e.includes('1950')), 'only a year the story has at that place');
  assert.ok(spoken({ orte: [{ ort: 'eichental', jahr: '1902', text: 'The mill.' }] }).some(e => e.includes('"orte"')));
  assert.ok(spoken({ art: 'leben' }).some(e => e.includes('"art"')), 'what is not words belongs to the story, not to a translation');
  assert.ok(spoken({}, {}, '<p><a href="G:gibt-es-nicht">x</a></p>').some(e => e.includes('texte/die-muehle.en.html') && e.includes('G:gibt-es-nicht')));
  assert.ok(spoken({}, {}, '<p><img src="bilder/fehlt.png"></p>').some(e => e.includes('bilder/fehlt.png')));
});

test('languages: a text in another language that no story names does not belong in the folder', () => {
  assert.ok(T.check(folder(good([STORY], { 'texte/die-muehle.en.html': ENGLISH_TEXT }))).errors.some(e => e.includes('texte/die-muehle.en.html')));
  assert.ok(spoken({}, {}, ENGLISH_TEXT, 'es').some(e => e.includes('texte/die-muehle.en.html')), 'the story has a Spanish version, not an English one');
});

test('only the known kinds of files, no symlinks, no text without a story', () => {
  for (const bad of ['notiz.txt', 'texte/die-muehle.md', 'bilder/logo.svg', 'bilder/unter/tief.jpg', 'meta.json']) {
    assert.ok(T.check(folder(good([STORY], { [bad]: 'x' }))).errors.some(e => e.includes(bad)), `${bad} should be refused`);
  }
  assert.ok(T.check(folder(good([STORY], { 'texte/verwaist.html': '<p>x</p>' }))).errors.some(e => e.includes('texte/verwaist.html')));
  const dir = folder(good());
  fs.symlinkSync('/etc/hostname', path.join(dir, 'bilder', 'link.jpg'));
  assert.ok(T.check(dir).errors.some(e => e.includes('symlink')));
});

test('import copies a checked folder into an empty one and refuses a broken one', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'geschichten-out-'));
  assert.equal(T.importAll(folder(good()), out), 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'geschichten.json'), 'utf8'))[0].schluessel, 'die-muehle');
  assert.ok(fs.existsSync(path.join(out, 'texte', 'die-muehle.html')));
  assert.ok(fs.existsSync(path.join(out, 'bilder', 'brief.png')));

  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'geschichten-out-'));
  assert.throws(() => T.importAll(folder(good([{ ...STORY, art: 'roman' }])), other), /art/);
  assert.deepEqual(fs.readdirSync(other), [], 'nothing is written when the check fails');
  assert.throws(() => T.importAll(folder(good()), out), /not empty/);
});

test('import checks what it copied, not what it was shown: a link in the folder ends the import with nothing written', () => {
  const dir = folder(good());
  fs.symlinkSync('/etc/hostname', path.join(dir, 'texte', 'die-muehle-2.html'));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'geschichten-out-'));
  assert.throws(() => T.importAll(dir, out), /symlink/);
  assert.deepEqual(fs.readdirSync(out), []);
});

test('the demo stories pass the check', () => {
  assert.deepEqual(T.check(path.join(__dirname, 'demo-geschichten')).errors, []);
});
