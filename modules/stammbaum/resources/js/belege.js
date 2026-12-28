/*
 * What stands behind a person, drawn: the sources with where they are cited and their
 * facsimiles, the chains of evidence, the notes of the research, pictures and documents. One
 * place for it, because it is shown in two: in the sheet beside the tree (lupe.js) and on a
 * person's own page (the tab "Belege", person-evidence.js). Styled by resources/css/belege.css.
 *
 * It draws and decides nothing: what a record says is worked out in graph.js (tested), and the
 * page hands in how it builds elements and what a person named in a text becomes.
 *
 * window.StammbuchBelege({ h, t, G, sources, sourceMedia, name, person }):
 *   h            (tag, attributes, ...children) => element; text only, never HTML
 *   t            the page's translation
 *   G            graph.js
 *   sources      () => {id: title}: the sources known to the page
 *   sourceMedia  () => {id: [media id]}: the facsimiles that lie at a source
 *   name         id => the name of a person a text names; '' when the reader may not see them
 *   person       (id, name) => what stands for that person in a text (a link)
 * It keeps the pictures and documents known to the page (`media`: id => {title, url, files});
 * the page fills that as they arrive.
 */
(function (root) {
  'use strict';

  root.StammbuchBelege = function ({ h, t, G, sources, sourceMedia, name, person }) {
    const media = {};

    const QUAY = {
      3: { cls: 'good', label: t('primary source') },
      2: { cls: 'mid', label: t('secondary source') },
      1: { cls: 'bad', label: t('questionable') },
      0: { cls: 'bad', label: t('unreliable') },
    };
    const quayPill = q => q >= 0 && QUAY[q]
      ? h('span', { class: 'tag c-' + QUAY[q].cls, title: `QUAY ${q}` }, QUAY[q].label)
      : null;
    const quayNote = q => (q >= 0 && QUAY[q] ? QUAY[q].label : t('not rated'));

    // how the link to the parents stands, in a word (the tree draws its lines by the same words)
    const LINK = { PROVEN: t('sourced'), CHALLENGED: t('contested'), DISPROVEN: t('disproven'), '': t('asserted') };
    const linkWord = status => LINK[String(status || '').toUpperCase()] || LINK[''];
    const linkLine = p => h('p', {}, t('The link to the parents: %s', linkWord(p.status)) + (p.linkQuay >= 0 ? ' · ' + quayNote(p.linkQuay) : ''));

    // a video of YouTube or Vimeo among the thumbnails: the theme's sign for one; a click plays it (the theme's lightbox.js)
    const videoThumb = (f, cls) => h('button', { type: 'button', class: cls, title: f.title, 'data-video': f.video, 'data-video-title': f.title },
      h('i', { class: 'fb-play', 'aria-hidden': 'true' }), h('span', {}, f.title));

    // thumbnails for images (they open in the site's viewer, the theme's lightbox.js), plain links for documents
    function mediaStrip(xrefs) {
      const out = [];
      for (const x of [...new Set(xrefs)]) {
        const m = media[x];
        if (!m) continue;
        for (const f of m.files) {
          // (a document the page has no address for, as in a static export without its file, is not offered)
          const doc = f.full || m.url;
          const el = f.video ? videoThumb(f, 'thumb') : f.image && f.thumb
            ? h('button', { type: 'button', class: 'thumb', title: f.title, 'data-lightbox': f.full, 'data-lightbox-original': f.original, 'data-lightbox-title': f.title },
              h('img', { src: f.thumb, alt: f.title, loading: 'lazy' }), h('span', {}, f.title))
            : doc ? h('a', { class: 'doc', href: doc, target: '_blank', rel: 'noopener' }, h('b', {}, f.type || t('Document')), h('span', {}, f.title)) : null;
          if (el) out.push(el);
        }
      }
      return out.length ? h('div', { class: 'media-strip', 'data-lightbox-group': true }, ...out) : null;
    }

    // The research's own words for the page (G.richText): the people it names become what the
    // page makes of them, paths into the research folder and bare references to sources go.
    const richParts = text => G.richText(text, name);
    const richNodes = parts => parts.map(part => (part.person ? person(part.person, part.text) : part.text));
    const prose = text => String(text).split(/\n+/).filter(Boolean).map(line => h('p', {}, ...richNodes(richParts(line).parts)));

    // One source with where it is cited and the facsimiles that lie at it.
    function sourceEl(source, quay, uses) {
      // (a citation at the person as such, without a page, has nothing more to say)
      const said = uses.map(u => [u.at, u.page].filter(Boolean).join(' · ')).filter(Boolean);
      return h('li', { class: 'src' },
        h('div', { class: 'src-head' }, h('span', { class: 'src-title' }, sources()[source] || source), quayPill(quay)),
        said.length ? h('ul', { class: 'src-uses' }, ...said.map(text => h('li', {}, text))) : null,
        mediaStrip(sourceMedia()[source] || []));
    }

    const CHAIN = {
      proven: { cls: 'good', label: t('sourced') },
      indication: { cls: 'mid', label: t('indication') },
      refuted: { cls: 'bad', label: t('disproven') },
      open: { cls: 'muted', label: t('open') },
      '': { cls: 'muted', label: '' },
    };
    // A chain of evidence, closed: its claim and how it stands. Open: its links, what connects
    // them and what was ruled out, each link with the facsimiles of the sources it names.
    function chainEl(chain) {
      const st = CHAIN[chain.status.kind], word = [st.label, chain.status.more].filter(Boolean).join(' ');
      const item = text => {
        const r = richParts(text);
        const lines = String(text).split(/\n+/).filter(Boolean);
        return [...lines.map(line => h('p', {}, ...richNodes(richParts(line).parts))), mediaStrip(r.sources.flatMap(x => sourceMedia()[x] || []))];
      };
      return h('details', { class: 'chain' },
        h('summary', {},
          h('span', { class: 'chain-claim' }, ...richNodes(richParts(chain.claim).parts.map(part => ({ text: part.text })))),
          h('span', { class: 'chain-meta' }, word ? h('span', { class: 'tag c-' + st.cls }, word) : null, h('span', { class: 'chain-key' }, chain.key))),
        ...chain.sections.map(sec => h('div', { class: 'chain-sec' },
          sec.label ? h('h5', {}, sec.label) : null,
          sec.items.length > 1
            ? h('ol', {}, ...sec.items.map(text => h('li', {}, ...item(text))))
            : h('div', {}, ...sec.items.flatMap(item)))),
        chain.asOf ? h('p', { class: 'chain-asof' }, t('As of %s', chain.asOf)) : null);
    }

    /**
     * The evidence of a person's record: how sure it is, in one block (`lead`: what the page
     * knows beyond the record itself, such as the measure of the chain to the anchor, comes
     * first), then the chains of evidence and the sources.
     *
     * @param p    the person, with their details
     * @param b    {chains, sources}: G.chainOf() of each chain, and G.evidence()
     * @param lead elements, or null for what there is none of
     */
    function evidence(p, b, lead = []) {
      const best = G.bestQuay(p);
      return [
        h('div', { class: 'sheet-sure' },
          ...lead,
          h('p', {}, best >= 0 ? t('The best source in the record: %s', quayNote(best)) : t('Nothing in the record names a source.'))),
        b.chains.length ? h('section', { class: 'sheet-sec' }, h('h4', {}, t('Chains of evidence')), ...b.chains.map(chainEl)) : null,
        b.sources.length ? h('section', { class: 'sheet-sec' }, h('h4', {}, t('Sources')),
          h('ul', { class: 'srcs' }, ...b.sources.map(s => sourceEl(s.source, s.quay, s.uses)))) : null,
      ];
    }

    /** The notes of the research: what kind a note is as its heading, then its words. */
    function notes(b) {
      return b.notes.map(text => {
        const { head, body } = G.noteHead(text);
        return h('article', { class: 'sheet-note' }, head ? h('h4', {}, head) : null, ...prose(body));
      });
    }

    return { media, QUAY, quayPill, quayNote, linkWord, linkLine, mediaStrip, richParts, richNodes, prose, sourceEl, chainEl, evidence, notes };
  };
})(typeof self !== 'undefined' ? self : this);
