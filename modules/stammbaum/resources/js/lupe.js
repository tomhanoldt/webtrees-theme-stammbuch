/*
 * Stammbaum: the interface. All graph maths lives in graph.js.
 *
 * Three views of the same people, switched on the page (Baum | Lupe | Zeit; the
 * address says ?ansicht=, without it the view used last opens). 'lens': a fixed lens
 * sits in the middle of the map; you move the map under it, so the person in
 * the middle is always largest and most detailed. 'tree': the same map as
 * cards on a flat plane that you zoom and pan freely. 'time': a way back through
 * the years, the newest in front (zeit.js draws it; this file tells it who is on
 * the map, who is chosen and what is filtered). Everything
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

  // The page starts with what the map draws, lists and searches. What is on record about one
  // person beyond that (notes, events with their notes and sources, pictures) is fetched when
  // someone looks at them: resting on them, or opening them. Each person once.
  const DETAILS = G.once(async id => {
    const details = await window.StammbuchData.load(RAW.urls.details.replace('__XREF__', encodeURIComponent(id)));
    G.addDetails(model, details);
    // (an empty list of pictures arrives as [])
    if (details.media && !Array.isArray(details.media)) Object.assign(MEDIA, details.media);
    return details;
  });
  // a protected person has nothing more on record for this member
  const needsDetails = id => Boolean(people.get(id)) && !people.get(id).private && !G.detailed(people.get(id));
  const failed = new Set();
  function fetchDetails(id) {
    failed.delete(id);
    DETAILS.get(id).then(
      () => { if (popFor === id) { popFor = null; scheduleRender(); } if (focus === id) renderPerson(true); },
      () => { failed.add(id); if (focus === id) renderPerson(true); });
  }
  // someone resting on a person will likely open them, and the popover has a line of their notes
  let restTimer = 0;
  function prefetch(id) {
    clearTimeout(restTimer);
    if (needsDetails(id) && !failed.has(id)) restTimer = setTimeout(() => { if (hover === id) fetchDetails(id); }, 150);
  }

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
  // A link that is followed here, on the page (a person the tree walks on to, a story that opens
  // beside it): with a modifier key it opens as links do, in a tab of its own.
  const inPlace = go => e => { if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); go(); };
  // replaceChildren() would print the word "null" for an optional child
  const fill = (el, ...kids) => el.replaceChildren(...kids.filter(k => k != null && k !== false));
  const sv = (tag, attrs, ...kids) => make(SVGNS, tag, attrs, kids);

  /* ---------- state ---------- */

  // Remembered per browser; without storage the defaults apply.
  const store = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
  };

  // Whom the page is about: the person of its address. In a static export the tree is one file
  // for everyone, and who is meant stands in the query (?person=I12).
  const NAMED = window.StammbuchData.frozen ? new URLSearchParams(location.search).get('person') : null;
  const START = NAMED && people.has(NAMED) ? NAMED : RAW.anchor;
  let anchor = START;
  // Two switches, both off at the start: a first look shows the anchor's direct
  // line with partners alone, which is the clearest. "Siblings" adds the
  // brothers and sisters of the anchor and of each ancestor; "surroundings"
  // keeps everyone else on the map, faint (AROUND), so one sees how the family
  // goes on around the line. `net` is the part of the family on the map.
  let siblings = store.get('lupe.siblings') === '1';
  let surround = store.get('lupe.surround') === '1';
  // who is on the map and who of them is faint (G.scope, tested)
  // The family's stories (modules/geschichten), when there are any. One of them can be shown on
  // the map: its main people full, those beside them half, everyone else pale, with the links it
  // is about in the accent. Its people and the way to them are on the map then, whatever the switches say.
  const STORIES = RAW.stories || [];
  // the story the address asks for (read now: the address is rewritten while the page sets itself up)
  const ASKED = new URLSearchParams(location.search).get('geschichte');
  const TALES = G.storyIndex(STORIES);
  let story = null;            // the story shown on the map
  let shade = null;            // how it shades people and links (G.storyShade)
  // who is on the map: the anchor's own by the two switches, and always the people of the story shown with the way to them
  const onMap = () => G.scope(model, anchor, { siblings, surround, also: G.storyKeep(model, anchor, story) });
  let { net, around: AROUND } = onMap();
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
  // (the third view, the journey through time, is drawn by zeit.js; without that script it is not offered)
  const timeEl = $('lupe-time');
  const MODES = ['tree', 'lens', ...(window.LupeTime ? ['time'] : [])];
  // (the view the address names; the server reads the same word, but a page of a static export
  // is written once and opened with whatever address)
  const NAMED_VIEW = { baum: 'tree', lupe: 'lens', zeit: 'time' }[new URLSearchParams(location.search).get('ansicht')] || rootEl.dataset.view;
  let mode = MODES.includes(NAMED_VIEW) ? NAMED_VIEW
    : MODES.includes(store.get('lupe.view')) ? store.get('lupe.view') : 'tree';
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

  // the journey through time: it asks for nothing but to be told (update()), and says whom someone picked
  const timeView = window.LupeTime ? window.LupeTime.mount(timeEl, {
    lifespan: G.lifespan,
    h, t, lang: LANG,
    storyUrl: key => (RAW.urls.story || '').replace('__KEY__', encodeURIComponent(key)),
    onStory: key => openStory(key),
    hint: $('lupe-hint').dataset.time,
    onPerson: id => focusOn(id),
    onAnchor: id => setAnchor(id),
    onPoint: (id, box) => pointAt(id, box),
  }) : null;

  // A person in the tree view. The nearer you zoom, the more it says:
  // a plain block, then the name, then dates and the confidence.
  const short = (text, max) => (text.length > max ? text.slice(0, max - 1) + '…' : text);
  function card(id, p, isActive, dim, half) {
    const n = people.get(id), k = p.k, c = conf(id);
    const w = CARD_W * k, hh = CARD_H * k;
    const g = sv('g', { class: 'node card' + (dim ? ' dim' : half ? ' half' : ''), transform: `translate(${p.x - w / 2},${p.y - hh / 2})`, 'data-id': id });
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
        const sub = [G.lifespan(n), n.job].filter(Boolean).join(' · ');
        if (sub) g.append(sv('text', { class: 'n-sub', x: 14 * k, y: 46 * k, 'font-size': (12 * k).toFixed(1) }, short(sub, 34)));
        g.append(sv('text', { class: 'n-conf', x: w - 10 * k, y: 18 * k, 'text-anchor': 'end', 'font-size': (10 * k).toFixed(1), fill: confVar(c) }, pct(c)));
      }
    }
    if (n.private) g.append(sv('circle', { cx: w - 14 * k, cy: hh - 14 * k, r: 4 * k, fill: 'var(--lupe-muted)' }));
    // how many stories this person is at the centre of: a small counter on the card's corner
    const tales = TALES.main(id);
    if (tales) g.append(storyMark(w, hh, Math.max(k, 0.6), tales, k >= 0.4));
    return g;
  }
  // The marker for stories: a filled circle, with the number when there is room. A click on it
  // opens the stories this person is at the centre of (the stage's click handler reads data-stories).
  function storyMark(x, y, k, count, numbered) {
    const g = sv('g', { class: 'story-mark', 'data-stories': '', transform: `translate(${x},${y})` });
    g.append(sv('circle', { r: numbered ? 9 * k : 5 * k }));
    if (numbered) g.append(sv('text', { y: 3.6 * k, 'text-anchor': 'middle', 'font-size': (10.5 * k).toFixed(1) }, String(count)));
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
    const columns = [...YEARS].map(([c, year]) => ({ year, x: view({ x: c * COL_X, y: cam.y }, w, hgt).x }));
    const ticks = G.timeRuler(columns).filter(tk => tk.x > 8 && tk.x < w - 8);
    const X = x => (x + shift).toFixed(1);
    // the years of the story shown: a band on the ruler
    if (story?.zeit) {
      const from = G.yearX(columns, story.zeit.von_jahr), to = G.yearX(columns, story.zeit.bis_jahr + 1);
      const left = clamp(Math.min(from, to), 0, w), right = clamp(Math.max(from, to), 0, w);
      if (from !== null && right > left) ruler.push(sv('rect', { class: 'lupe-ruler-story', x: X(left), y: 4, width: Math.max(right - left, 3).toFixed(1), height: RULER_BASE - 4, rx: 3 }));
    }
    if (ticks.length) {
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
    if (mode === 'time') { timeView.update({ model, net, stories: STORIES, epochs: RAW.epochs || [], anchor, focus, matches }); return; }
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
    // a story on the map decides who is pale; otherwise the list's filter and the surroundings do
    const dimmed = id => (story ? shade.person(id) === 'pale' : (matches !== null && !matches.has(id)) || AROUND.has(id));
    const halved = id => story !== null && shade.person(id) === 'half';
    const faint = (...ids) => !story && ids.some(i => AROUND.has(i));
    // the strongest of several shades (a line stands for the links of all its children)
    const strongest = tones => (tones.includes('full') ? 'full' : tones.includes('half') ? 'half' : 'pale');
    const TALE = { color: 'var(--lupe-accent)', dash: '' };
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
    // (a story takes the accent for its own links)
    const way = !story && focus !== anchor ? relationTo(focus)?.path || [] : [];
    way.slice(1).forEach((id, i) => { pairs.add(way[i] + '|' + id); pairs.add(id + '|' + way[i]); });
    const onPath = (x, y) => pairs.has(x + '|' + y);
    const PATH = { color: 'var(--lupe-accent)', dash: '' };

    // a dot on a line some story is about; a click opens the stories about that line (data-stories: the links, as the stories name them)
    const marks = sv('g');
    const coupleLinks = f => (f.parents.length === 2 ? [`${f.parents[0]}=${f.parents[1]}`, `${f.parents[1]}=${f.parents[0]}`].filter(link => TALES.byLink.has(link)) : []);
    const coupleTale = f => coupleLinks(f).length > 0;
    // (`own`: the story shown is about this link)
    const linkMark = (id, at, k, own, links) => marks.append(sv('circle', { class: 'story-dot' + (story && !own ? ' is-other' : ''), 'data-id': id, 'data-stories': links.join(' '), cx: at.x.toFixed(1), cy: at.y.toFixed(1), r: (4.5 * clamp(k, 0.6, 1.2)).toFixed(1) }));

    for (const f of FAMS) {
      const vp = f.parents.filter(visible), vk = f.kids.filter(visible);
      if (!vp.length && !vk.length) continue;
      const hp = f.parents.filter(i => !visible(i)), hk = f.kids.filter(i => !visible(i));
      const anyKidActive = f.kids.some(active);

      if (!f.kids.length) {
        const tone = story && vp.length === 2 ? shade.couple(vp[0], vp[1]) : '';
        if (vp.length === 2 && coupleTale(f)) linkMark(vp[0], { x: (outP(vp[0]).x + outP(vp[1]).x) / 2 + 14 * P.get(vp[0]).k, y: (outP(vp[0]).y + outP(vp[1]).y) / 2 }, P.get(vp[0]).k, tone === 'full', coupleLinks(f));
        if (tone === 'full') link(outP(vp[0]), outP(vp[1]), TALE, true, 1.4);
        else if (tone) link(outP(vp[0]), outP(vp[1]), { color: 'var(--lupe-edge)', dash: '2 5' }, false, 0.8, undefined, tone === 'pale');
        else if (vp.length === 2 && onPath(vp[0], vp[1])) link(outP(vp[0]), outP(vp[1]), PATH, true, 1.4);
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
        let at = LANE_AT.has(f.id) ? LANE_AT.get(f.id) : goal;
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
        // with a story: the parent's line is as strong as the strongest link it carries
        const tone = story ? strongest([...f.kids.map(c => shade.child(pid, c)), ...f.parents.filter(o => o !== pid).map(o => shade.couple(pid, o))]) : '';
        if (tone === 'full') link(outP(pid), hub, TALE, true, 1.4, 'toHub');
        else if (tone) link(outP(pid), hub, { color: 'var(--lupe-edge)', dash: '' }, false, 0.8, 'toHub', tone === 'pale');
        else if (f.kids.some(c => onPath(pid, c)) || f.parents.some(o => onPath(pid, o))) link(outP(pid), hub, PATH, true, 1.4, 'toHub');
        else link(outP(pid), hub, { color: 'var(--lupe-edge)', dash: '' }, active(pid) || anyKidActive || f.kids.some(c => line(pid, c)), 0.8, 'toHub', faint(pid) || f.kids.every(c => AROUND.has(c)));
      }
      for (const cid of vk) {
        const child = people.get(cid);
        const st = statusOf(child.famc === f.id ? child.status : '');
        const tone = story ? strongest(f.parents.map(p => shade.child(p, cid))) : '';
        if (tone === 'full') link(hub, inP(cid), { ...TALE, dash: st.dash }, true, 1.4, 'fromHub');
        else if (tone) link(hub, inP(cid), st, false, 1, 'fromHub', tone === 'pale');
        else if (f.parents.some(p => onPath(p, cid))) link(hub, inP(cid), PATH, true, 1.4, 'fromHub');
        else link(hub, inP(cid), st, active(cid) || parentActive || f.parents.some(p => line(p, cid)), 1, 'fromHub', faint(cid));
        // a story about this very link: a dot on the line, just before the child
        if (f.parents.some(p => TALES.byLink.has(`${p}>${cid}`))) {
          const to = inP(cid);
          linkMark(cid, mode === 'tree' ? { x: to.x - Math.min(18 * to.k, (to.x - hub.x) / 2), y: to.y } : { x: (hub.x + to.x) / 2, y: (hub.y + to.y) / 2 }, to.k, tone === 'full', f.parents.map(p => `${p}>${cid}`).filter(link => TALES.byLink.has(link)));
        }
      }
      if (hk.length) stub(hub, towards(hk, hub, 80), k);
      if (hp.length) stub(hub, towards(hp, hub, -80), k);
      dots.append(sv('circle', { class: 'hub', cx: hub.x, cy: hub.y, r: 2.4 * k, opacity: parentActive || anyKidActive ? 0.95 : 0.5 }));
      // a story about the couple: the dot sits on their junction
      if (vp.length === 2 && coupleTale(f)) linkMark(vp[0], hub, k, story !== null && shade.couple(vp[0], vp[1]) === 'full', coupleLinks(f));
    }

    // nodes, least prominent first, so the focus ends up on top
    const nodes = sv('g');
    const ids = [...people.keys()].filter(visible).sort((a, b) => P.get(a).k - P.get(b).k);
    for (const id of ids) {
      if (mode === 'tree') { nodes.append(card(id, P.get(id), active(id), dimmed(id) && !active(id), halved(id) && !active(id))); continue; }
      const n = people.get(id), p = P.get(id);
      const isActive = active(id), dim = dimmed(id) && !isActive;
      const r = 7 * p.k;
      const op = clamp(0.3 + p.k * 0.62, 0, 1) * (dim ? 0.22 : halved(id) && !isActive ? 0.6 : 1);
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
          const sub = [G.lifespan(n), n.job].filter(Boolean).join(' · ');
          if (sub) g.append(sv('text', { class: 'n-sub n-halo', x: r + 9, y: 19 * p.k, 'font-size': (10.5 * p.k).toFixed(1), 'fill-opacity': (op * 0.9).toFixed(3) }, sub.length > 42 ? sub.slice(0, 41) + '…' : sub));
          g.append(sv('text', { class: 'n-conf n-halo', x: r + 9, y: -9 * p.k, 'font-size': (9.5 * p.k).toFixed(1), fill: confVar(c), 'fill-opacity': 0.85 }, pct(c)));
        }
      }
      const tales = TALES.main(id);
      if (tales && !dim) g.append(storyMark(-r - 7 * p.k, -r - 5 * p.k, clamp(p.k, 0.6, 1.1), tales, p.k > K_LABEL));
      nodes.append(g);
    }

    // the centuries' lines behind everything
    world.replaceChildren(yearMarks(w, hgt), cold, hot, dots, marks, nodes);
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
      add(t('Occupation'), p.job);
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
        // (the best citation may stand under the name or an event, with no source at the person as such)
        [nSrc ? (nSrc === 1 ? t('1 source') : t('%s sources', nSrc)) : quay >= 0 ? '' : t('no source'), quay >= 0 ? t('best QUAY %s', quay) : ''].filter(Boolean).join(' · ') + ' · ',
        t('Click: select · double-click: explore from here')),
    ];
  }

  // The popover waits until the pointer has rested on someone for a moment. Opening at once, it
  // flickered from person to person whenever the mouse crossed the map. `again` is called when
  // the moment is over, to show it then.
  const REST = 550; // ms
  let restOn = null, restSince = 0, restWake = 0;
  function rested(id, again) {
    if (id !== restOn) {
      restOn = id;
      restSince = performance.now();
      clearTimeout(restWake);
      if (id) restWake = setTimeout(again, REST + 10);
    }
    return Boolean(id) && performance.now() - restSince >= REST;
  }

  function placePopover(P, w, hgt) {
    const on = hover && P.has(hover) && P.get(hover).k >= K_SHOW && !dragging ? hover : null;
    if (!rested(on, scheduleRender)) { pop.hidden = true; popFor = null; if (on) prefetch(on); return; }
    if (popFor !== hover) { pop.replaceChildren(...buildPopover(hover).filter(Boolean)); popFor = hover; prefetch(hover); }
    pop.hidden = false;
    const p = P.get(hover);
    const pw = pop.offsetWidth, ph = pop.offsetHeight, gap = 22 * Math.max(p.k, 0.8);
    const left = p.x < w / 2 ? p.x + gap : p.x - gap - pw;
    pop.style.left = clamp(left, 8, Math.max(8, w - pw - 8)) + 'px';
    pop.style.top = clamp(p.y - 28, 8, Math.max(8, hgt - ph - 8)) + 'px';
  }

  // The journey through time says whom the pointer rests on (nobody: null): the same words about
  // them as on the map, beside their card (`box`, in the window).
  let pointBox = null;
  function pointAt(id, box) {
    hover = id;
    pointBox = box;
    // (shown once the pointer has rested there, beside the card as it stands then)
    if (!rested(id, () => { if (mode === 'time' && hover === id) pointAt(id, pointBox); })) { pop.hidden = true; popFor = null; if (id) prefetch(id); return; }
    if (popFor !== id) { pop.replaceChildren(...buildPopover(id).filter(Boolean)); popFor = id; prefetch(id); }
    pop.hidden = false;
    const room = stage.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
    const onLeft = (box.left + box.right) / 2 < room.left + room.width / 2;
    const left = onLeft ? box.right - room.left + 12 : box.left - room.left - 12 - pw;
    pop.style.left = clamp(left, 8, Math.max(8, room.width - pw - 8)) + 'px';
    pop.style.top = clamp(box.top - room.top, 8, Math.max(8, room.height - ph - 8)) + 'px';
  }

  /* ---------- camera ---------- */

  let anim = 0;
  let flying = null; // whom the camera is flying to
  // The map's own motion always runs, also when the system asks for reduced motion: where the
  // camera travels to and how people move to their places is what the map says, not decoration.
  // Without it a click cut to another place of the map and nobody could follow. (What is
  // decoration, the sheet sliding in, the columns folding away, follows the system: lupe.css.)

  // Move the camera smoothly onto a person. The physics may still be moving
  // them (a new anchor, the siblings switch), so the camera aims at where
  // they are in each frame, not where they were when it started.
  // (`travel`: a way across the map starts gently and arrives gently, so the eye can follow it;
  // a short settling only arrives gently)
  function animate(id, dur, travel = true) {
    cancelAnimationFrame(anim);
    flying = id;
    pin(id);
    const camFrom = { ...cam };
    const t0 = performance.now();
    const tick = now => {
      const k = clamp((now - t0) / dur, 0, 1);
      const e = !travel ? 1 - Math.pow(1 - k, 3) : k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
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
  // who is nearest to the middle of the view, and how far (in the world's units)
  function nearest() {
    let id = null, d = Infinity;
    for (const [other, p] of cur) {
      const far = Math.hypot(p.x - cam.x, p.y - cam.y);
      if (far < d) { id = other; d = far; }
    }
    return { id, d };
  }
  function pickCentre() {
    if (flying) return; // the camera is on its way to someone: they hold still
    const { id: best, d: bestD } = nearest();
    const now = sim.fixed && cur.get(sim.fixed);
    const nowD = now ? Math.hypot(now.x - cam.x, now.y - cam.y) : Infinity;
    if (!best || best === sim.fixed || bestD > nowD * 0.8) return;
    pin(best);
    underGlass(best);
  }

  // The lens chooses: whoever comes under the glass while the map is moved is the person the
  // card shows, without a click. The card follows once the hand rests, because a drag across
  // the family passes many people.
  let glassTimer = 0;
  function underGlass(id) {
    if (mode !== 'lens' || id === focus) return;
    focus = id;
    markCurrentRow(false);
    clearTimeout(glassTimer);
    glassTimer = setTimeout(() => { if (focus === id) renderPerson(); }, 140);
  }
  // Letting go of the map settles the glass on whoever it has chosen, however far they are: the
  // glass always rests on someone. (It used to settle only on someone inside its ring; outside
  // it, the card showed a person while the glass stood over nothing.) A longer way takes a
  // little longer and starts gently.
  function settle() {
    if (mode !== 'lens' || flying) return;
    const id = cur.has(sim.fixed) ? sim.fixed : nearest().id;
    if (!id) return;
    const p = cur.get(id), d = Math.hypot(p.x - cam.x, p.y - cam.y);
    if (d < 1) return;
    underGlass(id);
    animate(id, clamp(200 + d * 0.8, 240, 520), d > 220);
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
  // One step of everybody towards where they belong; returns how much moved.
  function step() {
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
    return motion;
  }
  function frame() {
    // (it runs until everyone has come to rest, whatever the system says about motion: stopping
    // after one step left people on the way to their places, to jump on at the next touch of the map)
    const moving = step() > 0.5;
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
    clearTimeout(glassTimer);
    renderPerson();
    markCurrentRow(true);
    animate(id, 560);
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
  function rebuild(fly = true) {
    ({ net, around: AROUND } = onMap());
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
    if (fly) animate(focus, 900);
  }

  /* ---------- a story on the map ---------- */

  // Fly the camera to a place and a zoom (tree) or a width of the lens, without holding on to anyone.
  function flyTo(to, dur) {
    cancelAnimationFrame(anim);
    flying = '*'; // nobody's id: the pull stays where it is while the camera moves
    const from = { x: cam.x, y: cam.y, zoom, spread };
    const t0 = performance.now();
    const tick = now => {
      const k = clamp((now - t0) / dur, 0, 1);
      const e = 1 - Math.pow(1 - k, 3);
      cam.x = from.x + (to.x - from.x) * e;
      cam.y = from.y + (to.y - from.y) * e;
      if (to.zoom != null) zoom = from.zoom + (to.zoom - from.zoom) * e;
      if (to.spread != null) spread = from.spread + (to.spread - from.spread) * e;
      kick();
      scheduleRender();
      if (k < 1) anim = requestAnimationFrame(tick);
      else flying = null;
    };
    anim = requestAnimationFrame(tick);
  }

  // The camera takes in everyone the story is about, from where they will come to rest.
  function frameStory() {
    const w = svg.clientWidth, hgt = svg.clientHeight;
    const points = shade.people.filter(id => target.has(id) && (mode !== 'tree' || A.gen.has(id))).map(id => target.get(id));
    if (!points.length || !w || !hgt) return;
    if (mode === 'tree') {
      // the story's box lies over the map's left, beside the sheet when that is open: the people go into the room beside them
      const under = sheetEl.hidden ? 0 : Math.max(0, sheetEl.getBoundingClientRect().right - stage.getBoundingClientRect().left);
      const taken = Math.min(w * 0.6, under + (storyBox.offsetWidth ? storyBox.offsetWidth + 20 : 0));
      const to = G.frame(points, w - taken, hgt, { cardW: CARD_W, cardH: CARD_H * 3, min: ZOOM_MIN, max: 0.95, fill: 0.7, xs: XS });
      flyTo({ ...to, x: XS.inv(XS.x(to.x) - taken / 2 / to.zoom) }, 900);
    } else {
      const at = { x: mean(points.map(p => p.x)), y: mean(points.map(p => p.y)) };
      const far = Math.max(...points.map(p => Math.hypot(p.x - at.x, p.y - at.y)));
      flyTo({ ...at, spread: clamp(far / (lensR * 0.6), 1, SPREAD_MAX) }, 900);
    }
  }

  const storyBox = $('lupe-story'), storyPick = $('lupe-story-pick');
  const storyUrl = s => (RAW.urls.story || '').replace('__KEY__', encodeURIComponent(s.schluessel));
  const years = s => (s.zeit ? (s.zeit.von_jahr === s.zeit.bis_jahr ? String(s.zeit.von_jahr) : `${s.zeit.von_jahr}–${s.zeit.bis_jahr}`) : '');
  const byTime = (a, b) => (a.zeit?.von_jahr ?? Infinity) - (b.zeit?.von_jahr ?? Infinity) || a.titel.localeCompare(b.titel, LANG);

  // A story's places as a small map in `box` (hidden when it has none, or without Leaflet); returns
  // the map, for whoever drew it to take away again. Leaflet as webtrees sets it up.
  const placesOf = s => (s.orte || []).filter(o => o.lat != null && o.lon != null);
  function placeMap(box, places) {
    const L = window.L;
    box.hidden = !places.length || !RAW.leaflet || !L || !window.webtrees?.buildLeafletJsMap;
    if (box.hidden) return null;
    const canvas = h('div', { class: 'lupe-story-map-canvas' });
    box.replaceChildren(canvas);
    const bounds = L.latLngBounds(places.map(p => [p.lat, p.lon]));
    const fitMap = () => map.fitBounds(bounds, { padding: [24, 24], maxZoom: 9 });
    const map = window.webtrees.buildLeafletJsMap(canvas, RAW.leaflet, e => { e.preventDefault(); fitMap(); });
    map.scrollWheelZoom.disable();
    for (const p of places) {
      const label = p.jahr ? `${p.name} ${p.jahr}` : p.name;
      L.marker([p.lat, p.lon], { icon: L.divIcon({ className: 'lupe-pin-icon', iconSize: [0, 0], html: h('span', { class: 'lupe-pin' }) }), title: label, alt: label })
        // (as an element: Leaflet would read a text as HTML, and a place's name comes from the stories' data)
        .addTo(map).bindTooltip(h('span', {}, label));
    }
    fitMap();
    return map;
  }
  // the map in the story's own box on the tree
  let storyMap = null;
  function drawStoryMap(box, places) {
    if (storyMap) { storyMap.remove(); storyMap = null; }
    storyMap = placeMap(box, places);
  }

  function renderStory() {
    if (storyPick) storyPick.value = story ? story.schluessel : '';
    rootEl.classList.toggle('lupe-has-story', story !== null);
    storyBox.hidden = story === null;
    const more = $('lupe-story-more');
    const next = G.storyRelated(STORIES, story, 3);
    more.hidden = !next.length;
    // read on: the related stories, each taking this one's place on the map
    fill(more, next.length ? h('span', { class: 'lupe-story-kicker', id: 'lupe-story-more-title' }, t('Read on')) : null,
      next.length ? h('ul', { 'aria-labelledby': 'lupe-story-more-title' }, ...next.map(s => h('li', {},
        h('button', { type: 'button', onclick: () => showStory(s.schluessel) }, s.titel)))) : null);
    if (!story) { drawStoryMap($('lupe-story-map'), []); return; }
    fill($('lupe-story-head'),
      h('span', { class: 'lupe-story-kicker' }, [t('Story'), years(story)].filter(Boolean).join(' · ')),
      // (its title opens it beside the tree again; as a link it still opens the story's page in a new tab)
      h('a', { class: 'lupe-story-title', href: storyUrl(story), onclick: inPlace(() => openStory(story.schluessel)) }, story.titel),
      story.untertitel ? h('span', { class: 'lupe-story-sub' }, story.untertitel) : null);
    drawStoryMap($('lupe-story-map'), placesOf(story));
  }

  // Show a story on the map (by its key), or none ('' or an unknown key). The anchor stays; with
  // the surroundings off, the story's people and the way to them join the map for as long as it is shown.
  function showStory(key) {
    const next = STORIES.find(s => s.schluessel === key) || null;
    if (next === story) return;
    story = next;
    shade = next ? G.storyShade(next) : null;
    // the sheet that reads a story reads the one on the map
    if (sheet && sheet.kind === 'story') sheet = next ? { kind: 'story', key: next.schluessel } : null;
    writeUrl();
    renderStory();
    renderSheet();
    // without the surroundings, who is on the map depends on the story
    if (!surround) rebuild(next === null); else { renderPerson(); scheduleRender(); }
    if (story) frameStory();
  }

  if (storyPick) {
    fill(storyPick, h('option', { value: '' }, t('No story on the map')),
      ...[...STORIES].sort(byTime).map(s => h('option', { value: s.schluessel }, [s.titel, years(s)].filter(Boolean).join(' · '))));
    // (a story picked from the list opens as any story does: beside the tree, with its people standing out on it)
    storyPick.addEventListener('change', () => (storyPick.value ? openStory(storyPick.value) : showStory('')));
  }
  $('lupe-story-close').addEventListener('click', () => showStory(''));
  // what happens in the story's box (its map, its link) is not meant for the tree underneath
  for (const type of ['pointerdown', 'pointermove', 'click', 'dblclick', 'wheel']) storyBox.addEventListener(type, e => e.stopPropagation());

  // The stories of a person for the panel: those they are in, and those about a link of theirs.
  function storiesOf(id) {
    const found = new Map();
    for (const e of TALES.byPerson.get(id) || []) found.set(e.story.schluessel, { story: e.story, rolle: e.rolle });
    for (const [link, list] of TALES.byLink) {
      if (!link.split(/[>=]/).includes(id)) continue;
      for (const s of list) if (!found.has(s.schluessel)) found.set(s.schluessel, { story: s, rolle: '' });
    }
    return [...found.values()].sort((a, b) => byTime(a.story, b.story));
  }
  const ROLE = { haupt: t('At the centre'), neben: t('Also there'), genannt: t('Mentioned'), '': '' };
  // A story as a line to pick: a click opens it in the sheet and shows it on the map.
  function storyRow(s, rolle) {
    const where = [(s.orte || [])[0]?.name, years(s)].filter(Boolean).join(' · ');
    return h('button', { type: 'button', class: 'tale' + (s === story ? ' is-shown' : ''), 'aria-haspopup': 'dialog', 'aria-current': s === story ? 'true' : null, onclick: e => openStory(s.schluessel, e.currentTarget) },
      h('span', { class: 'tale-title' }, s.titel),
      h('span', { class: 'tale-sub' }, [where, ROLE[rolle || '']].filter(Boolean).join(' · ')));
  }
  const storyRows = id => storiesOf(id).map(({ story: s, rolle }) => storyRow(s, rolle));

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

  /* ---------- the person card (left) and the sheet beside it ---------- */

  // The card says who someone is in a few lines, so that a family can be walked through person
  // by person: the name and the years, how they are related, how sure that is, a life in one
  // line per event, the family, the stories. Nothing in it is long. What stands behind a person
  // (the evidence, the notes, the pictures, what an event says, a story) opens in the sheet
  // beside the card; the sheet stays open and follows while one walks on.

  // the pictures and documents known so far: they come with a person's details
  const MEDIA = {};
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
  const icon = d => sv('svg', { class: 'ico', viewBox: '0 0 20 20', 'aria-hidden': 'true' }, sv('path', { d }));
  const CHEVRON = 'M8 5l5 5-5 5', CROSS = 'M5 5l10 10M15 5L5 15';

  // a video of YouTube or Vimeo among the thumbnails: the theme's sign for one; a click plays it (the theme's lightbox.js)
  const videoThumb = (f, cls) => h('button', { type: 'button', class: cls, title: f.title, 'data-video': f.video, 'data-video-title': f.title },
    h('i', { class: 'fb-play', 'aria-hidden': 'true' }), h('span', {}, f.title));

  // thumbnails for images (they open in the site's viewer, the theme's lightbox.js), plain links for documents
  function mediaStrip(xrefs) {
    const out = [];
    for (const x of [...new Set(xrefs)]) {
      const m = MEDIA[x];
      if (!m) continue;
      for (const f of m.files) {
        out.push(f.video ? videoThumb(f, 'thumb') : f.image && f.thumb
          ? h('button', { type: 'button', class: 'thumb', title: f.title, 'data-lightbox': f.full, 'data-lightbox-original': f.original, 'data-lightbox-title': f.title },
            h('img', { src: f.thumb, alt: f.title, loading: 'lazy' }), h('span', {}, f.title))
          : h('a', { class: 'doc', href: f.full || m.url, target: '_blank', rel: 'noopener' }, h('b', {}, f.type || t('Document')), h('span', {}, f.title)));
      }
    }
    return out.length ? h('div', { class: 'media-strip', 'data-lightbox-group': true }, ...out) : null;
  }

  // The research's own words for the page (G.richText): the people it names become links to walk
  // on with, paths into the research folder and bare references to sources go.
  const richParts = text => G.richText(text, id => people.get(id)?.label || '');
  // (links, not buttons: a button does not break with the line it stands in)
  const personUrl = id => (RAW.urls.anchor || '').replace('__XREF__', encodeURIComponent(id));
  const personLink = (id, ...kids) => h('a', { class: 'lupe-ref', href: personUrl(id), onclick: inPlace(() => focusOn(id)) }, ...kids);
  const richNodes = parts => parts.map(part => (part.person ? personLink(part.person, part.text) : part.text));
  const prose = text => String(text).split(/\n+/).filter(Boolean).map(line => h('p', {}, ...richNodes(richParts(line).parts)));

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
    // (a span of years stands where it begins)
    let last = -Infinity;
    items.forEach((it, i) => { const year = it.ev.from ?? it.ev.year; if (year != null) last = year; it.key = year ?? last; it.i = i; });
    return items.sort((a, b) => a.key - b.key || a.i - b.i);
  }
  const hasMore = ev => (ev.notes || []).length > 0 || ev.sources.length > 0 || (ev.media || []).length > 0;
  // what someone was stands under the name; the stations of a career, each with its date, are lines of the life
  const inLife = ({ ev }) => !(ev.tag === 'OCCU' && !ev.date && !ev.place && !hasMore(ev));

  // One line of a life: the year, what happened, where. A line with something behind it (a note,
  // a source, a picture) opens the sheet; its dot says how well it is sourced.
  function lifeRow(it) {
    const { ev, who } = it, year = ev.from ?? ev.year;
    // a date that says more than its year ("about", "from … to …") keeps its own words
    const where = [ev.vague ? ev.date : '', shortPlace(ev.place)].filter(Boolean).join(' · ');
    const cells = [
      h('span', { class: 'life-year' }, year != null ? String(year) : ''),
      // (a station of a career says what it is by its own words: "Beruf" before each would say nothing)
      h('span', { class: 'life-what' },
        ...(ev.tag === 'OCCU' && ev.value ? [h('strong', {}, ev.value)] : [h('strong', {}, ev.label), who ? ' ' + who : null, ev.value ? ' ' + ev.value : null]),
        where ? h('span', { class: 'life-where' }, where) : null),
    ];
    if (!hasMore(ev)) return h('li', { class: 'life-row' }, ...cells);
    const q = Math.max(bestOf(ev.notes || []), bestOf(ev.sources));
    return h('li', {}, h('button', { type: 'button', class: 'life-row life-open', 'aria-haspopup': 'dialog', onclick: e => openSheet({ kind: 'event', ev, who }, e.currentTarget) },
      ...cells,
      h('span', { class: 'life-dot q-' + quayCls(q), title: q >= 0 && QUAY[q] ? QUAY[q].label : t('Without a source') }),
      icon(CHEVRON)));
  }
  // how many lines of a life the card shows before it asks
  // A long life is folded in the middle: its beginning, the link that shows all of it, and its
  // end (how a life ended belongs to who someone was). A life only a little longer is shown whole.
  const LIFE_LINES = 4, LIFE_END = 2;
  let lifeAll = false;

  function relGroup(title, ids, edgeOf) {
    if (!ids.length) return null;
    return h('div', { class: 'rel-group' }, h('h4', {}, title),
      ...ids.map(o => {
        const other = people.get(o), st = edgeOf(o);
        return h('button', { type: 'button', class: 'rel', onclick: () => focusOn(o) },
          h('span', { class: 'rel-dot', style: `background:${st.color}` }),
          h('span', { class: 'rel-name' }, other.label),
          h('span', { class: 'rel-yrs' }, G.lifespan(other)),
          st.label ? h('span', { class: 'rel-status', style: `color:${st.color}` }, st.label) : null);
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

  // What stands where the notes and events will be, while they are fetched or when that failed.
  function detailsState(id) {
    return failed.has(id)
      ? h('p', { class: 'pd-more', role: 'alert' }, t('The notes and events could not be loaded.'), ' ',
        h('button', { type: 'button', class: 'lupe-link', onclick: () => { failed.delete(id); renderPerson(true); } }, t('Try again')))
      : h('p', { class: 'pd-more is-loading', role: 'status' }, t('Loading notes and events …'));
  }

  // What lies behind a person, counted: the three ways into the sheet.
  function behind(id) {
    const p = people.get(id);
    if (p.private || !G.detailed(p)) return { sources: [], chains: [], notes: [], pictures: [] };
    const pictures = [...(p.media || [])];
    for (const { ev } of timeline(id)) pictures.push(...(ev.media || []));
    return {
      sources: G.evidence(p, model.families),
      chains: (p.chains || []).map(G.chainOf),
      notes: p.notes || [],
      pictures: [...new Set(pictures)].filter(x => MEDIA[x]),
    };
  }
  const TABS = [
    { key: 'evidence', label: t('Proof'), count: b => b.sources.length + b.chains.length },
    { key: 'notes', label: t('Notes'), count: b => b.notes.length },
    { key: 'pictures', label: t('Pictures'), count: b => b.pictures.length },
  ];

  // The card for whoever is chosen. For the same person again (`stay`: their details arrived, the
  // anchor changed around them) it is drawn in place. For another person the card changes hands
  // calmly: what it showed fades, and it waits a moment for the new person's details so that it
  // is drawn once and not twice (first without their life, then with it), then comes in. Without
  // this the card flashed and jumped at every step through the family.
  const FADE = 110, WAIT = 350; // ms: how long the old card takes to go, and how long the new one waits for its details at most
  let cardOf = null;   // whose card is drawn
  let changing = null; // who the card is changing to
  let changeTimer = 0;
  function renderPerson(stay = false) {
    if (stay || focus === cardOf || cardOf === null) {
      // (the card that is changing to this person draws them when it is their turn)
      if (changing !== focus) drawPerson(stay || focus === cardOf);
      return;
    }
    const id = focus, since = performance.now();
    changing = id;
    clearTimeout(changeTimer);
    for (const el of [personEl, sheetEl]) el.classList.add('is-changing');
    if (needsDetails(id) && !failed.has(id)) fetchDetails(id);
    // (their picture is there when the card comes in)
    if (people.get(id).pic) new Image().src = people.get(id).pic;
    const turn = () => {
      if (focus !== id) return; // someone else was chosen meanwhile: their change is under way
      const waited = performance.now() - since;
      if (waited < FADE || (needsDetails(id) && !failed.has(id) && waited < WAIT)) { changeTimer = setTimeout(turn, 30); return; }
      changing = null;
      drawPerson(false);
      // (the new card is in the page, still unseen: now it comes in)
      requestAnimationFrame(() => requestAnimationFrame(() => { if (changing === null) for (const el of [personEl, sheetEl]) el.classList.remove('is-changing'); }));
    };
    changeTimer = setTimeout(turn, FADE);
  }
  let drawnWaiting = false;
  function drawPerson(stay) {
    const p = people.get(focus), c = conf(focus), isAnchor = focus === anchor, rel = relatives(focus);
    const waiting = needsDetails(focus);
    const nothing = { color: 'var(--lupe-edge)', label: '' };
    const parentSt = statusOf(p.status);
    // a link nobody has judged is the usual case and says nothing; one that was judged says how
    const said = (status, st) => ({ color: st.color, label: status ? st.label : '' });
    if (!stay) lifeAll = false;

    const family = section(t('Family'),
      relGroup(t('Parents'), rel.parents, () => said(p.status, parentSt)),
      relGroup(t('Partners'), rel.partners, () => nothing),
      relGroup(t('Children'), rel.kids, o => said(people.get(o).status, statusOf(people.get(o).status))));

    const events = p.private ? [] : timeline(focus).filter(inLife);
    const folded = !lifeAll && events.length > LIFE_LINES + LIFE_END;
    const life = events.length ? section(t('Life'),
      h('ol', { class: 'life' }, ...(folded ? [
        ...events.slice(0, LIFE_LINES).map(lifeRow),
        h('li', { class: 'life-fold' }, h('button', { type: 'button', class: 'lupe-link', onclick: () => { lifeAll = true; renderPerson(true); } }, t('Show all %s events', events.length))),
        ...events.slice(-LIFE_END).map(lifeRow),
      ] : events.map(lifeRow)))) : null;
    if (life) life.classList.add('pd-life');

    const b = behind(focus);
    const ways = TABS.filter(tab => tab.count(b) > 0).map(tab =>
      h('button', { type: 'button', class: 'pd-way-in', 'aria-haspopup': 'dialog', onclick: e => openSheet({ kind: 'person', tab: tab.key }, e.currentTarget) },
        h('span', {}, tab.label), h('span', { class: 'pd-count' }, String(tab.count(b)))));

    const tales = section(t('Stories'), ...storyRows(focus));
    if (tales) tales.id = 'pd-stories';

    fill(personEl,
      // who this is stays in sight while the card is scrolled (it is the card's own child: what sticks, sticks within its parent)
      h('header', { class: 'pd-head' },
        // (their picture opens large once their details are there: the theme's lightbox.js; it is a picture on its own, not one of a row)
        h('div', { class: 'pd-who', 'data-lightbox-group': true },
          !p.pic ? null : !p.portrait ? h('img', { class: 'pd-pic', src: p.pic, alt: '' })
            : h('button', { type: 'button', class: 'pd-pic-open', title: p.portrait.title, 'data-lightbox': p.portrait.full, 'data-lightbox-original': p.portrait.original, 'data-lightbox-title': p.portrait.title },
              h('img', { class: 'pd-pic', src: p.pic, alt: p.portrait.title })),
          h('div', {},
            h('h2', {}, p.label),
            p.aka && p.aka.length ? h('p', { class: 'aka' }, t('also: %s', p.aka.join(' · '))) : null,
            h('p', { class: 'sub' }, [G.lifespan(p), p.job].filter(Boolean).join(' · ')))),
        relationEl(focus)),
      h('div', { class: 'pd-sure' },
        ...meter(c),
        ways.length ? h('div', { class: 'pd-ways' }, ...ways) : null,
        // (two quiet links in one line: a filled button here drew the eye at every person)
        h('div', { class: 'pd-links' },
          isAnchor ? null : h('button', { type: 'button', class: 'pd-link', onclick: () => setAnchor(focus) }, t('Explore from here')),
          p.url ? h('a', { class: 'pd-link', href: p.url }, t('View details')) : null)),
      pendingEl(focus),
      p.private ? h('p', { class: 'pd-private' }, t('Protected: a living person. Only the name and the relationship are shown.')) : null,
      life, family, tales, waiting ? detailsState(focus) : null);
    if (!stay) personEl.scrollTop = 0;
    // details that took longer than the card waited: what they add comes in softly, the rest stays as it is
    personEl.classList.toggle('pd-arrived', stay && drawnWaiting && !waiting && cardOf === focus);
    drawnWaiting = waiting;
    cardOf = focus;
    if (waiting && !failed.has(focus)) fetchDetails(focus);
    followSheet(stay);
  }

  // (the head that stays in sight gets a line under it once something has scrolled beneath)
  personEl.addEventListener('scroll', () => personEl.classList.toggle('is-scrolled', personEl.scrollTop > 2), { passive: true });

  // Open the card at the person's stories (a click on a story marker).
  function openStories() {
    if (narrow()) setPane('person');
    else if (rootEl.classList.contains('lupe-hide-person')) $('lupe-toggle-person').click();
    // only the card scrolls, never the page
    const at = $('pd-stories');
    if (at) personEl.scrollTop = at.offsetTop - personEl.offsetTop - 12;
  }

  /* ---------- the sheet: what stands behind a person, an event ---------- */

  const sheetEl = $('lupe-sheet');
  let sheet = null;        // what the sheet shows: {kind: 'person', tab} for the person in the card, {kind: 'event', ev, who, of}, {kind: 'story', key}, {kind: 'stories', keys, of}
  let sheetOpener = null;  // what opened it gets the focus back

  function openSheet(next, opener) {
    sheet = next.kind === 'event' ? { ...next, of: focus } : next;
    if (opener) sheetOpener = opener;
    renderSheet();
    sheetEl.focus({ preventScroll: true });
  }
  // (`back`: the focus returns to what opened the sheet, as after Esc; a click elsewhere has put it where it belongs)
  function closeSheet(back = true) {
    if (!sheet) return false;
    sheet = null;
    renderSheet();
    if (back && sheetOpener && sheetOpener.isConnected) sheetOpener.focus({ preventScroll: true });
    sheetOpener = null;
    return true;
  }
  // A click anywhere else puts the sheet away, as a popover goes. Not a click that opens or
  // changes the sheet itself (a way in on the card, a line of a life, a story), not the end of
  // a drag across the map, and not a click in the picture viewer that lies over everything.
  // (Before anything else hears the click: the way through time keeps its clicks to itself.)
  const viewing = () => document.documentElement.classList.contains('fb-lb-open');
  document.addEventListener('click', e => {
    if (!sheet || suppressClick || viewing() || sheetEl.contains(e.target)) return;
    if (e.target.closest && e.target.closest('[aria-haspopup="dialog"], [data-stories], .zt-story')) return;
    closeSheet(false);
  }, true);
  // The card shows someone else, or the same person with their details: the sheet about a person
  // goes with the card, the sheet about an event belongs to the person it was opened for.
  function followSheet(same) {
    if (!sheet) return;
    if (sheet.kind === 'event' && (!same || sheet.of !== focus)) { sheet = null; sheetOpener = null; }
    // (a story is read on while the card walks from one of its people to the next)
    if (!sheet || sheet.kind === 'person') renderSheet();
  }

  const quayNote = q => (q >= 0 && QUAY[q] ? QUAY[q].label : t('not rated'));

  // One source with where it is cited and the facsimiles that lie at it.
  function sourceEl(source, quay, uses) {
    // (a citation at the person as such, without a page, has nothing more to say)
    const said = uses.map(u => [u.at, u.page].filter(Boolean).join(' · ')).filter(Boolean);
    return h('li', { class: 'src' },
      h('div', { class: 'src-head' }, h('span', { class: 'src-title' }, model.sources[source] || source), quayPill(quay)),
      said.length ? h('ul', { class: 'src-uses' }, ...said.map(text => h('li', {}, text))) : null,
      mediaStrip((model.sourceMedia || {})[source] || []));
  }

  const CHAIN = {
    proven: { cls: 'good', label: t('sourced') },
    indication: { cls: 'mid', label: t('indication') },
    refuted: { cls: 'bad', label: t('disproven') },
    open: { cls: 'muted', label: t('open') },
    '': { cls: 'muted', label: '' },
  };
  // A chain of evidence, closed: its claim and how it stands. Open: its links, what connects
  // them and what was ruled out, each link with the facsimiles of the sources it names.
  function chainEl(chain) {
    const st = CHAIN[chain.status.kind], word = [st.label, chain.status.more].filter(Boolean).join(' ');
    const item = text => {
      const r = richParts(text);
      const lines = String(text).split(/\n+/).filter(Boolean);
      return [...lines.map(line => h('p', {}, ...richNodes(richParts(line).parts))), mediaStrip(r.sources.flatMap(x => (model.sourceMedia || {})[x] || []))];
    };
    return h('details', { class: 'chain' },
      h('summary', {},
        h('span', { class: 'chain-claim' }, ...richNodes(richParts(chain.claim).parts.map(part => ({ text: part.text })))),
        h('span', { class: 'chain-meta' }, word ? h('span', { class: 'tag c-' + st.cls }, word) : null, h('span', { class: 'chain-key' }, chain.key))),
      ...chain.sections.map(sec => h('div', { class: 'chain-sec' },
        sec.label ? h('h5', {}, sec.label) : null,
        sec.items.length > 1
          ? h('ol', {}, ...sec.items.map(text => h('li', {}, ...item(text))))
          : h('div', {}, ...sec.items.flatMap(item)))),
      chain.asOf ? h('p', { class: 'chain-asof' }, t('As of %s', chain.asOf)) : null);
  }

  function evidencePanel(id, b) {
    const p = people.get(id), c = conf(id), parents = relatives(id).parents;
    const best = G.bestQuay(p);
    return [
      h('div', { class: 'sheet-sure' },
        ...meter(c),
        parents.length ? h('p', {}, t('The link to the parents: %s', statusOf(p.status).label) + (p.linkQuay >= 0 ? ' · ' + quayNote(p.linkQuay) : '')) : null,
        h('p', {}, best >= 0 ? t('The best source in the record: %s', quayNote(best)) : t('Nothing in the record names a source.'))),
      b.chains.length ? h('section', { class: 'sheet-sec' }, h('h4', {}, t('Chains of evidence')), ...b.chains.map(chainEl)) : null,
      b.sources.length ? h('section', { class: 'sheet-sec' }, h('h4', {}, t('Sources')),
        h('ul', { class: 'srcs' }, ...b.sources.map(s => sourceEl(s.source, s.quay, s.uses)))) : null,
    ];
  }

  function notesPanel(b) {
    return b.notes.map(text => {
      const { head, body } = G.noteHead(text);
      return h('article', { class: 'sheet-note' }, head ? h('h4', {}, head) : null, ...prose(body));
    });
  }

  function personSheet(tab) {
    const p = people.get(focus), b = behind(focus);
    const tabs = TABS.filter(x => x.count(b) > 0);
    const now = tabs.find(x => x.key === tab) || tabs[0];
    const pick = (key, to) => { sheet = { kind: 'person', tab: key }; renderSheet(); if (to) $('sheet-tab-' + key)?.focus(); };
    const onKey = e => {
      const i = tabs.indexOf(now), next = { ArrowRight: tabs[(i + 1) % tabs.length], ArrowLeft: tabs[(i - 1 + tabs.length) % tabs.length], Home: tabs[0], End: tabs[tabs.length - 1] }[e.key];
      if (next) { e.preventDefault(); e.stopPropagation(); pick(next.key, true); }
    };
    const body = needsDetails(focus) ? [detailsState(focus)]
      : !now ? [h('p', { class: 'sheet-empty' }, p.private ? t('Protected: only the name and the relationship are shown.') : t('Nothing more is on record about this person.'))]
        : now.key === 'evidence' ? evidencePanel(focus, b)
          : now.key === 'notes' ? notesPanel(b)
            : [mediaStrip(b.pictures)];
    return {
      kicker: [G.lifespan(p), lineageText(focus)].filter(Boolean).join(' · '),
      title: p.label,
      tabs: tabs.length > 1 ? h('div', { class: 'sheet-tabs', role: 'tablist', 'aria-label': t('What stands behind this person'), onkeydown: onKey },
        ...tabs.map(x => h('button', { type: 'button', role: 'tab', id: 'sheet-tab-' + x.key, 'aria-selected': String(x === now), 'aria-controls': 'lupe-sheet-body', tabindex: x === now ? '0' : '-1', onclick: () => pick(x.key, false) },
          x.label, h('span', { class: 'pd-count' }, String(x.count(b)))))) : null,
      labelledBy: now && tabs.length > 1 ? 'sheet-tab-' + now.key : 'lupe-sheet-title',
      body,
    };
  }

  function eventSheet({ ev, who, of }) {
    const p = people.get(of);
    return {
      kicker: p.label,
      title: [ev.label, who].filter(Boolean).join(' '),
      tabs: null,
      labelledBy: 'lupe-sheet-title',
      body: [
        h('p', { class: 'sheet-when' }, [ev.date, ev.place].filter(Boolean).join(' · ')),
        ev.value ? h('p', { class: 'sheet-value' }, ev.value) : null,
        ...(ev.notes || []).map(n => h('article', { class: 'sheet-note' }, ...prose(n.text), n.quay >= 0 ? quayPill(n.quay) : null)),
        mediaStrip(ev.media || []),
        ev.sources.length ? h('section', { class: 'sheet-sec' }, h('h4', {}, t('Sources')),
          h('ul', { class: 'srcs' }, ...ev.sources.map(s => sourceEl(s.source, s.quay, s.page ? [{ at: '', page: s.page }] : [])))) : null,
      ],
    };
  }

  /* ---------- a story in the sheet: read it where it hangs in the tree ---------- */

  // A story's text comes when someone opens it, as plain values (the Geschichten module's
  // StoryHtml::tree()): this page builds its elements itself and takes no HTML. Per story: the
  // text as it came, 'loading' or 'failed'.
  const TEXTS = new Map();
  function loadStory(key) {
    TEXTS.set(key, 'loading');
    window.StammbuchData.load(RAW.urls.storyText.replace('__KEY__', encodeURIComponent(key)))
      .then(text => TEXTS.set(key, text), () => TEXTS.set(key, 'failed'))
      .then(() => { if (sheet && sheet.kind === 'story' && sheet.key === key) renderSheet(); });
  }

  // The tags of prose, as the server lets them through; anything else is not built.
  const PROSE = new Set(['p', 'br', 'hr', 'h2', 'h3', 'h4', 'em', 'strong', 'i', 'b', 'u', 's', 'sub', 'sup', 'small', 'blockquote', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
    'a', 'img', 'figure', 'figcaption', 'div', 'span', 'code', 'pre', 'abbr', 'cite', 'q', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td']);
  const sameOrigin = url => { try { return new URL(url, location.href).origin === location.origin; } catch { return false; } };
  const picture = (src, text) => h('figure', { class: 'story-pic', 'data-lightbox-group': true },
    h('button', { type: 'button', title: text, 'data-lightbox': src, 'data-lightbox-original': src, 'data-lightbox-title': text }, h('img', { src, alt: text, loading: 'lazy' })),
    text ? h('figcaption', {}, text) : null);
  // One node of a story's text: a person it names walks on to them, another story opens here,
  // a picture enlarges, an address on the web opens beside the tree.
  function storyNode(node) {
    if (typeof node === 'string') return node;
    if (!node || !PROSE.has(node.tag)) return null;
    const kids = (node.kids || []).map(storyNode);
    if (node.tag === 'img') return node.src && sameOrigin(node.src) ? picture(node.src, node.alt || '') : null;
    if (node.tag !== 'a') return h(node.tag, { id: node.id, class: node.class, start: node.start, title: node.title }, ...kids);
    if (node.person) return people.has(node.person) ? personLink(node.person, ...kids) : h('span', {}, ...kids);
    if (node.story) return h('a', { class: 'lupe-ref', href: storyUrl({ schluessel: node.story }), 'aria-haspopup': 'dialog', onclick: inPlace(() => openStory(node.story)) }, ...kids);
    if (!node.href) return h('span', { id: node.id }, ...kids);
    if (node.href[0] === '#') return h('a', { href: node.href, id: node.id, class: node.class }, ...kids);
    return /^(https?:|mailto:)/i.test(node.href) || sameOrigin(node.href)
      ? h('a', { href: node.href, title: node.title, target: '_blank', rel: 'noopener' }, ...kids)
      : h('span', {}, ...kids);
  }

  // Open a story: on the map (its people stand out) and in the sheet (its text).
  function openStory(key, opener) {
    if (!STORIES.some(s => s.schluessel === key)) return;
    // (the sheet first: the map frames the story's people in the room it leaves)
    openSheet({ kind: 'story', key }, opener);
    // on the way through time a story is read where one stands; on the tree its people stand out as well
    if (mode !== 'time') showStory(key);
  }
  // The stories behind a marker on the map: those a person is at the centre of, or those about
  // a link (`links`, as the stories name them). One opens at once, several are offered.
  function openStoriesAt(id, links) {
    const list = links
      ? [...new Set(links.flatMap(link => TALES.byLink.get(link) || []))]
      : (TALES.byPerson.get(id) || []).filter(e => e.rolle === 'haupt').map(e => e.story);
    if (list.length === 1) openStory(list[0].schluessel);
    else if (list.length > 1) openSheet({ kind: 'stories', keys: list.sort(byTime).map(s => s.schluessel), of: id, links: Boolean(links) });
    else openStories();
  }

  function storiesSheet({ keys, of, links }) {
    const who = people.get(of);
    return {
      kicker: links ? t('Stories about this link') : who.label,
      title: t('Stories'),
      tabs: null,
      body: [h('div', { class: 'sheet-tales' }, ...keys.map(key => storyRow(STORIES.find(s => s.schluessel === key))))],
    };
  }

  function storySheet({ key }) {
    const s = STORIES.find(x => x.schluessel === key);
    if (!TEXTS.has(key)) loadStory(key);
    const text = TEXTS.get(key);
    const more = G.storyRelated(STORIES, s, 3);
    const body = text === 'loading' ? [h('p', { class: 'pd-more is-loading', role: 'status' }, t('Loading the story …'))]
      : text === 'failed' ? [h('p', { class: 'pd-more', role: 'alert' }, t('The story could not be loaded.'), ' ',
        h('button', { type: 'button', class: 'lupe-link', onclick: () => { TEXTS.delete(key); renderSheet(); } }, t('Try again')))]
        : [
          s.untertitel ? h('p', { class: 'story-sub' }, s.untertitel) : null,
          text.herkunft ? h('p', { class: 'story-origin' }, text.herkunft) : null,
          // where it happened (drawn once the sheet is in the page: renderSheet())
          placesOf(s).length ? h('div', { class: 'lupe-story-map sheet-map', id: 'lupe-sheet-map' }) : null,
          text.bild && sameOrigin(text.bild.src) ? picture(text.bild.src, text.bild.text || '') : null,
          h('div', { class: 'story-text', lang: text.sprache || null }, ...text.text.map(storyNode)),
          h('div', { class: 'story-foot' },
            h('a', { class: 'btn', href: storyUrl(s) }, t('Open the page of this story')),
            more.length ? h('div', { class: 'story-more' }, h('h4', { id: 'story-more-title' }, t('Read on')),
              h('div', { class: 'sheet-tales' }, ...more.map(x => storyRow(x)))) : null),
        ];
    return {
      kicker: [t('Story'), years(s), (s.orte || [])[0]?.name].filter(Boolean).join(' · '),
      title: s.titel,
      tabs: null,
      body,
    };
  }

  let sheetMap = null; // the map of the story the sheet reads
  function renderSheet() {
    if (sheetMap) { sheetMap.remove(); sheetMap = null; }
    rootEl.classList.toggle('lupe-has-sheet', sheet !== null);
    rootEl.classList.toggle('lupe-reads-story', sheet !== null && sheet.kind === 'story');
    sheetEl.hidden = sheet === null;
    if (!sheet) { sheetEl.replaceChildren(); return; }
    const at = sheetEl.querySelector('.sheet-body')?.scrollTop || 0, was = sheetEl.dataset.shows;
    const view = sheet.kind === 'event' ? eventSheet(sheet) : sheet.kind === 'story' ? storySheet(sheet) : sheet.kind === 'stories' ? storiesSheet(sheet) : personSheet(sheet.tab);
    const shows = sheet.kind === 'person' ? `${focus}/${sheet.tab}` : sheet.kind === 'story' ? `story/${sheet.key}/${typeof TEXTS.get(sheet.key)}` : sheet.kind;
    sheetEl.dataset.shows = shows;
    fill(sheetEl,
      h('header', { class: 'sheet-head' },
        h('div', {},
          view.kicker ? h('p', { class: 'sheet-kicker' }, view.kicker) : null,
          h('h3', { id: 'lupe-sheet-title' }, view.title)),
        h('button', { type: 'button', class: 'sheet-close', title: t('Close (Esc)'), onclick: closeSheet }, icon(CROSS), h('span', { class: 'visually-hidden' }, t('Close (Esc)')))),
      view.tabs,
      h('div', { class: 'sheet-body', id: 'lupe-sheet-body', role: view.tabs ? 'tabpanel' : null, 'aria-labelledby': view.tabs ? view.labelledBy : null }, ...view.body.filter(Boolean)));
    // the same page drawn again (the details arrived) keeps its place
    if (was === shows) sheetEl.querySelector('.sheet-body').scrollTop = at;
    if (sheet.kind === 'story' && $('lupe-sheet-map')) sheetMap = placeMap($('lupe-sheet-map'), placesOf(STORIES.find(s => s.schluessel === sheet.key)));
  }
  // what happens in the sheet is not meant for the tree underneath
  for (const type of ['pointerdown', 'pointermove', 'click', 'dblclick', 'wheel']) sheetEl.addEventListener(type, e => e.stopPropagation());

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

  let drag = null, dragging = false, suppressClick = false, wheelRest = 0;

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
    if (dragging) { suppressClick = true; setTimeout(() => { suppressClick = false; }, 0); settle(); }
    dragging = false; drag = null;
    stage.classList.remove('dragging');
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
  stage.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && hover) { hover = null; scheduleRender(); } });

  stage.addEventListener('click', e => {
    if (suppressClick) return;
    const node = e.target.closest ? e.target.closest('[data-id]') : null;
    if (node) {
      focusOn(node.dataset.id);
      if (e.pointerType === 'touch' || e.detail === 0) hover = node.dataset.id;
      const mark = e.target.closest('[data-stories]');
      if (mark) openStoriesAt(node.dataset.id, mark.dataset.stories ? mark.dataset.stories.split(' ') : null);
    } else if (hover) { hover = null; scheduleRender(); }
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
    // (the wheel has no letting go: it has stopped when nothing came for a moment)
    clearTimeout(wheelRest);
    wheelRest = setTimeout(settle, 180);
  }, { passive: false });

  addEventListener('keydown', e => {
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) { if (e.key === 'Escape') e.target.blur(); return; }
    // on the way through time the arrows walk, wherever the focus is
    if (mode === 'time' && !e.target.closest('.lupe-side') && timeView.keys(e)) return;
    const step = e.shiftKey ? 220 : 80;
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (move && !e.target.closest('.lupe-side')) {
      e.preventDefault(); cam.x += move[0]; cam.y += move[1]; scheduleRender(); kick();
      // (the keys have no letting go either: the glass settles when they rest)
      clearTimeout(wheelRest);
      wheelRest = setTimeout(settle, 420);
    }
    if (e.key === 'Home') focusOn(anchor);
    if (e.key === '/') { e.preventDefault(); $('f-text').focus(); }
    if (e.key === 'Escape') {
      // one step back at a time: a picture that is being looked at (the viewer closes it), the sheet, then the story on the map
      if (viewing() || closeSheet()) return;
      hover = null;
      scheduleRender();
      showStory('');
    }
  });

  /* ---------- small screens: one pane at a time ---------- */

  const narrow = () => matchMedia('(max-width: 1040px)').matches;
  function setPane(name) {
    rootEl.dataset.pane = name;
    for (const b of rootEl.querySelectorAll('.lupe-tabs button')) b.setAttribute('aria-selected', String(b.dataset.pane === name));
    scheduleRender();
  }
  // (on a small screen the sheet lies over the pane: choosing a pane puts it away)
  for (const b of rootEl.querySelectorAll('.lupe-tabs button')) b.addEventListener('click', () => { closeSheet(); setPane(b.dataset.pane); });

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
    // on the way through time "closer" is ten years on into the past, "more" ten years back
    if (mode === 'time') { timeView.stepBy(factor < 1 ? -10 : 10); return; }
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
    try { history.replaceState(null, '', G.chartUrl(RAW.urls.anchor, anchor, mode, location.href, story?.schluessel)); } catch (e) { /* previews may forbid it */ }
  }

  const views = rootEl.querySelectorAll('input[name="lupe-view"]'), hint = $('lupe-hint');
  function setMode(next) {
    mode = next;
    hover = null;
    rootEl.dataset.view = stage.dataset.view = mode;
    timeEl.hidden = mode !== 'time';
    for (const r of views) r.checked = r.value === mode;
    hint.textContent = hint.dataset[mode];
    store.set('lupe.view', mode);
    writeUrl();
    scheduleRender();
  }
  for (const r of views) {
    if (!MODES.includes(r.value)) r.closest('label').hidden = true;
    r.addEventListener('change', () => { if (r.checked) setMode(r.value); });
  }
  setMode(mode);
  // back to the anchor; this also leaves a story
  $('lupe-center').addEventListener('click', () => { showStory(''); focusOn(anchor); });
  $('lupe-zoom-in').addEventListener('click', () => zoomBy(1 / 1.4));
  $('lupe-zoom-out').addEventListener('click', () => zoomBy(1.4));

  // after a switch: the map anew, the camera on the focus, or on the story when one is shown
  const reshow = () => { rebuild(story === null); if (story) frameStory(); };
  const siblingsBtn = $('lupe-siblings'), aroundBtn = $('lupe-around');
  siblingsBtn.setAttribute('aria-pressed', String(siblings));
  aroundBtn.setAttribute('aria-pressed', String(surround));
  siblingsBtn.addEventListener('click', () => {
    siblings = !siblings;
    siblingsBtn.setAttribute('aria-pressed', String(siblings));
    store.set('lupe.siblings', siblings ? '1' : '0');
    reshow();
  });
  aroundBtn.addEventListener('click', () => {
    surround = !surround;
    aroundBtn.setAttribute('aria-pressed', String(surround));
    store.set('lupe.surround', surround ? '1' : '0');
    reshow();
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
  // a link from a story ("Im Baum zeigen") opens the map with that story on it
  if (ASKED) showStory(ASKED);
})();
