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

test('sections: a note written with the headings of another language pack', () => {
  const es = T.sections(['Por qué: Falta el bautismo.', 'Para: Archivo de Ejemplo', 'archivo@ejemplo.example', 'Asunto: Bautismo', 'Texto: Estimados señores:', '', 'Warum: no es un apartado.',
    'Adjuntar: Extracto', 'Después: Subir el escaneo.', 'Alternativa: Registro Civil', 'Para: Registro Civil de Ejemplo'].join('\n'));
  assert.equal(es.why, 'Falta el bautismo.');
  assert.equal(es.after, 'Subir el escaneo.');
  assert.deepEqual(es.ways.map(w => [w.name, w.to.split('\n')[0], w.subject]), [['', 'Archivo de Ejemplo', 'Bautismo'], ['Registro Civil', 'Registro Civil de Ejemplo', '']]);
  assert.equal(es.ways[0].text, 'Estimados señores:\n\nWarum: no es un apartado.', 'a line of the letter that begins like a heading of another language stays a line of the letter');
  assert.equal(es.ways[0].enclose, 'Extracto');
  const en = T.sections('Why: The baptism is missing.\nTo: Example Archive\nSubject: Baptism\nText: Dear Sir or Madam,\nEnclose: Extract\nAfterwards: Upload the scan.\nAlternative: Registry\nTo: Example Registry');
  assert.deepEqual([en.why, en.ways[0].to, en.ways[0].subject, en.ways[0].text, en.ways[0].enclose, en.after, en.ways[1].name], ['The baptism is missing.', 'Example Archive', 'Baptism', 'Dear Sir or Madam,', 'Extract', 'Upload the scan.', 'Registry']);
  // a German note stays German, whatever a line of its letter begins with
  const de = T.sections('Warum: fehlt\nAn: Archiv\nText: Guten Tag,\nPara: steht im Brief\nTo: auch');
  assert.equal(de.ways[0].text, 'Guten Tag,\nPara: steht im Brief\nTo: auch');
});

test('taskMail: what a reader of a static export writes about a task, so that its reader finds the task', () => {
  const task = { id: '0f3a9c', record: 'I4', title: 'Ask the great-aunt & her sister', people: ['I4', 'I9', 'I77'] };
  const names = id => ({ I4: 'Fritz Becker', I9: 'Max Becker' }[id] || '');
  const words = { subject: 'Task handed in: %s', opening: 'This is what came of it:', task: 'Task: %s', about: 'About: %s', reference: 'Reference: %s' };
  const url = T.taskMail(task, 'someone@example.org', names, words);
  assert.ok(url.startsWith('mailto:someone@example.org?subject='));
  const q = new URLSearchParams(url.split('?')[1]);
  assert.equal(q.get('subject'), 'Task handed in: Ask the great-aunt & her sister');
  assert.equal(q.get('body'), ['This is what came of it:', '', '', '—', 'Task: Ask the great-aunt & her sister', 'About: Fritz Becker, Max Becker', 'Reference: I4/0f3a9c'].join('\r\n'));
  // a task about nobody the reader may see says nothing about whom
  assert.ok(!new URLSearchParams(T.taskMail({ ...task, people: ['I77'] }, 'someone@example.org', names, words).split('?')[1]).get('body').includes('About'));
  // without an address there is nothing to open
  assert.equal(T.taskMail(task, '', names, words), '');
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

/* ---------- personal suggestions ---------- */

// The made-up family again, with more around it:
//   HG (a helper person, REFN HILFSPERSON) -> GM;  ME=PA -> KI;  TA's link to her parents is DISPROVEN;
//   NE: a niece (child of SI, ME's sister) - not in ME's lines
function bigFamily() {
  const p = (id, label, extra = {}) => ({ id, label, surname: label.split(' ').pop(), sex: 'U', private: false, famc: '', fams: [], aka: [], refn: [], status: '', ...extra });
  const people = [
    p('HG', 'Hilfs Berg', { refn: ['HILFSPERSON'] }), p('UV', 'Urs Alt', { sex: 'M' }), p('GV', 'Gustav Alt', { sex: 'M' }), p('GM', 'Gerda Berg', { sex: 'F' }),
    p('MV', 'Max Clausen', { sex: 'M' }), p('MM', 'Maria Dorn', { sex: 'F' }), p('VA', 'Vater Alt', { sex: 'M' }), p('MU', 'Mutter Clausen', { sex: 'F' }),
    p('ME', 'Ich Alt', { sex: 'M' }), p('SI', 'Schwester Alt', { sex: 'F' }), p('NE', 'Nichte Alt', { sex: 'F' }),
    p('TA', 'Tante Alt', { sex: 'F', status: 'DISPROVEN' }), p('ON', 'Onkel Clausen', { sex: 'M' }),
    p('PA', 'Partner Neu', { sex: 'F' }), p('KI', 'Kind Alt', { sex: 'M' }), p('XX', 'Fremd Zett'),
  ];
  const families = [
    { id: 'F0', husband: 'UV', wife: '', children: ['GV'] },
    { id: 'F9', husband: 'HG', wife: '', children: ['GM'] },
    { id: 'F1', husband: 'GV', wife: 'GM', children: ['VA', 'TA'] },
    { id: 'F2', husband: 'MV', wife: 'MM', children: ['MU', 'ON'] },
    { id: 'F3', husband: 'VA', wife: 'MU', children: ['ME', 'SI'] },
    { id: 'F4', husband: 'ME', wife: 'PA', children: ['KI'] },
    { id: 'F5', husband: '', wife: 'SI', children: ['NE'] },
  ];
  const byId = new Map(people.map(x => [x.id, x]));
  for (const f of families) {
    for (const s of [f.husband, f.wife]) if (s) byId.get(s).fams.push(f.id);
    for (const c of f.children) byId.get(c).famc = f.id;
  }
  return G.buildModel({ people, families });
}

test('lineOfMine: ancestors, siblings of ancestors and descendants, along FAMC only', () => {
  const m = bigFamily();
  const mine = T.linesOfMine(m, 'ME');
  for (const id of ['ME', 'VA', 'MU', 'GV', 'GM', 'UV', 'MV', 'MM', 'ON', 'KI']) assert.ok(mine.has(id), id);
  assert.ok(!mine.has('SI'), 'my own sister is no sibling of an ancestor');
  assert.ok(!mine.has('NE'), 'nor is her daughter');
  assert.ok(!mine.has('PA'), 'a partner is not a line');
  assert.ok(!mine.has('XX'));
  assert.ok(!mine.has('TA'), 'a disproven child link does not count');
  assert.ok(!mine.has('HG'), 'a helper person does not count');
  assert.equal(mine.size, 10);
  assert.equal(T.linesOfMine(m, '').size, 0);
});

test('since: the day a task came to stand as it does, as far as it is known', () => {
  // the day of the last action, where the task notes it
  assert.equal(T.since(task('a', { user: 'erika', updated: '19. Dezember 2026' })), '19. Dezember 2026');
  assert.equal(T.since(task('a', { user: 'erika', sent: '1. Dezember 2026', updated: '3. Dezember 2026' })), '3. Dezember 2026');
  // a task from before that was noted: what its state itself says
  assert.equal(T.since(task('a', { user: 'erika', sent: '1. Dezember 2026' })), '1. Dezember 2026');
  assert.equal(T.since(task('a', { stat: 'completed', data: 'ok', cdate: '5. Dezember 2026', sent: '1. Dezember 2026' })), '5. Dezember 2026');
  assert.equal(T.since(task('a', { user: 'erika' })), '', 'taken over on an unknown day');
  assert.equal(T.since(task('a')), '');
});

test('own: what a member has taken over and not finished, by where it stands: still to do, or sent and waiting', () => {
  const tasks = [
    task('a', { user: 'erika', priority: 6 }),
    task('b', { user: 'erika', priority: 1 }),
    task('c', { user: 'erika', sent: '1 DEC 2026', priority: 5 }),
    task('d', { user: 'erika', sent: '3 DEC 2026', priority: 2 }),
    task('e', { user: 'erika', stat: 'completed', data: 'ok' }),
    task('f', { user: 'erika', stat: 'completed', fail: 'no' }),
    task('g', { user: 'hans' }),
    task('h', { user: 'hans', sent: '1 DEC 2026' }),
    task('i'),
  ];
  const own = T.own(tasks, 'erika');
  assert.deepEqual(Object.keys(own), ['todo', 'waiting']);
  assert.deepEqual(own.todo.map(t => t.id), ['b', 'a'], 'the most important first');
  assert.deepEqual(own.waiting.map(t => t.id), ['d', 'c']);
  // someone who is not signed in, or a static export (where nobody is), has none
  assert.deepEqual(T.own(tasks, ''), { todo: [], waiting: [] });
  assert.deepEqual(T.own(tasks, 'nobody'), { todo: [], waiting: [] });
});

test('personal without what is taken: what is meant for me, filled up to three with free tasks', () => {
  const m = bigFamily();
  const tasks = [
    task('t1', { people: ['XX'], user: 'erika' }),
    task('t2', { people: ['XX'], user: 'erika', sent: '1 DEC 2026' }),
    task('t3', { people: ['XX'], user: 'erika' }),
    task('f1', { people: ['XX'], for: ['ME'], priority: 5 }),
    task('l1', { people: ['UV'], priority: 6 }),
    task('l2', { people: ['ON'], priority: 1 }),
    task('x1', { people: ['NE'] }),
  ];
  const mine = T.personal(tasks, { model: m, me: 'ME', user: 'erika', taken: false });
  assert.deepEqual(mine.map(s => [s.task.id, s.reason]), [['f1', 'for'], ['l2', 'line'], ['x1', 'free']], 'three taken ones do not use up the three places');
  // with them, as everywhere else: all of mine, and then nothing is added
  assert.deepEqual(T.personal(tasks, { model: m, me: 'ME', user: 'erika' }).map(s => s.task.id), ['t1', 't2', 't3', 'f1']);
});

test('personal: what I took over and what is meant for me; fewer than three are filled up with free tasks, the most important first', () => {
  const m = bigFamily();
  const tasks = [
    task('l1', { people: ['UV'], priority: 6 }),
    task('l2', { people: ['ON'], priority: 1 }),
    task('f1', { people: ['XX'], for: ['ME'], priority: 5 }),
    task('f2', { people: ['GV'], for: ['SI'] }),
    task('t1', { people: ['XX'], user: 'erika' }),
    task('t2', { people: ['XX'], user: 'erika', stat: 'completed', data: 'ok' }),
    task('x1', { people: ['NE'] }),
    task('d1', { people: ['KI'], stat: 'completed', data: 'ok' }),
    task('h1', { people: ['HG'] }),
  ];
  const mine = T.personal(tasks, { model: m, me: 'ME', user: 'erika' });
  assert.deepEqual(mine.map(s => s.task.id), ['t1', 'f1', 'l2'], 'two are mine, one free task fills up: the most important');
  assert.deepEqual(mine.map(s => s.reason), ['taken', 'for', 'line']);
  assert.equal(mine.find(s => s.task.id === 'l2').person, 'ON', 'the person the task is about, for "why for you"');
  // f2 is meant for SI only: not suggested to ME, although GV is ME's grandfather
  assert.ok(!mine.some(s => s.task.id === 'f2'));
  assert.deepEqual(T.personal(tasks, { model: m, me: 'ME', user: 'erika' }, 5).map(s => s.task.id), ['t1', 'f1', 'l2', 'h1', 'x1'],
    'of equal importance by title; nothing of mine among them here');
});

test('personal: what is mine is never cut, and then nothing is added', () => {
  const m = bigFamily();
  const tasks = [1, 2, 3, 4].map(i => task(`t${i}`, { people: ['XX'], user: 'erika' })).concat(task('frei', { people: ['KI'], priority: 0 }));
  assert.deepEqual(T.personal(tasks, { model: m, me: 'ME', user: 'erika' }).map(s => s.task.id), ['t1', 't2', 't3', 't4']);
});

test('personal: of free tasks of equal importance those of my lines come first', () => {
  const m = bigFamily();
  const tasks = [task('a', { title: 'A', people: ['XX'] }), task('b', { title: 'B', people: ['KI'] }), task('c', { title: 'C', people: ['XX'], priority: 1 }), task('d', { title: 'D', people: ['GV'] })];
  const mine = T.personal(tasks, { model: m, me: 'ME', user: 'erika' });
  assert.deepEqual(mine.map(s => s.task.id), ['c', 'b', 'd']);
  assert.deepEqual(mine.map(s => s.reason), ['free', 'line', 'line']);
});

test('concern: why one task concerns a member, or that it does not', () => {
  const m = bigFamily();
  const who = { lines: T.linesOfMine(m, 'ME'), me: 'ME', user: 'erika' };
  assert.deepEqual(T.concern(task('a', { people: ['XX'], user: 'erika' }), who), { reason: 'taken' });
  assert.deepEqual(T.concern(task('b', { people: ['XX'], for: ['ME'] }), who), { reason: 'for' });
  assert.deepEqual(T.concern(task('c', { people: ['XX', 'GV'] }), who), { reason: 'line', person: 'GV' });
  assert.equal(T.concern(task('d', { people: ['GV'], for: ['SI'] }), who), null, 'meant for someone else');
  assert.equal(T.concern(task('e', { people: ['XX'] }), who), null);
});

test('personal: two accounts, two different suggestions', () => {
  const m = bigFamily();
  const tasks = [task('a', { people: ['NE'] }), task('b', { people: ['KI'] }), task('c', { people: ['GV'], for: ['SI'] })];
  assert.deepEqual(T.personal(tasks, { model: m, me: 'ME', user: 'erika' }).map(s => s.task.id), ['b', 'a'], 'c is meant for SI');
  assert.deepEqual(T.personal(tasks, { model: m, me: 'SI', user: 'hans' }).map(s => s.task.id), ['c', 'a', 'b']);
});

test('personal: without a linked person what one has taken over, filled up with free tasks', () => {
  const m = bigFamily();
  const tasks = [task('a', { people: ['ME'] }), task('b', { people: ['XX'], user: 'erika' })];
  const mine = T.personal(tasks, { model: m, me: '', user: 'erika' });
  assert.deepEqual(mine.map(s => s.task.id), ['b', 'a']);
  assert.deepEqual(mine.map(s => s.reason), ['taken', 'free']);
});

test('byKind: tasks under what there is to do, in the fixed order of the kinds, the most important first', () => {
  const tasks = [task('a', { title: 'A', cat: 'photo' }), task('b', { title: 'B', cat: 'ask', priority: 6 }), task('c', { title: 'C', cat: 'ask', priority: 1 }),
    task('d', { title: 'D', cat: 'archive' }), task('e', { title: 'E', cat: 'unbekannt' })];
  assert.deepEqual(T.byKind(tasks).map(g => [g.kind, g.tasks.map(t => t.id)]), [['archive', ['d']], ['photo', ['a']], ['ask', ['c', 'b']], ['other', ['e']]]);
  assert.deepEqual(T.byKind([]), []);
});

test('what became of a finished task: the first line of the result, or of the reason', () => {
  assert.equal(T.outcome(task('d', { stat: 'completed', data: 'The register has her baptism in 1871.\nSecond line.' })), 'The register has her baptism in 1871.');
  assert.equal(T.outcome(task('x', { stat: 'completed', fail: '\n The archive has no such file. ' })), 'The archive has no such file.');
  assert.equal(T.outcome(task('d', { stat: 'completed' })), '');
  assert.equal(T.outcome(task('f', { data: 'a note before it is done' })), '', 'an open task has no outcome yet');
});

test('finished tasks: the newest first, those without a date last by title', () => {
  const g = T.groups([
    task('a', { stat: 'completed', title: 'Zeta', cjd: 100 }),
    task('b', { stat: 'completed', title: 'Alpha' }),
    task('c', { stat: 'completed', title: 'Beta', cjd: 300 }),
    task('d', { stat: 'completed', title: 'Gamma', fail: 'no', cjd: 200 }),
    task('e', { stat: 'completed', title: 'Aaron' }),
  ], 'erika');
  assert.deepEqual(g.finished.map(t => t.id), ['c', 'd', 'a', 'e', 'b']);
});

test('the numbers above the list: open, free, done', () => {
  const tasks = [task('f'), task('m', { user: 'erika' }), task('w', { user: 'hans', sent: '1 DEC 2026' }),
    task('d1', { stat: 'completed', data: 'ok' }), task('d2', { stat: 'completed' }), task('x', { stat: 'completed', fail: 'no' })];
  assert.deepEqual(T.tally(tasks), { open: 3, free: 1, done: 2 });
  assert.deepEqual(T.tally([]), { open: 0, free: 0, done: 0 });
});
