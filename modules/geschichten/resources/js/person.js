/*
 * A person's page: an occupation the lexicon explains (marked by the module,
 * OccupationWord.php) opens the same note as a word in a story. What the note
 * says comes with the word, as text.
 */
(() => {
  'use strict';

  const { h, wordNotes } = window.StoryDom;
  wordNotes(document, word => [
    h('strong', { class: 'gs-terms-word' }, word.dataset.word),
    h('div', { class: 'gs-terms-text' }, h('p', {}, word.dataset.note)),
    h('a', { class: 'gs-terms-more', href: word.href }, word.dataset.more),
  ]);
})();
