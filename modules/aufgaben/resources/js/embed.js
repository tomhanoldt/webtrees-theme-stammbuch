/*
 * Aufgaben on other pages: the home page ("Tasks you could take on": the
 * member's first suggestions, as many as data-limit says, as plain links when
 * data-actions is "no") and the section on the person page (the person's open
 * tasks). Each comes with its own JSON.
 */
(function () {
  'use strict';

  for (const el of document.querySelectorAll('script.au-embed-data')) {
    const V = window.TaskView.create(el);
    const { RAW, t, h, R } = V;
    const box = el.parentElement.querySelector('.au-embed') || el.previousElementSibling;
    const say = text => { box.querySelector('.au-live').textContent = text; };

    const takeButton = task => (RAW.canAct && R.status(task) === 'free'
      ? h('button', {
        type: 'button', class: 'au-btn au-btn-small',
        onclick: async e => {
          e.currentTarget.disabled = true;
          try { await V.send(task, 'take'); say(t('You have taken over “%s”.', task.title)); } catch (err) { say(err.message); }
          draw();
        },
      }, t('I will do this'))
      : null);

    // the home page: the member's own suggestions (taken over, meant for them, their lines);
    // the person page: that person's open tasks
    function draw() {
      const target = box.querySelector('.au-embed-list');
      if (box.dataset.kind === 'block') {
        const mine = V.suggestions().slice(0, Number(box.dataset.limit) || 6);
        const act = box.dataset.actions !== 'no';
        const hint = RAW.myself ? null : h('p', { class: 'au-empty' }, t('Link your account with your person in the family tree, and you see the tasks from your own lines here.'));
        target.replaceChildren(...[
          mine.length ? h('ol', { class: 'au-list' }, ...mine.map(s => V.row(s.task, { action: act ? takeButton(s.task) : null, why: V.whyForYou(s) }))) : null,
          hint,
          !mine.length && RAW.myself ? h('p', { class: 'au-empty' }, t('Nothing from your lines right now. All tasks are open to everyone.')) : null,
        ].filter(Boolean));
        return;
      }
      const g = R.groups(RAW.tasks, RAW.me);
      const list = [...g.mine, ...g.free, ...g.others, ...g.waiting];
      target.replaceChildren(list.length
        ? h('ol', { class: 'au-list' }, ...list.map(task => V.row(task, { action: takeButton(task) })))
        : h('p', { class: 'au-empty' }, t('No open task for this person.')));
    }
    draw();
  }
})();
