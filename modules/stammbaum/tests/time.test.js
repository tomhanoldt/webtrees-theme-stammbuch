'use strict';
// The journey through time (the third view of the Stammbaum) without a DOM. Made-up family.
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../resources/js/time.js');

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg || ''} ${a} is not ${b}`);

// anchor A (1990), parents F (1960) and M (1962), their parents FF, FM and MF, MM; S is A's sister, K A's child
const person = (id, year, extra = {}) => ({ id, label: id, birth: year == null ? null : { year }, death: null, ...extra });
const model = {
  people: new Map([
    person('A', 1990, { famc: 'F1', fams: ['F4'] }), person('S', 1993, { famc: 'F1' }), person('K', 2020, { famc: 'F4' }),
    person('F', 1960, { famc: 'F2', fams: ['F1'] }), person('M', 1962, { famc: 'F3', fams: ['F1'] }),
    person('FF', 1930, { fams: ['F2'] }), person('FM', 1933, { fams: ['F2'] }),
    person('MF', 1931, { fams: ['F3'] }), person('MM', null, { fams: ['F3'], death: { year: 2001 } }),
    person('X', null),
  ].map(p => [p.id, p])),
  families: new Map([
    { id: 'F1', husband: 'F', wife: 'M', children: ['A', 'S'] },
    { id: 'F2', husband: 'FF', wife: 'FM', children: ['F'] },
    { id: 'F3', husband: 'MF', wife: 'MM', children: ['M'] },
    { id: 'F4', husband: 'A', wife: '', children: ['K'] },
  ].map(f => [f.id, f])),
};
const story = (schluessel, von_jahr, haupt = [], extra = {}) => ({
  schluessel, titel: schluessel, art: 'szene', zeit: von_jahr == null ? null : { von_jahr, bis_jahr: von_jahr },
  personen: haupt.map(id => ({ id, rolle: 'haupt' })), ...extra,
});

test('project: what stands at the year of the traveller is as large as it is; what lies further back is smaller', () => {
  near(T.project(1950, 1950).scale, 1);
  near(T.project(1950 - T.FOCAL, 1950).scale, 0.5);
  near(T.project(1950 - 3 * T.FOCAL, 1950).scale, 0.25);
  assert.equal(T.project(1950, 1950).opacity, 1);
  assert.ok(T.project(1900, 1950).scale > T.project(1850, 1950).scale);
});

test('project: what the traveller has passed grows on and fades, then it is gone; what is too far is not there yet', () => {
  const passing = T.project(1950 + T.NEAR / 2, 1950);
  assert.ok(passing.scale > 1);
  near(passing.opacity, 0.5);
  near(passing.sink, 0.5, 'half way down');
  assert.equal(T.project(1950, 1950).sink, 0);
  assert.equal(T.project(1900, 1950).sink, 0, 'what lies ahead stands');
  assert.equal(T.project(1950 + T.NEAR, 1950), null);
  assert.equal(T.project(2000, 1950), null);
  assert.equal(T.project(1950 - 2000, 1950), null, 'too far to tell apart');
  const far = T.project(1950 - 200, 1950);
  assert.ok(far !== null && far.opacity > 0 && far.opacity < 0.6, 'far things are faint');
});

test('sides: the father and his people on the left, the mother and hers on the right', () => {
  const sides = T.sides(model, 'A');
  assert.deepEqual([sides.get('F'), sides.get('FF'), sides.get('FM')], [-1, -1, -1]);
  assert.deepEqual([sides.get('M'), sides.get('MF'), sides.get('MM')], [1, 1, 1]);
  assert.equal(sides.has('A'), false, 'the anchor, the sister and the child belong to neither');
  assert.equal(sides.has('S'), false);
  assert.equal(T.sides(model, 'nobody').size, 0);
});

test('entries: people by the year they were born, stories by the year they begin, the newest first', () => {
  const { entries, undated } = T.entries(model, ['A', 'S', 'K', 'F', 'M', 'FF', 'MM', 'X'], [story('brief', 1955, ['F']), story('sage', null), story('markt', 1931, ['MF'])], 'A');
  assert.deepEqual(entries.map(e => e.key), ['p:K', 'p:S', 'p:A', 'p:M', 'p:F', 's:brief', 'p:MM', 's:markt', 'p:FF']);
  assert.equal(entries.find(e => e.key === 'p:MM').year, 2001 - T.LIFE, 'someone known only by a death stands a lifetime before it');
  assert.equal(entries.find(e => e.key === 'p:MM').guessed, true);
  assert.equal(undated, 2, 'the person and the story without any year');
  assert.deepEqual(['p:F', 'p:FF', 's:brief'].map(k => entries.find(e => e.key === k).side), [-1, -1, -1]);
  assert.deepEqual(['p:M', 'p:MM', 's:markt'].map(k => entries.find(e => e.key === k).side), [1, 1, 1], 'a story stands on the side of the people it is about');
});

test('entries: who belongs to neither side is put where there is more room, the same way every time', () => {
  const twice = () => T.entries(model, ['A', 'S', 'K'], [story('zeitbild', 1900)], 'A').entries.map(e => e.side);
  assert.deepEqual(twice(), twice());
  const sides = twice();
  assert.ok(sides.every(s => s === -1 || s === 1));
  assert.equal(Math.abs(sides.reduce((a, b) => a + b, 0)), 0, 'four entries: two a side');
});

test('layout: the way in the middle, lanes beside it as the picture has room, everything inside the picture', () => {
  for (const [w, stories] of [[1920, true], [1380, true], [1380, false], [1024, true], [768, true], [600, true], [360, true], [320, false]]) {
    const L = T.layout(w, 700, { top: 120, bottom: 90, stories });
    assert.equal(L.vx, w / 2);
    assert.equal(L.vy, 120);
    assert.equal(L.ground, 700 - 120 - 90, 'what stands at the traveller\'s year stands above the foot of the picture');
    assert.ok(L.perSide >= 1 && L.perSide <= 3);
    assert.ok(L.card >= 96, `a card is wide enough to read at ${w}: ${L.card}`);
    assert.equal(L.x(0), 0, 'the way is the middle');
    for (let lane = 1; lane <= L.perSide; lane++) {
      assert.equal(L.x(-lane), -L.x(lane), 'both sides alike');
      const inner = L.x(lane) - L.card / 2;
      const before = lane === 1 ? (L.onWay ? Math.max(L.path, L.story) / 2 : L.path / 2) : L.x(lane - 1) + L.card / 2;
      assert.ok(inner > before, `lane ${lane} at ${w} stands clear of what is nearer to the way`);
    }
    assert.ok(L.x(L.perSide) + L.card / 2 <= w / 2, `the outermost lane is inside the picture at ${w}`);
  }
  const wide = T.layout(1380, 700, { top: 120, bottom: 90, stories: true });
  near(wide.across(1), 1, 'at the traveller\'s feet the ground has its full width');
  assert.ok(wide.across(0.1) > 0.1 && wide.across(0.1) < wide.across(0.5), 'far off it is narrower, but wider than the things on it are small');
  assert.ok(wide.across(0) > 0, 'the far end of the way is a line, not a point');
  assert.equal(T.layout(1380, 700, { top: 120, bottom: 90, stories: true }).perSide, 2);
  assert.equal(T.layout(1920, 700, { top: 120, bottom: 90, stories: true }).perSide, 3);
  assert.equal(T.layout(1380, 700, { top: 120, bottom: 90, stories: true }).onWay, true, 'a wide picture: the stories stand on the way');
  assert.equal(T.layout(360, 700, { top: 120, bottom: 90, stories: true }).onWay, false, 'a phone: they stand beside it');
  assert.equal(T.layout(1380, 700, { top: 120, bottom: 90, stories: false }).onWay, false);
  assert.ok(T.layout(1380, 700, { top: 120, bottom: 90, stories: false }).path < T.layout(1380, 700, { top: 120, bottom: 90, stories: true }).path, 'a way nothing stands on is narrow');
});

test('place: stories on the way, people in the lanes of their side, and neighbours in time not behind each other', () => {
  const { entries } = T.entries(model, ['A', 'S', 'K', 'F', 'M', 'FF', 'FM', 'MF'], [story('brief', 1955, ['F'])], 'A');
  const placed = T.place(entries, { perSide: 2, onWay: true });
  assert.equal(placed.length, entries.length);
  for (const e of placed) {
    if (e.kind === 'story') assert.equal(e.lane, 0);
    else { assert.equal(Math.sign(e.lane), e.side); assert.ok(Math.abs(e.lane) >= 1 && Math.abs(e.lane) <= 2); }
  }
  const left = placed.filter(e => e.side === -1 && e.kind === 'person');
  for (let i = 1; i < left.length; i++) {
    if (Math.abs(left[i].year - left[i - 1].year) < 5) assert.notEqual(left[i].lane, left[i - 1].lane, 'born within a few years: in different lanes');
  }
  assert.deepEqual(T.place(entries, { perSide: 2, onWay: true }), placed, 'the same every time');
  const beside = T.place(entries, { perSide: 1, onWay: false });
  assert.equal(beside.find(e => e.kind === 'story').lane, -1, 'no room on the way: a story stands on the side of its people');
  assert.ok(beside.every(e => Math.abs(e.lane) === 1));
});

test('place: the first of a side stands next to the way', () => {
  const { entries } = T.entries(model, ['F', 'M'], [], 'A');
  assert.deepEqual(T.place(entries, { perSide: 3, onWay: true }).map(e => e.lane).sort(), [-1, 1]);
});

test('detail: far off a thing is a plain tile, nearer it says who it is', () => {
  assert.equal(T.detail(1), 'full');
  assert.equal(T.detail(T.DETAIL), 'full');
  assert.equal(T.detail(T.DETAIL - 0.01), 'tile');
});

test('band: a time lies on the way from its first year to its last', () => {
  const band = T.band(1918, 1933, 1950);
  near(band.near, T.project(1933, 1950).scale);
  near(band.far, T.project(1918, 1950).scale);
  const inside = T.band(1918, 1933, 1925);
  assert.ok(inside.near > 1, 'the traveller stands in it: it reaches under their feet and beyond');
  near(inside.far, T.project(1918, 1925).scale);
  assert.equal(T.band(1918, 1933, 1900), null, 'passed');
  assert.equal(T.band(1918, 1933, 1918 + 1000), null, 'too far to tell apart');
  const long = T.band(1000, 1900, 1950);
  assert.ok(long.far > 0 && long.far < long.near, 'it ends where the sight ends');
});

test('range: the journey starts just before the newest and ends at the oldest', () => {
  const { entries } = T.entries(model, ['A', 'K', 'FF'], [], 'A');
  const range = T.range(entries);
  assert.deepEqual([range.newest, range.oldest], [2020, 1930]);
  assert.ok(range.start > 2020 && T.project(2020, range.start).scale > 0.75, 'the newest stands large in front');
  assert.ok(range.end < 1930 && T.project(1930, range.end) !== null, 'the oldest is still in sight at the end');
  assert.equal(T.range([]), null);
});

test('travel: steps stay inside the journey, and the wheel moves by years', () => {
  const range = { start: 2024, end: 1928 };
  assert.equal(T.step(2000, -10, range), 1990);
  assert.equal(T.step(1930, -10, range), 1928);
  assert.equal(T.step(2020, 10, range), 2024);
  assert.ok(T.wheel(100) < 0, 'pulling the wheel towards oneself goes into the past');
  assert.ok(T.wheel(-100) > 0);
  assert.ok(Math.abs(T.wheel(100000)) <= 25, 'one flick is no century');
});

test('ease: the camera follows its goal smoothly and arrives', () => {
  const half = T.ease(2000, 1900, 80);
  assert.ok(half < 2000 && half > 1900);
  assert.equal(T.ease(1900.004, 1900, 16), 1900);
  let at = 2000;
  for (let i = 0; i < 200; i++) at = T.ease(at, 1900, 16);
  assert.equal(at, 1900);
  assert.equal(T.ease(2000, 1900, 0), 2000);
});

test('marks: the years on the way, every tenth nearby and only the round ones far off', () => {
  const marks = T.marks(1955);
  const years = marks.map(m => m.year);
  assert.ok(years.includes(1950) && years.includes(1940) && years.includes(1900));
  assert.ok(!years.includes(1960), 'passed');
  assert.ok(!years.includes(1955) && !years.includes(1945), 'only round years');
  assert.equal(marks.find(m => m.year === 1900).century, true);
  assert.equal(marks.find(m => m.year === 1940).century, false);
  assert.ok(!years.includes(1790) && years.includes(1800), 'far off only the centuries and their halves');
  assert.ok(years.includes(1750));
  assert.deepEqual(years, [...years].sort((a, b) => b - a), 'the nearest first');
});

test('steps: the single years just ahead, as on a ruler', () => {
  const steps = T.steps(1955.5).map(s => s.year);
  assert.ok(steps.includes(1955) && steps.includes(1949));
  assert.ok(!steps.includes(1956), 'passed');
  assert.ok(!steps.includes(1950) && !steps.includes(1940), 'the round years are marked already');
  assert.ok(steps.every(y => T.project(y, 1955.5).scale >= 0.5), 'only where a year is wide enough to tell');
});

test('eras: the times the traveller is in right now', () => {
  const epochs = [{ name: 'Kaiserreich', von: 1871, bis: 1918 }, { name: 'Weimarer Republik', von: 1918, bis: 1933 }, { name: 'Industrialisierung', von: 1850, bis: 1914 }];
  assert.deepEqual(T.erasAt(epochs, 1900).map(e => e.name), ['Industrialisierung', 'Kaiserreich']);
  assert.deepEqual(T.erasAt(epochs, 1918).map(e => e.name), ['Kaiserreich', 'Weimarer Republik']);
  assert.deepEqual(T.erasAt(epochs, 1700), []);
  assert.deepEqual(T.erasAt(undefined, 1900), []);
});

test('year: the year the traveller stands in, as a whole number', () => {
  assert.equal(T.yearOf(1926.4), 1926);
  assert.equal(T.yearOf(1926.6), 1927);
});

/* ---------- where the way is cut: long stretches in which nothing stands ---------- */

const at = years => years.map(year => ({ year }));

test('warp: a way on which things stand close enough is not cut, and a place on it is its year', () => {
  const w = T.warp(at([2000, 1980, 1950, 1915]));
  assert.deepEqual(w.cuts, []);
  assert.equal(w.way(1950), 1950);
  assert.equal(w.year(1950), 1950);
  assert.deepEqual(T.warp([]).cuts, []);
});

test('warp: a long stretch in which nothing stands is cut, with some ground left on both sides of it', () => {
  // between 1700 and 1328 nothing stands: the way goes on for a while after 1700, is cut, and resumes a while before 1328
  const w = T.warp(at([1760, 1730, 1700, 1328]));
  assert.deepEqual(w.cuts, [{ from: 1328 + T.EDGE, to: 1700 - T.EDGE }]);
  assert.equal(w.way(1760), 1760, 'nearer than the cut: as before');
  assert.equal(w.way(1700), 1700);
  assert.equal(w.way(1690), 1690, 'the way goes on to where it is cut');
  near(w.way(1338), 1690 - T.CUT, 'the cut is walked in a few steps');
  near(w.way(1328), 1690 - T.CUT - 10, 'beyond it the years have their length again');
  near(w.way(1514), 1690 - T.CUT / 2, 'half way through the cut');
});

test('warp: every place on the way is a year again, and a year further back is never nearer', () => {
  const w = T.warp(at([2000, 1900, 1700, 1328, 1200, 900]));
  assert.equal(w.cuts.length, 5, 'every stretch between two of them is too long');
  for (const year of [2000, 1850, 1700, 1695, 1600, 1500, 1340, 1328, 1260, 1200, 1000, 900]) near(w.year(w.way(year)), year, `year ${year}`);
  let last = Infinity;
  for (let year = 2000; year >= 900; year -= 7) { const place = w.way(year); assert.ok(place < last, `year ${year}`); last = place; }
});

test('warp: a stretch only a little too long is not worth a cut', () => {
  assert.deepEqual(T.warp(at([1900, 1900 - T.LONG])).cuts, [], 'exactly as long as a stretch may be');
  assert.equal(T.warp(at([1900, 1900 - T.LONG - 1])).cuts.length, 1);
});

test('marks and steps: the years are those of the calendar, placed where the way has them, and none in a cut', () => {
  const w = T.warp(at([1730, 1700, 1328]));
  const camera = w.way(1705);
  const marks = T.marks(camera, w);
  assert.deepEqual(marks.slice(0, 2), [{ year: 1700, at: 1700, century: true }, { year: 1690, at: 1690, century: false }], 'up to the cut');
  assert.ok(marks.every(m => m.year >= 1690 || m.year <= 1338), 'no year inside the cut');
  assert.ok(marks.some(m => m.year === 1330), 'the years beyond the cut are in sight sooner than their distance says');
  near(marks.find(m => m.year === 1330).at, w.way(1330));
  const single = T.steps(w.way(1692.5), w).map(s => s.year);
  assert.deepEqual(single.filter(year => year > 1338), [1692, 1691], 'the single years stop where the way is cut');
  assert.ok(single.includes(1337) && single.every(year => year >= 1690 || year <= 1338), 'and go on beyond it, where the next things stand in sight');
  // without cuts: as before
  assert.deepEqual(T.marks(1985).slice(0, 2), [{ year: 1980, at: 1980, century: false }, { year: 1970, at: 1970, century: false }]);
  assert.deepEqual(T.steps(1983.5).map(s => s.year).slice(0, 3), [1983, 1982, 1981]);
});
