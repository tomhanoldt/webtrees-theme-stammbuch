'use strict';
// The check the research repo runs on its GEDCOM before an import (make tasks-check).
// Made-up data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../tools/check.js');

const GOOD = `0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Anna /Beispiel/
1 _TODO Taufeintrag im Kirchenbuch Musterstadt anfragen
2 _CAT archive
2 _PRTY 1
2 DATE 31 JAN 2027
2 NOTE Warum: Die Taufe fehlt.
3 CONT An: Kirchenbuchamt Musterstadt
3 CONT post@kirchenbuch.example
3 CONT Betreff: Taufe
3 CONT Text: Guten Tag,
3 CONT
3 CONT bitte um eine Kopie.
3 CONT Alternativ: Standesamt
3 CONT An: Standesamt Musterstadt
3 CONT Text: Guten Tag, bitte um eine Abschr
3 CONC ift.
1 BIRT
2 DATE 1890
0 @F1@ FAM
1 HUSB @I1@
1 _TODO Grab fotografieren
2 _CAT photo
2 NOTE @N1@
0 @N1@ NOTE Warum: Das Grab nennt die Daten.
1 CONT Danach: Foto hochladen.
0 TRLR
`;

test('tasks: read from people and families, with CONT, CONC and note records', () => {
  const tasks = C.tasks(GOOD);
  assert.equal(tasks.length, 2);
  assert.deepEqual(tasks.map(t => t.record), ['I1', 'F1']);
  assert.equal(tasks[0].title, 'Taufeintrag im Kirchenbuch Musterstadt anfragen');
  assert.equal(tasks[0].cat, 'archive');
  assert.equal(tasks[0].priority, '1');
  assert.ok(tasks[0].note.includes('Text: Guten Tag, bitte um eine Abschrift.'), 'CONC joins');
  assert.equal(tasks[1].note, 'Warum: Das Grab nennt die Daten.\nDanach: Foto hochladen.');
  assert.equal(tasks[0].line, 5, 'the line of "1 _TODO" for messages');
});

test('a good file: no problems', () => {
  assert.deepEqual(C.check(GOOD), []);
});

const one = lines => `0 @I9@ INDI\n1 NAME X /Y/\n${lines}\n0 TRLR\n`;
const problems = lines => C.check(one(lines)).map(p => p.message);

test('errors: what the pages could not show right', () => {
  assert.deepEqual(problems('1 _TODO\n2 _CAT archive\n2 NOTE Warum: x'), ['no title']);
  assert.deepEqual(problems('1 _TODO Titel\n2 _CAT archiv\n2 NOTE Warum: x'), ['_CAT "archiv" is not one of archive, certificate, photo, ask, visit, read']);
  assert.deepEqual(problems('1 _TODO Titel\n2 NOTE Warum: x'), ['no _CAT']);
  assert.deepEqual(problems('1 _TODO Titel\n2 _CAT photo\n2 _PRTY 9\n2 NOTE Warum: x'), ['_PRTY "9" is not a number from 0 to 8']);
  assert.deepEqual(problems('1 _TODO Titel\n2 _CAT photo'), ['no NOTE']);
  assert.deepEqual(problems('1 _TODO Titel\n2 _CAT photo\n2 NOTE @N9@'), ['NOTE @N9@ does not exist']);
  assert.deepEqual(problems('1 _TODO Titel\n2 _CAT photo\n2 STAT done\n2 NOTE Warum: x'), ['STAT "done" is not open or completed']);
  assert.deepEqual(problems('1 _TODO Titel\n2 _CAT archive\n2 NOTE Warum: x\n3 CONT Text: Guten Tag'), ['the first way has a letter (Text:) but no address (An:)']);
  assert.deepEqual(problems('1 _TODO Titel\n2 _CAT archive\n2 NOTE Warum: x\n3 CONT Alternativ: Amt\n3 CONT Text: Hallo'), ['alternative 1 (Amt) has a letter (Text:) but no address (An:)']);
  assert.deepEqual(problems('1 _TODO Titel\n2 _CAT archive\n2 NOTE Warum: x\n3 CONT Alternativ:\n3 CONT An: Amt'), ['alternative 1 has no name']);
});

test('warnings: allowed, but worth a look', () => {
  const w = lines => C.check(one(lines)).filter(p => p.level === 'warning').map(p => p.message);
  assert.deepEqual(w('1 _TODO Titel\n2 _CAT photo\n2 NOTE Foto machen.'), ['no "Warum:" in the NOTE']);
  assert.deepEqual(w('1 _TODO Titel\n2 _CAT photo\n2 _XYZ 1\n2 NOTE Warum: x'), ['unknown tag _XYZ']);
  assert.deepEqual(w('1 _TODO Titel\n2 _CAT photo\n2 _RESULT ok\n2 NOTE Warum: x'), ['unknown tag _RESULT (the result goes into DATA)']);
  assert.deepEqual(w('1 _TODO Titel\n2 _CAT photo\n2 DATE morgen\n2 NOTE Warum: x'), ['DATE "morgen" is not a GEDCOM date']);
  assert.deepEqual(w(`1 _TODO ${'x'.repeat(130)}\n2 _CAT photo\n2 NOTE Warum: x`), ['the title is long (130 characters); one sentence is enough']);
});

test('a letter that is one long block is worth a look: it is read in a mail program as it is written', () => {
  const w = text => C.check(one(`1 _TODO Titel\n2 _CAT archive\n2 NOTE Warum: x\n3 CONT An: Archiv\n3 CONT Text: ${text}`)).filter(p => p.level === 'warning').map(p => p.message);
  const long = 'Sehr geehrte Damen und Herren, ' + 'ich suche einen Eintrag und bitte um einen Scan. '.repeat(9);
  assert.deepEqual(w(long), [`the first way: the letter is one block of ${long.trim().length} characters; set it out in paragraphs (an empty line between them), with a list ("- ") where several things are named`]);
  // set out in paragraphs, or short: fine
  assert.deepEqual(w(long.replace('Herren, ', 'Herren,\n3 CONT\n3 CONT ')), []);
  assert.deepEqual(w('Guten Tag, bitte um eine Kopie.'), []);
});

test('every problem names record, line and level', () => {
  const [p] = C.check(one('1 _TODO Titel\n2 _CAT archiv\n2 NOTE Warum: x'));
  assert.deepEqual({ record: p.record, line: p.line, level: p.level }, { record: 'I9', line: 3, level: 'error' });
  assert.equal(C.format(p), 'I9, line 3: error: _CAT "archiv" is not one of archive, certificate, photo, ask, visit, read');
});

test('_FOR: the people a task is meant for, each one an existing person', () => {
  const ok = `0 @I1@ INDI\n1 NAME A /B/\n0 @I2@ INDI\n1 NAME C /D/\n1 _TODO Titel\n2 _CAT ask\n2 _FOR @I1@\n2 _FOR @I2@\n2 NOTE Warum: x\n0 TRLR\n`;
  assert.deepEqual(C.check(ok), []);
  assert.deepEqual(C.tasks(ok)[0].for, ['I1', 'I2']);
  assert.deepEqual(problems('1 _TODO Titel\n2 _CAT ask\n2 _FOR Erika\n2 NOTE Warum: x'), ['_FOR "Erika" is not a person like @I12@']);
  assert.deepEqual(problems('1 _TODO Titel\n2 _CAT ask\n2 _FOR @I77@\n2 NOTE Warum: x'), ['_FOR @I77@ is no person in this file']);
});

test('tasks the family has worked on stay fine', () => {
  assert.deepEqual(problems('1 _TODO Titel\n2 _CAT photo\n2 NOTE Warum: x\n2 _WT_USER erika\n2 STAT completed\n2 _SENT 1 DEC 2026\n2 _UPDT 21 DEC 2026\n2 _CDATE 21 DEC 2026\n2 DATA Gefunden.\n3 CONT Mehr.\n2 _WAY 1\n2 _FAIL\n2 OBJE @M1@\n2 _COST 10 EUR'), []);
});
