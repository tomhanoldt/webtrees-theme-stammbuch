'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { pedigreeLayout } = require('../resources/js/pedigree-layout.js');

const W = 240;
const H = 80;
const GAP = 8;
const COL = 32;

// Boxes keyed by Sosa-Stradonitz number, all the same size unless given.
function boxes(sosas, size = { w: W, h: H }) {
  const out = {};
  for (const s of sosas) out[s] = { ...size };
  return out;
}

function fullPedigree(generations) {
  const sosas = [];
  for (let s = 1; s < 2 ** generations; s++) sosas.push(s);
  return sosas;
}

// Seeded pedigree with random gaps: a person exists only if their child does.
function randomPedigree(seed, generations) {
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const sosas = [1];
  for (let s = 2; s < 2 ** generations; s++) {
    if (sosas.includes(Math.floor(s / 2)) && rnd() < 0.7) sosas.push(s);
  }
  return sosas;
}

const generation = s => Math.floor(Math.log2(s));
const centreY = n => n.y + n.h / 2;
const centreX = n => n.x + n.w / 2;
const opts = orientation => ({ orientation, gap: GAP, columnGap: COL });

test('a single person sits at the origin and defines the size', () => {
  const r = pedigreeLayout(boxes([1]), opts('right'));
  assert.deepEqual(r.nodes[1], { x: 0, y: 0, w: W, h: H });
  assert.equal(r.width, W);
  assert.equal(r.height, H);
  assert.deepEqual(r.lines, []);
});

test('generations form columns to the right, one column gap apart', () => {
  const r = pedigreeLayout(boxes([1, 2, 3, 6]), opts('right'));
  assert.equal(r.nodes[1].x, 0);
  assert.equal(r.nodes[2].x, W + COL);
  assert.equal(r.nodes[3].x, W + COL);
  assert.equal(r.nodes[6].x, 2 * (W + COL));
  assert.equal(r.width, 3 * W + 2 * COL);
});

test('left mirrors right: the root is in the rightmost column', () => {
  const right = pedigreeLayout(boxes([1, 2, 3, 6]), opts('right'));
  const left = pedigreeLayout(boxes([1, 2, 3, 6]), opts('left'));
  assert.equal(left.width, right.width);
  for (const s of [1, 2, 3, 6]) {
    assert.equal(left.nodes[s].x, right.width - right.nodes[s].x - W);
    assert.equal(left.nodes[s].y, right.nodes[s].y);
  }
});

test('down puts parents below, up puts them above, breadth runs across', () => {
  const size = { w: 160, h: 128 };
  const down = pedigreeLayout(boxes([1, 2, 3], size), opts('down'));
  assert.equal(down.nodes[1].y, 0);
  assert.equal(down.nodes[2].y, 128 + COL);
  assert.equal(down.nodes[3].x - down.nodes[2].x, 160 + GAP);
  assert.equal(centreX(down.nodes[1]), (centreX(down.nodes[2]) + centreX(down.nodes[3])) / 2);

  const up = pedigreeLayout(boxes([1, 2, 3], size), opts('up'));
  assert.equal(up.nodes[2].y, 0);
  assert.equal(up.nodes[1].y, 128 + COL);
  assert.equal(up.height, 2 * 128 + COL);
});

test('a child is centred between both parents', () => {
  const r = pedigreeLayout(boxes(fullPedigree(4)), opts('right'));
  for (let s = 1; s < 8; s++) {
    assert.equal(centreY(r.nodes[s]), (centreY(r.nodes[2 * s]) + centreY(r.nodes[2 * s + 1])) / 2, `sosa ${s}`);
  }
});

test('a single known parent lines up with the child', () => {
  const r = pedigreeLayout(boxes([1, 3, 6, 7]), opts('right'));
  assert.equal(centreY(r.nodes[3]), centreY(r.nodes[1]));
});

test('a full pedigree packs its last generation tightly', () => {
  const r = pedigreeLayout(boxes(fullPedigree(4)), opts('right'));
  const leaves = [8, 9, 10, 11, 12, 13, 14, 15].map(s => r.nodes[s]);
  for (let i = 1; i < leaves.length; i++) {
    assert.equal(leaves[i].y - (leaves[i - 1].y + H), GAP);
  }
  assert.equal(r.height, 8 * H + 7 * GAP);
});

test('unknown ancestors take no space: shallow branches slide next to deep ones', () => {
  // Father without parents, mother with two generations above her.
  const r = pedigreeLayout(boxes([1, 2, 3, 6, 7, 12, 13, 14, 15]), opts('right'));
  // Father and mother are neighbours, not half a chart apart.
  assert.equal(r.nodes[3].y - (r.nodes[2].y + H), GAP);
  // The chart is only as tall as its widest generation.
  assert.equal(r.height, 4 * H + 3 * GAP);
  // The old layout reserved 8 slots for the fourth generation.
  assert.ok(r.height < 8 * H + 7 * GAP);
});

test('boxes never overlap, in any generation of any pedigree', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const sosas = randomPedigree(seed, 6);
    const sizes = {};
    for (const s of sosas) sizes[s] = { w: W, h: 60 + ((s * 37) % 50) };
    const r = pedigreeLayout(sizes, opts('right'));
    const byGen = new Map();
    for (const s of sosas) {
      const g = generation(s);
      if (!byGen.has(g)) byGen.set(g, []);
      byGen.get(g).push(r.nodes[s]);
    }
    for (const nodes of byGen.values()) {
      nodes.sort((a, b) => a.y - b.y);
      for (let i = 1; i < nodes.length; i++) {
        assert.ok(nodes[i].y >= nodes[i - 1].y + nodes[i - 1].h + GAP - 1e-9, `seed ${seed}`);
      }
    }
  }
});

test('the layout is normalised: it starts at 0 and its size covers every box', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const sosas = randomPedigree(seed, 5);
    const r = pedigreeLayout(boxes(sosas), opts('right'));
    const nodes = sosas.map(s => r.nodes[s]);
    assert.equal(Math.min(...nodes.map(n => n.y)), 0);
    assert.equal(Math.min(...nodes.map(n => n.x)), 0);
    assert.equal(Math.max(...nodes.map(n => n.y + n.h)), r.height);
    assert.equal(Math.max(...nodes.map(n => n.x + n.w)), r.width);
  }
});

test('one line per known parent, from the child edge to the parent edge', () => {
  const r = pedigreeLayout(boxes([1, 2, 3, 6]), opts('right'));
  assert.deepEqual(r.lines.map(l => [l.child, l.parent]).sort(), [[1, 2], [1, 3], [3, 6]]);
  for (const line of r.lines) {
    const c = r.nodes[line.child];
    const p = r.nodes[line.parent];
    const start = line.d.match(/^M([\d.-]+),([\d.-]+)/);
    const end = line.d.match(/([\d.-]+),([\d.-]+)$/);
    assert.deepEqual([+start[1], +start[2]], [c.x + c.w, centreY(c)]);
    assert.deepEqual([+end[1], +end[2]], [p.x, centreY(p)]);
  }
});

test('lines in the left layout start on the left edge of the child', () => {
  const r = pedigreeLayout(boxes([1, 2]), opts('left'));
  const start = r.lines[0].d.match(/^M([\d.-]+),([\d.-]+)/);
  assert.deepEqual([+start[1], +start[2]], [r.nodes[1].x, centreY(r.nodes[1])]);
  const end = r.lines[0].d.match(/([\d.-]+),([\d.-]+)$/);
  assert.deepEqual([+end[1], +end[2]], [r.nodes[2].x + W, centreY(r.nodes[2])]);
});

/* ---- siblings ---- */

const withSiblings = (sosas, siblings, extra) => {
  const b = boxes(sosas);
  for (const key of extra) b[key] = { w: W, h: H };
  return { b, opts: o => ({ ...opts(o), siblings }) };
};

test('siblings stack next to their ancestor, older ones before, younger after', () => {
  const { b, opts: o } = withSiblings([1], { 1: { before: ['1a'], after: ['1b', '1c'] } }, ['1a', '1b', '1c']);
  const r = pedigreeLayout(b, o('right'));
  const order = ['1a', 1, '1b', '1c'].map(k => r.nodes[k]);
  for (let i = 1; i < order.length; i++) {
    assert.equal(order[i].y - (order[i - 1].y + H), GAP);
    assert.equal(order[i].x, 0);
  }
  assert.equal(r.height, 4 * H + 3 * GAP);
});

test('parents stay centred on the ancestor, not on the sibling group', () => {
  const { b, opts: o } = withSiblings([1, 2, 3], { 1: { before: [], after: ['1a', '1b'] } }, ['1a', '1b']);
  const r = pedigreeLayout(b, o('right'));
  assert.equal(centreY(r.nodes[1]), (centreY(r.nodes[2]) + centreY(r.nodes[3])) / 2);
});

test('sibling groups of father and mother never overlap', () => {
  const siblings = { 2: { before: [], after: ['2a', '2b'] }, 3: { before: ['3a', '3b'], after: [] } };
  const { b, opts: o } = withSiblings([1, 2, 3], siblings, ['2a', '2b', '3a', '3b']);
  const r = pedigreeLayout(b, o('right'));
  const column = [2, '2a', '2b', '3a', '3b', 3].map(k => r.nodes[k]);
  for (let i = 1; i < column.length; i++) {
    assert.ok(column[i].y >= column[i - 1].y + H + GAP - 1e-9, `box ${i}`);
  }
});

test('siblings of random pedigrees never overlap any box of their generation', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const sosas = randomPedigree(seed, 5);
    const b = boxes(sosas);
    const siblings = {};
    const generationOfKey = {};
    for (const s of sosas) {
      generationOfKey[s] = generation(s);
      const before = [];
      const after = [];
      for (let i = 0; i < (s * 7 + seed) % 3; i++) before.push(`${s}b${i}`);
      for (let i = 0; i < (s * 5 + seed) % 3; i++) after.push(`${s}a${i}`);
      for (const k of [...before, ...after]) {
        b[k] = { w: W, h: 50 + ((s + i(k)) % 40) };
        generationOfKey[k] = generation(s);
      }
      siblings[s] = { before, after };
    }
    const r = pedigreeLayout(b, { ...opts('right'), siblings });
    const byGen = new Map();
    for (const k of Object.keys(b)) {
      const g = generationOfKey[k];
      if (!byGen.has(g)) byGen.set(g, []);
      byGen.get(g).push(r.nodes[k]);
    }
    for (const nodes of byGen.values()) {
      nodes.sort((p, q) => p.y - q.y);
      for (let n = 1; n < nodes.length; n++) {
        assert.ok(nodes[n].y >= nodes[n - 1].y + nodes[n - 1].h + GAP - 1e-9, `seed ${seed}`);
      }
    }
  }
  function i(k) { return k.length; }
});

test('a sibling line joins the parents line in the column gap', () => {
  const { b, opts: o } = withSiblings([1, 2, 3], { 1: { before: [], after: ['1a'] } }, ['1a']);
  const r = pedigreeLayout(b, o('right'));
  const line = r.lines.find(l => l.sibling === '1a');
  assert.equal(line.of, 1);
  const start = line.d.match(/^M([\d.-]+),([\d.-]+)/);
  assert.deepEqual([+start[1], +start[2]], [r.nodes['1a'].x + W, centreY(r.nodes['1a'])]);
  const end = line.d.match(/([\d.-]+),([\d.-]+)$/);
  assert.deepEqual([+end[1], +end[2]], [W + COL / 2, centreY(r.nodes[1])]);
});

test('siblings without parents in the chart get no line', () => {
  const { b, opts: o } = withSiblings([1], { 1: { before: ['1a'], after: [] } }, ['1a']);
  const r = pedigreeLayout(b, o('right'));
  assert.deepEqual(r.lines, []);
});
