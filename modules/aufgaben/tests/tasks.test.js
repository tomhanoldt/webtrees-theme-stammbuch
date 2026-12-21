'use strict';
// The research tasks' logic: reading the note, status, groups, filters, letters
// and e-mails. Made-up family and made-up archives only.
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../resources/js/tasks.js');
const G = require('../../stammbaum/resources/js/graph.js');

const NOTE = [
  'Warum: Die Taufe von Anna Beispiel fehlt; sie würde die Eltern belegen.',
  'An: Kirchenbuchamt Musterstadt',
  'Musterweg 1',
  '12345 Musterstadt',
  'post@kirchenbuch.example',
  'Betreff: Taufe Anna Beispiel, um 1890',
  'Text: Sehr geehrte Damen und Herren,',
  '',
  'ich suche den Taufeintrag von Anna Beispiel.',
  '',
  'Mit freundlichen Grüßen',
  'Beilegen: Stammbaum-Auszug',
  'Danach: Scan hochladen, Taufdatum eintragen.',
  'Alternativ: Standesamt',
  'An: Standesamt Musterstadt',
  'standesamt@musterstadt.example',
  'Betreff: Geburtseintrag Anna Beispiel',
  'Text: Guten Tag,',
  'bitte um eine Abschrift.',
  'Alternativ: Nachfahren fragen',
  'An: Tante Erna (Telefon im Familienchat)',
  'Text: Frag nach dem Familienstammbuch.',
].join('\n');

test('sections: the note in its parts, the letter keeps its line breaks', () => {
  const s = T.sections(NOTE);
  assert.equal(s.why, 'Die Taufe von Anna Beispiel fehlt; sie würde die Eltern belegen.');
  assert.equal(s.ways.length, 3);
  const [main, alt1, alt2] = s.ways;
  assert.equal(main.name, '');
  assert.equal(main.to, 'Kirchenbuchamt Musterstadt\nMusterweg 1\n12345 Musterstadt\npost@kirchenbuch.example');
  assert.equal(main.subject, 'Taufe Anna Beispiel, um 1890');
  assert.equal(main.text, 'Sehr geehrte Damen und Herren,\n\nich suche den Taufeintrag von Anna Beispiel.\n\nMit freundlichen Grüßen');
  assert.equal(main.enclose, 'Stammbaum-Auszug');
  assert.equal(s.after, 'Scan hochladen, Taufdatum eintragen.');
  assert.equal(alt1.name, 'Standesamt');
  assert.equal(alt1.subject, 'Geburtseintrag Anna Beispiel');
  assert.equal(alt2.name, 'Nachfahren fragen');
  assert.equal(alt2.subject, '');
  assert.equal(alt2.text, 'Frag nach dem Familienstammbuch.');
});

test('sections: text before any heading, a note without headings, an empty note', () => {
  assert.equal(T.sections('Einfach machen.').intro, 'Einfach machen.');
  assert.deepEqual(T.sections('').ways, [{ name: '', intro: '', to: '', subject: '', text: '', enclose: '' }]);
  // a heading only counts at the start of a line
  assert.equal(T.sections('Text: Bitte schreiben Sie An: uns').ways[0].text, 'Bitte schreiben Sie An: uns');
});

test('sections: an introduction stays when the task has alternatives', () => {
  const s = T.sections([
    'Kurz vorweg: das Archiv antwortet langsam.',
    'Warum: Die Akte nennt den Vater.',
    'An: Archiv Musterstadt',
    'Text: Guten Tag',
    'Alternativ: Pfarramt',
    'Nur wenn das Archiv nicht antwortet.',
    'An: Pfarramt Musterdorf',
    'Danach: Scan hochladen.',
  ].join('\n'));
  assert.equal(s.intro, 'Kurz vorweg: das Archiv antwortet langsam.');
  assert.equal(s.why, 'Die Akte nennt den Vater.');
  assert.equal(s.ways[1].name, 'Pfarramt');
  assert.equal(s.ways[1].intro, 'Nur wenn das Archiv nicht antwortet.', 'text under "Alternativ:" belongs to that way');
  assert.equal(s.ways[1].to, 'Pfarramt Musterdorf');
  assert.equal(s.after, 'Scan hochladen.');
});

test('refs: "@I12@" in a text becomes a reference to that person, the rest stays text', () => {
  assert.deepEqual(T.refs('Vater von Emmi (@I299@), siehe @I8@.'), [
    { text: 'Vater von Emmi (' }, { xref: 'I299' }, { text: '), siehe ' }, { xref: 'I8' }, { text: '.' },
  ]);
  assert.deepEqual(T.refs('kein Verweis, nur post@archiv.example'), [{ text: 'kein Verweis, nur post@archiv.example' }]);
  assert.deepEqual(T.refs(''), []);
  assert.deepEqual(T.refs('@F3@ und @S2@'), [{ xref: 'F3' }, { text: ' und ' }, { xref: 'S2' }]);
});

test('address and e-mail: the e-mail found, the postal address without it', () => {
  const [main, alt1, alt2] = T.sections(NOTE).ways;
  assert.equal(T.emailOf(main.to), 'post@kirchenbuch.example');
  assert.equal(T.emailOf(alt2.to), '');
  assert.deepEqual(T.addressLines(main.to), ['Kirchenbuchamt Musterstadt', 'Musterweg 1', '12345 Musterstadt']);
  assert.deepEqual(T.addressLines(alt1.to), ['Standesamt Musterstadt']);
  assert.deepEqual(T.addressLines('E-Mail: a@b.example\nArchiv X'), ['Archiv X']);
});

test('mailto: address, subject and text encoded, line breaks as CRLF; none without an address', () => {
  const [main, , alt2] = T.sections(NOTE).ways;
  const url = T.mailto(main);
  assert.ok(url.startsWith('mailto:post@kirchenbuch.example?subject='));
  const q = new URLSearchParams(url.split('?')[1]);
  assert.equal(q.get('subject'), 'Taufe Anna Beispiel, um 1890');
  assert.equal(q.get('body'), main.text.replace(/\n/g, '\r\n'));
  assert.ok(!url.includes(' '), 'spaces encoded');
  assert.equal(T.mailto(alt2), '');
});

test('letter: sender from the account, recipient, subject and text; the clipboard text', () => {
  const [main] = T.sections(NOTE).ways;
  const l = T.letter(main, { name: 'Erika Muster', email: 'erika@example.org' });
  assert.deepEqual(l.sender, ['Erika Muster', 'erika@example.org']);
  assert.deepEqual(l.recipient, ['Kirchenbuchamt Musterstadt', 'Musterweg 1', '12345 Musterstadt']);
  assert.equal(l.subject, main.subject);
  assert.equal(l.text, main.text);
  assert.equal(T.plainLetter(main, 'Subject'), `Subject: ${main.subject}\n\n${main.text}`);
  assert.equal(T.plainLetter({ subject: '', text: 'Nur Text' }, 'Subject'), 'Nur Text');
  assert.deepEqual(T.letter(main, { name: '', email: '' }).sender, []);
});

const task = (id, extra = {}) => ({ id, record: 'I1', kind: 'INDI', people: ['I1'], title: `Aufgabe ${id}`, cat: 'archive', due: null, priority: null, user: '', stat: 'open', sent: '', cdate: '', data: '', fail: '', cost: '', way: null, note: '', media: [], pending: false, ...extra });

test('status: from webtrees and GEDCOM-L tags', () => {
  assert.equal(T.status(task('a')), 'free');
  assert.equal(T.status(task('a', { stat: '' })), 'free', 'no STAT: open');
  assert.equal(T.status(task('a', { user: 'erika' })), 'taken');
  assert.equal(T.status(task('a', { user: 'erika', sent: '20 DEC 2026' })), 'waiting');
  assert.equal(T.status(task('a', { stat: 'completed', data: 'Gefunden' })), 'done');
  assert.equal(T.status(task('a', { stat: 'completed', fail: 'Bestand verbrannt' })), 'failed');
  assert.equal(T.status(task('a', { stat: 'completed' })), 'done');
});

test('importance: GEDCOM-L priority 0 to 8 in three steps', () => {
  assert.equal(T.importance(task('a', { priority: 0 })), 'high');
  assert.equal(T.importance(task('a', { priority: 2 })), 'high');
  assert.equal(T.importance(task('a', { priority: 3 })), 'medium');
  assert.equal(T.importance(task('a', { priority: 5 })), 'medium');
  assert.equal(T.importance(task('a', { priority: 8 })), 'low');
  assert.equal(T.importance(task('a')), 'medium', 'none given: medium');
});

test('groups: mine, free, with others, waiting, finished; important first, then the deadline', () => {
  const tasks = [
    task('f1', { priority: 6 }),
    task('f2', { priority: 1, due: { jd: 200, text: '1 JAN 2027' } }),
    task('f3', { priority: 1, due: { jd: 100, text: '1 DEC 2026' } }),
    task('m1', { user: 'erika' }),
    task('o1', { user: 'hans' }),
    task('w1', { user: 'erika', sent: '1 DEC 2026' }),
    task('w2', { user: 'hans', sent: '1 DEC 2026' }),
    task('d1', { stat: 'completed', data: 'ok', user: 'hans' }),
    task('x1', { stat: 'completed', fail: 'geht nicht' }),
  ];
  const g = T.groups(tasks, 'erika');
  assert.deepEqual(Object.keys(g), ['mine', 'free', 'others', 'waiting', 'finished']);
  assert.deepEqual(g.mine.map(t => t.id), ['m1']);
  assert.deepEqual(g.free.map(t => t.id), ['f3', 'f2', 'f1']);
  assert.deepEqual(g.others.map(t => t.id), ['o1']);
  assert.deepEqual(g.waiting.map(t => t.id), ['w1', 'w2'], 'mine and others while they wait');
  assert.deepEqual(g.finished.map(t => t.id).sort(), ['d1', 'x1']);
});

// The made-up family: me (ME) with four grandparents, an aunt and a cousin.
function family() {
  const p = (id, label, extra = {}) => ({ id, label, surname: label.split(' ').pop(), sex: 'U', private: false, famc: '', fams: [], aka: [], ...extra });
  const people = [
    p('UV', 'Urs Alt'), p('GV', 'Gustav Alt'), p('GM', 'Gerda Berg'), p('MV', 'Max Clausen'), p('MM', 'Maria Dorn'),
    p('VA', 'Vater Alt'), p('MU', 'Mutter Clausen'), p('ME', 'Ich Alt'), p('TA', 'Tante Alt'), p('CO', 'Cousin Alt'),
    p('XX', 'Fremd Zett'),
  ];
  const families = [
    { id: 'F0', husband: 'UV', wife: '', children: ['GV'] },
    { id: 'F1', husband: 'GV', wife: 'GM', children: ['VA', 'TA'] },
    { id: 'F2', husband: 'MV', wife: 'MM', children: ['MU'] },
    { id: 'F3', husband: 'VA', wife: 'MU', children: ['ME'] },
    { id: 'F4', husband: '', wife: 'TA', children: ['CO'] },
  ];
  const byId = new Map(people.map(x => [x.id, x]));
  for (const f of families) {
    for (const s of [f.husband, f.wife]) if (s) byId.get(s).fams.push(f.id);
    for (const c of f.children) byId.get(c).famc = f.id;
  }
  return G.buildModel({ people, families });
}

test('lines: a person belongs to the line of one of my four grandparents', () => {
  const m = family();
  const lines = T.lines(m, 'ME');
  assert.deepEqual(lines.map(l => l.id), ['GV', 'GM', 'MV', 'MM']);
  assert.deepEqual(lines.map(l => l.name), ['Alt', 'Berg', 'Clausen', 'Dorn']);
  assert.deepEqual(T.lineOf(m, lines, 'UV'), ['GV'], 'an ancestor of a grandparent');
  assert.deepEqual(T.lineOf(m, lines, 'GV'), ['GV']);
  assert.deepEqual(T.lineOf(m, lines, 'CO'), ['GV', 'GM'], 'a cousin: both grandparents of that side');
  assert.deepEqual(T.lineOf(m, lines, 'VA'), ['GV', 'GM']);
  assert.deepEqual(T.lineOf(m, lines, 'ME'), ['GV', 'GM', 'MV', 'MM']);
  assert.deepEqual(T.lineOf(m, lines, 'XX'), []);
  assert.deepEqual(T.lines(m, ''), [], 'no own person: no lines');
});

test('lines: two grandparents with the same surname are told apart by their first name', () => {
  const m = family();
  m.people.get('MM').surname = 'Alt'; m.people.get('MM').label = 'Maria Alt';
  assert.deepEqual(T.lines(m, 'ME').map(l => l.name), ['Gustav Alt', 'Berg', 'Clausen', 'Maria Alt']);
});

test('filter: kind, importance, line and typed words over title, people and note', () => {
  const m = family();
  const lines = T.lines(m, 'ME');
  const names = id => m.people.get(id)?.label || '';
  const tasks = [
    task('a', { title: 'Taufe suchen', cat: 'archive', people: ['UV'], priority: 1 }),
    task('b', { title: 'Grab fotografieren', cat: 'photo', people: ['MM'], note: 'Friedhof Musterdorf' }),
    task('c', { title: 'Oma fragen', cat: 'ask', people: ['XX'] }),
  ];
  const ids = f => tasks.filter(t => T.matches(t, f, { model: m, lines, names })).map(t => t.id);
  assert.deepEqual(ids({}), ['a', 'b', 'c']);
  assert.deepEqual(ids({ kinds: new Set(['photo', 'ask']) }), ['b', 'c']);
  assert.deepEqual(ids({ important: true }), ['a']);
  assert.deepEqual(ids({ lines: new Set(['GV']) }), ['a']);
  assert.deepEqual(ids({ lines: new Set(['MM', 'GV']) }), ['a', 'b']);
  assert.deepEqual(ids({ text: 'friedhof' }), ['b'], 'the note counts');
  assert.deepEqual(ids({ text: 'urs taufe' }), ['a'], 'the person counts, every word must fit');
  assert.deepEqual(ids({ text: 'grab', kinds: new Set(['archive']) }), []);
});

test('kinds: the fixed values, unknown ones as "other"', () => {
  assert.deepEqual(T.KINDS, ['archive', 'certificate', 'photo', 'ask', 'visit', 'read']);
  assert.equal(T.kindOf(task('a', { cat: 'photo' })), 'photo');
  assert.equal(T.kindOf(task('a', { cat: 'Something else' })), 'other');
  assert.equal(T.kindOf(task('a', { cat: '' })), 'other');
});
