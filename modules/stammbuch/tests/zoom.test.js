'use strict';
// A picture in the lightbox: where it lies and how large it is, without a DOM.
const test = require('node:test');
const assert = require('node:assert/strict');
const Z = require('../resources/js/zoom.js');

const view = { w: 1000, h: 600 };
const large = { w: 4000, h: 3000 }; // a scan: larger than any screen
const small = { w: 300, h: 200 };   // a stamp-sized picture
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg || ''} ${a} is not ${b}`);
const at = (state, x, y, scale) => { near(state.x, x, 'x'); near(state.y, y, 'y'); near(state.scale, scale, 'scale'); };

test('fit: a large picture is shown whole and centred, a small one in its own size', () => {
  at(Z.fit(view, large), 100, 0, 0.2);
  at(Z.fit(view, small), 350, 200, 1);
  at(Z.fit({ w: 400, h: 600 }, large), 0, 150, 0.1);
  assert.equal(Z.isFit(Z.fit(view, large), view, large), true);
});

test('zoom: the point under the pointer stays where it is', () => {
  const start = Z.fit(view, large);
  const point = { x: 700, y: 450 };
  const inPicture = s => ({ x: (point.x - s.x) / s.scale, y: (point.y - s.y) / s.scale });
  const zoomed = Z.zoomAt(start, 2, point, view, large);
  near(zoomed.scale, 0.4);
  near(inPicture(zoomed).x, inPicture(start).x);
  near(inPicture(zoomed).y, inPicture(start).y);
  assert.equal(Z.isFit(zoomed, view, large), false);
});

test('zoom: never smaller than the whole picture, never larger than four times its own size', () => {
  const start = Z.fit(view, large);
  at(Z.zoomAt(start, 0.1, { x: 0, y: 0 }, view, large), 100, 0, 0.2);
  near(Z.zoomAt(start, 1000, { x: 500, y: 300 }, view, large).scale, 4);
  near(Z.zoomAt(Z.fit(view, small), 1000, { x: 500, y: 300 }, view, small).scale, 4);
  at(Z.zoomAt(Z.fit(view, small), 0.5, { x: 0, y: 0 }, view, small), 350, 200, 1);
});

test('pan: a picture larger than the window moves, but its edges never leave the window', () => {
  const zoomed = Z.zoomAt(Z.fit(view, large), 5, { x: 500, y: 300 }, view, large); // scale 1: 4000 x 3000
  near(zoomed.scale, 1);
  const moved = Z.pan(zoomed, -120, 80, view, large);
  near(moved.x, zoomed.x - 120);
  near(moved.y, zoomed.y + 80);
  at(Z.pan(zoomed, 99999, 99999, view, large), 0, 0, 1);
  at(Z.pan(zoomed, -99999, -99999, view, large), -3000, -2400, 1);
});

test('pan: a side that fits the window stays centred', () => {
  const wide = { w: 3000, h: 300 };
  const zoomed = Z.zoomAt(Z.fit(view, wide), 3, { x: 500, y: 300 }, view, wide); // scale 1: 3000 x 300
  near(zoomed.scale, 1);
  near(zoomed.y, 150);
  near(Z.pan(zoomed, 0, 500, view, wide).y, 150);
  at(Z.pan(Z.fit(view, large), 300, 300, view, large), 100, 0, 0.2);
});

test('pinch: two fingers moving apart enlarge around the point between them, and carry the picture along', () => {
  const start = Z.zoomAt(Z.fit(view, large), 2, { x: 500, y: 300 }, view, large); // scale 0.4
  const twice = Z.pinch(start, [{ x: 400, y: 300 }, { x: 600, y: 300 }], [{ x: 300, y: 300 }, { x: 700, y: 300 }], view, large);
  near(twice.scale, 0.8);
  near((500 - twice.x) / twice.scale, (500 - start.x) / start.scale, 'the middle stays');
  const carried = Z.pinch(start, [{ x: 400, y: 300 }, { x: 600, y: 300 }], [{ x: 440, y: 330 }, { x: 640, y: 330 }], view, large);
  near(carried.scale, 0.4);
  near(carried.x, start.x + 40);
  near(carried.y, Math.min(0, start.y + 30), 'as far as the edge allows');
  assert.deepEqual(Z.pinch(start, [{ x: 5, y: 5 }, { x: 5, y: 5 }], [{ x: 9, y: 9 }, { x: 50, y: 50 }], view, large), start, 'two fingers on one spot say nothing');
});

test('step: the buttons enlarge and reduce around the middle of the window', () => {
  const start = Z.fit(view, large);
  const larger = Z.step(start, 1, view, large);
  near(larger.scale, 0.3);
  near((500 - larger.x) / larger.scale, (500 - start.x) / start.scale);
  at(Z.step(larger, -1, view, large), 100, 0, 0.2);
});

test('toggle: a double click shows the picture in its own size, the next one whole again', () => {
  const point = { x: 250, y: 150 };
  const close = Z.toggle(Z.fit(view, large), point, view, large);
  near(close.scale, 1);
  near((point.x - close.x) / close.scale, (point.x - 100) / 0.2, 'around the place of the click');
  assert.equal(Z.isFit(Z.toggle(close, point, view, large), view, large), true);
  near(Z.toggle(Z.fit(view, small), point, view, small).scale, 2, 'a small picture is doubled');
  const almost = { w: 1100, h: 600 };
  near(Z.toggle(Z.fit(view, almost), point, view, almost).scale, 2 * Z.fit(view, almost).scale, 'its own size would hardly be larger: doubled');
});

test('refit: when the window changes, a whole picture stays whole and an enlarged one keeps its size', () => {
  const narrow = { w: 500, h: 600 };
  assert.equal(Z.isFit(Z.refit(Z.fit(view, large), view, narrow, large), narrow, large), true);
  const zoomed = Z.zoomAt(Z.fit(view, large), 5, { x: 500, y: 300 }, view, large);
  const after = Z.refit(zoomed, view, narrow, large);
  near(after.scale, 1);
  assert.ok(after.x <= 0 && after.x >= narrow.w - large.w, 'inside the new window');
});

test('swipe: a quick sideways stroke over a whole picture turns to the next or the one before', () => {
  assert.equal(Z.swipe(-90, 10), 1);
  assert.equal(Z.swipe(90, -20), -1);
  assert.equal(Z.swipe(-40, 0), 0, 'too short');
  assert.equal(Z.swipe(-90, 80), 0, 'more down than across');
});

test('percent: the size as a reader would say it, 100 being the whole picture in the window', () => {
  assert.equal(Z.percent(Z.fit(view, large), view, large), 100);
  assert.equal(Z.percent(Z.step(Z.fit(view, large), 1, view, large), view, large), 150);
  assert.equal(Z.percent(Z.fit(view, small), view, small), 100);
  // the same picture in a larger file (the full size taking the place of a preview) reads the same
  const preview = { w: 1600, h: 1200 };
  const shown = Z.zoomAt(Z.fit(view, preview), 3, { x: 500, y: 300 }, view, preview);
  const swapped = { scale: shown.scale * preview.w / large.w, x: shown.x, y: shown.y };
  assert.equal(Z.percent(swapped, view, large), Z.percent(shown, view, preview));
});
