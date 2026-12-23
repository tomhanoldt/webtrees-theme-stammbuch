/*
 * Stammbaum, the journey through time (the view "Zeit"; zeit.js draws it): the parts that need
 * no DOM, so they can be tested (tests/time.test.js).
 *
 * The picture is a way that leads back in time. The traveller stands in a year (`camera`, a
 * number with fractions) and looks into the past: what happened in that year stands in front
 * in its full size, what lies further back is smaller and nearer to the point the way runs
 * to. Going on, the traveller walks past the things in front, and those behind them grow.
 * People stand at the year they were born, stories at the year they begin; the father's
 * people and their stories on the left of the way, the mother's on the right.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LupeTimeCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FOCAL = 34;      // years back at which a thing is half its size
  const NEAR = 6;        // years over which a thing the traveller has passed fades away
  const FAINT = 0.1;     // the size below which a thing is not drawn: too far to tell apart
  const CLEAR = 0.34;    // the size from which a thing is drawn without haze: what is far is pale, so the front stands out
  const LIFE = 60;       // someone known only by the year of death stands this many years before it
  const AHEAD = 4;       // the journey starts this many years after the newest thing: it stands large in front
  const WAY = 0.56;      // the middle of the picture stays free, from the way's middle to this share of its half width
  // the spots on a wall: how high (-1 top, 1 bottom) and how far out (1: the edge of the picture)
  const ROWS = [{ v: -0.66, u: 0.76 }, { v: -0.2, u: 0.92 }, { v: 0.26, u: 0.62 }, { v: 0.7, u: 0.84 }];

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

  /**
   * How a thing of `year` looks from `camera`: its size (1 at the camera's year) and how clear
   * it is (1: fully). null when it is not to be drawn: passed long enough, or too far away.
   */
  function project(year, camera) {
    const back = camera - year;
    if (back <= -NEAR) return null;
    const scale = FOCAL / (FOCAL + back);
    if (scale < FAINT) return null;
    return { scale, opacity: back < 0 ? 1 + back / NEAR : clamp((scale - FAINT) / (CLEAR - FAINT), 0, 1) };
  }

  /**
   * Which side of the way an ancestor of `anchor` stands on: -1 the father and everyone he
   * descends from, 1 the mother and hers. Nobody else is in the map.
   */
  function sides(model, anchor) {
    const out = new Map();
    const climb = (id, side) => {
      if (!id || out.has(id) || !model.people.has(id)) return;
      out.set(id, side);
      const family = model.families.get(model.people.get(id).famc);
      if (family) { climb(family.husband, side); climb(family.wife, side); }
    };
    const family = model.families.get(model.people.get(anchor)?.famc);
    if (family) { climb(family.husband, -1); climb(family.wife, 1); }
    return out;
  }

  /**
   * What stands along the way, the newest first: the people `ids` names (by the year of their
   * birth; by a lifetime before their death when only that is known) and the stories (by the
   * year they begin). Each with the side it stands on: an ancestor's own, a story's that of
   * the first person at its centre who has one; whatever has none goes where fewer stand.
   * `undated`: how many could not be placed, having no year.
   */
  function entries(model, ids, stories, anchor) {
    const sideOf = sides(model, anchor);
    const out = [];
    let undated = 0;
    for (const id of ids) {
      const p = model.people.get(id);
      if (!p) continue;
      const born = p.birth?.year;
      const died = p.death?.year;
      if (born == null && died == null) { undated++; continue; }
      out.push({ key: `p:${id}`, kind: 'person', id, year: born ?? died - LIFE, guessed: born == null, side: sideOf.get(id) || 0 });
    }
    for (const s of stories || []) {
      const year = s.zeit?.von_jahr;
      if (year == null) { undated++; continue; }
      const main = (s.personen || []).find(p => p.rolle === 'haupt' && sideOf.has(p.id));
      out.push({ key: `s:${s.schluessel}`, kind: 'story', id: s.schluessel, year, guessed: false, side: main ? sideOf.get(main.id) : 0 });
    }
    out.sort((a, b) => b.year - a.year || (a.key < b.key ? -1 : 1));
    const count = { [-1]: out.filter(e => e.side === -1).length, 1: out.filter(e => e.side === 1).length };
    for (const e of out) {
      if (e.side !== 0) continue;
      e.side = count[1] < count[-1] ? 1 : -1;
      count[e.side]++;
    }
    return { entries: out, undated };
  }

  /**
   * A spot on its wall for every entry (`entries` as entries() gives them, the newest first):
   * `u` from the middle of the way (-1 the left edge, 1 the right), `v` the height. Each goes
   * to the row of its wall whose last entry is furthest away in time, so that neighbours in
   * time do not cover each other.
   */
  function place(list) {
    const last = { [-1]: ROWS.map(() => Infinity), 1: ROWS.map(() => Infinity) };
    return list.map(e => {
      const rows = last[e.side];
      let row = 0;
      for (let i = 1; i < rows.length; i++) if (rows[i] - e.year > rows[row] - e.year) row = i;
      rows[row] = e.year;
      return { ...e, u: e.side * ROWS[row].u, v: ROWS[row].v };
    });
  }

  /** The journey: from just before the newest thing (`start`) back to just beyond the oldest (`end`). null without any. */
  function range(list) {
    if (!list.length) return null;
    const years = list.map(e => e.year);
    const newest = Math.max(...years);
    const oldest = Math.min(...years);
    return { newest, oldest, start: newest + AHEAD, end: oldest - NEAR / 3 };
  }

  /** `years` further (negative: into the past), never beyond the ends of the journey. */
  const step = (camera, years, journey) => clamp(camera + years, journey.end, journey.start);

  /** What a turn of the wheel (its deltaY) means in years: towards oneself goes into the past. */
  const wheel = deltaY => clamp(-deltaY * 0.05, -25, 25);

  /** The camera a moment (`ms`) later on its way to `goal`: quick at first, gentle at the end, and it arrives. */
  function ease(camera, goal, ms) {
    if (Math.abs(goal - camera) < 0.01) return goal;
    return camera + (goal - camera) * (1 - Math.exp(-ms / 110));
  }

  /**
   * The years marked on the way ahead of the traveller, the nearest first: every tenth year
   * nearby, far off only the centuries and their halves. `century` marks the full hundreds.
   */
  function marks(camera) {
    const out = [];
    for (let year = Math.floor(camera / 10) * 10; project(year, camera); year -= 10) {
      if (camera - year > 120 && year % 50 !== 0) continue;
      out.push({ year, century: year % 100 === 0 });
    }
    return out;
  }

  /** The epochs ({name, von, bis}) the year lies in, the earliest first. */
  const erasAt = (epochs, year) => (epochs || []).filter(e => e.von <= year && year <= e.bis).sort((a, b) => a.von - b.von);

  const yearOf = camera => Math.round(camera);

  return { FOCAL, NEAR, LIFE, WAY, project, sides, entries, place, range, step, wheel, ease, marks, erasAt, yearOf };
});
