'use strict';
// Synthetic family data for the tests. No real people in here on purpose:
// the repository must never carry the family's personal data.

const person = (id, given, surname, extra = {}) => ({
  id, label: `${given} ${surname}`.trim(), given, surname, aka: [], sex: 'U',
  private: false, dead: true, birth: null, death: null, occupation: '',
  notes: [], citations: [], famc: '', status: '', fams: [], url: `/p/${id}`,
  ...extra,
});

const family = (id, husband, wife, children = []) => ({
  id, husband, wife, children, marriage: null,
});

// Wire famc/fams on the people from the families, so fixtures stay short.
function raw(people, families, anchor) {
  const byId = new Map(people.map(p => [p.id, p]));
  for (const f of families) {
    for (const s of [f.husband, f.wife]) {
      if (s && byId.has(s) && !byId.get(s).fams.includes(f.id)) byId.get(s).fams.push(f.id);
    }
    for (const c of f.children) if (byId.has(c) && !byId.get(c).famc) byId.get(c).famc = f.id;
  }
  return { anchor, people, families, sources: {}, urls: { anchor: '/lupe/__XREF__' } };
}

// Small tree:
//   GV=GM (grandparents, father's side)   MV=MM (mother's side)
//         |                                     |
//        VA=MU  (parents)  -> ME (anchor), SI (sibling)
//   ME=PA (partner) -> KI (child);  PA's parents: PV=PM
function smallTree() {
  const people = [
    person('GV', 'Gustav', 'Alt', { sex: 'M' }),
    person('GM', 'Gerda', 'Alt', { sex: 'F', citations: [{ source: 'S1', quay: 3 }] }),
    person('MV', 'Max', 'Bauer', { sex: 'M' }),
    person('MM', 'Maria', 'Bauer', { sex: 'F' }),
    person('VA', 'Vater', 'Alt', { sex: 'M', status: 'CHALLENGED', citations: [{ source: 'S1', quay: 3 }] }),
    person('MU', 'Mutter', 'Bauer', { sex: 'F', status: 'PROVEN', citations: [{ source: 'S2', quay: 2 }] }),
    person('ME', 'Ich', 'Alt', { sex: 'M', status: 'PROVEN', dead: false, private: true }),
    person('SI', 'Schwester', 'Alt', { sex: 'F', status: 'PROVEN' }),
    person('PA', 'Partner', 'Neu', { sex: 'F', status: '' }),
    person('PV', 'Paul', 'Neu', { sex: 'M' }),
    person('PM', 'Paula', 'Neu', { sex: 'F' }),
    person('KI', 'Kind', 'Alt', { sex: 'M', status: 'PROVEN', dead: false }),
    person('XX', 'Fremder', 'Allein', { sex: 'M' }),
  ];
  const families = [
    family('F1', 'GV', 'GM', ['VA']),
    family('F2', 'MV', 'MM', ['MU']),
    family('F3', 'VA', 'MU', ['ME', 'SI']),
    family('F4', 'ME', 'PA', ['KI']),
    family('F5', 'PV', 'PM', ['PA']),
  ];
  return raw(people, families, 'ME');
}

// Seeded generator so a layout regression is reproducible.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A messy but plausible tree: a pedigree `depth` generations up from the
// focal person, with siblings, who marry in outsiders and have children.
function randomTree(seed, depth) {
  const r = rng(seed);
  const people = [];
  const families = [];
  let n = 0;
  const mk = (sex, surname) => {
    const id = `P${++n}`;
    people.push(person(id, `G${n}`, surname, { sex }));
    return id;
  };
  const surnames = ['Alt', 'Bauer', 'Neu', 'Klein', 'Gross', 'Weiss', 'Roth'];
  const pick = () => surnames[Math.floor(r() * surnames.length)];

  function couple(focal, d) {
    const h = mk('M', people.find(p => p.id === focal)?.surname ?? pick());
    const w = mk('F', pick());
    const kids = [focal];
    const sibs = Math.floor(r() * 3);
    for (let i = 0; i < sibs; i++) {
      const s = mk(r() < 0.5 ? 'M' : 'F', people.find(p => p.id === h).surname);
      kids.push(s);
      if (r() < 0.7) {
        const sp = mk(r() < 0.5 ? 'M' : 'F', pick());
        const kk = [];
        for (let j = 0, m = Math.floor(r() * 3); j < m; j++) kk.push(mk('U', people.find(p => p.id === s).surname));
        const sx = people.find(p => p.id === s).sex;
        families.push(family(`F${families.length + 1}`, sx === 'M' ? s : sp, sx === 'M' ? sp : s, kk));
      }
    }
    families.push(family(`F${families.length + 1}`, h, w, kids));
    if (d > 0) {
      if (r() < 0.9) couple(h, d - 1);
      if (r() < 0.9) couple(w, d - 1);
    }
  }
  const focal = mk('M', 'Alt');
  couple(focal, depth - 1);
  return raw(people, families, focal);
}

// A perfect pedigree: every ancestor has both parents, nobody has siblings.
function perfectPedigree(depth) {
  const people = [];
  const families = [];
  let n = 0;
  const mk = sex => { const id = `A${++n}`; people.push(person(id, `A${n}`, 'X', { sex })); return id; };
  const root = mk('M');
  (function up(child, d) {
    if (d === 0) return;
    const h = mk('M'), w = mk('F');
    families.push(family(`F${families.length + 1}`, h, w, [child]));
    up(h, d - 1);
    up(w, d - 1);
  })(root, depth);
  return raw(people, families, root);
}

// A busy family around the anchor K: both parents come from big families
// whose siblings have spouses and children (cousins), K has two partners and
// the second one brings her own parents and siblings. This is what pushed the
// anchor's parents far away in the old layout.
function busyFamily() {
  const people = [];
  const families = [];
  const mk = (id, sex, surname) => { people.push(person(id, id, surname, { sex })); return id; };
  const fam = (h, w, kids) => families.push(family(`F${families.length + 1}`, h, w, kids));
  // a sibling with partner and `n` children
  const branch = (id, sex, surname, n) => {
    mk(id, sex, surname);
    const sp = mk(`${id}p`, sex === 'M' ? 'F' : 'M', 'Other');
    const kids = [];
    for (let i = 0; i < n; i++) kids.push(mk(`${id}k${i}`, i % 2 ? 'F' : 'M', surname));
    fam(sex === 'M' ? id : sp, sex === 'M' ? sp : id, kids);
    return id;
  };

  // grandparents and the parents' siblings
  mk('JP', 'M', 'Gr'); mk('JM', 'F', 'Ro');
  mk('BP', 'M', 'Wa'); mk('BM', 'F', 'Ta');
  mk('J', 'M', 'Gr'); mk('B', 'F', 'Wa');
  const unclesJ = ['U1', 'U2', 'U3', 'U4'].map(id => branch(id, 'M', 'Gr', 3));
  const auntsB = ['A1', 'A2', 'A3', 'A4', 'A5'].map(id => branch(id, 'F', 'Wa', 2));
  fam('JP', 'JM', [...unclesJ.slice(0, 2), 'J', ...unclesJ.slice(2)]);
  fam('BP', 'BM', [...auntsB.slice(0, 3), 'B', ...auntsB.slice(3)]);
  // the grandmother on the mother's side has a big family too
  mk('TP', 'M', 'Ta'); mk('TM', 'F', 'Xy');
  const tager = ['T1', 'T2', 'T3'].map(id => branch(id, 'M', 'Ta', 3));
  fam('TP', 'TM', ['BM', ...tager]);

  // the anchor, its siblings and its two partners
  mk('K', 'M', 'Gr');
  const sibs = ['S1', 'S2'].map(id => branch(id, 'F', 'Gr', 2));
  fam('J', 'B', ['S1', 'K', 'S2']);
  mk('O', 'F', 'Oj'); mk('KA', 'F', 'Gr');
  fam('K', 'O', ['KA']);
  mk('R', 'F', 'Gu'); mk('T', 'M', 'Gu'); mk('X', 'F', 'Gu');
  fam('K', 'R', ['T', 'X']);
  mk('RP', 'M', 'Gu'); mk('RM', 'F', 'Sc');
  const inlaws = ['R1', 'R2', 'R3'].map(id => branch(id, 'M', 'Gu', 2));
  fam('RP', 'RM', ['R', ...inlaws]);
  return raw(people, families, 'K');
}

// Big families on the inner side: the father's mother and the mother's
// father each have many siblings, and the father has a second partner with a
// child. Laid out naively, all of them end up between the anchor's parents.
function innerSiblings() {
  const people = [];
  const families = [];
  const mk = (id, sex) => { people.push(person(id, id, 'X', { sex })); return id; };
  const fam = (h, w, kids) => families.push(family(`F${families.length + 1}`, h, w, kids));
  ['A', 'V', 'M', 'GV', 'GM', 'HV', 'HM', 'GMP', 'GMM', 'HVP', 'HVM', 'O', 'HS'].forEach(id => mk(id, 'U'));
  const sibs = (prefix, n) => Array.from({ length: n }, (_, i) => mk(`${prefix}${i}`, 'U'));
  fam('V', 'M', ['A']);
  fam('GV', 'GM', ['V']);
  fam('HV', 'HM', ['M']);
  fam('GMP', 'GMM', ['GM', ...sibs('GMs', 5)]);
  fam('HVP', 'HVM', [...sibs('HVs', 5), 'HV']);
  fam('V', 'O', ['HS']);
  return raw(people, families, 'A');
}

module.exports = { person, family, raw, smallTree, randomTree, perfectPedigree, busyFamily, innerSiblings };
