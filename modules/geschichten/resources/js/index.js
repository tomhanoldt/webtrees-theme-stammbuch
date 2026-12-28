/*
 * Geschichten, the index: the stories as tiles, narrowed while you click or
 * type (line, place, years, person, kind, how we know), in order of time or
 * weight, with a time line above. Person and place are fields with a list
 * (dom.js picker()); the places come in groups, by region and country. A
 * member with a person in the tree starts with their own stories. The stories
 * shown have a number, their place in the order of time: "read from the
 * start" opens the first, each story leads on to the next, and the map shows
 * their places under these numbers. The times the stories happen in lie as
 * bands over the time line; a picture of a time comes with the stories of its
 * epoch and stands before the first of them. Nothing to send; the address keeps the
 * choices. What to show is decided in stories.js (tested); this file only
 * draws. Everything built from data goes through h(), which only sets text.
 */
(() => {
  'use strict';

  const RAW = JSON.parse(document.getElementById('gs-data').textContent);
  const S = window.StoryCore;
  const { h, translator, bubble, picker, map, canDraw } = window.StoryDom;
  const t = translator(RAW.i18n || {});
  const $ = id => document.getElementById(id);
  const num = new Intl.NumberFormat(RAW.lang || undefined);

  const all = RAW.stories;
  const facets = S.facets(all);
  const range = S.extent(all);
  const KIND = S.kindNames(t);
  const BASIS = S.basisNames(t);
  const STATE = { entwurf: t('Draft'), veraltet: t('Outdated') };
  const storyUrl = s => RAW.urls.story.replace('__KEY__', encodeURIComponent(s.schluessel));
  // (an object without entries arrives as a list)
  const pictureUrl = s => (Array.isArray(RAW.pictures) ? null : RAW.pictures[s.schluessel]) || null;
  const name = id => RAW.people[id]?.label || '';
  // the member's own people (null: nobody of their own, or no story about them)
  const mine = window.LupeGraph ? S.own(RAW.kin, window.LupeGraph, all) : null;

  // the choices, from the address; what the stories no longer offer is dropped
  const state = S.fromQuery(location.search);
  if (!facets.lines.some(l => l.value === state.line)) state.line = '';
  if (!facets.places.some(p => p.value === state.place)) state.place = '';
  if (!facets.people.includes(state.person) || !name(state.person)) state.person = '';
  if (!range) state.from = state.to = null;
  if (!mine) state.all = false;
  if (!facets.epochs.some(e => e.value === state.epoch)) state.epoch = '';
  if (!facets.eras) state.noEras = false;

  /* ---------- filters ---------- */

  // a row of chips; one of them can be pressed, pressing it again lets go
  function chips(el, options, key, { sticky } = {}) {
    const draw = () => el.replaceChildren(...options.map(o => h('button', {
      type: 'button', class: 'gs-chip', 'aria-pressed': String(state[key] === o.value),
      onclick: () => { state[key] = state[key] === o.value && !sticky ? '' : o.value; update(); },
    }, o.label, o.count != null ? h('span', {}, num.format(o.count)) : null)));
    el.hidden = options.length < 2 && !sticky;
    return draw;
  }
  const own = mine ? S.chosen(all, {}, mine).length : 0;
  const whose = chips($('gs-whose'), [
    { value: false, label: t('My stories'), count: own },
    { value: true, label: t('All stories'), count: all.length },
  ], 'all', { sticky: true });
  // (nothing to choose when every story is one of the member's own)
  $('gs-whose').hidden = !mine || own === all.length;
  const redraw = [
    whose,
    chips($('gs-lines'), facets.lines.map(l => ({ value: l.value, label: l.value, count: l.count })), 'line'),
    chips($('gs-kinds'), facets.kinds.map(k => ({ value: k.value, label: KIND[k.value], count: k.count })), 'kind'),
    chips($('gs-basis'), [
      { value: 'erinnert', label: t('Only memories'), count: facets.bases.erinnert },
      { value: 'belegt', label: t('Only what is on record'), count: facets.bases.belegt },
    ].filter(o => o.count > 0 && o.count < all.length), 'basis'),
    chips($('gs-sort'), [{ value: 'zeit', label: t('By time') }, { value: 'gewicht', label: t('The weightiest first') }], 'sort', { sticky: true }),
  ];

  // Person and place: a field with a list while nothing is chosen, the choice with a cross to let go of it.
  // The search forgives the way people type (the header search's: umlauts written out, a small typo).
  const suggest = window.PersonSuggest ? window.PersonSuggest.suggest
    : (items, q, { limit }) => items.filter(p => p.label.toLowerCase().includes(q.toLowerCase())).slice(0, limit);
  function choice(box, key, chosen, field) {
    const set = value => { state[key] = value; update(); };
    box.replaceChildren(state[key]
      ? h('span', { class: 'gs-picked' }, chosen,
        h('button', { type: 'button', 'aria-label': t('Remove %s', chosen), onclick: () => { set(''); box.querySelector('input')?.focus(); } }, '×'))
      : picker({ ...field, onPick: set }));
  }

  // who is in it: type a name, pick from the people the stories name
  const cast = facets.people.map(id => ({ id, label: name(id), life: RAW.people[id]?.life || '' })).filter(p => p.label);
  $('gs-person').hidden = !cast.length;
  const drawPerson = () => choice($('gs-person'), 'person', name(state.person), {
    label: t('Stories with this person'), placeholder: t('Who is in it?'),
    options: typed => [{ label: '', items: suggest(cast, typed, { limit: 6 }).map(p => ({ value: p.id, label: p.label, hint: p.life })) }],
  });

  // where it happened: the places by region and country; typing finds a place by its name, its region or its country
  const spots = facets.places.map(p => ({ id: p.value, label: p.value, aka: [p.region, p.land].filter(Boolean) }));
  $('gs-place').hidden = !spots.length;
  const drawPlace = () => choice($('gs-place'), 'place', state.place, {
    label: t('Where the story happened'), placeholder: t('Where does it happen?'), empty: t('No place fits.'), caret: true,
    options: typed => {
      const groups = S.placeGroups(facets.places, typed ? new Set(suggest(spots, typed, { limit: spots.length }).map(p => p.id)) : null);
      return groups.map(g => ({
        label: g.label || (groups.length > 1 ? t('Other places') : ''),
        items: g.places.map(p => ({ value: p.value, label: p.value, hint: num.format(p.count) })),
      }));
    },
  });

  // in which time: the epochs the stories name, the earliest first; those epochen.json knows with their years
  const known = new Map((RAW.epochs || []).map(e => [e.name, e]));
  const times = facets.epochs.map(e => ({ id: e.value, label: e.value, aka: [known.get(e.value)?.region].filter(Boolean), epoch: known.get(e.value) }))
    .sort((a, b) => (a.epoch?.von ?? Infinity) - (b.epoch?.von ?? Infinity) || a.label.localeCompare(b.label));
  // epochs of several regions wear their region's colour (a legend says which), and so does a picture of such a time
  const slots = S.regionSlots(RAW.epochs || []);
  const series = name => (slots.has(known.get(name)?.region) ? `gs-series-${slots.get(known.get(name).region)}` : '');
  $('gs-epoch').hidden = !times.length;
  const drawEpoch = () => choice($('gs-epoch'), 'epoch', state.epoch, {
    label: t('Stories of this time'), placeholder: t('Which time?'), empty: t('No time fits.'), caret: true,
    options: typed => {
      const keep = typed ? new Set(suggest(times, typed, { limit: times.length }).map(e => e.id)) : null;
      return [{ label: '', items: times.filter(e => !keep || keep.has(e.id)).map(e => ({ value: e.id, label: e.label, hint: e.epoch ? `${e.epoch.von}–${e.epoch.bis}` : '' })) }];
    },
  });

  // the pictures of the times: with the stories, or left out
  $('gs-eras').hidden = !facets.eras;
  const drawEras = () => $('gs-eras').replaceChildren(h('button', {
    type: 'button', class: 'gs-chip', 'aria-pressed': String(!state.noEras), onclick: () => { state.noEras = !state.noEras; update(); },
  }, t('Pictures of the times'), h('span', {}, num.format(facets.eras))));

  $('gs-reset').addEventListener('click', () => {
    Object.assign(state, { line: '', place: '', from: null, to: null, person: '', kind: '', basis: '', epoch: '' });
    update();
  });

  /* ---------- the time line ---------- */

  // years as places on the line: a year is the stretch from its first day to the next year's
  const first = range ? range.from : 0;
  const end = range ? range.to + 1 : 1;
  const at = year => `${(year - first) / (end - first) * 100}%`;
  const bars = new Map();
  const bands = new Map();
  const from = $('gs-from'), to = $('gs-to');

  if (range) {
    $('gs-time').hidden = false;
    const rows = S.lanes(all, Math.ceil((end - first) * 0.012));
    $('gs-bars').style.setProperty('--gs-rows', rows.count);
    $('gs-bars').replaceChildren(...rows.bars.map(({ story, lane }) => {
      const bar = h('a', { class: 'gs-bar', href: storyUrl(story), title: `${story.titel} (${S.span(story)})` });
      bar.style.left = at(story.zeit.von_jahr);
      bar.style.width = `calc(${at(story.zeit.bis_jahr + 1)} - ${at(story.zeit.von_jahr)})`;
      bar.style.setProperty('--gs-row', lane);
      bars.set(story.schluessel, bar);
      return bar;
    }));
    // the times as bands above the stories, only those a story names; a band is a button that narrows to its time
    const strip = S.epochLanes((RAW.epochs || []).filter(e => times.some(x => x.id === e.name)), first, end);
    if (strip.bands.length) {
      $('gs-epochs').hidden = false;
      $('gs-epochs').style.setProperty('--gs-rows', strip.count);
      $('gs-epochs').replaceChildren(...strip.bands.map(({ epoch, lane, from: start, to: stop }) => {
        const band = h('button', {
          type: 'button', class: `gs-epoch ${series(epoch.name)}`.trim(), 'aria-pressed': 'false',
          title: [`${epoch.name} ${epoch.von}–${epoch.bis}`, epoch.region, epoch.kurz].filter(Boolean).join(' \u00b7 '),
          onclick: () => { state.epoch = state.epoch === epoch.name ? '' : epoch.name; update(); },
        }, h('span', {}, epoch.name));
        band.style.left = at(start);
        band.style.width = `calc(${at(stop)} - ${at(start)})`;
        band.style.setProperty('--gs-row', lane);
        bands.set(epoch.name, band);
        return band;
      }));
      // the legend: only the regions whose epochs are on the line
      const shown = [...slots].filter(([region]) => strip.bands.some(b => b.epoch.region === region));
      $('gs-legend').hidden = shown.length < 2;
      $('gs-legend').replaceChildren(...shown.map(([region, slot]) => h('span', { class: `gs-legend-item gs-series-${slot}` }, h('i', { 'aria-hidden': 'true' }), region)));
    }
    // as many years under the line as there is room for
    $('gs-axis').replaceChildren(...S.ticks(first, range.to, Math.max(2, Math.floor($('gs-track').clientWidth / 90))).map(year => {
      const tick = h('span', {}, String(year));
      tick.style.left = at(year);
      return tick;
    }));
    // both handles move over the edges between years: from this edge on, up to that edge
    for (const input of [from, to]) { input.min = first; input.max = end; }
    from.addEventListener('input', () => {
      if (Number(from.value) >= Number(to.value)) from.value = Number(to.value) - 1;
      readRange();
    });
    to.addEventListener('input', () => {
      if (Number(to.value) <= Number(from.value)) to.value = Number(from.value) + 1;
      readRange();
    });
  }

  function readRange() {
    const a = Number(from.value), b = Number(to.value) - 1;
    const whole = a === first && b === range.to;
    state.from = whole ? null : a;
    state.to = whole ? null : b;
    update();
  }

  function drawRange() {
    if (!range) return;
    const a = Math.min(Math.max(state.from ?? first, first), range.to);
    const b = Math.min(Math.max(state.to ?? range.to, a), range.to);
    from.value = a;
    to.value = b + 1;
    from.setAttribute('aria-valuetext', String(a));
    to.setAttribute('aria-valuetext', String(b));
    const win = $('gs-window');
    win.style.left = at(a);
    win.style.right = `calc(100% - ${at(b + 1)})`;
    win.classList.toggle('is-whole', state.from == null && state.to == null);
  }

  /* ---------- the tiles ---------- */

  // a tile: the story's number in the order of time, its picture and its opening; `query` keeps the choices in its address
  function tile(s, number, query) {
    const mark = S.mark(s.grundlage);
    const lines = s.linien || [];
    const era = S.isEra(s);
    // a picture of a time wears the colour of its time's region
    const tint = era ? s.epochen.map(series).find(Boolean) || '' : '';
    return h('li', { class: era ? `gs-tile gs-tile-era ${tint}`.trim() : 'gs-tile' },
      h('a', { class: 'gs-tile-link', href: storyUrl(s) + query },
        pictureUrl(s) ? h('img', { class: 'gs-tile-pic', src: pictureUrl(s), alt: s.bild.text || '', title: s.bild.text || null, loading: 'lazy' }) : null,
        h('span', { class: 'gs-tile-body' },
          h('span', { class: 'gs-tile-meta' },
            h('span', { class: 'gs-tile-number' }, num.format(number)),
            [KIND[s.art], era ? s.epochen.join(', ') : '', S.span(s)].filter(Boolean).join(' · '),
            mark ? bubble(mark, s.herkunft || BASIS[s.grundlage]) : null,
            STATE[s.status] ? h('span', { class: 'gs-state' }, STATE[s.status]) : null),
          h('span', { class: 'gs-tile-title' }, s.titel),
          s.untertitel ? h('span', { class: 'gs-tile-sub' }, s.untertitel) : null,
          s.kurz ? h('span', { class: 'gs-tile-short' }, s.kurz) : null,
          lines.length ? h('span', { class: 'gs-tile-lines' }, ...lines.map(l => h('span', {}, l))) : null)));
  }

  function count(shown) {
    if (shown === all.length) return shown === 1 ? t('One story') : t('%s stories', num.format(shown));
    return t('%s of %s stories', num.format(shown), num.format(all.length));
  }

  /* ---------- the map of all places ---------- */

  let overview = null, overviewTimer = 0;
  // (a moment after the last change: the slider changes the choice many times a second)
  function drawOverview(order, query) {
    if (!RAW.leaflet || !canDraw()) return;
    clearTimeout(overviewTimer);
    overviewTimer = setTimeout(() => {
      const points = S.mapPoints(order);
      if (overview) { overview.remove(); overview = null; }
      $('gs-overview').hidden = !points.length;
      if (!points.length) return;
      overview = map($('gs-overview-map'), points, RAW.leaflet, {
        maxZoom: 9, more: p => h('a', { href: storyUrl(p.story) + query }, `${num.format(p.nummer)} \u00b7 ${p.story.titel}`),
      });
    }, 150);
  }

  function update() {
    const order = S.reading(all, state, mine);
    const place = new Map(order.map((s, i) => [s.schluessel, i + 1]));
    // by time the tiles lie in the order to read them; by weight, the weightiest first
    const shown = state.sort === 'zeit' ? order : S.sort(order, state.sort);
    // a story's address carries the choices, so reading goes on among the stories shown
    const choices = S.toQuery(state, { sort: false });
    const query = choices ? `?${choices}` : '';
    for (const [key, bar] of bars) {
      bar.classList.toggle('is-off', !place.has(key));
      bar.href = storyUrl({ schluessel: key }) + query;
    }
    $('gs-read').hidden = !order.length;
    if (order.length) $('gs-read').href = storyUrl(order[0]) + query;
    drawOverview(order, query);
    for (const draw of redraw) draw();
    drawPerson();
    drawPlace();
    drawEpoch();
    drawEras();
    for (const [name, band] of bands) band.setAttribute('aria-pressed', String(state.epoch === name));
    drawRange();

    const narrowed = Boolean(state.line || state.place || state.person || state.kind || state.basis || state.epoch || state.from != null || state.to != null);
    $('gs-reset').hidden = !narrowed;
    const years = state.from != null || state.to != null ? S.span({ zeit: { von_jahr: state.from ?? first, bis_jahr: state.to ?? range.to } }) : '';
    $('gs-count').textContent = all.length ? [count(shown.length), years].filter(Boolean).join(' \u00b7 ') : '';
    $('gs-tiles').replaceChildren(...(shown.length ? shown.map(s => tile(s, place.get(s.schluessel), query))
      : [h('li', { class: 'gs-empty' }, all.length ? t('No story fits these filters.') : t('There are no stories for you to read yet.'))]));

    try {
      const query = S.toQuery(state);
      history.replaceState(null, '', location.pathname + (query ? `?${query}` : '') + location.hash);
    } catch (e) { /* previews may forbid it */ }
  }

  if (!all.length) document.querySelector('.gs-filters').hidden = true;
  update();
})();
