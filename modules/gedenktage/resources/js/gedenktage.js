/*
 * Gedenktage: the anniversaries from stats.js, by month, filtered with one
 * click. Everything built from person data goes through h(), which only ever
 * sets text, never HTML.
 */
(() => {
  'use strict';

  const RAW = JSON.parse(document.getElementById('gt-data').textContent);
  // as a part of another page: that page has the people and families already (RAW.tree: its data element)
  if (RAW.tree) {
    const host = JSON.parse(document.getElementById(RAW.tree).textContent);
    Object.assign(RAW, { people: host.people, families: host.families });
  }
  const $ = id => document.getElementById(id);
  const people = new Map(RAW.people.map(p => [p.id, p]));
  const T = RAW.i18n || {};
  // the module sends its texts with "%%" already turned into "%"; a text it lacks keeps its "%%"
  const t = (s, ...a) => { let i = 0; return (s in T ? T[s] : s.replace(/%%/g, "%")).replace(/%s/g, () => a[i++]); };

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
  const now = new Date();
  const today = { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
  const dateOf = a => new Date(today.year, today.month - 1, today.day + a.inDays);
  const fmt = (o) => new Intl.DateTimeFormat(RAW.lang || undefined, o);
  const monthYear = fmt({ month: 'long', year: 'numeric' }), weekday = fmt({ weekday: 'short' }), full = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  // what the day is: someone alive turns an age, otherwise it is the n-th day
  function what(a) {
    if (a.kind === 'birth') return people.get(a.ids[0])?.dead ? t('birthday no. %s', a.years) : t('turns %s', a.years);
    if (a.kind === 'marriage') return t('wedding anniversary no. %s', a.years);
    return t('%s years since death', a.years);
  }

  const SINCE = { birth: year => t('born %s', year), marriage: year => t('married %s', year), death: year => t('died %s', year) };
  const KINDS = [['birth', t('Birthdays')], ['marriage', t('Wedding days')], ['death', t('Days of death')]];
  const RANGES = [[30, t('30 days')], [91, t('3 months')], [365, t('One year')]];
  const state = { kinds: new Set(KINDS.map(k => k[0])), days: 91 };

  function chip(label, pressed, onclick) {
    return h('button', { type: 'button', class: 'gt-chip', 'aria-pressed': String(pressed), onclick }, label);
  }
  function drawFilters() {
    $('gt-kinds').replaceChildren(...KINDS.map(([k, label]) => chip(label, state.kinds.has(k), () => {
      if (state.kinds.has(k) && state.kinds.size > 1) state.kinds.delete(k); else state.kinds.add(k);
      update();
    })));
    $('gt-range').replaceChildren(...RANGES.map(([d, label]) => chip(label, state.days === d, () => { state.days = d; update(); })));
  }

  function update() {
    drawFilters();
    const all = window.FamilyStats.anniversaries(RAW, today, 364);
    const todays = all.filter(a => a.inDays === 0).length;
    $('gt-lead').textContent = `${full.format(now)} · ${todays === 0 ? t('no anniversary today') : todays === 1 ? t('one anniversary today') : t('%s anniversaries today', todays)}`;

    const list = all.filter(a => a.inDays < state.days && state.kinds.has(a.kind));
    const months = new Map();
    for (const a of list) {
      const key = monthYear.format(dateOf(a));
      if (!months.has(key)) months.set(key, []);
      months.get(key).push(a);
    }
    $('gt-list').replaceChildren(...(list.length ? [...months].map(([month, items]) => h('section', { class: 'gt-month' },
      h('h3', { class: 'gt-month-h' }, month),
      h('ol', { class: 'gt-days' }, ...items.map(a => {
        const d = dateOf(a);
        return h('li', { class: a.inDays === 0 ? 'gt-today' : null },
          h('span', { class: 'gt-date' }, h('b', {}, String(d.getDate())), h('small', {}, a.inDays === 0 ? t('today') : weekday.format(d))),
          h('span', { class: 'gt-who' },
            ...a.ids.flatMap((id, i) => [i ? t(' and ') : null, h('a', { href: personUrl(id) }, people.get(id)?.label || id)]),
            h('span', { class: 'gt-what' }, `${what(a)} · ${SINCE[a.kind](a.year)}`)));
      }))))
      : [h('p', { class: 'gt-empty' }, t('No anniversaries in this period. A longer period shows more.'))]));
  }

  update();
})();
