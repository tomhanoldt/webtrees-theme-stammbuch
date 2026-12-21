/*
 * Familienbuch: the parts of the page logic that need no DOM, so they can be
 * tested (tests/buch-core.test.js).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BuchCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * Splits a text into plain parts and references: chain numbers ("K23") and
   * "METHODIK" become links when the tree has a shared note with that REFN
   * (`refs`: REFN => URL). Only whole words count.
   */
  function linkRefs(text, refs) {
    const out = [];
    let last = 0;
    for (const m of text.matchAll(/(?<![\p{L}\p{N}])(K\d+|METHODIK)(?![\p{L}\p{N}])/gu)) {
      const href = refs[m[1]];
      if (!href) continue;
      if (m.index > last) out.push({ text: text.slice(last, m.index) });
      out.push({ text: m[1], href });
      last = m.index + m[1].length;
    }
    if (last < text.length) out.push({ text: text.slice(last) });
    // neighbouring plain parts belong together
    return out.reduce((acc, part) => {
      const prev = acc[acc.length - 1];
      if (prev && !prev.href && !part.href) prev.text += part.text;
      else acc.push({ ...part });
      return acc;
    }, []);
  }

  // An anchor for a heading: lower case, umlauts spelt out, unique on the page.
  function slug(text, used) {
    const base = text.toLowerCase()
      .replace(/\u00e4/g, 'ae').replace(/\u00f6/g, 'oe').replace(/\u00fc/g, 'ue').replace(/\u00df/g, 'ss')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'abschnitt';
    let id = base;
    for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
    used.add(id);
    return id;
  }

  /* ---------- the map of a book ---------- */

  // The lines the book format marks in every chapter (research repo, BUCH-PROMPT.md): under the
  // title where the chapter is on the map, at the end how we know. Format words, not page texts.
  const MAP_LINE = 'Auf der Karte:';
  const SOURCES_LINE = 'Woher wir das wissen';
  const isMapLine = text => text.trimStart().startsWith(MAP_LINE);
  const isSourcesLine = text => text.trimStart().startsWith(SOURCES_LINE);

  // Place and map line written as one paragraph ("Eichental, 1902\nAuf der Karte: ..."): the two parts.
  function splitHead(text) {
    const at = text.indexOf(MAP_LINE);
    const where = at > 0 ? text.slice(0, at).trim() : '';
    return where && /\s$/.test(text.slice(0, at)) ? { where, map: text.slice(at).trim() } : null;
  }

  /**
   * The points of orte.geojson: {lat, lng, nummer, name, kapitel, text}. `nummer` is the chapter
   * number (null in older books, which only have names), `kapitel` the chapter's file name.
   */
  function places(geojson) {
    const features = Array.isArray(geojson?.features) ? geojson.features : [];
    return features.flatMap(f => {
      const [lng, lat] = f?.geometry?.type === 'Point' && Array.isArray(f.geometry.coordinates) ? f.geometry.coordinates : [];
      if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
      const p = f.properties || {};
      return [{
        lat, lng,
        nummer: Number.isInteger(p.nummer) ? p.nummer : null,
        name: String(p.name ?? p.ort ?? p.title ?? ''),
        kapitel: String(p.kapitel ?? ''),
        text: String(p.text ?? ''),
      }];
    });
  }

  const numbered = points => points.some(p => p.nummer !== null);
  const forChapter = (points, file) => points.filter(p => p.kapitel === file);

  // Points at the same place (to about ten metres) become one marker with all their numbers.
  function bundle(points) {
    const groups = new Map();
    for (const p of points) {
      const key = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
      if (!groups.has(key)) groups.set(key, { lat: p.lat, lng: p.lng, points: [] });
      groups.get(key).points.push(p);
    }
    return [...groups.values()].map(g => {
      g.points.sort((a, b) => (a.nummer ?? Infinity) - (b.nummer ?? Infinity));
      return { ...g, numbers: [...new Set(g.points.map(p => p.nummer).filter(n => n !== null))] };
    }).sort((a, b) => (a.numbers[0] ?? Infinity) - (b.numbers[0] ?? Infinity));
  }

  // "3 · Eichental 1902" without its number: the name carries it only for maps that cannot show one
  const placeName = (name, nummer) => (name.startsWith(`${nummer} \u00b7 `) ? name.slice(`${nummer} \u00b7 `.length) : name);

  /**
   * The legend of the map: one row per chapter number with the chapter's title and its places.
   * `chapters`: [{file, title}] as the book shows them.
   */
  function legend(points, chapters) {
    const rows = new Map();
    for (const p of points) {
      if (p.nummer === null) continue;
      if (!rows.has(p.nummer)) {
        const chapter = chapters.find(c => c.file === p.kapitel);
        rows.set(p.nummer, { nummer: p.nummer, file: chapter ? chapter.file : '', title: chapter ? chapter.title : '', places: [] });
      }
      const place = placeName(p.name, p.nummer);
      if (place && !rows.get(p.nummer).places.includes(place)) rows.get(p.nummer).places.push(place);
    }
    return [...rows.values()].sort((a, b) => a.nummer - b.nummer);
  }

  return { linkRefs, slug, places, numbered, forChapter, bundle, placeName, legend, isMapLine, isSourcesLine, splitHead };
});
