/*
 * Aufgaben on other pages: the home-page block ("What you can do for the
 * family": your own tasks and at most three free ones) and the section on the
 * person page (the person's open tasks). Each comes with its own JSON.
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

    function draw() {
      const g = R.groups(RAW.tasks, RAW.me);
      const list = box.dataset.kind === 'block'
        ? [...g.mine, ...g.waiting.filter(task => task.user === RAW.me), ...g.free.slice(0, 3)]
        : [...g.mine, ...g.free, ...g.others, ...g.waiting];
      const empty = box.dataset.kind === 'block'
        ? t('Nothing to do right now. Thank you!')
        : t('No open task for this person.');
      box.querySelector('.au-embed-list').replaceChildren(list.length
        ? h('ol', { class: 'au-list' }, ...list.map(task => V.row(task, { action: takeButton(task) })))
        : h('p', { class: 'au-empty' }, empty));
    }
    draw();
  }
})();
