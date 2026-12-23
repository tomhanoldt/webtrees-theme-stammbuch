/*
 * Stammbaum, the view "Zeit": a journey back through time. The newest person or story stands
 * large in front; scrolling, dragging or spreading two fingers walks into the past, past what
 * stands in front, while what lies behind it grows. The father's people and their stories are
 * on the left of the way, the mother's on the right; the way carries the years, and the times
 * the family's stories name (epochs) are called out where the traveller enters them.
 *
 * lupe.js owns the page: it says who is on the map, who is chosen and what is filtered
 * (update()), and is told when someone is picked here. The arithmetic is in time.js (tested).
 * Text only: everything is added as text nodes and elements, never HTML.
 */
(() => {
  'use strict';

  const C = window.LupeTimeCore;
  if (!C) return;

  const SVGNS = 'http://www.w3.org/2000/svg';
  const DRAG = 0.16;     // years a finger's pixel travels
  const SPREAD = 46;     // years two fingers travel when they move apart to twice their distance
  const SLIP = 6;        // pixels a finger may slip and still have tapped
  const HORIZON = 0.4;   // how far down the picture the point lies that the way runs to

  /**
   * @param el   the element the view lives in (empty)
   * @param api  { h, t, lang, storyUrl(key), onPerson(id), reduceMotion() }
   */
  function mount(el, api) {
    const { h, t } = api;
    const number = new Intl.NumberFormat(api.lang || undefined, { useGrouping: false });

    const rails = document.createElementNS(SVGNS, 'svg');
    rails.setAttribute('class', 'zt-rails');
    rails.setAttribute('aria-hidden', 'true');
    const railLeft = document.createElementNS(SVGNS, 'line');
    const railRight = document.createElementNS(SVGNS, 'line');
    rails.append(railLeft, railRight);

    const floor = h('div', { class: 'zt-floor', 'aria-hidden': 'true' });
    const scene = h('div', { class: 'zt-scene' });
    const yearEl = h('p', { class: 'zt-year', 'aria-hidden': 'true' });
    const erasEl = h('p', { class: 'zt-eras', 'aria-hidden': 'true' });
    const scrub = h('input', { type: 'range', class: 'zt-scrub', step: '1', 'aria-label': t('The year you stand in') });
    const oldestEl = h('span', { class: 'zt-end' });
    const newestEl = h('span', { class: 'zt-end' });
    const noteEl = h('p', { class: 'zt-note', hidden: true });
    const emptyEl = h('p', { class: 'zt-empty', hidden: true }, t('Nobody here has a year yet: there is nothing to travel to.'));
    el.append(rails, floor, scene,
      h('div', { class: 'zt-hud' }, yearEl, erasEl),
      h('div', { class: 'zt-foot' }, h('div', { class: 'zt-scrubber' }, oldestEl, scrub, newestEl), noteEl),
      emptyEl);

    let state = null;          // what lupe.js said last
    let placed = [];           // what stands along the way, the newest first
    let journey = null;
    let camera = 0;            // the year the traveller stands in
    let goal = 0;              // the year the traveller walks to
    let size = { w: 1, h: 1 };
    let raf = 0;
    let last = 0;
    const cards = new Map();   // key => element, made when first in sight
    const lines = new Map();   // year => element
    let chosenHere = null;     // the person picked in this view last: lupe.js names them back, no need to walk there

    /* ---------- what stands along the way ---------- */

    const life = p => {
      const born = p.birth?.year, died = p.death?.year;
      return born != null && died != null ? `${born}–${died}` : born != null ? `*${born}` : died != null ? `†${died}` : '';
    };

    function card(entry) {
      if (entry.kind === 'person') {
        const p = state.model.people.get(entry.id);
        return h('button', { type: 'button', class: 'zt-card zt-person', 'data-key': entry.key, onclick: () => { chosenHere = entry.id; api.onPerson(entry.id); } },
          p.pic ? h('img', { class: 'zt-face', src: p.pic, alt: '', loading: 'lazy', draggable: 'false' }) : null,
          h('span', { class: 'zt-text' },
            h('span', { class: 'zt-name' }, p.label),
            h('span', { class: 'zt-sub' }, life(p))));
      }
      const s = state.stories.find(x => x.schluessel === entry.id);
      const span = s.zeit.von_jahr === s.zeit.bis_jahr ? String(s.zeit.von_jahr) : `${s.zeit.von_jahr}–${s.zeit.bis_jahr}`;
      return h('a', { class: `zt-card zt-story${s.art === 'zeit' ? ' zt-era-story' : ''}`, 'data-key': entry.key, href: api.storyUrl(s.schluessel), draggable: 'false' },
        s.bild ? h('img', { class: 'zt-shot', src: s.bild, alt: '', loading: 'lazy', draggable: 'false' }) : null,
        h('span', { class: 'zt-text' },
          h('span', { class: 'zt-kind' }, s.art === 'zeit' ? t('Picture of a time') : t('Story')),
          h('span', { class: 'zt-name' }, s.titel),
          h('span', { class: 'zt-sub' }, span)));
    }

    /* ---------- drawing ---------- */

    function measure() {
      const r = el.getBoundingClientRect();
      size = { w: Math.max(1, r.width), h: Math.max(1, r.height) };
      const vx = size.w / 2, vy = size.h * HORIZON;
      rails.setAttribute('viewBox', `0 0 ${size.w} ${size.h}`);
      for (const [line, x] of [[railLeft, 0], [railRight, size.w]]) {
        line.setAttribute('x1', x); line.setAttribute('y1', size.h);
        line.setAttribute('x2', vx); line.setAttribute('y2', vy);
      }
    }

    function draw() {
      if (!journey) return;
      const vx = size.w / 2, vy = size.h * HORIZON;
      // the walls stand wide apart, so that what hangs on them keeps its distance far down the way;
      // what the traveller is about to pass slides out of the picture at its edge
      const reachX = size.w * 0.52;
      const reachY = size.h * 0.4;
      const ground = (size.h - vy) * 0.94;

      const inSight = new Set();
      for (const entry of placed) {
        const view = C.project(entry.year, camera);
        if (!view) continue;
        inSight.add(entry.key);
        let node = cards.get(entry.key);
        if (!node) { node = card(entry); cards.set(entry.key, node); scene.append(node); }
        const off = state.matches && entry.kind === 'person' && !state.matches.has(entry.id);
        const opacity = view.opacity * (off ? 0.22 : 1);
        node.hidden = false;
        node.style.transform = `translate(${vx + entry.u * reachX * view.scale}px, ${vy + entry.v * reachY * view.scale}px) translate(-50%, -50%) scale(${view.scale})`;
        node.style.opacity = opacity.toFixed(3);
        node.style.zIndex = String(Math.round(view.scale * 1000));
        // what is hardly there is not in the way of what stands behind it
        node.style.pointerEvents = opacity < 0.35 ? 'none' : '';
        node.classList.toggle('is-chosen', entry.kind === 'person' && entry.id === state.focus);
        node.classList.toggle('is-anchor', entry.kind === 'person' && entry.id === state.anchor);
      }
      for (const [key, node] of cards) if (!inSight.has(key)) node.hidden = true;

      // the years on the way, and where a time begins for someone walking back
      const wanted = new Map(C.marks(camera).map(m => [String(m.year), { year: m.year, label: number.format(m.year), cls: m.century ? ' zt-line-century' : '' }]));
      for (const era of state.epochs || []) wanted.set(`e:${era.name}`, { year: era.bis, label: `${era.name} ${era.von}–${era.bis}`, cls: ' zt-line-era' });
      for (const [key, mark] of wanted) {
        const view = C.project(mark.year, camera);
        let node = lines.get(key);
        if (!view || mark.year > camera) { if (node) node.hidden = true; continue; }
        if (!node) { node = h('div', { class: `zt-line${mark.cls}` }, h('span', {}, mark.label)); lines.set(key, node); floor.append(node); }
        node.hidden = false;
        node.style.width = `${size.w * view.scale}px`;
        node.style.transform = `translate(${vx - size.w * view.scale / 2}px, ${vy + ground * view.scale}px)`;
        node.style.opacity = (view.opacity * (mark.cls ? 0.95 : 0.6)).toFixed(3);
        // far off the names would run into each other: a year is named from some way off, a time only when the traveller is nearly there
        node.firstChild.hidden = view.scale < (mark.cls === ' zt-line-era' ? 0.42 : mark.cls ? 0.14 : 0.22);
      }
      for (const [key, node] of lines) if (!wanted.has(key)) node.hidden = true;

      const year = C.yearOf(camera);
      yearEl.textContent = number.format(year);
      const eras = C.erasAt(state.epochs, year).map(e => e.name);
      erasEl.textContent = eras.join(' · ');
      if (document.activeElement !== scrub) scrub.value = String(year);
      scrub.setAttribute('aria-valuetext', eras.length ? `${number.format(year)}, ${eras.join(', ')}` : number.format(year));
    }

    function frame(now) {
      raf = 0;
      const ms = last ? Math.min(64, now - last) : 16;
      last = now;
      camera = api.reduceMotion() ? goal : C.ease(camera, goal, ms);
      draw();
      if (camera !== goal) raf = requestAnimationFrame(frame); else last = 0;
    }
    const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };

    /** Walk to a year (the traveller stops a few years before it, so that it stands in front). */
    function goTo(year) {
      if (!journey) return;
      goal = C.step(year, 0, journey);
      wake();
    }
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
        const found = C.entries(next.model, ids, stories, next.anchor);
        placed = C.place(found.entries);
        journey = C.range(placed);
        for (const node of cards.values()) node.remove();
        cards.clear();
        emptyEl.hidden = journey !== null;
        noteEl.hidden = found.undated === 0;
        noteEl.textContent = found.undated === 1 ? t('One entry has no year and is not on the way.') : t('%s entries have no year and are not on the way.', found.undated);
        if (journey) {
          scrub.min = String(Math.ceil(journey.end));
          scrub.max = String(Math.floor(journey.start));
          oldestEl.textContent = number.format(journey.oldest);
          newestEl.textContent = number.format(journey.newest);
          // a new map: the journey starts in front; the same map again: the traveller stays where they are
          const keep = seen.net !== undefined && next.anchor === seen.anchor && camera <= journey.start && camera >= journey.end;
          if (!keep) camera = goal = journey.start;
        }
      }
      // someone was chosen elsewhere (the list, the search): walk to them
      if (journey && next.focus !== seen.focus && next.focus !== chosenHere && seen.net !== undefined) {
        const entry = placed.find(e => e.kind === 'person' && e.id === next.focus);
        if (entry) goTo(entry.year + 3);
      }
      chosenHere = null;
      seen = { net: next.net, stories: next.stories, anchor: next.anchor, focus: next.focus, matches: next.matches, epochs: next.epochs };
      if (changed) { measure(); draw(); }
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
    // (the map under this view has its own meaning for a click and a double click)
    el.addEventListener('click', stop);
    el.addEventListener('dblclick', stop);
    el.addEventListener('dragstart', e => e.preventDefault());

    /** The keys of the journey (the page hands them over): up and left walk into the past. True when the key was one of them. */
    function keys(e) {
      if (e.target === scrub || e.altKey || e.ctrlKey || e.metaKey) return false;
      const years = { ArrowUp: -2, ArrowLeft: -2, ArrowDown: 2, ArrowRight: 2, PageUp: -10, PageDown: 10 }[e.key];
      if (years) stepBy(years);
      else if (e.key === 'Home' && journey) goTo(journey.start);
      else if (e.key === 'End' && journey) goTo(journey.end);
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
