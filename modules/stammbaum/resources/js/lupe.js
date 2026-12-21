/*
 * Stammbaum: the interface. All graph maths lives in graph.js.
 *
 * Two views of the same map, switched on the page (Baum | Lupe; the address
 * says ?ansicht=, without it the view used last opens). 'lens': a fixed lens
 * sits in the middle of the map; you move the map under it, so the person in
 * the middle is always largest and most detailed. 'tree': the same map as
 * cards on a flat plane that you zoom and pan freely. Everything
 * built from person data goes through h(), which only ever sets text, never
 * HTML.
 */
(() => {
  'use strict';

  const G = window.LupeGraph;
  const RAW = JSON.parse(document.getElementById('lupe-data').textContent);
  // Texts: English in the code, translated by the module (resources/lang/<language>.json).
  const T = RAW.i18n || {};
  // the module sends its texts with "%%" already turned into "%"; a text it lacks keeps its "%%"
  const t = (s, ...a) => { let i = 0; return (s in T ? T[s] : s.replace(/%%/g, "%")).replace(/%s/g, () => a[i++]); };
  const LANG = RAW.lang || 'en';
  const model = G.buildModel(RAW);
  const people = model.people;

  const $ = id => document.getElementById(id);
  const rootEl = $('lupe'), stage = $('lupe-stage'), svg = $('lupe-svg'), world = $('lupe-world'),
    lens = $('lupe-lens'), pop = $('lupe-pop'), listEl = $('lupe-list'), personEl = $('lupe-person'),
    anchorEl = $('lupe-anchor'), countEl = $('lupe-count');

  const COL_X = 300, ROW_Y = 104;   // world spacing
  // Radius over which the lens falls off, in screen pixels: it grows with the
  // stage, so a bigger window (or full screen) shows more people. `spread`
  // is the zoom: how much of the world fits under that radius.
  let lensR = 460;
  let spread = 1.6; // start a little zoomed out: the first view should show the family, not one person
  const SPREAD_MIN = 0.5, SPREAD_MAX = 4;
  const DISTORT = 3.2;              // Sarkar-Brown distortion
  const K_SHOW = 0.45, K_LABEL = 0.62, K_SUB = 1.0; // scale thresholds
  const HUB_DX = 26;                // how far a family junction sits right of its parents

  const SVGNS = 'http://www.w3.org/2000/svg';
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const mean = xs => xs.reduce((s, x) => s + x, 0) / xs.length;

  /* ---------- tiny DOM builder (text only, never innerHTML) ---------- */

  function make(ns, tag, attrs, kids) {
    const e = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
    for (const k in attrs || {}) {
      const v = attrs[k];
      if (v === false || v == null) continue;
      if (k === 'class') e.setAttribute('class', v);
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids || []) if (kid != null && kid !== false) e.append(kid);
    return e;
  }
  const h = (tag, attrs, ...kids) => make(null, tag, attrs, kids);
  // replaceChildren() would print the word "null" for an optional child
  const fill = (el, ...kids) => el.replaceChildren(...kids.filter(k => k != null && k !== false));
  const sv = (tag, attrs, ...kids) => make(SVGNS, tag, attrs, kids);

  /* ---------- state ---------- */

  // Remembered per browser; without storage the defaults apply.
  const store = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
  };

  const START = RAW.anchor;
  let anchor = START;
  // The siblings switch: off, the map shows only the anchor's direct line
  // with partners (G.directLine); `net` is the part of the family on the map.
  let siblings = store.get('lupe.siblings') !== '0';
  // The surroundings switch (only with siblings off): the rest of the family
  // stays on the map, faint, so the anchor's line is clear and one still
  // sees how the family goes on around it (AROUND: the faint ones).
  let surround = store.get('lupe.surround') === '1';
  const netFor = id => siblings || surround ? model : G.restrict(model, G.directLine(model, id));
  const aroundFor = id => {
    if (siblings || !surround) return new Set();
    const line = G.directLine(model, id);
    return new Set([...model.people.keys()].filter(x => !line.has(x)));
  };
  let AROUND = aroundFor(anchor);
  let net = netFor(anchor);
  let A = G.analyse(net, anchor);
  // Rest positions: the layout around the anchor, computed once per anchor.
  // The physics below lets everybody drift from there, never jump.
  let target = G.layout(net, A.gen, { colX: COL_X, rowY: ROW_Y, root: anchor });
  const cur = new Map([...target].map(([id, p]) => [id, { ...p }]));
  const cam = { ...cur.get(anchor) };

  let focus = anchor;
  let hover = null;
  let matches = null;          // Set of ids passing the filter, or null when no filter is on
  const list = G.nameIndex(model);

  const conf = id => A.conf.get(id) ?? 0;
  const confClass = c => c >= 0.8 ? 'good' : c >= 0.55 ? 'mid' : 'bad';
  const confWord = c => c >= 0.8 ? t('strong') : c >= 0.55 ? t('medium') : t('weak');
  const confVar = c => `var(--lupe-${confClass(c)})`;
  const pct = c => t('%s %%', Math.round(c * 100));

  const STATUS = {
    PROVEN: { color: 'var(--lupe-good)', dash: '', label: t('sourced') },
    CHALLENGED: { color: 'var(--lupe-bad)', dash: '7 5', label: t('contested') },
    DISPROVEN: { color: 'var(--lupe-edge)', dash: '2 6', label: t('disproven') },
    '': { color: 'var(--lupe-edge)', dash: '', label: t('asserted') },
  };
  const statusOf = s => STATUS[String(s || '').toUpperCase()] || STATUS[''];

  const famsOf = m => [...m.families.values()].map(f => ({
    id: f.id,
    parents: [f.husband, f.wife].filter(id => id && m.people.has(id)),
    kids: f.children.filter(id => m.people.has(id)),
  }));
  let FAMS = famsOf(net);

  // One lane per family in the gap right of its parents' column (tree view),
  // ordered so that few lines cross (G.laneTracks). From where people are now,
  // recomputed while the map moves (the lens pulls relatives in, so families
  // that were apart at rest can come to overlap); a line glides to its new
  // lane (LANE_AT) instead of jumping.
  let LANES = new Map();
  const LANE_AT = new Map();
  // families by the gap right of their parents' column, with heights from `pos`
  function familiesByGap(pos) {
    const byGap = new Map();
    for (const f of FAMS) {
      const ps = f.parents.filter(i => cur.has(i)), ks = f.kids.filter(i => cur.has(i));
      if (!ps.length || !ks.length) continue;
      const gap = Math.round(Math.max(...ps.map(i => target.get(i).x)) / COL_X);
      if (!byGap.has(gap)) byGap.set(gap, []);
      byGap.get(gap).push({ id: f.id, parents: ps.map(i => pos.get(i).y), kids: ks.map(i => pos.get(i).y) });
    }
    return byGap;
  }
  function computeLanes() {
    LANES = new Map();
    for (const fams of familiesByGap(cur).values()) for (const [id, v] of G.laneTracks(fams, ROW_Y * 0.2)) LANES.set(id, v);
  }
  // The gaps' widths come from the lanes at rest, so the columns do not shift
  // while the map moves; lanes added on the way squeeze into the gap.
  function computeColumns() {
    const lanes = new Map();
    for (const [gap, fams] of familiesByGap(target)) lanes.set(gap, [...G.laneTracks(fams, ROW_Y * 0.2).values()][0].lanes);
    XS = G.columnScale(lanes, { colX: COL_X, cardW: CARD_W, laneW: LANE_W, minGap: MIN_GAP });
  }

  /* ---------- lens projection ---------- */

  // Sarkar-Brown: push things near the lens apart, squeeze the far ones in.
  const gain = x => ((DISTORT + 1) * x) / (DISTORT * x + 1);

  function project(p, w, hgt) {
    const dx = p.x - cam.x, dy = p.y - cam.y;
    const r = Math.hypot(dx, dy);
    const cx = w / 2, cy = hgt / 2;
    if (r < 0.001) return { x: cx, y: cy, k: 1.55 };
    const x = clamp(r / (lensR * spread), 0, 1);
    const rr = lensR * gain(x);
    return { x: cx + dx / r * rr, y: cy + dy / r * rr, k: clamp(1.55 - 1.15 * x, 0.42, 1.55) };
  }

  /*
   * Two views of the same map. 'tree': classic cards on a flat plane, zoom
   * and pan freely; the closer you zoom, the more each card shows. 'lens':
   * the fisheye above. Layout, physics and camera are shared, so switching
   * keeps the same people in the middle.
   */
  let mode = ['tree', 'lens'].includes(rootEl.dataset.view) ? rootEl.dataset.view
    : store.get('lupe.view') === 'lens' ? 'lens' : 'tree';
  let zoom = 0.85;
  const ZOOM_MIN = 0.15, ZOOM_MAX = 1.8;
  const CARD_W = 232, CARD_H = 62; // world units; columns are COL_X apart
  // The tree view spreads the columns sideways: the cards keep their width and
  // each gap gets the room its lanes need (XS, set in computeLanes).
  const LANE_W = 32, MIN_GAP = 96;
  let XS = G.columnScale(new Map(), { colX: COL_X, cardW: CARD_W, laneW: LANE_W, minGap: MIN_GAP });
  const view = (p, w, hgt) => (mode === 'tree' ? G.flatView(p, cam, zoom, w, hgt, XS) : project(p, w, hgt));
  // moving the camera by a screen distance
  const panX = (x, d) => (mode === 'tree' ? XS.inv(XS.x(x) + d / zoom) : x + d);
  const toWorldY = d => (mode === 'tree' ? d / zoom : d);
  computeColumns();
  computeLanes();

  /* ---------- drawing ---------- */

  let raf = 0;
  const scheduleRender = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); };

  // A person in the tree view. The nearer you zoom, the more it says:
  // a plain block, then the name, then dates and the confidence.
  const short = (text, max) => (text.length > max ? text.slice(0, max - 1) + '…' : text);
  function card(id, p, isActive, dim) {
    const n = people.get(id), k = p.k, c = conf(id);
    const w = CARD_W * k, hh = CARD_H * k;
    const g = sv('g', { class: 'node card' + (dim ? ' dim' : ''), transform: `translate(${p.x - w / 2},${p.y - hh / 2})`, 'data-id': id });
    const ring = id === focus ? 'card-focus' : id === hover ? 'card-hover' : '';
    g.append(sv('rect', { class: 'card-box ' + ring, width: w, height: hh, rx: 8 * k }));
    g.append(sv('rect', { class: 'card-sex sex-' + (n.sex || 'U').toLowerCase(), width: 4 * k, height: hh, rx: 2 * k }));
    if (id === anchor) g.append(sv('rect', { class: 'card-anchor', x: -4 * k, y: -4 * k, width: w + 8 * k, height: hh + 8 * k, rx: 11 * k }));
    if (k >= 0.18) {
      // small cards keep a readable name: the font stops shrinking at 10px
      // and the name is shortened to what fits instead
      const big = k >= 0.55;
      const size = Math.max(15 * k, 10);
      const fits = Math.max(4, Math.floor((w - 20 * k) / (size * 0.58)));
      g.append(sv('text', { class: 'n-name', x: 10 * k, y: big ? 26 * k : hh / 2 + size * 0.35, 'font-size': size.toFixed(1) }, short(n.label, big ? 23 : fits)));
      if (big) {
        const sub = [G.lifespan(n), n.occupation ? n.occupation.split(';')[0] : ''].filter(Boolean).join(' · ');
        if (sub) g.append(sv('text', { class: 'n-sub', x: 14 * k, y: 46 * k, 'font-size': (12 * k).toFixed(1) }, short(sub, 34)));
        g.append(sv('text', { class: 'n-conf', x: w - 10 * k, y: 18 * k, 'text-anchor': 'end', 'font-size': (10 * k).toFixed(1), fill: confVar(c) }, pct(c)));
      }
    }
    if (n.private) g.append(sv('circle', { cx: w - 14 * k, cy: hh - 14 * k, r: 4 * k, fill: 'var(--lupe-muted)' }));
    return g;
  }

  // A time ruler above the map, in the gap under the page's menu, moving with
  // the map: a tick every ten years, the fifties bigger, the centuries
  // labelled, with a faint line down the map. The columns are generations,
  // not years: their median birth years (G.columnYears) pin the ruler,
  // G.timeRuler fills in between. For orientation, not as data. In full
  // screen the ruler moves into the map, under the toolbar.
  let YEARS = G.columnYears(net, A.gen, { step: 1 });
  const rulerSvg = $('lupe-ruler');
  const RULER_H = 30, RULER_BASE = 27;
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement === rootEl) stage.append(rulerSvg); else rootEl.before(rulerSvg);
    rulerSvg.classList.toggle('is-inside', document.fullscreenElement === rootEl);
  });
  function yearMarks(w, hgt) {
    const lines = sv('g', { 'aria-hidden': 'true' });
    const ruler = [];
    // where the map starts inside the ruler (the person column is left of it)
    const shift = stage.getBoundingClientRect().left - rulerSvg.getBoundingClientRect().left;
    const ticks = G.timeRuler([...YEARS].map(([c, year]) => ({ year, x: view({ x: c * COL_X, y: cam.y }, w, hgt).x })))
      .filter(tk => tk.x > 8 && tk.x < w - 8);
    if (ticks.length) {
      const X = x => (x + shift).toFixed(1);
      ruler.push(sv('line', { class: 'lupe-ruler-base', x1: X(ticks[0].x), x2: X(ticks[ticks.length - 1].x), y1: RULER_BASE, y2: RULER_BASE }));
      const LEN = { minor: 4, mid: 7, major: 11 };
      let lastLabel = -Infinity;
      for (const tk of ticks) {
        ruler.push(sv('line', { class: `lupe-ruler-tick lupe-ruler-${tk.kind}`, x1: X(tk.x), x2: X(tk.x), y1: RULER_BASE, y2: RULER_BASE - LEN[tk.kind] }));
        // centuries always labelled, fifties when there is room
        if (tk.kind !== 'minor' && tk.x - lastLabel >= (tk.kind === 'major' ? 44 : 70)) {
          ruler.push(sv('text', { class: `lupe-year lupe-year-${tk.kind}`, x: X(tk.x + 4), y: RULER_BASE - 9, 'text-anchor': 'start' }, String(tk.year)));
          lastLabel = tk.x;
        }
        if (tk.kind === 'major') lines.append(sv('line', { class: 'lupe-year-line', x1: tk.x.toFixed(1), x2: tk.x.toFixed(1), y1: 0, y2: hgt }));
      }
    }
    rulerSvg.setAttribute('height', RULER_H);
    rulerSvg.replaceChildren(...ruler);
    return lines;
  }

  let lanesMoving = false;
  function render() {
    lanesMoving = false;
    const w = svg.clientWidth, hgt = svg.clientHeight;
    if (!w || !hgt) return;
    lensR = clamp(Math.min(w, hgt) * 0.6, 300, 900);
    lens.setAttribute('transform', `translate(${w / 2},${hgt / 2})`);
    lens.style.display = mode === 'tree' ? 'none' : '';
    const [outer, inner] = lens.querySelectorAll('.lupe-ring');
    outer.setAttribute('r', (lensR * 0.33).toFixed(1));
    inner.setAttribute('r', (lensR * 0.16).toFixed(1));

    const P = new Map();
    for (const [id, p] of cur) P.set(id, view(p, w, hgt));
    const margin = CARD_W * zoom;
    // the tree shows the anchor's family; people not connected to it at all
    // only appear in the lens
    const visible = mode === 'tree'
      ? id => { const p = P.get(id); return p && A.gen.has(id) && p.x > -margin && p.x < w + margin && p.y > -margin && p.y < hgt + margin; }
      : id => P.has(id) && P.get(id).k >= K_SHOW;
    // where links leave and enter a person: the card edges in the tree view
    const outP = id => { const p = P.get(id); return mode === 'tree' ? { x: p.x + CARD_W / 2 * p.k, y: p.y, k: p.k } : p; };
    const inP = id => { const p = P.get(id); return mode === 'tree' ? { x: p.x - CARD_W / 2 * p.k, y: p.y, k: p.k } : p; };
    const active = id => id === focus || id === hover;
    const dimmed = id => (matches !== null && !matches.has(id)) || AROUND.has(id);
    const faint = (...ids) => ids.some(i => AROUND.has(i));
    const reach = Math.min(w, hgt) * 0.6; // edges much longer than this fade out

    const cold = sv('g'), hot = sv('g'), dots = sv('g');

    // Lines in the tree run like a metro map: across to the family's own lane,
    // along it, and across into the child, with rounded corners. `shape`:
    // 'toHub' (parent to hub: across, then along), 'fromHub' (along, then
    // across), anything else a soft curve (the lens, couples without children).
    const elbow = (a, b, alongFirst) => {
      const dx = b.x - a.x, dy = b.y - a.y, sy = Math.sign(dy) || 1, sx = Math.sign(dx) || 1;
      const r = Math.min(12 * zoom, Math.abs(dy), Math.abs(dx));
      if (Math.abs(dy) < 0.5) return `M${a.x},${a.y} H${b.x}`;
      return alongFirst
        ? `M${a.x},${a.y} V${b.y - sy * r} Q${a.x},${b.y} ${a.x + sx * r},${b.y} H${b.x}`
        : `M${a.x},${a.y} H${b.x - sx * r} Q${b.x},${a.y} ${b.x},${a.y + sy * r} V${b.y}`;
    };
    const link = (a, b, st, isHot, width, shape, quiet = false) => {
      const near = mode === 'tree' ? clamp(zoom, 0.6, 1.2) : Math.min(Math.max(a.k, b.k), 1.2);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const fade = isHot ? 1 : 1 / (1 + (len / reach) ** 2);
      const mx = (a.x + b.x) / 2;
      const d = mode === 'tree' && shape ? elbow(a, b, shape === 'fromHub') : `M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x},${b.y}`;
      (isHot ? hot : cold).append(sv('path', {
        class: 'edge', d,
        stroke: st.color, 'stroke-dasharray': st.dash || false,
        'stroke-width': ((isHot ? 2.4 : 1.4) * near * width).toFixed(2),
        'stroke-opacity': ((isHot ? 0.95 : 0.42 * near * fade) * (quiet ? 0.35 : 1)).toFixed(3),
      }));
    };

    // a short fading stub says "this line goes on" without drawing it across the map
    const stub = (from, towards, k) => {
      const dx = towards.x - from.x, dy = towards.y - from.y, d = Math.hypot(dx, dy) || 1;
      const len = Math.min(30 * k, d);
      cold.append(sv('line', {
        class: 'edge', x1: from.x, y1: from.y, x2: from.x + dx / d * len, y2: from.y + dy / d * len,
        stroke: 'var(--lupe-edge)', 'stroke-opacity': 0.4, 'stroke-width': 1.4 * k, 'stroke-dasharray': '2 4',
      }));
    };
    const centroid = ids => ({ x: mean(ids.map(i => P.get(i).x)), y: mean(ids.map(i => P.get(i).y)) });
    // where hidden relatives are: on the map, or (not laid out) simply
    // further left for parents and further right for children
    const towards = (ids, from, dx) => {
      const placed = ids.filter(i => P.has(i));
      return placed.length ? centroid(placed) : { x: from.x + dx, y: from.y };
    };

    // consecutive people on the way from the anchor to the selected person
    const pairs = new Set();
    const way = focus !== anchor ? relationTo(focus)?.path || [] : [];
    way.slice(1).forEach((id, i) => { pairs.add(way[i] + '|' + id); pairs.add(id + '|' + way[i]); });
    const onPath = (x, y) => pairs.has(x + '|' + y);
    const PATH = { color: 'var(--lupe-accent)', dash: '' };

    for (const f of FAMS) {
      const vp = f.parents.filter(visible), vk = f.kids.filter(visible);
      if (!vp.length && !vk.length) continue;
      const hp = f.parents.filter(i => !visible(i)), hk = f.kids.filter(i => !visible(i));
      const anyKidActive = f.kids.some(active);

      if (!f.kids.length) {
        if (vp.length === 2 && onPath(vp[0], vp[1])) link(outP(vp[0]), outP(vp[1]), PATH, true, 1.4);
        else if (vp.length === 2) link(outP(vp[0]), outP(vp[1]), { color: 'var(--lupe-edge)', dash: '2 5' }, vp.some(active), 0.8, undefined, faint(...vp));
        else if (vp.length === 1 && hp.length) stub(outP(vp[0]), towards(hp, outP(vp[0]), 0.1), P.get(vp[0]).k);
        continue;
      }

      if (!vp.length) { // children visible, parents out of sight
        if (hp.length) for (const c of vk) stub(inP(c), towards(hp, inP(c), -80), P.get(c).k);
        continue;
      }

      const k = Math.max(...vp.map(i => P.get(i).k));
      let hub;
      if (mode === 'tree') {
        // the family's lane in the gap right of the parents' column
        const col = Math.round(Math.max(...vp.map(i => target.get(i).x)) / COL_X);
        const right = Math.max(...vp.map(i => P.get(i).x)) + CARD_W / 2 * k;
        const gap = XS.gap(col) * k;
        const { lane, lanes } = LANES.get(f.id) || { lane: 0, lanes: 1 };
        const goal = (lane + 1) / (lanes + 1);
        let at = LANE_AT.has(f.id) && !reduceMotion() ? LANE_AT.get(f.id) : goal;
        at += (goal - at) * 0.25;
        if (Math.abs(goal - at) < 0.002) at = goal; else lanesMoving = true;
        LANE_AT.set(f.id, at);
        hub = { x: right + gap * at, y: mean(vp.map(i => P.get(i).y)), k };
      } else {
        hub = { x: Math.max(...vp.map(i => P.get(i).x)) + HUB_DX * k, y: mean(vp.map(i => P.get(i).y)), k };
      }
      const parentActive = vp.some(active);

      // The anchor's direct line stays highlighted all the way up and down;
      // the way from the anchor to the selected person is drawn in the accent.
      const line = (pid, cid) => G.onLine(A.lineage, pid, cid);
      for (const pid of vp) {
        if (f.kids.some(c => onPath(pid, c)) || f.parents.some(o => onPath(pid, o))) link(outP(pid), hub, PATH, true, 1.4, 'toHub');
        else link(outP(pid), hub, { color: 'var(--lupe-edge)', dash: '' }, active(pid) || anyKidActive || f.kids.some(c => line(pid, c)), 0.8, 'toHub', faint(pid) || f.kids.every(c => AROUND.has(c)));
      }
      for (const cid of vk) {
        const child = people.get(cid);
        const st = statusOf(child.famc === f.id ? child.status : '');
        if (f.parents.some(p => onPath(p, cid))) link(hub, inP(cid), PATH, true, 1.4, 'fromHub');
        else link(hub, inP(cid), st, active(cid) || parentActive || f.parents.some(p => line(p, cid)), 1, 'fromHub', faint(cid));
      }
      if (hk.length) stub(hub, towards(hk, hub, 80), k);
      if (hp.length) stub(hub, towards(hp, hub, -80), k);
      dots.append(sv('circle', { class: 'hub', cx: hub.x, cy: hub.y, r: 2.4 * k, opacity: parentActive || anyKidActive ? 0.95 : 0.5 }));
    }

    // nodes, least prominent first, so the focus ends up on top
    const nodes = sv('g');
    const ids = [...people.keys()].filter(visible).sort((a, b) => P.get(a).k - P.get(b).k);
    for (const id of ids) {
      if (mode === 'tree') { nodes.append(card(id, P.get(id), active(id), dimmed(id) && !active(id))); continue; }
      const n = people.get(id), p = P.get(id);
      const isActive = active(id), dim = dimmed(id) && !isActive;
      const r = 7 * p.k;
      const op = clamp(0.3 + p.k * 0.62, 0, 1) * (dim ? 0.22 : 1);
      const c = conf(id);
      const g = sv('g', { class: 'node', transform: `translate(${p.x},${p.y})`, 'data-id': id });

      g.append(sv('circle', { r: Math.max(r + 10, 16), fill: 'transparent' }));
      if (id === focus) g.append(sv('circle', { r: r + 9, fill: 'none', stroke: 'var(--lupe-accent)', 'stroke-opacity': 0.6, 'stroke-width': 1.6 }));
      else if (id === hover) g.append(sv('circle', { r: r + 6, fill: 'none', stroke: 'var(--lupe-accent)', 'stroke-opacity': 0.4, 'stroke-width': 1.2 }));
      if (id === anchor) g.append(sv('circle', { r: r + 4, fill: 'none', stroke: 'var(--lupe-accent)', 'stroke-width': 1.2, 'stroke-dasharray': '2 3', 'stroke-opacity': 0.9 }));

      // ring thickness carries the confidence of the chain back to the anchor
      g.append(sv('circle', {
        class: 'node-ring', r, stroke: confVar(c), 'stroke-width': ((1.2 + c * 2.4) * p.k).toFixed(2), 'stroke-opacity': op.toFixed(3),
      }));
      if (n.private) g.append(sv('circle', { r: r * 0.34, fill: 'var(--lupe-muted)', 'fill-opacity': 0.75 }));

      if (p.k > K_LABEL && !dim) {
        g.append(sv('text', { class: 'n-name n-halo', x: r + 9, y: 4 * p.k, 'font-size': (14 * p.k).toFixed(1), 'fill-opacity': op.toFixed(3) }, n.label));
        if (p.k > K_SUB) {
          const sub = [G.lifespan(n), n.occupation ? n.occupation.split(';')[0] : ''].filter(Boolean).join(' · ');
          if (sub) g.append(sv('text', { class: 'n-sub n-halo', x: r + 9, y: 19 * p.k, 'font-size': (10.5 * p.k).toFixed(1), 'fill-opacity': (op * 0.9).toFixed(3) }, sub.length > 42 ? sub.slice(0, 41) + '…' : sub));
          g.append(sv('text', { class: 'n-conf n-halo', x: r + 9, y: -9 * p.k, 'font-size': (9.5 * p.k).toFixed(1), fill: confVar(c), 'fill-opacity': 0.85 }, pct(c)));
        }
      }
      nodes.append(g);
    }

    // the centuries' lines behind everything
    world.replaceChildren(yearMarks(w, hgt), cold, hot, dots, nodes);
    placePopover(P, w, hgt);
    if (lanesMoving) scheduleRender();
  }

  /* ---------- hover popover ---------- */

  let popFor = null;

  // How someone is related to the anchor (G.relationship), on the map's people.
  const relCache = new Map();
  function relationTo(id) {
    if (!relCache.has(id)) relCache.set(id, G.relationship(net, anchor, id, LANG));
    return relCache.get(id);
  }
  function lineageText(id) {
    if (id === anchor) return t('Anchor');
    const rel = relationTo(id);
    return rel ? t('%s of %s', rel.name, people.get(anchor).label) : t('not related to the anchor');
  }

  const shortPlace = s => (s || '').split(',').slice(0, 2).map(x => x.trim()).join(', ');
  const eventText = (e, withPlace) => e ? [e.text, withPlace ? shortPlace(e.place) : ''].filter(Boolean).join(' · ') : '';
  const names = ids => ids.map(i => people.get(i)?.label).filter(Boolean);

  function relatives(id) {
    const p = people.get(id), out = { parents: [], partners: [], kids: [] };
    const fc = model.families.get(p.famc);
    if (fc) out.parents = [fc.husband, fc.wife].filter(i => i && people.has(i));
    for (const fid of p.fams || []) {
      const f = model.families.get(fid);
      if (!f) continue;
      for (const sp of [f.husband, f.wife]) if (sp && sp !== id && people.has(sp)) out.partners.push(sp);
      for (const c of f.children) if (people.has(c)) out.kids.push(c);
    }
    return out;
  }

  function meter(c) {
    return [
      h('div', { class: 'meter' }, h('i', { class: 'bg-' + confClass(c), style: `width:${(c * 100).toFixed(1)}%` })),
      h('div', { class: 'meter-label' }, h('span', {}, t('Reliability of the chain to the anchor')), h('span', {}, `${pct(c)} · ${confWord(c)}`)),
    ];
  }

  function buildPopover(id) {
    const p = people.get(id), c = conf(id), rel = relatives(id);
    const rows = [];
    const add = (k, v) => { if (v) rows.push(h('dt', {}, k), h('dd', {}, v)); };
    if (!p.private) {
      add(t('born'), eventText(p.birth, true));
      add(t('died'), eventText(p.death, true));
      add(t('Occupation'), p.occupation);
    }
    add(t('Related'), lineageText(id));
    add(t('Parents'), names(rel.parents).join(' & '));
    add(t('Partners'), names(rel.partners).join(', '));
    if (rel.kids.length) {
      const kn = names(rel.kids);
      add(t('Children'), kn.length > 4 ? `${kn.slice(0, 4).join(', ')} … (${kn.length})` : kn.join(', '));
    }
    const quay = G.bestQuay(p);
    const nSrc = (p.citations || []).length;
    return [
      h('h3', {}, p.label),
      p.aka && p.aka.length ? h('p', { class: 'aka' }, t('also: %s', p.aka.join(' · '))) : null,
      h('dl', {}, ...rows),
      ...meter(c),
      p.private ? h('p', { class: 'note' }, t('Protected: only the name and the relationship are shown.')) : null,
      !p.private && p.notes && p.notes[0] ? h('p', { class: 'note' }, p.notes[0].length > 170 ? p.notes[0].slice(0, 169) + '…' : p.notes[0]) : null,
      h('p', { class: 'foot' },
        nSrc ? (nSrc === 1 ? t('1 source') : t('%s sources', nSrc)) + (quay >= 0 ? ' · ' + t('best QUAY %s', quay) : '') + ' · ' : t('no source') + ' · ',
        t('Click: select · double-click: explore from here')),
    ];
  }

  function placePopover(P, w, hgt) {
    if (!hover || !P.has(hover) || P.get(hover).k < K_SHOW || dragging) { pop.hidden = true; popFor = null; return; }
    if (popFor !== hover) { pop.replaceChildren(...buildPopover(hover).filter(Boolean)); popFor = hover; }
    pop.hidden = false;
    const p = P.get(hover);
    const pw = pop.offsetWidth, ph = pop.offsetHeight, gap = 22 * Math.max(p.k, 0.8);
    const left = p.x < w / 2 ? p.x + gap : p.x - gap - pw;
    pop.style.left = clamp(left, 8, Math.max(8, w - pw - 8)) + 'px';
    pop.style.top = clamp(p.y - 28, 8, Math.max(8, hgt - ph - 8)) + 'px';
  }

  /* ---------- camera ---------- */

  let anim = 0;
  let flying = null; // whom the camera is flying to
  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Move the camera smoothly onto a person. The physics may still be moving
  // them (a new anchor, the siblings switch), so the camera aims at where
  // they are in each frame, not where they were when it started.
  function animate(id, dur) {
    cancelAnimationFrame(anim);
    flying = id;
    pin(id);
    const camFrom = { ...cam };
    const t0 = performance.now();
    const tick = now => {
      const k = reduceMotion() ? 1 : clamp((now - t0) / dur, 0, 1);
      const e = 1 - Math.pow(1 - k, 3);
      const camTo = cur.get(id);
      if (!camTo) return;
      cam.x = camFrom.x + (camTo.x - camFrom.x) * e;
      cam.y = camFrom.y + (camTo.y - camFrom.y) * e;
      kick();
      scheduleRender();
      if (k < 1) anim = requestAnimationFrame(tick);
      else flying = null;
    };
    anim = requestAnimationFrame(tick);
  }

  /*
   * Physics (G.physicsStep): every person is a damped particle in their
   * generation's column. Springs pull them to their rest position and
   * towards their relatives; the person under the lens pulls their family
   * in, the nearer the relation the stronger, and holds still while the
   * others make room. Moving the map only changes who pulls, so everything
   * flows instead of being re-arranged. It runs while anything is moving.
   */
  const PULL_STEPS = 3;
  const sim = {
    ids: [],
    col: new Map(),
    y: new Map(),
    v: new Map(),
    target: new Map(),
    links: [],
    pull: new Map(),
    focusY: 0,
    fixed: null,
  };
  // New rest positions; whoever left the map (siblings switch) goes, whoever
  // joined starts at their rest position.
  function restAt(next) {
    target = next;
    for (const id of [...cur.keys()]) {
      if (next.has(id)) continue;
      cur.delete(id);
      for (const m of [sim.col, sim.y, sim.v, sim.target, sim.pull]) m.delete(id);
    }
    for (const [id, p] of next) {
      if (!cur.has(id)) cur.set(id, { ...p });
      if (!sim.v.has(id)) sim.v.set(id, 0);
      sim.col.set(id, Math.round(p.x / COL_X));
      sim.target.set(id, p.y);
      if (!sim.y.has(id)) sim.y.set(id, cur.get(id).y);
    }
    sim.ids = [...next.keys()];
    sim.links = net.links.map(l => ({ a: l.a, b: l.b }));
    if (sim.fixed && !next.has(sim.fixed)) sim.fixed = null;
    if (hover && !next.has(hover)) hover = null;
  }
  restAt(target);

  // Whoever is nearest the middle of the lens pulls; a newcomer must be
  // clearly nearer than the current one, so the pull does not flicker.
  function pickCentre() {
    if (flying) return; // the camera is on its way to someone: they hold still
    let best = null, bestD = Infinity;
    for (const [id, p] of cur) {
      const d = Math.hypot(p.x - cam.x, p.y - cam.y);
      if (d < bestD) { best = id; bestD = d; }
    }
    const now = sim.fixed && cur.get(sim.fixed);
    const nowD = now ? Math.hypot(now.x - cam.x, now.y - cam.y) : Infinity;
    if (!best || best === sim.fixed || bestD > nowD * 0.8) return;
    pin(best);
  }
  // This person holds still and pulls their relatives in.
  function pin(id) {
    sim.fixed = id;
    sim.pull = new Map();
    for (const [o, d] of G.distances(net, id, PULL_STEPS)) if (d > 0) sim.pull.set(o, 1 / (1 + d) ** 2);
  }

  let running = false;
  function kick() {
    if (running) return;
    running = true;
    requestAnimationFrame(frame);
  }
  let frames = 0;
  function frame() {
    pickCentre();
    if (sim.fixed) sim.focusY = sim.y.get(sim.fixed);
    let motion = G.physicsStep(sim, { rowY: ROW_Y });
    for (const [id, p] of cur) {
      const tx = target.get(id).x;
      const dx = (tx - p.x) * 0.15;
      p.x = Math.abs(dx) < 0.05 ? tx : p.x + dx;
      motion += Math.abs(dx);
      p.y = sim.y.get(id);
    }
    const moving = motion > 0.5 && !reduceMotion();
    if (++frames % 12 === 0 || !moving) computeLanes();
    render();
    if (moving) requestAnimationFrame(frame);
    else running = false;
  }

  // Centre the lens on someone and select them. Someone not on the map (kept
  // off by the siblings switch, or not connected in the tree view) becomes the
  // anchor instead, so they come with their own family.
  function focusOn(id) {
    // the tree view leaves out people not connected to the anchor
    if (!cur.has(id) || (mode === 'tree' && !A.gen.has(id))) { setAnchor(id); return; }
    focus = id;
    renderPerson();
    markCurrentRow(true);
    animate(id, 420);
  }

  // Make someone the starting point: generations, confidence and layout are all
  // measured from them from now on.
  function setAnchor(id) {
    if (!people.has(id)) return;
    anchor = id;
    focus = id;
    writeUrl();
    renderAnchor();
    rebuild();
  }

  // Everything measured from the anchor, after it or the siblings switch changed.
  function rebuild() {
    net = netFor(anchor);
    AROUND = aroundFor(anchor);
    relCache.clear();
    A = G.analyse(net, anchor);
    YEARS = G.columnYears(net, A.gen, { step: 1 });
    FAMS = famsOf(net);
    popFor = null;
    restAt(G.layout(net, A.gen, { colX: COL_X, rowY: ROW_Y, root: anchor }));
    computeColumns();
    computeLanes();
    if (!cur.has(focus)) focus = anchor;
    applyFilters();
    renderPerson();
    kick();
    animate(focus, 900);
  }

  /* ---------- sidebar: anchor ---------- */

  function renderAnchor() {
    const a = people.get(anchor);
    fill(anchorEl, 
      h('span', {}, t('Anchor: '), h('strong', {}, a.label)),
      anchor !== START ? h('button', { type: 'button', class: 'lupe-link', onclick: () => setAnchor(START) }, '↩ ' + people.get(START).label) : null,
    );
  }

  // Search for a new anchor among everyone, also people the map leaves out.
  const anchorFind = $('lupe-anchor-find');
  const choices = G.anchorChoices(model);
  const choiceId = new Map(choices.map(c => [c.text, c.id]));
  $('lupe-anchor-names').append(...choices.map(c => h('option', { value: c.text })));
  function pickAnchor(final) {
    const text = anchorFind.value.trim();
    let id = choiceId.get(text);
    if (!id && final && text) { // Enter on a partial name: take it when only one person fits
      const words = G.normalize(text).split(/\s+/);
      const fits = choices.filter(c => words.every(w => G.normalize(c.text).includes(w)));
      if (fits.length === 1) id = fits[0].id;
    }
    if (!id) return;
    anchorFind.value = '';
    anchorFind.blur();
    setAnchor(id);
  }
  anchorFind.addEventListener('input', () => pickAnchor(false));
  anchorFind.addEventListener('change', () => pickAnchor(true));

  /* ---------- the person panel: everything on record, no clicking through tabs ---------- */

  const MEDIA = RAW.media && !Array.isArray(RAW.media) ? RAW.media : {};
  const QUAY = {
    3: { cls: 'good', label: t('primary source') },
    2: { cls: 'mid', label: t('secondary source') },
    1: { cls: 'bad', label: t('questionable') },
    0: { cls: 'bad', label: t('unreliable') },
  };
  const quayPill = q => q >= 0 && QUAY[q]
    ? h('span', { class: 'tag c-' + QUAY[q].cls, title: `QUAY ${q}` }, QUAY[q].label)
    : null;
  const bestOf = items => items.reduce((m, i) => Math.max(m, i.quay ?? -1), -1);
  const quayCls = q => q >= 0 && QUAY[q] ? QUAY[q].cls : 'none';

  const lightbox = $('lupe-lightbox');
  function openLightbox(file) {
    fill(lightbox,
      h('button', { type: 'button', class: 'lb-close', 'aria-label': t('Close'), onclick: closeLightbox }, '×'),
      h('figure', {}, h('img', { src: file.full, alt: file.title }), h('figcaption', {}, file.title)));
    lightbox.hidden = false;
  }
  function closeLightbox() { lightbox.hidden = true; lightbox.replaceChildren(); }
  lightbox.addEventListener('click', e => { if (e.target === lightbox) closeLightbox(); });

  // thumbnails for images, plain links for documents
  function mediaStrip(xrefs) {
    const out = [];
    for (const x of [...new Set(xrefs)]) {
      const m = MEDIA[x];
      if (!m) continue;
      for (const f of m.files) {
        out.push(f.image && f.thumb
          ? h('button', { type: 'button', class: 'thumb', title: f.title, onclick: () => openLightbox(f) },
            h('img', { src: f.thumb, alt: f.title, loading: 'lazy' }), h('span', {}, f.title))
          : h('a', { class: 'doc', href: f.full || m.url, target: '_blank', rel: 'noopener' }, h('b', {}, f.type || t('Document')), h('span', {}, f.title)));
      }
    }
    return out.length ? h('div', { class: 'media-strip' }, ...out) : null;
  }

  const paragraphs = text => text.split(/\n+/).filter(Boolean).map(t => h('p', {}, t));

  function sourceChips(list) {
    return list.length ? h('div', { class: 'chips-src' }, ...list.map(s =>
      h('span', { class: 'src-chip' }, h('span', {}, model.sources[s.source] || s.source), quayPill(s.quay)))) : null;
  }

  function eventEl(ev, who) {
    const q = Math.max(bestOf(ev.notes), bestOf(ev.sources));
    const when = [ev.date, ev.place].filter(Boolean).join(' · ');
    return h('li', { class: 'ev q-' + quayCls(q) },
      h('div', { class: 'ev-head' },
        h('strong', {}, ev.label), who ? h('span', { class: 'ev-who' }, who) : null,
        ev.value ? h('span', { class: 'ev-val' }, ev.value) : null),
      when ? h('div', { class: 'ev-when' }, when) : null,
      ...ev.notes.map(n => h('div', { class: 'ev-note' }, ...paragraphs(n.text), n.quay >= 0 ? quayPill(n.quay) : null)),
      sourceChips(ev.sources),
      mediaStrip(ev.media || []));
  }

  // The life story: the person's own events plus those of each marriage, in date order.
  function timeline(id) {
    const p = people.get(id), items = [];
    for (const ev of p.events || []) items.push({ ev, who: '' });
    for (const fid of p.fams || []) {
      const f = model.families.get(fid);
      if (!f) continue;
      const partner = [f.husband, f.wife].find(x => x && x !== id);
      const who = partner && people.get(partner) ? t('with %s', people.get(partner).label) : '';
      for (const ev of f.events || []) items.push({ ev, who });
    }
    let last = -Infinity;
    items.forEach((it, i) => { if (it.ev.year != null) last = it.ev.year; it.key = it.ev.year ?? last; it.i = i; });
    return items.sort((a, b) => a.key - b.key || a.i - b.i);
  }

  function relGroup(title, ids, edgeOf) {
    if (!ids.length) return null;
    return h('div', { class: 'rel-group' }, h('h4', {}, title),
      ...ids.map(o => {
        const other = people.get(o), st = edgeOf(o);
        return h('button', { type: 'button', class: 'rel', onclick: () => focusOn(o) },
          h('span', { class: 'rel-dot', style: `background:${st.color}` }),
          h('span', { class: 'rel-name' }, other.label),
          h('span', { class: 'rel-yrs' }, G.lifespan(other)),
          st.label ? h('span', { class: 'tag', style: `color:${st.color}` }, st.label) : null);
      }));
  }

  function section(title, ...kids) {
    const body = kids.filter(Boolean);
    return body.length ? h('section', { class: 'pd-sec' }, h('h3', {}, title), ...body) : null;
  }

  // "Großtante von Tom" and the people in between: replaces webtrees'
  // relationships chart; the way is also drawn on the map.
  function relationEl(id) {
    if (id === anchor) return h('p', { class: 'pd-rel' }, h('strong', {}, t('Anchor')), ' – ' + t('relationships are named from here'));
    const rel = relationTo(id);
    if (!rel) return h('p', { class: 'pd-rel' }, t('Not related to the anchor'));
    return h('p', { class: 'pd-rel' },
      h('strong', {}, lineageText(id)),
      rel.path.length > 2 ? h('span', { class: 'pd-way' }, t('via %s', rel.path.slice(1, -1).map(x => people.get(x).label).join(', '))) : null);
  }

  // Edits made in webtrees wait until the research repo has checked them;
  // the map shows the accepted state and says so.
  const PENDING = new Set(RAW.pending?.xrefs || []);
  const MINE = new Set((RAW.pending?.mine || []).map(c => c.xref));
  function pendingEl(id) {
    if (!PENDING.has(id)) return null;
    return h('p', { class: 'pd-pending', role: 'status' },
      h('strong', {}, MINE.has(id) ? t('Your change is being checked.') : t('A change is being checked.')),
      ' ' + t('Only what is sourced is shown here: once it is sourced, it appears.'));
  }

  function renderPerson() {
    const p = people.get(focus), c = conf(focus), isAnchor = focus === anchor, rel = relatives(focus);
    const nothing = { color: 'var(--lupe-edge)', label: '' };
    const parentSt = statusOf(p.status);

    const family = section(t('Family'),
      relGroup(t('Parents'), rel.parents, () => ({ color: parentSt.color, label: parentSt.label })),
      relGroup(t('Partners'), rel.partners, () => ({ ...nothing, label: t('marriage') })),
      relGroup(t('Children'), rel.kids, o => { const s = statusOf(people.get(o).status); return { color: s.color, label: s.label }; }));

    const events = timeline(focus);
    const life = !p.private && events.length
      ? section(t('Life'), h('ol', { class: 'timeline' }, ...events.map(it => eventEl(it.ev, it.who))))
      : null;

    const notes = !p.private && p.notes && p.notes.length ? section(t('Notes'), ...p.notes.map(t => h('div', { class: 'pd-note' }, ...paragraphs(t)))) : null;
    const media = !p.private ? section(t('Pictures and documents'), mediaStrip(p.media || [])) : null;
    const cites = !p.private && p.citations && p.citations.length
      ? section(t('Supporting sources'), sourceChips(p.citations)) : null;

    fill(personEl, 
      h('header', { class: 'pd-head' },
        h('h2', {}, p.label),
        p.aka && p.aka.length ? h('p', { class: 'aka' }, t('also: %s', p.aka.join(' · '))) : null,
        h('p', { class: 'sub' }, [G.lifespan(p), p.occupation].filter(Boolean).join(' · ')),
        relationEl(focus),
        ...meter(c),
        h('div', { class: 'lupe-actions' },
          h('button', { type: 'button', class: 'btn primary', disabled: isAnchor, onclick: () => setAnchor(focus) }, isAnchor ? t('Is the anchor') : t('Explore from here')),
          p.url ? h('a', { class: 'btn', href: p.url }, t('Open in webtrees')) : null)),
      pendingEl(focus),
      p.private ? h('p', { class: 'pd-private' }, t('Protected: a living person. Only the name and the relationship are shown.')) : null,
      family, life, notes, media, cites);
    personEl.scrollTop = 0;
  }

  /* ---------- sidebar: filters and list ---------- */

  const filters = { text: '', lineage: new Set(), sources: new Set(), surnames: new Set(), minConf: 0, yearFrom: null, yearTo: null, living: '' };

  function activeCount() {
    return (filters.text.trim() ? 1 : 0) + (filters.lineage.size ? 1 : 0) + (filters.sources.size ? 1 : 0) + (filters.surnames.size ? 1 : 0)
      + (filters.minConf ? 1 : 0) + (filters.yearFrom != null || filters.yearTo != null ? 1 : 0) + (filters.living ? 1 : 0);
  }

  function applyFilters() {
    const n = activeCount();
    const badge = $('f-active');
    badge.hidden = n === 0;
    badge.textContent = n;
    if (n === 0) matches = null;
    else {
      const test = G.makeFilter(filters);
      matches = new Set();
      for (const p of list) if (test(p, { conf: conf(p.id), lineage: A.lineage.get(p.id) || 'other' })) matches.add(p.id);
    }
    renderList();
    scheduleRender();
  }

  function renderList() {
    const shown = matches ? list.filter(p => matches.has(p.id)) : list;
    countEl.textContent = matches ? t('%s of %s people', shown.length, list.length) : t('%s people', list.length);
    const frag = document.createDocumentFragment();
    if (!shown.length) frag.append(h('li', { class: 'empty' }, t('Nobody matches these filters.')));
    let letter = '';
    for (const p of shown) {
      const l = initial(p);
      if (l !== letter) { letter = l; frag.append(h('li', { class: 'letter', 'aria-hidden': 'true' }, l)); }
      frag.append(h('li', {}, h('button', { type: 'button', 'data-id': p.id, 'aria-current': p.id === focus ? 'true' : false },
        h('span', { class: 'dot bg-' + confClass(conf(p.id)), title: t('Reliability %s', pct(conf(p.id))) }),
        h('span', { class: 'nm' }, p.label),
        h('span', { class: 'yrs' }, G.lifespan(p)))));
    }
    listEl.replaceChildren(frag);
    markCurrentRow(false);
  }

  const initial = p => {
    const c = G.normalize((p.surname || p.label || '#').trim()).charAt(0).toUpperCase();
    return /[A-Z]/.test(c) ? c : '#';
  };

  function markCurrentRow(scroll) {
    for (const b of listEl.querySelectorAll('button[aria-current]')) b.removeAttribute('aria-current');
    const row = [...listEl.querySelectorAll('button[data-id]')].find(b => b.dataset.id === focus);
    if (!row) return;
    row.setAttribute('aria-current', 'true');
    if (scroll) row.scrollIntoView({ block: 'nearest' });
  }

  listEl.addEventListener('click', e => { const b = e.target.closest('button[data-id]'); if (b) { focusOn(b.dataset.id); if (narrow()) setPane('person'); } });
  listEl.addEventListener('dblclick', e => { const b = e.target.closest('button[data-id]'); if (b) setAnchor(b.dataset.id); });

  // surname chips, most common first
  (function buildSurnames() {
    const counts = new Map();
    for (const p of list) if (p.surname) counts.set(p.surname, (counts.get(p.surname) || 0) + 1);
    const sorted = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], LANG));
    $('f-surnames').replaceChildren(...sorted.map(([s, n]) => h('button', {
      type: 'button', 'aria-pressed': 'false',
      onclick: ev => {
        const on = filters.surnames.has(s);
        on ? filters.surnames.delete(s) : filters.surnames.add(s);
        ev.currentTarget.setAttribute('aria-pressed', String(!on));
        applyFilters();
      },
    }, s, ' ', h('small', {}, n))));
  })();

  const num = v => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
  const wireChecks = (id, set) => $(id).addEventListener('change', e => {
    e.target.checked ? set.add(e.target.value) : set.delete(e.target.value);
    applyFilters();
  });
  wireChecks('f-lineage', filters.lineage);
  wireChecks('f-sources', filters.sources);
  $('f-text').addEventListener('input', e => { filters.text = e.target.value; applyFilters(); });
  $('f-conf').addEventListener('input', e => {
    filters.minConf = e.target.value / 100;
    $('f-conf-out').textContent = pct(e.target.value / 100);
    applyFilters();
  });
  $('f-from').addEventListener('input', e => { filters.yearFrom = num(e.target.value); applyFilters(); });
  $('f-to').addEventListener('input', e => { filters.yearTo = num(e.target.value); applyFilters(); });
  $('f-living').addEventListener('change', e => { filters.living = e.target.value; applyFilters(); });
  $('f-reset').addEventListener('click', () => {
    Object.assign(filters, { text: '', minConf: 0, yearFrom: null, yearTo: null, living: '' });
    filters.lineage.clear(); filters.sources.clear(); filters.surnames.clear();
    $('f-text').value = ''; $('f-from').value = ''; $('f-to').value = ''; $('f-living').value = '';
    $('f-conf').value = 0; $('f-conf-out').textContent = pct(0);
    for (const c of rootEl.querySelectorAll('.lupe-toggles input')) c.checked = false;
    for (const b of $('f-surnames').children) b.setAttribute('aria-pressed', 'false');
    applyFilters();
  });

  /* ---------- pointer: pan, hover, select ---------- */

  let drag = null, dragging = false, suppressClick = false;

  stage.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, id: e.pointerId };
  });
  stage.addEventListener('pointermove', e => {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!dragging && Math.abs(dx) + Math.abs(dy) > 4) {
        dragging = true;
        cancelAnimationFrame(anim);
        flying = null;
        stage.setPointerCapture(drag.id);
        stage.classList.add('dragging');
        hover = null;
      }
      if (dragging) { cam.x = panX(drag.cx, -dx); cam.y = drag.cy - toWorldY(dy); scheduleRender(); kick(); }
      return;
    }
    const node = e.target.closest ? e.target.closest('[data-id]') : null;
    const id = node ? node.dataset.id : null;
    if (id !== hover) { hover = id; scheduleRender(); }
  });
  const endDrag = () => {
    if (dragging) { suppressClick = true; setTimeout(() => { suppressClick = false; }, 0); }
    dragging = false; drag = null;
    stage.classList.remove('dragging');
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
  stage.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && hover) { hover = null; scheduleRender(); } });

  stage.addEventListener('click', e => {
    if (suppressClick) return;
    const node = e.target.closest ? e.target.closest('[data-id]') : null;
    if (node) { focusOn(node.dataset.id); if (e.pointerType === 'touch' || e.detail === 0) hover = node.dataset.id; }
    else if (hover) { hover = null; scheduleRender(); }
  });
  stage.addEventListener('dblclick', e => {
    const node = e.target.closest ? e.target.closest('[data-id]') : null;
    if (node) setAnchor(node.dataset.id);
  });
  stage.addEventListener('wheel', e => {
    e.preventDefault();
    cancelAnimationFrame(anim);
    flying = null;
    // pinch on a trackpad (or ctrl + wheel) zooms, everything else pans
    if (e.ctrlKey) {
      const box = stage.getBoundingClientRect();
      zoomBy(Math.exp(e.deltaY * 0.01), { x: e.clientX - box.left, y: e.clientY - box.top });
      return;
    }
    kick();
    cam.x = panX(cam.x, e.deltaX); cam.y += toWorldY(e.deltaY);
    scheduleRender();
  }, { passive: false });

  addEventListener('keydown', e => {
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) { if (e.key === 'Escape') e.target.blur(); return; }
    const step = e.shiftKey ? 220 : 80;
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (move && !e.target.closest('.lupe-side')) { e.preventDefault(); cam.x += move[0]; cam.y += move[1]; scheduleRender(); kick(); }
    if (e.key === 'Home') focusOn(anchor);
    if (e.key === '/') { e.preventDefault(); $('f-text').focus(); }
    if (e.key === 'Escape') { hover = null; scheduleRender(); if (!lightbox.hidden) closeLightbox(); }
  });

  /* ---------- small screens: one pane at a time ---------- */

  const narrow = () => matchMedia('(max-width: 1040px)').matches;
  function setPane(name) {
    rootEl.dataset.pane = name;
    for (const b of rootEl.querySelectorAll('.lupe-tabs button')) b.setAttribute('aria-selected', String(b.dataset.pane === name));
    scheduleRender();
  }
  for (const b of rootEl.querySelectorAll('.lupe-tabs button')) b.addEventListener('click', () => setPane(b.dataset.pane));

  // Fill the window below webtrees' own header on desktop; CSS handles phones
  // and full screen.
  function fit() {
    const full = document.fullscreenElement === rootEl;
    rootEl.style.height = narrow() || full ? '' : Math.max(480, innerHeight - rootEl.getBoundingClientRect().top - 16) + 'px';
    scheduleRender();
  }
  addEventListener('resize', fit);

  /* ---------- view tools: siblings, hide the columns, full screen ---------- */

  function column(button, className, key, fallback) {
    const saved = store.get(key);
    const show = (open, keep) => {
      rootEl.classList.toggle(className, !open);
      button.setAttribute('aria-expanded', String(open));
      if (keep) store.set(key, open ? '1' : '0');
      scheduleRender();
    };
    show(saved === null ? fallback : saved === '1', false);
    button.addEventListener('click', () => show(button.getAttribute('aria-expanded') !== 'true', true));
  }
  // The map needs the room: the list starts closed unless the window is wide.
  column($('lupe-toggle-person'), 'lupe-hide-person', 'lupe.person', true);
  column($('lupe-toggle-side'), 'lupe-hide-side', 'lupe.side', innerWidth >= 1800);
  // While a column slides, the map follows its new size every frame.
  for (const el of [personEl, $('lupe-side')]) el.addEventListener('transitionend', scheduleRender);

  // factor > 1 shows more. In the tree view the zoom keeps the point under
  // the pointer (or the middle) where it is; in the lens it widens the lens.
  function zoomBy(factor, pointer) {
    if (mode === 'tree') {
      const next = clamp(zoom / factor, ZOOM_MIN, ZOOM_MAX);
      const w = svg.clientWidth, hgt = svg.clientHeight;
      const at = G.zoomAt(cam, zoom, next, pointer || { x: w / 2, y: hgt / 2 }, w, hgt, XS);
      cam.x = at.x; cam.y = at.y;
      zoom = next;
    } else {
      spread = clamp(spread * factor, SPREAD_MIN, SPREAD_MAX);
    }
    scheduleRender();
    kick();
  }

  // The address keeps anchor and view, so a link or reload opens the same.
  function writeUrl() {
    try { history.replaceState(null, '', G.chartUrl(RAW.urls.anchor, anchor, mode, location.href)); } catch (e) { /* previews may forbid it */ }
  }

  const views = rootEl.querySelectorAll('input[name="lupe-view"]'), hint = $('lupe-hint');
  function setMode(next) {
    mode = next;
    rootEl.dataset.view = stage.dataset.view = mode;
    for (const r of views) r.checked = r.value === mode;
    hint.textContent = hint.dataset[mode];
    store.set('lupe.view', mode);
    writeUrl();
    scheduleRender();
  }
  for (const r of views) r.addEventListener('change', () => { if (r.checked) setMode(r.value); });
  setMode(mode);
  $('lupe-center').addEventListener('click', () => focusOn(anchor));
  $('lupe-zoom-in').addEventListener('click', () => zoomBy(1 / 1.4));
  $('lupe-zoom-out').addEventListener('click', () => zoomBy(1.4));

  const siblingsBtn = $('lupe-siblings'), aroundBtn = $('lupe-around');
  // the surroundings only mean something while the siblings are off
  const syncAround = () => { aroundBtn.hidden = siblings; aroundBtn.setAttribute('aria-pressed', String(surround)); };
  siblingsBtn.setAttribute('aria-pressed', String(siblings));
  syncAround();
  siblingsBtn.addEventListener('click', () => {
    siblings = !siblings;
    siblingsBtn.setAttribute('aria-pressed', String(siblings));
    store.set('lupe.siblings', siblings ? '1' : '0');
    syncAround();
    rebuild();
  });
  aroundBtn.addEventListener('click', () => {
    surround = !surround;
    store.set('lupe.surround', surround ? '1' : '0');
    syncAround();
    rebuild();
  });

  /* ---------- save the view as a picture ---------- */

  // the look that comes from lupe.css, written onto a copy of each element,
  // so the picture looks like the screen without the page's style sheets
  const LOOK = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-linecap',
    'stroke-linejoin', 'opacity', 'font-family', 'font-size', 'font-weight', 'letter-spacing', 'paint-order', 'display', 'visibility'];
  function standalone(svgEl, width, height) {
    const copy = svgEl.cloneNode(true);
    const from = [svgEl, ...svgEl.querySelectorAll('*')], to = [copy, ...copy.querySelectorAll('*')];
    from.forEach((el, i) => {
      const css = getComputedStyle(el);
      to[i].setAttribute('style', LOOK.map(p => `${p}:${css.getPropertyValue(p)}`).join(';'));
    });
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    copy.setAttribute('width', width);
    copy.setAttribute('height', height);
    copy.setAttribute('viewBox', `0 0 ${width} ${height}`);
    return new XMLSerializer().serializeToString(copy);
  }
  const loadImage = svgText => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
  });

  // the map as it is now, the time ruler above it, twice the screen's resolution
  async function savePicture() {
    const w = svg.clientWidth, hgt = svg.clientHeight, scale = 2;
    const rulerBox = rulerSvg.getBoundingClientRect();
    const rulerH = rulerSvg.classList.contains('is-inside') ? 0 : rulerBox.height;
    const shift = stage.getBoundingClientRect().left - rulerBox.left;
    const canvas = document.createElement('canvas');
    canvas.width = w * scale;
    canvas.height = (hgt + rulerH) * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.fillStyle = getComputedStyle(rootEl).getPropertyValue('--lupe-bg').trim() || '#f3f4f6';
    ctx.fillRect(0, 0, w, hgt + rulerH);
    if (rulerH) ctx.drawImage(await loadImage(standalone(rulerSvg, rulerBox.width, rulerH)), -shift, 0);
    ctx.drawImage(await loadImage(standalone(svg, w, hgt)), 0, rulerH);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const link = h('a', { href: URL.createObjectURL(blob), download: G.pictureName(net.people.get(focus)?.label || '', mode, new Date()) });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  // a short note in the map, read out by screen readers too
  let noteTimer = 0;
  function note(text) {
    const el = $('lupe-note');
    el.textContent = text;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { el.textContent = ''; }, 3000);
  }
  $('lupe-picture').addEventListener('click', () => {
    savePicture().then(() => note(t('Picture saved.')), () => note(t('The picture could not be made.')));
  });

  const full = $('lupe-fullscreen');
  if (!rootEl.requestFullscreen) full.hidden = true;
  full.addEventListener('click', () => {
    if (document.fullscreenElement === rootEl) document.exitFullscreen();
    else rootEl.requestFullscreen().catch(() => {});
  });
  document.addEventListener('fullscreenchange', () => {
    full.setAttribute('aria-pressed', String(document.fullscreenElement === rootEl));
    fit();
  });

  /* ---------- go ---------- */

  // on a short window the open filters would leave no room for the list
  if (innerHeight < 900) $('lupe-filters').open = false;
  renderAnchor();
  renderList();
  renderPerson();
  fit();
  new ResizeObserver(scheduleRender).observe(stage);
  kick();
})();
