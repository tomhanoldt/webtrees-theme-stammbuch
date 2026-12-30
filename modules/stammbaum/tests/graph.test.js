'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../resources/js/graph.js');
const { smallTree, randomTree, perfectPedigree, busyFamily, innerSiblings, person, family, raw } = require('./fixtures.js');
const legacyLayout = require('./legacy-layout.js');

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} != ${b}`);

/* ---------- weights ---------- */

test('edgeWeight maps the GEDCOM linkage status', () => {
  assert.equal(G.edgeWeight('PROVEN'), 1);
  assert.equal(G.edgeWeight('challenged'), 0.5);
  assert.equal(G.edgeWeight('DISPROVEN'), 0);
  assert.equal(G.edgeWeight(''), 0.85);
});

test('evidenceWeight follows the best citation', () => {
  const w = c => G.evidenceWeight({ citations: c });
  assert.equal(w([]), 0.8);
  assert.equal(w([{ quay: -1 }]), 0.8);
  assert.equal(w([{ quay: 0 }, { quay: 1 }]), 0.7);
  assert.equal(w([{ quay: 1 }, { quay: 2 }]), 0.9);
  assert.equal(w([{ quay: 3 }, { quay: 0 }]), 1);
});

test('evidenceWeight counts the best citation anywhere in the record, not only the ones at the person as such', () => {
  // `quay` is the best citation of the whole record (under the name, an event, a residence)
  assert.equal(G.evidenceWeight({ citations: [], quay: 3 }), 1, 'the only primary source stands under the name');
  assert.equal(G.evidenceWeight({ citations: [{ quay: 2 }], quay: 3 }), 1);
  assert.equal(G.evidenceWeight({ citations: [{ quay: 3 }], quay: 2 }), 1);
  assert.equal(G.evidenceWeight({ citations: [], quay: -1 }), 0.8);
  assert.equal(G.bestQuay({ citations: [{ quay: 1 }], quay: 2 }), 2);
  assert.equal(G.sourceClass({ citations: [], quay: 3 }), 'primary');
});

test('a citation on the link to the parents is evidence for that step', () => {
  const tree = smallTree();
  const by = id => tree.people.find(p => p.id === id);
  // the child's birth record names the mother: proven link, cited with a primary source
  by('ME').linkQuay = 3;
  let c = G.confidence(G.buildModel(tree), 'ME');
  near(c.get('MU'), 1.0, 'the parent counts fully although her own record has only a secondary source');
  near(c.get('VA'), 1.0);
  near(c.get('MV'), 1.0 * 1.0 * 0.8, 'the next link up is not cited: that step counts as before');

  // the same link seen from the parent: the citation stands at the child
  c = G.confidence(G.buildModel(tree), 'MU');
  near(c.get('ME'), 1.0, 'an unsourced child whose link is cited with a primary source');
  near(c.get('SI'), 0.8, 'the sibling\'s link is not cited');

  // where the link is cited, that citation is the evidence for the step: a link that rests on a
  // secondary record counts as that, however well the parent is documented otherwise
  by('ME').linkQuay = 2;
  c = G.confidence(G.buildModel(tree), 'ME');
  near(c.get('VA'), 0.9, 'the father has a primary source of his own, the link to him only a secondary one');
  near(c.get('MU'), 0.9);
  by('ME').linkQuay = 1;
  c = G.confidence(G.buildModel(tree), 'ME');
  near(c.get('VA'), 0.7, 'a link that rests on a family statement');

  // and the status still counts: a challenged link stays challenged
  by('ME').linkQuay = -1;
  by('VA').linkQuay = 3;
  c = G.confidence(G.buildModel(tree), 'ME');
  near(c.get('GV'), 1.0 * 0.5 * 1.0);
});

/* ---------- confidence & generations ---------- */

test('confidence multiplies weights along the strongest chain', () => {
  const m = G.buildModel(smallTree());
  const c = G.confidence(m, 'ME');
  near(c.get('ME'), 1);
  near(c.get('VA'), 1.0);            // proven link, primary source
  near(c.get('MU'), 0.9);            // proven link, secondary source
  near(c.get('PA'), 0.95 * 0.8);     // marriage, unsourced
  near(c.get('KI'), 0.8);
  near(c.get('GV'), 1.0 * 0.5 * 0.8);// VA's parent link is CHALLENGED
  near(c.get('GM'), 1.0 * 0.5 * 1.0);
  near(c.get('SI'), 0.8, 'sibling takes the stronger of two parents');
  near(c.get('PV'), 0.95 * 0.8 * 0.85 * 0.8);
  assert.equal(c.has('XX'), false, 'unconnected people carry no confidence');
});

test('generations: ancestors negative, descendants positive, spouses equal', () => {
  const g = G.generations(G.buildModel(smallTree()), 'ME');
  const expect = { ME: 0, VA: -1, MU: -1, GV: -2, GM: -2, MV: -2, MM: -2, SI: 0, PA: 0, PV: -1, PM: -1, KI: 1 };
  for (const [id, v] of Object.entries(expect)) assert.equal(g.get(id), v, id);
  assert.equal(g.has('XX'), false);
});

test('analyse re-anchors: another root changes generations and confidence', () => {
  const m = G.buildModel(smallTree());
  const a = G.analyse(m, 'GV');
  assert.equal(a.gen.get('GV'), 0);
  assert.equal(a.gen.get('VA'), 1);
  assert.equal(a.gen.get('ME'), 2);
  assert.equal(a.gen.get('KI'), 3);
  assert.equal(a.gen.get('MU'), 1, 'spouse of VA shares his generation');
  near(a.conf.get('VA'), 0.5 * 1.0, 'VA is reached over its own CHALLENGED parent link');
  assert.equal(a.conf.get('GV'), 1);
});

test('lineage tells ancestors, descendants and everyone else apart', () => {
  const m = G.buildModel(smallTree());
  const l = G.lineage(m, 'ME');
  for (const id of ['VA', 'MU', 'GV', 'GM', 'MV', 'MM']) assert.equal(l.get(id), 'ancestor', id);
  assert.equal(l.get('KI'), 'descendant');
  assert.equal(l.get('ME'), 'self');
  for (const id of ['SI', 'PA', 'PV', 'PM']) assert.equal(l.get(id), 'other', id);
});

test('onLine marks the parent links of the direct line, up and down, and nothing else', () => {
  const m = G.buildModel(smallTree());
  const l = G.lineage(m, 'ME');
  const on = (parent, child) => G.onLine(l, parent, child);
  // up: every link between the anchor and its ancestors, not only to the parents
  assert.ok(on('VA', 'ME'));
  assert.ok(on('MU', 'ME'));
  assert.ok(on('GV', 'VA'));
  assert.ok(on('MM', 'MU'));
  // down: anchor to child
  assert.ok(on('ME', 'KI'));
  // a sister hangs off the line, she is not on it
  assert.ok(!on('VA', 'SI'));
  // the partner's side is not the anchor's line
  assert.ok(!on('PA', 'KI'));
  assert.ok(!on('PV', 'PA'));
});

test('distances: steps from a person over parent, child and partner links', () => {
  const m = G.buildModel(smallTree());
  const d = G.distances(m, 'ME', 2);
  assert.equal(d.get('ME'), 0);
  for (const id of ['VA', 'MU', 'PA', 'KI']) assert.equal(d.get(id), 1, id);
  for (const id of ['SI', 'GV', 'GM', 'MV', 'MM', 'PV', 'PM']) assert.equal(d.get(id), 2, id);
  assert.ok(!d.has('XX'));
});

/* ---------- siblings switch: the direct line without the side branches ---------- */

// Ich (ME) with a sister (SI, married, with a son), an aunt (TA) on the
// father's side, a half-brother (HB) from the father's second marriage to the
// stepmother (SM), a partner (PA) with her parents and a brother (PB), a
// child (KI) with a partner (KP) and a grandchild (EN), and a stranger (XX).
function sideBranches() {
  const ids = ['GV', 'GM', 'VA', 'MU', 'SM', 'HB', 'TA', 'ME', 'SI', 'SG', 'NE', 'PA', 'PV', 'PM', 'PB', 'KI', 'KP', 'EN', 'XX'];
  const people = ids.map(id => person(id, id, 'Test'));
  const families = [
    family('F1', 'GV', 'GM', ['VA', 'TA']),
    family('F2', 'VA', 'MU', ['ME', 'SI']),
    family('F3', 'VA', 'SM', ['HB']),
    family('F4', 'SG', 'SI', ['NE']),
    family('F5', 'PV', 'PM', ['PA', 'PB']),
    family('F6', 'ME', 'PA', ['KI']),
    family('F7', 'KI', 'KP', ['EN']),
  ];
  return G.buildModel(raw(people, families, 'ME'));
}

test('directLine keeps the anchor, ancestors, descendants and the partners of anchor and descendants', () => {
  const keep = G.directLine(sideBranches(), 'ME');
  assert.deepEqual([...keep].sort(), ['EN', 'GM', 'GV', 'KI', 'KP', 'ME', 'MU', 'PA', 'VA']);
});

test('directLine leaves out siblings, in-laws and step-parents with everything behind them', () => {
  const keep = G.directLine(sideBranches(), 'ME');
  for (const id of ['SI', 'SG', 'NE', 'TA', 'HB', 'SM', 'PV', 'PM', 'PB', 'XX']) assert.ok(!keep.has(id), id);
});

test('directLine follows the anchor: from the aunt, her brother and his family go', () => {
  const keep = G.directLine(sideBranches(), 'TA');
  assert.deepEqual([...keep].sort(), ['GM', 'GV', 'TA']);
});

test('restrict leaves a model of only the kept people, links and family slots included', () => {
  const m = sideBranches();
  const keep = G.directLine(m, 'ME');
  const r = G.restrict(m, keep);
  assert.deepEqual([...r.people.keys()].sort(), [...keep].sort());
  assert.ok(r.links.every(l => keep.has(l.a) && keep.has(l.b)));
  assert.deepEqual(r.families.get('F2').children, ['ME']);
  assert.equal(r.families.get('F4'), undefined, 'a family with nobody left goes');
  assert.equal(r.families.get('F1').children.length, 1);
  assert.deepEqual(G.neighbours(r, 'VA').map(n => n.to).sort(), ['GM', 'GV', 'ME', 'MU']);
  assert.equal(m.people.size, 19, 'the full model is untouched');
  // everything downstream works on the smaller model
  const gen = G.generations(r, 'ME');
  const pos = G.layout(r, gen, { colX: 300, rowY: 100, root: 'ME' });
  assert.deepEqual([...pos.keys()].sort(), [...keep].sort());
});

/* ---------- address bar: anchor and view ---------- */

test('chartUrl puts the anchor and the view into the address, with pretty URLs and without', () => {
  assert.equal(G.chartUrl('/tree/t/stammbaum/__XREF__', 'I12', 'lens', 'https://x.test/a'), '/tree/t/stammbaum/I12?ansicht=lupe');
  assert.equal(G.chartUrl('/tree/t/stammbaum/__XREF__', 'I12', 'tree', 'https://x.test/a'), '/tree/t/stammbaum/I12?ansicht=baum');
  assert.equal(G.chartUrl('/tree/t/stammbaum/__XREF__', 'I12', 'time', 'https://x.test/a'), '/tree/t/stammbaum/I12?ansicht=zeit');
  assert.equal(
    G.chartUrl('/index.php?route=%2Ftree%2Ft%2Fstammbaum%2F__XREF__', 'I3', 'lens', 'https://x.test/index.php'),
    '/index.php?route=%2Ftree%2Ft%2Fstammbaum%2FI3&ansicht=lupe',
  );
});

/* ---------- tree view: a plain, linear zoom ---------- */

test('flatView maps the world linearly around the camera and scales sizes with the zoom', () => {
  const cam = { x: 100, y: 50 };
  assert.deepEqual(G.flatView({ x: 100, y: 50 }, cam, 0.5, 800, 600), { x: 400, y: 300, k: 0.5 });
  assert.deepEqual(G.flatView({ x: 300, y: -50 }, cam, 0.5, 800, 600), { x: 500, y: 250, k: 0.5 });
});

test('zoomAt keeps the world point under the pointer in place', () => {
  const cam = { x: 0, y: 0 };
  const pointer = { x: 600, y: 200 }; // screen, stage 800 x 600
  const before = G.flatView({ x: 400, y: -200 }, cam, 1, 800, 600);
  assert.deepEqual(before, { x: 800, y: 100, k: 1 });
  const at = { x: (pointer.x - 400) / 1 + cam.x, y: (pointer.y - 300) / 1 + cam.y };
  const next = G.zoomAt(cam, 1, 2, pointer, 800, 600);
  const after = G.flatView(at, next, 2, 800, 600);
  assert.ok(Math.abs(after.x - pointer.x) < 1e-9 && Math.abs(after.y - pointer.y) < 1e-9);
});

test('columnScale gives each gap as much room as its lanes need, no more', () => {
  const xs = G.columnScale(new Map([[0, 1], [1, 3], [-1, 5]]), { colX: 300, cardW: 200, laneW: 30, minGap: 80 });
  assert.equal(xs.gap(0), 80, 'one lane: the minimum');
  assert.equal(xs.gap(1), 120, 'three lanes: 30 each plus the margins');
  assert.equal(xs.gap(-1), 180);
  assert.equal(xs.gap(7), 80, 'a gap without families: the minimum');
  // column centres: a card plus the gap between them
  assert.equal(xs.x(0), 0);
  assert.equal(xs.x(300), 280);
  assert.equal(xs.x(600), 600);
  assert.equal(xs.x(-300), -380);
  assert.equal(xs.x(3000), 600 + 8 * 280, 'beyond the known columns: card plus the minimum gap');
  for (const v of [-1234, -300, -17, 0, 150, 299, 300, 640, 5000]) assert.ok(Math.abs(xs.inv(xs.x(v)) - v) < 1e-9, `${v} round-trips`);
  for (let v = -2000; v < 2000; v += 37) assert.ok(xs.x(v + 1) > xs.x(v), 'keeps the order');
});

test('flatView and zoomAt read x through a column scale (the tree view gives the lines room)', () => {
  const xs = G.columnScale(new Map([[0, 4]]), { colX: 300, cardW: 200, laneW: 30, minGap: 80 });
  const cam = { x: 100, y: 50 };
  assert.deepEqual(G.flatView({ x: 300, y: -50 }, cam, 0.5, 800, 600, xs), { x: 400 + (xs.x(300) - xs.x(100)) * 0.5, y: 250, k: 0.5 });
  const pointer = { x: 650, y: 200 };
  const at = { x: xs.inv(xs.x(cam.x) + (pointer.x - 400) / 1), y: cam.y + (pointer.y - 300) / 1 };
  const next = G.zoomAt(cam, 1, 2, pointer, 800, 600, xs);
  const after = G.flatView(at, next, 2, 800, 600, xs);
  assert.ok(Math.abs(after.x - pointer.x) < 1e-9 && Math.abs(after.y - pointer.y) < 1e-9);
});

/* ---------- lanes: each family's vertical line gets its own track ---------- */

// A family in a gap: where its parents' lines come in and its children's go out (y).
const fam = (id, parents, kids) => ({ id, parents, kids });

test('laneTracks orders crossing families so their lines do not cross', () => {
  // The upper family's parents high up with a child further down, the lower family's parents
  // lower with a child below that: the upper one on the left lane would cross the lower twice
  const fams = [fam('upper', [0, 180], [790]), fam('lower', [360, 540], [970])];
  const lanes = G.laneTracks(fams);
  assert.ok(lanes.get('lower').lane < lanes.get('upper').lane);
  assert.equal(G.laneCrossings(fams, lanes), 0);
});

test('laneTracks lets families that do not overlap share a lane, and every family knows the lane count', () => {
  const apart = G.laneTracks([fam('a', [0, 100], [50]), fam('b', [300, 400], [350])]);
  assert.equal(apart.get('a').lane, apart.get('b').lane);
  assert.equal(apart.get('a').lanes, 1);
  const lanes = G.laneTracks([fam('a', [0, 100], [50]), fam('b', [300, 400], [350]), fam('c', [50, 350], [200])]);
  assert.notEqual(lanes.get('c').lane, lanes.get('a').lane);
  assert.notEqual(lanes.get('c').lane, lanes.get('b').lane);
  for (const v of lanes.values()) assert.equal(v.lanes, Math.max(...[...lanes.values()].map(x => x.lane)) + 1);
  assert.equal(G.laneTracks([]).size, 0);
});

test('laneTracks never crosses more than the plain top-down order would', () => {
  let seed = 3;
  const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let round = 0; round < 30; round++) {
    const fams = Array.from({ length: 8 }, (_, i) => {
      const y = r() * 1000;
      return fam(`f${i}`, [y, y + 100], Array.from({ length: 1 + Math.floor(r() * 3) }, () => r() * 1200));
    });
    const plain = new Map([...fams].sort((a, b) => Math.min(...a.parents) - Math.min(...b.parents)).map((f, i) => [f.id, { lane: i, lanes: fams.length }]));
    assert.ok(G.laneCrossings(fams, G.laneTracks(fams)) <= G.laneCrossings(fams, plain), `round ${round}`);
  }
});

/* ---------- physics: the map moves, it never jumps ---------- */

// One column of people, each a particle; links between some of them.
function sim(ys, extra = {}) {
  const ids = ys.map((_, i) => `p${i}`);
  return {
    ids,
    col: new Map(ids.map(id => [id, extra.cols ? extra.cols[id] ?? 0 : 0])),
    y: new Map(ids.map((id, i) => [id, ys[i]])),
    v: new Map(ids.map(id => [id, 0])),
    target: new Map(ids.map((id, i) => [id, extra.target ? extra.target[i] : ys[i]])),
    links: extra.links || [],
    pull: extra.pull || new Map(),
    focusY: extra.focusY ?? 0,
    fixed: extra.fixed || null,
  };
}
const PHYS = { get rowY() { return ROW; } };

test('physics: nothing moves when everybody is at rest where they belong', () => {
  const s = sim([0, 200, 400]);
  const energy = G.physicsStep(s, PHYS);
  assert.equal(energy, 0);
  assert.deepEqual([...s.y.values()], [0, 200, 400]);
});

test('physics: people of a column never overlap after a step', () => {
  const s = sim([0, 10, 15, 300, 305], { target: [0, 10, 15, 300, 305] });
  G.physicsStep(s, PHYS);
  const ys = [...s.y.values()].sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= ROW - 1e-6, `gap ${ys[i] - ys[i - 1]}`);
});

test('physics: people in different columns do not push each other', () => {
  const s = sim([0, 10], { cols: { p0: 0, p1: 1 } });
  G.physicsStep(s, PHYS);
  assert.deepEqual([...s.y.values()], [0, 10]);
});

test('physics: a step is small, the map glides instead of jumping', () => {
  const s = sim([0, 1000], { target: [0, 0], cols: { p0: 0, p1: 1 } });
  for (let i = 0; i < 50; i++) {
    const before = s.y.get('p1');
    G.physicsStep(s, PHYS);
    assert.ok(Math.abs(s.y.get('p1') - before) <= ROW / 2 + 1e-9, `step ${i}`);
  }
});

test('physics: it settles at the rest positions, people swapping places pass each other', () => {
  const s = sim([500, -300], { target: [0, 400] });
  let energy = Infinity;
  for (let i = 0; i < 600 && energy > 1e-3; i++) energy = G.physicsStep(s, PHYS);
  assert.ok(energy <= 1e-3);
  assert.ok(Math.abs(s.y.get('p0') - 0) < 2 && Math.abs(s.y.get('p1') - 400) < 2);
});

test('physics: the person under the lens pulls their relatives closer, the nearer the stronger', () => {
  // focus F at 0 in column 0; a parent (1 step) and a grandparent (2 steps)
  // rest far away in other columns, a stranger as well
  const s = sim([0, 1500, 1500, 1500], {
    target: [0, 1500, 1500, 1500],
    cols: { p0: 0, p1: -1, p2: -2, p3: -3 },
    pull: new Map([['p0', 1], ['p1', 1 / 4], ['p2', 1 / 9]]),
    focusY: 0,
  });
  for (let i = 0; i < 400; i++) G.physicsStep(s, PHYS);
  const d = id => Math.abs(s.y.get(id));
  assert.ok(d('p1') < 1500 * 0.5, `parent at ${d('p1')}`);
  assert.ok(d('p1') < d('p2'), 'the parent comes closer than the grandparent');
  assert.ok(d('p2') < d('p3'), 'the grandparent closer than a stranger');
  assert.ok(Math.abs(d('p3') - 1500) < 1, 'strangers stay where they rest');
});

test('physics: two who swap places never stay on top of each other, even when held there', () => {
  // p0 rests just below p1, but a relative far above (p2, fixed) and the pull
  // of the lens hold it above p1: without care they would sit on each other
  const s = sim([-20, 0, -300], {
    target: [30, 0, -300],
    cols: { p0: 0, p1: 0, p2: 1 },
    links: [{ a: 'p0', b: 'p2' }],
    pull: new Map([['p0', 1], ['p1', 1]]),
    focusY: 0,
    fixed: 'p2',
  });
  for (let i = 0; i < 300; i++) G.physicsStep(s, PHYS);
  const gap = Math.abs(s.y.get('p0') - s.y.get('p1'));
  assert.ok(gap >= ROW - 1e-6, `still only ${gap} apart`);
});

test('physics: someone passing a whole row of people comes to rest, without overlaps', () => {
  // p8 rests in the middle of p0..p7 but starts far below them all, and a
  // relative under the lens pulls p3 towards it as well
  const ys = [0, 1, 2, 3, 4, 5, 6, 7].map(i => i * ROW).concat(12 * ROW);
  const s = sim(ys, { target: ys.slice(0, 8).concat(3.5 * ROW), pull: new Map([['p8', 1], ['p3', 1]]), focusY: 3.4 * ROW });
  let energy = Infinity;
  for (let i = 0; i < 3000 && energy > 1e-3; i++) energy = G.physicsStep(s, PHYS);
  assert.ok(energy <= 1e-3, `still moving: ${energy}`);
  const sorted = [...s.y.values()].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i] - sorted[i - 1] >= ROW - 1e-6, `gap ${sorted[i] - sorted[i - 1]}`);
  // and in the rest order: p8 between p3 and p4
  assert.ok(s.y.get('p3') < s.y.get('p8') && s.y.get('p8') < s.y.get('p4'));
});

test('physics: a link pulls two relatives together', () => {
  const s = sim([0, 800], { target: [0, 800], cols: { p0: 0, p1: 1 }, links: [{ a: 'p0', b: 'p1' }] });
  for (let i = 0; i < 300; i++) G.physicsStep(s, PHYS);
  assert.ok(Math.abs(s.y.get('p1') - s.y.get('p0')) < 800 * 0.8);
});

test('physics: the person under the lens holds still, the others make room', () => {
  const s = sim([0, 20, -20], { fixed: 'p0' });
  G.physicsStep(s, PHYS);
  assert.equal(s.y.get('p0'), 0);
  const ys = [...s.y.values()].sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= ROW - 1e-6);
});

test('buildModel tolerates references to people that are not in the data', () => {
  const r = raw([person('A', 'A', 'X')], [family('F1', 'A', 'GHOST', ['KID'])], 'A');
  const m = G.buildModel(r);
  assert.doesNotThrow(() => G.analyse(m, 'A'));
  assert.equal(m.links.length, 0);
});

/* ---------- links ---------- */

test('links: one parent link per parent and child, one spouse link per couple', () => {
  const m = G.buildModel(smallTree());
  const parents = m.links.filter(l => l.kind === 'parent');
  const spouses = m.links.filter(l => l.kind === 'spouse');
  assert.equal(parents.length, 12); // F1 1 child, F2 1, F3 2, F4 1, F5 1 -> 6 children x 2 parents
  assert.equal(spouses.length, 5);
  assert.deepEqual(parents.find(l => l.a === 'VA' && l.b === 'SI').status, 'PROVEN');
});

/* ---------- layout ---------- */

const ROW = 100;
const layoutOf = (rawData, opts = {}) => {
  const m = G.buildModel(rawData);
  const a = G.analyse(m, rawData.anchor);
  const pos = G.layout(m, a.gen, { rowY: ROW, colX: 300, root: rawData.anchor, ...opts });
  return { m, a, pos };
};

test('layout: one column per generation, nobody overlaps', () => {
  for (const data of [smallTree(), randomTree(7, 4), randomTree(11, 5)]) {
    const { m, a, pos } = layoutOf(data);
    assert.equal(pos.size, m.people.size, 'everybody gets a position');
    const cols = new Map();
    for (const [id, p] of pos) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), id);
      if (!cols.has(p.x)) cols.set(p.x, []);
      cols.get(p.x).push(p.y);
      if (a.gen.has(id)) assert.equal(p.x, a.gen.get(id) * 300, `${id} sits in its generation column`);
    }
    for (const ys of cols.values()) {
      ys.sort((x, y) => x - y);
      for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= ROW - 1e-6, 'min gap kept');
    }
  }
});

test('layout: unconnected people get their own column beyond the last generation', () => {
  const { a, pos } = layoutOf(smallTree());
  const maxGen = Math.max(...a.gen.values());
  assert.ok(pos.get('XX').x > maxGen * 300);
});

test('layout: spouses sit next to each other, except a couple on the direct line, who frame their child', () => {
  for (const data of [smallTree(), randomTree(3, 4), randomTree(5, 5), busyFamily()]) {
    const { m, a, pos } = layoutOf(data);
    for (const l of m.links.filter(k => k.kind === 'spouse')) {
      const p = pos.get(l.a), q = pos.get(l.b);
      if (p.x !== q.x) continue;
      if (a.lineage.get(l.a) === 'ancestor' && a.lineage.get(l.b) === 'ancestor') continue;
      assert.ok(Math.abs(p.y - q.y) <= ROW * 2 + 1e-6, `${l.a}=${l.b} are ${Math.abs(p.y - q.y)} apart`);
    }
  }
});

test('layout: the anchor sits between its parents, and each parent between theirs', () => {
  // further up the line ancestors are fitted in next to their child instead
  for (const data of [smallTree(), randomTree(3, 4), randomTree(8, 5), busyFamily(), perfectPedigree(6)]) {
    const { m, a, pos } = layoutOf(data);
    for (const [id, kind] of a.lineage) {
      if ((kind !== 'self' && kind !== 'ancestor') || a.gen.get(id) < -1) continue;
      const f = m.families.get(m.people.get(id).famc);
      if (!f || !pos.has(f.husband) || !pos.has(f.wife)) continue;
      const lo = Math.min(pos.get(f.husband).y, pos.get(f.wife).y);
      const hi = Math.max(pos.get(f.husband).y, pos.get(f.wife).y);
      assert.ok(pos.get(id).y >= lo - 1e-6 && pos.get(id).y <= hi + 1e-6, `${id} between its parents`);
    }
  }
});

test('layout: a busy family keeps the anchor\'s line close together', () => {
  const data = busyFamily();
  const { pos } = layoutOf(data);
  const rows = (a, b) => Math.abs(pos.get(a).y - pos.get(b).y) / ROW;
  // parents and grandparents stay within a few rows of their child, however
  // many uncles, aunts and cousins there are
  for (const [parent, child] of [['J', 'K'], ['B', 'K'], ['JP', 'J'], ['JM', 'J'], ['BP', 'B'], ['BM', 'B'], ['TP', 'BM']]) {
    assert.ok(rows(parent, child) <= 5, `${parent} is ${rows(parent, child)} rows from ${child}`);
  }
  // partners next to the anchor, children next to their parents
  for (const [a, b] of [['O', 'K'], ['R', 'K'], ['KA', 'K'], ['T', 'R'], ['X', 'R']]) {
    assert.ok(rows(a, b) <= 3, `${a} is ${rows(a, b)} rows from ${b}`);
  }
});

test('layout: brothers and sisters pull each other, so their family spreads less and crosses less', () => {
  // summed over random trees: spread of each family's children and parent-line crossings,
  // with the siblings' pull and without it. The pull works in the sweeps: they are compared as
  // they leave the tree, before neighbours change places (that step has its own test).
  const measure = siblingPull => {
    let spread = 0, crossings = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { m, pos } = layoutOf(randomTree(seed, 5), { siblingPull, untangle: false });
      for (const f of m.families.values()) {
        const ys = f.children.map(id => pos.get(id).y);
        if (ys.length > 1) spread += Math.max(...ys) - Math.min(...ys) - (ys.length - 1) * ROW;
      }
      crossings += G.layoutStats(m, pos, 'parent').crossings;
    }
    return { spread, crossings };
  };
  const without = measure(0), withPull = measure(undefined);
  assert.ok(withPull.spread < without.spread, `spread ${withPull.spread} vs ${without.spread}`);
  assert.ok(withPull.crossings <= without.crossings, `crossings ${withPull.crossings} vs ${without.crossings}`);
});

test('layout: in a deep pedigree the anchor\'s parents and grandparents stay within reach of the lens', () => {
  for (const data of [perfectPedigree(7), randomTree(4, 6), randomTree(1, 6)]) {
    const { m, pos } = layoutOf(data);
    const rows = (a, b) => Math.abs(pos.get(a).y - pos.get(b).y) / ROW;
    const parentsOf = id => {
      const f = m.families.get(m.people.get(id).famc);
      return f ? [f.husband, f.wife].filter(p => m.people.has(p)) : [];
    };
    for (const p of parentsOf(data.anchor)) {
      assert.ok(rows(p, data.anchor) <= 4, `parent ${p} is ${rows(p, data.anchor)} rows away`);
      for (const g of parentsOf(p)) assert.ok(rows(g, p) <= 4, `grandparent ${g} is ${rows(g, p)} rows from ${p}`);
    }
  }
});

test('layout: big families on the inner side of the line go outwards, the parents stay close', () => {
  const { pos } = layoutOf(innerSiblings());
  const rows = (a, b) => Math.abs(pos.get(a).y - pos.get(b).y) / ROW;
  assert.ok(rows('V', 'A') <= 2, `father is ${rows('V', 'A')} rows away`);
  assert.ok(rows('M', 'A') <= 2, `mother is ${rows('M', 'A')} rows away`);
  const y = id => pos.get(id).y;
  // everything of the father's side above the anchor, of the mother's side below
  for (const id of ['GMs0', 'GMs4', 'O', 'GM', 'GV']) assert.ok(y(id) < y('A'), `${id} above`);
  for (const id of ['HVs0', 'HVs4', 'HV', 'HM']) assert.ok(y(id) > y('A'), `${id} below`);
});

test('layout: siblings of the direct line sit next to their brother or sister, paternal above and maternal below', () => {
  const { pos } = layoutOf(busyFamily());
  const y = id => pos.get(id).y;
  for (const u of ['U1', 'U2', 'U3', 'U4']) assert.ok(y(u) < y('J'), `${u} above the father`);
  for (const a of ['A1', 'A2', 'A3', 'A4', 'A5']) assert.ok(y(a) > y('B'), `${a} below the mother`);
});

test('layout: a perfect pedigree has no crossings, the anchor sits between its parents, no edge spans half the chart', () => {
  const data = perfectPedigree(5);
  const { m, pos } = layoutOf(data);
  // parent links: the couples of a pedigree frame their child, they are not neighbours
  const stats = G.layoutStats(m, pos, 'parent');
  assert.equal(stats.crossings, 0);
  const f = m.families.get('F1');
  near(pos.get(data.anchor).y, (pos.get(f.husband).y + pos.get(f.wife).y) / 2, 'anchor between parents');
  const ys = [...pos.values()].map(p => p.y);
  const span = Math.max(...ys) - Math.min(...ys);
  assert.ok(stats.max <= span / 2, `longest edge ${stats.max} of a ${span} tall chart`);
});

test('layout: parent links are shorter and cross less than the old relaxation layout', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const data = randomTree(seed, 5);
    const m = G.buildModel(data);
    const a = G.analyse(m, data.anchor);
    const old = G.layoutStats(m, legacyLayout(m, a.gen, 300, ROW), 'parent');
    const now = G.layoutStats(m, G.layout(m, a.gen, { rowY: ROW, root: data.anchor }), 'parent');
    assert.ok(now.total < old.total * 0.7, `seed ${seed}: total ${now.total} vs ${old.total}`);
    assert.ok(now.crossings <= old.crossings, `seed ${seed}: crossings ${now.crossings} vs ${old.crossings}`);
    // What the lens shows first: the links within two generations of the
    // anchor are clearly shorter. (The single longest link is no longer
    // compared: ancestors far up are fitted in wherever there is room.)
    const pos = G.layout(m, a.gen, { rowY: ROW, root: data.anchor });
    const legacy = legacyLayout(m, a.gen, 300, ROW);
    const near = m.links.filter(l => l.kind === 'parent' && Math.abs(a.gen.get(l.a)) <= 2 && Math.abs(a.gen.get(l.b)) <= 2);
    const length = p => near.reduce((t, l) => t + Math.abs(p.get(l.a).y - p.get(l.b).y), 0);
    assert.ok(length(pos) < length(legacy) * 0.8, `seed ${seed}: near links ${length(pos)} vs ${length(legacy)}`);
  }
});

test('layout: deterministic', () => {
  const a = layoutOf(randomTree(9, 5)).pos;
  const b = layoutOf(randomTree(9, 5)).pos;
  for (const [id, p] of a) assert.deepEqual(b.get(id), p);
});

test('layout: copes with pedigree collapse (cousins marry)', () => {
  const people = ['GP', 'GM', 'A', 'B', 'C', 'D', 'K'].map(id => person(id, id, 'X', { sex: 'U' }));
  const fams = [
    family('F1', 'GP', 'GM', ['A', 'B']),
    family('F2', 'A', 'W1', ['C']),
    family('F3', 'B', 'W2', ['D']),
    family('F4', 'C', 'D', ['K']),
  ];
  people.push(person('W1', 'W1', 'Y'), person('W2', 'W2', 'Y'));
  const { pos, m } = layoutOf(raw(people, fams, 'K'));
  assert.equal(pos.size, m.people.size);
  for (const p of pos.values()) assert.ok(Number.isFinite(p.y));
});

/* ---------- filter ---------- */

const infoFor = (data, root) => {
  const m = G.buildModel(data);
  const a = G.analyse(m, root);
  return { m, a, test: (f, id) => G.makeFilter(f)(m.people.get(id), { conf: a.conf.get(id) ?? 0, lineage: a.lineage.get(id) ?? 'other' }) };
};

test('filter: empty criteria match everybody', () => {
  const { m, test: t } = infoFor(smallTree(), 'ME');
  for (const id of m.people.keys()) assert.ok(t({}, id), id);
});

test('filter: text ignores case and diacritics and searches names, aka, place and job', () => {
  const data = smallTree();
  data.people.find(p => p.id === 'GV').aka = ['Gustaf Älter'];
  data.people.find(p => p.id === 'GV').birth = { text: '1 JAN 1850', year: 1850, place: 'Musterdorf' };
  data.people.find(p => p.id === 'GM').occupation = 'Hebamme';
  const { test: t } = infoFor(data, 'ME');
  assert.ok(t({ text: 'gustav' }, 'GV'));
  assert.ok(t({ text: 'ALTER' }, 'GV'), 'aka, diacritics folded');
  assert.ok(t({ text: 'musterdorf' }, 'GV'));
  assert.ok(t({ text: 'hebamme' }, 'GM'));
  assert.ok(!t({ text: 'musterdorf' }, 'GM'));
  assert.ok(t({ text: 'gustav alt' }, 'GV'), 'every word must match somewhere');
  assert.ok(!t({ text: 'gustav bauer' }, 'GV'));
});

test('filter: surname, lineage, confidence, sources, years, living', () => {
  const data = smallTree();
  data.people.find(p => p.id === 'VA').birth = { text: '1900', year: 1900, place: '' };
  const { test: t } = infoFor(data, 'ME');
  assert.ok(t({ surnames: new Set(['Bauer']) }, 'MM'));
  assert.ok(!t({ surnames: new Set(['Bauer']) }, 'GV'));

  assert.ok(t({ lineage: new Set(['ancestor']) }, 'GV'));
  assert.ok(!t({ lineage: new Set(['ancestor']) }, 'KI'));
  assert.ok(t({ lineage: new Set(['self', 'descendant']) }, 'KI'));

  assert.ok(t({ minConf: 0.9 }, 'VA'));
  assert.ok(!t({ minConf: 0.9 }, 'GV'));

  assert.ok(t({ sources: new Set(['primary']) }, 'VA'));
  assert.ok(t({ sources: new Set(['secondary']) }, 'MU'));
  assert.ok(t({ sources: new Set(['none']) }, 'GV'));
  assert.ok(!t({ sources: new Set(['none']) }, 'VA'));

  assert.ok(t({ yearFrom: 1850, yearTo: 1950 }, 'VA'));
  assert.ok(!t({ yearFrom: 1950 }, 'VA'));
  assert.ok(!t({ yearFrom: 1850 }, 'GV'), 'no birth year never matches a year range');

  assert.ok(t({ living: 'alive' }, 'KI'));
  assert.ok(!t({ living: 'alive' }, 'GV'));
  assert.ok(t({ living: 'dead' }, 'GV'));
});

test('normalize folds case, diacritics and ß', () => {
  assert.equal(G.normalize('Jürgen Groß'), 'jurgen gross');
});

/* ---------- list ---------- */

test('nameIndex sorts by surname, then given name, with German collation', () => {
  const data = raw([
    person('1', 'Zoe', 'Äcker'), person('2', 'Anna', 'Zander'), person('3', 'Bert', 'Acker'), person('4', 'Anna', 'Acker'),
  ], [], '1');
  const ids = G.nameIndex(G.buildModel(data)).map(p => p.id);
  assert.deepEqual(ids, ['4', '3', '1', '2']);
});

test('anchorChoices names everyone once, with life dates, and tells namesakes apart', () => {
  const data = raw([
    person('1', 'Anna', 'Acker', { birth: { year: 1900 }, death: { year: 1970 } }),
    person('2', 'Anna', 'Acker'), person('3', 'Bert', 'Acker', { birth: { year: 1920 } }),
  ], [], '1');
  assert.deepEqual(G.anchorChoices(G.buildModel(data)), [
    { id: '1', text: 'Anna Acker (1900–1970)' },
    { id: '2', text: 'Anna Acker' },
    { id: '3', text: 'Bert Acker (*1920)' },
  ]);
  const hidden = raw([person('1', 'Anna', 'Acker'), person('9', 'Vertraulich', '', { private: true })], [], '1');
  assert.deepEqual(G.anchorChoices(G.buildModel(hidden)).map(c => c.id), ['1'], 'private people have no name to search for');
  const twins = raw([person('1', 'Anna', 'Acker'), person('2', 'Anna', 'Acker')], [], '1');
  assert.deepEqual(G.anchorChoices(G.buildModel(twins)).map(c => c.text), ['Anna Acker', 'Anna Acker · 2']);
});

test('lifespan text', () => {
  assert.equal(G.lifespan({ birth: { year: 1879 }, death: { year: 1950 } }), '1879–1950');
  assert.equal(G.lifespan({ birth: { year: 1879 }, death: null, dead: false }), '*1879');
  assert.equal(G.lifespan({ birth: null, death: { year: 1950 } }), '†1950');
  assert.equal(G.lifespan({ birth: null, death: null }), '');
});

test('lifespan keeps what a date says about itself: about, before, after, between', () => {
  // `yearText` is the year with its qualifier in the reader's language (the server writes it)
  const about = { year: 1860, yearText: 'about 1860' }, after = { year: 1917, yearText: 'after 1917' };
  assert.equal(G.lifespan({ birth: about, death: after }), 'about 1860 – after 1917', 'alive at a dated event is not "died that year"');
  assert.equal(G.lifespan({ birth: { year: 1860 }, death: after }), '1860 – after 1917');
  assert.equal(G.lifespan({ birth: about, death: { year: 1917 } }), 'about 1860 – 1917');
  assert.equal(G.lifespan({ birth: about, death: null }), '* about 1860');
  assert.equal(G.lifespan({ birth: null, death: { year: 1917, yearText: 'before 1917' } }), '† before 1917');
  assert.equal(G.lifespan({ birth: { year: 1902, yearText: 'between 1900 and 1905' }, death: null }), '* between 1900 and 1905');
  // a place without a date gives no year at all
  assert.equal(G.lifespan({ birth: { year: null, yearText: '' }, death: null }), '');
});

/* ---------- relationship: path and German name ---------- */

// Ich (ME) with great-grandparents, a great-uncle and his daughter, an aunt
// with husband, cousin and the cousin's son, a sister with husband and son,
// a half-brother from the father's second wife, a wife with parents and
// brother, a daughter and a grandson, and a stranger.
function kin() {
  const M = { sex: 'M' }, F = { sex: 'F' };
  const p = (id, sex) => person(id, id, 'Kin', sex);
  const people = [
    p('UV', M), p('UM', F), p('GV', M), p('GM', F), p('GO', M), p('GOC', F),
    p('VA', M), p('MU', F), p('SM', F), p('TA', F), p('TO', M), p('CO', F), p('CP', M), p('CK', M),
    p('ME', M), p('SI', F), p('SG', M), p('NE', M), p('HB', M),
    p('PA', F), p('PV', M), p('PM', F), p('PB', M), p('PG', M), p('KI', F), p('EN', M), p('XX', M),
  ];
  const married = (id, h, w, kids) => ({ ...family(id, h, w, kids), marriage: { year: 1900, text: '1900', place: '' } });
  const families = [
    married('F0', 'UV', 'UM', ['GV', 'GO']),
    family('F00', 'GO', '', ['GOC']),
    married('F1', 'GV', 'GM', ['VA', 'TA']),
    married('F2', 'VA', 'MU', ['ME', 'SI']),
    family('F3', 'VA', 'SM', ['HB']),
    married('F4', 'TO', 'TA', ['CO']),
    married('F5', 'CP', 'CO', ['CK']),
    married('F6', 'SG', 'SI', ['NE']),
    married('F7', 'ME', 'PA', ['KI']),
    married('F8', 'PV', 'PM', ['PA', 'PB']),
    family('F10', 'PG', '', ['PV']),
    family('F9', '', 'KI', ['EN']),
  ];
  return G.buildModel(raw(people, families, 'ME'));
}

test('relationship names the blood relatives as German speakers do', () => {
  const m = kin();
  const name = id => G.relationship(m, 'ME', id, 'de')?.name;
  assert.equal(name('ME'), 'selbst');
  assert.equal(name('VA'), 'Vater');
  assert.equal(name('MU'), 'Mutter');
  assert.equal(name('GV'), 'Großvater');
  assert.equal(name('UV'), 'Urgroßvater');
  assert.equal(G.relationship(m, 'KI', 'UV', 'de').name, 'Ururgroßvater', 'two generations further: one capital letter only');
  assert.equal(G.relationship(m, 'EN', 'GO', 'de').name, 'Ururgroßonkel');
  assert.equal(name('SI'), 'Schwester');
  assert.equal(name('HB'), 'Halbbruder');
  assert.equal(name('TA'), 'Tante');
  assert.equal(name('GO'), 'Großonkel');
  assert.equal(name('CO'), 'Cousine');
  assert.equal(name('CK'), 'Cousin, eine Generation jünger');
  assert.equal(name('GOC'), 'Cousine, eine Generation älter');
  assert.equal(name('NE'), 'Neffe');
  assert.equal(name('KI'), 'Tochter');
  assert.equal(name('EN'), 'Enkel');
  assert.equal(G.relationship(m, 'EN', 'UV', 'de').name, '3-fach Urgroßvater', 'five generations up');
});

test('relationship names the relatives by marriage', () => {
  const m = kin();
  const name = id => G.relationship(m, 'ME', id, 'de')?.name;
  assert.equal(name('PA'), 'Ehefrau');
  assert.equal(name('PV'), 'Schwiegervater');
  assert.equal(name('PB'), 'Schwager');
  assert.equal(name('SG'), 'Schwager');
  assert.equal(name('SM'), 'Stiefmutter');
  assert.equal(name('TO'), 'Onkel (angeheiratet)');
  assert.equal(G.relationship(m, 'VA', 'PA', 'de').name, 'Schwiegertochter');
  assert.equal(name('CP'), 'Ehemann von Cousine CO Kin');
  assert.equal(G.relationship(m, 'ME', 'PM', 'de').name, 'Schwiegermutter');
  assert.equal(G.relationship(m, 'PB', 'ME', 'de').name, 'Schwager');
  assert.equal(name('PG'), 'Großvater von Ehefrau PA Kin', "the partner's own relatives");
});

test('relationship names relatives in English too, and English for any other language', () => {
  const m = kin();
  const name = (id, lang = 'en') => G.relationship(m, 'ME', id, lang)?.name;
  assert.equal(name('ME'), 'Self');
  assert.equal(name('VA'), 'Father');
  assert.equal(name('GV'), 'Grandfather');
  assert.equal(name('UV'), 'Great-grandfather');
  assert.equal(G.relationship(m, 'EN', 'UV', 'en').name, '3× great-grandfather');
  assert.equal(name('SI'), 'Sister');
  assert.equal(name('HB'), 'Half-brother');
  assert.equal(name('TA'), 'Aunt');
  assert.equal(name('GO'), 'Great-uncle');
  assert.equal(name('CO'), 'Cousin');
  assert.equal(name('CK'), 'Cousin, once removed');
  assert.equal(name('GOC'), 'Cousin, once removed');
  assert.equal(name('NE'), 'Nephew');
  assert.equal(name('KI'), 'Daughter');
  assert.equal(name('EN'), 'Grandson');
  assert.equal(name('PA'), 'Wife');
  assert.equal(name('PV'), 'Father-in-law');
  assert.equal(name('PB'), 'Brother-in-law');
  assert.equal(name('SM'), 'Stepmother');
  assert.equal(name('TO'), 'Uncle (by marriage)');
  assert.equal(G.relationship(m, 'VA', 'PA', 'en').name, 'Daughter-in-law');
  assert.equal(name('CP'), 'Husband of cousin CO Kin');
  assert.equal(name('PG'), 'Grandfather of wife PA Kin');
  assert.equal(name('VA', 'fr'), 'Father', 'languages without their own rules get English');
});

test('relationship returns the path, prefers blood over marriage, and knows strangers', () => {
  const m = kin();
  assert.deepEqual(G.relationship(m, 'ME', 'TA').path, ['ME', 'VA', 'GV', 'TA']);
  assert.deepEqual(G.relationship(m, 'ME', 'PB').path, ['ME', 'PA', 'PV', 'PB']);
  // a blood path wins even when a path through a marriage is just as short
  assert.deepEqual(G.relationship(m, 'ME', 'SI').path, ['ME', 'VA', 'SI']);
  assert.equal(G.relationship(m, 'ME', 'XX', 'de'), null);
});

test('centuriesOf lists the centuries people were born in, oldest first, with counts', () => {
  const data = raw([
    person('1', 'A', 'X', { birth: { year: 1799 } }), person('2', 'B', 'X', { birth: { year: 1800 } }),
    person('3', 'C', 'X', { birth: { year: 1850 } }), person('4', 'D', 'X'),
    person('5', 'E', 'X', { birth: { year: 1950 }, private: true }),
  ], [], '1');
  assert.deepEqual(G.centuriesOf(G.buildModel(data)), [
    { from: 1700, to: 1799, count: 1 },
    { from: 1800, to: 1899, count: 2 },
  ]);
});

/* ---------- years along the columns ---------- */

test('columnYears: per generation the median birth year, rounded to 25 years', () => {
  const people = [
    { id: 'A', birth: { year: 1880 } }, { id: 'B', birth: { year: 1893 } }, { id: 'C', birth: { year: 1901 } },
    { id: 'D', birth: { year: 1931 } }, { id: 'E', birth: null },
    { id: 'F', birth: { year: 1962 } }, { id: 'G', birth: { year: 1958 } },
  ].map(p => ({ label: p.id, famc: '', fams: [], ...p }));
  const model = G.buildModel({ people, families: [] });
  const gen = new Map([['A', -2], ['B', -2], ['C', -2], ['D', -1], ['E', -1], ['F', 0], ['G', 0]]);
  const years = G.columnYears(model, gen);
  assert.equal(years.get(-2), 1900, 'median 1893 rounds to 1900');
  assert.equal(years.get(-1), 1925, '1931 rounds to 1925');
  assert.equal(years.get(0), 1950, 'median 1960 rounds to 1950');
});

test('columnYears: a column without any year is estimated from its neighbours, 30 years a generation', () => {
  const people = [{ id: 'A', birth: { year: 1850 } }, { id: 'B', birth: null }, { id: 'C', birth: null }, { id: 'D', birth: { year: 1950 } }]
    .map(p => ({ label: p.id, famc: '', fams: [], ...p }));
  const model = G.buildModel({ people, families: [] });
  const years = G.columnYears(model, new Map([['A', -3], ['B', -2], ['C', 1], ['D', 0]]));
  assert.equal(years.get(-2), 1875, '1850 + 30 = 1880 rounds to 1875');
  assert.equal(years.get(1), 1975, '1950 + 30 = 1980 rounds to 1975');
  assert.equal(G.columnYears(G.buildModel({ people: [], families: [] }), new Map()).size, 0);
  // nobody with a year at all: no labels rather than made-up ones
  const none = G.buildModel({ people: [{ id: 'X', label: 'X', famc: '', fams: [], birth: null }], families: [] });
  assert.equal(G.columnYears(none, new Map([['X', 0]])).size, 0);
});

test('columnYears: private people do not count', () => {
  const people = [{ id: 'A', birth: { year: 1700 }, private: true }, { id: 'B', birth: { year: 1950 } }].map(p => ({ label: p.id, famc: '', fams: [], ...p }));
  const years = G.columnYears(G.buildModel({ people, families: [] }), new Map([['A', 0], ['B', 0]]));
  assert.equal(years.get(0), 1950);
});

test('timeRuler: a tick every ten years between the columns, fifties and centuries bigger', () => {
  const ticks = G.timeRuler([{ x: 0, year: 1800 }, { x: 100, year: 1900 }]);
  assert.deepEqual(ticks.map(t => t.year), [1800, 1810, 1820, 1830, 1840, 1850, 1860, 1870, 1880, 1890, 1900]);
  assert.deepEqual(ticks.map(t => t.x), [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
  assert.deepEqual(ticks.filter(t => t.kind === 'major').map(t => t.year), [1800, 1900]);
  assert.deepEqual(ticks.filter(t => t.kind === 'mid').map(t => t.year), [1850]);
});

test('timeRuler: between columns of different width the years follow each stretch', () => {
  // a lens squeezes the outer columns: 30 years over 30 px, then 30 years over 300 px
  const ticks = G.timeRuler([{ x: 0, year: 1890 }, { x: 30, year: 1920 }, { x: 330, year: 1950 }], { minGap: 5 });
  const at = y => ticks.find(t => t.year === y).x;
  assert.equal(at(1900), 10);
  assert.equal(at(1930), 130);
  assert.equal(at(1950), 330);
});

test('timeRuler: crowded decades are left out, fifties and centuries stay; years must rise', () => {
  const ticks = G.timeRuler([{ x: 0, year: 1700 }, { x: 40, year: 1900 }], { minGap: 6 });
  assert.deepEqual(ticks.map(t => t.year), [1700, 1750, 1800, 1850, 1900], 'decades 2 px apart are dropped');
  // a column whose year does not rise (an odd median) is skipped, not drawn backwards
  const odd = G.timeRuler([{ x: 0, year: 1800 }, { x: 50, year: 1790 }, { x: 100, year: 1900 }]);
  assert.ok(odd.every((t, i) => i === 0 || t.x > odd[i - 1].x && t.year > odd[i - 1].year));
  assert.deepEqual(G.timeRuler([]), []);
  assert.deepEqual(G.timeRuler([{ x: 0, year: 1900 }]), []);
});

test('pictureName: the view, the person and the day, safe for any file system', () => {
  const day = new Date(2026, 11, 21);
  assert.equal(G.pictureName('Anna Müller-Beispiel', 'tree', day), 'stammbaum-anna-mueller-beispiel-2026-12-21.png');
  assert.equal(G.pictureName('Jean-Luc O’Brien', 'lens', day), 'lupe-jean-luc-obrien-2026-12-21.png');
  assert.equal(G.pictureName('Ærø Straße', 'tree', day), 'stammbaum-aero-strasse-2026-12-21.png');
  assert.equal(G.pictureName('', 'tree', day), 'stammbaum-2026-12-21.png');
  assert.equal(G.pictureName('… / ?', 'lens', day), 'lupe-2026-12-21.png');
});

test('kinship.yours: a relationship as "your ...", with the right word for her and him', () => {
  const K = require('../resources/lang/kinship.js');
  assert.equal(K.yours('Urgroßmutter', 'F', 'de'), 'deine Urgroßmutter');
  assert.equal(K.yours('Großonkel', 'M', 'de'), 'dein Großonkel');
  assert.equal(K.yours('Kind', 'U', 'de'), 'dein Kind');
  assert.equal(K.yours('great-grandmother', 'F', 'en-GB'), 'your great-grandmother');
  assert.equal(K.yours('Tante', 'F', 'fr'), 'your Tante', 'any other language: English');
});

test('kinship in Spanish: the names a speaker would use, for her, for him and for someone whose sex is not known', () => {
  const K = require('../resources/lang/kinship.js');
  const blood = (u, d, sex = 'M', half = false) => K.name({ type: 'blood', u, d, sex, half }, 'es');
  // up and down the direct line
  assert.deepEqual([1, 2, 3, 4, 5].map(u => blood(u, 0)), ['Padre', 'Abuelo', 'Bisabuelo', 'Tatarabuelo', 'Trastatarabuelo']);
  assert.deepEqual([1, 2, 3, 4, 5].map(u => blood(u, 0, 'F')), ['Madre', 'Abuela', 'Bisabuela', 'Tatarabuela', 'Trastatarabuela']);
  assert.equal(blood(7, 0, 'F'), 'Antepasada de 7.ª generación');
  assert.deepEqual([1, 2, 3, 4, 5].map(d => blood(0, d, 'F')), ['Hija', 'Nieta', 'Bisnieta', 'Tataranieta', 'Chozna']);
  assert.equal(blood(0, 6), 'Descendiente de 6.ª generación');
  assert.equal(blood(1, 0, 'U'), 'Padre o madre');
  assert.equal(blood(0, 1, 'U'), 'Hijo o hija');
  assert.equal(blood(0, 0), 'La misma persona');
  // beside it
  assert.equal(blood(1, 1), 'Hermano');
  assert.equal(blood(1, 1, 'F', true), 'Media hermana');
  assert.equal(blood(1, 1, 'U', true), 'Medio hermano o media hermana');
  assert.deepEqual([2, 3, 4].map(u => blood(u, 1)), ['Tío', 'Tío abuelo', 'Tío bisabuelo']);
  assert.equal(blood(3, 1, 'F'), 'Tía abuela');
  assert.deepEqual([2, 3, 4].map(d => blood(1, d, 'F')), ['Sobrina', 'Sobrina nieta', 'Sobrina bisnieta']);
  assert.equal(blood(2, 2), 'Primo');
  assert.equal(blood(3, 3, 'F'), 'Prima segunda');
  assert.equal(blood(4, 4, 'U'), 'Primo tercero o prima tercera');
  assert.equal(blood(3, 2), 'Primo, una generación antes');
  assert.equal(blood(2, 4, 'F'), 'Prima, 2 generaciones después');
  assert.equal(blood(12, 12), 'Primo de 11.º grado');
  // by marriage
  assert.equal(K.name({ type: 'partner', sex: 'F', married: true }, 'es'), 'Esposa');
  assert.equal(K.name({ type: 'partner', sex: 'M', married: false }, 'es-ES'), 'Pareja');
  assert.equal(K.name({ type: 'parentInLaw', sex: 'F' }, 'es'), 'Suegra');
  assert.equal(K.name({ type: 'siblingInLaw', sex: 'M' }, 'es'), 'Cuñado');
  assert.equal(K.name({ type: 'stepParent', sex: 'F' }, 'es'), 'Madrastra');
  assert.equal(K.name({ type: 'childInLaw', sex: 'F' }, 'es'), 'Nuera');
  assert.equal(K.name({ type: 'childInLaw', sex: 'M' }, 'es'), 'Yerno');
  assert.equal(K.name({ type: 'byMarriage', blood: { type: 'blood', u: 2, d: 1, sex: 'F' } }, 'es'), 'Tía (por matrimonio)');
  assert.equal(K.name({ type: 'of', who: { sex: 'M', married: true }, blood: { type: 'blood', u: 2, d: 2, sex: 'F' }, label: 'Ana' }, 'es'), 'Esposo de la prima Ana');
  assert.equal(K.name({ type: 'of', who: { sex: 'F', married: false }, blood: { type: 'blood', u: 1, d: 1, sex: 'M' }, label: 'Luis' }, 'es'), 'Pareja del hermano Luis');
  assert.equal(K.name({ type: 'partnersRelative', blood: { type: 'blood', u: 1, d: 1, sex: 'F' }, who: { sex: 'M', married: true }, label: 'Luis' }, 'es'), 'Hermana del esposo Luis');
  assert.equal(K.name({ type: 'married' }, 'es'), 'Parentesco por matrimonio');
  // "your …"
  assert.equal(K.yours('Tía abuela', 'F', 'es'), 'tu tía abuela');
  assert.equal(K.yours('Bisabuelo', 'M', 'es'), 'tu bisabuelo');
});

test('who is on the map: the direct line, with its brothers and sisters, and the rest faint around it', () => {
  // sideBranches: ME with parents, grandparents, a brother, an aunt (TA) with family, in-laws
  const model = sideBranches();
  const line = G.directLine(model, 'ME');
  const everyone = [...model.people.keys()].sort();
  // ME's sister SI and half-brother HB (the father's other family), the father's sister TA;
  // not their partners or children, and nobody from the partner's side
  const sibs = ['HB', 'SI', 'TA'];

  const alone = G.scope(model, 'ME', { siblings: false, surround: false });
  assert.deepEqual([...alone.net.people.keys()].sort(), [...line].sort(), 'only the direct line');
  assert.equal(alone.around.size, 0);

  const withSibs = G.scope(model, 'ME', { siblings: true, surround: false });
  assert.deepEqual([...withSibs.net.people.keys()].sort(), [...line, ...sibs].sort(), 'the line and its brothers and sisters, nobody else');
  assert.equal(withSibs.around.size, 0);

  const around = G.scope(model, 'ME', { siblings: false, surround: true });
  assert.deepEqual([...around.net.people.keys()].sort(), everyone, 'everyone is on the map');
  assert.deepEqual([...around.around].sort(), everyone.filter(id => !line.has(id)), 'faint: all but the direct line');

  const both = G.scope(model, 'ME', { siblings: true, surround: true });
  assert.deepEqual([...both.net.people.keys()].sort(), everyone);
  assert.deepEqual([...both.around].sort(), everyone.filter(id => !line.has(id) && !sibs.includes(id)), 'the brothers and sisters are not faint');
  assert.ok([...line].every(id => !both.around.has(id)), 'nobody of the direct line is ever faint');
});

/* ---------- a person's details, fetched when someone looks ---------- */

test('once: what is asked for is fetched once, also when asked again before it arrived', async () => {
  const asked = [];
  const store = G.once(id => { asked.push(id); return new Promise(resolve => setTimeout(() => resolve({ id, n: asked.length }), 5)); });
  assert.equal(store.has('I1'), false);
  assert.equal(store.peek('I1'), undefined);
  const [a, b] = await Promise.all([store.get('I1'), store.get('I1')]);
  assert.equal(a, b, 'two askings under way share one answer');
  assert.deepEqual(await store.get('I1'), { id: 'I1', n: 1 });
  await store.get('I2');
  assert.deepEqual(asked, ['I1', 'I2']);
  assert.equal(store.has('I1'), true);
  assert.deepEqual(store.peek('I2'), { id: 'I2', n: 2 });
});

test('once: a failure is not kept, the next asking tries again', async () => {
  let tries = 0;
  const store = G.once(async id => { tries++; if (tries === 1) throw new Error('no connection'); return { id }; });
  await assert.rejects(store.get('I1'), /no connection/);
  assert.equal(store.has('I1'), false);
  assert.deepEqual(await store.get('I1'), { id: 'I1' });
  assert.equal(tries, 2);
});

test('once: a fetcher that throws instead of failing politely is a failure like any other', async () => {
  let tries = 0;
  const store = G.once(id => { tries++; if (tries === 1) throw new TypeError('not a promise at all'); return Promise.resolve({ id }); });
  await assert.rejects(store.get('I1'), /not a promise/);
  assert.deepEqual(await store.get('I1'), { id: 'I1' });
});

test('addDetails: a person\'s notes and events and their marriages\' events join what the map already has', () => {
  const model = G.buildModel({
    people: [{ id: 'A', label: 'Anna', famc: '', fams: ['F1'] }, { id: 'B', label: 'Bert', famc: '', fams: ['F1'] }],
    families: [{ id: 'F1', husband: 'B', wife: 'A', children: [], marriage: { year: 1902 } }],
  });
  const anna = model.people.get('A');
  assert.equal(G.detailed(anna), false);
  G.addDetails(model, {
    person: { id: 'A', label: 'Anna', famc: '', fams: ['F1'], notes: ['Eine Notiz.'], events: [{ tag: 'BIRT', notes: [] }], media: ['M1'] },
    families: [{ id: 'F1', husband: 'B', wife: 'A', children: [], marriage: { year: 1902 }, events: [{ tag: 'MARR', notes: [] }] }, { id: 'F9', husband: 'X', wife: 'A', children: [] }],
    sources: { S1: 'Kirchenbuch Eichental' },
  });
  assert.deepEqual(model.sources, { S1: 'Kirchenbuch Eichental' }, 'the names of the sources they cite come along');
  assert.equal(model.people.get('A'), anna, 'the same person the map holds, not a copy');
  assert.deepEqual(anna.notes, ['Eine Notiz.']);
  assert.equal(anna.events.length, 1);
  assert.equal(G.detailed(anna), true);
  assert.equal(model.families.get('F1').events.length, 1);
  assert.equal(model.families.has('F9'), false, 'a family the map does not have stays out');
  assert.equal(G.detailed(model.people.get('B')), false);
  G.addDetails(model, { person: { id: 'I404' }, families: [] });
});

/* ---------- stories on the map ---------- */

const STORY = {
  schluessel: 'der-brief', titel: 'Der Brief',
  personen: [{ id: 'V', rolle: 'haupt' }, { id: 'M', rolle: 'neben' }, { id: 'GV', rolle: 'genannt' }],
  kanten: ['GV>V', 'V=M'],
};
const OTHER = { schluessel: 'das-haus', titel: 'Das Haus', personen: [{ id: 'V', rolle: 'neben' }, { id: 'K', rolle: 'haupt' }], kanten: ['V>K'] };

test('storyIndex: the stories of each person with their role, and of each link', () => {
  const index = G.storyIndex([STORY, OTHER]);
  assert.deepEqual(index.byPerson.get('V').map(e => [e.story.schluessel, e.rolle]), [['der-brief', 'haupt'], ['das-haus', 'neben']]);
  assert.deepEqual(index.byPerson.get('K').map(e => e.story.schluessel), ['das-haus']);
  assert.equal(index.byPerson.has('X'), false);
  assert.deepEqual(index.byLink.get('GV>V').map(s => s.schluessel), ['der-brief']);
  assert.deepEqual(index.byLink.get('V=M').map(s => s.schluessel), ['der-brief']);
  assert.deepEqual(index.byLink.get('V>K').map(s => s.schluessel), ['das-haus']);
  assert.equal(G.storyIndex([]).byPerson.size, 0);
});

test('storyKeep: a story\'s people, the ends of its links, and the way from the anchor to each of them', () => {
  const model = sideBranches();
  const keep = G.storyKeep(model, 'ME', { personen: [{ id: 'NE', rolle: 'haupt' }, { id: 'XX', rolle: 'genannt' }, { id: 'I404', rolle: 'neben' }], kanten: ['PV>PB'] });
  // the nephew through the sister and a parent; the partner's father and brother through the partner; XX is not connected
  for (const id of ['NE', 'SI', 'ME', 'PA', 'PV', 'PB', 'XX']) assert.ok(keep.has(id), id);
  assert.ok(keep.has('VA') || keep.has('MU'), 'a parent of both');
  for (const id of ['TA', 'HB', 'SG', 'KI', 'GV', 'I404']) assert.ok(!keep.has(id), id);
  assert.deepEqual([...G.storyKeep(model, 'ME', null)], []);
});

test('who is on the map with a story: the two switches work as ever, the story\'s people and the way to them stay', () => {
  const model = sideBranches();
  const also = G.storyKeep(model, 'ME', { personen: [{ id: 'NE', rolle: 'haupt' }], kanten: [] });
  const line = G.directLine(model, 'ME');
  const alone = G.scope(model, 'ME', { siblings: false, surround: false, also });
  assert.deepEqual([...alone.net.people.keys()].sort(), [...new Set([...line, ...also])].sort());
  assert.ok(alone.net.people.has('NE') && alone.net.people.has('SI') && !alone.net.people.has('TA'));
  const withSibs = G.scope(model, 'ME', { siblings: true, surround: false, also });
  assert.ok(withSibs.net.people.has('TA') && withSibs.net.people.has('NE'));
  const around = G.scope(model, 'ME', { siblings: false, surround: true, also });
  assert.equal(around.net.people.size, model.people.size);
  assert.ok(!around.around.has('NE') && around.around.has('TA'), 'the story\'s people are not the surroundings');
});

test('storyRelated: the stories to read on with, in the order given, only those on the map, a few', () => {
  const third = { ...OTHER, schluessel: 'der-weg', titel: 'Der Weg' };
  const fourth = { ...OTHER, schluessel: 'der-markt', titel: 'Der Markt' };
  const all = [{ ...STORY, verwandt: ['der-weg', 'nicht-dabei', 'das-haus', 'der-brief', 'der-markt'] }, OTHER, third, fourth];
  assert.deepEqual(G.storyRelated(all, all[0], 3).map(s => s.schluessel), ['der-weg', 'das-haus', 'der-markt']);
  assert.deepEqual(G.storyRelated(all, all[0], 2).map(s => s.schluessel), ['der-weg', 'das-haus']);
  assert.deepEqual(G.storyRelated(all, OTHER, 3), [], 'none given');
  assert.deepEqual(G.storyRelated(all, null, 3), []);
});

test('storyIndex: how many stories someone is the main person of', () => {
  const index = G.storyIndex([STORY, OTHER, { ...STORY, schluessel: 'noch-einer' }]);
  assert.equal(index.main('V'), 2);
  assert.equal(index.main('K'), 1);
  assert.equal(index.main('M'), 0);
  assert.equal(index.main('X'), 0);
});

test('storyShade: the main people full, those beside them half, everyone else pale', () => {
  const shade = G.storyShade(STORY);
  assert.equal(shade.person('V'), 'full');
  assert.equal(shade.person('M'), 'half');
  assert.equal(shade.person('GV'), 'pale', 'someone only mentioned stays pale');
  assert.equal(shade.person('K'), 'pale');
  assert.deepEqual(shade.people, ['V', 'M']);
});

test('storyShade: a link the story names is full, one between two of its people half, any other pale', () => {
  const shade = G.storyShade({ ...STORY, kanten: ['GV>V'] });
  assert.equal(shade.child('GV', 'V'), 'full');
  assert.equal(shade.child('V', 'GV'), 'pale', 'parent and child are not the same way round');
  assert.equal(shade.couple('V', 'M'), 'half', 'both are in the story, the link is not named');
  assert.equal(shade.child('V', 'K'), 'pale');
  const named = G.storyShade(STORY);
  assert.equal(named.couple('V', 'M'), 'full');
  assert.equal(named.couple('M', 'V'), 'full', 'a couple reads the same from both sides');
});

test('storyShade: a story with nobody at its centre frames whoever it names', () => {
  assert.deepEqual(G.storyShade({ schluessel: 'x', personen: [{ id: 'GV', rolle: 'genannt' }], kanten: [] }).people, ['GV']);
  assert.deepEqual(G.storyShade({ schluessel: 'x' }).people, []);
});

test('frame: the camera that shows a group of people, never closer than the tree usually is', () => {
  const opts = { cardW: 200, cardH: 60, min: 0.15, max: 1 };
  const one = G.frame([{ x: 300, y: 100 }], 1000, 600, opts);
  assert.deepEqual(one, { x: 300, y: 100, zoom: 1 });
  const wide = G.frame([{ x: 0, y: 0 }, { x: 3000, y: 200 }], 1000, 600, opts);
  assert.equal(wide.x, 1500);
  assert.equal(wide.y, 100);
  near(wide.zoom, 1000 * 0.8 / 3200, 'the width decides');
  const tall = G.frame([{ x: 0, y: 0 }, { x: 0, y: 2940 }], 1000, 600, opts);
  near(tall.zoom, 600 * 0.8 / 3000, 'the height decides');
  assert.equal(G.frame([{ x: 0, y: 0 }, { x: 0, y: 99999 }], 1000, 600, opts).zoom, 0.15, 'not further out than the tree allows');
  assert.equal(G.frame([], 1000, 600, opts), null);
});

test('frame: with columns spread apart, the middle is the middle on screen', () => {
  // columns 100 apart in the world, on screen the second gap is three times as wide
  const xs = { x: v => (v <= 100 ? v : 100 + (v - 100) * 3), inv: f => (f <= 100 ? f : 100 + (f - 100) / 3) };
  const cam = G.frame([{ x: 0, y: 0 }, { x: 200, y: 0 }], 2000, 600, { cardW: 0, cardH: 0, min: 0.1, max: 1, xs });
  near(xs.x(cam.x), 200, 'half of 0..400 on screen');
});

test('yearX: where a year lies on the ruler, also before the first and after the last column', () => {
  const columns = [{ x: 0, year: 1890 }, { x: 30, year: 1920 }, { x: 330, year: 1950 }];
  assert.equal(G.yearX(columns, 1900), 10);
  assert.equal(G.yearX(columns, 1935), 180);
  assert.equal(G.yearX(columns, 1950), 330);
  assert.equal(G.yearX(columns, 1880), -10, 'earlier: on with the first stretch');
  assert.equal(G.yearX(columns, 1960), 430, 'later: on with the last stretch');
  assert.equal(G.yearX([{ x: 0, year: 1900 }], 1900), null, 'one column is no ruler');
  // a column whose year does not rise is skipped, as on the ruler itself
  assert.equal(G.yearX([{ x: 0, year: 1800 }, { x: 50, year: 1790 }, { x: 100, year: 1900 }], 1850), 50);
});

test('chartUrl keeps the story in the address while one is shown', () => {
  assert.equal(G.chartUrl('/tree/t/stammbaum/__XREF__', 'I12', 'tree', 'https://x.test/a', 'der-brief'), '/tree/t/stammbaum/I12?ansicht=baum&geschichte=der-brief');
  assert.equal(G.chartUrl('/tree/t/stammbaum/__XREF__', 'I12', 'tree', 'https://x.test/a', ''), '/tree/t/stammbaum/I12?ansicht=baum');
});

/* ---------- what stands behind a person: chains of evidence, notes, citations ---------- */

const CHAIN = [
  'K7. Anna Muster ist die Tochter des Müllers Karl Muster aus Lindenau.',
  'Status: BELEG · Stand: 20.12.2026 · Commit(s): 0a1b2c3, 4d5e6f7',
  'Personen: Anna Muster @I2@, Karl Muster @I3@',
  'Glieder:',
  '1. Taufregister Lindenau 1902, S. 14 Nr. 5 (@S4@) — Faksimile: `scratchpad/urkunden/lindenau/1902-taufe.jpg`',
  '   Sagt wörtlich: „Anna, Tochter des Müllers Karl Muster“',
  '2. Heiratseintrag 1925 Nr. 3 (@S5@) — Faksimile: keines',
  'Verbindung: Vater, Beruf und Ort stimmen in beiden Einträgen überein.',
  'Verworfen: Eine zweite Anna Muster, geboren 1903 in Rosenau,',
  'ist die Tochter eines Schmieds.',
  'Würde kippen, wenn: ein zweiter Müller Karl Muster in Lindenau auftaucht.',
].join('\n');

test('chainOf: the claim, the status, the people and the sections of a chain of evidence', () => {
  const c = G.chainOf({ key: 'K7', text: CHAIN });
  assert.equal(c.key, 'K7');
  assert.equal(c.claim, 'Anna Muster ist die Tochter des Müllers Karl Muster aus Lindenau.');
  assert.deepEqual(c.status, { kind: 'proven', more: '' });
  assert.equal(c.asOf, '20.12.2026');
  assert.deepEqual(c.people, ['I2', 'I3']);
  assert.deepEqual(c.sections.map(s => s.label), ['Glieder', 'Verbindung', 'Verworfen', 'Würde kippen, wenn']);
  assert.equal(c.sections[0].items.length, 2, 'the numbered links, each with the lines that continue it');
  assert.equal(c.sections[0].items[0], 'Taufregister Lindenau 1902, S. 14 Nr. 5 (@S4@) — Faksimile: `scratchpad/urkunden/lindenau/1902-taufe.jpg`\nSagt wörtlich: „Anna, Tochter des Müllers Karl Muster“');
  assert.deepEqual(c.sections[1].items, ['Vater, Beruf und Ort stimmen in beiden Einträgen überein.']);
  assert.deepEqual(c.sections[2].items, ['Eine zweite Anna Muster, geboren 1903 in Rosenau,\nist die Tochter eines Schmieds.'], 'a line without a label goes on with the section');
});

test('chainOf: the four status words the research tools read, with what is added to them', () => {
  const status = line => G.chainOf({ key: 'K1', text: `K1. X.\n${line}` }).status;
  assert.deepEqual(status('Status: INDIZ (stark) · Stand: 1.1.2026'), { kind: 'indication', more: '(stark)' });
  assert.deepEqual(status('Status: WIDERLEGT'), { kind: 'refuted', more: '' });
  assert.deepEqual(status('Status: OFFEN · Stand: 1.1.2026'), { kind: 'open', more: '' });
  assert.deepEqual(status('Status: etwas anderes'), { kind: '', more: 'etwas anderes' });
  assert.deepEqual(G.chainOf({ key: 'K1', text: 'K1. X.' }).status, { kind: '', more: '' }, 'a chain without the line');
});

test('chainOf: a chain written in the words of another language pack reads the same', () => {
  const es = G.chainOf({ key: 'K7', text: [
    'K7. Ana es la hija del molinero Carlos.',
    'Estado: DOCUMENTADO (firme) · Fecha: 20.12.2026 · Commit(s): 0a1b2c3',
    'Personas: Ana Ejemplo @I2@, Carlos Ejemplo @I3@',
    'Eslabones:',
    '1. Registro de bautismos 1902 (@S4@)',
    '   Dice literalmente: «Ana, hija del molinero Carlos»',
    'Caería si: aparece un segundo molinero Carlos.',
  ].join('\n') });
  assert.deepEqual(es.status, { kind: 'proven', more: '(firme)' });
  assert.equal(es.asOf, '20.12.2026');
  assert.deepEqual(es.people, ['I2', 'I3']);
  assert.deepEqual(es.sections.map(s => s.label), ['Eslabones', 'Caería si']);
  const en = G.chainOf({ key: 'K1', text: 'K1. X.\nStatus: CLUE · As of: 1.1.2026\nPeople: @I1@\nLinks:\n1. a' });
  assert.deepEqual([en.status.kind, en.asOf, en.people, en.sections.map(s => s.label)], ['indication', '1.1.2026', ['I1'], ['Links']]);
  for (const [word, kind] of [['REFUTADO', 'refuted'], ['ABIERTO', 'open'], ['INDICIO', 'indication'], ['DISPROVEN', 'refuted'], ['OPEN', 'open'], ['DOCUMENTED', 'proven']]) {
    assert.equal(G.chainOf({ key: 'K1', text: `K1. X.\nEstado: ${word}` }).status.kind, kind, word);
  }
});

test('chainOf: a text that is no chain is one section of plain lines under its first line', () => {
  const c = G.chainOf({ key: 'K9', text: 'Nur ein Satz.\nUnd noch einer.' });
  assert.equal(c.claim, 'Nur ein Satz.');
  assert.deepEqual(c.sections, [{ label: '', items: ['Und noch einer.'] }]);
});

test('richText: people become links, sources are collected, paths of the research folder go', () => {
  const label = id => ({ I2: 'Anna Muster', I3: 'Karl Muster' })[id] || '';
  const r = G.richText('Taufe (@S4@) — Faksimile: `scratchpad/urkunden/x/1902.jpg`; Kind: Anna Muster @I2@, Vater @I3@ und @I99@.', label);
  assert.deepEqual(r.sources, ['S4']);
  assert.deepEqual(r.parts, [
    { text: 'Taufe; Kind: ' },
    { person: 'I2', text: 'Anna Muster' },
    { text: ', Vater ' },
    { person: 'I3', text: 'Karl Muster' },
    { text: ' und .' },
  ], 'the name before a reference becomes the link; a reference to someone unknown goes');
});

test('richText: a doubled @, a word in backticks, a path without a label', () => {
  const r = G.richText('Siehe @@S4@@ und `K12`, Bild `scratchpad/a/b.jpg`.', () => '');
  assert.deepEqual(r.sources, ['S4']);
  assert.equal(r.parts.map(p => p.text).join(''), 'Siehe und K12, Bild.');
});

test('noteHead: a note that opens with a word in capitals carries it as its heading', () => {
  assert.deepEqual(G.noteHead('ERINNERUNG (Georg, 22.12.2026): Der Vater erzählte es so.'), { head: 'ERINNERUNG (Georg, 22.12.2026)', body: 'Der Vater erzählte es so.' });
  assert.deepEqual(G.noteHead('ÜBERHOLT am 26.12.2026: Sterbeort Lindenau.\nZweite Zeile.'), { head: 'ÜBERHOLT am 26.12.2026', body: 'Sterbeort Lindenau.\nZweite Zeile.' });
  assert.deepEqual(G.noteHead('NACHTRAG 22.12.2026 [INDIZ]: Ein Foto.'), { head: 'NACHTRAG 22.12.2026 [INDIZ]', body: 'Ein Foto.' });
  assert.deepEqual(G.noteHead('Sohn von Karl: so die Familie.'), { head: '', body: 'Sohn von Karl: so die Familie.' }, 'an ordinary sentence has none');
  assert.deepEqual(G.noteHead('WIDERLEGT'), { head: '', body: 'WIDERLEGT' }, 'without a colon nothing is cut');
});

test('evidence: the sources of a record, the best first and otherwise as the record names them, each with where it is cited', () => {
  const p = { cited: [
    { source: 'S3', quay: 2, page: '', at: 'Geburt' },
    { source: 'S1', quay: 3, page: 'S. 41', at: '' },
    { source: 'S3', quay: 3, page: 'Brief vom 4.10.', at: 'Tod' },
    { source: 'S3', quay: 3, page: 'Brief vom 4.10.', at: 'Tod' },
    { source: 'S2', quay: -1, page: '', at: 'Name' },
  ], fams: ['F1'] };
  const families = new Map([['F1', { events: [{ label: 'Heirat', sources: [{ source: 'S1', quay: 3, page: 'Nr. 9' }] }] }]]);
  assert.deepEqual(G.evidence(p, families), [
    { source: 'S3', quay: 3, uses: [{ at: 'Geburt', page: '', quay: 2 }, { at: 'Tod', page: 'Brief vom 4.10.', quay: 3 }] },
    { source: 'S1', quay: 3, uses: [{ at: '', page: 'S. 41', quay: 3 }, { at: 'Heirat', page: 'Nr. 9', quay: 3 }] },
    { source: 'S2', quay: -1, uses: [{ at: 'Name', page: '', quay: -1 }] },
  ], 'a citation that stands twice counts once');
  assert.deepEqual(G.evidence({}, new Map()), []);
});

test('addDetails: the facsimiles that lie at the sources are kept, person after person', () => {
  const model = G.buildModel(raw([person('I1'), person('I2')], []));
  G.addDetails(model, { person: { id: 'I1' }, families: [], sources: { S1: 'Taufregister' }, sourceMedia: { S1: ['M1'] } });
  G.addDetails(model, { person: { id: 'I2' }, families: [], sources: {}, sourceMedia: [] });
  G.addDetails(model, { person: { id: 'I2' }, families: [], sources: { S2: 'Brief' }, sourceMedia: { S2: ['M2', 'M3'] } });
  assert.deepEqual(model.sourceMedia, { S1: ['M1'], S2: ['M2', 'M3'] });
});

// Far up, beyond the strict pedigree, people are fitted in next to whom they are linked to. A couple
// there can end up with her above him while his parents stand above her father: their lines cross,
// although one exchange (her father above his parents, or the couple the other way round) frees them.
function farCouple(withHerMother) {
  const people = [], families = [];
  const p = (id, sex) => { people.push(person(id, id, 'X', { sex })); return id; };
  const couple = (id, h, w, kids) => families.push(family(id, h && p(h, 'M'), w && p(w, 'F'), kids));
  p('R', 'M');
  couple('F1', 'P', 'Pw', ['R']);          // parents
  couple('F2', 'G', 'Gw', ['P']);          // grandparents
  couple('F3', 'GG', 'GGw', ['G']);        // great-grandparents: the last of the strict pedigree
  couple('F4', 'HE', 'SHE', ['GG']);       // the couple far up
  couple('F5', 'HISF', 'HISM', ['HE']);    // his parents, each with parents of their own
  couple('F6', 'HERF', withHerMother ? 'HERM' : '', ['SHE']); // her father (and mother)
  couple('F7', 'A1', 'A2', ['HISF']);
  couple('F8', 'A3', 'A4', ['HISM']);
  couple('F9', 'B1', 'B2', ['GGw']);       // another branch beside them
  return raw(people, families, 'R');
}

test('layout: far ancestors are untangled, the parents of a couple stand as the couple stands', () => {
  for (const withHerMother of [false, true]) {
    const { m, pos } = layoutOf(farCouple(withHerMother));
    const stats = G.layoutStats(m, pos, 'parent');
    assert.equal(stats.crossings, 0, `her mother ${withHerMother}: ${[...pos].filter(([id]) => /^H|SHE/.test(id)).map(([id, q]) => `${id} ${q.x / 300}/${Math.round(q.y)}`).join(', ')}`);
    // couples still stand next to each other, nobody between them
    for (const f of m.families.values()) {
      if (!f.husband || !f.wife) continue;
      const between = [...pos].filter(([id, q]) => q.x === pos.get(f.husband).x && id !== f.husband && id !== f.wife
        && (q.y - pos.get(f.husband).y) * (q.y - pos.get(f.wife).y) < 0);
      assert.deepEqual(between.map(([id]) => id), [], `${f.id}: somebody between the couple`);
    }
  }
});

test('layout: exchanging neighbours takes out crossings as they are drawn, and nothing else changes for the worse', () => {
  let withIt = 0, without = 0;
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
    const data = randomTree(seed, 6);
    const m = G.buildModel(data);
    const a = G.analyse(m, data.anchor);
    const plain = G.layout(m, a.gen, { rowY: ROW, colX: 300, root: data.anchor, untangle: false });
    const pos = G.layout(m, a.gen, { rowY: ROW, colX: 300, root: data.anchor });
    const before = G.drawnCrossings(m, plain), after = G.drawnCrossings(m, pos);
    assert.ok(after <= before, `seed ${seed}: crossings ${after} vs ${before}`);
    withIt += after; without += before;
    // nobody overlaps, and the anchor's own pedigree stands where it stood
    const byCol = new Map();
    for (const [id, q] of pos) { if (!byCol.has(q.x)) byCol.set(q.x, []); byCol.get(q.x).push(q.y); }
    for (const ys of byCol.values()) {
      ys.sort((p, q) => p - q);
      for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= ROW - 1e-6, `seed ${seed}: two people ${ys[i] - ys[i - 1]} apart`);
    }
    const own = m.families.get(m.people.get(data.anchor).famc);
    for (const id of [data.anchor, own && own.husband, own && own.wife].filter(Boolean)) near(pos.get(id).y, plain.get(id).y, `seed ${seed}: ${id} moved`);
  }
  assert.ok(withIt < without * 0.8, `crossings as drawn over twelve random trees: ${withIt} with the exchanges, ${without} without`);
});

// What the eye sees. A family's lines meet in one hub between its parents and run from there to each
// child: two families cross where their hubs stand one way round and two of their children the other
// (or two of their parents). Counting each parent-child link as a line of its own, as the sweeps do,
// counts a couple with several children as crossing itself.
test('drawnCrossings counts the lines as they are drawn: a family does not cross itself', () => {
  const people = ['F', 'M', 'K1', 'K2', 'K3', 'G', 'H', 'L1', 'L2'].map(id => person(id, id, 'X'));
  const m = G.buildModel(raw(people, [family('A', 'F', 'M', ['K1', 'K2', 'K3']), family('B', 'G', 'H', ['L1', 'L2'])], 'K1'));
  const at = rows => new Map(Object.entries(rows).map(([id, [c, r]]) => [id, { x: c * 300, y: r * ROW }]));
  // two couples one above the other, their children in the same order: nothing crosses
  const tidy = at({ F: [0, 0], M: [0, 1], G: [0, 2], H: [0, 3], K1: [1, 0], K2: [1, 1], K3: [1, 2], L1: [1, 3], L2: [1, 4] });
  assert.equal(G.drawnCrossings(m, tidy), 0);
  assert.ok(G.layoutStats(m, tidy, 'parent').crossings > 0, 'the count link by link sees crossings here');
  // one child of the lower couple above the children of the upper one: its line crosses their three
  const one = at({ F: [0, 0], M: [0, 1], G: [0, 2], H: [0, 3], L1: [1, 0], K1: [1, 1], K2: [1, 2], K3: [1, 3], L2: [1, 4] });
  assert.equal(G.drawnCrossings(m, one), 3);
  // a stranger between a couple: her line to the hub crosses one of theirs
  const between = at({ F: [0, 0], G: [0, 1], M: [0, 2], H: [0, 3], K1: [1, 0], K2: [1, 1], K3: [1, 2], L1: [1, 3], L2: [1, 4] });
  assert.equal(G.drawnCrossings(m, between), 1);
});

// The tree draws a family's lines whole as long as they run through the view, also when the people
// at their ends are outside it: a long line from parents far above must not vanish when they leave.
test('inView: a family whose people lie around the view still runs through it', () => {
  const w = 800, h = 600, margin = 100;
  const at = (x, y) => ({ x, y });
  assert.equal(G.inView([at(400, 300)], w, h, margin), true, 'a person in the view');
  assert.equal(G.inView([at(300, -900), at(600, 1500)], w, h, margin), true, 'parents above, the child below: the line crosses the view');
  assert.equal(G.inView([at(-500, 300), at(1500, 320)], w, h, margin), true, 'left and right of it');
  assert.equal(G.inView([at(300, -900), at(600, -400)], w, h, margin), false, 'all of them above');
  assert.equal(G.inView([at(1200, 100), at(1500, 500)], w, h, margin), false, 'all of them to the right');
  assert.equal(G.inView([at(850, 650)], w, h, margin), true, 'inside the margin');
  assert.equal(G.inView([], w, h, margin), false, 'nobody');
});

// Three families in one gap, as a real tree had them: a father above (H), a father below him (S) and
// a couple below (P), each with one child lower down. H and S share heights, S and P share heights,
// H and P do not. The lines are free of crossings with P on the left lane, S right of it and H right
// of S. Comparing only neighbours of a top-down list never compares S with P once H stands between.
test('laneTracks: a family between two others does not hide what those two cost each other', () => {
  const fams = [fam('H', [105], [308]), fam('S', [282], [485]), fam('P', [460, 635], [660])];
  const lanes = G.laneTracks(fams);
  assert.equal(G.laneCrossings(fams, lanes), 0);
  assert.ok(lanes.get('P').lane < lanes.get('S').lane && lanes.get('S').lane < lanes.get('H').lane, JSON.stringify([...lanes]));
});

// Against the order of the neighbours' swaps (the way before 30 December 2026) and against the best
// order there is, tried out in full, on many small gaps.
test('laneTracks: fewer crossings than swapping neighbours, and close to the best there is', () => {
  const spanOf = f => { const ys = [...f.parents, ...f.kids]; return [Math.min(...ys), Math.max(...ys)]; };
  const inside = (y, [a, b]) => y > a && y < b;
  const pair = (a, b) => a.kids.filter(y => inside(y, spanOf(b))).length + b.parents.filter(y => inside(y, spanOf(a))).length;
  // crossings of an order: everybody left of everybody after them whose lines share heights
  const crossings = order => {
    let n = 0;
    for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) n += pair(order[i], order[j]);
    return n;
  };
  const swapped = fams => {
    const order = [...fams].sort((a, b) => Math.min(...a.parents) - Math.min(...b.parents) || (a.id < b.id ? -1 : 1));
    for (let changed = true, rounds = 0; changed && rounds < order.length * order.length; rounds++) {
      changed = false;
      for (let i = 0; i + 1 < order.length; i++) {
        if (pair(order[i + 1], order[i]) < pair(order[i], order[i + 1])) { [order[i], order[i + 1]] = [order[i + 1], order[i]]; changed = true; }
      }
    }
    return crossings(order);
  };
  const best = fams => {
    let least = Infinity;
    (function permute(rest, order) {
      if (!rest.length) { least = Math.min(least, crossings(order)); return; }
      rest.forEach((f, i) => permute([...rest.slice(0, i), ...rest.slice(i + 1)], [...order, f]));
    })(fams, []);
    return least;
  };
  let seed = 7;
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  let now = 0, before = 0, optimum = 0, lanesNow = 0;
  for (let round = 0; round < 300; round++) {
    const fams = [];
    for (let i = 0; i < 3 + rnd(4); i++) {
      const top = rnd(12) * 100;
      const parents = rnd(3) ? [top, top + 100 * (1 + rnd(3))] : [top];
      const kids = Array.from({ length: 1 + rnd(3) }, () => top - 300 + rnd(9) * 100 + 50);
      fams.push(fam('f' + i, parents, kids));
    }
    const lanes = G.laneTracks(fams);
    const got = G.laneCrossings(fams, lanes);
    // families whose lines share heights never share a lane
    for (const a of fams) for (const b of fams) {
      if (a === b) continue;
      const [sa, sb] = [spanOf(a), spanOf(b)];
      if (sa[0] < sb[1] && sb[0] < sa[1]) assert.notEqual(lanes.get(a.id).lane, lanes.get(b.id).lane, `round ${round}: ${a.id} and ${b.id} on one lane`);
    }
    now += got; before += swapped(fams); optimum += best(fams); lanesNow += lanes.get(fams[0].id).lanes;
  }
  assert.ok(now < before, `crossings over 300 gaps: ${now} now, ${before} with the neighbours' swaps`);
  assert.ok(now <= optimum * 1.05, `crossings over 300 gaps: ${now} now, ${optimum} at best`);
});

// After the exchanges a block is carried past several neighbours and stays where its families cross
// least: two blocks that would have to pass a third one are never freed by swapping neighbours alone.
test('layout: carrying a block past several neighbours takes out more crossings than swapping neighbours', () => {
  let carried = 0, swapped = 0;
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
    const data = randomTree(seed, 6);
    const m = G.buildModel(data);
    const a = G.analyse(m, data.anchor);
    const only = G.layout(m, a.gen, { rowY: ROW, colX: 300, root: data.anchor, sift: false });
    const pos = G.layout(m, a.gen, { rowY: ROW, colX: 300, root: data.anchor });
    const before = G.drawnCrossings(m, only), after = G.drawnCrossings(m, pos);
    assert.ok(after <= before, `seed ${seed}: crossings ${after} vs ${before}`);
    carried += after; swapped += before;
    const byCol = new Map();
    for (const [id, q] of pos) { if (!byCol.has(q.x)) byCol.set(q.x, []); byCol.get(q.x).push([q.y, id]); }
    for (const list of byCol.values()) {
      list.sort((p, q) => p[0] - q[0]);
      for (let i = 1; i < list.length; i++) assert.ok(list[i][0] - list[i - 1][0] >= ROW - 1e-6, `seed ${seed}: two people ${list[i][0] - list[i - 1][0]} apart`);
    }
    // couples that stood next to each other still do, and the anchor's own pedigree stands where it stood
    for (const f of m.families.values()) {
      if (!f.husband || !f.wife || only.get(f.husband).x !== only.get(f.wife).x) continue;
      if (Math.abs(only.get(f.husband).y - only.get(f.wife).y) > ROW + 1e-6) continue;
      const list = byCol.get(pos.get(f.husband).x).map(e => e[1]);
      assert.equal(Math.abs(list.indexOf(f.husband) - list.indexOf(f.wife)), 1, `seed ${seed}: ${f.id} was torn apart`);
    }
    const own = m.families.get(m.people.get(data.anchor).famc);
    for (const id of [data.anchor, own && own.husband, own && own.wife].filter(Boolean)) near(pos.get(id).y, only.get(id).y, `seed ${seed}: ${id} moved`);
  }
  assert.ok(carried < swapped * 0.9, `crossings as drawn over twelve random trees: ${carried} carried, ${swapped} with swaps only`);
});
