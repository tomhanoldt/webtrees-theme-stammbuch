/*
 * Personen: the list filters while you type or click, nothing to send. The
 * filter itself is the Stammbaum's (graph.js makeFilter), so both find the
 * same people. Everything built from person data goes through h(), which
 * only ever sets text, never HTML.
 */
(() => {
  'use strict';

  const G = window.LupeGraph;
  const RAW = JSON.parse(document.getElementById('pz-data').textContent);
  const model = G.buildModel(RAW);
  const $ = id => document.getElementById(id);

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) {
      const v = attrs[k];
      if (v === false || v == null) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids) if (kid != null && kid !== false) e.append(kid);
    return e;
  }

  const personUrl = id => RAW.urls.person.replace('__XREF__', encodeURIComponent(id));
  const shortPlace = s => (s || '').split(',')[0].trim();
  const T = RAW.i18n || {};
  // the module sends its texts with "%%" already turned into "%"; a text it lacks keeps its "%%"
  const t = (s, ...a) => { let i = 0; return (s in T ? T[s] : s.replace(/%%/g, "%")).replace(/%s/g, () => a[i++]); };
  const num = new Intl.NumberFormat(RAW.lang || undefined);
  // "19." in German, "19th" in English
  // (the nth century: German writes a dot, English an ending, any other language the number as it is)
  const ordinal = n => {
    if (/^de/i.test(RAW.lang || '')) return `${n}.`;
    if (!/^en/i.test(RAW.lang || '')) return String(n);
    const s = (n % 100 >= 11 && n % 100 <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th';
    return `${n}${s}`;
  };

  // private people have no name to list; they are only counted
  const everyone = G.nameIndex(model);
  const people = everyone.filter(p => !p.private);
  const hidden = everyone.length - people.length;

  /* ---------- filters ---------- */

  const params = new URLSearchParams(location.search);
  const state = { text: params.get('q') || '', living: '', century: null };

  function chips(el, options, get, set) {
    const draw = () => el.replaceChildren(...options.map(o => h('button', {
      type: 'button', class: 'pz-chip', 'aria-pressed': String(get() === o.value),
      onclick: () => { set(get() === o.value ? o.none : o.value); draw(); update(); },
    }, o.label, o.count != null ? h('span', {}, num.format(o.count)) : null)));
    draw();
  }
  chips($('pz-living'), [
    { label: t('Living people'), value: 'alive', none: '' },
    { label: t('Deceased'), value: 'dead', none: '' },
  ], () => state.living, v => { state.living = v; });
  chips($('pz-century'), G.centuriesOf(model).map(c => ({ label: t('%s century', ordinal(c.from / 100 + 1)), value: c.from, none: null, count: c.count })),
    () => state.century, v => { state.century = v; });

  /* ---------- the list, by the first letter of the surname ---------- */

  // unknown surnames ("@N.N.", empty) go into their own group at the end
  const NO_NAME = t('Without surname');
  const letterOf = p => {
    const first = G.normalize(p.surname || '').charAt(0);
    return /[a-z]/.test(first) ? first.toUpperCase() : NO_NAME;
  };

  function card(p) {
    const sub = [G.lifespan(p), shortPlace(p.birth?.place), p.job].filter(Boolean);
    return h('li', { class: 'pz-card' },
      h('a', { class: 'pz-card-main', href: personUrl(p.id) },
        h('span', { class: `pz-sex pz-sex-${(p.sex || 'U').toLowerCase()}`, 'aria-hidden': 'true' }),
        h('span', { class: 'pz-name' }, p.label),
        sub.length ? h('span', { class: 'pz-sub' }, sub.join(' · ')) : null),
      p.url ? h('a', { class: 'pz-file', href: p.url, title: t('Everything on record in webtrees') }, t('Full record')) : null);
  }

  function update() {
    const century = state.century;
    const test = G.makeFilter({
      text: state.text, living: state.living,
      yearFrom: century, yearTo: century == null ? null : century + 99,
    });
    const shown = people.filter(p => test(p, {}));
    const groups = new Map();
    for (const p of shown) {
      const l = letterOf(p);
      if (!groups.has(l)) groups.set(l, []);
      groups.get(l).push(p);
    }
    $('pz-count').textContent = shown.length === people.length
      ? t('%s people', num.format(people.length)) + (hidden ? t(', plus %s protected without names', num.format(hidden)) : '')
      : t('%s of %s people', num.format(shown.length), num.format(people.length));
    const ordered = [...groups].sort((x, y) => (x[0] === NO_NAME) - (y[0] === NO_NAME));
    $('pz-list').replaceChildren(...(shown.length ? ordered.map(([letter, list]) =>
      h('section', { class: 'pz-group', 'aria-label': letter },
        h('h3', { class: 'pz-letter' }, letter),
        h('ul', { class: 'pz-cards' }, ...list.map(card))))
      : [h('p', { class: 'pz-empty' }, t('Nobody fits this search. Fewer words or another filter will help.'))]));
    try {
      const u = new URL(location.href);
      if (state.text) u.searchParams.set('q', state.text); else u.searchParams.delete('q');
      history.replaceState(null, '', u.pathname + u.search + u.hash); // the tab (#gedenktage) stays
    } catch (e) { /* previews may forbid it */ }
  }

  const q = $('pz-q');
  q.value = state.text;
  q.addEventListener('input', () => { state.text = q.value; update(); });
  update();

  /* ---------- pictures ---------- */

  // a picture opens in the site's viewer (the theme's lightbox.js), with the way to its record
  const files = Object.values(RAW.media || {}).flatMap(m => m.files.map(f => ({ f, m })));
  $('pz-tab-media').append(' ', h('span', { class: 'pz-tab-n' }, num.format(files.length)));
  $('pz-gallery').replaceChildren(...(files.length ? files.map(({ f, m }) => (f.video
    // a video of YouTube or Vimeo: the theme's sign for one; a click plays it (lightbox.js)
    ? h('button', { type: 'button', class: 'pz-thumb', 'data-video': f.video, 'data-video-title': f.title }, h('i', { class: 'fb-play', 'aria-hidden': 'true' }), h('span', {}, f.title))
    : f.image && f.thumb
    ? h('button', { type: 'button', class: 'pz-thumb', 'data-lightbox': f.full, 'data-lightbox-original': f.original, 'data-lightbox-title': f.title,
      'data-lightbox-more-href': m.url || null, 'data-lightbox-more-label': m.url ? t('Go to the media object') : null },
      h('img', { src: f.thumb, alt: '', loading: 'lazy' }), h('span', {}, f.title))
    : h('a', { class: 'pz-thumb pz-doc', href: f.full || m.url, target: '_blank', rel: 'noopener' },
      h('b', {}, f.type || t('Document')), h('span', {}, f.title))))
    : [h('p', { class: 'pz-empty' }, t('No pictures yet.'))]));

  /* ---------- what is new: the imports' notes, the member's own tree first ---------- */

  const own = window.TreeUpdates.kin(model, RAW.myself);
  const news = { mine: own.size > 0 };
  function drawNews() {
    const all = RAW.updates || [];
    const shown = news.mine ? window.TreeUpdates.mine(all, own) : all;
    const chip = (label, on) => h('button', { type: 'button', class: 'pz-chip', 'aria-pressed': String(news.mine === on), onclick: () => { news.mine = on; drawNews(); } }, label);
    $('pz-news-whose').hidden = !own.size;
    $('pz-news-whose').replaceChildren(chip(t('My family tree'), true), chip(t('The whole family'), false));
    window.TreeNews.draw($('pz-news-list'), shown.slice(0, 100), { names: id => model.people.get(id)?.label || '', personUrl, t, lang: RAW.lang });
    if (!shown.length) $('pz-news-list').replaceChildren(h('li', { class: 'pz-empty' }, t('Nothing new here yet. What the research adds shows up after its next import.')));
  }
  drawNews();

  /* ---------- tabs (WAI-ARIA: arrow keys move between them) ---------- */

  // People, Pictures and (with their modules) Anniversaries and Statistics; the address
  // keeps the tab (#bilder, #neu, #gedenktage, #statistik), so links and reloads land there
  const tabs = [$('pz-tab-people'), $('pz-tab-media'), $('pz-tab-news'), $('pz-tab-days'), $('pz-tab-stats')].filter(Boolean);
  const HASH = { 'pz-tab-people': '', 'pz-tab-media': '#bilder', 'pz-tab-news': '#neu', 'pz-tab-days': '#gedenktage', 'pz-tab-stats': '#statistik' };
  function select(tab, remember = true) {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute('aria-controls')).hidden = !on;
    }
    if (remember) try { history.replaceState(null, '', location.pathname + location.search + HASH[tab.id]); } catch (e) { /* a page opened from a folder may be refused */ }
  }
  const start = tabs.find(tb => HASH[tb.id] && HASH[tb.id] === location.hash);
  if (start) select(start, false);
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', e => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      const next = tabs[(i + step + tabs.length) % tabs.length];
      select(next);
      next.focus();
    });
  });
})();
