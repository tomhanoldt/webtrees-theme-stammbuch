'use strict';
/*
 * What an import changed. webtrees replaces the whole tree on every import and keeps no trace
 * of what was new, so `make tree-import` runs this first: it compares the GEDCOM that is in the
 * tree with the one coming in and notes, per person and family, whether it is new or which of
 * its facts were added or changed. The notes pile up in data/updates.json, newest first; the
 * People page shows them ("Neu"), the home page the latest from the member's own tree.
 *
 *   node updates.js add <old.ged> <new.ged> <updates.json> [ISO time]
 */
const fs = require('node:fs');

// not news: change dates, tasks (they have their own page), ids, and who belongs to a family
// (a new child or partner shows as a new or changed person)
const QUIET = new Set(['CHAN', '_TODO', '_UID', 'RIN', 'HUSB', 'WIFE', 'CHIL', 'FAMC', 'FAMS']);

/** The INDI and FAM records of a GEDCOM: xref => { type, facts: [{tag, text}], people } */
function records(gedcom) {
  const out = new Map();
  let record = null, fact = null;
  for (const line of gedcom.split(/\r?\n/)) {
    const head = /^0 @([^@]+)@ (\w+)/.exec(line);
    if (line.startsWith('0 ')) {
      record = head && (head[2] === 'INDI' || head[2] === 'FAM') ? { type: head[2], facts: [], people: head[2] === 'INDI' ? [head[1]] : [] } : null;
      if (record) out.set(head[1], record);
      fact = null;
    } else if (record && line.startsWith('1 ')) {
      const tag = line.split(' ')[1];
      const spouse = /^1 (?:HUSB|WIFE) @([^@]+)@/.exec(line);
      if (spouse) record.people.push(spouse[1]);
      fact = QUIET.has(tag) ? null : { tag, text: line };
      if (fact) record.facts.push(fact);
    } else if (fact && line !== '') {
      fact.text += '\n' + line;
    }
  }
  return out;
}

/** One note per person or family that is new or has facts it did not have before, people first. */
function diff(oldGedcom, newGedcom) {
  const before = records(oldGedcom);
  const notes = [];
  for (const [xref, now] of records(newGedcom)) {
    const was = before.get(xref);
    if (!was) { notes.push({ xref, type: now.type, kind: 'new', tags: [], people: now.people }); continue; }
    const had = new Set(was.facts.map(f => f.text));
    const tags = [...new Set(now.facts.filter(f => !had.has(f.text)).map(f => f.tag))].sort();
    if (tags.length) notes.push({ xref, type: now.type, kind: 'changed', tags, people: now.people });
  }
  return notes.sort((a, b) => (a.type === b.type ? 0 : a.type === 'INDI' ? -1 : 1));
}

/** The notes of this import in front of the earlier ones, each with the import's time. */
function merge(existing, notes, at, limit = 2000) {
  return [...notes.map(n => ({ at, ...n })), ...existing].slice(0, limit);
}

if (require.main === module) {
  const [cmd, oldFile, newFile, outFile, at = new Date().toISOString()] = process.argv.slice(2);
  if (cmd !== 'add' || !outFile) { console.error('usage: updates.js add <old.ged> <new.ged> <updates.json> [ISO time]'); process.exit(2); }
  const notes = diff(fs.readFileSync(oldFile, 'utf8'), fs.readFileSync(newFile, 'utf8'));
  const existing = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : [];
  if (notes.length) fs.writeFileSync(outFile, JSON.stringify(merge(existing, notes, at)) + '\n');
  console.log(`${notes.length} people and families new or changed.`);
}

module.exports = { records, diff, merge };
