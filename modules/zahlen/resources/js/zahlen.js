/*
 * Familie in Zahlen: fills the page outline (views/page.phtml) or the home
 * page block (views/home.phtml) with the figures from stats.js; each part is
 * drawn only when its element is there. Charts are plain SVG and HTML;
 * everything built from person data goes through h()/sv(), which only ever
 * set text, never HTML.
 */
(() => {
  'use strict';

  const RAW = JSON.parse(document.getElementById('fz-data').textContent);
  const S = window.FamilyStats.familyStats(RAW);

  const $ = id => document.getElementById(id);
  const root = $('fz'), tip = $('fz-tip');
  const SVGNS = 'http://www.w3.org/2000/svg';
  const num = new Intl.NumberFormat('de-DE');
  const n = v => num.format(v);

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
  const years = v => `${v} ${v === 1 ? 'Jahr' : 'Jahre'}`;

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
    const parts = [`${n(S.people)} Menschen`];
    if (S.span) parts.push(`${n(S.span.to - S.span.from)} Jahre Familiengeschichte`);
    if (S.places) parts.push(`${n(S.places)} Orte`);
    $('fz-lead').textContent = parts.join(', ') + '.';
  }

  // data-keys on the element picks the tiles and their order; without it, all
  function tiles(el) {
    const all = {
      people: ['Personen', n(S.people)],
      families: ['Familien', n(S.families)],
      span: S.span ? ['Zeitraum', `${S.span.from}–${S.span.to}`] : null,
      places: ['Orte', n(S.places)],
      age: S.ages.average != null ? ['Durchschnittsalter', years(S.ages.average)] : null,
      children: S.children.average != null ? ['Kinder je Familie', String(S.children.average).replace('.', ',')] : null,
    };
    const keys = el.dataset.keys ? el.dataset.keys.split(',') : Object.keys(all);
    el.replaceChildren(...keys.map(k => all[k]).filter(Boolean).map(([label, value]) =>
      h('div', { class: 'fz-tile' }, h('dt', {}, label), h('dd', {}, value))));
  }

  /* ---------- anniversaries ---------- */

  const WHAT = { birth: 'geboren', marriage: 'geheiratet', death: 'gestorben' };
  const monthDay = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', timeZone: 'UTC' });

  function days(el) {
    const now = new Date();
    const today = { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
    const list = window.FamilyStats.anniversaries(RAW, today, Number(el.dataset.days || 30))
      .slice(0, Number(el.dataset.limit || 100));
    if (!list.length) {
      el.replaceChildren(h('li', { class: 'fz-empty' }, 'In dieser Zeit liegen keine Gedenktage.'));
      return;
    }
    const when = a => a.inDays === 0 ? 'Heute' : a.inDays === 1 ? 'Morgen'
      : monthDay.format(Date.UTC(2000, Number(a.day.slice(0, 2)) - 1, Number(a.day.slice(3))));
    el.replaceChildren(...list.map(a => h('li', { class: a.inDays === 0 ? 'fz-today' : null },
      h('span', { class: 'fz-day' }, when(a)),
      h('span', { class: 'fz-day-who' },
        ...a.ids.flatMap((id, i) => [i ? ' und ' : null, h('a', { href: personUrl(id) }, labelOf(id))]),
        h('span', { class: 'fz-day-what' }, `${WHAT[a.kind]} ${a.year}, vor ${a.years === 1 ? 'einem Jahr' : `${n(a.years)} Jahren`}`)))));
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
    const table = el.dataset.table === 'no' ? null : h('details', { class: 'fz-table' }, h('summary', {}, 'Als Tabelle'),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, label), h('th', { scope: 'col' }, unit))),
        h('tbody', {}, ...data.map(d => h('tr', {}, h('th', { scope: 'row' }, d.label), h('td', {}, n(d.value)))))));
    const box = h('div', { class: 'fz-plot' });
    el.replaceChildren(...[box, table].filter(Boolean));
    if (!data.length) { box.append(h('p', { class: 'fz-empty' }, 'Keine Angaben.')); return; }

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
    if (!list.length) { el.replaceChildren(h('p', { class: 'fz-empty' }, 'Keine Angaben.')); return; }
    const max = list[0].count;
    el.replaceChildren(h('ol', { class: 'fz-rank' }, ...list.map(r => h('li', {},
      h('span', { class: 'fz-rank-name' }, r.name),
      h('span', { class: 'fz-rank-track', 'aria-hidden': 'true' },
        h('span', { class: 'fz-rank-bar', style: `width:${(r.count / max * 100).toFixed(1)}%` })),
      h('span', { class: 'fz-rank-n', title: `${n(r.count)} ${unit}` }, n(r.count))))));
  }

  /* ---------- men and women: one whole, split into parts ---------- */

  function sexes() {
    const parts = [['m', 'Männer', S.sex.M], ['f', 'Frauen', S.sex.F], ['u', 'Unbekannt', S.sex.U]].filter(p => p[2] > 0);
    const total = parts.reduce((s, p) => s + p[2], 0);
    const el = $('fz-sexes');
    if (!total) { el.replaceChildren(); return; }
    const pct = v => Math.round(v / total * 100) + ' %';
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
      ? `Alter beim Tod in Zehnerjahren, von ${n(a.count)} Menschen mit Geburts- und Sterbejahr`
      : 'Für niemanden sind Geburts- und Sterbejahr bekannt.';
    if (!a.count) { $('fz-oldest').replaceChildren(); return; }
    const avg = [['Männer', a.averageBySex.M], ['Frauen', a.averageBySex.F]].filter(x => x[1] != null);
    $('fz-oldest').replaceChildren(
      h('h4', { class: 'fz-h4' }, 'Die Ältesten'),
      h('ol', { class: 'fz-people' }, ...a.oldest.map(o => h('li', {},
        h('a', { href: personUrl(o.id) }, o.label),
        h('span', {}, `${years(o.age)} · ${o.birth}–${o.death}`)))),
      avg.length ? h('dl', { class: 'fz-avg' }, ...avg.map(([who, v]) =>
        h('div', {}, h('dt', {}, `Durchschnitt ${who}`), h('dd', {}, years(v))))) : null,
    );
  }

  function foot() {
    const notes = ['Alter aus Geburts- und Sterbejahr, auf ein Jahr genau.'];
    if (S.hidden) notes.unshift(`${n(S.hidden)} geschützte Personen zählen nur in der Gesamtzahl mit.`);
    $('fz-foot').textContent = notes.join(' ');
  }

  // the signed-in member's own edits, waiting for the research repo
  function mine(el) {
    const list = RAW.pending?.mine || [];
    if (!list.length) return;
    const when = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long' });
    el.hidden = false;
    el.replaceChildren(
      h('strong', {}, list.length === 1 ? 'Deine Änderung wird geprüft.' : `Deine ${list.length} Änderungen werden geprüft.`),
      h('span', {}, ' Hier steht nur, was belegt ist: Sobald sie belegt sind, erscheinen sie im Stammbaum: '),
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
    { label: 'Jahrzehnt', unit: 'Geburten', every: Math.max(1, Math.ceil(decades.length / 8)) }));
  part('fz-oldest', oldest);
  part('fz-ages', el => columns(el, S.ages.bands.map(b => ({ label: `${b.from}–${b.to}`, value: b.count })),
    { label: 'Alter', unit: 'Menschen', every: Math.max(1, Math.ceil(S.ages.bands.length / 6)) }));
  part('fz-sexes', sexes);
  part('fz-surnames', el => ranked(el, S.surnames, 'Personen'));
  part('fz-given-m', el => ranked(el, S.givenNames.M, 'Männer'));
  part('fz-given-f', el => ranked(el, S.givenNames.F, 'Frauen'));
  part('fz-jobs', el => ranked(el, S.occupations, 'Personen'));
  part('fz-places', el => ranked(el, S.birthPlaces, 'Geburten'));
  part('fz-foot', foot);
})();
