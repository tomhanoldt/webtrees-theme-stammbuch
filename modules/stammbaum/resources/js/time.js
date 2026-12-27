/*
 * Stammbaum, the journey through time (the view "Zeit"; zeit.js draws it): the parts that need
 * no DOM, so they can be tested (tests/time.test.js).
 *
 * The picture is a way that leads back in time, seen by someone who walks it: the ground runs
 * up to a point near the top of the picture. The traveller stands in a year (`camera`, a
 * number with fractions) and looks into the past: what happened in that year stands at their
 * feet in its full size, what lies further back stands higher up, smaller and nearer to that
 * point. Going on, the traveller walks past the things in front, and those behind them grow.
 * People stand at the year they were born, stories at the year they begin. The way in the
 * middle carries the years and the stories; the father's people stand in lanes on its left,
 * the mother's on its right.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LupeTimeCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FOCAL = 30;      // years back at which a thing is half its size
  const NEAR = 1.5;      // years over which a thing the traveller has passed sinks away and fades
  const FAINT = 0.1;     // the size below which a thing is not drawn: too far to tell apart
  const CLEAR = 0.34;    // the size from which a thing is drawn without haze: what is far is pale, so the front stands out
  const DETAIL = 0.3;    // the size from which a thing says who it is: smaller, its words could not be read
  const RULER = 0.5;     // the size from which the single years are marked on the way
  const LIFE = 60;       // someone known only by the year of death stands this many years before it
  const AHEAD = 4;       // the journey starts this many years after the newest thing: it stands large in front
  // the room of the picture, in pixels at full size
  const CARD = 264;      // a person's card at its widest
  const SLIM = 208;      // the width a card may shrink to before a lane is given up
  const STORY = 296;     // a story's card on the way
  const BARE = 136;      // the way when nothing stands on it: the years only
  const NARROW = 720;    // a picture narrower than this has no room for stories on the way
  const LANES = 3;       // lanes on one side at most
  const WIDE = 0.2;      // how much of its width the ground keeps where the way ends: the far end is a line, not a point
  const LONG = 40;       // years in which nothing stands: a stretch longer than this is cut out of the way
  const EDGE = 10;       // years of ground the way keeps on each side of a cut, so what stands there does not stand at an edge
  const CUT = 6;         // the years a cut is walked in, however long the stretch it stands for

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

  /**
   * How a thing of `year` looks from `camera`: its size (1 at the camera's year), how clear it
   * is (1: fully) and how far it has sunk away at the traveller's feet (0: it stands; towards 1:
   * passed and going). null when it is not to be drawn: passed long enough, or too far away.
   */
  function project(year, camera) {
    const back = camera - year;
    if (back <= -NEAR) return null;
    const scale = FOCAL / (FOCAL + back);
    if (scale < FAINT) return null;
    if (back < 0) return { scale, opacity: 1 + back / NEAR, sink: -back / NEAR };
    return { scale, opacity: clamp((scale - FAINT) / (CLEAR - FAINT), 0, 1), sink: 0 };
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
   * The room of a picture `w` wide and `h` high. `top`: how far down the point lies the way
   * runs to; `bottom`: how far above the foot of the picture a thing of the traveller's year
   * stands; `stories`: whether there are any. All widths are those at full size:
   * vx, vy   the point the way runs to
   * ground   from that point down to where a thing of the traveller's year stands
   * path     the way in the middle; onWay: the stories stand on it (a wide picture)
   * story    a story's card on the way; card: a card in a lane; perSide: lanes on each side
   * x(lane)  the middle of a lane, from the middle of the way (lane 0: the way itself)
   * across(scale)  how wide the ground is where things have that size, as a share of its full
   *          width: things shrink faster than the ground narrows, so the far ones stand apart
   */
  function layout(w, h, { top = 0, bottom = 0, stories = false } = {}) {
    const wide = w >= NARROW;
    const onWay = wide && stories;
    const gap = wide ? 20 : 8;
    const edge = wide ? 12 : 8;
    const path = onWay ? STORY + 2 * gap : wide ? BARE : 52;
    const room = w / 2 - path / 2 - edge;
    const perSide = clamp(Math.floor(room / (SLIM + gap)), 1, LANES);
    const card = Math.min(CARD, Math.floor(room / perSide) - gap);
    const x = lane => (lane === 0 ? 0 : Math.sign(lane) * (path / 2 + gap + card / 2 + (Math.abs(lane) - 1) * (card + gap)));
    const across = scale => WIDE + (1 - WIDE) * scale;
    return { vx: w / 2, vy: top, ground: h - top - bottom, path, onWay, story: onWay ? STORY : card, card, perSide, x, across };
  }

  /**
   * A lane for every entry (`entries` as entries() gives them, the newest first): 0 the way
   * (a story, when the stories stand on it), -1, -2 … the lanes on the left from the way
   * outwards, 1, 2 … those on the right. Each goes to the lane of its side whose last entry
   * is furthest away in time, so that neighbours in time do not stand behind each other.
   */
  function place(list, { perSide, onWay }) {
    const last = { [-1]: Array(perSide).fill(Infinity), 1: Array(perSide).fill(Infinity) };
    return list.map(e => {
      if (onWay && e.kind === 'story') return { ...e, lane: 0 };
      const lanes = last[e.side];
      let lane = 0;
      for (let i = 1; i < lanes.length; i++) if (lanes[i] > lanes[lane]) lane = i;
      lanes[lane] = e.year;
      return { ...e, lane: e.side * (lane + 1) };
    });
  }

  /** How much a thing of that size says: 'full' who it is, 'tile' nothing yet. */
  const detail = scale => (scale >= DETAIL ? 'full' : 'tile');

  /**
   * A time (from `von` to `bis`) as a stretch of the way: the sizes at its far and its near
   * end. A time the traveller stands in reaches under their feet (near > 1); one that begins
   * beyond the sight ends where the sight ends. null when it is passed or too far.
   */
  function band(von, bis, camera) {
    if (camera <= von) return null;
    const size = year => FOCAL / (FOCAL + Math.max(camera - year, -FOCAL / 2));
    const near = size(bis);
    if (near < FAINT) return null;
    return { far: Math.max(size(von), FAINT), near };
  }

  /**
   * Where the way is cut. One far thing (a picture of a time that begins centuries before
   * anyone of the family) would make the traveller walk through hundreds of empty years to
   * reach it. So a stretch of more than LONG years in which nothing stands is cut out of the
   * way: the way goes on for EDGE years, the stretch between is walked in CUT years, and the
   * way resumes EDGE years before the next thing. `list`: what stands along the way ({year}).
   * Returns the cuts ({from, to}: the years between which the way is cut, the nearest first),
   * and where a year lies on the way (`way(year)`: a place, counted like years; without cuts
   * it is the year) and back (`year(place)`). Everything that is drawn or walked is measured
   * in places; what is said in words is a year.
   */
  function warp(list) {
    const years = [...new Set((list || []).map(e => e.year))].sort((a, b) => b - a);
    const cuts = [];
    for (let i = 1; i < years.length; i++) {
      if (years[i - 1] - years[i] > LONG) cuts.push({ from: years[i] + EDGE, to: years[i - 1] - EDGE });
    }
    const way = year => {
      let nearer = 0; // how much nearer the year stands than it would without the cuts between
      for (const c of cuts) {
        if (year >= c.to) break;
        const length = c.to - c.from;
        nearer += year <= c.from ? length - CUT : (c.to - year) * (1 - CUT / length);
      }
      return year + nearer;
    };
    const year = place => {
      let nearer = 0;
      for (const c of cuts) {
        const length = c.to - c.from, begins = c.to + nearer;
        if (place >= begins) break;
        if (place >= begins - CUT) return c.to - (begins - place) * (length / CUT);
        nearer += length - CUT;
      }
      return place - nearer;
    };
    return { cuts, way, year };
  }
  // a way without cuts
  const PLAIN = { cuts: [], way: year => year, year: place => place };
  const inCut = (w, year) => w.cuts.some(c => year > c.from && year < c.to);

  /**
   * The journey: from just before the newest thing (`start`) back to just beyond the oldest
   * (`end`), as places on the way; `newest` and `oldest` are their years. null without any.
   */
  function range(list, w = PLAIN) {
    if (!list.length) return null;
    const years = list.map(e => e.year);
    const newest = Math.max(...years);
    const oldest = Math.min(...years);
    return { newest, oldest, start: w.way(newest) + AHEAD, end: w.way(oldest) - NEAR / 3 };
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
   * The years marked on the way ahead of the traveller (`camera`: the place they stand at), the
   * nearest first: every tenth year nearby, far off only the centuries and their halves, none
   * inside a cut. Each with the place it lies at (`at`); `century` marks the full hundreds.
   */
  function marks(camera, w = PLAIN) {
    const out = [];
    for (let year = Math.floor(w.year(camera) / 10) * 10; ; year -= 10) {
      const at = w.way(year);
      if (!project(at, camera)) break;
      if (inCut(w, year) || (camera - at > 90 && year % 50 !== 0)) continue;
      out.push({ year, at, century: year % 100 === 0 });
    }
    return out;
  }

  /**
   * The single years just ahead of the traveller, as on a ruler: those between the round ones
   * marks() gives, each with its place, none inside a cut.
   */
  function steps(camera, w = PLAIN) {
    const out = [];
    for (let year = Math.floor(w.year(camera)); ; year--) {
      const at = w.way(year);
      if (FOCAL / (FOCAL + camera - at) < RULER) break;
      if (year % 10 !== 0 && !inCut(w, year)) out.push({ year, at });
    }
    return out;
  }

  /** The epochs ({name, von, bis}) the year lies in, the earliest first. */
  const erasAt = (epochs, year) => (epochs || []).filter(e => e.von <= year && year <= e.bis).sort((a, b) => a.von - b.von);

  const yearOf = camera => Math.round(camera);

  return { FOCAL, NEAR, LIFE, DETAIL, LONG, EDGE, CUT, project, sides, entries, layout, place, detail, band, warp, range, step, wheel, ease, marks, steps, erasAt, yearOf };
});
