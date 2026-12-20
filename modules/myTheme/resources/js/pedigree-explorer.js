/*
 * Familienbuch interactive pedigree.
 *
 * The page (views/pedigree-page.phtml) holds the controls; the tree itself is
 * the fragment views/pedigree-chart.phtml renders for webtrees' pedigree route
 * with ?ajax=1. Changing person or depth fetches a new fragment; direction and
 * siblings only re-arrange the boxes already there. The address bar follows
 * every change, so links, reload and the back button keep working.
 *
 * chartUrl() and stateFromUrl() are pure and tested with node:test.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FbPedigreeExplorer = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * @param {string} template  route with __XREF__, __STYLE__ and __GENERATIONS__
   * @param {{xref:string, style:string, generations:number, siblings:boolean}} state
   * @param {boolean} [fragment]  the chart only, for fetch()
   */
  function chartUrl(template, state, fragment) {
    const url = template
      .replace('__XREF__', encodeURIComponent(state.xref))
      .replace('__STYLE__', encodeURIComponent(state.style))
      .replace('__GENERATIONS__', String(state.generations));
    const query = fragment ? 'ajax=1' : state.siblings ? 'siblings=1' : '';
    if (!query) return url;
    return url + (url.includes('?') ? '&' : '?') + query;
  }

  function stateFromUrl(href) {
    return { siblings: new URL(href).searchParams.get('siblings') === '1' };
  }

  const MIN_SCALE = 0.3;
  const MAX_SCALE = 2;
  const STEP = 1.25;

  const clamp = scale => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

  /** Scale that fits the whole tree into the stage; never enlarges. */
  function fitScale(chart, stage) {
    return clamp(Math.min(1, stage.w / chart.w, stage.h / chart.h));
  }

  /** One zoom step in or out (direction 1 or -1). */
  function stepScale(scale, direction) {
    return clamp(Math.round(scale * (direction > 0 ? STEP : 1 / STEP) * 1000) / 1000);
  }

  /** Scroll offsets that keep the content point under `pointer` in place. */
  function scrollAfterZoom(scroll, pointer, from, to) {
    return {
      left: ((scroll.left + pointer.x) / from) * to - pointer.x,
      top: ((scroll.top + pointer.y) / from) * to - pointer.y,
    };
  }

  const api = { chartUrl, stateFromUrl, fitScale, stepScale, scrollAfterZoom, MIN_SCALE, MAX_SCALE };
  if (typeof document === 'undefined') return api;

  /* ---------------------------------------------------------------- page */

  const page = document.getElementById('fb-tree');
  if (!page) return api;

  const layout = window.FbPedigree;
  const stage = document.getElementById('fb-tree-stage');
  const world = document.getElementById('fb-tree-world');
  const status = document.getElementById('fb-tree-status');
  const title = document.getElementById('fb-tree-title');
  const person = document.getElementById('fb-tree-xref');
  const depth = document.getElementById('fb-tree-generations');
  const depthOut = document.getElementById('fb-tree-generations-out');
  const siblingsSwitch = document.getElementById('fb-tree-siblings');
  const scaleOut = document.getElementById('fb-tree-scale');
  const pop = document.getElementById('fb-pop');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  let state = {
    xref: page.dataset.xref,
    style: page.dataset.style,
    generations: Number(page.dataset.generations),
    siblings: stateFromUrl(location.href).siblings,
  };
  let loaded = null; // the state the chart on screen was fetched for
  let request = null;
  let scale = 1;
  const fragments = new Map(); // fetched charts by URL: going back and forth is instant

  function chart() {
    return world.querySelector('.fb-pedigree');
  }

  function syncControls() {
    depth.value = state.generations;
    depthOut.value = state.generations;
    siblingsSwitch.checked = state.siblings;
    const radio = page.querySelector(`input[name="fb-tree-style"][value="${state.style}"]`);
    if (radio) radio.checked = true;
  }

  function remember(push) {
    const url = chartUrl(page.dataset.url, state);
    if (push) history.pushState(state, '', url);
    else history.replaceState(state, '', url);
  }

  /* --------------------------------------------------------------- zoom */

  // The chart keeps its own size; the world around it takes the scaled size
  // so the stage scrolls over exactly what is visible.
  function applyScale() {
    const el = chart();
    scaleOut.value = `${Math.round(scale * 100)} %`;
    if (!el) return;
    el.style.transform = `scale(${scale})`;
    world.style.width = `${el.offsetWidth * scale}px`;
    world.style.height = `${el.offsetHeight * scale}px`;
  }

  function zoomTo(next, pointer) {
    next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next));
    if (next === scale) return;
    const box = stage.getBoundingClientRect();
    const at = pointer || { x: box.width / 2, y: box.height / 2 };
    const inset = worldOffset();
    const scroll = scrollAfterZoom(
      { left: stage.scrollLeft - inset.left, top: stage.scrollTop - inset.top }, at, scale, next);
    scale = next;
    hidePop();
    applyScale();
    const after = worldOffset();
    stage.scrollLeft = scroll.left + after.left;
    stage.scrollTop = scroll.top + after.top;
  }

  // Where the world starts inside the scrolled stage (padding, centring).
  function worldOffset() {
    const s = stage.getBoundingClientRect();
    const w = world.getBoundingClientRect();
    return { left: w.left - s.left + stage.scrollLeft, top: w.top - s.top + stage.scrollTop };
  }

  function fit() {
    const el = chart();
    if (!el) return;
    const style = getComputedStyle(stage);
    const room = {
      w: stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
      h: stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
    };
    scale = fitScale({ w: el.offsetWidth, h: el.offsetHeight }, room);
    applyScale();
    stage.scrollTo({ left: 0, top: 0 });
  }

  page.querySelector('.fb-tree-zoom').addEventListener('click', event => {
    const button = event.target.closest('[data-zoom]');
    if (!button) return;
    if (button.dataset.zoom === 'fit') fit();
    else zoomTo(stepScale(scale, Number(button.dataset.zoom)));
  });

  const full = document.getElementById('fb-tree-full');
  if (!page.requestFullscreen) full.hidden = true;
  full.addEventListener('click', () => {
    if (document.fullscreenElement === page) document.exitFullscreen();
    else page.requestFullscreen().catch(() => {});
  });
  document.addEventListener('fullscreenchange', () => {
    full.setAttribute('aria-pressed', String(document.fullscreenElement === page));
    hidePop();
  });

  // Pinch on a trackpad arrives as a wheel event with ctrlKey; plain wheel scrolls.
  stage.addEventListener('wheel', event => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    const box = stage.getBoundingClientRect();
    zoomTo(scale * Math.exp(-event.deltaY * 0.01), { x: event.clientX - box.left, y: event.clientY - box.top });
  }, { passive: false });

  /* ---------------------------------------------------------------- pan */

  // Drag the canvas with the mouse. A drag that moved does not count as a click.
  let drag = null;
  let dragged = false;

  stage.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    if (event.target.closest('a, input, select, [data-action="info"], [data-action="children"]')) return;
    drag = { x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop, id: event.pointerId };
    dragged = false;
  });

  stage.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!dragged && Math.hypot(dx, dy) < 4) return;
    if (!dragged) {
      dragged = true;
      stage.setPointerCapture(drag.id);
      stage.classList.add('fb-tree-dragging');
      hidePop();
    }
    stage.scrollLeft = drag.left - dx;
    stage.scrollTop = drag.top - dy;
  });

  function endDrag() {
    drag = null;
    stage.classList.remove('fb-tree-dragging');
  }
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
  stage.addEventListener('click', event => {
    if (dragged) {
      event.stopPropagation();
      event.preventDefault();
      dragged = false;
    }
  }, true);

  /* ------------------------------------------------------------ arrange */

  // Where every person is now in chart coordinates, to glide from there (FLIP).
  function positions(el) {
    const out = new Map();
    if (!el) return out;
    const origin = el.getBoundingClientRect();
    for (const node of el.querySelectorAll('.fb-pedigree-node')) {
      if (node.offsetParent === null) continue;
      const r = node.getBoundingClientRect();
      out.set(node.dataset.xref, { x: (r.left - origin.left) / scale, y: (r.top - origin.top) / scale, abs: r });
    }
    return out;
  }

  function arrange(el, before, anchor) {
    el.dataset.orientation = state.style;
    el.classList.toggle('fb-pedigree-with-siblings', state.siblings);
    el.classList.remove('fb-pedigree-moving');
    layout.layoutChart(el);
    applyScale();

    // Keep the anchor person on the same spot of the screen: the camera follows.
    if (anchor && before.has(anchor)) {
      const node = el.querySelector(`.fb-pedigree-node[data-xref="${CSS.escape(anchor)}"]`);
      if (node) {
        const now = node.getBoundingClientRect();
        const was = before.get(anchor).abs;
        stage.scrollLeft += now.left - was.left;
        stage.scrollTop += now.top - was.top;
      }
    }

    if (reducedMotion.matches || before.size === 0) return;

    const moved = [];
    const shift = new Map();
    if (anchor && before.has(anchor)) {
      // old positions are relative to the old chart; re-base them on the anchor
      const node = el.querySelector(`.fb-pedigree-node[data-xref="${CSS.escape(anchor)}"]`);
      const target = node ? parseTranslate(node.style.transform) : null;
      if (target) shift.set('dx', target.x - before.get(anchor).x).set('dy', target.y - before.get(anchor).y);
    }
    for (const node of el.querySelectorAll('.fb-pedigree-node')) {
      if (node.offsetParent === null) continue;
      const target = node.style.transform;
      const old = before.get(node.dataset.xref);
      if (old) {
        node.style.transform = `translate(${old.x + (shift.get('dx') || 0)}px, ${old.y + (shift.get('dy') || 0)}px)`;
      } else {
        node.classList.add('fb-pedigree-new');
      }
      moved.push([node, target]);
    }
    el.getBoundingClientRect(); // commit the start positions
    el.classList.add('fb-pedigree-moving');
    for (const [node, target] of moved) {
      node.style.transform = target;
      node.classList.remove('fb-pedigree-new');
    }
  }

  function parseTranslate(transform) {
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(transform);
    return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
  }

  function rearrange() {
    const el = chart();
    if (el) arrange(el, positions(el), state.xref);
  }

  /* --------------------------------------------------------------- load */

  async function load(push) {
    if (request) request.abort();
    request = new AbortController();
    const wanted = { ...state };
    const url = chartUrl(page.dataset.url, wanted, true);
    hidePop();

    let html = fragments.get(url);
    if (html === undefined) {
      stage.setAttribute('aria-busy', 'true');
      status.textContent = 'Stammbaum wird geladen …';
      status.classList.remove('fb-tree-error');
      try {
        const response = await fetch(url, {
          credentials: 'same-origin',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
          signal: request.signal,
        });
        if (!response.ok) throw new Error(String(response.status));
        html = await response.text();
      } catch (error) {
        if (error.name === 'AbortError') return;
        stage.setAttribute('aria-busy', 'false');
        showError();
        return;
      }
    }

    const template = document.createElement('template');
    template.innerHTML = html;
    const next = template.content.querySelector('.fb-pedigree');
    if (!next) {
      stage.setAttribute('aria-busy', 'false');
      showError();
      return;
    }
    fragments.set(url, html);

    const first = !chart();
    const before = positions(chart());
    const hadFocus = stage.contains(document.activeElement);
    world.replaceChildren(next);
    arrange(next, before, wanted.xref);
    loaded = wanted;
    showTitle(next);
    stage.setAttribute('aria-busy', 'false');
    status.textContent = '';
    remember(push);
    if (first) reveal(next);
    // The button that was clicked is gone; keyboard users continue at the new start.
    if (hadFocus) {
      const start = next.querySelector('.fb-pedigree-node[data-key="1"] .fb-box-name');
      if (start) start.focus({ preventScroll: true });
    }
  }

  function showError() {
    status.classList.add('fb-tree-error');
    status.textContent = 'Der Stammbaum konnte nicht geladen werden. ';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn btn-sm btn-outline-primary';
    retry.textContent = 'Erneut laden';
    retry.addEventListener('click', () => load(false));
    status.append(retry);
  }

  function showTitle(el) {
    const name = el.dataset.name || '';
    title.textContent = page.dataset.title.replace('__NAME__', name);
    document.title = title.textContent;
    if (person.tomselect && person.value !== el.dataset.xref) {
      person.tomselect.addOption({ value: el.dataset.xref, text: name });
      person.tomselect.setValue(el.dataset.xref, true);
    }
  }

  // Bring the person the tree starts from into view.
  function reveal(el) {
    const start = el.querySelector('.fb-pedigree-node[data-key="1"]');
    if (!start) return;
    const s = stage.getBoundingClientRect();
    const r = start.getBoundingClientRect();
    if (r.left < s.left || r.right > s.right || r.top < s.top || r.bottom > s.bottom) {
      stage.scrollLeft += r.left - s.left - (s.width - r.width) / 2;
      stage.scrollTop += r.top - s.top - (s.height - r.height) / 2;
    }
  }

  /* ------------------------------------------------------------ popover */

  let popFor = null;
  let popTimer = 0;

  function showPop(button, kind) {
    clearTimeout(popTimer);
    if (popFor === button || !button.isConnected) return;
    const template = button.closest('.fb-box').querySelector(kind === 'children' ? 'template.fb-box-children' : 'template.fb-box-info');
    if (!template) return;
    if (popFor) popFor.setAttribute('aria-expanded', 'false');
    popFor = button;
    button.setAttribute('aria-expanded', 'true');
    pop.setAttribute('aria-label', button.getAttribute('aria-label'));
    pop.replaceChildren(template.content.cloneNode(true));
    if (!pop.matches(':popover-open')) pop.showPopover();
    place(button);
  }

  function place(button) {
    const r = button.getBoundingClientRect();
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    const margin = 8;
    let left = r.right + margin;
    if (left + w > innerWidth - margin) left = r.left - w - margin;
    left = Math.max(margin, Math.min(left, innerWidth - w - margin));
    let top = r.top + r.height / 2 - h / 2;
    top = Math.max(margin, Math.min(top, innerHeight - h - margin));
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  function hidePop() {
    clearTimeout(popTimer);
    if (!popFor) return;
    popFor.setAttribute('aria-expanded', 'false');
    popFor = null;
    if (pop.matches(':popover-open')) pop.hidePopover();
  }

  function hidePopSoon() {
    clearTimeout(popTimer);
    popTimer = setTimeout(hidePop, 200);
  }

  stage.addEventListener('pointerover', event => {
    const button = event.target.closest('[data-action="info"]');
    if (button && event.pointerType === 'mouse' && !drag) {
      clearTimeout(popTimer);
      popTimer = setTimeout(() => showPop(button, 'info'), 120);
    }
  });
  stage.addEventListener('pointerout', event => {
    const button = event.target.closest('[data-action="info"]');
    if (button && button === popFor && event.pointerType === 'mouse') hidePopSoon();
    else if (button && !popFor) clearTimeout(popTimer);
  });
  pop.addEventListener('pointerenter', () => clearTimeout(popTimer));
  pop.addEventListener('pointerleave', () => {
    if (popFor && popFor.dataset.action === 'info') hidePopSoon();
  });
  stage.addEventListener('focusin', event => {
    const button = event.target.closest('[data-action="info"]');
    if (button && button.matches(':focus-visible')) showPop(button, 'info');
  });
  stage.addEventListener('focusout', event => {
    if (event.target.closest('[data-action="info"]') && !pop.contains(event.relatedTarget)) hidePopSoon();
  });
  pop.addEventListener('focusout', event => {
    if (!pop.contains(event.relatedTarget) && event.relatedTarget !== popFor) hidePopSoon();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && popFor) {
      const button = popFor;
      hidePop();
      button.focus();
    }
  });
  document.addEventListener('pointerdown', event => {
    if (popFor && !pop.contains(event.target) && !popFor.contains(event.target)) hidePop();
  });
  stage.addEventListener('scroll', () => {
    if (popFor) place(popFor);
  }, { passive: true });

  /* ------------------------------------------------------------ actions */

  function focusOn(xref) {
    if (!xref || xref === state.xref) return;
    state = { ...state, xref };
    load(true);
  }

  page.addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'focus') {
      focusOn(button.dataset.xref);
    } else if (popFor === button) {
      hidePop();
    } else {
      showPop(button, action);
      if (action === 'children') {
        const firstChild = pop.querySelector('button');
        if (firstChild) firstChild.focus();
      }
    }
  });

  person.addEventListener('change', () => focusOn(person.value));

  let depthTimer = 0;
  depth.addEventListener('input', () => {
    depthOut.value = depth.value;
    clearTimeout(depthTimer);
    depthTimer = setTimeout(() => {
      if (Number(depth.value) === state.generations) return;
      state = { ...state, generations: Number(depth.value) };
      load(false);
    }, 200);
  });

  siblingsSwitch.addEventListener('change', () => {
    state = { ...state, siblings: siblingsSwitch.checked };
    remember(false);
    rearrange();
  });

  for (const radio of page.querySelectorAll('input[name="fb-tree-style"]')) {
    radio.addEventListener('change', () => {
      state = { ...state, style: radio.value };
      remember(false);
      rearrange();
      reveal(chart());
    });
  }

  window.addEventListener('popstate', event => {
    if (!event.state) return;
    state = event.state;
    syncControls();
    if (loaded && loaded.xref === state.xref && loaded.generations === state.generations) rearrange();
    else load(false);
  });

  window.addEventListener('resize', () => {
    if (popFor) place(popFor);
  });

  syncControls();
  // Box sizes depend on the web fonts; measure once they are there.
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => load(false));

  return api;
});
