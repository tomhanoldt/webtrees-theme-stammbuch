/*
 * A person's own page, section "Belege": how the link to the parents stands, the chains of
 * evidence, the sources with where they are cited and their facsimiles, the notes of the
 * research. The same marks as in the sheet beside the tree, drawn by the same script
 * (belege.js) from the same details (StammbuchData.load(): a request on the site, a file in a
 * static export). Here a person named in a text leads to their own page.
 */
(() => {
  'use strict';

  const el = document.getElementById('belege');
  const G = window.LupeGraph;
  if (!el || !G || !window.StammbuchBelege) return;
  const RAW = JSON.parse(document.getElementById('belege-data').textContent);
  const T = RAW.i18n || {};
  const t = (s, ...a) => { let i = 0; return (s in T ? T[s] : s.replace(/%%/g, '%')).replace(/%s/g, () => a[i++]); };

  // text only, never HTML: attributes as given, children appended as nodes or text
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) {
      const v = attrs[k];
      if (v === false || v == null) continue;
      if (k === 'class') e.setAttribute('class', v);
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids) if (kid != null && kid !== false) e.append(kid);
    return e;
  }
  const show = (...kids) => el.replaceChildren(...kids.flat().filter(k => k != null && k !== false));
  // (an object without entries arrives as a list)
  const map = value => (value && !Array.isArray(value) ? value : {});

  function draw(details) {
    const names = map(details.names);
    const B = window.StammbuchBelege({
      h, t, G,
      sources: () => map(details.sources),
      sourceMedia: () => map(details.sourceMedia),
      name: id => names[id]?.label || '',
      person: (id, text) => h('a', { class: 'lupe-ref', href: names[id].url }, text),
    });
    Object.assign(B.media, map(details.media));
    const p = details.person;
    const families = new Map((details.families || []).map(f => [f.id, f]));
    const b = { chains: (p.chains || []).map(G.chainOf), sources: G.evidence(p, families), notes: p.notes || [] };
    show(
      B.evidence(p, b, [p.famc ? B.linkLine(p) : null]),
      b.notes.length ? h('section', { class: 'sheet-sec belege-notes' }, h('h4', {}, t('Notes')), ...B.notes(b)) : null);
  }

  function load() {
    show(h('p', { class: 'belege-empty', role: 'status' }, t('Loading notes and events …')));
    window.StammbuchData.load(RAW.details).then(draw, () => show(h('p', { class: 'belege-empty', role: 'alert' },
      t('The notes and events could not be loaded.'), ' ',
      h('button', { type: 'button', class: 'btn btn-link p-0 align-baseline', onclick: load }, t('Try again')))));
  }
  load();
})();
