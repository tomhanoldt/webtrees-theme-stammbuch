/*
 * What is new in the tree, for the page: the notes of the imports (tools/updates.js, data/updates.json)
 * narrowed to the member's own tree and put into words. No DOM in here, so it can be tested.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TreeUpdates = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * A member's own tree: their ancestors and everyone who descends from them (so the member,
   * siblings, uncles, cousins, children), and the member's partners. `model` as graph.js builds it.
   */
  function kin(model, me) {
    const out = new Set();
    if (!me || !model.people.has(me)) return out;
    const parentsOf = id => { const f = model.families.get(model.people.get(id)?.famc); return f ? [f.husband, f.wife].filter(p => p && model.people.has(p)) : []; };
    const ancestors = new Set([me]);
    for (const id of ancestors) for (const p of parentsOf(id)) ancestors.add(p);
    for (const a of ancestors) out.add(a);
    for (const id of out) {
      for (const f of model.people.get(id)?.fams || []) for (const c of model.families.get(f)?.children || []) if (model.people.has(c)) out.add(c);
    }
    for (const f of model.people.get(me).fams || []) {
      const fam = model.families.get(f);
      for (const p of fam ? [fam.husband, fam.wife] : []) if (p && model.people.has(p)) out.add(p);
    }
    return out;
  }

  /** The news that touch someone of `mine`; someone without a tree of their own sees all. */
  const mine = (news, own) => (own.size ? news.filter(n => n.people.some(p => own.has(p))) : news);

  // what a GEDCOM tag is, as a word the page translates; the telling ones first
  const WORDS = [
    ['birth', ['BIRT']], ['baptism', ['CHR', 'BAPM']], ['marriage', ['MARR']], ['death', ['DEAT']], ['burial', ['BURI', 'CREM']],
    ['media', ['OBJE']], ['source', ['SOUR']], ['occupation', ['OCCU']], ['residence', ['RESI']], ['name', ['NAME']], ['note', ['NOTE']],
  ];
  function what(note) {
    if (note.kind === 'new') return ['new'];
    const words = WORDS.filter(([, tags]) => tags.some(t => note.tags.includes(t))).map(([word]) => word);
    return words.length ? words.slice(0, 3) : ['details'];
  }

  return { kin, mine, what };
});
