/*
 * Uploading documents: the logic, free of any DOM so it can be tested.
 * Files are grouped into documents (front and back of a certificate are one
 * document), each document may name people and say what it is; the state of
 * an upload is worked out from what the server knows about it.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DocumentUploads = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX = 48 * 1024 * 1024; // PHP takes 50 MB per request; a little room for the form
  const TYPES = /^(image\/(jpeg|png|webp|gif|heic|heif)|application\/pdf)$/;
  const NAMES = /\.(jpe?g|png|webp|gif|heic|heif|pdf)$/i;

  /** A file the server takes: a picture or a PDF (by type, or by name: phones often give no type for HEIC), at most 48 MB. */
  const accepted = f => f.size <= MAX && (TYPES.test(f.type) || NAMES.test(f.name));

  let next = 0;
  const newId = () => `d${Date.now().toString(36)}${(next++).toString(36)}`;

  /** The chosen documents (ids, in that order) become one: files and people together. */
  function merge(docs, ids) {
    const chosen = ids.map(id => docs.find(d => d.id === id)).filter(Boolean);
    if (chosen.length < 2) return docs;
    const first = chosen[0];
    const one = {
      ...first,
      files: chosen.flatMap(d => d.files),
      persons: [...new Set(chosen.flatMap(d => d.persons))],
      text: chosen.map(d => d.text).find(Boolean) || '',
    };
    const gone = new Set(chosen.slice(1).map(d => d.id));
    return docs.filter(d => !gone.has(d.id)).map(d => (d.id === first.id ? one : d));
  }

  /** A document of several files: one document per file again, each with the same people and text. */
  function split(docs, id) {
    return docs.flatMap(d => (d.id !== id || d.files.length < 2 ? [d]
      : d.files.map((f, i) => ({ ...d, id: i === 0 ? d.id : newId(), files: [f], persons: [...d.persons] }))));
  }

  /** A file goes; a document left without files goes with it. */
  function remove(docs, fileId) {
    return docs.map(d => ({ ...d, files: d.files.filter(f => f !== fileId) })).filter(d => d.files.length);
  }

  /**
   * People for the picker: those fitting the typed name (`suggest` from the
   * header search, forgiving typos), the member's own lines first.
   */
  function people(all, query, lines, suggest, limit = 8) {
    if (!String(query || '').trim()) return [];
    const found = suggest(all, query, { limit: 40 });
    const mine = found.filter(p => lines.has(p.id)), others = found.filter(p => !lines.has(p.id));
    return [...mine, ...others].slice(0, limit);
  }

  /**
   * What became of an upload: 'question' (the research asks back, with a
   * task for the member), 'entered' (in the tree after an import, at a
   * person or a source) or 'received' (waiting to be looked at).
   */
  function state(u) {
    if (u.question) return 'question';
    if (!u.pending && !u.unassigned && u.linked.some(t => t === 'INDI' || t === 'SOUR')) return 'entered';
    return 'received';
  }

  return { accepted, merge, split, remove, people, state, MAX };
});
