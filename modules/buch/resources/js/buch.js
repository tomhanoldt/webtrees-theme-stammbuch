/*
 * Familienbuch page: contents from the chapter headings, chain numbers (K23)
 * and METHODIK as links to their shared notes, the map of the book with
 * numbered markers and a legend, a small map in each chapter, quiet chapter
 * openings, captions under the pictures and "read on" at each chapter's end.
 * Text only: everything is added as text nodes and elements (h()), never HTML.
 */
(() => {
  'use strict';

  const text = document.getElementById('bk-text');
  if (!text) return;
  const DATA = JSON.parse(document.getElementById('bk-data').textContent);
  const T = DATA.i18n || {};
  // the module sends its texts with "%%" already turned into "%"; a text it lacks keeps its "%%"
  const t = (s, ...a) => { let i = 0; return (s in T ? T[s] : s.replace(/%%/g, "%")).replace(/%s/g, () => a[i++]); };
  const C = window.BuchCore;

  // K23 / METHODIK in the running text become links; not inside links or code
  const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT, {
    acceptNode: n => (n.parentElement.closest('a, code, pre') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const parts = C.linkRefs(node.data, DATA.refs || {});
    if (parts.length < 2 && !parts.some(p => p.href)) continue;
    node.replaceWith(...parts.map(p => {
      if (!p.href) return document.createTextNode(p.text);
      const a = document.createElement('a');
      a.href = p.href;
      a.className = 'bk-ref';
      a.textContent = p.text;
      return a;
    }));
  }

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) if (attrs[k] != null && attrs[k] !== false) e.setAttribute(k, attrs[k]);
    for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid);
    return e;
  }

  /* ---------- the chapters: opening, sources line, captions ---------- */

  const sections = [...text.querySelectorAll('section.bk-chapter[data-file]')];
  const chapters = sections.map(section => {
    const h1 = section.querySelector('h1');
    const first = h1?.nextElementSibling;
    let where = null, onMap = null;
    if (first?.tagName === 'P') {
      const second = first.nextElementSibling;
      const split = first.childElementCount === 0 ? C.splitHead(first.textContent) : null;
      if (C.isMapLine(first.textContent)) onMap = first;
      else if (second?.tagName === 'P' && C.isMapLine(second.textContent)) { where = first; onMap = second; }
      else if (split) {
        // place and map line written as one paragraph: two lines again
        where = first;
        where.textContent = split.where;
        onMap = h('p', {}, split.map);
        where.after(onMap);
      }
    }
    where?.classList.add('bk-where');
    onMap?.classList.add('bk-onmap');

    const paragraphs = [...section.querySelectorAll(':scope > p')];
    paragraphs.filter(p => C.isSourcesLine(p.textContent)).pop()?.classList.add('bk-sources');

    // a picture alone in its paragraph: a figure, its description as the caption
    for (const p of paragraphs) {
      const img = p.children.length === 1 && p.firstElementChild.tagName === 'IMG' && p.textContent.trim() === '' ? p.firstElementChild : null;
      if (!img) continue;
      img.loading = 'lazy';
      p.replaceWith(h('figure', { class: 'bk-figure' }, img, img.alt ? h('figcaption', {}, img.alt) : null));
    }

    const title = (h1 || section.querySelector('h2, h3'))?.textContent.trim() || '';
    return { file: section.dataset.file, id: section.id, title, section, anchor: onMap || where || h1 };
  });

  // "read on" at the end of each chapter
  chapters.forEach((chapter, i) => {
    const next = chapters[i + 1];
    if (next?.title) chapter.section.append(h('p', { class: 'bk-next' }, h('a', { href: '#' + encodeURIComponent(next.id) }, t('Read on: %s', next.title))));
  });

  /* ---------- the maps ---------- */

  const points = C.places(DATA.geojson);
  const numbered = C.numbered(points);
  const canDraw = points.length > 0 && window.webtrees?.buildLeafletJsMap && window.L;
  const L = window.L;

  // a marker: the chapter numbers in a circle (a pill when several chapters share the place), or a dot
  const pin = numbers => L.divIcon({
    className: 'bk-pin-icon', iconSize: [0, 0],
    html: h('span', { class: numbers.length ? 'bk-pin' : 'bk-pin bk-pin-dot' }, numbers.join(' · ')),
  });

  function popup(group, links) {
    return h('div', { class: 'bk-pop' }, group.points.map(p => {
      const chapter = links ? chapters.find(c => c.file === p.kapitel) : null;
      return h('div', { class: 'bk-pop-item' },
        h('strong', {}, p.name),
        p.text ? h('p', {}, p.text) : null,
        chapter ? h('a', { href: '#' + encodeURIComponent(chapter.id) }, t('To the chapter: %s', chapter.title)) : null);
    }));
  }

  function draw(element, shown, { links, maxZoom, small }) {
    const groups = C.bundle(shown);
    const bounds = L.latLngBounds(groups.map(g => [g.lat, g.lng]));
    const fit = () => map.fitBounds(bounds, { padding: [36, 36], maxZoom });
    const map = window.webtrees.buildLeafletJsMap(element, DATA.leaflet, e => { e.preventDefault(); fit(); });
    // the page scrolls past the maps: the wheel never zooms, and on a phone a small map does not catch the finger
    map.scrollWheelZoom.disable();
    if (small && L.Browser.mobile) map.dragging.disable();
    for (const g of groups) {
      const names = g.points.map(p => p.name).filter(Boolean).join(', ');
      const marker = L.marker([g.lat, g.lng], { icon: pin(g.numbers), title: names, alt: names }).addTo(map);
      if (g.points.some(p => p.nummer !== null || p.text)) marker.bindPopup(popup(g, links));
      else if (names) marker.bindTooltip(names);
    }
    fit();
  }

  const wrap = document.getElementById('bk-map-wrap');
  if (canDraw) {
    wrap.hidden = false;
    const rows = numbered ? C.legend(points, chapters) : [];
    const legend = document.getElementById('bk-legend');
    legend.hidden = !rows.length;
    legend.replaceChildren(...rows.map(row => h('li', {},
      h('span', { class: 'bk-pin bk-pin-static' }, String(row.nummer)),
      h('span', { class: 'bk-legend-text' },
        row.file ? h('a', { href: '#' + encodeURIComponent('kap-' + row.file.slice(0, -3)) }, row.title) : null,
        h('span', { class: 'bk-legend-places' }, row.places.join(', '))))));
  }

  // a small map at the top of each chapter with its own places; "Auf der Karte: ..." leads to it
  const waiting = new Map();
  if (canDraw) {
    for (const chapter of chapters) {
      const own = C.forChapter(points, chapter.file);
      if (!own.length || !chapter.anchor) continue;
      const box = h('div', { class: 'bk-minimap', id: 'karte-' + chapter.id.slice(4) });
      chapter.anchor.after(box);
      waiting.set(box, own);
      const line = chapter.section.querySelector(':scope > .bk-onmap');
      if (line) line.replaceChildren(h('a', { href: '#' + encodeURIComponent(box.id) }, ...line.childNodes));
    }
  }

  // contents: chapter titles (h1) with their sections (h2)
  const used = new Set();
  const toc = document.getElementById('bk-toc');
  const list = document.createElement('ol');
  let sub = null;
  for (const hd of text.querySelectorAll('h1, h2')) {
    if (hd.closest('[hidden]')) continue;
    hd.id = C.slug(hd.textContent, used);
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = '#' + hd.id;
    a.textContent = hd.textContent;
    li.append(a);
    if (hd.tagName === 'H1') { list.append(li); sub = null; }
    else {
      if (!sub) { sub = document.createElement('ol'); (list.lastElementChild || list).append(sub); }
      sub.append(li);
    }
  }
  if (list.children.length) {
    toc.append(h('h3', {}, t('Contents')), list);
  }

  // the maps are drawn when they come near the window: a book has many chapters
  if (canDraw) {
    draw('bk-map', points, { links: true, maxZoom: 10, small: false });
    const show = box => { draw(box, waiting.get(box), { links: false, maxZoom: 9, small: true }); waiting.delete(box); };
    if ('IntersectionObserver' in window) {
      const seen = new IntersectionObserver(entries => {
        for (const entry of entries) if (entry.isIntersecting && waiting.has(entry.target)) { seen.unobserve(entry.target); show(entry.target); }
      }, { rootMargin: '400px 0px' });
      for (const box of waiting.keys()) seen.observe(box);
    } else {
      for (const box of [...waiting.keys()]) show(box);
    }
  }
})();
