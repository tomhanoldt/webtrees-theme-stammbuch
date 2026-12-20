'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chartUrl, stateFromUrl } = require('../resources/js/pedigree-explorer.js');

const PRETTY = '/tree/familie/pedigree-__STYLE__-__GENERATIONS__/__XREF__';
const PLAIN = 'index.php?route=%2Ftree%2Ffamilie%2Fpedigree-__STYLE__-__GENERATIONS__%2F__XREF__';
const state = { xref: 'I7', style: 'down', generations: 5, siblings: false };

test('the page address fills person, direction and depth into the route', () => {
  assert.equal(chartUrl(PRETTY, state), '/tree/familie/pedigree-down-5/I7');
});

test('works without pretty URLs, where the route is a query parameter', () => {
  assert.equal(chartUrl(PLAIN, state), 'index.php?route=%2Ftree%2Ffamilie%2Fpedigree-down-5%2FI7');
});

test('the siblings switch is kept in the address so links show the same tree', () => {
  assert.equal(chartUrl(PRETTY, { ...state, siblings: true }), '/tree/familie/pedigree-down-5/I7?siblings=1');
  assert.equal(chartUrl(PLAIN, { ...state, siblings: true }), `${chartUrl(PLAIN, state)}&siblings=1`);
});

test('the fragment address asks webtrees for the chart only', () => {
  assert.equal(chartUrl(PRETTY, { ...state, siblings: true }, true), '/tree/familie/pedigree-down-5/I7?ajax=1');
});

test('the person is URL-encoded', () => {
  assert.equal(chartUrl(PRETTY, { ...state, xref: 'X 1' }), '/tree/familie/pedigree-down-5/X%201');
});

test('the siblings switch is read back from the address', () => {
  assert.equal(stateFromUrl('http://h/tree/f/pedigree-right-4/I3?siblings=1').siblings, true);
  assert.equal(stateFromUrl('http://h/tree/f/pedigree-right-4/I3').siblings, false);
});

/* ---- zoom ---- */

const { fitScale, stepScale, scrollAfterZoom, MIN_SCALE, MAX_SCALE } = require('../resources/js/pedigree-explorer.js');

test('fitting shrinks a large tree into the stage but never enlarges a small one', () => {
  assert.equal(fitScale({ w: 2000, h: 500 }, { w: 1000, h: 800 }), 0.5);
  assert.equal(fitScale({ w: 500, h: 1600 }, { w: 1000, h: 800 }), 0.5);
  assert.equal(fitScale({ w: 300, h: 200 }, { w: 1000, h: 800 }), 1);
});

test('fitting stops at the smallest readable scale', () => {
  assert.equal(fitScale({ w: 100000, h: 500 }, { w: 1000, h: 800 }), MIN_SCALE);
});

test('zoom steps are even, and clamped at both ends', () => {
  assert.equal(stepScale(1, 1), 1.25);
  assert.equal(stepScale(1.25, -1), 1);
  assert.equal(stepScale(MAX_SCALE, 1), MAX_SCALE);
  assert.equal(stepScale(MIN_SCALE, -1), MIN_SCALE);
});

test('zooming keeps the point under the pointer where it was', () => {
  // Content point under the pointer: (scroll + pointer) / scale.
  const scroll = scrollAfterZoom({ left: 100, top: 40 }, { x: 200, y: 100 }, 1, 2);
  assert.deepEqual(scroll, { left: (100 + 200) * 2 - 200, top: (40 + 100) * 2 - 100 });
});
