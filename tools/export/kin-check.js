'use strict';
// A check of `make export-test`: an export made with SCOPE=kin holds one branch of the family, the
// person's relatives. Who that is, is worked out here once more, from the family's whole GEDCOM and
// in another language than the export's own code (tools/export/Scope.php), and compared with the
// people the export's GEDCOM holds.
//
//   node kin-check.js <the whole family's GEDCOM> <the export's folder> <xref of the person>
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const [whole, folder, person] = process.argv.slice(2);

// who is a child and who a partner in which family, from each person's own record
function people(gedcom) {
  const all = new Map();
  let current = null, famc = null;
  for (const line of gedcom.split(/\r?\n/)) {
    const m = line.match(/^(\d+) (?:@([^@]+)@ )?(\S+)(?: (.*))?$/);
    if (!m) continue;
    const [, level, xref, tag, value = ''] = m;
    if (level === '0') {
      current = tag === 'INDI' ? { id: xref, childIn: [], partnerIn: [] } : null;
      if (current) all.set(xref, current);
      famc = null;
    } else if (current && level === '1') {
      famc = null;
      const family = (value.match(/^@([^@]+)@/) || [])[1];
      if (tag === 'FAMC' && family) { famc = family; current.childIn.push(family); }
      if (tag === 'FAMS' && family) current.partnerIn.push(family);
    } else if (current && famc && level === '2' && tag === 'STAT' && /^disproven$/i.test(value.trim())) {
      // a descent the research has disproven makes nobody a relative
      current.childIn = current.childIn.filter(f => f !== famc);
    }
  }
  return all;
}

function kin(all, from) {
  const parents = new Map(), children = new Map();
  for (const p of all.values()) {
    for (const f of p.partnerIn) parents.set(f, [...(parents.get(f) || []), p.id]);
    for (const f of p.childIn) children.set(f, [...(children.get(f) || []), p.id]);
  }
  const ancestors = new Set([from]);
  for (const todo = [from]; todo.length;) {
    for (const f of all.get(todo.pop()).childIn) for (const parent of parents.get(f) || []) if (!ancestors.has(parent)) { ancestors.add(parent); todo.push(parent); }
  }
  const blood = new Set(ancestors);
  for (const todo = [...ancestors]; todo.length;) {
    for (const f of all.get(todo.pop()).partnerIn) for (const child of children.get(f) || []) if (!blood.has(child)) { blood.add(child); todo.push(child); }
  }
  const beside = new Set();
  for (const id of blood) for (const f of all.get(id).partnerIn) for (const partner of parents.get(f)) if (!blood.has(partner)) beside.add(partner);
  return { blood, beside };
}

// everyone the person is connected to at all (what an export holds without SCOPE)
function connected(all, from) {
  const members = new Map();
  for (const p of all.values()) for (const f of [...p.childIn, ...p.partnerIn]) members.set(f, [...(members.get(f) || []), p.id]);
  const reached = new Set([from]);
  for (const todo = [from]; todo.length;) {
    const p = all.get(todo.pop());
    for (const f of [...p.childIn, ...p.partnerIn]) for (const other of members.get(f)) if (!reached.has(other)) { reached.add(other); todo.push(other); }
  }
  return reached;
}

const family = people(fs.readFileSync(whole, 'utf8'));
assert.ok(family.has(person), `${person} is in the family`);
const { blood, beside } = kin(family, person);
const expected = [...blood, ...beside].sort();
const exported = [...people(fs.readFileSync(path.join(folder, 'familie.ged'), 'utf8')).keys()].sort();
const everyone = connected(family, person);

// the test means something only if the branch is smaller than the family and has relatives by marriage
assert.ok(beside.size > 0, 'someone is in it by marriage');
assert.ok(expected.length < everyone.size, `the branch (${expected.length}) is smaller than everyone the person is connected to (${everyone.size})`);
assert.deepEqual(exported, expected, 'the export holds exactly the relatives');

// a page and a data file for each of them, and for nobody else
const pages = fs.readdirSync(path.join(folder, 'seiten')).filter(f => /^person-.*\.html$/.test(f)).map(f => f.slice(7, -5)).sort();
assert.deepEqual(pages.filter(id => !expected.includes(id)), [], 'no page of someone outside the branch');
// someone who is in it by marriage has no way out of it: their own parents' family is not there
const text = fs.readFileSync(path.join(folder, 'familie.ged'), 'utf8');
for (const id of beside) {
  for (const f of family.get(id).childIn) {
    const others = [...family.values()].filter(p => p.childIn.includes(f) || p.partnerIn.includes(f)).map(p => p.id);
    if (others.every(o => !blood.has(o))) assert.ok(!new RegExp(`^0 @${f}@ FAM`, 'm').test(text), `the family ${f} that ${id} was born in is not in the export`);
  }
}
console.log(`kin-check: ${expected.length} relatives of ${person} (${blood.size} by blood, ${beside.size} by marriage) of ${everyone.size} people they are connected to`);
