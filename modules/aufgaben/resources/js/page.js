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

  function update() {
    drawFilters();
    const shown = RAW.tasks.filter(task => R.matches(task, state, ctx));
    const groups = R.groups(shown, RAW.me);
    const all = R.groups(RAW.tasks, RAW.me);
    const openCount = RAW.tasks.length - all.finished.length;
    $('au-lead').textContent = !RAW.tasks.length ? '' : openCount === 0 ? t('No open task at the moment.')
      : t('%s open tasks, %s of them free.', openCount, all.free.length);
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
  update();
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
})();
