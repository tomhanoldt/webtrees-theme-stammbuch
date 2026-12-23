/*
 * One story: the line of facts under the title (kind, years, how long it
 * reads), the sign for how we know, chain numbers (K23) as links to their
 * notes, captions under the pictures, pictures that open large and the map
 * of its places (dom.js has the parts). Under the text:
 * the story before and the one after, in the order of time among the stories
 * chosen on the index (the address carries the choices); a story reached
 * from elsewhere stands among all stories. A word the lexicon explains opens
 * a small note at the word.
 */
(() => {
  'use strict';

  const text = document.getElementById('gs-text');
  if (!text) return;
  const DATA = JSON.parse(document.getElementById('gs-data').textContent);
  const S = window.StoryCore;
  const { h, translator, bubble, refLinks, figures, zoomable, map, canDraw, wordNotes } = window.StoryDom;
  const t = translator(DATA.i18n || {});
  const story = DATA.story;

  const minutes = S.minutes(story.woerter);
  const facts = [S.kindNames(t)[story.art], S.span(story), minutes ? t('about %s min', minutes) : ''].filter(Boolean);
  document.getElementById('gs-facts').textContent = facts.map(f => ` · ${f}`).join('');

  const mark = S.mark(story.grundlage);
  const origin = document.getElementById('gs-origin');
  if (mark && origin) origin.prepend(bubble(mark, S.basisNames(t)[story.grundlage]), ' ');

  refLinks(text, DATA.refs);
  figures(text);
  for (const img of text.querySelectorAll('img')) img.loading = 'lazy';
  zoomable(text);

  /* ---------- the story before, the story after ---------- */

  const mine = window.LupeGraph ? S.own(DATA.kin, window.LupeGraph, DATA.stories) : null;
  let state = S.fromQuery(location.search);
  let turn = S.around(S.reading(DATA.stories, state, mine), story.schluessel);
  // not one of the stories chosen (opened from a person, the tree, another story): it stands among all
  if (!turn) {
    state = { all: mine !== null };
    turn = S.around(S.reading(DATA.stories, state, mine), story.schluessel);
  }
  const choices = S.toQuery(state, { sort: false });
  const query = choices ? `?${choices}` : '';
  for (const id of ['gs-up', 'gs-back']) document.getElementById(id).href = DATA.urls.index + query;
  if (turn && turn.count > 1) {
    const to = (other, cls, label) => (other
      ? h('a', { class: `gs-turn-link ${cls}`, href: DATA.urls.story.replace('__KEY__', encodeURIComponent(other.schluessel)) + query, rel: cls === 'gs-turn-next' ? 'next' : 'prev' },
        h('span', { class: 'gs-turn-label' }, label), h('span', { class: 'gs-turn-title' }, other.titel))
      : h('span', { class: `gs-turn-link ${cls}` }));
    const nav = document.getElementById('gs-turn');
    nav.replaceChildren(
      to(turn.prev, 'gs-turn-prev', t('Back')),
      h('span', { class: 'gs-turn-place' }, t('Story %s of %s', turn.index + 1, turn.count)),
      to(turn.next, 'gs-turn-next', t('Next')));
    nav.hidden = false;
  }

  /* ---------- words the lexicon explains ---------- */

  // The page has what the lexicon says about each marked word (#gs-terms, for paper); the note at a word shows a copy.
  const notes = document.getElementById('gs-terms');
  if (notes) {
    wordNotes(text, word => {
      const said = [...notes.querySelectorAll('.gs-terms-item')].find(item => item.dataset.term === word.dataset.term);
      return said ? [...said.children].map(part => part.cloneNode(true)) : null;
    });
  }

  // On paper every picture has to be there: those further down are only fetched when they come into sight.
  const pictures = () => [...text.querySelectorAll('img')];
  const fetchAll = () => { for (const img of pictures()) img.loading = 'eager'; };
  window.addEventListener('beforeprint', fetchAll);
  document.getElementById('gs-print').addEventListener('click', async () => {
    fetchAll();
    await Promise.allSettled(pictures().map(img => img.decode()));
    window.print();
  });

  // the places, numbered as in the list beside the text
  const points = story.orte.map((o, i) => ({ lat: o.lat, lng: o.lon, nummer: i + 1, name: o.jahr ? `${o.name} ${o.jahr}` : o.name, text: o.text }))
    .filter(p => p.lat != null);
  if (points.length && DATA.leaflet && canDraw()) {
    const box = document.getElementById('gs-map');
    box.hidden = false;
    map(box, points, DATA.leaflet, { maxZoom: 9, small: true });
  }
})();
