/*
 * A picture in the lightbox (lightbox.js): where it lies in the window and how large it is, as
 * numbers only, so it can be tested (tests/zoom.test.js).
 *
 * view: {w, h}, the room the picture has; img: {w, h}, its own size in pixels;
 * state: {scale, x, y}, the picture's size as a factor of its own and the place of its top left
 * corner in the room (CSS: translate(x, y) scale(scale), from the top left).
 *
 * A picture is never smaller than "whole" (it fits the room; a picture smaller than the room in
 * its own size) and never larger than four times its own size. A side that fits the room stays
 * centred; of a side that does not, the edges never come inside the room.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StammbuchZoom = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX = 4;      // times the picture's own size
  const STEP = 1.5;   // one press of a button
  const SWIPE = 60;   // pixels a stroke must cross to turn the page

  const whole = (view, img) => Math.min(view.w / img.w, view.h / img.h, 1);
  const limit = (v, low, high) => Math.min(high, Math.max(low, v));

  // one side: centred when it fits, else kept so that the room is covered
  const side = (at, room, size) => (size <= room ? (room - size) / 2 : limit(at, room - size, 0));

  function clamp(state, view, img) {
    const scale = limit(state.scale, whole(view, img), MAX);
    return { scale, x: side(state.x, view.w, img.w * scale), y: side(state.y, view.h, img.h * scale) };
  }

  /** The picture whole: as large as the room allows, at most its own size, in the middle. */
  const fit = (view, img) => clamp({ scale: whole(view, img), x: 0, y: 0 }, view, img);

  const isFit = (state, view, img) => Math.abs(state.scale - whole(view, img)) < 1e-6;

  /** Larger or smaller by `factor`, with the point of the room (a pointer, the middle) staying on the same spot of the picture. */
  function zoomAt(state, factor, point, view, img) {
    const scale = limit(state.scale * factor, whole(view, img), MAX);
    const by = scale / state.scale;
    return clamp({ scale, x: point.x - (point.x - state.x) * by, y: point.y - (point.y - state.y) * by }, view, img);
  }

  const pan = (state, dx, dy, view, img) => clamp({ scale: state.scale, x: state.x + dx, y: state.y + dy }, view, img);

  const middle = ([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const apart = ([a, b]) => Math.hypot(a.x - b.x, a.y - b.y);

  /**
   * Two fingers: `from` where they were when they came down on `state`, `to` where they are now.
   * The picture grows by how far they moved apart, around the point between them, and goes
   * along with that point.
   */
  function pinch(state, from, to, view, img) {
    if (apart(from) === 0) return state;
    const a = middle(from);
    const b = middle(to);
    const zoomed = zoomAt(state, apart(to) / apart(from), a, view, img);
    return pan(zoomed, b.x - a.x, b.y - a.y, view, img);
  }

  /** One press of a button: larger (1) or smaller (-1), around the middle of the room. */
  const step = (state, direction, view, img) => zoomAt(state, direction > 0 ? STEP : 1 / STEP, { x: view.w / 2, y: view.h / 2 }, view, img);

  /**
   * A double click or double tap: a whole picture is shown in its own size around that point (or
   * twice as large, when its own size is hardly larger than what is shown); anything else goes
   * back to the whole picture.
   */
  function toggle(state, point, view, img) {
    if (!isFit(state, view, img)) return fit(view, img);
    const target = state.scale * STEP <= 1 ? 1 : state.scale * 2;
    return zoomAt(state, target / state.scale, point, view, img);
  }

  /** The room changed (the window was resized, the phone turned): a whole picture stays whole, an enlarged one keeps its size. */
  const refit = (state, before, after, img) => (isFit(state, before, img) ? fit(after, img) : clamp(state, after, img));

  /** A stroke over a whole picture: 1 for the next picture, -1 for the one before, 0 when it was no sideways stroke. */
  const swipe = (dx, dy) => (Math.abs(dx) >= SWIPE && Math.abs(dx) > 1.5 * Math.abs(dy) ? (dx < 0 ? 1 : -1) : 0);

  /** How large the picture is shown, as a reader would say it: 100 is the whole picture in the room, 200 twice that. */
  const percent = (state, view, img) => Math.round(state.scale / whole(view, img) * 100);

  return { fit, isFit, zoomAt, pan, pinch, step, toggle, refit, swipe, percent };
});
