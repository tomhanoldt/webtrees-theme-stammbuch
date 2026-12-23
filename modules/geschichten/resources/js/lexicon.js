/*
 * The lexicon: the page is the whole list (rendered by the module); this file
 * narrows it while you type. A word fits by its name or one of its other
 * forms, forgiving the way people type (the header search's suggest.js).
 */
(() => {
  'use strict';

  const input = document.getElementById('gs-word-search');
  if (!input) return;
  const DATA = JSON.parse(document.getElementById('gs-data').textContent);
  const t = window.StoryDom.translator(DATA.i18n || {});
  const num = new Intl.NumberFormat(DATA.lang || undefined);
  const suggest = window.PersonSuggest ? window.PersonSuggest.suggest
    : (items, q, { limit }) => items.filter(w => [w.label, ...(w.aka || [])].some(x => x.toLowerCase().includes(q.toLowerCase()))).slice(0, limit);
  const words = [...document.querySelectorAll('.gs-word')];
  // a picture in a word's explanation opens large; the pictures of one word belong together
  for (const word of words) { word.dataset.lightboxGroup = ''; window.StoryDom.zoomable(word); }
  const letters = [...document.querySelectorAll('.gs-letter')];

  function update() {
    const typed = input.value.trim();
    const fits = typed ? new Set(suggest(DATA.words, typed, { limit: DATA.words.length }).map(w => w.id)) : null;
    for (const word of words) word.hidden = fits !== null && !fits.has(word.dataset.word);
    for (const letter of letters) letter.hidden = !letter.querySelector('.gs-word:not([hidden])');
    const shown = fits ? fits.size : words.length;
    document.getElementById('gs-word-none').hidden = shown > 0;
    document.getElementById('gs-word-count').textContent = shown === words.length
      ? (shown === 1 ? t('One word') : t('%s words', num.format(shown)))
      : t('%s of %s words', num.format(shown), num.format(words.length));
  }

  input.addEventListener('input', update);
  input.addEventListener('keydown', e => { if (e.key === 'Escape') { input.value = ''; update(); } });
  update();
})();
