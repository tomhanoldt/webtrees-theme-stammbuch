/*
 * A picture, large: one viewer for every picture the site shows. A click (or Enter) on a
 * picture opens it over the page; there it can be enlarged and moved, with the buttons, the
 * wheel, a double click, the keys, or two fingers, and saved. Several pictures that belong
 * together are turned like pages.
 *
 * What opens it, anywhere on a page:
 *   - an element with data-lightbox="<address of the picture>", and optionally
 *     data-lightbox-title (what is to be seen), data-lightbox-original (the address of the
 *     picture in its full size: loaded once the reader enlarges, and the one that is saved),
 *     data-lightbox-name (the file name to save it under), data-lightbox-more-href and
 *     data-lightbox-more-label (a link shown with the picture, to its record);
 *   - webtrees' own pictures of media (a.gallery with an image type).
 * The pictures inside one element with data-lightbox-group belong together; without such an
 * element, all pictures of the page do.
 *
 * A video from YouTube or Vimeo is played here too, when someone asks for it and not before:
 * until then a page loads nothing from either. What starts it is an element with
 * data-video="<id of the video>" (video.js says what an id is) and optionally data-video-title;
 * with data-video-inline it plays where it stands (in a story's text), otherwise over the page.
 * The player is YouTube's address without cookies, or Vimeo's with tracking switched off
 * (video.js, tested). Held with a modifier key, a link opens as links do.
 *
 * Text only: everything is added as text nodes and elements, never HTML. The arithmetic is in
 * zoom.js (tested); the texts come from the theme (#fb-lightbox-texts).
 */
(() => {
  'use strict';

  const Z = window.StammbuchZoom;
  const source = document.getElementById('fb-lightbox-texts');
  if (!Z || !source || typeof HTMLDialogElement === 'undefined') return;
  const TEXTS = JSON.parse(source.textContent);
  // the theme sends its texts with "%%" already turned into "%"; a text it lacks keeps its "%%"
  const t = (s, ...a) => { let i = 0; return (s in TEXTS ? TEXTS[s] : s.replace(/%%/g, '%')).replace(/%s/g, () => a[i++]); };

  const OPENERS = '[data-lightbox], a.gallery[type^="image/"]';
  const SVG = 'http://www.w3.org/2000/svg';
  const ICONS = {
    close: 'M6 6l12 12M18 6L6 18',
    smaller: 'M5 12h14',
    larger: 'M12 5v14M5 12h14',
    whole: 'M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4',
    save: 'M12 4v11M7 11l5 5 5-5M5 20h14',
    before: 'M15 5l-7 7 7 7',
    after: 'M9 5l7 7-7 7',
  };
  const PAN = 80;        // pixels one press of an arrow key moves an enlarged picture
  const TAP = 6;         // pixels a finger may slip and still have tapped
  const TWICE = 320;     // milliseconds between the two taps of a double tap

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

  function icon(name) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  const button = (name, label, extra, onclick) => h('button', { type: 'button', class: `fb-lb-btn ${extra}`, title: label, 'aria-label': label, onclick }, icon(name));

  /* ---------- what a picture on the page says about itself ---------- */

  function itemOf(el) {
    if (el.dataset.lightbox) {
      return {
        src: el.dataset.lightbox,
        original: el.dataset.lightboxOriginal || '',
        title: el.dataset.lightboxTitle || el.getAttribute('alt') || '',
        name: el.dataset.lightboxName || '',
        moreHref: el.dataset.lightboxMoreHref || '',
        moreLabel: el.dataset.lightboxMoreLabel || '',
      };
    }
    return { src: el.href, original: '', title: el.dataset.title || el.querySelector('img')?.alt || '', name: '', moreHref: '', moreLabel: '' };
  }

  // the pictures that belong with one: those of its group that are on the page right now, each once
  function groupOf(el) {
    const root = el.closest('[data-lightbox-group]') || document;
    const seen = new Set();
    const items = [];
    let index = 0;
    for (const other of root.querySelectorAll(OPENERS)) {
      if (other !== el && other.getClientRects().length === 0) continue;
      const item = itemOf(other);
      if (other === el) index = seen.has(item.src) ? items.findIndex(i => i.src === item.src) : items.length;
      if (seen.has(item.src)) continue;
      seen.add(item.src);
      items.push(item);
    }
    return { items, index };
  }

  /**
   * A picture that is no link and no button gets what a button has: a place in the order of the
   * Tab key and a name. (Links and buttons that open a picture need nothing.)
   */
  function upgrade(root) {
    for (const el of root.querySelectorAll('[data-lightbox]')) {
      if (el.matches('a, button') || el.hasAttribute('tabindex')) continue;
      const title = el.dataset.lightboxTitle || el.getAttribute('alt') || '';
      el.setAttribute('tabindex', '0');
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', title ? t('Show the picture large: %s', title) : t('Show the picture large'));
    }
  }

  /* ---------- the viewer, made when the first picture is opened ---------- */

  let ui = null;
  let items = [];
  let index = 0;
  let opener = null;
  let natural = null;                     // the size of the picture shown, in its own pixels
  let view = { w: 1, h: 1 };              // the room it has
  let state = { scale: 1, x: 0, y: 0 };
  let full = false;                       // the picture in its full size has taken the place of the one shown first
  let loading = 0;                        // counts what was asked for: an answer for an earlier picture is dropped

  const fingers = new Map();              // pointer id => {x, y} in the room
  let stroke = null;                      // one finger: where it came down, where it is, whether it moved
  let pinchFrom = null;                   // two fingers: where they came down, and on what
  let lastTap = null;

  function build() {
    const img = h('img', { class: 'fb-lb-img', alt: '', draggable: 'false', hidden: true });
    const note = h('p', { class: 'fb-lb-note', hidden: true }, t('The picture could not be loaded.'));
    const stage = h('div', { class: 'fb-lb-stage' }, img, note);
    const title = h('span', { class: 'fb-lb-title' });
    const more = h('a', { class: 'fb-lb-more', hidden: true });
    const count = h('span', { class: 'fb-lb-count' });
    const size = h('span', { class: 'fb-lb-size', 'aria-live': 'polite' });
    const smaller = button('smaller', t('Make the picture smaller'), '', () => set(Z.step(state, -1, view, natural)));
    const larger = button('larger', t('Make the picture larger'), '', () => set(Z.step(state, 1, view, natural)));
    const whole = button('whole', t('Fit the picture to the window'), '', () => set(Z.fit(view, natural)));
    const save = h('a', { class: 'fb-lb-btn', title: t('Download the picture'), 'aria-label': t('Download the picture'), download: '' }, icon('save'));
    const close = button('close', t('Close the picture'), 'fb-lb-close', () => dialog.close());
    const before = button('before', t('Previous picture'), 'fb-lb-turn fb-lb-before', () => turn(-1));
    const after = button('after', t('Next picture'), 'fb-lb-turn fb-lb-after', () => turn(1));
    const dialog = h('dialog', { class: 'fb-lb', 'aria-label': t('Picture, enlarged') },
      stage, before, after, close,
      h('div', { class: 'fb-lb-foot' },
        h('p', { class: 'fb-lb-caption' }, title, more, count),
        h('div', { class: 'fb-lb-tools' }, smaller, size, larger, whole, save)));
    document.body.append(dialog);
    ui = { dialog, stage, img, note, title, more, count, size, smaller, larger, whole, save, before, after, close };

    // (the picture in its full size taking the place of the one shown first loads too: that one is placed already)
    img.addEventListener('load', () => { if (!natural) shown(img); });
    img.addEventListener('error', () => { img.hidden = true; note.hidden = false; });
    dialog.addEventListener('close', closed);
    // (on a large screen the viewer is a box over the page: a click on the page around it closes)
    dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
    // the page behind must not hear the keys (its own arrows, its own Escape)
    dialog.addEventListener('keydown', e => { keys(e); e.stopPropagation(); });
    stage.addEventListener('wheel', wheel, { passive: false });
    stage.addEventListener('pointerdown', down);
    stage.addEventListener('pointermove', move);
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    new ResizeObserver(resized).observe(stage);
  }

  const room = () => { const r = ui.stage.getBoundingClientRect(); return { w: Math.max(1, r.width), h: Math.max(1, r.height) }; };
  const inRoom = e => { const r = ui.stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  // put the picture where `next` says, and say what the buttons can still do
  function set(next) {
    if (!natural) return;
    state = next;
    const { img, stage, size, smaller, larger, whole } = ui;
    img.style.transform = `translate(${state.x}px, ${state.y}px) scale(${state.scale})`;
    const fits = Z.isFit(state, view, natural);
    stage.classList.toggle('is-large', !fits);
    size.textContent = `${Z.percent(state, view, natural)} %`;
    smaller.disabled = fits;
    whole.disabled = fits;
    larger.disabled = Z.step(state, 1, view, natural).scale === state.scale;
    if (!fits) wantFull();
  }

  function show(i) {
    index = (i + items.length) % items.length;
    const item = items[index];
    const { img, note, title, more, count, save, before, after } = ui;
    natural = null;
    full = false;
    loading++;
    img.hidden = true;
    note.hidden = true;
    img.alt = item.title;
    img.src = item.src;
    title.textContent = item.title;
    more.hidden = !item.moreHref;
    if (item.moreHref) { more.href = item.moreHref; more.textContent = item.moreLabel; }
    count.textContent = items.length > 1 ? t('Picture %s of %s', index + 1, items.length) : '';
    save.href = item.original || item.src;
    save.setAttribute('download', item.name);
    before.hidden = after.hidden = items.length < 2;
    ui.size.textContent = '';
  }

  // the picture is there: it starts whole
  function shown(img) {
    natural = { w: img.naturalWidth || view.w, h: img.naturalHeight || view.h };
    img.width = natural.w;
    img.height = natural.h;
    view = room();
    img.hidden = false;
    set(Z.fit(view, natural));
  }

  /**
   * The reader enlarges a picture that was shown in a size made for the screen: its full size is
   * fetched and takes its place, at the same spot and as large on the screen as before.
   */
  function wantFull() {
    const item = items[index];
    if (full || !item.original || item.original === item.src) return;
    full = true;
    const asked = loading;
    const big = new Image();
    big.addEventListener('load', () => {
      if (asked !== loading || !natural || !big.naturalWidth) return;
      const by = natural.w / big.naturalWidth;
      natural = { w: big.naturalWidth, h: big.naturalHeight };
      ui.img.width = natural.w;
      ui.img.height = natural.h;
      ui.img.src = item.original;
      set({ scale: state.scale * by, x: state.x, y: state.y });
    });
    big.src = item.original;
  }

  const turn = by => { if (items.length > 1) show(index + by); };

  function resized() {
    if (!ui.dialog.open || !natural) return;
    const before = view;
    view = room();
    set(Z.refit(state, before, view, natural));
  }

  /* ---------- wheel, keys, fingers ---------- */

  function wheel(e) {
    if (!natural) return;
    e.preventDefault();
    // (a pinch on a trackpad arrives as a wheel with the control key, in finer steps)
    set(Z.zoomAt(state, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), inRoom(e), view, natural));
  }

  function keys(e) {
    if (!natural || e.altKey || e.ctrlKey || e.metaKey) return;
    const large = !Z.isFit(state, view, natural);
    const moves = { ArrowLeft: [PAN, 0], ArrowRight: [-PAN, 0], ArrowUp: [0, PAN], ArrowDown: [0, -PAN] }[e.key];
    if (e.key === '+' || e.key === '=') set(Z.step(state, 1, view, natural));
    else if (e.key === '-') set(Z.step(state, -1, view, natural));
    else if (e.key === '0') set(Z.fit(view, natural));
    else if (moves && large) set(Z.pan(state, moves[0], moves[1], view, natural));
    else if (e.key === 'ArrowLeft') turn(-1);
    else if (e.key === 'ArrowRight') turn(1);
    else return;
    e.preventDefault();
  }

  function down(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    ui.stage.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, inRoom(e));
    if (fingers.size === 1) {
      stroke = { from: inRoom(e), at: inRoom(e), moved: false, onPicture: e.target === ui.img, whole: !natural || Z.isFit(state, view, natural) };
    } else if (fingers.size === 2 && natural) {
      stroke = null;
      pinchFrom = { state, points: [...fingers.values()] };
    }
    ui.stage.classList.add('is-held');
  }

  function move(e) {
    if (!fingers.has(e.pointerId) || !natural) return;
    const at = inRoom(e);
    fingers.set(e.pointerId, at);
    if (fingers.size === 2 && pinchFrom) {
      set(Z.pinch(pinchFrom.state, pinchFrom.points, [...fingers.values()], view, natural));
    } else if (stroke) {
      if (Math.hypot(at.x - stroke.from.x, at.y - stroke.from.y) > TAP) stroke.moved = true;
      if (!stroke.whole) set(Z.pan(state, at.x - stroke.at.x, at.y - stroke.at.y, view, natural));
      stroke.at = at;
    }
  }

  function up(e) {
    if (!fingers.has(e.pointerId)) return;
    fingers.delete(e.pointerId);
    if (fingers.size === 1) {
      // one of two fingers left: the other goes on moving the picture, from where it is
      const at = [...fingers.values()][0];
      pinchFrom = null;
      stroke = { from: at, at, moved: true, onPicture: true, whole: false };
      return;
    }
    ui.stage.classList.remove('is-held');
    pinchFrom = null;
    const done = stroke;
    stroke = null;
    if (!done || e.type === 'pointercancel') return;
    if (!done.moved) tapped(done);
    else if (done.whole) turn(Z.swipe(done.at.x - done.from.x, done.at.y - done.from.y));
  }

  // a tap beside the picture closes; two taps on it enlarge it there, or show it whole again
  function tapped(done) {
    if (!done.onPicture) { ui.dialog.close(); return; }
    const now = performance.now();
    if (natural && lastTap && now - lastTap.time < TWICE && Math.hypot(done.at.x - lastTap.x, done.at.y - lastTap.y) < 30) {
      lastTap = null;
      set(Z.toggle(state, done.at, view, natural));
    } else {
      lastTap = { time: now, x: done.at.x, y: done.at.y };
    }
  }

  /* ---------- opening and closing ---------- */

  /** Opens the viewer on one of several pictures ({src, title, original, name, moreHref, moreLabel}); `from` gets the focus back. */
  function open(list, at, from) {
    if (!list.length) return;
    if (!ui) build();
    items = list;
    opener = from || null;
    fingers.clear();
    stroke = pinchFrom = lastTap = null;
    document.documentElement.classList.add('fb-lb-open');
    if (!ui.dialog.open) ui.dialog.showModal();
    view = room();
    show(at);
    ui.close.focus();
  }

  function closed() {
    document.documentElement.classList.remove('fb-lb-open');
    loading++;
    natural = null;
    ui.img.hidden = true;
    ui.img.removeAttribute('src');
    if (opener && document.contains(opener)) opener.focus();
    opener = null;
  }

  function openFrom(el) {
    const { items: list, index: at } = groupOf(el);
    open(list, at, el);
  }

  // before the page's own handlers (webtrees opens its pictures in a viewer of its own): this one takes the click
  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const el = e.target instanceof Element ? e.target.closest(OPENERS) : null;
    if (!el || el.closest('.fb-lb')) return;
    e.preventDefault();
    e.stopPropagation();
    openFrom(el);
  }, true);

  // Enter and the space bar on a picture that was given the place of a button (upgrade())
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target instanceof Element && e.target.matches('[data-lightbox][role="button"]') ? e.target : null;
    if (!el) return;
    e.preventDefault();
    openFrom(el);
  });

  /* ---------- videos ---------- */

  const V = window.StammbuchVideo;
  let player = null;       // the viewer for a video over the page, made when the first one is played
  let playedFrom = null;

  // The player of YouTube or Vimeo for one video. It may play, go full screen and open its own site
  // in a new tab; it may not move this page elsewhere. It is told the site's address only, not the page's.
  function frame(video, title) {
    return h('iframe', {
      class: 'fb-video-player', src: V.embedUrl(video), title: title || t('Video from %s', V.host(video)),
      allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', allowfullscreen: true,
      sandbox: 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox',
      referrerpolicy: 'strict-origin-when-cross-origin',
    });
  }

  function buildPlayer() {
    const stage = h('div', { class: 'fb-vp-stage' });
    const title = h('span', { class: 'fb-lb-title' });
    const more = h('a', { class: 'fb-lb-more', target: '_blank', rel: 'noopener' });
    const close = button('close', t('Close the video'), 'fb-lb-close', () => dialog.close());
    const dialog = h('dialog', { class: 'fb-lb fb-vp' },
      stage, close, h('div', { class: 'fb-lb-foot' }, h('p', { class: 'fb-lb-caption' }, title, more)));
    document.body.append(dialog);
    player = { dialog, stage, title, more, close };
    dialog.addEventListener('close', () => {
      document.documentElement.classList.remove('fb-lb-open');
      stage.replaceChildren();   // the video stops
      if (playedFrom && document.contains(playedFrom)) playedFrom.focus();
      playedFrom = null;
    });
    dialog.addEventListener('keydown', e => e.stopPropagation());
    // a click beside the video closes, and so does one on the page around the box
    stage.addEventListener('click', e => { if (e.target === stage) dialog.close(); });
    dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  }

  /** Plays a video over the page; `from` gets the focus back. False when `video` is no id of one. */
  function play(video, title, from) {
    if (!V || !V.embedUrl(video)) return false;
    if (!player) buildPlayer();
    playedFrom = from || null;
    player.dialog.setAttribute('aria-label', t('Video from %s', V.host(video)));
    player.title.textContent = title || '';
    player.more.href = V.watchUrl(video);
    player.more.textContent = t('Open on %s', V.host(video));
    player.stage.replaceChildren(frame(video, title));
    document.documentElement.classList.add('fb-lb-open');
    if (!player.dialog.open) player.dialog.showModal();
    player.close.focus();
    return true;
  }

  /** Plays a video where its tile stands: the player takes the tile's place. */
  function playInPlace(el, video, title) {
    if (!V || !V.embedUrl(video)) return false;
    const box = h('div', { class: 'fb-video-frame' }, frame(video, title));
    el.replaceWith(box);
    box.firstChild.focus();
    return true;
  }

  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const el = e.target instanceof Element ? e.target.closest('[data-video]') : null;
    if (!el || el.closest('.fb-lb')) return;
    const title = el.dataset.videoTitle || el.textContent.trim();
    const played = el.hasAttribute('data-video-inline') ? playInPlace(el, el.dataset.video, title) : play(el.dataset.video, title, el);
    // (anything that is no video stays what it is: a link goes where it leads)
    if (played) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  upgrade(document);
  window.StammbuchLightbox = { open, upgrade, play };
})();
