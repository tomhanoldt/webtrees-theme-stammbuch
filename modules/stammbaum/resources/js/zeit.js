/*
 * Stammbaum, the view "Zeit": a journey back through time, seen by someone who walks it. The
 * way runs up the picture to a point near its top. What happened in the year the traveller
 * stands in is at their feet, large enough to read; what lies further back stands higher up
 * and smaller. Scrolling, dragging or spreading two fingers walks into the past, past what
 * stands in front, while what lies behind it grows. The way carries the years, the times the
 * family's stories name (epochs) and, where the picture is wide enough, the stories themselves;
 * the father's people stand in lanes on its left, the mother's on its right.
 *
 * lupe.js owns the page: it says who is on the map, who is chosen and what is filtered
 * (update()), and is told when someone is picked, pointed at or made the anchor here. The
 * arithmetic is in time.js (tested). Text only: everything is added as text nodes and elements,
 * never HTML.
 */
(() => {
  'use strict';

  const C = window.LupeTimeCore;
  if (!C) return;

  const SVGNS = 'http://www.w3.org/2000/svg';
  const DRAG = 0.12;     // years a finger's pixel travels
  const SPREAD = 46;     // years two fingers travel when they move apart to twice their distance
  const SLIP = 6;        // pixels a finger may slip and still have tapped
  const SINK = 150;      // pixels a thing the traveller has passed sinks before it is gone: it does not stand in front of what comes next
  const FRONT = 5000;    // the z-index of what the pointer rests on: in front of everything on the way

  const svg = (name, attrs = {}) => {
    const node = document.createElementNS(SVGNS, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };

  /**
   * @param el   the element the view lives in (empty)
   * @param api  { h, t, lang, hint, storyUrl(key), onStory(key), onPerson(id), onAnchor(id), onPoint(id | null, box) }
   */
  function mount(el, api) {
    const { h, t } = api;
    const number = new Intl.NumberFormat(api.lang || undefined, { useGrouping: false });

    // the ground: the way, the times lying on it, its two edges
    const ground = svg('svg', { class: 'zt-ground', 'aria-hidden': 'true' });
    const way = svg('polygon', { class: 'zt-way' });
    const bands = svg('g');
    const edges = [svg('line', { class: 'zt-edge' }), svg('line', { class: 'zt-edge' })];
    ground.append(way, bands, ...edges);

    const floor = h('div', { class: 'zt-floor', 'aria-hidden': 'true' });
    const scene = h('div', { class: 'zt-scene' });
    const yearEl = h('p', { class: 'zt-year', 'aria-hidden': 'true' });
    const erasEl = h('p', { class: 'zt-eras', 'aria-hidden': 'true' });
    const hud = h('div', { class: 'zt-hud' }, yearEl, erasEl);
    const scrub = h('input', { type: 'range', class: 'zt-scrub', step: '1', 'aria-label': t('The year you stand in') });
    const oldestEl = h('span', { class: 'zt-end' });
    const newestEl = h('span', { class: 'zt-end' });
    const noteEl = h('p', { class: 'zt-note', hidden: true });
    const foot = h('div', { class: 'zt-foot' }, h('div', { class: 'zt-scrubber' }, oldestEl, scrub, newestEl),
      api.hint ? h('p', { class: 'zt-hint', 'aria-hidden': 'true' }, api.hint) : null, noteEl);
    const emptyEl = h('p', { class: 'zt-empty', hidden: true }, t('Nobody here has a year yet: there is nothing to travel to.'));
    el.append(ground, floor, scene, hud,
      h('p', { class: 'zt-side zt-side-left', 'aria-hidden': 'true' }, t('The father’s side')),
      h('p', { class: 'zt-side zt-side-right', 'aria-hidden': 'true' }, t('The mother’s side')),
      foot, emptyEl);

    let state = null;          // what lupe.js said last
    let found = [];            // what stands along the way, the newest first
    let placed = [];           // the same, each with its lane
    let journey = null;
    // Where the way is cut (time.js, warp()): long stretches in which nothing stands are walked
    // in a few steps. So the traveller stands at a place on the way, not in a year: `W` turns the
    // one into the other. What is drawn and walked is measured in places, what is said is a year.
    let W = C.warp([]);
    let camera = 0;            // the place on the way the traveller stands at
    let goal = 0;              // the place the traveller walks to
    let size = { w: 1, h: 1 };
    let room = null;           // the room of the picture (time.js, layout())
    let raf = 0;
    let last = 0;
    const cards = new Map();   // key => element, made when first in sight
    const lines = new Map();   // a year or a time => its mark across the way
    const tints = new Map();   // a time => its stretch of the way
    let chosenHere = null;     // the person picked in this view last: lupe.js names them back, no need to walk there
    let pointed = null;        // the key of the card the pointer rests on

    /* ---------- what stands along the way ---------- */

    function card(entry) {
      if (entry.kind === 'person') {
        const p = state.model.people.get(entry.id);
        return h('button', { type: 'button', class: 'zt-card zt-person', 'data-key': entry.key, onclick: () => { chosenHere = entry.id; api.onPerson(entry.id); } },
          p.pic ? h('img', { class: 'zt-face', src: p.pic, alt: '', loading: 'lazy', draggable: 'false' }) : null,
          h('span', { class: 'zt-text' },
            h('span', { class: 'zt-name' }, p.label),
            h('span', { class: 'zt-sub' }, api.lifespan(p))));
      }
      // a story says what it is called first: standing behind another, it still shows its name
      const s = state.stories.find(x => x.schluessel === entry.id);
      const span = s.zeit.von_jahr === s.zeit.bis_jahr ? String(s.zeit.von_jahr) : `${s.zeit.von_jahr}–${s.zeit.bis_jahr}`;
      return h('a', { class: `zt-card zt-story${s.art === 'zeit' ? ' zt-era-story' : ''}`, 'data-key': entry.key, href: api.storyUrl(s.schluessel), draggable: 'false' },
        h('span', { class: 'zt-text' },
          h('span', { class: 'zt-kind' }, s.art === 'zeit' ? t('Picture of a time') : t('Story'), h('span', { class: 'zt-when' }, span)),
          h('span', { class: 'zt-name' }, s.titel),
          s.untertitel ? h('span', { class: 'zt-more' }, s.untertitel) : null),
        s.bild ? h('img', { class: 'zt-shot', src: s.bild, alt: '', loading: 'lazy', draggable: 'false' }) : null);
    }

    /* ---------- drawing ---------- */

    /** The room of the picture, and who stands in which lane of it. */
    function measure() {
      const r = el.getBoundingClientRect();
      size = { w: Math.max(1, r.width), h: Math.max(1, r.height) };
      // the way runs to a point under the year, and what stands at the traveller's feet stays clear of the line of the journey
      const top = hud.getBoundingClientRect().bottom - r.top + 12;
      const bottom = r.bottom - foot.getBoundingClientRect().top + 16;
      const before = room;
      room = C.layout(size.w, size.h, { top, bottom: Math.min(bottom, size.h - top - 120), stories: found.some(e => e.kind === 'story') });
      if (!before || before.perSide !== room.perSide || before.onWay !== room.onWay || placed.length !== found.length) placed = C.place(found, room);
      el.style.setProperty('--zt-card', `${room.card}px`);
      el.style.setProperty('--zt-story', `${room.story}px`);
      el.style.setProperty('--zt-feet', `${size.h - room.vy - room.ground}px`);
      el.style.setProperty('--zt-vx', `${room.vx}px`);
      el.style.setProperty('--zt-vy', `${room.vy}px`);

      ground.setAttribute('viewBox', `0 0 ${size.w} ${size.h}`);
      // the way: from the point it runs to down to the foot of the picture and beyond
      const deep = (size.h - room.vy) / room.ground + 0.2;
      const far = room.path / 2 * room.across(0), half = room.path / 2 * room.across(deep), low = room.vy + room.ground * deep;
      way.setAttribute('points', `${room.vx - far},${room.vy} ${room.vx + far},${room.vy} ${room.vx + half},${low} ${room.vx - half},${low}`);
      edges.forEach((line, i) => {
        line.setAttribute('x1', room.vx + (i ? far : -far)); line.setAttribute('y1', room.vy);
        line.setAttribute('x2', room.vx + (i ? half : -half)); line.setAttribute('y2', low);
      });
    }

    /** Where the pointer rests: lupe.js says more about that person beside their card. */
    function tell() {
      const entry = pointed && placed.find(e => e.key === pointed);
      const node = entry && cards.get(pointed);
      if (!entry || entry.kind !== 'person' || !node || node.hidden) { api.onPoint(null); return; }
      api.onPoint(entry.id, node.getBoundingClientRect());
    }

    function draw() {
      if (!journey || !room) return;
      const { vx, vy } = room;
      const down = scale => vy + room.ground * scale;

      const inSight = new Set();
      for (const entry of placed) {
        const view = C.project(W.way(entry.year), camera);
        if (!view) continue;
        inSight.add(entry.key);
        let node = cards.get(entry.key);
        if (!node) { node = card(entry); cards.set(entry.key, node); scene.append(node); }
        const off = state.matches && entry.kind === 'person' && !state.matches.has(entry.id);
        const opacity = view.opacity * (off ? 0.22 : 1);
        node.hidden = false;
        // a card stands on the ground at its year, in its lane
        node.style.transform = `translate(${vx + room.x(entry.lane) * room.across(view.scale)}px, ${down(view.scale) + view.sink * SINK}px) translate(-50%, -100%) scale(${view.scale})`;
        node.style.opacity = entry.key === pointed ? '1' : opacity.toFixed(3);
        node.style.zIndex = String(entry.key === pointed ? FRONT : Math.round(view.scale * 1000));
        // what is hardly there is not in the way of what stands behind it
        node.style.pointerEvents = opacity < 0.35 ? 'none' : '';
        node.classList.toggle('is-tile', C.detail(view.scale) === 'tile');
        node.classList.toggle('is-pointed', entry.key === pointed);
        node.classList.toggle('is-chosen', entry.kind === 'person' && entry.id === state.focus);
        node.classList.toggle('is-anchor', entry.kind === 'person' && entry.id === state.anchor);
      }
      for (const [key, node] of cards) if (!inSight.has(key)) node.hidden = true;
      if (pointed && !inSight.has(pointed)) pointed = null;

      // the years across the way, the single ones just ahead, and where a time begins for someone walking back
      const wanted = new Map(C.marks(camera, W).map(m => [String(m.year), { at: m.at, label: number.format(m.year), cls: m.century ? ' zt-line-century' : '', from: 0.2 }]));
      for (const s of C.steps(camera, W)) wanted.set(String(s.year), { at: s.at, cls: ' zt-tick' });
      for (const era of state.epochs || []) wanted.set(`e:${era.name}`, { at: W.way(era.bis), label: `${era.name} ${era.von}–${era.bis}`, cls: ' zt-line-era', from: 0.45 });
      // where the way is cut: said at the near edge of the cut, so the leap in the years is no riddle
      for (const cut of W.cuts) wanted.set(`c:${cut.to}`, { at: W.way(cut.to), label: t('Nothing stands between %s and %s', number.format(cut.from), number.format(cut.to)), cls: ' zt-line-cut', from: 0.3 });
      for (const [key, mark] of wanted) {
        const view = C.project(mark.at, camera);
        let node = lines.get(key);
        if (!view || mark.at > camera) { if (node) node.hidden = true; continue; }
        if (!node) { node = h('div', { class: `zt-line${mark.cls}` }, mark.label ? h('span', {}, mark.label) : null); lines.set(key, node); floor.append(node); }
        node.hidden = false;
        // painted on the way: as wide as the way is there, its words as small as the way is far
        const wide = room.path * room.across(view.scale);
        node.style.transform = `translate(${vx - wide / 2}px, ${down(view.scale)}px)`;
        node.style.width = `${mark.label ? wide : 14 * view.scale}px`;
        node.style.opacity = view.opacity.toFixed(3);
        // far off the words would be specks: a year is named from some way off, a time only when the traveller is nearly there
        if (mark.label) { node.firstChild.hidden = view.scale < mark.from; node.firstChild.style.setProperty('--zt-size', view.scale.toFixed(3)); }
      }
      for (const [key, node] of lines) if (!wanted.has(key)) node.hidden = true;

      // the times as stretches of the way, and over them the cuts: there the way is not there
      const lying = new Set();
      const stretches = [
        ...(state.epochs || []).map(era => ({ key: era.name, cls: 'zt-band', from: W.way(era.von), to: W.way(era.bis) })),
        ...W.cuts.map(cut => ({ key: `cut:${cut.to}`, cls: 'zt-cut', from: W.way(cut.from), to: W.way(cut.to) })),
      ];
      for (const stretch of stretches) {
        const band = C.band(stretch.from, stretch.to, camera);
        if (!band) continue;
        lying.add(stretch.key);
        let node = tints.get(stretch.key);
        if (!node) { node = svg('polygon', { class: stretch.cls }); tints.set(stretch.key, node); bands.append(node); }
        const far = room.path / 2 * room.across(band.far), near = room.path / 2 * room.across(band.near);
        node.setAttribute('points', `${vx - far},${down(band.far)} ${vx + far},${down(band.far)} ${vx + near},${down(band.near)} ${vx - near},${down(band.near)}`);
        node.removeAttribute('display');
      }
      for (const [name, node] of tints) if (!lying.has(name)) node.setAttribute('display', 'none');

      const year = C.yearOf(W.year(camera));
      yearEl.textContent = number.format(year);
      const eras = C.erasAt(state.epochs, year).map(e => e.name);
      erasEl.textContent = eras.join(' · ');
      if (document.activeElement !== scrub) scrub.value = String(year);
      scrub.setAttribute('aria-valuetext', eras.length ? `${number.format(year)}, ${eras.join(', ')}` : number.format(year));
      tell();
    }

    function frame(now) {
      raf = 0;
      const ms = last ? Math.min(64, now - last) : 16;
      last = now;
      camera = C.ease(camera, goal, ms);
      draw();
      if (camera !== goal) raf = requestAnimationFrame(frame); else last = 0;
    }
    const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };

    /** Walk to a year (the traveller stops a few years before it, so that it stands in front). */
    function goTo(year) {
      if (!journey) return;
      goal = C.step(W.way(year), 0, journey);
      wake();
    }
    /** Walk to an end of the journey. */
    const walkTo = place => { if (journey) { goal = C.step(place, 0, journey); wake(); } };
    const stepBy = years => { if (journey) { goal = C.step(goal, years, journey); wake(); } };

    /* ---------- what lupe.js says ---------- */

    let seen = {};
    function update(next) {
      const rebuilt = next.net !== seen.net || next.stories !== seen.stories || next.anchor !== seen.anchor;
      const changed = rebuilt || next.focus !== seen.focus || next.matches !== seen.matches || next.epochs !== seen.epochs;
      state = next;
      if (rebuilt) {
        const ids = [...next.net.people.keys()];
        // a story is shown when someone it is about is on the map; a picture of a time always
        const onMap = new Set(ids);
        const stories = next.stories.filter(s => s.art === 'zeit' || (s.personen || []).some(p => p.rolle !== 'genannt' && onMap.has(p.id)));
        const all = C.entries(next.model, ids, stories, next.anchor);
        found = all.entries;
        placed = [];
        // (the traveller stays in the year they stand in, wherever the new way has it)
        const standsIn = W.year(camera);
        W = C.warp(found);
        journey = C.range(found, W);
        for (const node of cards.values()) node.remove();
        cards.clear();
        pointed = null;
        emptyEl.hidden = journey !== null;
        noteEl.hidden = all.undated === 0;
        noteEl.textContent = all.undated === 1 ? t('One entry has no year and is not on the way.') : t('%s entries have no year and are not on the way.', all.undated);
        if (journey) {
          // the line under the picture counts years, as the calendar has them
          scrub.min = String(Math.ceil(W.year(journey.end)));
          scrub.max = String(Math.floor(W.year(journey.start)));
          oldestEl.textContent = number.format(journey.oldest);
          newestEl.textContent = number.format(journey.newest);
          // the first map: the journey starts in front; another one (a new anchor, more people): the traveller stays where they are
          camera = goal = seen.net === undefined ? journey.start : C.step(W.way(standsIn), 0, journey);
        }
      }
      // someone was chosen elsewhere (the list, the search): walk to them
      if (journey && next.focus !== seen.focus && next.focus !== chosenHere && seen.net !== undefined) {
        const entry = placed.find(e => e.kind === 'person' && e.id === next.focus);
        if (entry) goTo(entry.year + 3);
      }
      chosenHere = null;
      seen = { net: next.net, stories: next.stories, anchor: next.anchor, focus: next.focus, matches: next.matches, epochs: next.epochs };
      if (changed) { measure(); draw(); } else tell();
    }

    /* ---------- wheel, fingers, keys ---------- */

    const fingers = new Map();
    let stroke = null;       // one finger: where it was last, and whether it moved
    let apart = 0;           // two fingers: how far apart they were last
    let moved = false;

    const stop = e => e.stopPropagation();
    el.addEventListener('wheel', e => {
      e.preventDefault();
      e.stopPropagation();
      stepBy(C.wheel(e.deltaY));
    }, { passive: false });

    el.addEventListener('pointerdown', e => {
      e.stopPropagation();
      if (e.target.closest('.zt-foot')) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 1) { stroke = { y: e.clientY, from: e.clientY }; moved = false; }
      if (fingers.size === 2) { const [a, b] = [...fingers.values()]; apart = Math.hypot(a.x - b.x, a.y - b.y); stroke = null; moved = true; }
    });
    el.addEventListener('pointermove', e => {
      if (!fingers.has(e.pointerId)) return;
      e.stopPropagation();
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 2) {
        const [a, b] = [...fingers.values()];
        const now = Math.hypot(a.x - b.x, a.y - b.y);
        if (apart > 0 && now > 0) stepBy(-Math.log2(now / apart) * SPREAD);
        apart = now;
      } else if (stroke) {
        if (Math.abs(e.clientY - stroke.from) > SLIP && !moved) {
          moved = true;
          pointed = null;
          // from here on the finger travels: it keeps the pointer, whatever it passes over
          try { el.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is gone already */ }
        }
        // pulling the picture towards oneself (down) goes on into the past
        if (moved) stepBy(-(e.clientY - stroke.y) * DRAG);
        stroke.y = e.clientY;
      }
    });
    const lift = e => { fingers.delete(e.pointerId); if (fingers.size < 2) apart = 0; if (fingers.size === 0) stroke = null; };
    el.addEventListener('pointerup', e => { e.stopPropagation(); lift(e); });
    el.addEventListener('pointercancel', lift);
    // a finger that travelled did not tap: the card under it is not chosen, the story not opened
    el.addEventListener('click', e => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
    // A story opens beside the way (the page's sheet), so one stays where one stands on it: leaving
    // for the story's page and coming back would start the way anew. It is still a link: with a
    // modifier key, or from the keyboard's menu, it opens as a page of its own.
    el.addEventListener('click', e => {
      const entry = placed.find(x => x.key === e.target.closest('.zt-story')?.dataset.key);
      if (!entry || !api.onStory || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      api.onStory(entry.id);
    });
    // (the map under this view has its own meaning for a click and a double click)
    el.addEventListener('click', stop);
    // a double click makes someone the anchor, as on the map
    el.addEventListener('dblclick', e => {
      e.stopPropagation();
      const entry = placed.find(x => x.key === e.target.closest('.zt-card')?.dataset.key);
      if (entry && entry.kind === 'person') api.onAnchor(entry.id);
    });
    // the card a mouse rests on comes to the front, and the page says more about that person
    const point = key => { if (key !== pointed) { pointed = key; draw(); } };
    scene.addEventListener('pointerover', e => { if (e.pointerType === 'mouse' && fingers.size === 0) point(e.target.closest('.zt-card')?.dataset.key || null); });
    scene.addEventListener('pointerout', e => { if (e.pointerType === 'mouse' && !e.relatedTarget?.closest?.('.zt-card')) point(null); });
    el.addEventListener('pointerleave', () => point(null));
    el.addEventListener('dragstart', e => e.preventDefault());

    /** The keys of the journey (the page hands them over): up and left walk into the past. True when the key was one of them. */
    function keys(e) {
      if (e.target === scrub || e.altKey || e.ctrlKey || e.metaKey) return false;
      const years = { ArrowUp: -2, ArrowLeft: -2, ArrowDown: 2, ArrowRight: 2, PageUp: -10, PageDown: 10 }[e.key];
      if (years) stepBy(years);
      else if (e.key === 'Home' && journey) walkTo(journey.start);
      else if (e.key === 'End' && journey) walkTo(journey.end);
      else return false;
      e.preventDefault();
      return true;
    }
    scrub.addEventListener('input', () => goTo(Number(scrub.value)));
    // walking with the Tab key: whoever gets the focus comes to the front
    scene.addEventListener('focusin', e => {
      const node = e.target.closest('.zt-card');
      if (!node || !node.matches(':focus-visible')) return;
      const entry = placed.find(x => x.key === node.dataset.key);
      if (entry) goTo(entry.year + 3);
    });

    new ResizeObserver(() => { if (state && !el.hidden) { measure(); draw(); } }).observe(el);

    return { update, goTo, stepBy, keys };
  }

  window.LupeTime = { mount };
})();
