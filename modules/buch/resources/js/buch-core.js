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

  return { linkRefs, slug };
});
