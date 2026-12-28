/*
 * Aufgaben, the page. First what the member has taken over and not finished
 * ("my tasks"), each with where it stands (theirs to do, or sent and waiting
 * for an answer), narrowed to one of the two with a click. Then the few tasks
 * put before them ("for you": what is meant for them, filled up to three with
 * the most important free ones), as cards. Below: every other task, once,
 * under what there is to do (ask the family, write to an archive, ...),
 * narrowed with one click or while typing. No task stands on the page twice.
 */
(function () {
  'use strict';

  const V = window.TaskView.create(document.getElementById('au-data'));
  const { RAW, t, h, R } = V;
  const $ = id => document.getElementById(id);

  const lines = R.lines(V.model, RAW.myself);
  const ctx = { model: V.model, lines, names: V.names };
  // which of the other tasks are shown: by what has become of them, and narrowed further
  const STATES = [['free', t('Free')], ['others', t('Taken by others')], ['waiting', t('Waiting for an answer')], ['finished', t('Finished')]];
  // `own`: which of the member's own tasks are shown (all of them, or those that stand one way)
  const state = { status: 'free', lines: new Set(), important: false, text: '', own: 'all' };
  // the address may ask for one of them (#finished, from "3 done")
  if (STATES.some(([key]) => key === location.hash.slice(1))) state.status = location.hash.slice(1);

  function chip(label, pressed, onclick, count) {
    return h('button', { type: 'button', class: 'au-chip', 'aria-pressed': String(pressed), onclick }, label, count != null ? h('span', {}, String(count)) : null);
  }
  const toggle = (set, key) => { if (set.has(key)) set.delete(key); else set.add(key); };
  const say = text => { $('au-status').textContent = text; };

  async function take(task, button) {
    button.disabled = true;
    try { await V.send(task, 'take'); say(t('You have taken over “%s”.', task.title)); } catch (err) { say(err.message); }
    update();
  }
  const canTake = task => RAW.canAct && R.status(task) === 'free';

  // "For you": a card per task, the one thing to do with it as its button
  function card(s) {
    const task = s.task;
    const why = V.whyForYou(s);
    const who = task.people.filter(V.names);
    return h('li', { class: 'au-card' },
      h('p', { class: 'au-card-meta' },
        R.importance(task) === 'high' ? h('span', { class: 'au-badge au-badge-high' }, t('Important')) : null,
        h('span', {}, V.kindLabel(task))),
      h('a', { class: 'au-card-title', href: V.taskUrl(task) }, task.title),
      why || who.length ? h('p', { class: 'au-card-who' },
        why ? h('span', { class: 'au-badge au-badge-why' }, why) : null,
        ...who.map(id => h('a', { href: V.personUrl(id) }, V.names(id)))) : null,
      canTake(task)
        ? h('button', { type: 'button', class: 'au-btn au-btn-small', onclick: e => take(task, e.currentTarget) }, t('I will do this'))
        : h('a', { class: 'au-btn au-btn-small au-btn-quiet', href: V.taskUrl(task) }, s.reason === 'taken' ? t('Carry on') : t('Open the task')));
  }

  // "My tasks": what the member has taken over, with where each stands, and a way to see one kind only
  function drawOwn(own) {
    const all = [...own.todo, ...own.waiting];
    $('au-mine').hidden = !all.length;
    if (!all.length) { $('au-mine').replaceChildren(); return; }
    if (!(own[state.own] || []).length) state.own = 'all';
    const choose = key => () => { state.own = key; update(); };
    const shown = state.own === 'all' ? all : own[state.own];
    // (replaceChildren() would print the word "null" for the chips that are not there)
    $('au-mine').replaceChildren(...[
      h('h3', { class: 'au-part' }, t('My tasks')),
      // (with one kind only there is nothing to choose between)
      own.todo.length && own.waiting.length ? h('div', { class: 'au-chips au-own-states', role: 'group', 'aria-label': t('Where my tasks stand') },
        chip(t('All of them'), state.own === 'all', choose('all'), all.length),
        chip(t('Taken over'), state.own === 'todo', choose('todo'), own.todo.length),
        chip(t('Waiting for an answer'), state.own === 'waiting', choose('waiting'), own.waiting.length)) : null,
      h('ol', { class: 'au-list' }, ...shown.map(task => V.row(task, {
        own: true,
        action: h('a', { class: 'au-btn au-btn-small au-btn-quiet', href: V.taskUrl(task) }, R.status(task) === 'waiting' ? t('Open the task') : t('Carry on')),
      }))),
    ].filter(Boolean));
  }

  function drawForYou(mine) {
    $('au-foryou').hidden = !mine.length;
    $('au-foryou').replaceChildren(...(!mine.length ? [] : [
      h('h3', { class: 'au-part' }, t('For you')),
      h('ol', { class: 'au-cards' }, ...mine.map(card)),
      RAW.myself ? null : h('p', { class: 'au-empty' }, t('Link your account with your person in the family tree, and you see the tasks from your own lines here.')),
    ].filter(Boolean)));
  }

  function update() {
    const own = R.own(RAW.tasks, RAW.me);
    drawOwn(own);
    const mine = V.suggestions({ taken: false });
    drawForYou(mine);
    // everything else, once
    const above = new Set([...own.todo, ...own.waiting, ...mine.map(s => s.task)]);
    const rest = RAW.tasks.filter(task => !above.has(task));
    const fits = rest.filter(task => R.matches(task, state, ctx));
    const groups = R.groups(fits, RAW.me);
    const n = R.tally(RAW.tasks);
    // the small statistic beside the title: what is open, and a way to what is done
    $('au-lead').replaceChildren(...(!RAW.tasks.length ? [] : [
      n.open === 0 ? t('No open task at the moment.') : t('%s open tasks, %s of them free.', n.open, n.free),
      n.done ? ' ' : null,
      n.done ? h('a', { href: '#finished', onclick: () => { state.status = 'finished'; update(); } }, t('%s done', n.done)) : null,
    ].filter(Boolean)));

    $('au-rest').hidden = !rest.length;
    $('au-rest-title').textContent = above.size ? t('More tasks') : t('All tasks');
    // what there is to choose: the states that have tasks (free always), the important ones, the lines
    const states = STATES.filter(([key]) => key === 'free' || groups[key].length);
    if (!states.some(([key]) => key === state.status)) state.status = 'free';
    $('au-states').replaceChildren(...states.map(([key, label]) => chip(label, state.status === key, () => { state.status = key; update(); }, groups[key].length)));
    $('au-narrow').replaceChildren(
      chip(t('Important'), state.important, () => { state.important = !state.important; update(); }),
      ...lines.map(l => chip(t('%s line', l.name), state.lines.has(l.id), () => { toggle(state.lines, l.id); update(); })));

    // the tasks under what there is to do
    const shown = groups[state.status];
    const action = task => (canTake(task) ? h('button', { type: 'button', class: 'au-btn au-btn-small au-btn-quiet', onclick: e => take(task, e.currentTarget) }, t('Take over')) : null);
    $('au-groups').replaceChildren(...R.byKind(shown).map(g => h('section', { class: 'au-kind' },
      h('h4', { class: 'au-kind-title' }, V.KIND[g.kind], h('span', { class: 'au-count' }, String(g.tasks.length))),
      // finished tasks keep their order: what was finished last comes first
      h('ol', { class: 'au-list' }, ...(state.status === 'finished' ? shown.filter(task => R.kindOf(task) === g.kind) : g.tasks)
        .map(task => V.row(task, { action: action(task), why: V.whyForYou(V.concernOf(task)), kind: false }))))));
    if (!shown.length && rest.length) {
      const narrowed = state.lines.size || state.important || state.text;
      $('au-groups').append(h('p', { class: 'au-empty' }, narrowed ? t('No task fits this search. Fewer words or another filter will help.') : t('No free task at the moment.')));
    }
    if (!RAW.tasks.length) $('au-foryou').replaceChildren(h('p', { class: 'au-empty' }, t('There are no tasks yet. The research adds them as it goes.')));
    if (!RAW.tasks.length) $('au-foryou').hidden = false;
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
    if (remember) try { history.replaceState(null, '', location.pathname + location.search + (tab.id === 'au-tab-docs' ? '#dokumente' : '')); } catch (e) { /* a page opened from a folder may be refused */ }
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
  if (state.status !== 'free') $('au-rest').scrollIntoView({ block: 'start' });
  // ("My tasks" in the account menu leads here)
  else if (location.hash === '#mine' && !$('au-mine').hidden) $('au-mine').scrollIntoView({ block: 'start' });
})();
