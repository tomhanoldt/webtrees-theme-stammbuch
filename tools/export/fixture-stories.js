'use strict';
// For `make export-test`: the demo stories (modules/geschichten/tests/demo-geschichten) with what
// an export has to leave out, written into the folder given (a copy, never the repository's own).
// The strangers are those of docs/screenshots/demo-gedcom.js: X1 and X2 are outside an export for
// someone of the family.
//   - a story about X1: it must not be in the export at all;
//   - a story of the family that names X2, in its head and in its text: the story stays, X2 does not;
//   - a word of the lexicon whose text names X1.
const fs = require('node:fs');
const path = require('node:path');

const dir = process.argv[2];
const file = name => path.join(dir, name);
const stories = JSON.parse(fs.readFileSync(file('geschichten.json'), 'utf8'));

const kept = stories.find(s => s.schluessel === 'ein-lehrerhaus');
kept.personen.push({ id: 'X2', rolle: 'genannt' });
fs.appendFileSync(file(kept.text), '\n<p>Die Nachbarin @X2@ sah vom Fenster aus zu.</p>\n');

stories.push({
  ...kept,
  schluessel: 'der-uhrmacher-von-fernstadt',
  titel: 'Der Uhrmacher von Fernstadt',
  untertitel: 'Eine Werkstatt in Anderland',
  personen: [{ id: 'X1', rolle: 'haupt' }],
  kanten: [],
  familien: [],
  verwandt: [],
  kurz: 'Konrad Fremd baut in Fernstadt Uhren.',
  text: 'texte/der-uhrmacher-von-fernstadt.html',
});
fs.writeFileSync(file('texte/der-uhrmacher-von-fernstadt.html'), '<p>@X1@ hatte seine Werkstatt am Markt von Fernstadt.</p>\n');
fs.writeFileSync(file('geschichten.json'), JSON.stringify(stories, null, 1));

const lexicon = JSON.parse(fs.readFileSync(file('lexikon.json'), 'utf8'));
lexicon[0].text += '<p>Auch @X1@ besaß einen.</p>';
fs.writeFileSync(file('lexikon.json'), JSON.stringify(lexicon, null, 1));
