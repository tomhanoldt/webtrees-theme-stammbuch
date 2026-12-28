/*
 * Checks the research tasks (_TODO) in a GEDCOM file before it is imported:
 * the format in docs/operations.md, "Aufgaben". Errors would show wrong or
 * not at all on the pages; warnings are allowed but worth a look.
 *
 *   node check.js <file.ged>      (make tasks-check GED=…, also run by make tree-import)
 *
 * Prints one line per problem and exits with 1 when there is an error.
 */
'use strict';

const T = require('../resources/js/tasks.js');

// level-2 tags a task may have: ours and webtrees', GEDCOM-L's, and those the family writes
const KNOWN = new Set(['_CAT', '_PRTY', '_FOR', 'DATE', 'NOTE', 'OBJE', '_COST', '_WT_USER', 'STAT', '_SENT', '_CDATE', 'DATA', '_FAIL', '_WAY', '_UPDT',
  'TYPE', 'DESC', '_RDATE', 'REPO', '_UID']);
const MONTH = '(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)';
const DATE = new RegExp(`^((ABT|BEF|AFT|EST|CAL) )?((\\d{1,2} )?${MONTH} )?\\d{3,4}$`);

// A letter longer than this (characters) without an empty line in it is one block: hard to read where it arrives.
const LETTER_BLOCK = 400;

const LINE = /^(\d+) (?:(@[^@]+@) )?(\S+)(?: (.*))?$/;

// the value of the line at `i` with its CONT (line break) and CONC (joined) lines
function value(lines, i, level) {
  let text = lines[i].value || '';
  for (let j = i + 1; j < lines.length && lines[j].level > level; j++) {
    if (lines[j].level !== level + 1) continue;
    if (lines[j].tag === 'CONT') text += '\n' + (lines[j].value || '');
    else if (lines[j].tag === 'CONC') text += lines[j].value || '';
  }
  return text.replace(/^@@/, '@');
}

function parse(text) {
  return String(text).replace(/^﻿/, '').split(/\r\n|\r|\n/).map((raw, i) => {
    const m = LINE.exec(raw.trim());
    return m ? { n: i + 1, level: Number(m[1]), xref: m[2] || '', tag: m[3], value: m[4] } : { n: i + 1, level: -1, tag: '' };
  });
}

/** The tasks of a GEDCOM file: record, line, title, the level-2 tags, and the note's text. */
function tasks(text) {
  const lines = parse(text);
  const notes = new Map();
  const persons = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].level === 0 && lines[i].tag === 'NOTE' && lines[i].xref) notes.set(lines[i].xref, value(lines, i, 0));
    if (lines[i].level === 0 && lines[i].tag === 'INDI' && lines[i].xref) persons.add(lines[i].xref.replace(/@/g, ''));
  }
  const out = [];
  let record = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.level === 0) { record = ['INDI', 'FAM'].includes(l.tag) ? l.xref.replace(/@/g, '') : null; continue; }
    if (!record || l.level !== 1 || l.tag !== '_TODO') continue;
    const task = { record, line: l.n, title: value(lines, i, 1).trim(), tags: [], note: '', noteRef: '', for: [], forBad: [], forMissing: [] };
    for (let j = i + 1; j < lines.length && lines[j].level > 1; j++) {
      if (lines[j].level !== 2) continue;
      const tag = lines[j].tag, v = value(lines, j, 2);
      task.tags.push(tag);
      if (tag === '_CAT') task.cat = v.trim();
      else if (tag === '_PRTY') task.priority = v.trim();
      else if (tag === 'STAT') task.stat = v.trim();
      else if (tag === 'DATE') task.date = v.trim();
      else if (tag === '_FOR') {
        const m = /^@([^@\s]+)@$/.exec(v.trim());
        if (!m) task.forBad.push(v.trim());
        else if (!persons.has(m[1])) task.forMissing.push(m[1]);
        else task.for.push(m[1]);
      }
      else if (tag === 'NOTE') {
        if (/^@[^@]+@$/.test(v.trim())) { task.noteRef = v.trim(); task.note = notes.get(v.trim()) ?? null; } else task.note = v;
      }
    }
    out.push(task);
  }
  return out;
}

/** Every problem: {record, line, level: 'error' | 'warning', message}. */
function check(text) {
  const problems = [];
  for (const t of tasks(text)) {
    const add = (level, message) => problems.push({ record: t.record, line: t.line, level, message });
    if (!t.title) add('error', 'no title');
    else if (t.title.length > 120) add('warning', `the title is long (${t.title.length} characters); one sentence is enough`);
    if (t.cat === undefined) add('error', 'no _CAT');
    else if (!T.KINDS.includes(t.cat)) add('error', `_CAT "${t.cat}" is not one of ${T.KINDS.join(', ')}`);
    if (t.priority !== undefined && !/^[0-8]$/.test(t.priority)) add('error', `_PRTY "${t.priority}" is not a number from 0 to 8`);
    if (t.stat !== undefined && !['open', 'completed'].includes(t.stat)) add('error', `STAT "${t.stat}" is not open or completed`);
    if (t.date !== undefined && !DATE.test(t.date)) add('warning', `DATE "${t.date}" is not a GEDCOM date`);
    for (const v of t.forBad) add('error', `_FOR "${v}" is not a person like @I12@`);
    for (const x of t.forMissing) add('error', `_FOR @${x}@ is no person in this file`);
    for (const tag of t.tags) {
      if (tag === '_RESULT') add('warning', 'unknown tag _RESULT (the result goes into DATA)');
      else if (!KNOWN.has(tag)) add('warning', `unknown tag ${tag}`);
    }
    if (!t.tags.includes('NOTE')) { add('error', 'no NOTE'); continue; }
    if (t.note === null) { add('error', `NOTE ${t.noteRef} does not exist`); continue; }
    const s = T.sections(t.note);
    if (!s.why) add('warning', 'no "Warum:" in the NOTE');
    s.ways.forEach((w, i) => {
      const which = i === 0 ? 'the first way' : `alternative ${i}${w.name ? ` (${w.name})` : ''}`;
      if (i > 0 && !w.name) add('error', `alternative ${i} has no name`);
      if (w.text && !w.to) add('error', `${which} has a letter (Text:) but no address (An:)`);
      if (w.text.length > LETTER_BLOCK && !/\n[ \t]*\n/.test(w.text)) {
        add('warning', `${which}: the letter is one block of ${w.text.length} characters; set it out in paragraphs (an empty line between them), with a list ("- ") where several things are named`);
      }
    });
  }
  return problems;
}

const format = p => `${p.record}, line ${p.line}: ${p.level}: ${p.message}`;

module.exports = { tasks, check, format };

if (require.main === module) {
  const file = process.argv[2];
  if (!file) { console.error('usage: node check.js <file.ged>'); process.exit(2); }
  const text = require('node:fs').readFileSync(file, 'utf8');
  const problems = check(text);
  for (const p of problems) console.log(format(p));
  const errors = problems.filter(p => p.level === 'error').length;
  console.log(`${tasks(text).length} tasks, ${errors} errors, ${problems.length - errors} warnings`);
  process.exit(errors ? 1 : 0);
}
