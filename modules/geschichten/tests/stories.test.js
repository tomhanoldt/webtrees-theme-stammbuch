'use strict';
// The stories index without a DOM: filters, order, the choices offered, the time line. Made-up data.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../resources/js/stories.js');
const G = require('../../stammbaum/resources/js/graph.js');

const story = (schluessel, extra = {}) => ({
  schluessel, titel: schluessel, art: 'szene', grundlage: 'belegt', gewicht: 1,
  personen: [], kanten: [], linien: [], orte: [], zeit: null, ...extra,
});
const years = (von_jahr, bis_jahr) => ({ von_jahr, bis_jahr });
const ALL = [
  story('schmiede', { zeit: years(1872, 1872), linien: ['Becker'], orte: [{ ort: 'hollerbach', name: 'Hollerbach' }], personen: [{ id: 'I15', rolle: 'haupt' }, { id: 'I16', rolle: 'neben' }], gewicht: 2 }),
  story('brief', { zeit: years(1926, 1932), linien: ['Becker', 'Roth'], orte: [{ ort: 'muehlbach', name: 'Mühlbach' }], personen: [{ id: 'I9', rolle: 'haupt' }], grundlage: 'gemischt', gewicht: 3 }),
  story('krieg', { zeit: years(1945, 1953), linien: ['Frank'], orte: [{ ort: 'lindenberg', name: 'Lindenberg' }, { ort: 'muehlbach', name: 'Mühlbach' }], art: 'zeit', grundlage: 'erinnert', personen: [{ id: 'I33', rolle: 'haupt' }, { id: 'I9', rolle: 'genannt' }] }),
  story('schatz', { art: 'legende', grundlage: 'ueberliefert', linien: ['Becker'] }),
  story('frieda', { zeit: years(1853, 1919), art: 'raetsel', grundlage: 'erschlossen', linien: ['Roth'], gewicht: 3 }),
];
const keys = list => list.map(s => s.schluessel);

test('span: the years of a story, one year once, nothing without a time', () => {
  assert.equal(S.span(ALL[1]), '1926–1932');
  assert.equal(S.span(ALL[0]), '1872');
  assert.equal(S.span(ALL[3]), '');
});

test('mark: a speech bubble for memories, half a one for mixed, none for what is on paper', () => {
  assert.equal(S.mark('erinnert'), 'full');
  assert.equal(S.mark('ueberliefert'), 'full');
  assert.equal(S.mark('gemischt'), 'half');
  assert.equal(S.mark('belegt'), '');
  assert.equal(S.mark('erschlossen'), '');
});

test('extent: the first and last year of all stories', () => {
  assert.deepEqual(S.extent(ALL), { from: 1853, to: 1953 });
  assert.equal(S.extent([ALL[3]]), null);
});

test('filter: every choice narrows, together they all must fit', () => {
  assert.deepEqual(keys(S.filter(ALL, {})), keys(ALL));
  assert.deepEqual(keys(S.filter(ALL, { line: 'Roth' })), ['brief', 'frieda']);
  assert.deepEqual(keys(S.filter(ALL, { place: 'Mühlbach' })), ['brief', 'krieg']);
  assert.deepEqual(keys(S.filter(ALL, { person: 'I9' })), ['brief', 'krieg'], 'any role counts');
  assert.deepEqual(keys(S.filter(ALL, { kind: 'legende' })), ['schatz']);
  assert.deepEqual(keys(S.filter(ALL, { line: 'Becker', place: 'Mühlbach' })), ['brief']);
});

test('places go by their name: several spots in one town are one choice, and a story counts once', () => {
  const town = [
    story('markt', { orte: [{ ort: 'rosenau_markt', name: 'Rosenau' }, { ort: 'rosenau_schule', name: 'Rosenau' }] }),
    story('schule', { orte: [{ ort: 'rosenau_schule', name: 'Rosenau' }] }),
    story('bahnhof', { orte: [{ ort: 'rosenau_bahnhof', name: 'Rosenau' }, { ort: 'birkenhain', name: 'Birkenhain' }] }),
  ];
  assert.deepEqual(S.facets(town).places, [{ value: 'Birkenhain', land: '', region: '', count: 1 }, { value: 'Rosenau', land: '', region: '', count: 3 }]);
  assert.deepEqual(keys(S.filter(town, { place: 'Rosenau' })), ['markt', 'schule', 'bahnhof']);
  assert.deepEqual(keys(S.filter(town, { place: 'Birkenhain' })), ['bahnhof']);
});

const at = (name, land, region) => ({ ort: name.toLowerCase(), name, land, region });
const MAP = [
  story('a', { orte: [at('Rosenau', 'Nordland', 'Talkreis'), at('Eichental', 'Nordland', 'Talkreis'), at('Seehof', 'Nordland', 'Seekreis')] }),
  story('b', { orte: [at('Rosenau', 'Nordland', 'Talkreis'), at('Hafenstadt', 'Nordland', ''), at('Altdorf', 'Südland', 'Bergkreis'), at('Neudorf', 'Südland', 'Waldkreis')] }),
  story('c', { orte: [at('Zollhaus', 'Ostland', 'Grenzkreis'), { ort: 'x', name: 'Am Wehr' }] }),
];
const shape = groups => groups.map(g => [g.label, g.places.map(p => p.value)]);

test('places know their country and region, as the stories say', () => {
  const places = S.facets(MAP).places;
  assert.deepEqual(places.find(p => p.value === 'Rosenau'), { value: 'Rosenau', land: 'Nordland', region: 'Talkreis', count: 2 });
  assert.deepEqual(places.find(p => p.value === 'Am Wehr'), { value: 'Am Wehr', land: '', region: '', count: 1 });
  const twice = S.facets([story('a', { orte: [{ ort: 'r1', name: 'Rosenau' }] }), story('b', { orte: [at('Rosenau', 'Nordland', 'Talkreis')] })]).places;
  assert.deepEqual(twice, [{ value: 'Rosenau', land: 'Nordland', region: 'Talkreis', count: 2 }], 'one spot without them does not hide what another says');
});

test('placeGroups: the country with the most places by its regions, the other countries each as one, the rest last', () => {
  assert.deepEqual(shape(S.placeGroups(S.facets(MAP).places)), [
    ['Seekreis', ['Seehof']],
    ['Talkreis', ['Eichental', 'Rosenau']],
    ['Nordland', ['Hafenstadt']],
    ['Ostland', ['Zollhaus']],
    ['Südland', ['Altdorf', 'Neudorf']],
    ['', ['Am Wehr']],
  ]);
  assert.deepEqual(shape(S.placeGroups(S.facets(ALL).places)), [['', ['Hollerbach', 'Lindenberg', 'Mühlbach']]], 'without countries: one list, no headings');
  assert.deepEqual(S.placeGroups([]), []);
});

test('placeGroups: only the places asked for, groups without any left out', () => {
  const places = S.facets(MAP).places;
  assert.deepEqual(shape(S.placeGroups(places, new Set(['Rosenau', 'Neudorf']))), [['Talkreis', ['Rosenau']], ['Südland', ['Neudorf']]]);
  assert.deepEqual(S.placeGroups(places, new Set()), []);
});

test('filter by basis: only memories, or only what is on paper; mixed stories are neither', () => {
  assert.deepEqual(keys(S.filter(ALL, { basis: 'erinnert' })), ['krieg', 'schatz']);
  assert.deepEqual(keys(S.filter(ALL, { basis: 'belegt' })), ['schmiede', 'frieda']);
});

test('filter by time: a story fits when its years touch the window; stories without years drop out', () => {
  assert.deepEqual(keys(S.filter(ALL, { from: 1900, to: 1930 })), ['brief', 'frieda']);
  assert.deepEqual(keys(S.filter(ALL, { from: 1932, to: 1945 })), ['brief', 'krieg']);
  assert.deepEqual(keys(S.filter(ALL, { from: 1800, to: 2000 })), ['schmiede', 'brief', 'krieg', 'frieda']);
  assert.deepEqual(keys(S.filter(ALL, { from: null, to: null })), keys(ALL), 'no window: everything');
});

test('sort: by time (stories without years last), or the weightiest first', () => {
  assert.deepEqual(keys(S.sort(ALL, 'zeit')), ['frieda', 'schmiede', 'brief', 'krieg', 'schatz']);
  assert.deepEqual(keys(S.sort(ALL, 'gewicht')), ['frieda', 'brief', 'schmiede', 'krieg', 'schatz']);
  assert.deepEqual(keys(ALL)[0], 'schmiede', 'the list itself stays as it was');
});

test('sort by time is the order to read in: the earliest first, of one year the weightier first', () => {
  const year = [story('leicht', { zeit: years(1900, 1900), gewicht: 1 }), story('schwer', { zeit: years(1900, 1905), gewicht: 3 }), story('frueh', { zeit: years(1899, 1950) })];
  assert.deepEqual(keys(S.sort(year, 'zeit')), ['frueh', 'schwer', 'leicht']);
});

/* ---------- my stories, and reading them one after the other ---------- */

// GV + GM -> V, T (aunt); V + M -> ME, B (brother); ME + P -> K; T + O -> C (cousin)
const person = (id, famc, fams = []) => ({ id, famc, fams });
const KIN = {
  me: 'ME',
  people: [person('GV', '', ['F1']), person('GM', '', ['F1']), person('V', 'F1', ['F2']), person('T', 'F1', ['F4']), person('O', '', ['F4']), person('C', 'F4'),
    person('M', '', ['F2']), person('ME', 'F2', ['F3']), person('B', 'F2'), person('P', '', ['F3']), person('K', 'F3')],
  families: [
    { id: 'F1', husband: 'GV', wife: 'GM', children: ['V', 'T'] }, { id: 'F2', husband: 'V', wife: 'M', children: ['ME', 'B'] },
    { id: 'F3', husband: 'ME', wife: 'P', children: ['K'] }, { id: 'F4', husband: 'O', wife: 'T', children: ['C'] },
  ],
};
const about = (key, id, rolle = 'haupt', extra = {}) => story(key, { personen: [{ id, rolle }], ...extra });
const TALES = [about('oma', 'GM', 'haupt', { zeit: years(1900, 1900) }), about('tante', 'T', 'neben', { zeit: years(1930, 1930) }), about('kusine', 'C', 'haupt', { zeit: years(1960, 1960) }),
  about('kind', 'K', 'haupt', { zeit: years(1990, 1990) }), about('onkel', 'O', 'haupt', { zeit: years(1940, 1940) }), about('genannt', 'V', 'genannt', { zeit: years(1920, 1920) })];

test('own: my stories are about my ancestors, their brothers and sisters, mine, my partner and my descendants', () => {
  const own = S.own(KIN, G, TALES);
  assert.deepEqual([...own].sort(), ['B', 'GM', 'GV', 'K', 'M', 'ME', 'P', 'T', 'V']);
  assert.deepEqual(keys(S.filter(TALES, { own })), ['oma', 'tante', 'kind'], 'at the centre or beside it; a mention is not enough');
});

test('own: nobody without a person of their own, or when no story is about their people', () => {
  assert.equal(S.own(null, G, TALES), null);
  assert.equal(S.own({ ...KIN, me: '' }, G, TALES), null);
  assert.equal(S.own({ ...KIN, me: 'I404' }, G, TALES), null);
  assert.equal(S.own(KIN, G, [about('kusine', 'C'), about('genannt', 'V', 'genannt')]), null);
});

test('chosen and reading: the stories that fit, mine unless all are asked for; read in order of time', () => {
  const own = S.own(KIN, G, TALES);
  assert.deepEqual(keys(S.chosen(TALES, {}, own)), ['oma', 'tante', 'kind']);
  assert.deepEqual(keys(S.chosen(TALES, { all: true }, own)), keys(TALES));
  assert.deepEqual(keys(S.chosen(TALES, {}, null)), keys(TALES), 'nobody of their own: all');
  assert.deepEqual(keys(S.reading([...TALES].reverse(), { from: 1925 }, own)), ['tante', 'kind']);
});

test('around: where a story stands in the reading order, and what comes before and after', () => {
  const order = S.reading(TALES, { all: true }, null);
  assert.deepEqual(keys(order), ['oma', 'genannt', 'tante', 'onkel', 'kusine', 'kind']);
  const mid = S.around(order, 'tante');
  assert.deepEqual([mid.index, mid.count, mid.prev.schluessel, mid.next.schluessel], [2, 6, 'genannt', 'onkel']);
  assert.equal(S.around(order, 'oma').prev, null);
  assert.equal(S.around(order, 'kind').next, null);
  assert.equal(S.around(order, 'nicht-dabei'), null);
});

test('mapPoints: every place of the stories with its story\'s number in the reading order', () => {
  const order = [
    story('a', { orte: [{ ort: 'r', name: 'Rosenau', jahr: 1902, lat: 51.5, lon: 11.5 }, { ort: 'x', name: 'Irgendwo', lat: null, lon: null }] }),
    story('b', { orte: [] }),
    story('c', { orte: [{ ort: 'r', name: 'Rosenau', lat: 51.5, lon: 11.5 }] }),
  ];
  assert.deepEqual(S.mapPoints(order), [
    { lat: 51.5, lng: 11.5, nummer: 1, name: 'Rosenau 1902', text: '', story: order[0] },
    { lat: 51.5, lng: 11.5, nummer: 3, name: 'Rosenau', text: '', story: order[2] },
  ]);
});

/* ---------- epochs and pictures of a time ---------- */

const in_ = (key, von, epochen, extra = {}) => story(key, { zeit: years(von, von), epochen, ...extra });
const era = (key, von, epochen, extra = {}) => in_(key, von, epochen, { art: 'zeit', ...extra });
const TIMES = [
  in_('hochzeit', 1880, ['Kaiserreich'], { linien: ['Becker'] }),
  in_('brief', 1926, ['Republik'], { linien: ['Becker'] }),
  in_('wende', 1918, ['Kaiserreich', 'Republik'], { linien: ['Roth'] }),
  in_('markt', 1890, [], { linien: ['Roth'] }),
  era('bild-kaiserreich', 1871, ['Kaiserreich']),
  era('bild-republik', 1918, ['Republik']),
  era('bild-nachkrieg', 1945, ['Nachkrieg']),
  story('alte-zeit', { art: 'zeit', zeit: years(1850, 1850), linien: ['Roth'] }),
];

test('a picture of a time comes with the stories of its epoch, whatever else narrows them', () => {
  assert.equal(S.isEra(TIMES[4]), true);
  assert.equal(S.isEra(TIMES[7]), false, 'without an epoch it is a story like any other');
  assert.deepEqual(keys(S.chosen(TIMES, {}, null)), ['hochzeit', 'brief', 'wende', 'markt', 'bild-kaiserreich', 'bild-republik', 'alte-zeit'], 'no story of the Nachkrieg, no picture of it');
  assert.deepEqual(keys(S.chosen(TIMES, { line: 'Becker', from: 1870, to: 1900 }, null)), ['hochzeit', 'bild-kaiserreich']);
  assert.deepEqual(keys(S.chosen(TIMES, { noEras: true }, null)), ['hochzeit', 'brief', 'wende', 'markt', 'alte-zeit']);
  assert.deepEqual(keys(S.chosen(TIMES, { kind: 'szene', line: 'Roth' }, null)), ['wende', 'markt', 'bild-kaiserreich', 'bild-republik']);
});

test('filter by epoch: the stories of that time, and only its picture', () => {
  assert.deepEqual(keys(S.chosen(TIMES, { epoch: 'Kaiserreich' }, null)), ['hochzeit', 'wende', 'bild-kaiserreich']);
  assert.deepEqual(keys(S.chosen(TIMES, { epoch: 'Nachkrieg' }, null)), []);
});

test('my stories take the pictures of the times my stories happen in', () => {
  const mine = new Set(['ME']);
  const list = [in_('meine', 1926, ['Republik'], { personen: [{ id: 'ME', rolle: 'haupt' }] }), in_('fremde', 1880, ['Kaiserreich'], { personen: [{ id: 'XX', rolle: 'haupt' }] }), TIMES[4], TIMES[5]];
  assert.deepEqual(keys(S.chosen(list, {}, mine)), ['meine', 'bild-republik']);
  assert.deepEqual(keys(S.chosen(list, { all: true }, mine)), ['meine', 'fremde', 'bild-kaiserreich', 'bild-republik']);
});

test('reading: a picture of a time stands right before the first story of its epoch', () => {
  assert.deepEqual(keys(S.reading(TIMES, {}, null)), ['alte-zeit', 'bild-kaiserreich', 'hochzeit', 'markt', 'bild-republik', 'wende', 'brief']);
  assert.deepEqual(keys(S.reading(TIMES, { line: 'Becker' }, null)), ['bild-kaiserreich', 'hochzeit', 'bild-republik', 'brief']);
  const two = [in_('eins', 1900, ['A', 'B']), era('bild-b', 1890, ['B']), era('bild-a', 1880, ['A']), era('bild-ab', 1885, ['A', 'B'])];
  assert.deepEqual(keys(S.reading(two, {}, null)), ['bild-a', 'bild-ab', 'bild-b', 'eins'], 'several before one story: in order of time');
});

test('facets: the epochs with how many stories each; a picture of a time is not a kind to choose', () => {
  const f = S.facets(TIMES);
  assert.deepEqual(f.epochs, [{ value: 'Kaiserreich', count: 2 }, { value: 'Republik', count: 2 }]);
  assert.deepEqual(f.kinds, [{ value: 'szene', count: 4 }, { value: 'zeit', count: 1 }]);
  assert.equal(f.eras, 3);
});

test('epochLanes: the epochs as bands in rows, overlapping ones in different rows; one ends in the year the next begins', () => {
  const E = (schluessel, von, bis) => ({ schluessel, name: schluessel, von, bis });
  const rows = S.epochLanes([E('republik', 1918, 1933), E('kaiserreich', 1871, 1918), E('gruenderzeit', 1871, 1890), E('krieg', 1914, 1918), E('spaeter', 2050, 2060), E('frueher', 1700, 1750)], 1860, 1950);
  assert.deepEqual(rows.bands.map(b => [b.epoch.schluessel, b.lane, b.from, b.to]), [
    ['kaiserreich', 0, 1871, 1918], ['gruenderzeit', 1, 1871, 1890], ['krieg', 1, 1914, 1918], ['republik', 0, 1918, 1933],
  ]);
  assert.equal(rows.count, 2);
  assert.deepEqual(S.epochLanes([E('lang', 1800, 2000)], 1860, 1950).bands.map(b => [b.from, b.to]), [[1860, 1950]], 'cut to the years of the time line');
  assert.deepEqual(S.epochLanes([], 1860, 1950), { bands: [], count: 0 });
});

test('regionSlots: each region of the epochs a colour of its own, always the same, eight at most', () => {
  const E = (name, region) => ({ schluessel: name, name, von: 1, bis: 2, region });
  const slots = S.regionSlots([E('a', 'Südland'), E('b', 'Nordland'), E('c', ''), E('d', 'Nordland'), E('e', 'Ostland')]);
  assert.deepEqual([...slots], [['Nordland', 1], ['Ostland', 2], ['Südland', 3]], 'in the order of the alphabet, so a colour stays with its region');
  const many = S.regionSlots('abcdefghij'.split('').map(r => E(r, r)));
  assert.equal(many.size, 8, 'a ninth region gets no colour of its own');
  assert.equal(S.regionSlots([E('a', 'Nordland'), E('b', '')]).size, 0, 'one region alone needs no colours');
});

test('bundle: points at the same place are one pin with all their numbers, in order', () => {
  const at = (lat, lng, nummer, name) => ({ lat, lng, nummer, name });
  const groups = S.bundle([at(51.9, 11.5, 5, 'Eichental 1946'), at(52.1, 11.7, 2, 'Rosenau'), at(51.9, 11.5, 3, 'Eichental 1902'), at(51.90001, 11.5, 3, 'Eichental, die Mühle')]);
  assert.deepEqual(groups.map(g => g.numbers), [[2], [3, 5]]);
  assert.deepEqual(groups[1].points.map(p => p.name), ['Eichental 1902', 'Eichental, die Mühle', 'Eichental 1946']);
  assert.deepEqual([groups[1].lat, groups[1].lng], [51.9, 11.5]);
  assert.deepEqual(S.bundle([]), []);
});

test('pinLabel: the numbers on a pin, three at most, then how many more', () => {
  assert.equal(S.pinLabel([4]), '4');
  assert.equal(S.pinLabel([3, 7, 12]), '3 \u00b7 7 \u00b7 12');
  assert.equal(S.pinLabel([3, 7, 12, 15, 20]), '3 \u00b7 7 \u00b7 12 +2');
});

/* ---------- a story's text ---------- */

const REFS = { K3: '/note/N1', K23: '/note/N2', METHODIK: '/note/N9' };

test('linkRefs: a paper of the research is linked by its mark, whatever its file is called', () => {
  const refs = { METHODS: '/note/N9', 'TIME-PICTURES': '/note/N8' };
  assert.deepEqual(S.linkRefs('See METHODS and TIME-PICTURES.', refs), [
    { text: 'See ' }, { text: 'METHODS', href: '/note/N9' }, { text: ' and ' }, { text: 'TIME-PICTURES', href: '/note/N8' }, { text: '.' },
  ]);
  // a word in capitals that is no note stays a word, and so does a part of a longer one
  assert.deepEqual(S.linkRefs('METHODSX, PRE-METHODS and DEUTSCHLAND.', refs), [{ text: 'METHODSX, PRE-METHODS and DEUTSCHLAND.' }]);
});

test('linkRefs: chain numbers and METHODIK become links, the rest stays text', () => {
  assert.deepEqual(S.linkRefs('Siehe K23 und K3, dazu METHODIK.', REFS), [
    { text: 'Siehe ' }, { text: 'K23', href: '/note/N2' }, { text: ' und ' }, { text: 'K3', href: '/note/N1' },
    { text: ', dazu ' }, { text: 'METHODIK', href: '/note/N9' }, { text: '.' },
  ]);
});

test('linkRefs: only whole words count, and unknown chains stay text', () => {
  assert.deepEqual(S.linkRefs('K230 BK3 K3a K99', REFS), [{ text: 'K230 BK3 K3a K99' }]);
  assert.deepEqual(S.linkRefs('(K3)', REFS), [{ text: '(' }, { text: 'K3', href: '/note/N1' }, { text: ')' }]);
  assert.deepEqual(S.linkRefs('', REFS), []);
});

test('facets: the lines, places and kinds there are, with how many stories each', () => {
  const f = S.facets(ALL);
  assert.deepEqual(f.lines, [{ value: 'Becker', count: 3 }, { value: 'Roth', count: 2 }, { value: 'Frank', count: 1 }]);
  assert.deepEqual(f.places, [{ value: 'Hollerbach', land: '', region: '', count: 1 }, { value: 'Lindenberg', land: '', region: '', count: 1 }, { value: 'Mühlbach', land: '', region: '', count: 2 }]);
  assert.deepEqual(f.kinds, [{ value: 'szene', count: 2 }, { value: 'zeit', count: 1 }, { value: 'raetsel', count: 1 }, { value: 'legende', count: 1 }]);
  assert.deepEqual(f.people, ['I15', 'I16', 'I9', 'I33']);
  assert.deepEqual(f.bases, { erinnert: 2, belegt: 2 });
});

test('lanes: stories that overlap in time lie in different rows, as few rows as possible', () => {
  const rows = S.lanes(ALL, 0);
  const lane = k => rows.bars.find(b => b.story.schluessel === k).lane;
  assert.equal(rows.bars.length, 4, 'a story without years is not on the time line');
  assert.equal(lane('frieda'), 0);
  assert.equal(lane('schmiede'), 1, 'inside frieda\'s years');
  assert.equal(lane('brief'), 0, 'after frieda: the first row is free again');
  assert.equal(lane('krieg'), 0);
  assert.equal(rows.count, 2);
  const apart = S.lanes(ALL, 20).bars;
  assert.notEqual(apart.find(b => b.story.schluessel === 'brief').lane, apart.find(b => b.story.schluessel === 'krieg').lane, 'with room to breathe after each bar, brief and krieg no longer share a row');
});

test('ticks: round years under the time line, not too many', () => {
  assert.deepEqual(S.ticks(1853, 1954, 8), [1860, 1880, 1900, 1920, 1940]);
  assert.deepEqual(S.ticks(1900, 1930, 8), [1900, 1905, 1910, 1915, 1920, 1925, 1930]);
  assert.deepEqual(S.ticks(1500, 2020, 8), [1500, 1600, 1700, 1800, 1900, 2000]);
});

test('names: every kind has a name, memories say how they came to us', () => {
  const names = S.kindNames(s => s.toUpperCase());
  assert.deepEqual(Object.keys(names), S.KINDS);
  assert.equal(names.szene, 'SCENE');
  assert.equal(S.basisNames(s => s).belegt, '');
  assert.equal(S.basisNames(s => s).erinnert, 'Remembered');
});

test('minutes: about how long a story reads, never less than one', () => {
  assert.equal(S.minutes(850), 4);
  assert.equal(S.minutes(60), 1);
  assert.equal(S.minutes(null), 0);
});

test('the address keeps the choices: written and read back, unknown values dropped', () => {
  const state = { line: 'Becker', place: 'Mühlbach', from: 1900, to: 1950, person: 'I9', kind: 'szene', basis: 'erinnert', epoch: 'Kaiserreich', all: true, noEras: true, sort: 'gewicht' };
  const query = S.toQuery(state);
  assert.equal(query, 'linie=Becker&ort=M%C3%BChlbach&von=1900&bis=1950&person=I9&art=szene&grundlage=erinnert&epoche=Kaiserreich&alle=1&zeitbilder=0&sort=gewicht');
  assert.deepEqual(S.fromQuery(query), state);
  assert.equal(S.toQuery({ sort: 'zeit' }), '', 'the usual order is not written');
  assert.deepEqual(S.fromQuery('art=roman&grundlage=x&von=abc&sort=quer&linie=Roth'), { line: 'Roth', place: '', from: null, to: null, person: '', kind: '', basis: '', epoch: '', all: false, noEras: false, sort: 'zeit' });
  assert.equal(S.toQuery({ all: false, sort: 'zeit' }), '');
  assert.equal(S.toQuery({ line: 'Roth', all: true, sort: 'gewicht' }, { sort: false }), 'linie=Roth&alle=1', 'for a story\'s address: what narrows, not how the tiles lie');
});
