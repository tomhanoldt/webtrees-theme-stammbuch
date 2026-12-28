/*
 * The one place a page asks the instance for data it does not carry: what is on record about
 * one person, the text of a story, the names for the search in the header.
 *
 * On the site that is a request to the address. A static export (docs/specs/static-export.md)
 * is opened from a folder, where a page may not make requests; there the address is a file
 * that is loaded as a script and hands its content over: `StammbuchData.give('person-I4', {…})`.
 * Whoever asks does not know the difference: `StammbuchData.load(address)` is a promise of the
 * data either way. `StammbuchData.frozen` says whether the page is one of an export, for the
 * few places that draw something only the site can do.
 *
 * A page of an export says so on its root element (`data-export`, set when it is written into
 * the folder). The logic takes what fetches and what loads a file as arguments, so it can be
 * tested (tests/data.test.js).
 */
(function (root, factory) {
  const made = factory();
  if (typeof module === 'object' && module.exports) { module.exports = made; return; }
  const doc = root.document;
  root.StammbuchData = made.make({
    frozen: doc.documentElement.hasAttribute('data-export'),
    fetch: (url, options) => root.fetch(url, options),
    script(url, failed) {
      const el = doc.createElement('script');
      el.src = url;
      el.onerror = failed;
      doc.head.append(el);
    },
  });
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** What a data file of an export is known by: its name without folder and type. */
  const name = url => url.split(/[?#]/)[0].split('/').pop().replace(/\.js$/, '');

  /**
   * @param frozen whether the page is one of a static export
   * @param fetch  (url, options) => promise of a response (the site)
   * @param script (url, failed) => loads the file as a script; calls failed() when it cannot (an export)
   */
  function make({ frozen, fetch, script }) {
    const files = new Map(); // name => { promise, resolve }

    function fromFile(url) {
      const key = name(url);
      if (!files.has(key)) {
        const file = {};
        file.promise = new Promise((resolve, reject) => {
          file.resolve = resolve;
          script(url, () => { files.delete(key); reject(new Error(`${key} is not part of this export`)); });
        });
        files.set(key, file);
      }
      return files.get(key).promise;
    }

    async function fromSite(url) {
      const res = await fetch(url, { credentials: 'same-origin', headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    }

    return {
      frozen,
      load: url => (frozen ? fromFile(url) : fromSite(url)),
      /** Called by a data file of an export. */
      give(key, value) { files.get(key)?.resolve(value); },
    };
  }

  return { make, name };
});
