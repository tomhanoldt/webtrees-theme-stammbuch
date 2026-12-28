/*
 * Geschichten: what the index and the story page both put on the page. Text
 * only: everything is added as text nodes and elements (h()), never HTML.
 * picker() is the field to choose one of many (a person, a place): type to
 * narrow, or open the list and pick. refLinks(), figures(), zoomable() and map()
 * are what a text and its places need: chain numbers as links, captions under
 * the pictures, pictures that open large, a map with numbered pins. wordNotes() opens the note at a word
 * the lexicon explains.
 */
(() => {
  'use strict';

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) {
      const v = attrs[k];
      if (v === false || v == null) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid);
    return e;
  }

  // the module sends its texts with "%%" already turned into "%"; a text it lacks keeps its "%%"
  const translator = T => (s, ...a) => { let i = 0; return (s in T ? T[s] : s.replace(/%%/g, '%')).replace(/%s/g, () => a[i++]); };

  const SVG = 'http://www.w3.org/2000/svg';
  const OUTLINE = 'M4 2h8a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H8l-3.5 3v-3H4a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3z';
  const LEFT_HALF = 'M8 2H4a3 3 0 0 0-3 3v4a3 3 0 0 0 3 3h.5v3L8 12z';

  /**
   * The small sign for a story someone told: a speech bubble ('full'), or half a one when part
   * of it is on record ('half'). `label` says in words how it came to us; it is the tooltip.
   */
  function bubble(kind, label) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('class', `gs-mark gs-mark-${kind}`);
    svg.setAttribute('role', 'img');
    if (label) {
      svg.setAttribute('aria-label', label);
      const title = document.createElementNS(SVG, 'title');
      title.textContent = label;
      svg.append(title);
    }
    const path = (d, filled) => {
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', d);
      p.setAttribute('class', filled ? 'gs-mark-fill' : 'gs-mark-line');
      svg.append(p);
    };
    if (kind === 'half') path(LEFT_HALF, true);
    path(OUTLINE, kind === 'full');
    return svg;
  }

  let pickers = 0;

  /**
   * A field to choose one of many, with the list under it: a combobox with a listbox as the
   * WAI-ARIA practices describe it (list autocomplete, nothing chosen until Enter or a click).
   * `options(typed)` says what to offer: groups [{label, items: [{value, label, hint}]}], a
   * group without a label has no heading. Typing narrows; a click or the arrow keys open the
   * list as it is; Arrow keys walk it, Enter takes one, Escape closes it, then empties the field.
   * `empty` is said when something is typed and nothing fits. `onPick(value)` gets the choice.
   */
  function picker({ label, placeholder, options, onPick, empty, caret }) {
    const id = `gs-pick-${++pickers}`;
    const list = h('ul', { class: 'gs-options', id: `${id}-list`, role: 'listbox', 'aria-label': label, hidden: true });
    const input = h('input', {
      type: 'text', class: 'gs-input', role: 'combobox', autocomplete: 'off', spellcheck: 'false', placeholder,
      'aria-label': label, 'aria-expanded': 'false', 'aria-controls': list.id, 'aria-autocomplete': 'list',
    });
    const box = h('div', { class: 'gs-pick-field' + (caret ? ' has-caret' : '') }, input, list);
    let rows = [];   // the options shown: {value, el}
    let active = -1;

    function move(to) {
      rows[active]?.el.setAttribute('aria-selected', 'false');
      active = rows.length ? (to + rows.length) % rows.length : -1;
      const el = rows[active]?.el;
      if (!el) { input.removeAttribute('aria-activedescendant'); return; }
      el.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', el.id);
      // keep it in sight, moving only the list
      if (el.offsetTop < list.scrollTop) list.scrollTop = el.offsetTop;
      else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight;
    }

    function close() {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      move(-1);
      rows = [];
    }

    function pick(value) {
      close();
      onPick(value);
    }

    function open() {
      const typed = input.value.trim();
      rows = [];
      const option = item => {
        const el = h('li', { class: 'gs-option', role: 'option', id: `${id}-${rows.length}`, 'aria-selected': 'false',
          onmousedown: e => e.preventDefault(), onclick: () => pick(item.value) },
          h('span', {}, item.label), item.hint ? h('span', { class: 'gs-option-hint' }, item.hint) : null);
        rows.push({ value: item.value, el });
        return el;
      };
      const kids = options(typed).filter(g => g.items.length).map((g, i) => (g.label
        ? h('li', { role: 'presentation' },
          h('div', { class: 'gs-options-head', id: `${id}-g${i}` }, g.label),
          h('ul', { role: 'group', 'aria-labelledby': `${id}-g${i}` }, ...g.items.map(option)))
        : g.items.map(option)));
      active = -1;
      input.removeAttribute('aria-activedescendant');
      if (!rows.length && !(typed && empty)) { close(); return; }
      list.replaceChildren(...(rows.length ? kids.flat() : [h('li', { class: 'gs-options-none', role: 'presentation' }, empty)]));
      list.hidden = false;
      list.scrollTop = 0;
      input.setAttribute('aria-expanded', 'true');
    }

    input.addEventListener('input', open);
    input.addEventListener('click', () => { if (list.hidden) open(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (list.hidden) open();
        move(e.key === 'ArrowDown' ? active + 1 : (active < 0 ? rows.length : active) - 1);
      } else if (e.key === 'Enter' && active >= 0) {
        e.preventDefault();
        pick(rows[active].value);
      } else if (e.key === 'Escape') {
        if (list.hidden) input.value = ''; else close();
      }
    });
    box.addEventListener('focusout', e => { if (!box.contains(e.relatedTarget)) close(); });
    return box;
  }

  // K23 and the mark of a paper of the research (METHODIK, METHODS) in the running text become links (StoryCore.linkRefs); not inside links or code
  function refLinks(root, refs) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: n => (n.parentElement.closest('a, code, pre') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const parts = window.StoryCore.linkRefs(node.data, refs || {});
      if (!parts.some(p => p.href)) continue;
      node.replaceWith(...parts.map(p => (p.href ? h('a', { href: p.href, class: 'gs-ref' }, p.text) : document.createTextNode(p.text))));
    }
  }

  // a picture alone in its paragraph (directly in `root`): a figure, its description as the caption
  function figures(root) {
    for (const p of root.querySelectorAll(':scope > p')) {
      const img = p.children.length === 1 && p.firstElementChild.tagName === 'IMG' && p.textContent.trim() === '' ? p.firstElementChild : null;
      if (!img) continue;
      p.replaceWith(h('figure', {}, img, img.alt ? h('figcaption', {}, img.alt) : null));
    }
  }

  /**
   * The pictures of a text open in the site's viewer (the theme's lightbox.js), where they can be
   * enlarged and saved: each says where it lies, what it shows (its caption) and under which
   * name it is saved (the file's own, not the address it is served from).
   */
  function zoomable(root) {
    for (const img of root.querySelectorAll('img')) {
      const address = img.currentSrc || img.src;
      if (!address) continue;
      img.dataset.lightbox = address;
      img.dataset.lightboxTitle = img.alt || '';
      try {
        // (on the site the address names the file in its query; in a static export it is the file)
        const where = new URL(address, location.href);
        const file = (where.searchParams.get('pfad') || (window.StammbuchData?.frozen ? decodeURIComponent(where.pathname) : '')).split('/').pop();
        if (file) img.dataset.lightboxName = file;
      } catch (e) { /* an address that is none: the browser names the file */ }
    }
  }

  /**
   * A map with one pin per place, on webtrees' Leaflet (`leaflet`: its setup). `points`:
   * {lat, lng, nummer, name, text}; a pin shows the numbers of its points in a circle (a pill
   * when several share the place, the first three and how many more) and opens what stands there: each point's name, its text, and
   * what `more(point)` adds (a link). `small`: a map inside a column of text. Returns the
   * Leaflet map, for a page that draws it anew (remove() it first).
   */
  function map(element, points, leaflet, { maxZoom, small, more }) {
    const L = window.L;
    const pin = numbers => L.divIcon({ className: 'gs-pin-icon', iconSize: [0, 0], html: h('span', { class: 'gs-pin' }, window.StoryCore.pinLabel(numbers)) });
    const popup = group => h('div', { class: 'gs-pop' }, group.points.map(p => h('div', { class: 'gs-pop-item' },
      h('strong', {}, p.name),
      p.text ? h('p', {}, p.text) : null,
      more ? more(p) : null)));

    const groups = window.StoryCore.bundle(points);
    const bounds = L.latLngBounds(groups.map(g => [g.lat, g.lng]));
    const fit = () => drawn.fitBounds(bounds, { padding: [36, 36], maxZoom });
    const drawn = window.webtrees.buildLeafletJsMap(element, leaflet, e => { e.preventDefault(); fit(); });
    // the page scrolls past the maps: the wheel never zooms, and on a phone a small map does not catch the finger
    drawn.scrollWheelZoom.disable();
    if (small && L.Browser.mobile) drawn.dragging.disable();
    for (const g of groups) {
      const names = g.points.map(p => p.name).filter(Boolean).join(', ');
      L.marker([g.lat, g.lng], { icon: pin(g.numbers), title: names, alt: names }).addTo(drawn).bindPopup(popup(g));
    }
    fit();
    return drawn;
  }

  /**
   * The words the lexicon explains (a.gs-term) in `scope` each open a small note at the word:
   * pointing at it, a tap or Enter (instead of leaving the page; the note has the way to the
   * lexicon). `said(word)` gives what the note shows, as nodes. Escape or a click elsewhere
   * closes it.
   */
  function wordNotes(scope, said) {
    const words = [...scope.querySelectorAll('a.gs-term')];
    if (!words.length) return;
    const note = h('div', { class: 'gs-note', id: 'gs-note', role: 'group', hidden: true });
    document.body.append(note);
    let open = null, timer = 0;
    const hide = () => {
      clearTimeout(timer);
      if (!open) return;
      open.setAttribute('aria-expanded', 'false');
      note.hidden = true;
      open = null;
    };
    const show = word => {
      clearTimeout(timer);
      if (open === word) return;
      hide();
      const parts = said(word);
      if (!parts || !parts.length) return;
      note.replaceChildren(...parts);
      note.setAttribute('aria-label', word.textContent);
      note.hidden = false;
      // under the word, inside the window
      const at = word.getBoundingClientRect();
      const room = document.documentElement.clientWidth;
      note.style.top = `${at.bottom + window.scrollY + 6}px`;
      note.style.left = `${Math.max(8, Math.min(at.left, room - note.offsetWidth - 8)) + window.scrollX}px`;
      word.setAttribute('aria-expanded', 'true');
      open = word;
    };
    const soon = () => { clearTimeout(timer); timer = setTimeout(hide, 250); };
    for (const word of words) {
      word.setAttribute('aria-expanded', 'false');
      word.setAttribute('aria-controls', note.id);
      word.addEventListener('click', e => {
        e.preventDefault();
        show(word);
        // opened with the keyboard: on to the note's link
        if (e.detail === 0) note.querySelector('a')?.focus();
      });
      word.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') show(word); });
      word.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') soon(); });
    }
    note.addEventListener('pointerenter', () => clearTimeout(timer));
    note.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') soon(); });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !open) return;
      const word = open;
      hide();
      word.focus();
    });
    document.addEventListener('click', e => { if (open && !note.contains(e.target) && !e.target.closest('a.gs-term')) hide(); });
    window.addEventListener('beforeprint', hide);
  }

  const canDraw = () => Boolean(window.webtrees?.buildLeafletJsMap && window.L);

  window.StoryDom = { h, translator, bubble, picker, refLinks, figures, zoomable, map, canDraw, wordNotes };
})();
