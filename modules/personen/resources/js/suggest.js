/*
 * Suggestions for the header search, free of any DOM so they can be tested.
 *
 * Forgiving the way people type names: accents and ß folded, umlauts written
 * out (oe, ue, ae) the same as ö, ü, ä, the words in any order, the last one
 * unfinished, and a small typo per word (one from four letters, two from
 * seven, a swap of two letters counting as one). Whole words rank before
 * beginnings of words, those before parts of words, those before typos.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PersonSuggest = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const collator = new Intl.Collator('de');

  const normalize = s => String(s || '').toLowerCase()
    .replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u00df/g, 'ss');

  const words = s => normalize(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

  // edit distance with swaps of neighbours (optimal string alignment)
  function distance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[a.length][b.length];
  }

  const typosAllowed = w => (w.length >= 7 ? 2 : w.length >= 4 ? 1 : 0);

  // how well one typed word fits one word of the name; Infinity: not at all
  function fit(w, token) {
    if (token === w) return 0;
    if (token.startsWith(w)) return 1;
    if (w.length >= 3 && token.includes(w)) return 2;
    const allowed = typosAllowed(w);
    if (!allowed) return Infinity;
    const typos = Math.min(distance(w, token), token.length > w.length ? distance(w, token.slice(0, w.length)) : Infinity);
    return typos <= allowed ? 3 + typos : Infinity;
  }

  /**
   * People ({id, label, aka?, private?}) matching `query`, best first, at
   * most `limit`. Every typed word has to fit some word of the name or of
   * another name the person is known by.
   */
  function suggest(people, query, { limit = 8 } = {}) {
    const typed = words(query);
    if (!typed.length) return [];
    const scored = [];
    for (const p of people) {
      if (p.private || !p.label) continue;
      const tokens = words([p.label, ...(p.aka || [])].join(' '));
      let score = 0;
      for (const w of typed) {
        score += Math.min(...tokens.map(t => fit(w, t)));
        if (score === Infinity) break;
      }
      if (score !== Infinity) scored.push({ p, score });
    }
    return scored
      .sort((a, b) => a.score - b.score || collator.compare(a.p.label, b.p.label))
      .slice(0, limit)
      .map(s => s.p);
  }

  return { suggest, normalize, distance };
});
