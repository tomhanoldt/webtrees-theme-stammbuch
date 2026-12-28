/*
 * The header search, with suggestions while typing: a combobox (WAI-ARIA
 * pattern "combobox with listbox popup") on webtrees' own search field. The
 * names load once, when someone first types; matching is in suggest.js.
 * Enter on a suggestion opens that person in the Stammbaum, Enter without one
 * sends the form as before (the matches on the People page). In a static export
 * there is nobody to send a form to: it goes to the People page itself, with the
 * words in its address.
 *
 * In the header it is just the magnifier; a click slides the field out to
 * the left over everything in its row (the menu, or the title on narrow
 * screens). Open, the magnifier searches and an × closes it again (clearing
 * the text); Escape or leaving the field close it and keep the text. Without
 * this script the plain field stays.
 */
(function () {
  'use strict';

  const input = document.getElementById('quick-search');
  const script = document.currentScript;
  if (!input || !script || !window.PersonSuggest) return;
  const CONFIG = JSON.parse(script.dataset.config || '{}');
  const T = CONFIG.i18n || {};
  const t = (s, ...a) => { let i = 0; return (s in T ? T[s] : s.replace(/%%/g, '%')).replace(/%s/g, () => a[i++]); };

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) {
      const v = attrs[k];
      if (v === false || v == null) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids) if (kid != null && kid !== false) e.append(kid);
    return e;
  }

  const form = input.form;
  const box = input.closest('.wt-header-search');
  const button = form.querySelector('.wt-header-search-button');
  box.classList.add('wt-header-search--compact');
  const isOpen = () => box.classList.contains('is-open');
  // how wide the open field is: from the button back over the menu, or over
  // the title when the menu has a row of its own (narrow screens)
  const inRow = (el, end) => {
    const r = el && el.offsetParent ? el.getBoundingClientRect() : null;
    return r && r.width && r.left < end.left && r.top < end.bottom && r.bottom > end.top ? r : null;
  };
  let covered = null;
  function measure() {
    const end = button.getBoundingClientRect();
    const candidates = [document.querySelector('.wt-primary-navigation'), document.querySelector('.wt-site-title')];
    covered?.classList.remove('wt-search-covered');
    covered = candidates.find(el => inRow(el, end)) || null;
    // the covered part fades out under the field
    covered?.classList.add('wt-search-covered');
    const start = covered ? covered.getBoundingClientRect().left : end.left - 320;
    box.style.setProperty('--search-open-width', `${Math.round(end.right - start + 2)}px`);
    // the suggestions: up to 28rem under the field's right end, moved right
    // where that would leave the screen (phones)
    const group = input.closest('.input-group').getBoundingClientRect();
    const width = Math.min(448, innerWidth - 32);
    const right = Math.max(group.right, 16 + width);
    box.style.setProperty('--search-list-width', `${width}px`);
    box.style.setProperty('--search-list-right', `${Math.round(group.right - right)}px`);
  }
  addEventListener('resize', () => { if (isOpen()) measure(); });
  // the ×: an icon built without markup strings
  const svg = (tag, attrs) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  };
  const cross = svg('svg', { viewBox: '0 0 24 24', width: '18', height: '18', 'aria-hidden': 'true', focusable: 'false' });
  cross.append(svg('path', { d: 'M6 6l12 12M18 6L6 18', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' }));
  const closer = h('button', { type: 'button', class: 'wt-header-search-close', 'aria-label': t('Close search'), tabindex: '-1' }, cross);
  button.before(closer);

  function expand() {
    measure();
    box.classList.add('is-open');
    button.setAttribute('aria-expanded', 'true');
    closer.removeAttribute('tabindex');
    input.focus();
  }
  function collapse() {
    close();
    box.classList.remove('is-open');
    covered?.classList.remove('wt-search-covered');
    button.setAttribute('aria-expanded', 'false');
    closer.setAttribute('tabindex', '-1');
  }
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', input.id);
  // closed: the magnifier opens the field; open: it searches, if there is
  // something to search for
  button.addEventListener('click', e => {
    if (!isOpen()) { e.preventDefault(); expand(); }
    else if (!input.value.trim()) { e.preventDefault(); input.focus(); }
  });
  closer.addEventListener('click', () => { input.value = ''; collapse(); button.focus(); });
  // a click on the buttons leaves the focus in the field (Safari does not
  // focus buttons, so the field would seem left and close first)
  for (const b of [button, closer]) b.addEventListener('pointerdown', e => { if (isOpen()) e.preventDefault(); });
  box.addEventListener('focusout', e => { if (!box.contains(e.relatedTarget)) collapse(); });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape' && isOpen() && e.target !== input) { e.preventDefault(); collapse(); button.focus(); }
  });
  if (window.StammbuchData.frozen) {
    form.addEventListener('submit', e => {
      e.preventDefault();
      const q = input.value.trim();
      if (q) location.href = `${CONFIG.people}${CONFIG.people.includes('?') ? '&' : '?'}q=${encodeURIComponent(q)}`;
    });
  }
  const list = h('ul', { id: 'quick-search-list', class: 'wt-search-suggest', role: 'listbox', 'aria-label': t('People matching the search'), hidden: true });
  input.closest('.input-group').append(list);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('autocomplete', 'off');

  let people = null, loading = null, items = [], active = -1;

  function load() {
    if (!loading) {
      loading = window.StammbuchData.load(CONFIG.names)
        .catch(() => [])
        .then(list => { people = list; });
    }
    return loading;
  }

  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }

  function mark(i) {
    active = i;
    list.querySelectorAll('[role=option]').forEach((li, k) => li.setAttribute('aria-selected', String(k === i)));
    if (i < 0) { input.removeAttribute('aria-activedescendant'); return; }
    const li = list.children[i];
    input.setAttribute('aria-activedescendant', li.id);
    li.scrollIntoView({ block: 'nearest' });
  }

  // the last entry sends the form: all matches on the People page
  function choose(i) {
    const item = items[i];
    if (!item) return;
    if (item.url) location.href = item.url;
    else { close(); form.requestSubmit ? form.requestSubmit() : form.submit(); }
  }

  function show() {
    const q = input.value.trim();
    if (!q || !people) { close(); return; }
    items = [...window.PersonSuggest.suggest(people, q), { all: true }];
    list.replaceChildren(...items.map((p, i) => h('li', {
      id: `quick-search-${i}`, role: 'option', class: p.all ? 'wt-search-suggest-all' : null, 'aria-selected': 'false',
      onpointerdown: e => e.preventDefault(), // keep the focus in the field
      onclick: () => choose(i),
    }, p.all ? t('All matches for “%s”', q) : h('span', { class: 'wt-search-suggest-name' }, p.label),
      p.life ? h('span', { class: 'wt-search-suggest-life' }, p.life) : null)));
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    mark(-1);
  }

  input.addEventListener('input', () => { if (people) show(); else load().then(show); });
  input.addEventListener('focus', () => { load(); if (input.value.trim() && people) show(); });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', e => {
    const open = !list.hidden;
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) show(); else mark((active + 1) % items.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (open) mark(active <= 0 ? items.length - 1 : active - 1); }
    else if (e.key === 'Enter' && open && active >= 0) { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape' && open) { e.preventDefault(); close(); }
    else if (e.key === 'Escape') { e.preventDefault(); collapse(); button.focus(); }
  });
})();
