// Generates the made-up family used for the screenshots in docs/screenshots/:
//   docker run --rm -v "$PWD/docs/screenshots:/s" node:22-alpine node /s/demo-family.js > demo.json
// The output has the shape of the Stammbaum page data (GraphExtractor plus anchor, urls, i18n, lang).
// A made-up family for screenshots: nothing here is real.
'use strict';
let seed = 7;
const r = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = a => a[Math.floor(r() * a.length)];
const M = ['Paul', 'Karl', 'Friedrich', 'Wilhelm', 'Heinrich', 'Otto', 'Ernst', 'Hans', 'Walter', 'Max', 'Felix', 'Johann', 'August', 'Fritz', 'Kurt', 'Georg'];
const F = ['Anna', 'Marie', 'Emma', 'Frieda', 'Martha', 'Elisabeth', 'Grete', 'Luise', 'Clara', 'Ida', 'Helene', 'Erna', 'Käthe', 'Johanna', 'Rosa', 'Lotte'];
const S = ['Becker', 'Vogel', 'Hartmann', 'Lindner', 'Brandt', 'Seidel', 'Krüger', 'Winter', 'Sommer', 'Lorenz', 'Kessler', 'Haas', 'Engel', 'Frank', 'Roth', 'Busch'];
const P = ['Eichental', 'Mühlbach', 'Rosenau', 'Birkenhain', 'Lindenberg', 'Weidenfeld', 'Steinbrück', 'Hollerbach'];
const JOBS = ['Farmer', 'Carpenter', 'Teacher', 'Weaver', 'Baker', 'Railway worker', 'Seamstress', 'Smith', 'Clerk', 'Nurse'];
const people = [], families = [], sources = { S1: 'Parish register Eichental', S2: 'Civil register Mühlbach', S3: 'Family letters' };
let n = 0, nf = 0;
function person(sex, surname, born, alive) {
  const id = `I${++n}`;
  const given = pick(sex === 'M' ? M : F);
  const life = 55 + Math.floor(r() * 35);
  const died = alive || born + life > 2024 ? null : born + life;
  const day = () => `${String(1 + Math.floor(r() * 12)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`;
  const ev = (y) => y == null ? null : { year: y, day: day(), text: String(y), place: pick(P) };
  const q = Math.floor(r() * 5) - 1;
  people.push({
    id, label: `${given} ${surname}`, given, surname, aka: [], sex, private: false, dead: died != null,
    birth: ev(born), death: ev(died), occupation: born < 1960 ? pick(JOBS) : '', notes: [], events: [], media: [],
    citations: q >= 0 ? [{ source: pick(['S1', 'S2', 'S3']), quay: q }] : [], famc: '', status: pick(['PROVEN', 'PROVEN', '', '', 'CHALLENGED']),
    fams: [], url: '#',
  });
  return id;
}
const get = id => people.find(p => p.id === id);
function marry(h, w, kids, year) {
  const id = `F${++nf}`;
  families.push({ id, husband: h, wife: w, children: kids, marriage: { year, day: '06-15', text: String(year), place: pick(P) }, events: [] });
  get(h).fams.push(id); get(w).fams.push(id);
  for (const k of kids) get(k).famc = id;
  return id;
}
// parents (and their siblings with families) of a person, `up` generations
function ancestors(child, up) {
  const c = get(child), y = c.birth.year - 25 - Math.floor(r() * 8);
  const father = person('M', c.surname, y), mother = person('F', pick(S), y + 2);
  const kids = [child];
  for (let i = 0, m = Math.floor(r() * 3); i < m; i++) {
    const s = person(r() < 0.5 ? 'M' : 'F', c.surname, c.birth.year + i * 2 - 2);
    kids.push(s);
    if (r() < 0.6) {
      const sp = person(get(s).sex === 'M' ? 'F' : 'M', pick(S), get(s).birth.year);
      const cs = [];
      for (let j = 0, k = 1 + Math.floor(r() * 2); j < k; j++) cs.push(person(r() < 0.5 ? 'M' : 'F', get(s).sex === 'M' ? c.surname : get(sp).surname, get(s).birth.year + 26 + j * 3, get(s).birth.year > 1950));
      get(s).sex === 'M' ? marry(s, sp, cs, get(s).birth.year + 24) : marry(sp, s, cs, get(s).birth.year + 24);
    }
  }
  marry(father, mother, kids, y + 24);
  if (up > 1) { ancestors(father, up - 1); if (r() < 0.85) ancestors(mother, up - 1); }
}
const emma = person('F', 'Becker', 1984, true);
ancestors(emma, 5);
const tom = person('M', 'Winter', 1982, true);
const k1 = person('F', 'Winter', 2012, true), k2 = person('M', 'Winter', 2015, true);
marry(tom, emma, [k1, k2], 2010);
console.log(JSON.stringify({ anchor: emma, people, families, sources, media: {}, urls: { anchor: '#__XREF__' }, i18n: {}, lang: 'en', pending: { xrefs: [], mine: [] } }));
