/*
 * What is new in the tree, drawn: the rows of the People page's tab and of the box on the home
 * page. The notes come from the imports (tools/updates.js), the words from updates.js. Everything
 * built from person data goes through h(), which only ever sets text.
 */
(() => {
  'use strict';

  const U = window.TreeUpdates;

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) if (attrs[k] != null && attrs[k] !== false) e.setAttribute(k, attrs[k]);
    for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid);
    return e;
  }

  /** The rows of `news` (already narrowed and cut) into `list`. `names`: id => name, `t`: the page's texts. */
  function draw(list, news, { names, personUrl, t, lang }) {
    const day = new Intl.DateTimeFormat(lang || undefined, { day: 'numeric', month: 'short' });
    const WORD = {
      new: t('new in the family tree'), birth: t('birth'), baptism: t('baptism'), marriage: t('wedding'), death: t('death'), burial: t('burial'),
      media: t('picture or document'), source: t('source'), occupation: t('occupation'), residence: t('place of residence'),
      name: t('name'), note: t('note'), details: t('further details'),
    };
    list.replaceChildren(...news.map(note => {
      const who = note.people.filter(names).slice(0, 2);
      const words = U.what(note).map(w => WORD[w]);
      const when = new Date(note.at);
      return h('li', {},
        h('time', { class: 'pz-news-day', datetime: note.at }, Number.isNaN(when.getTime()) ? '' : day.format(when)),
        h('div', { class: 'pz-news-what' },
          h('span', { class: 'pz-news-who' }, who.flatMap((id, i) => [i ? ' & ' : null, h('a', { href: personUrl(id) }, names(id))])),
          h('span', { class: 'pz-news-words' }, note.kind === 'new' ? words[0] : t('New: %s', words.join(', ')))));
    }));
  }

  window.TreeNews = { draw };

  // the box on the home page: the three latest from the member's own tree
  for (const box of document.querySelectorAll('.pz-home')) {
    const RAW = JSON.parse(box.querySelector('.pz-news-data').textContent);
    const tree = JSON.parse(document.getElementById(box.dataset.tree)?.textContent || '{"people":[],"families":[]}');
    const model = window.LupeGraph.buildModel({ people: tree.people, families: tree.families });
    const T = RAW.i18n || {};
    const t = (s, ...a) => { let i = 0; return (s in T ? T[s] : s.replace(/%%/g, '%')).replace(/%s/g, () => a[i++]); };
    const own = U.kin(model, RAW.myself);
    const news = U.mine(RAW.updates, own).slice(0, 3);
    box.querySelector('.pz-home-h').textContent = own.size ? t('New in your family tree') : t('New in the family tree');
    box.hidden = !news.length;
    draw(box.querySelector('.pz-news'), news, {
      names: id => model.people.get(id)?.label || '', t, lang: RAW.lang,
      personUrl: id => RAW.urls.person.replace('__XREF__', encodeURIComponent(id)),
    });
  }
})();
