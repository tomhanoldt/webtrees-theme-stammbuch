/*
 * Aufgaben, the page: every task in groups (mine, free, with others,
 * waiting, finished), filtered with one click and while typing.
 */
(function () {
  'use strict';

  const V = window.TaskView.create(document.getElementById('au-data'));
  const { RAW, t, h, R } = V;
  const $ = id => document.getElementById(id);

  const lines = R.lines(V.model, RAW.myself);
  const ctx = { model: V.model, lines, names: V.names };
  const state = { kinds: new Set(), lines: new Set(), important: false, text: '' };

  const GROUPS = [
    ['mine', t('Mine'), t('Nothing taken over yet. Pick one from the free tasks.')],
    ['free', t('Free'), t('No free task at the moment.')],
    ['others', t('Taken by others'), ''],
    ['waiting', t('Waiting for an answer'), ''],
    ['finished', t('Finished'), ''],
  ];
  // which groups are open: the ones that need someone, and the one in the address (#mine)
  const open = new Set(['mine', 'free', 'waiting']);
  if (location.hash) open.add(location.hash.slice(1));

  function chip(label, pressed, onclick) {
    return h('button', { type: 'button', class: 'au-chip', 'aria-pressed': String(pressed), onclick }, label);
  }
  const toggle = (set, key) => { if (set.has(key)) set.delete(key); else set.add(key); };

  function drawFilters() {
    const kinds = [...new Set(RAW.tasks.map(R.kindOf))];
    const order = [...R.KINDS, 'other'];
    kinds.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    $('au-kinds').replaceChildren(
      chip(t('Important'), state.important, () => { state.important = !state.important; update(); }),
      ...kinds.map(k => chip(V.KIND[k], state.kinds.has(k), () => { toggle(state.kinds, k); update(); })));
    $('au-lines').hidden = !lines.length;
    $('au-lines').replaceChildren(...lines.map(l => chip(t('%s line', l.name), state.lines.has(l.id), () => { toggle(state.lines, l.id); update(); })));
  }

  function takeButton(task) {
    if (!RAW.canAct || R.status(task) !== 'free') return null;
    return h('button', {
      type: 'button', class: 'au-btn au-btn-small',
      onclick: async e => {
        e.currentTarget.disabled = true;
        try { await V.send(task, 'take'); say(t('You have taken over “%s”.', task.title)); } catch (err) { say(err.message); }
        update();
      },
    }, t('I will do this'));
  }

  const say = text => { $('au-status').textContent = text; };

  // "For you": the member's own suggestions, above the full list everyone sees
  function drawForYou() {
    const mine = V.suggestions();
    const body = RAW.myself || mine.length
      ? (mine.length ? h('ol', { class: 'au-list' }, ...mine.map(s => V.row(s.task, { action: takeButton(s.task), why: V.whyForYou(s) })))
        : h('p', { class: 'au-empty' }, t('Nothing from your lines right now. All tasks are open to everyone.')))
      : h('p', { class: 'au-empty' }, t('Link your account with your person in the family tree, and you see the tasks from your own lines here.'));
    const box = h('details', { class: 'au-group au-foryou', id: 'fuer-dich', open: open.has('fuer-dich') || !location.hash },
      h('summary', {}, h('span', {}, t('For you')), h('span', { class: 'au-count' }, String(mine.length))), body);
    box.addEventListener('toggle', () => { if (box.open) open.add('fuer-dich'); else open.delete('fuer-dich'); });
    $('au-foryou').replaceChildren(box);
  }

  function update() {
    drawFilters();
    drawForYou();
    const shown = RAW.tasks.filter(task => R.matches(task, state, ctx));
    const groups = R.groups(shown, RAW.me);
    const n = R.tally(RAW.tasks);
    // the small statistic: what is open, and a way to what is done
    $('au-lead').replaceChildren(...(!RAW.tasks.length ? [] : [
      n.open === 0 ? t('No open task at the moment.') : t('%s open tasks, %s of them free.', n.open, n.free),
      n.done ? ' ' : null,
      n.done ? h('a', { href: '#finished', onclick: () => { open.add('finished'); update(); } }, t('%s done', n.done)) : null,
    ].filter(Boolean)));
    // nothing to filter without tasks
    document.querySelector('.au-filters').hidden = !RAW.tasks.length;

    const filtered = state.kinds.size || state.lines.size || state.important || state.text;
    $('au-groups').replaceChildren(...GROUPS.map(([key, label, empty]) => {
      const list = groups[key];
      if (!list.length && (filtered || !empty)) return null;
      const details = h('details', { class: 'au-group', id: key, open: open.has(key) },
        h('summary', {}, h('span', {}, label), h('span', { class: 'au-count' }, String(list.length))),
        list.length ? h('ol', { class: 'au-list' }, ...list.map(task => V.row(task, { action: takeButton(task) })))
          : h('p', { class: 'au-empty' }, empty));
      details.addEventListener('toggle', () => { if (details.open) open.add(key); else open.delete(key); });
      return details;
    }).filter(Boolean));
    if (!shown.length && RAW.tasks.length) $('au-groups').append(h('p', { class: 'au-empty' }, t('No task fits this search. Fewer words or another filter will help.')));
    if (!RAW.tasks.length) $('au-groups').replaceChildren(h('p', { class: 'au-empty' }, t('There are no tasks yet. The research adds them as it goes.')));
  }

  $('au-search').addEventListener('input', e => { state.text = e.target.value; update(); });

  /* ---------- tabs: tasks and documents (WAI-ARIA: arrow keys move between them) ---------- */

  // the address keeps the tab: #dokumente (also #dokumente=XREF:id, uploading for a task)
  const tabs = [$('au-tab-tasks'), $('au-tab-docs')].filter(Boolean);
  function selectTab(tab, remember = true) {
    for (const tb of tabs) {
      const on = tb === tab;
      tb.setAttribute('aria-selected', String(on));
      tb.tabIndex = on ? 0 : -1;
      $(tb.getAttribute('aria-controls')).hidden = !on;
    }
    if (remember) history.replaceState(null, '', location.pathname + location.search + (tab.id === 'au-tab-docs' ? '#dokumente' : ''));
  }
  tabs.forEach((tb, i) => {
    tb.addEventListener('click', () => selectTab(tb));
    tb.addEventListener('keydown', e => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      const next = tabs[(i + step + tabs.length) % tabs.length];
      selectTab(next);
      next.focus();
    });
  });
  if (tabs.length > 1 && location.hash.startsWith('#dokumente')) selectTab(tabs[1], false);
  update();
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
})();
