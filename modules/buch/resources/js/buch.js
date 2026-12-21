/*
 * Familienbuch page: contents from the chapter headings, chain numbers (K23)
 * and METHODIK as links to their shared notes, the places on a map with
 * webtrees' Leaflet. Text only: references are added as text nodes and links.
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
    const h = document.createElement('h3');
    h.textContent = t('Contents');
    toc.append(h, list);
  }

  // the places of the book
  const features = DATA.geojson?.features || [];
  if (features.length && window.webtrees?.buildLeafletJsMap && window.L) {
    const wrap = document.getElementById('bk-map-wrap');
    wrap.hidden = false;
    const map = window.webtrees.buildLeafletJsMap('bk-map', DATA.leaflet, e => { e.preventDefault(); map.fitBounds(layer.getBounds(), { padding: [30, 30] }); });
    const layer = window.L.geoJson(DATA.geojson, {
      onEachFeature: (f, l) => {
        const name = f.properties?.name || f.properties?.ort || f.properties?.title;
        if (name) l.bindTooltip(String(name));
      },
    }).addTo(map);
    map.fitBounds(layer.getBounds(), { padding: [30, 30], maxZoom: 12 });
  }
})();
