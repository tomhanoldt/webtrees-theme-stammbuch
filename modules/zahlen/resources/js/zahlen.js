/*
 * Family in numbers: fills the page outline (views/page.phtml) or the home
 * page block (views/home.phtml) with the figures from stats.js; each part is
 * drawn only when its element is there. Charts are plain SVG and HTML;
 * everything built from person data goes through h()/sv(), which only ever
 * set text, never HTML.
 */
(() => {
  'use strict';

  const RAW = JSON.parse(document.getElementById('fz-data').textContent);
  // as a part of another page: that page has the people and families already (RAW.tree: its data element)
  if (RAW.tree) {
    const host = JSON.parse(document.getElementById(RAW.tree).textContent);
    Object.assign(RAW, { people: host.people, families: host.families });
  }
  const S = window.FamilyStats.familyStats(RAW);

  const $ = id => document.getElementById(id);
  const root = $('fz'), tip = $('fz-tip');
  const SVGNS = 'http://www.w3.org/2000/svg';
  const LANG = RAW.lang || 'en';
  const num = new Intl.NumberFormat(LANG);
  const n = v => num.format(v);
  // texts in the page's language (resources/lang/<language>.json, handed over by the module)
  const T = RAW.i18n || {};
  // the module sends its texts with "%%" already turned into "%"; a text it lacks keeps its "%%"
  const t = (s, ...a) => { let i = 0; return (s in T ? T[s] : s.replace(/%%/g, "%")).replace(/%s/g, () => a[i++]); };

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
  const sv = (tag, attrs, ...kids) => make(SVGNS, tag, attrs, kids);

  const personUrl = id => RAW.urls.person.replace('__XREF__', encodeURIComponent(id));
  const labelOf = id => RAW.people.find(p => p.id === id)?.label || id;
  const years = v => (v === 1 ? t('%s year', n(v)) : t('%s years', n(v)));

  /* ---------- tooltip ---------- */

  function showTip(event, title, text) {
    tip.replaceChildren(h('strong', {}, title), h('span', {}, text));
    tip.hidden = false;
    const box = root.getBoundingClientRect();
    const x = event.clientX - box.left, y = event.clientY - box.top;
    const w = tip.offsetWidth;
    tip.style.left = Math.min(Math.max(8, x - w / 2), box.width - w - 8) + 'px';
    tip.style.top = (y - tip.offsetHeight - 14) + 'px';
  }
  const hideTip = () => { tip.hidden = true; };

  /* ---------- the headline and the tiles ---------- */

  function lead() {
    const parts = [S.people === 1 ? t('%s person', n(S.people)) : t('%s people', n(S.people))];
    if (S.span) parts.push(t('%s years of family history', n(S.span.to - S.span.from)));
    if (S.places) parts.push(S.places === 1 ? t('%s place', n(S.places)) : t('%s places', n(S.places)));
    $('fz-lead').textContent = parts.join(', ') + '.';
  }

  // data-keys on the element picks the tiles and their order; without it, all
  function tiles(el) {
    const all = {
      people: [t('People'), n(S.people)],
      families: [t('Families'), n(S.families)],
      span: S.span ? [t('Time span'), `${S.span.from}–${S.span.to}`] : null,
      places: [t('Places'), n(S.places)],
      // what the tree rests on, rather than an average that says little
      proofs: S.proofs.citations ? [t('Proofs'), n(S.proofs.citations)] : null,
      media: S.media ? [t('Photos and documents'), n(S.media)] : null,
      age: S.ages.average != null ? [t('Average age'), years(S.ages.average)] : null,
      children: S.children.average != null ? [t('Children per family'), n(S.children.average)] : null,
    };
    const keys = el.dataset.keys ? el.dataset.keys.split(',') : Object.keys(all);
    el.replaceChildren(...keys.map(k => all[k]).filter(Boolean).map(([label, value]) =>
      h('div', { class: 'fz-tile' }, h('dt', {}, label), h('dd', {}, value))));
  }

  /* ---------- anniversaries ---------- */

  const WHAT = { birth: t('born'), marriage: t('married'), death: t('died') };
  const monthDay = new Intl.DateTimeFormat(LANG, { day: 'numeric', month: 'long', timeZone: 'UTC' });

  function days(el) {
    const now = new Date();
    const today = { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
    const list = window.FamilyStats.anniversaries(RAW, today, Number(el.dataset.days || 30))
      .slice(0, Number(el.dataset.limit || 100));
    if (!list.length) {
      el.replaceChildren(h('li', { class: 'fz-empty' }, t('No anniversaries in this period.')));
      return;
    }
    const when = a => a.inDays === 0 ? t('Today') : a.inDays === 1 ? t('Tomorrow')
      : monthDay.format(Date.UTC(2000, Number(a.day.slice(0, 2)) - 1, Number(a.day.slice(3))));
    el.replaceChildren(...list.map(a => h('li', { class: a.inDays === 0 ? 'fz-today' : null },
      h('span', { class: 'fz-day' }, when(a)),
      h('span', { class: 'fz-day-who' },
        ...a.ids.flatMap((id, i) => [i ? ` ${t('and')} ` : null, h('a', { href: personUrl(id) }, labelOf(id))]),
        h('span', { class: 'fz-day-what' }, a.years === 1
          ? t('%s %s, a year ago', WHAT[a.kind], a.year)
          : t('%s %s, %s years ago', WHAT[a.kind], a.year, n(a.years)))))));
  }

  /* ---------- person search: picks someone, opens the Stammbaum ---------- */

  function find(input) {
    const choices = window.LupeGraph.anchorChoices(window.LupeGraph.buildModel({ people: RAW.people, families: RAW.families }));
    const ids = new Map(choices.map(c => [c.text, c.id]));
    $('fz-names').append(...choices.map(c => h('option', { value: c.text })));
    const go = () => { const id = ids.get(input.value.trim()); if (id) location.href = personUrl(id); };
    input.addEventListener('input', go);
    input.addEventListener('change', go);
  }

  /* ---------- column chart: one series, values over ordered bands ---------- */

  // clean steps for the y axis: 1, 2, 5 times a power of ten
  function ticks(max) {
    if (max <= 0) return [0];
    const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw);
    const out = [];
    for (let v = 0; v <= max + step / 2; v += step) out.push(v);
    return out;
  }

  function columns(el, data, { label, unit, every = 1 }) {
    // the full page offers the values as a table too; the home page links there
    const table = el.dataset.table === 'no' ? null : h('details', { class: 'fz-table' }, h('summary', {}, t('As a table')),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, label), h('th', { scope: 'col' }, unit))),
        h('tbody', {}, ...data.map(d => h('tr', {}, h('th', { scope: 'row' }, d.label), h('td', {}, n(d.value)))))));
    const box = h('div', { class: 'fz-plot' });
    el.replaceChildren(...[box, table].filter(Boolean));
    if (!data.length) { box.append(h('p', { class: 'fz-empty' }, t('No information.'))); return; }

    const draw = () => {
      const W = box.clientWidth, H = 220, L = 34, R = 8, T = 22, B = 26;
      if (!W) return;
      const max = Math.max(...data.map(d => d.value));
      const yt = ticks(max), top = yt[yt.length - 1] || 1;
      const band = (W - L - R) / data.length, bw = Math.max(2, Math.min(24, band - 2));
      const y = v => T + (H - T - B) * (1 - v / top);
      const best = data.reduce((b, d, i) => (d.value > data[b].value ? i : b), 0);
      const svg = sv('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img',
        'aria-label': `${label}: ${data.map(d => `${d.label} ${d.value}`).join(', ')}` });
      for (const v of yt) {
        svg.append(sv('line', { class: v ? 'fz-grid' : 'fz-base', x1: L, x2: W - R, y1: y(v), y2: y(v) }),
          sv('text', { class: 'fz-tick', x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, n(v)));
      }
      data.forEach((d, i) => {
        const cx = L + band * (i + 0.5), x = cx - bw / 2, yv = y(d.value), base = y(0);
        const g = sv('g', { class: 'fz-col' });
        if (d.value > 0) {
          const r = Math.min(4, bw / 2, base - yv);
          g.append(sv('path', { class: 'fz-bar', d: `M${x},${base}V${yv + r}Q${x},${yv} ${x + r},${yv}H${x + bw - r}Q${x + bw},${yv} ${x + bw},${yv + r}V${base}Z` }));
        }
        if (i % every === 0) g.append(sv('text', { class: 'fz-tick', x: cx, y: H - 8, 'text-anchor': 'middle' }, d.label));
        if (i === best) g.append(sv('text', { class: 'fz-value', x: cx, y: yv - 6, 'text-anchor': 'middle' }, n(d.value)));
        // the whole band answers the pointer, not just the thin bar
        g.append(sv('rect', { class: 'fz-hit', x: L + band * i, y: T, width: band, height: H - T - B,
          onpointermove: e => { g.classList.add('on'); showTip(e, d.label, `${n(d.value)} ${unit}`); },
          onpointerleave: () => { g.classList.remove('on'); hideTip(); } }));
        svg.append(g);
      });
      box.replaceChildren(svg);
    };
    draw();
    new ResizeObserver(draw).observe(box);
  }

  /* ---------- ranked bars: HTML, every value written out ---------- */

  function ranked(el, list, unit) {
    if (!list.length) { el.replaceChildren(h('p', { class: 'fz-empty' }, t('No information.'))); return; }
    const max = list[0].count;
    el.replaceChildren(h('ol', { class: 'fz-rank' }, ...list.map(r => h('li', {},
      h('span', { class: 'fz-rank-name' }, r.name),
      h('span', { class: 'fz-rank-track', 'aria-hidden': 'true' },
        h('span', { class: 'fz-rank-bar', style: `width:${(r.count / max * 100).toFixed(1)}%` })),
      h('span', { class: 'fz-rank-n', title: `${n(r.count)} ${unit}` }, n(r.count))))));
  }

  /* ---------- men and women: one whole, split into parts ---------- */

  function sexes() {
    const parts = [['m', t('Men'), S.sex.M], ['f', t('Women'), S.sex.F], ['u', t('Unknown'), S.sex.U]].filter(p => p[2] > 0);
    const total = parts.reduce((s, p) => s + p[2], 0);
    const el = $('fz-sexes');
    if (!total) { el.replaceChildren(); return; }
    const share = new Intl.NumberFormat(LANG, { style: 'percent' });
    const pct = v => share.format(v / total);
    el.replaceChildren(
      h('div', { class: 'fz-seg', role: 'img', 'aria-label': parts.map(([, name, v]) => `${name} ${v} (${pct(v)})`).join(', ') },
        ...parts.map(([k, name, v]) => h('span', {
          class: `fz-seg-part fz-${k}`, style: `flex-grow:${v}`,
          onpointermove: e => showTip(e, name, `${n(v)} · ${pct(v)}`), onpointerleave: hideTip,
        }, v / total > 0.08 ? pct(v) : ''))),
      h('ul', { class: 'fz-legend' }, ...parts.map(([k, name, v]) =>
        h('li', {}, h('i', { class: `fz-${k}`, 'aria-hidden': 'true' }), `${name} `, h('span', {}, n(v))))));
  }

  /* ---------- the oldest ---------- */

  function oldest() {
    const a = S.ages;
    $('fz-age-sub').textContent = a.count
      ? t('Age at death in ten-year bands, of %s people with a year of birth and death', n(a.count))
      : t('Nobody has a known year of birth and death.');
    if (!a.count) { $('fz-oldest').replaceChildren(); return; }
    const avg = [[t('Average, men'), a.averageBySex.M], [t('Average, women'), a.averageBySex.F]].filter(x => x[1] != null);
    $('fz-oldest').replaceChildren(
      h('h4', { class: 'fz-h4' }, t('The oldest')),
      h('ol', { class: 'fz-people' }, ...a.oldest.map(o => h('li', {},
        h('a', { href: personUrl(o.id) }, o.label),
        h('span', {}, `${years(o.age)} · ${o.birth}–${o.death}`)))),
      avg.length ? h('dl', { class: 'fz-avg' }, ...avg.map(([who, v]) =>
        h('div', {}, h('dt', {}, who), h('dd', {}, years(v))))) : null,
    );
  }

  function foot() {
    const notes = [t('Ages from the years of birth and death, accurate to a year.')];
    if (S.hidden) notes.unshift(S.hidden === 1 ? t('%s protected person counts only in the total.', n(S.hidden)) : t('%s protected people count only in the total.', n(S.hidden)));
    $('fz-foot').textContent = notes.join(' ');
  }

  // the signed-in member's own edits, waiting for the research repo
  function mine(el) {
    const list = RAW.pending?.mine || [];
    if (!list.length) return;
    const when = new Intl.DateTimeFormat(LANG, { day: 'numeric', month: 'long' });
    el.hidden = false;
    el.replaceChildren(
      h('strong', {}, list.length === 1 ? t('Your change is being checked.') : t('Your %s changes are being checked.', n(list.length))),
      h('span', {}, ` ${t('Only sourced details appear here: once they are sourced, they appear in the family tree:')} `),
      ...list.flatMap((c, i) => [i ? ', ' : null, h('a', { href: personUrl(c.xref) }, labelOf(c.xref)),
        ` (${when.format(new Date(c.time.replace(' ', 'T')))})`]));
  }

  // each part only where the page has a place for it
  const part = (id, draw) => { const el = $(id); if (el) draw(el); };
  const decades = S.birthsByDecade;
  part('fz-lead', lead);
  part('fz-mine', mine);
  part('fz-tiles', tiles);
  part('fz-find', find);
  part('fz-days', days);
  part('fz-births', el => columns(el, decades.map(d => ({ label: String(d.decade), value: d.count })),
    { label: t('Decade'), unit: t('births'), every: Math.max(1, Math.ceil(decades.length / 8)) }));
  part('fz-oldest', oldest);
  part('fz-ages', el => columns(el, S.ages.bands.map(b => ({ label: `${b.from}–${b.to}`, value: b.count })),
    { label: t('Age'), unit: t('people'), every: Math.max(1, Math.ceil(S.ages.bands.length / 6)) }));
  part('fz-sexes', sexes);
  part('fz-surnames', el => ranked(el, S.surnames, t('persons')));
  part('fz-given-m', el => ranked(el, S.givenNames.M, t('men')));
  part('fz-given-f', el => ranked(el, S.givenNames.F, t('women')));
  part('fz-jobs', el => ranked(el, S.occupations, t('persons')));
  part('fz-places', el => ranked(el, S.birthPlaces, t('births')));
  part('fz-foot', foot);
})();
