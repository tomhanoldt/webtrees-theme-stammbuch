/*
 * Stammbaum-Lupe: the graph logic, free of any DOM so it can be tested.
 *
 * The server hands over raw people and families. Everything that depends on
 * the chosen anchor - generations, the confidence of the chain back to the
 * anchor, the layout - is computed here, so "explore from here" is instant.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LupeGraph = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- weights: the one place that defines "how sure are we" ---------- */

  // GEDCOM child linkage status (FAMC.STAT).
  function edgeWeight(status) {
    switch (String(status || '').toUpperCase()) {
      case 'PROVEN': return 1.0;
      case 'CHALLENGED': return 0.5;
      case 'DISPROVEN': return 0.0;
      default: return 0.85; // asserted but never assessed
    }
  }

  // The best citation anywhere at the person: `citations` are the ones at the
  // person as such, `quay` is the best one in the whole record (under the name,
  // an event, a residence), where most of the evidence stands.
  const bestQuay = p => (p.citations || []).reduce((m, c) => Math.max(m, c.quay ?? -1), p.quay ?? -1);

  // A primary source counts fully; nothing at all counts a little less,
  // because an unsourced statement is an assertion.
  function quayWeight(quay) {
    switch (quay) {
      case 3: return 1.0;
      case 2: return 0.9;
      case 1: return 0.7;
      case 0: return 0.5;
      default: return 0.8;
    }
  }

  const evidenceWeight = p => quayWeight(bestQuay(p));

  // What a step to someone rests on. Where the link itself is cited (`quay`: the
  // record that names the parents stands at the child's link), that citation is
  // the evidence and decides: a primary record gives full weight even to a
  // parent whose own record holds none, and a link known only from a secondary
  // record counts as that, however well the parent is documented otherwise.
  // Without a citation on the link the person's own record stands in for it.
  const stepEvidence = (p, quay) => quay >= 0 ? quayWeight(quay) : evidenceWeight(p);

  const SPOUSE_WEIGHT = 0.95;

  /* ---------- a person's details, fetched when someone looks ---------- */

  /**
   * Keeps what `fetcher(id)` brings, so each thing is fetched once. get(id) is a promise of it:
   * asked again while the first asking is under way, it is the same promise. A failure is not
   * kept: the next asking tries again. has(id) and peek(id): what has arrived.
   */
  function once(fetcher) {
    const there = new Map(), waiting = new Map();
    return {
      has: id => there.has(id),
      peek: id => there.get(id),
      get(id) {
        if (there.has(id)) return Promise.resolve(there.get(id));
        if (!waiting.has(id)) {
          // (through a promise, so a fetcher that throws is a failure too, not an error here)
          waiting.set(id, Promise.resolve().then(() => fetcher(id)).then(
            value => { there.set(id, value); waiting.delete(id); return value; },
            error => { waiting.delete(id); throw error; }));
        }
        return waiting.get(id);
      },
    };
  }

  // Whether a person's notes, events and pictures are there (the map itself starts without them).
  const detailed = person => Boolean(person && person.detailed);

  /**
   * Puts fetched details ({person, families, sources}) into the model: the person's notes,
   * events and pictures, the events of the families they are a partner in, and the names of the
   * sources these cite. The model's own objects are filled, so everything that holds them sees it.
   */
  function addDetails(model, details) {
    const person = model.people.get(details.person?.id);
    if (!person) return;
    Object.assign(person, details.person, { detailed: true });
    Object.assign(model.sources, details.sources || {});
    // (an empty list arrives as [])
    if (details.sourceMedia && !Array.isArray(details.sourceMedia)) model.sourceMedia = { ...model.sourceMedia, ...details.sourceMedia };
    for (const family of details.families || []) {
      const mine = model.families.get(family.id);
      if (mine) Object.assign(mine, family);
    }
  }

  /* ---------- model ---------- */

  function buildModel(raw) {
    const people = new Map(raw.people.map(p => [p.id, p]));
    const families = new Map(raw.families.map(f => [f.id, f]));
    const links = [];
    const seen = new Set();
    for (const f of raw.families) {
      for (const c of f.children) {
        const child = people.get(c);
        if (!child) continue;
        for (const parent of [f.husband, f.wife]) {
          if (!parent || !people.has(parent)) continue;
          const key = parent + '>' + c;
          if (seen.has(key)) continue;
          seen.add(key);
          links.push({ a: parent, b: c, kind: 'parent', status: child.status || '', family: f.id });
        }
      }
      if (f.husband && f.wife && people.has(f.husband) && people.has(f.wife)) {
        const key = f.husband + '=' + f.wife;
        if (!seen.has(key)) {
          seen.add(key);
          links.push({ a: f.husband, b: f.wife, kind: 'spouse', status: '', family: f.id });
        }
      }
    }
    return { people, families, links, sources: raw.sources || {} };
  }

  // Everyone directly connected to id, with the weight of that step.
  function neighbours(model, id) {
    const p = model.people.get(id);
    if (!p) return [];
    const out = [];
    const fc = model.families.get(p.famc);
    if (fc) {
      const w = edgeWeight(p.status);
      for (const parent of [fc.husband, fc.wife]) if (parent) out.push({ to: parent, weight: w, kind: 'parent', quay: p.linkQuay ?? -1 });
    }
    for (const fid of p.fams || []) {
      const f = model.families.get(fid);
      if (!f) continue;
      for (const c of f.children) {
        const child = model.people.get(c);
        out.push({ to: c, weight: edgeWeight(child ? child.status : ''), kind: 'child', quay: child ? child.linkQuay ?? -1 : -1 });
      }
      for (const sp of [f.husband, f.wife]) if (sp && sp !== id) out.push({ to: sp, weight: SPOUSE_WEIGHT, kind: 'spouse' });
    }
    return out;
  }

  // Best-first, so each person ends up with the confidence of their strongest
  // chain of evidence. Every further step multiplies in a factor <= 1, which is
  // exactly why certainty decays with distance.
  function confidence(model, rootId) {
    const conf = new Map();
    if (!model.people.has(rootId)) return conf;
    conf.set(rootId, 1);
    const done = new Set();
    for (;;) {
      let best = null, bestC = -1;
      for (const [id, c] of conf) if (!done.has(id) && c > bestC) { best = id; bestC = c; }
      if (best === null) break;
      done.add(best);
      for (const s of neighbours(model, best)) {
        const p = model.people.get(s.to);
        if (!p) continue;
        const c = bestC * s.weight * stepEvidence(p, s.quay ?? -1);
        if (c > (conf.get(s.to) ?? 0)) conf.set(s.to, c);
      }
    }
    return conf;
  }

  // Ancestors negative, descendants positive, spouses share their partner's.
  function generations(model, rootId) {
    const gen = new Map();
    if (!model.people.has(rootId)) return gen;
    gen.set(rootId, 0);
    const queue = [rootId];
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i];
      for (const s of neighbours(model, id)) {
        if (gen.has(s.to) || !model.people.has(s.to)) continue;
        gen.set(s.to, gen.get(id) + (s.kind === 'parent' ? -1 : s.kind === 'child' ? 1 : 0));
        queue.push(s.to);
      }
    }
    return gen;
  }

  // 'self' | 'ancestor' | 'descendant' | 'other' relative to the anchor.
  function lineage(model, rootId) {
    const out = new Map();
    for (const id of model.people.keys()) out.set(id, 'other');
    if (!model.people.has(rootId)) return out;
    const walk = (kind, label) => {
      const stack = [rootId];
      const seen = new Set([rootId]);
      while (stack.length) {
        for (const s of neighbours(model, stack.pop())) {
          if (s.kind !== kind || seen.has(s.to) || !model.people.has(s.to)) continue;
          seen.add(s.to);
          out.set(s.to, label);
          stack.push(s.to);
        }
      }
    };
    walk('parent', 'ancestor');
    walk('child', 'descendant');
    out.set(rootId, 'self');
    return out;
  }

  /**
   * Is the link parent -> child part of the anchor's direct line? Upwards the
   * child is the anchor or one of its ancestors and the parent an ancestor;
   * downwards the parent is the anchor or a descendant and the child a descendant.
   */
  function onLine(lineageMap, parentId, childId) {
    const p = lineageMap.get(parentId);
    const c = lineageMap.get(childId);
    return (p === 'ancestor' && (c === 'self' || c === 'ancestor'))
      || (c === 'descendant' && (p === 'self' || p === 'descendant'));
  }

  /**
   * The anchor's direct line, for the siblings switch: the anchor, all
   * ancestors and descendants, and the partners of the anchor and of the
   * descendants (the other parent of each child). Siblings, aunts and uncles,
   * in-laws and step-parents stay out, with everyone behind them.
   */
  function directLine(model, rootId) {
    const kin = lineage(model, rootId);
    const keep = new Set();
    for (const [id, k] of kin) if (k !== 'other') keep.add(id);
    for (const id of [...keep]) {
      if (kin.get(id) === 'ancestor') continue;
      for (const n of neighbours(model, id)) if (n.kind === 'spouse' && model.people.has(n.to)) keep.add(n.to);
    }
    return keep;
  }

  /**
   * Who is on the map for an anchor, by the two switches, which do not depend on each other:
   * `net` is the part of the family that is laid out, `around` the people on it drawn faint.
   *   siblings   the brothers and sisters (half ones too) of the anchor and of each ancestor join
   *              the direct line, without their own families
   *   surround   everyone else is on the map as well, faint
   * `also`: people who are on the map whatever the switches say (a story's: storyKeep()).
   */
  function scope(model, rootId, { siblings, surround, also }) {
    const shown = directLine(model, rootId);
    for (const id of also || []) if (model.people.has(id)) shown.add(id);
    if (siblings) {
      const kin = lineage(model, rootId);
      for (const id of [...shown]) {
        if (kin.get(id) === 'descendant' || !kin.has(id) || kin.get(id) === 'other') continue;
        const born = model.families.get(model.people.get(id)?.famc);
        for (const parent of born ? [born.husband, born.wife] : []) {
          for (const f of model.people.get(parent)?.fams || []) {
            for (const child of model.families.get(f)?.children || []) if (model.people.has(child)) shown.add(child);
          }
        }
      }
    }
    if (!surround) return { net: restrict(model, shown), around: new Set() };
    return { net: model, around: new Set([...model.people.keys()].filter(id => !shown.has(id))) };
  }

  // The same model reduced to the people in `keep`: families lose the slots
  // of everyone else (and go when nobody is left), links between kept people stay.
  function restrict(model, keep) {
    const has = id => Boolean(id) && keep.has(id);
    const people = new Map([...model.people].filter(([id]) => keep.has(id)));
    const families = new Map();
    for (const f of model.families.values()) {
      const g = { ...f, husband: has(f.husband) ? f.husband : '', wife: has(f.wife) ? f.wife : '', children: f.children.filter(has) };
      if (g.husband || g.wife || g.children.length) families.set(f.id, g);
    }
    const links = model.links.filter(l => keep.has(l.a) && keep.has(l.b));
    return { people, families, links, sources: model.sources };
  }

  /* ---------- relationship: how B is related to A ---------- */

  // Shortest path from a to b, as ids, along the given kinds of steps.
  function shortestPath(model, a, b, kinds) {
    const prev = new Map([[a, null]]);
    const queue = [a];
    for (let i = 0; i < queue.length && !prev.has(b); i++) {
      for (const n of neighbours(model, queue[i])) {
        if (!kinds.has(n.kind) || prev.has(n.to) || !model.people.has(n.to)) continue;
        prev.set(n.to, queue[i]);
        queue.push(n.to);
      }
    }
    if (!prev.has(b)) return null;
    const path = [];
    for (let id = b; id !== null; id = prev.get(id)) path.unshift(id);
    return path;
  }

  const parentsOf = (model, id) => {
    const f = model.families.get(model.people.get(id)?.famc);
    return f ? [f.husband, f.wife].filter(Boolean) : [];
  };

  // the kind of each step along a path: 'up', 'down' or 'spouse'
  function stepsOf(model, path) {
    return path.slice(1).map((id, i) => neighbours(model, path[i]).find(n => n.to === id).kind)
      .map(k => (k === 'parent' ? 'up' : k === 'child' ? 'down' : 'spouse'));
  }

  // {u, d} for steps that go up u times and then down d times, else null
  function updown(steps) {
    const u = steps.findIndex(s => s !== 'up');
    const ups = u < 0 ? steps.length : u;
    return steps.slice(ups).every(s => s === 'down') ? { u: ups, d: steps.length - ups } : null;
  }

  // The kinship names live in resources/lang/kinship.js (window.LupeKinship in the browser).
  const kinship = () => (typeof module === 'object' && module.exports ? require('../lang/kinship.js') : self.LupeKinship);

  /**
   * How B is related to A: the path between them (ids, A first), the
   * relation as a description without words (see kinship.js) and its name
   * in the given language ("Großtante" / "Great-aunt", "Schwager" /
   * "Brother-in-law"). Blood relations come first; only without one does the
   * path run through marriages. null when they are not connected.
   */
  function relationship(model, a, b, language = 'en') {
    if (!model.people.has(a) || !model.people.has(b)) return null;
    // a blood line counts only through a common ancestor; down and up again
    // through a shared child is a couple, which the path with marriages finds
    const bloodPath = shortestPath(model, a, b, new Set(['parent', 'child']));
    const path = bloodPath && updown(stepsOf(model, bloodPath)) ? bloodPath
      : shortestPath(model, a, b, new Set(['parent', 'child', 'spouse']));
    if (!path) return null;
    const steps = stepsOf(model, path);
    const sex = id => model.people.get(id).sex;
    const label = id => model.people.get(id).label;
    const married = (x, y) => [...model.families.values()].some(f =>
      ((f.husband === x && f.wife === y) || (f.husband === y && f.wife === x)) && f.marriage);
    const blood = (from, to, u, d) => {
      const pa = parentsOf(model, from), pb = parentsOf(model, to);
      const half = u === 1 && d === 1 && pa.length === 2 && pb.length === 2 && pa.filter(p => pb.includes(p)).length === 1;
      return { type: 'blood', u, d, sex: sex(to), half };
    };
    const partner = (x, y) => ({ type: 'partner', sex: sex(y), married: married(x, y) });

    let description = { type: 'married' };
    const direct = updown(steps);
    if (direct) description = blood(a, b, direct.u, direct.d);
    else if (steps[0] === 'spouse' && updown(steps.slice(1))) {
      // the partner's family
      const { u, d } = updown(steps.slice(1));
      if (u === 0 && d === 0) description = partner(a, b);
      else if (u === 1 && d === 0) description = { type: 'parentInLaw', sex: sex(b) };
      else if (u === 1 && d === 1) description = { type: 'siblingInLaw', sex: sex(b) };
      else description = { type: 'partnersRelative', blood: blood(path[1], b, u, d), who: partner(a, path[1]), label: label(path[1]) };
    } else if (steps[steps.length - 1] === 'spouse' && updown(steps.slice(0, -1))) {
      // the partner of a blood relative
      const { u, d } = updown(steps.slice(0, -1));
      const via = path[path.length - 2];
      if (u === 1 && d === 0) description = { type: 'stepParent', sex: sex(b) };
      else if (u === 0 && d === 1) description = { type: 'childInLaw', sex: sex(b) };
      else if (u === 1 && d === 1) description = { type: 'siblingInLaw', sex: sex(b) };
      // uncles and aunts, nephews and nieces by marriage: the same word for b's sex
      else if (d === 1 || (u === 1 && d === 2)) description = { type: 'byMarriage', blood: { type: 'blood', u, d, sex: sex(b), half: false } };
      else description = { type: 'of', who: partner(via, b), blood: blood(a, via, u, d), label: label(via) };
    }
    return { path, steps, description, name: kinship().name(description, language) };
  }

  // The page's address for an anchor and a view ('tree' or 'lens'), from the
  // route with __XREF__; works for webtrees' pretty URLs and for ?route=.
  // `story`: the key of the story shown on the map, if one is.
  function chartUrl(template, xref, view, base, story) {
    const u = new URL(template.replace('__XREF__', encodeURIComponent(xref)), base);
    u.searchParams.set('ansicht', { lens: 'lupe', time: 'zeit' }[view] || 'baum');
    if (story) u.searchParams.set('geschichte', story);
    return u.pathname + u.search;
  }

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

  // The tree view: world to screen without distortion, sizes scale with zoom.
  // `stretch` widens the world horizontally only (room for the lines between
  // the columns) without making the cards wider.
  const plainX = { x: v => v, inv: v => v };
  function flatView(p, cam, zoom, w, h, xs = plainX) {
    return { x: w / 2 + (xs.x(p.x) - xs.x(cam.x)) * zoom, y: h / 2 + (p.y - cam.y) * zoom, k: zoom };
  }

  /**
   * The camera of the tree view that shows all `points` (world positions of people): the
   * middle of them, and the zoom at which they fill `fill` of the window (cards included),
   * between `min` and `max`. null without points.
   */
  function frame(points, w, h, { cardW, cardH, min, max, fill = 0.8, xs = plainX }) {
    if (!points.length) return null;
    const sx = points.map(p => xs.x(p.x)), ys = points.map(p => p.y);
    const left = Math.min(...sx), right = Math.max(...sx), top = Math.min(...ys), bottom = Math.max(...ys);
    const zoom = Math.min(w * fill / (right - left + cardW), h * fill / (bottom - top + cardH));
    return { x: xs.inv((left + right) / 2), y: (top + bottom) / 2, zoom: clamp(zoom, min, max) };
  }

  // Camera after zooming from `from` to `to` so the point under `pointer`
  // (screen coordinates) stays where it is.
  function zoomAt(cam, from, to, pointer, w, h, xs = plainX) {
    const dx = pointer.x - w / 2, dy = pointer.y - h / 2;
    return { x: xs.inv(xs.x(cam.x) + dx / from - dx / to), y: cam.y + dy / from - dy / to };
  }

  /*
   * Horizontal room for the tree view: columns sit colX apart in the world,
   * on screen each gap gets what its lanes need (laneW per lane plus a margin
   * on either side, at least minGap) next to the cards (cardW). `lanes` maps
   * a gap (the column left of it) to its number of lanes. x() maps world x
   * to the spread-out x, inv() back; both piecewise linear between the
   * column centres, so the order and the camera stay continuous.
   */
  function columnScale(lanes, { colX, cardW, laneW, minGap }) {
    const gap = c => Math.max(minGap, laneW * ((lanes.get(c) || 0) + 1));
    const cols = [...lanes.keys()];
    const lo = Math.min(0, ...cols), hi = Math.max(0, ...cols) + 1;
    const at = new Map([[0, 0]]);
    for (let c = 0; c < hi; c++) at.set(c + 1, at.get(c) + cardW + gap(c));
    for (let c = 0; c > lo; c--) at.set(c - 1, at.get(c) - cardW - gap(c - 1));
    const step = cardW + minGap;
    const x = v => {
      const c = Math.floor(v / colX), t = v / colX - c;
      if (c < lo) return at.get(lo) + (v / colX - lo) * step;
      if (c >= hi) return at.get(hi) + (v / colX - hi) * step;
      return at.get(c) + t * (at.get(c + 1) - at.get(c));
    };
    const inv = f => {
      if (f <= at.get(lo)) return (lo + (f - at.get(lo)) / step) * colX;
      if (f >= at.get(hi)) return (hi + (f - at.get(hi)) / step) * colX;
      let c = lo;
      while (at.get(c + 1) < f) c++;
      return (c + (f - at.get(c)) / (at.get(c + 1) - at.get(c))) * colX;
    };
    return { x, inv, gap };
  }

  /*
   * Lanes for the tree view's lines. In the gap right of a column every family
   * runs one vertical line: its parents' lines come in from the left at their
   * heights (`parents`, y) and its children's lines leave to the right
   * (`kids`, y). Of two families whose lines share heights, the one on the
   * left lane crosses the other's vertical with each child line that lies
   * within it, the one on the right with each parent line.
   *
   * laneTracks decides, for every two families whose lines share heights,
   * which of them runs left of the other: the way round that crosses less.
   * The pairs with the most to gain are settled first; a pair that would
   * close a circle (a left of b, b left of c, c left of a) goes the other way
   * round. What comes out is an order without circles, and a family's lane is
   * the longest chain of families that must run left of it: families whose
   * lines never share heights are not compared and share a lane where they
   * can, so a gap is as narrow as that order allows. (Channel routing in
   * circuit layout works the same way: a graph of who must be left of whom,
   * then tracks filled from the left.) Returns id => {lane, lanes}.
   */
  const spanOf = f => { const ys = [...f.parents, ...f.kids]; return [Math.min(...ys), Math.max(...ys)]; };
  const inside = (y, [a, b]) => y > a && y < b;
  // crossings when a has the lane left of b
  const pairCrossings = (a, b, sa = spanOf(a), sb = spanOf(b)) =>
    a.kids.filter(y => inside(y, sb)).length + b.parents.filter(y => inside(y, sa)).length;

  function laneTracks(families, margin = 0) {
    const fams = [...families].sort((a, b) => Math.min(...a.parents) - Math.min(...b.parents) || (a.id < b.id ? -1 : 1));
    const spans = new Map(fams.map(f => [f.id, spanOf(f)]));
    const overlap = (x, y) => x[0] < y[1] + margin && y[0] < x[1] + margin;
    // every two families that need two lanes, and what it saves to have the second one on the left
    const pairs = [];
    for (let i = 0; i < fams.length; i++) {
      for (let j = i + 1; j < fams.length; j++) {
        const a = fams[i], b = fams[j], sa = spans.get(a.id), sb = spans.get(b.id);
        if (overlap(sa, sb)) pairs.push({ a, b, gain: pairCrossings(a, b, sa, sb) - pairCrossings(b, a, sb, sa) });
      }
    }
    pairs.sort((p, q) => Math.abs(q.gain) - Math.abs(p.gain));
    // who runs right of whom, never in a circle
    const rightOf = new Map(fams.map(f => [f.id, []]));
    const reaches = (from, to, seen = new Set()) => {
      if (from === to) return true;
      seen.add(from);
      return rightOf.get(from).some(next => !seen.has(next) && reaches(next, to, seen));
    };
    for (const { a, b, gain } of pairs) {
      let [left, right] = gain > 0 ? [b, a] : [a, b];
      if (reaches(right.id, left.id)) [left, right] = [right, left];
      rightOf.get(left.id).push(right.id);
    }
    // a family's lane: the longest chain of families left of it
    const leftOf = new Map(fams.map(f => [f.id, []]));
    for (const [left, rights] of rightOf) for (const r of rights) leftOf.get(r).push(left);
    const out = new Map();
    const laneOf = id => {
      if (!out.has(id)) {
        out.set(id, { lane: 0 }); // (set first: there is no circle, this only guards against one)
        out.get(id).lane = Math.max(-1, ...leftOf.get(id).map(laneOf)) + 1;
      }
      return out.get(id).lane;
    };
    const lanes = Math.max(0, ...fams.map(f => laneOf(f.id) + 1));
    for (const v of out.values()) v.lanes = lanes;
    return out;
  }

  // How many line crossings the lanes give (for tests and comparisons).
  function laneCrossings(families, lanes) {
    let n = 0;
    for (const a of families) {
      for (const b of families) if (lanes.get(a.id).lane < lanes.get(b.id).lane) n += pairCrossings(a, b);
    }
    return n;
  }

  // Steps from rootId to everyone within `max` links (parent, child, partner).
  function distances(model, rootId, max) {
    const out = new Map();
    if (!model.people.has(rootId)) return out;
    out.set(rootId, 0);
    let ring = [rootId];
    for (let d = 1; d <= max && ring.length; d++) {
      const next = [];
      for (const id of ring) {
        for (const n of neighbours(model, id)) {
          if (!out.has(n.to) && model.people.has(n.to)) { out.set(n.to, d); next.push(n.to); }
        }
      }
      ring = next;
    }
    return out;
  }

  /*
   * One step of the map's physics (vertical only; columns are generations).
   * Every person is a damped particle: a spring pulls them to their rest
   * position from the layout, links pull relatives together, and the person
   * under the lens pulls their family in, by `pull` (stronger the nearer the
   * relation). Then nobody may overlap in a column, in the rest order; the
   * person under the lens (`fixed`) holds still and people on the wrong side
   * of each other glide past over a few steps. Speed is capped so the map
   * glides and never jumps. Returns the motion left, so
   * the caller can stop when everything is at rest.
   *
   * sim: { ids, col, y, v, target, links: [{a, b}], pull: Map, focusY, fixed }
   */
  function physicsStep(sim, opts) {
    const rowY = opts.rowY;
    const spring = opts.spring ?? 0.03, link = opts.link ?? 0.02, focus = opts.focus ?? 0.2;
    const damping = opts.damping ?? 0.8, maxStep = rowY / 2;
    const force = new Map();
    for (const id of sim.ids) force.set(id, spring * (sim.target.get(id) - sim.y.get(id)));
    for (const l of sim.links) {
      if (!force.has(l.a) || !force.has(l.b)) continue;
      const d = link * (sim.y.get(l.b) - sim.y.get(l.a));
      force.set(l.a, force.get(l.a) + d);
      force.set(l.b, force.get(l.b) - d);
    }
    for (const [id, k] of sim.pull) {
      if (force.has(id)) force.set(id, force.get(id) + focus * k * (sim.focusY - sim.y.get(id)));
    }

    const before = new Map(sim.ids.map(id => [id, sim.y.get(id)]));
    for (const id of sim.ids) {
      if (id === sim.fixed) continue;
      const v = clamp((sim.v.get(id) + force.get(id)) * damping, -maxStep, maxStep);
      sim.y.set(id, sim.y.get(id) + (Math.abs(v) < 1e-4 ? 0 : v));
    }

    // No overlaps within a column, in the rest order: the people of a column
    // are placed as close to where they are as the rest order allows (each
    // clear of the next), the person under the lens holding still. Whoever
    // is still on the wrong side of someone (after a new anchor or the
    // siblings switch) glides there at most half a row per step; everybody
    // else moves straight to their place, so nobody overlaps at rest.
    const columns = new Map();
    for (const id of sim.ids) {
      const c = sim.col.get(id);
      if (!columns.has(c)) columns.set(c, []);
      columns.get(c).push(id);
    }
    const byTarget = (p, q) => sim.target.get(p) - sim.target.get(q) || (p < q ? -1 : 1);
    for (const list of columns.values()) {
      if (list.length < 2) continue;
      list.sort(byTarget);
      const now = [...list].sort((p, q) => sim.y.get(p) - sim.y.get(q) || byTarget(p, q));
      const placed = place(list.map(id => sim.y.get(id)), list.map(() => rowY), list.map(id => (id === sim.fixed ? 1e9 : 1)));
      list.forEach((id, i) => {
        if (id === sim.fixed) return;
        let d = placed[i] - sim.y.get(id);
        if (now[i] !== id) d = clamp(d, -maxStep, maxStep);
        if (Math.abs(d) > 1e-9) sim.y.set(id, sim.y.get(id) + d);
      });
    }

    // The velocity is what actually happened, so pressing against a
    // neighbour does not build up speed; the motion left is the same.
    let energy = 0;
    for (const id of sim.ids) {
      const moved = sim.y.get(id) - before.get(id);
      sim.v.set(id, Math.abs(moved) < 1e-4 ? 0 : moved);
      energy += Math.abs(moved);
    }
    return energy;
  }

  function analyse(model, rootId) {
    return { root: rootId, gen: generations(model, rootId), conf: confidence(model, rootId), lineage: lineage(model, rootId) };
  }

  /* ---------- layout ---------- */

  const collator = new Intl.Collator('de');
  const byName = (a, b) => collator.compare(a.surname || '', b.surname || '') || collator.compare(a.label, b.label) || (a.id < b.id ? -1 : 1);

  /*
   * Isotonic regression with minimum gaps (pool adjacent violators). Given
   * items in their final order, a desired centre and a height each, returns
   * the centres closest to the desired ones (least squares, weighted) that
   * keep every item clear of its neighbours.
   */
  function place(targets, heights, weights) {
    const n = targets.length;
    if (!n) return [];
    const off = new Array(n).fill(0);
    for (let i = 1; i < n; i++) off[i] = off[i - 1] + (heights[i - 1] + heights[i]) / 2;
    const stack = []; // {sum, w, count}
    for (let i = 0; i < n; i++) {
      stack.push({ sum: (targets[i] - off[i]) * weights[i], w: weights[i], count: 1 });
      while (stack.length > 1) {
        const b = stack[stack.length - 1], a = stack[stack.length - 2];
        if (a.sum / a.w <= b.sum / b.w) break;
        stack.splice(stack.length - 2, 2, { sum: a.sum + b.sum, w: a.w + b.w, count: a.count + b.count });
      }
    }
    const out = [];
    for (const b of stack) for (let k = 0; k < b.count; k++) out.push(b.sum / b.w + off[out.length]);
    return out;
  }

  // Length plus crossings, each link weighted by how close it is to the
  // anchor: the lens shows the near family big, so that is where a short,
  // uncrossed link matters most; far away a detour costs little.
  function cost(model, y, rowY, colOf, near) {
    let total = 0;
    for (const l of model.links) total += near(l.a, l.b) * Math.abs(y.get(l.a) - y.get(l.b));
    const groups = new Map();
    for (const l of model.links) {
      if (l.kind !== 'parent') continue;
      const k = colOf(l.a) + '>' + colOf(l.b);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push([y.get(l.a), y.get(l.b), near(l.a, l.b)]);
    }
    for (const g of groups.values()) {
      for (let i = 0; i < g.length; i++) {
        for (let j = i + 1; j < g.length; j++) {
          if ((g[i][0] - g[j][0]) * (g[i][1] - g[j][1]) < 0) total += rowY * 2 * Math.max(g[i][2], g[j][2]);
        }
      }
    }
    return total;
  }

  /* Contours: for every column the extent [lo, hi] a unit covers, relative to
   * the unit's own anchor person at y = 0. */

  function single(id, colOf, rowY) {
    return { contour: new Map([[colOf(id), { lo: -rowY / 2, hi: rowY / 2 }]]), ys: new Map([[id, 0]]) };
  }

  // Copy `part` into `into`, moved by dy.
  function merge(into, part, dy) {
    for (const [c, e] of part.contour) {
      const at = into.contour.get(c);
      const lo = e.lo + dy, hi = e.hi + dy;
      into.contour.set(c, at ? { lo: Math.min(at.lo, lo), hi: Math.max(at.hi, hi) } : { lo, hi });
    }
    for (const [id, y] of part.ys) into.ys.set(id, y + dy);
    return into;
  }

  // Smallest distance between the anchors of `upper` and `lower` so that they
  // do not overlap in any column they share (-Infinity when they share none).
  function separation(upper, lower, gap) {
    let d = -Infinity;
    for (const [c, e] of upper.contour) {
      const o = lower.contour.get(c);
      if (o) d = Math.max(d, e.hi - o.lo + gap);
    }
    return d;
  }

  // Units one below the other, each as close to the ones above as their
  // contours allow; the result is anchored on the unit at index `anchorAt`.
  function stackUnits(units, gap, anchorAt) {
    const out = { contour: new Map(), ys: new Map() };
    const at = [];
    units.forEach((u, i) => {
      const d = i === 0 ? 0 : separation(out, u, gap);
      at.push(d === -Infinity ? at[i - 1] : d);
      merge(out, u, at[i]);
    });
    return merge({ contour: new Map(), ys: new Map() }, out, -at[anchorAt]);
  }

  const extent = u => {
    const es = [...u.contour.values()];
    return { lo: Math.min(...es.map(e => e.lo)), hi: Math.max(...es.map(e => e.hi)) };
  };

  /*
   * The layout is built around the anchor, the way a genealogist draws it.
   * Generations are columns. Every ancestor sits between their two parents;
   * the father's brothers and sisters (with their own families) go above him,
   * the mother's below her, so the line itself stays compact. Partners sit
   * next to their person, children to the right of them. Each part is packed
   * against its neighbours by its outline per column (contours), so nothing
   * overlaps and nothing is further apart than it has to be.
   *
   * Whoever the anchor's tree does not reach (in-laws' parents, separate
   * branches) is then fitted in next to the people they are linked to, into
   * the nearest free row, so the anchor's tree never moves for them.
   */
  function layout(model, gen, opts = {}) {
    // Moving the inner grandparent's brothers and sisters outwards keeps the
    // line short in big families but can cost a crossing in small ones: try
    // both, keep the arrangement that scores better near the anchor.
    if (opts.inward !== undefined) return arrange(model, gen, opts, opts.inward).pos;
    const a = arrange(model, gen, opts, true);
    const b = arrange(model, gen, opts, false);
    return a.score <= b.score ? a.pos : b.pos;
  }

  function arrange(model, gen, opts, inward) {
    const colX = opts.colX ?? 300, rowY = opts.rowY ?? 104;
    const gap = rowY * 0.2; // a little air between families
    const maxGen = Math.max(0, ...gen.values());
    const col = id => gen.has(id) ? gen.get(id) : maxGen + 2; // unconnected people: own column
    const has = id => Boolean(id) && model.people.has(id);
    const placed = new Set();
    const take = id => { if (!has(id) || placed.has(id)) return false; placed.add(id); return true; };

    // A person with partners next to them and, when `deep`, to the right the
    // children of every family except `skip` (the one that continues the line
    // elsewhere). Brothers and sisters of the line come without their children:
    // those are fitted in afterwards, so they cannot push the line apart.
    // `outer` ('top' or 'bottom') puts further partners on that side, away
    // from the line.
    function descendants(id, skip, deep, outer) {
      const block = [id];
      const kids = [];
      const fams = (model.people.get(id).fams || []).map(f => model.families.get(f)).filter(f => f && f.id !== skip);
      fams.forEach((f, i) => {
        const partner = f.husband === id ? f.wife : f.husband;
        if (take(partner)) {
          if (outer === 'top' || (!outer && i === 0 && fams.length > 1)) block.unshift(partner); else block.push(partner);
        }
        if (deep) for (const c of f.children) if (take(c)) kids.push(descendants(c, null, true));
      });

      const self = block.indexOf(id);
      const u = { contour: new Map(), ys: new Map() };
      block.forEach((p, k) => merge(u, single(p, col, rowY), (k - self) * rowY));
      if (kids.length) {
        const children = stackUnits(kids, gap, 0);
        const span = extent(children);
        const blockMid = (block.length - 1 - 2 * self) * rowY / 2;
        let dy = blockMid - (span.lo + span.hi) / 2;
        // odd data (a child in the parent's column) must still not overlap
        const clash = separation(u, children, gap);
        if (clash > -Infinity && dy < clash) dy = clash;
        merge(u, children, dy);
      }
      return u;
    }

    // A person of the line with their brothers and sisters in the same column
    // and both parents' units to the left. `outer` is the side of the whole
    // branch: everything on the father's side grows upwards, everything on
    // the mother's side downwards, so no family ends up between the two.
    // How many generations up the line is drawn strictly (child between its
    // parents). Further up, a strict pedigree would push the anchor's own
    // parents a quarter of the tree away, out of the lens; those ancestors
    // are fitted in next to their child instead, like everybody else.
    const STRICT = 2;
    // `inner` marks the parent on the inside of a branch (the father's mother,
    // the mother's father): their brothers and sisters are handed back as
    // `extras`, and the caller puts them beyond the outer parent, so they do
    // not push the couple apart.
    function line(id, outer, lineFamily, depth = 0, inner = false) {
      const p = model.people.get(id);
      const pf = model.families.get(p.famc);
      const sibs = pf ? pf.children.filter(c => c !== id && take(c)) : [];
      const self = descendants(id, lineFamily, !outer, outer);
      const sibUnits = sibs.map(s => descendants(s, null, false, outer));

      let group;
      if (inner) group = self;
      else if (outer === 'top') group = stackUnits([...sibUnits, self], gap, sibUnits.length);
      else if (outer === 'bottom') group = stackUnits([self, ...sibUnits], gap, 0);
      else {
        // the anchor keeps the family's own order of children
        const order = pf ? pf.children.filter(c => c === id || sibs.includes(c)) : [id];
        group = stackUnits(order.map(c => (c === id ? self : sibUnits[sibs.indexOf(c)])), gap, order.indexOf(id));
      }

      const climb = depth < STRICT && pf;
      const fatherLine = climb && take(pf.husband) ? line(pf.husband, outer || 'top', pf.id, depth + 1, inward && outer === 'bottom') : null;
      const motherLine = climb && take(pf.wife) ? line(pf.wife, outer || 'bottom', pf.id, depth + 1, inward && outer === 'top') : null;
      const father = fatherLine && fatherLine.unit;
      const mother = motherLine && motherLine.unit;
      const extras = [...(fatherLine ? fatherLine.extras : []), ...(motherLine ? motherLine.extras : [])];

      // Distances to each parent: what the contours need, at least one row.
      const need = d => (d === -Infinity ? 0 : Math.max(0, d));
      let up = father ? need(separation(father, group, gap)) : 0;
      let down = mother ? need(separation(group, mother, gap)) : 0;
      if (father && mother) {
        const missing = Math.max(separation(father, mother, gap), rowY) - up - down;
        // Room the two parents need beyond that goes to the outer side, so the
        // child stays close to the middle of the whole tree; only the anchor
        // sits evenly between its parents.
        if (missing > 0 && outer === 'top') up += missing;
        else if (missing > 0 && outer === 'bottom') down += missing;
        else if (missing > 0) {
          const even = Math.min(missing, Math.abs(up - down));
          const rest = (missing - even) / 2;
          if (up < down) { up += even + rest; down += rest; } else { down += even + rest; up += rest; }
        }
      }
      const out = merge({ contour: new Map(), ys: new Map() }, group, 0);
      if (father) merge(out, father, -up);
      if (mother) merge(out, mother, down);
      // the inner parent's brothers and sisters, beyond the outer parent
      for (const extra of extras) {
        if (outer === 'bottom') merge(out, extra, Math.max(0, separation(out, extra, gap)));
        else merge(out, extra, Math.min(0, -separation(extra, out, gap)));
      }
      return { unit: out, extras: inner ? sibUnits : [] };
    }

    const y = new Map();
    const strict = [];
    if (has(opts.root)) {
      take(opts.root);
      for (const [id, v] of line(opts.root, null, null).unit.ys) { y.set(id, v); strict.push(id); }
    }

    // Everyone else (cousins, in-laws, other branches) comes in whole
    // families: the children of a family already on the map, the parents of a
    // person on it, a further partner. Each such unit goes as close to its
    // people as the free space allows, nearest to the anchor first, so the
    // anchor's tree never moves for them.
    const occupied = new Map(); // column -> [[lo, hi]]
    const occupy = u => {
      for (const [id, v] of u.ys) {
        y.set(id, v);
        const c = col(id);
        if (!occupied.has(c)) occupied.set(c, []);
        occupied.get(c).push([v - rowY / 2, v + rowY / 2]);
      }
    };
    const fits = (u, dy) => {
      for (const [c, e] of u.contour) {
        for (const [lo, hi] of occupied.get(c) || []) {
          if (e.lo + dy < hi + gap / 2 - 1e-6 && e.hi + dy > lo - gap / 2 + 1e-6) return false;
        }
      }
      return true;
    };
    // Offset of the unit's anchor nearest to `want` where it overlaps nothing.
    const fit = (u, want) => {
      const options = [want];
      for (const [c, e] of u.contour) {
        for (const [lo, hi] of occupied.get(c) || []) options.push(hi - e.lo + gap / 2, lo - e.hi - gap / 2);
      }
      options.sort((p, q) => Math.abs(p - want) - Math.abs(q - want) || p - q);
      return options.find(dy => fits(u, dy));
    };
    const settle = (u, want) => occupy(merge({ contour: new Map(), ys: new Map() }, u, fit(u, want)));

    { const tree = { contour: new Map(), ys: new Map(y) }; y.clear(); occupy(tree); }

    const fams = [...model.families.values()];
    const mid = list => list.reduce((t, i) => t + y.get(i), 0) / list.length;
    for (;;) {
      const round = [];
      for (const f of fams) {
        const parents = [f.husband, f.wife].filter(i => y.has(i));
        const kids = f.children.filter(c => has(c) && !placed.has(c));
        if (parents.length && kids.length) {
          kids.forEach(c => placed.add(c));
          const units = kids.map(c => descendants(c, null, true));
          const u = stackUnits(units, gap, 0);
          const span = extent(u);
          round.push([u, mid(parents) - (span.lo + span.hi) / 2, units]);
        }
        const known = f.children.filter(c => y.has(c));
        const up = [f.husband, f.wife].filter(i => has(i) && !placed.has(i));
        if (known.length && up.length) {
          // the couple as one block, centred on their child; their other
          // children follow in the next round, next to them
          placed.add(up[0]);
          const u = descendants(up[0], null, false);
          if (up[1] && take(up[1])) {
            const other = descendants(up[1], null, false);
            merge(u, other, separation(u, other, gap));
          }
          const ys = up.filter(i => u.ys.has(i)).map(i => u.ys.get(i));
          // next to the child on the anchor's line, if there is one
          const lineKid = known.filter(c => strict.includes(c));
          round.push([u, mid(lineKid.length ? lineKid : known) - (Math.min(...ys) + Math.max(...ys)) / 2]);
        }
        const partners = [f.husband, f.wife].filter(i => has(i));
        if (partners.length === 2 && y.has(partners[0]) !== y.has(partners[1])) {
          const [on, off] = y.has(partners[0]) ? partners : [partners[1], partners[0]];
          if (!placed.has(off)) {
            placed.add(off);
            round.push([descendants(off, null, true), y.get(on)]);
          }
        }
      }
      if (!round.length) break;
      round.sort((p, q) => Math.abs(p[1]) - Math.abs(q[1]));
      for (const [u, want, parts] of round) {
        // Brothers and sisters stay one block if that block fits close by;
        // otherwise each goes into the nearest gap on their own.
        if (!parts || parts.length < 2 || Math.abs(fit(u, want) - want) <= 2 * rowY) { settle(u, want); continue; }
        let at = want - (extent(u).hi - extent(u).lo) / 2;
        for (const part of parts) {
          const e = extent(part);
          settle(part, at - e.lo);
          at += e.hi - e.lo + gap;
        }
      }
    }
    // not connected to the anchor at all: one column of their own
    for (const id of [...model.people.keys()].sort()) {
      if (!placed.has(id)) { placed.add(id); settle(descendants(id, null, true), 0); }
    }

    // Then improve on it: sweeps pull everybody who is not part of the
    // anchor's tree towards the people they are linked to (barycentre). The
    // anchor's tree stays fixed; the others are sorted into the gaps of their
    // column (never between the line's parents, never into a gap too small),
    // and spaced inside each gap with `place`. Only sweeps that lower length
    // and crossings are kept.
    const ids = [...model.people.keys()];
    const nbs = new Map(ids.map(i => [i, []]));
    const partners = new Map(ids.map(i => [i, []]));
    for (const l of model.links) {
      nbs.get(l.a).push(l.b); nbs.get(l.b).push(l.a);
      if (l.kind === 'spouse') { partners.get(l.a).push(l.b); partners.get(l.b).push(l.a); }
    }
    // brothers and sisters pull each other a little, so a family's children
    // stay together and their parents' line does not run over the whole column
    const siblingPull = opts.siblingPull ?? 0.25;
    const sibs = new Map();
    if (siblingPull) {
      for (const f of model.families.values()) {
        const ks = f.children.filter(has);
        for (const k of ks) sibs.set(k, ks.filter(o => o !== k));
      }
    }
    const fixed = new Set(strict);
    const byCol = new Map();
    for (const id of ids) {
      const c = col(id);
      if (!byCol.has(c)) byCol.set(c, { fixed: [], free: [] });
      byCol.get(c)[fixed.has(id) ? 'fixed' : 'free'].push(id);
    }
    for (const c of byCol.values()) c.fixed.sort((p, q) => y.get(p) - y.get(q));
    const cols = [...byCol.keys()].sort((a, b) => a - b);

    function settleColumn(c) {
      const { fixed: walls, free } = byCol.get(c);
      if (!free.length) return;
      // pulled towards the people linked to them, the nearer to the anchor
      // the stronger the pull
      const want = new Map(free.map(id => {
        const list = nbs.get(id);
        if (!list.length) return [id, y.get(id)];
        // weighted median: one far-off relative cannot drag a person away
        const pts = list.map(o => [y.get(o), pull(o)])
          .concat((sibs.get(id) || []).map(o => [y.get(o), pull(o) * siblingPull]))
          .sort((p, q) => p[0] - q[0]);
        const half = pts.reduce((t, p) => t + p[1], 0) / 2;
        let acc = 0;
        for (const [v, k] of pts) { acc += k; if (acc >= half - 1e-9) return [id, v]; }
        return [id, pts[pts.length - 1][0]];
      }));
      free.sort((p, q) => want.get(p) - want.get(q) || y.get(p) - y.get(q) || (p < q ? -1 : 1));
      // couples stay next to each other
      for (const id of [...free]) {
        for (const other of partners.get(id)) {
          const i = free.indexOf(id), j = free.indexOf(other);
          if (j < 0 || Math.abs(i - j) === 1) continue;
          free.splice(j, 1);
          free.splice(free.indexOf(id) + 1, 0, other);
        }
      }
      // gaps between the fixed people: [lo, hi] for the centres, and room
      const gaps = [];
      for (let k = 0; k <= walls.length; k++) {
        const lo = k === 0 ? -Infinity : y.get(walls[k - 1]) + rowY;
        const hi = k === walls.length ? Infinity : y.get(walls[k]) - rowY;
        const shut = k > 0 && k < walls.length && partners.get(walls[k - 1]).includes(walls[k]);
        const room = shut || hi < lo - 1e-6 ? 0 : hi === Infinity || lo === -Infinity ? Infinity : Math.floor((hi - lo) / rowY + 1e-6) + 1;
        gaps.push({ lo, hi, room, ids: [] });
      }
      // everybody stays in the gap they were fitted into; inside it they are
      // re-ordered and re-spaced
      for (const id of free) {
        const v = y.get(id);
        const k = gaps.findIndex(x => v <= x.hi + 1e-6);
        gaps[k < 0 ? gaps.length - 1 : k].ids.push(id);
      }
      for (const gp of gaps) {
        if (!gp.ids.length) continue;
        const centres = place(gp.ids.map(id => want.get(id)), gp.ids.map(() => rowY), gp.ids.map(() => 1));
        for (let i = 0; i < centres.length; i++) {
          centres[i] = Math.max(centres[i], i ? centres[i - 1] + rowY : gp.lo);
        }
        for (let i = centres.length - 1; i >= 0; i--) {
          centres[i] = Math.min(centres[i], i < centres.length - 1 ? centres[i + 1] - rowY : gp.hi);
        }
        gp.ids.forEach((id, i) => y.set(id, centres[i]));
      }
    }

    const far = id => Math.abs(gen.get(id) ?? maxGen + 2);
    const pull = id => 1 / (1 + far(id));
    const near = (a, b) => 1 / (1 + Math.min(far(a), far(b))) ** 2;
    let best = new Map(y);
    let bestCost = cost(model, y, rowY, col, near);
    for (let s = 0; s < (opts.sweeps ?? 16); s++) {
      for (const c of s % 2 === 0 ? cols : [...cols].reverse()) settleColumn(c);
      const now = cost(model, y, rowY, col, near);
      if (now < bestCost - 1e-9) { bestCost = now; best = new Map(y); }
    }

    // Last, exchanges. A sweep moves each person towards their people, and two neighbours can be left
    // the wrong way round: a couple with her above him while his parents stand above her father, so
    // that the two lines cross. In every column two neighbouring blocks (a person with the partners
    // beside them) change places, or a block turns round, where that takes out crossings as they are
    // drawn (drawnCrossings) or, with as many crossings, makes their links shorter. The anchor's tree
    // stays where it is, and nobody leaves the gap between two of its people.
    if (opts.untangle !== false) {
      const linksOf = new Map(ids.map(i => [i, []]));
      for (const l of model.links) { linksOf.get(l.a).push(l); linksOf.get(l.b).push(l); }
      const drawn = drawnFamilies(model, col);
      const famsOf = new Map(ids.map(i => [i, []]));
      const inGap = new Map();
      for (const f of drawn) {
        for (const id of [...f.parents, ...f.kids]) famsOf.get(id).push(f);
        if (!inGap.has(f.gap)) inGap.set(f.gap, []);
        inGap.get(f.gap).push(f);
      }
      // Where each family's lines reach from and to (its people's rows). Two families whose reaches
      // do not meet cannot cross, which spares looking at their children one by one. Kept up to date
      // by `put`, the one way people are moved here.
      const reachOf = new Map();
      const measure = f => {
        let lo = Infinity, hi = -Infinity;
        for (const id of f.parents) { const v = best.get(id); if (v < lo) lo = v; if (v > hi) hi = v; }
        for (const id of f.kids) { const v = best.get(id); if (v < lo) lo = v; if (v > hi) hi = v; }
        reachOf.set(f, [lo, hi]);
      };
      drawn.forEach(measure);
      const put = (people, rows) => {
        people.forEach((id, i) => best.set(id, rows[i]));
        for (const id of people) famsOf.get(id).forEach(measure);
      };
      // What these people's places cost: the crossings of their families' lines with every other
      // family of the same gap, and the length of their own links.
      const local = moved => {
        const mine = new Set(moved.flatMap(id => famsOf.get(id)));
        let crossed = 0, length = 0;
        for (const f of mine) {
          const [lo, hi] = reachOf.get(f);
          for (const g of inGap.get(f.gap)) {
            if (g === f || (mine.has(g) && g.id < f.id)) continue;
            const r = reachOf.get(g);
            if (r[1] <= lo || r[0] >= hi) continue;
            crossed += familiesCross(f, g, best);
          }
        }
        for (const l of new Set(moved.flatMap(id => linksOf.get(id)))) length += near(l.a, l.b) * Math.abs(best.get(l.a) - best.get(l.b));
        return [crossed, length];
      };
      // the order `to` on the rows these people stand on, if that is better
      const tryOrder = (from, to) => {
        const rows = from.map(id => best.get(id));
        const [crossed, length] = local(from);
        put(to, rows);
        const [nowCrossed, nowLength] = local(from);
        if (nowCrossed < crossed || (nowCrossed === crossed && nowLength < length - 1e-9)) return true;
        put(from, rows);
        return false;
      };
      // a column as it stands: runs of free people between the fixed ones (null), each run cut into
      // blocks of partners
      const blocksOf = c => {
        const column = [...byCol.get(c).fixed, ...byCol.get(c).free].sort((p, q) => best.get(p) - best.get(q));
        const blocks = [];
        column.forEach((id, i) => {
          const last = blocks[blocks.length - 1];
          if (fixed.has(id)) blocks.push(null);
          else if (last && i && partners.get(id).includes(column[i - 1])) last.push(id);
          else blocks.push([id]);
        });
        return blocks;
      };
      for (let round = 0, changed = true; changed && round < 12; round++) {
        changed = false;
        for (const c of cols) {
          const blocks = blocksOf(c);
          for (let i = 0; i < blocks.length; i++) {
            const a = blocks[i], b = blocks[i + 1];
            if (a && a.length > 1 && tryOrder(a, [...a].reverse())) { a.reverse(); changed = true; }
            if (a && b && tryOrder([...a, ...b], [...b, ...a])) { blocks[i] = b; blocks[i + 1] = a; changed = true; }
          }
        }
      }
      // Then a block is carried past up to `reach` neighbours, up and down, one at a time, and stays
      // where its families cross least (with as few crossings: where the links are shortest). Two
      // blocks that would have to pass a third are never freed by swapping neighbours alone.
      const reach = opts.sift === false ? 0 : opts.reach ?? 6;
      // two neighbouring blocks change places; what that changes in crossings and in length
      const swap = (blocks, k) => {
        const a = blocks[k], b = blocks[k + 1], both = [...a, ...b];
        const rows = both.map(id => best.get(id));
        const [crossed, length] = local(both);
        put([...b, ...a], rows);
        const [nowCrossed, nowLength] = local(both);
        blocks[k] = b; blocks[k + 1] = a;
        return [nowCrossed - crossed, nowLength - length];
      };
      for (let round = 0, changed = reach > 0; changed && round < 3; round++) {
        changed = false;
        for (const c of cols) {
          const blocks = blocksOf(c);
          for (let i = 0; i < blocks.length; i++) {
            // only a block whose families cross somebody has something to gain
            if (!blocks[i] || !local(blocks[i])[0]) continue;
            // how far the block gets either way, and what each stop costs against where it stands
            let bestStep = 0, bestCrossed = 0, bestLength = 0;
            for (const dir of [-1, 1]) {
              let last = i;
              while (Math.abs(last - i) < reach && blocks[last + dir]) last += dir;
              if (last === i) continue;
              const lo = Math.min(i, last), hi = Math.max(i, last);
              const stood = blocks.slice(lo, hi + 1), people = stood.flat(), rows = people.map(id => best.get(id));
              let crossed = 0, length = 0;
              for (let at = i, steps = 1; at !== last; at += dir, steps++) {
                const [dc, dl] = swap(blocks, dir < 0 ? at - 1 : at);
                crossed += dc; length += dl;
                if (crossed < bestCrossed || (crossed === bestCrossed && length < bestLength - 1e-9)) { bestStep = dir * steps; bestCrossed = crossed; bestLength = length; }
              }
              // back to where everybody stood
              blocks.splice(lo, stood.length, ...stood);
              put(people, rows);
            }
            for (let at = i, left = Math.abs(bestStep), dir = Math.sign(bestStep); left > 0; at += dir, left--) swap(blocks, dir < 0 ? at - 1 : at);
            if (bestStep) changed = true;
          }
        }
      }
      bestCost = cost(model, best, rowY, col, near);
    }

    const pos = new Map();
    for (const id of model.people.keys()) pos.set(id, { x: col(id) * colX, y: best.get(id) });
    return { pos, score: bestCost };
  }

  // Whether the lines between these points run through a view of w × h: the box around the points
  // meets it (with a margin). The tree draws such a family whole, also where its people are outside
  // the view, so a long line does not vanish when the people at its end leave.
  function inView(points, w, h, margin = 0) {
    if (!points.length) return false;
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    return Math.max(...xs) > -margin && Math.min(...xs) < w + margin && Math.max(...ys) > -margin && Math.min(...ys) < h + margin;
  }

  /*
   * The lines as they are drawn. A family's lines meet in one hub in the gap right of its parents,
   * at their mean height, and run from there to each child. Two families of a gap cross where their
   * hubs stand one way round and two of their children the other (right of the hubs), or two of
   * their parents (left of them). A family never crosses itself.
   */
  function drawnFamilies(model, colOf) {
    const out = [];
    for (const f of model.families.values()) {
      const parents = [f.husband, f.wife].filter(id => id && model.people.has(id));
      const kids = f.children.filter(id => model.people.has(id));
      if (parents.length && kids.length) out.push({ id: f.id, parents, kids, gap: Math.max(...parents.map(colOf)) });
    }
    return out;
  }
  const hubY = (f, y) => f.parents.reduce((t, p) => t + y.get(p), 0) / f.parents.length;
  // how often the lines of two families of one gap cross
  function familiesCross(f, g, y) {
    const d = hubY(f, y) - hubY(g, y);
    let n = 0;
    for (const c of f.kids) for (const k of g.kids) if (d * (y.get(c) - y.get(k)) < 0) n++;
    for (const p of f.parents) for (const q of g.parents) if ((y.get(p) - y.get(q)) * d < 0) n++;
    return n;
  }
  function drawnCrossings(model, pos) {
    const y = new Map([...pos].map(([id, p]) => [id, p.y]));
    const fams = drawnFamilies(model, id => pos.get(id).x);
    let n = 0;
    for (let i = 0; i < fams.length; i++) {
      for (let j = i + 1; j < fams.length; j++) if (fams[i].gap === fams[j].gap) n += familiesCross(fams[i], fams[j], y);
    }
    return n;
  }

  // Crossings between parent links that run between the same two columns.
  function countCrossings(links, y, colOf) {
    const groups = new Map();
    for (const l of links) {
      if (l.kind !== 'parent') continue;
      const k = colOf(l.a) + '>' + colOf(l.b);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push([y.get(l.a), y.get(l.b)]);
    }
    let n = 0;
    for (const g of groups.values()) {
      for (let i = 0; i < g.length; i++) {
        for (let j = i + 1; j < g.length; j++) if ((g[i][0] - g[j][0]) * (g[i][1] - g[j][1]) < 0) n++;
      }
    }
    return n;
  }

  // Edge length and crossings of a finished layout, for tests and tuning;
  // `kind` ('parent' or 'spouse') limits the lengths to those links.
  function layoutStats(model, pos, kind) {
    const y = new Map([...pos].map(([id, p]) => [id, p.y]));
    let total = 0, max = 0;
    for (const l of model.links) {
      if (kind && l.kind !== kind) continue;
      const d = Math.abs(y.get(l.a) - y.get(l.b));
      total += d;
      if (d > max) max = d;
    }
    return { total, max, crossings: countCrossings(model.links, y, id => pos.get(id).x) };
  }

  /* ---------- years along the columns ---------- */

  /**
   * A rough year for every generation column, for orientation on the map:
   * the median birth year of its people, rounded to `step` years. A column
   * without any known year is estimated from the nearest column with one,
   * 30 years a generation. Without any year at all: none.
   */
  function columnYears(model, gen, { step = 25, perGeneration = 30 } = {}) {
    const byCol = new Map();
    for (const [id, c] of gen) {
      if (!byCol.has(c)) byCol.set(c, []);
      const p = model.people.get(id);
      if (p && !p.private && p.birth?.year != null) byCol.get(c).push(p.birth.year);
    }
    const median = ys => {
      const s = [...ys].sort((a, b) => a - b), m = s.length >> 1;
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    };
    const known = new Map([...byCol].filter(([, ys]) => ys.length).map(([c, ys]) => [c, median(ys)]));
    const out = new Map();
    if (!known.size) return out;
    for (const c of byCol.keys()) {
      let year = known.get(c);
      if (year === undefined) {
        let best = Infinity;
        const guesses = [];
        for (const [k, y] of known) {
          const d = Math.abs(k - c);
          if (d < best) { best = d; guesses.length = 0; }
          if (d === best) guesses.push(y + (c - k) * perGeneration);
        }
        year = guesses.reduce((a, b) => a + b, 0) / guesses.length;
      }
      out.set(c, Math.round(year / step) * step);
    }
    return out;
  }

  /**
   * A time ruler along the map: `points` are the columns on screen ({x,
   * year}), the years in between follow each stretch linearly (a lens
   * squeezes the outer columns). A tick every ten years ('minor'), the
   * fifties bigger ('mid'), the centuries biggest ('major'). Ticks closer
   * than `minGap` pixels are left out, decades first, then the fifties;
   * a column whose year does not rise is skipped.
   */
  // the columns from left to right, without those whose year does not rise
  function rising(points) {
    const pts = [];
    for (const p of [...points].sort((a, b) => a.x - b.x)) {
      if (!pts.length || (p.year > pts[pts.length - 1].year && p.x > pts[pts.length - 1].x)) pts.push(p);
    }
    return pts;
  }

  function timeRuler(points, { minGap = 7 } = {}) {
    const pts = rising(points);
    const ticks = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      const perYear = (b.x - a.x) / (b.year - a.year);
      const last = i + 2 === pts.length;
      for (let y = Math.ceil(a.year / 10) * 10; y < b.year || (last && y === b.year); y += 10) {
        const kind = y % 100 === 0 ? 'major' : y % 50 === 0 ? 'mid' : 'minor';
        if (kind === 'minor' && 10 * perYear < minGap) continue;
        if (kind === 'mid' && 50 * perYear < minGap) continue;
        ticks.push({ x: a.x + (y - a.year) * perYear, year: y, kind });
      }
    }
    return ticks;
  }

  /**
   * Where a year lies along the time ruler (the same stretches as timeRuler): for the band that
   * marks a story's years. Before the first and after the last column the nearest stretch goes
   * on. null when there are not two columns to measure between.
   */
  function yearX(points, year) {
    const pts = rising(points);
    if (pts.length < 2) return null;
    let i = pts.findIndex((p, n) => n + 1 < pts.length && year < pts[n + 1].year);
    if (i < 0) i = pts.length - 2;
    const a = pts[i], b = pts[i + 1];
    return a.x + (year - a.year) * (b.x - a.x) / (b.year - a.year);
  }

  /* ---------- stories on the map ---------- */

  /**
   * The stories (heads of geschichten.json, docs/operations.md "Geschichten") by whom and what
   * they are about: `byPerson` id => [{story, rolle}], `byLink` "parent>child" or
   * "husband=wife" (as the stories write them) => [story], `main(id)` how many stories
   * someone is the main person of.
   */
  function storyIndex(stories) {
    const byPerson = new Map(), byLink = new Map();
    const add = (map, key, value) => { if (!map.has(key)) map.set(key, []); map.get(key).push(value); };
    for (const story of stories || []) {
      for (const p of story.personen || []) add(byPerson, p.id, { story, rolle: p.rolle });
      for (const link of story.kanten || []) add(byLink, link, story);
    }
    return { byPerson, byLink, main: id => (byPerson.get(id) || []).filter(e => e.rolle === 'haupt').length };
  }

  /**
   * Who a story needs on the map of an anchor: its people, the ends of its links, and for each
   * of them the way from the anchor (relationship()), so they do not stand apart. Empty without
   * a story.
   */
  function storyKeep(model, rootId, story) {
    const keep = new Set();
    if (!story) return keep;
    const named = [...(story.personen || []).map(p => p.id), ...(story.kanten || []).flatMap(link => link.split(/[>=]/))];
    for (const id of new Set(named)) {
      if (!model.people.has(id)) continue;
      keep.add(id);
      for (const step of relationship(model, rootId, id)?.path || []) keep.add(step);
    }
    return keep;
  }

  // The stories to read on with after `story` (its `verwandt`, in that order): those among `stories`, `limit` at most.
  function storyRelated(stories, story, limit) {
    const byKey = new Map((stories || []).map(s => [s.schluessel, s]));
    return (story?.verwandt || []).map(key => byKey.get(key)).filter(s => s && s !== story).slice(0, limit);
  }

  /**
   * How one story shades the map: 'full', 'half' or 'pale'. People: the main ones full, those
   * beside them half, everyone else pale. Links: full when the story names them, half between
   * two of its people, pale otherwise. `people`: whom the camera frames (the main people and
   * those beside them; a story without either: whoever it names).
   */
  function storyShade(story) {
    const role = new Map((story.personen || []).map(p => [p.id, p.rolle]));
    const links = new Set(story.kanten || []);
    const part = id => role.get(id) === 'haupt' || role.get(id) === 'neben';
    const between = (named, a, b) => (named ? 'full' : part(a) && part(b) ? 'half' : 'pale');
    const central = [...role.keys()].filter(part);
    return {
      person: id => (role.get(id) === 'haupt' ? 'full' : role.get(id) === 'neben' ? 'half' : 'pale'),
      child: (parent, child) => between(links.has(`${parent}>${child}`), parent, child),
      couple: (a, b) => between(links.has(`${a}=${b}`) || links.has(`${b}=${a}`), a, b),
      people: central.length ? central : [...role.keys()],
    };
  }

  /**
   * The file name of a saved picture of the map: the view (stammbaum or
   * lupe), the person in the middle, the day; ASCII only, so it is safe on
   * every system ("Anna Mueller" for Anna Müller).
   */
  function pictureName(label, view, day) {
    const slug = String(label || '')
      .replace(/\u00e4/g, 'ae').replace(/\u00f6/g, 'oe').replace(/\u00fc/g, 'ue')
      .replace(/\u00c4/g, 'Ae').replace(/\u00d6/g, 'Oe').replace(/\u00dc/g, 'Ue')
      .replace(/\u00df/g, 'ss').replace(/\u00e6/g, 'ae').replace(/\u00c6/g, 'Ae').replace(/\u00f8/g, 'o').replace(/\u00d8/g, 'O')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/['\u2019]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const pad = n => String(n).padStart(2, '0');
    const date = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
    return [view === 'lens' ? 'lupe' : 'stammbaum', slug, date].filter(Boolean).join('-') + '.png';
  }

  /* ---------- filter & list ---------- */

  const normalize = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u00df/g, 'ss').toLowerCase();

  const sourceClass = p => {
    switch (bestQuay(p)) {
      case 3: return 'primary';
      case 2: return 'secondary';
      case 0: case 1: return 'questionable';
      default: return 'none';
    }
  };

  function makeFilter(f) {
    const words = normalize(f.text || '').split(/\s+/).filter(Boolean);
    return (p, info) => {
      if (words.length) {
        const hay = normalize([p.label, ...(p.aka || []), p.birth?.place, p.death?.place, p.occupation].filter(Boolean).join(' '));
        if (!words.every(w => hay.includes(w))) return false;
      }
      if (f.surnames && f.surnames.size && !f.surnames.has(p.surname)) return false;
      if (f.lineage && f.lineage.size && !f.lineage.has(info.lineage)) return false;
      if (f.minConf && info.conf < f.minConf) return false;
      if (f.sources && f.sources.size && !f.sources.has(sourceClass(p))) return false;
      if (f.yearFrom != null || f.yearTo != null) {
        const y = p.birth?.year;
        if (y == null) return false;
        if (f.yearFrom != null && y < f.yearFrom) return false;
        if (f.yearTo != null && y > f.yearTo) return false;
      }
      if (f.living === 'alive' && p.dead) return false;
      if (f.living === 'dead' && !p.dead) return false;
      return true;
    };
  }

  function nameIndex(model) {
    return [...model.people.values()].sort(byName);
  }

  // Everyone for the person search, by name: "Name (life dates)", and a
  // namesake gets their id added so every entry points to one person.
  // Private people have no name to search for and stay out.
  function anchorChoices(model) {
    const seen = new Set();
    return nameIndex(model).filter(p => !p.private).map(p => {
      const life = lifespan(p);
      let text = life ? `${p.label} (${life})` : p.label;
      if (seen.has(text)) text += ` · ${p.id}`;
      seen.add(text);
      return { id: p.id, text };
    });
  }

  // Centuries with births, for the century filter: {from, to, count}; the page names them.
  // Private people have no dates to show and are not counted.
  function centuriesOf(model) {
    const counts = new Map();
    for (const p of model.people.values()) {
      if (p.private || p.birth?.year == null) continue;
      const c = Math.floor(p.birth.year / 100) * 100;
      counts.set(c, (counts.get(c) || 0) + 1);
    }
    return [...counts].sort((a, b) => a[0] - b[0])
      .map(([from, count]) => ({ from, to: from + 99, count }));
  }

  // The years of a life in one line. A date that says "about", "before", "after" or "between"
  // keeps saying so (`yearText`, written by the server in the reader's language): "after 1917"
  // is someone last seen alive that year, and must not read as the year they died.
  function lifespan(p) {
    const said = w => (w && w.year ? w.yearText || String(w.year) : '');
    const b = said(p.birth), d = said(p.death);
    if (b && d) return p.birth.yearText || p.death.yearText ? `${b} – ${d}` : `${b}–${d}`;
    if (b) return (p.birth.yearText ? '* ' : '*') + b;
    if (d) return (p.death.yearText ? '† ' : '†') + d;
    return '';
  }

  /* ---------- what stands behind a person: chains of evidence, notes, citations ---------- */

  // The words of a chain's format: the research writes them in the family's language, and each
  // language's words are the research tools' language pack's ("Format words": German, English,
  // Spanish). They are read in all of them, so a tree in any of these languages reads the same.
  const CHAIN_STATUS = {
    BELEG: 'proven', INDIZ: 'indication', WIDERLEGT: 'refuted', OFFEN: 'open',
    DOCUMENTED: 'proven', CLUE: 'indication', DISPROVEN: 'refuted', OPEN: 'open',
    DOCUMENTADO: 'proven', INDICIO: 'indication', REFUTADO: 'refuted', ABIERTO: 'open',
  };
  const CHAIN_LABELS = { status: ['Status', 'Estado'], people: ['Personen', 'People', 'Personas'], asOf: ['Stand', 'As of', 'Fecha'] };

  /**
   * A chain of evidence (a shared note `K<n>` at everyone it names) taken apart: its claim (the
   * first line), its status and date (the status line), its people (the line of the people),
   * and its sections, each a label with its items. A numbered line is an item; an indented
   * line, or one without a label, goes on with the item before it. The labels of the sections
   * are the family's own words and are shown as written.
   */
  function chainOf({ key, text }) {
    const lines = String(text || '').split('\n');
    const chain = { key, claim: (lines.shift() || '').replace(/^K\d+\.\s*/, '').trim(), status: { kind: '', more: '' }, asOf: '', people: [], sections: [] };
    let section = null;
    const open = label => { section = { label, items: [] }; chain.sections.push(section); return section; };
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const indented = /^\s/.test(raw);
      const labelled = indented ? null : line.match(/^(\p{Lu}[^:.!?\u201e\u201c"]{0,48}):(?:\s+(.*))?$/u);
      if (labelled && !chain.sections.length && CHAIN_LABELS.status.includes(labelled[1])) {
        const [first, ...rest] = (labelled[2] || '').split(' · ');
        const word = first.split(' ')[0];
        const kind = CHAIN_STATUS[word] || '';
        chain.status = { kind, more: (kind ? first.slice(word.length) : first).trim() };
        for (const label of CHAIN_LABELS.asOf) {
          const part = rest.find(p => p.startsWith(`${label}:`));
          if (part) { chain.asOf = part.slice(label.length + 1).trim(); break; }
        }
      } else if (labelled && !chain.sections.length && CHAIN_LABELS.people.includes(labelled[1])) {
        chain.people = [...(labelled[2] || '').matchAll(/@+([A-Za-z0-9_]+)@+/g)].map(m => m[1]);
      } else if (labelled) {
        open(labelled[1]);
        if (labelled[2]) section.items.push(labelled[2]);
      } else if (!indented && /^\d+\.\s+/.test(line)) {
        (section || open('')).items.push(line.replace(/^\d+\.\s+/, ''));
      } else {
        const items = (section || open('')).items;
        if (items.length) items[items.length - 1] += '\n' + line; else items.push(line);
      }
    }
    return chain;
  }

  /**
   * A line of the research's own text for the page: `parts` in order, each plain text or a
   * person (`person`, with the name to show), and the `sources` it refers to. `labelOf(id)` is
   * the name of someone the reader may see ('' otherwise: such a reference goes). The name that
   * stands right before a reference becomes the link. Paths into the research folder, with the
   * label before them ("— Faksimile: `scratchpad/…`"), say nothing to a reader and go; so do
   * the bare references to sources, which the page shows as the sources themselves.
   */
  function richText(text, labelOf) {
    const sources = [];
    const clean = String(text || '').replace(/@@/g, '@')
      .replace(/\s*—\s*[^:`—\n]{1,30}:\s*`[^`\n]*\/[^`\n]*`/g, '')
      .replace(/\s*`[^`\n]*\/[^`\n]*`/g, '')
      .replace(/`([^`\n]*)`/g, '$1')
      .replace(/\s*\(@(S\d+)@\)|\s*@(S\d+)@/g, (_, a, b) => { if (!sources.includes(a || b)) sources.push(a || b); return ''; });
    const parts = [];
    const say = t => { if (!t) return; const last = parts[parts.length - 1]; if (last && !last.person) last.text += t; else parts.push({ text: t }); };
    let at = 0;
    for (const m of clean.matchAll(/@([A-Za-z0-9_]+)@/g)) {
      let before = clean.slice(at, m.index);
      at = m.index + m[0].length;
      const label = labelOf(m[1]) || '';
      if (label && before.trimEnd().endsWith(label)) before = before.slice(0, before.trimEnd().length - label.length);
      say(before);
      if (label) parts.push({ person: m[1], text: label });
    }
    say(clean.slice(at));
    return { parts, sources };
  }

  // A note that opens with a word in capitals and a colon ("ERINNERUNG (…): …", "ÜBERHOLT am …: …")
  // carries that opening as its heading: the research marks what kind of note it is this way.
  function noteHead(text) {
    const m = String(text || '').match(/^(\p{Lu}{4,}[^:\n]{0,70}):\s+([\s\S]+)$/u);
    return m ? { head: m[1], body: m[2] } : { head: '', body: String(text || '') };
  }

  /**
   * The sources of a person's record, the best first and otherwise in the order the record
   * names them: each with its best QUAY and where it is cited (`at`: '' at the person as
   * such, else the name of the event; `page`). The marriages are part of the record.
   */
  function evidence(person, families) {
    const cited = [...(person.cited || [])];
    for (const fid of person.fams || []) {
      for (const ev of families.get(fid)?.events || []) {
        for (const s of ev.sources || []) cited.push({ source: s.source, quay: s.quay ?? -1, page: s.page || '', at: ev.label });
      }
    }
    const found = new Map();
    for (const c of cited) {
      if (!found.has(c.source)) found.set(c.source, { source: c.source, quay: -1, uses: [] });
      const entry = found.get(c.source), use = { at: c.at || '', page: c.page || '', quay: c.quay ?? -1 };
      entry.quay = Math.max(entry.quay, use.quay);
      if (!entry.uses.some(u => u.at === use.at && u.page === use.page && u.quay === use.quay)) entry.uses.push(use);
    }
    return [...found.values()].sort((a, b) => b.quay - a.quay);
  }

  return {
    chainOf, richText, noteHead, evidence,
    edgeWeight, evidenceWeight, bestQuay, sourceClass, buildModel, neighbours,
    once, detailed, addDetails,
    confidence, generations, lineage, onLine, directLine, scope, restrict, relationship, chartUrl, distances, laneTracks, laneCrossings, inView, drawnCrossings, columnScale, columnYears, timeRuler, yearX, storyIndex, storyShade, storyRelated, storyKeep, frame, pictureName, physicsStep, flatView, zoomAt, analyse, layout, layoutStats,
    makeFilter, normalize, nameIndex, anchorChoices, centuriesOf, lifespan,
  };
});
