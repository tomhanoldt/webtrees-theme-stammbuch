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
const there = file => fs.existsSync(path.join(ROOT, file));
const files = (dir = '') => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap(e => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
// what is written for people to read or for scripts to load, as text
const texts = () => files().filter(f => /\.(html|js|json|ged|css|txt|svg)$/.test(f));
const pages = () => files('seiten').filter(f => f.endsWith('.html'));
// what was made from the family's data (the styles and scripts of the app are the same for every family)
const made = () => texts().filter(f => !f.startsWith('assets/'));
// the data a page of the app carries: <script id="…" type="application/json">
const data = (html, id) => JSON.parse(html.match(new RegExp(`<script id="${id}" type="application/json">([\\s\\S]*?)</script>`))[1]);
// the data a file hands to a page: StammbuchData.give("name", {…});
const given = file => {
  const m = read(file).match(/^StammbuchData\.give\(("[^"]+"), ([\s\S]*)\);\n$/);
  assert.ok(m, `${file} hands its data over`);
  return { name: JSON.parse(m[1]), value: JSON.parse(m[2]) };
};
// an id as a word of its own: X1, not AX1 or X12
const word = id => new RegExp(`(?<![A-Za-z0-9_])${id}(?![A-Za-z0-9_])`);
const tree = () => data(read('seiten/stammbaum.html'), 'lupe-data');

// What a later step of the build brings (docs/specs/static-export-plan.md): until then a page may name it.
const LATER = [];

// How large a WebP picture is, from its first bytes (the simple, the lossless and the extended kind).
const size = file => {
  const b = fs.readFileSync(path.join(ROOT, file));
  assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWEBP', `${file} is a WebP picture`);
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8L') { const n = b.readUInt32LE(21); return [(n & 0x3fff) + 1, ((n >> 14) & 0x3fff) + 1]; }
  return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
};

test('one opens index.html, and it leads to the Start page', () => {
  assert.match(read('index.html'), /<meta http-equiv="refresh" content="0; url=seiten\/index\.html">/);
  assert.match(read('index.html'), /<a href="seiten\/index\.html">Familie Muster<\/a>/);
  assert.match(read('seiten/index.html'), /<title>[^<]+<\/title>/);
});

test('every page ends with what this is: for whom, when, the GEDCOM, where the app and the method come from', () => {
  for (const page of pages()) {
    const foot = read(page).match(/<footer[^>]*wt-footers[^>]*>([\s\S]*?)<\/footer>/);
    assert.ok(foot, `${page} has a foot`);
    assert.match(foot[1], /Ein statischer Export des Stammbaums für Fritz Becker, erstellt am \d+\. \S+ \d{4}\. Er öffnet sich ohne Server und ohne Konto\. Erzeugt mit Stand abc1234 der App\./, page);
    assert.match(foot[1], /<a href="\.\.\/familie\.ged" download="">/, page);
    assert.match(foot[1], /<a href="mailto:kontakt@example\.org\?subject=Familie%20Muster">Weitere Informationen<\/a>/, `${page}: whom to write to`);
    assert.match(foot[1], /https:\/\/github\.com\/[^"]+\/webtrees-theme-stammbuch"/, page);
    assert.match(foot[1], /https:\/\/github\.com\/[^"]+\/stammbuch-research-framework"/, page);
    assert.doesNotMatch(foot[1], /webtrees\.net|wt-footer-/, `${page}: none of webtrees' own foot lines`);
  }
});

test('a page does not offer what a folder cannot do: taking a task, suggesting a change; it says how to hand a task in', () => {
  assert.match(read('seiten/index.html'), /Aufgaben, bei denen du helfen könntest<\/h3>/);
  assert.doesNotMatch(read('seiten/index.html'), /<p class="fz-promise">[^<]*Administrator/);
  assert.match(read('seiten/aufgaben.html'), /<p class="au-intro">[^<]*öffne sie und gib sie per E-Mail ab\.<\/p>/);
  // the address whoever made the export gave, for a task's page to write to
  for (const page of pages().filter(f => /aufgabe/.test(f))) assert.equal(data(read(page), 'au-data').contact, 'kontakt@example.org', page);
});

test('the pages of the app are there, and each says that it is one of an export', () => {
  for (const page of ['index', 'stammbaum', 'personen', 'geschichten', 'lexikon', 'aufgaben']) {
    assert.ok(there(`seiten/${page}.html`), page);
  }
  for (const page of pages()) {
    assert.match(read(page), /<html[^>]* data-export=""/, page);
  }
});

test('the pages are read as a member of the family: someone alive is shown in full', () => {
  const ida = tree().people.find(p => p.id === 'I1');
  assert.equal(ida.private, false, 'a guest would get a protected person');
  assert.equal(ida.birth.year, 1984);
});

test('who is in: everyone the person can reach over family links, and nobody else', () => {
  const people = tree().people.map(p => p.id);
  assert.equal(people.length, 141, 'the family of docs/screenshots/demo-family.js');
  assert.deepEqual(people.filter(id => id.startsWith('X')), []);
});

test('nobody outside has a record anywhere: no id, no place, no occupation, no source, no page', () => {
  for (const file of made()) {
    const text = read(file);
    for (const id of ['X1', 'X2', 'X3', 'X4', 'FX1', 'SX1']) {
      assert.doesNotMatch(text, word(id), `${file} names ${id}`);
    }
    for (const said of ['Fernstadt', 'Anderland', 'Uhrmacher', 'uhrmacher-von-fernstadt', 'Egon']) {
      assert.ok(!text.includes(said), `${file} says "${said}"`);
    }
  }
  assert.deepEqual(files().filter(f => /uhrmacher|X\d/.test(f)), [], 'nor in the name of a file');
});

test('where a text names someone outside by their record, their name stands there: as words, never as a link', () => {
  // the two whom texts of the family name (a story, a word of the lexicon, a task, a note, a source), and nobody else of theirs
  let named = 0;
  for (const file of made()) {
    const text = read(file);
    for (const m of text.matchAll(/(\S+) Fremd/g)) {
      assert.ok(['Konrad', 'Hedwig'].includes(m[1]), `${file} says "${m[0]}"`);
      named++;
    }
    assert.doesNotMatch(text, /<a\b[^>]*>[^<]*Fremd/, `${file} links a name of someone outside`);
  }
  assert.ok(named > 0);
  const task = data(read('seiten/aufgaben.html'), 'au-data').tasks.find(t => t.title === 'Nach dem alten Fotoalbum fragen');
  assert.equal(task.note, 'Warum: Es soll Bilder der Hochzeit enthalten, sagt Konrad Fremd (wie @I1@).');
});

// (every page of an export is made in one process, and webtrees keeps the notes, the sources and the media of
// the first person it is asked for: without tools/export/Fresh.php every person's page showed those)
test('webtrees\' own page of a person shows that person\'s notes and sources, and nobody else\'s', () => {
  const section = (id, name) => (read(`seiten/person-${id}.html`).match(new RegExp(`<section id="section-${name}"[\\s\\S]*?</section>`)) || [''])[0];
  // Fritz (I4) has a note of his own and one of his family, each naming a stranger by his record: both stand
  // on his page, with the name as words
  const notes = section('I4', 'notes');
  assert.match(notes, /Kandidat für den Paten war lange Konrad Fremd/, 'the note at the person');
  assert.match(notes, /Trauzeuge war nach dem Eintrag Konrad Fremd\./, 'the note at his family');
  assert.doesNotMatch(read('seiten/person-I4.html'), /@X1@/);
  // someone without notes has no such section, and nobody has Fritz's
  const people = pages().filter(p => /person-I\d+\.html$/.test(p)).map(p => p.match(/person-(I\d+)\.html$/)[1]);
  const others = people.filter(id => id !== 'I4' && section(id, 'notes').includes('Kandidat für den Paten'));
  assert.deepEqual(others, [], 'the note of one person on the page of another');
  assert.ok(people.some(id => section(id, 'notes') === ''), 'someone without notes has no notes section');
  // the media: Fritz has a picture, and whoever has none has no such section (webtrees keeps the first
  // person's media in the cache of the request, under a key that does not name the person)
  assert.match(section('I4', 'media'), /bilder\/M1-/, 'the picture of the person');
  assert.ok(people.some(id => section(id, 'media') === ''), 'someone without media has no media section');
  // the sources: more than one kind of section among the pages (each has their own)
  const kinds = new Set(people.map(id => section(id, 'sources_tab').replace(/I\d+/g, '')));
  assert.ok(kinds.size > 3, `the sources sections of ${people.length} people are of ${kinds.size} kinds`);
});

test('someone with the name of a person outside is still who they were', () => {
  const fritz = tree().people.filter(p => p.label === 'Fritz Becker');
  assert.deepEqual(fritz.map(p => p.id), ['I4', 'I15'], 'the two of the family, not X4');
});

test('a story of the family that names someone outside stays, without them', () => {
  const stories = data(read('seiten/geschichten.html'), 'gs-data').stories;
  const kept = stories.find(s => s.schluessel === 'ein-lehrerhaus');
  assert.ok(kept, 'the story is there');
  assert.deepEqual(kept.personen.map(p => p.id).filter(id => id.startsWith('X')), []);
  assert.equal(stories.some(s => s.schluessel === 'der-uhrmacher-von-fernstadt'), false, 'a story about someone outside is not');
  // where its text named them, their name stands, on its page and in the sheet beside the tree
  assert.match(read('seiten/geschichte-ein-lehrerhaus.html'), /Die Nachbarin Hedwig Fremd sah/);
  assert.match(JSON.stringify(given('daten/geschichte-ein-lehrerhaus.js').value), /Die Nachbarin Hedwig Fremd sah/);
  assert.match(read('seiten/lexikon.html'), /Auch Konrad Fremd besaß einen/);
});

test('every story has a page, in each language it has, and its text for the tree', () => {
  const stories = data(read('seiten/geschichten.html'), 'gs-data').stories;
  assert.equal(stories.length, 9);
  let versions = 0;
  for (const s of stories) {
    assert.ok(there(`seiten/geschichte-${s.schluessel}.html`), s.schluessel);
    for (const language of s.sprachen.length > 1 ? s.sprachen : []) {
      versions++;
      assert.ok(there(`seiten/geschichte-${s.schluessel}.${language}.html`), `${s.schluessel} in ${language}`);
    }
  }
  for (const s of tree().stories) {
    assert.equal(given(`daten/geschichte-${s.schluessel}.js`).name, `geschichte-${s.schluessel}`);
  }
  assert.equal(files('seiten').filter(f => /geschichte-/.test(f)).length, stories.length + versions, 'and no page of a story that is not in the export');
});

test('every task has a page', () => {
  const tasks = data(read('seiten/aufgaben.html'), 'au-data').tasks;
  assert.equal(tasks.length, 5);
  for (const t of tasks) {
    assert.ok(there(`seiten/aufgabe-${t.record}-${t.id}.html`), t.title);
  }
  assert.equal(files('seiten').filter(f => /aufgabe-/.test(f)).length, tasks.length);
});

test('what the tree fetched about a person is a file per person, and the names for the search are one', () => {
  const people = tree().people;
  for (const p of people) {
    const file = given(`daten/person-${p.id}.js`);
    assert.equal(file.name, `person-${p.id}`);
    assert.equal(file.value.person.id, p.id);
  }
  assert.equal(files('daten').filter(f => /person-/.test(f)).length, people.length);
  const names = given('daten/namen.js').value;
  assert.equal(names.length, people.length);
  assert.ok(names.every(n => /^stammbaum\.html\?person=I\d+$/.test(n.url)), 'each opens on the tree');
});

test('every person has a page of their own: webtrees\' page of them, without tasks and without what edits', () => {
  const people = tree().people;
  for (const p of people) assert.ok(there(`seiten/person-${p.id}.html`), p.id);
  assert.equal(files('seiten').filter(f => /person-/.test(f)).length, people.length);
  const page = read('seiten/person-I4.html');
  assert.match(page, /<h1[^>]*>[\s\S]*?Fritz[\s\S]*?Becker/);
  assert.match(page, /href="person-I5\.html"/, 'a relative leads to their page');
  assert.doesNotMatch(page, /_TODO|Forschungsaufgabe|Fotoalbum/, 'the tasks have their own page');
  assert.doesNotMatch(page, /wt-page-menu|wt-shares-modal|edit-fact|add-fact|Diese Familie ansehen/);
  assert.match(page, /<img[^>]* src="\.\.\/bilder\/M1-[0-9a-f]{8}[^"]*\.webp"/, 'their picture is the reduced one');
  // "Details ansehen" on the tree leads here
  assert.equal(given('daten/person-I4.js').value.person.url, 'person-I4.html');
  // the section "Belege": drawn from the file the tree loads too, by the script the tree uses too
  assert.match(page, /<div class="belege" id="belege"/);
  assert.equal(data(page, 'belege-data').details, '../daten/person-I4.js');
  for (const asset of ['js/belege.js', 'js/person-evidence.js', 'js/graph.js', 'css/belege.css']) assert.ok(there(`assets/stammbaum/${asset}`), asset);
  assert.ok(Object.keys(data(page, 'belege-data').i18n).length < 40, 'only the texts its scripts show');
  // someone a note names leads to their own page
  assert.deepEqual(given('daten/person-I4.js').value.names, { I4: { label: 'Fritz Becker', url: 'person-I4.html' } });
});

test('the GEDCOM: exactly the people of the export, what they name, and nothing that leads out of it', () => {
  const lines = read('familie.ged').split('\n');
  assert.equal(lines[0], '0 HEAD');
  assert.deepEqual(lines.slice(1, 3), ['1 SOUR Stammbuch', '2 VERS abc1234'], 'the head names the commit of the app that made it');
  assert.match(lines.find(l => l.startsWith('1 DATE ')), /^1 DATE \d{1,2} [A-Z]{3} \d{4}$/);
  assert.equal(lines.at(-2), '0 TRLR');
  const records = new Map(lines.filter(l => /^0 @/.test(l)).map(l => l.match(/^0 @([^@]+)@ (\S+)/).slice(1)));
  const of = type => [...records].filter(([, t]) => t === type).map(([id]) => id);
  assert.deepEqual(of('INDI').sort(), tree().people.map(p => p.id).sort());
  assert.deepEqual(of('FAM').sort(), tree().families.map(f => f.id).sort());
  assert.deepEqual(of('OBJE').sort(), ['M1', 'M2', 'M4', 'M5'], 'the media objects the family names, not the stranger\'s');
  assert.ok(of('SOUR').includes('S1') && !of('SOUR').includes('SX1'));
  for (const l of lines) {
    const pointer = l.match(/^\d+ \S+ @([^@\s]+)@\s*$/);
    if (pointer && !l.startsWith('0 ')) assert.ok(records.has(pointer[1]), `${l} leads to a record of the file`);
    assert.ok(l.length <= 255, 'no line longer than GEDCOM allows');
  }
  const text = lines.join('\n');
  assert.doesNotMatch(text, /_WT_USER|_FOR @X1@|ASSO @X1@/);
  assert.match(text, /0 @N3@ NOTE Kandidat für den Paten war lange Konrad Fremd; siehe @I4@\./, 'a note that named someone outside by his record names him in words');
  assert.match(text, /1 TEXT Geprüft wurde auch Konrad Fremd\./, 'and so does a source');
  assert.match(text, /0 @M1@ OBJE\n1 FILE bilder\/M1-[0-9a-f]{8}\.webp\n2 FORM webp\n2 TITL Fritz im Garten/, 'a picture is named as the export holds it');
  assert.match(text, /1 FILE bilder\/M4-[0-9a-f]{8}\.pdf\n2 FORM pdf/);
  for (const file of [...text.matchAll(/\n1 FILE (bilder\/\S+)/g)].map(m => m[1])) assert.ok(there(file), file);
});

test('nothing names the instance any more', () => {
  for (const file of texts()) {
    const text = read(file);
    assert.ok(!text.includes('stammbuch-export.invalid'), `${file}: the address the instance was asked under`);
    assert.doesNotMatch(text, /localhost:\d|127\.0\.0\.1/, `${file}: the address of an instance`);
    assert.ok(!text.includes('index.php?route'), `${file}: a route of webtrees`);
  }
});

test('every page, script, style and data file a page names is in the folder', () => {
  for (const page of pages()) {
    const html = read(page);
    for (const m of html.matchAll(/<(?:a|link|script|img|source|iframe)\b[^>]*?\s(?:href|src)="([^"]*)"/g)) {
      const address = m[1].replace(/&amp;/g, '&');
      if (address === '' || address.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(address) || LATER.some(l => l.test(address))) continue;
      const file = path.normalize(path.join('seiten', decodeURIComponent(address.split(/[?#]/)[0])));
      assert.ok(!file.startsWith('..') && there(file), `${page} names ${address}`);
    }
  }
});

test('a map without a connection: every page that can draw a map has the outline map right after webtrees\' script, and its data is in the folder', () => {
  const world = given('daten/outline.js');
  assert.equal(world.name, 'outline');
  assert.match(world.value.source, /Natural Earth.*Public domain/);
  assert.ok(world.value.land.features.length > 170 && world.value.rivers.features.length >= 10);
  assert.ok(there('assets/stammbuch/js/outline.js'));
  for (const page of pages()) {
    const html = read(page);
    if (!html.includes('js/webtrees.min.js')) continue;
    assert.match(html, /<script src="\.\.\/assets\/webtrees\/js\/webtrees\.min\.js"><\/script>\s*<script src="\.\.\/assets\/stammbuch\/js\/outline\.js" data-outline="\.\.\/daten\/outline\.js"><\/script>/, page);
  }
  assert.ok(read('seiten/geschichten.html').includes('assets/stammbuch/js/outline.js'), 'the page of the stories, with its map');
});

test('the pictures: each reduced, a facsimile wider than a photograph, a small one for lists, a document as it is', () => {
  const media = given('daten/person-I4.js').value.media;
  const [photo] = media.M1.files, [facsimile] = media.M2.files, [document] = media.M4.files, [atSource] = media.M5.files;
  assert.match(photo.full, /^\.\.\/bilder\/M1-[0-9a-f]{8}\.webp$/);
  assert.equal(photo.original, photo.full, 'what the viewer saves is the reduced picture: the original stays with the instance');
  assert.match(photo.thumb, /^\.\.\/bilder\/M1-[0-9a-f]{8}\.klein\.webp$/);
  const at = address => path.join('seiten', address);
  assert.deepEqual(size(at(photo.full)), [1024, 683], 'a photograph: 1024 wide');
  assert.deepEqual(size(at(photo.thumb)), [480, 320], 'its small version fits 480');
  assert.deepEqual(size(at(facsimile.full)), [1600, 1067], 'under a citation: 1600 wide');
  assert.deepEqual(size(at(atSource.full)), [1600, 2400], 'at a source: 1600 wide');
  assert.match(document.full, /^\.\.\/bilder\/M4-[0-9a-f]{8}\.pdf$/);
  assert.match(read(at(document.full)), /^%PDF-1\.4/);
  assert.equal(document.thumb, '');
  for (const file of files('bilder')) {
    assert.ok(!fs.readFileSync(path.join(ROOT, file)).includes('KAMERAVERMERK'), `${file} carries what the camera noted`);
  }
});

test('the pictures: one of a story, and none of someone outside', () => {
  assert.deepEqual(size('bilder/geschichten/brief-1926.webp').map(n => n > 0), [true, true]);
  assert.match(read('seiten/geschichte-der-brief-aus-der-backstube.html'), /src="\.\.\/bilder\/geschichten\/brief-1926\.webp"/);
  assert.deepEqual(files('bilder').filter(f => /M3/.test(f)), []);
  for (const file of made()) assert.ok(!read(file).includes('Konrad in der'), file);
  // every picture in the folder is one a page or its data names
  const named = new Set(made().flatMap(f => [...read(f).matchAll(/\.\.\/(bilder\/[^"'\\ )]+)/g)].map(m => decodeURIComponent(m[1]))));
  assert.deepEqual(files('bilder').filter(f => !named.has(f)), []);
});

test('nothing writes: no form that posts, no token for one, no page for uploads', () => {
  for (const page of pages()) {
    const html = read(page);
    assert.doesNotMatch(html, /<form\b[^>]*\b(?:method|action)=/i, `${page}: a form that sends`);
    assert.doesNotMatch(html, /name="_?csrf"/i, `${page}: a token`);
    assert.doesNotMatch(html, /"csrf":"[^"]/, `${page}: a token in its data`);
  }
  assert.equal(data(read('seiten/aufgaben.html'), 'au-data').canAct, false);
  assert.equal(there('seiten/dokumente.html'), false);
  assert.doesNotMatch(read('seiten/aufgaben.html'), /dk-data|au-tab-docs/, 'no tab for uploads');
});

test('nothing about accounts: no menu of one, no contact, a task that is taken does not say by whom', () => {
  const tasks = data(read('seiten/aufgaben.html'), 'au-data');
  const taken = tasks.tasks.find(t => t.title === 'Nach dem alten Fotoalbum fragen');
  assert.equal(taken.user, '*');
  assert.deepEqual(taken.for, [], 'it was meant for someone outside');
  assert.deepEqual(tasks.users, []);
  assert.equal(tasks.me, '');
  for (const file of made()) {
    const text = read(file);
    for (const said of ['Demo Verwalter', 'demo@example.org', '"demo"', '_WT_USER', ': demo', 'wt-user-menu', 'my-account', 'logout']) {
      assert.ok(!text.includes(said), `${file} says ${said}`);
    }
  }
});

test('the tree as it is accepted: nothing that waits to be checked', () => {
  for (const file of made()) {
    assert.doesNotMatch(read(file), /WARTETNOCH|WARTENDEAUFGABE/, file);
  }
  assert.deepEqual(tree().pending, { xrefs: [], mine: [] });
});
