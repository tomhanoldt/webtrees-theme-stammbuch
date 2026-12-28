// The made-up family (demo-family.js) as a GEDCOM, to load into a test instance for the README's
// pictures of the other pages: node demo-family.js | node demo-gedcom.js > demo.ged
// Nothing here is real. A few people get research tasks, so the Aufgaben pages have something to show.
//
// `node demo-gedcom.js strangers` adds people that no family link connects to the family: three
// named Fremd (X1 to X3, family FX1), one of them alive, one with a task and a source of his own
// (SX1), and X4, who is in no family and has the name of someone in it. An export for someone of
// the family must not contain them anywhere (tools/export/, `make export-test`), so they are tied
// to I4 in every way that is not a family link: I4 names X1 as an associate and X1 names I4, and
// a task at I4 is meant for X1. That task is also taken by an account, which an export must not name.
//
// `node demo-gedcom.js pictures` adds media objects (M1 to M5; tools/export/fixture-pictures.php draws
// their files): a photograph and a document at I4, a facsimile under the citation of I4's birth and
// one at the source S1 (which I4 cites), and, with `strangers`, a photograph at X1.
'use strict';
const data = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const date = e => { const [m, d] = e.day.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${e.year}`; };
const out = ['0 HEAD', '1 SOUR demo', '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8'];
// `facsimile`: a media object under the citation (the picture of the entry that is cited)
const event = (tag, e, cite, facsimile) => {
  if (!e) return;
  out.push(`1 ${tag}`, `2 DATE ${date(e)}`, `2 PLAC ${e.place}, Musterland`);
  if (cite) out.push(`2 SOUR @${cite.source}@`, `3 QUAY ${cite.quay}`, ...(facsimile ? [`3 OBJE @${facsimile}@`] : []));
};
const TASKS = [
  ['Taufeintrag im Kirchenbuch Eichental anfragen', 'archive', 1, 'Warum: Die Taufe fehlt; sie würde die Eltern belegen.'],
  ['Grabstein auf dem Friedhof Rosenau fotografieren', 'photo', 3, 'Warum: Das Sterbedatum steht nur in einem Brief.'],
  ['Die Großtante nach dem Umzug nach Lindenberg fragen', 'ask', 2, 'Warum: Niemand weiß, in welchem Jahr die Familie umzog.'],
  ['Heiratsurkunde beim Standesamt Mühlbach bestellen', 'certificate', 1, 'Warum: Die Heirat ist nur überliefert.'],
];
const anchor = data.people.find(p => p.id === data.anchor);
const parents = data.families.find(f => f.id === anchor.famc);
const grand = data.families.find(f => f.id === data.people.find(p => p.id === parents.husband).famc);
const withTask = [parents.husband, parents.wife, grand.husband, grand.wife];
const strangers = process.argv.includes('strangers');
const pictures = process.argv.includes('pictures');
for (const p of data.people) {
  out.push(`0 @${p.id}@ INDI`, `1 NAME ${p.given} /${p.surname}/`, `1 SEX ${p.sex}`);
  const cite = p.citations[0];
  event('BIRT', p.birth, cite, pictures && p.id === 'I4' ? 'M2' : null);
  if (p.death) event('DEAT', p.death, cite);
  if (p.occupation) out.push(`1 OCCU ${p.occupation}`);
  const task = TASKS[withTask.indexOf(p.id)];
  if (task) out.push(`1 _TODO ${task[0]}`, `2 _CAT ${task[1]}`, `2 _PRTY ${task[2]}`, `2 STAT open`, `2 NOTE ${task[3]}`);
  if (pictures && p.id === 'I4') {
    out.push('1 OBJE @M1@', '1 OBJE @M4@', '1 SOUR @S1@', '2 PAGE Blatt 4');
  }
  if (strangers && p.id === 'I4') {
    out.push('1 ASSO @X1@', '2 RELA Pate', '1 NOTE @N3@', '1 SOUR @S90@',
      '1 _TODO Nach dem alten Fotoalbum fragen', '2 _CAT ask', '2 _PRTY 2', '2 STAT open', '2 _WT_USER demo', '2 _FOR @X1@', '2 NOTE Warum: Es soll Bilder der Hochzeit enthalten, sagt @X1@ (wie @I1@).');
  }
  if (p.famc) out.push(`1 FAMC @${p.famc}@`);
  for (const f of p.fams) out.push(`1 FAMS @${f}@`);
}
for (const f of data.families) {
  out.push(`0 @${f.id}@ FAM`);
  if (f.husband) out.push(`1 HUSB @${f.husband}@`);
  if (f.wife) out.push(`1 WIFE @${f.wife}@`);
  for (const c of f.children) out.push(`1 CHIL @${c}@`);
  if (f.marriage) out.push('1 MARR', `2 DATE ${date(f.marriage)}`, `2 PLAC ${f.marriage.place}, Musterland`);
  // (a note at the family of the export's person that names a stranger by his record: webtrees shows a
  // family's notes on the page of each partner)
  if (strangers && f.id === 'F3') out.push('1 NOTE @N4@');
}
if (strangers) {
  out.push('0 @X1@ INDI', '1 NAME Konrad /Fremd/', '1 SEX M', '1 BIRT', '2 DATE 4 MAR 1890', '2 PLAC Fernstadt, Anderland', '2 SOUR @SX1@', '3 QUAY 3',
    '1 BAPM', '2 DATE 16 MAR 1890', '2 PLAC Fernstadt, Anderland', '2 _ASSO @I4@', '3 RELA Pate',
    '1 DEAT', '2 DATE 9 NOV 1950', '2 PLAC Fernstadt, Anderland', '1 OCCU Uhrmacher',
    '1 _TODO Das Grab der Familie Fremd in Fernstadt suchen', '2 _CAT photo', '2 _PRTY 2', '2 STAT open', '2 NOTE Warum: Niemand weiß, wo es liegt.',
    ...(pictures ? ['1 OBJE @M3@'] : []), '1 FAMS @FX1@');
  out.push('0 @X2@ INDI', '1 NAME Hedwig /Fremd/', '1 SEX F', '1 BIRT', '2 DATE 17 JUL 1894', '2 PLAC Fernstadt, Anderland',
    '1 DEAT', '2 DATE 2 FEB 1961', '2 PLAC Fernstadt, Anderland', '1 FAMS @FX1@');
  out.push('0 @X3@ INDI', '1 NAME Egon /Fremd/', '1 SEX M', '1 BIRT', '2 DATE 23 MAY 1990', '2 PLAC Fernstadt, Anderland', '1 FAMC @FX1@');
  out.push('0 @FX1@ FAM', '1 HUSB @X1@', '1 WIFE @X2@', '1 CHIL @X3@', '1 MARR', '2 DATE 12 JUN 1919', '2 PLAC Fernstadt, Anderland');
  out.push('0 @X4@ INDI', '1 NAME Fritz /Becker/', '1 SEX M', '1 BIRT', '2 DATE 1 JAN 1801', '2 PLAC Fernstadt, Anderland');
  out.push('0 @SX1@ SOUR', '1 TITL Kirchenbuch Fernstadt');
}
for (const [id, title] of Object.entries(data.sources)) out.push(`0 @${id}@ SOUR`, `1 TITL ${title}`, ...(pictures && id === 'S1' ? ['1 OBJE @M5@'] : []));
if (pictures) {
  const media = (id, file, title) => out.push(`0 @${id}@ OBJE`, `1 FILE ${file}`, `2 FORM ${file.split('.').pop()}`, `2 TITL ${title}`);
  media('M1', 'fritz-im-garten.jpg', 'Fritz im Garten');
  media('M2', 'taufregister-blatt-4.png', 'Taufregister, Blatt 4');
  if (strangers) media('M3', 'konrad-in-der-werkstatt.jpg', 'Konrad in der Werkstatt');
  media('M4', 'zeugnis.pdf', 'Zeugnis');
  media('M5', 'das-register.png', 'Das Register');
}
// two shared notes with a REFN, as the research repo writes its chains of evidence: the demo book
// and the demo stories name them (K23, METHODIK), and the pages turn the names into links
out.push('0 @N1@ NOTE Kette K23: Die Heirat in Mühlbach steht im Register; den Brief dazu gibt es noch.', '1 REFN K23');
out.push('0 @N2@ NOTE Methodik: Was belegt ist, was erschlossen und was nur erzählt wird.', '1 REFN METHODIK');
// (with the strangers: a note and a source of the family whose text names one of them by his id, as research notes do)
if (strangers) {
  out.push('0 @N3@ NOTE Kandidat für den Paten war lange @X1@; siehe @I4@.');
  out.push('0 @N4@ NOTE Trauzeuge war nach dem Eintrag @X1@.');
  out.push('0 @S90@ SOUR', '1 TITL Notizen zur Patenschaft', '1 TEXT Geprüft wurde auch @X1@.');
}
out.push('0 TRLR');
console.log(out.join('\n'));
