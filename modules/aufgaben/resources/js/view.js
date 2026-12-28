/*
 * Aufgaben: what the page, the task view, the home-page block and the person
 * page share. Reads the page's JSON, names things, draws a task's row and
 * sends an action. Everything built from data goes through h(), which only
 * ever sets text, never HTML.
 */
(function () {
  'use strict';

  const R = window.ResearchTasks;
  const G = window.LupeGraph;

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

  function create(el) {
    const RAW = JSON.parse(el.textContent);
    const T = RAW.i18n || {};
    // the module sends its texts with "%%" already turned into "%"; a text it lacks keeps its "%%"
    const t = (s, ...a) => { let i = 0; return (s in T ? T[s] : s.replace(/%%/g, '%')).replace(/%s/g, () => a[i++]); };

    const model = G.buildModel({ people: RAW.people, families: RAW.families });
    const names = id => model.people.get(id)?.label || '';
    const personUrl = id => RAW.urls.person.replace('__XREF__', encodeURIComponent(id));
    const taskUrl = task => RAW.urls.task.replace('__XREF__', encodeURIComponent(task.record)).replace('__TASK__', encodeURIComponent(task.id));
    const userName = u => RAW.users?.[u] || u;

    const KIND = {
      archive: t('Archive request'), certificate: t('Order a certificate'), photo: t('Take a photo'),
      ask: t('Ask the family'), visit: t('Visit a place'), read: t('Read and transcribe'), other: t('Other task'),
    };
    const kindLabel = task => KIND[R.kindOf(task)];

    // (a static export says nothing about accounts: there a taken task has '*' for who took it)
    const someone = task => task.user === '*';
    function statusLabel(task) {
      switch (R.status(task)) {
        case 'free': return t('Free');
        case 'taken': return someone(task) ? t('Taken by someone') : task.user === RAW.me ? t('Taken by you') : t('Taken by %s', userName(task.user));
        case 'waiting': return someone(task) ? t('Someone is waiting for an answer') : task.user === RAW.me ? t('You are waiting for an answer') : t('%s is waiting for an answer', userName(task.user));
        case 'done': return t('Done');
        default: return t('Not possible');
      }
    }

    // Why a task concerns the signed-in member (R.concern, R.personal): "taken by
    // you", "meant for you", "about you", or how the person it is about is related
    // ("your great-grandmother", from the Stammbaum's kinship names). '' when it
    // does not, or only as a free task.
    function whyForYou(s) {
      if (!s) return '';
      if (s.reason === 'taken') return t('Taken by you');
      if (s.reason === 'for') return t('Meant for you');
      if (s.reason !== 'line') return '';
      if (s.person === RAW.myself) return t('About you');
      const rel = G.relationship(model, RAW.myself, s.person, RAW.lang);
      return rel ? window.LupeKinship.yours(rel.name, model.people.get(s.person)?.sex, RAW.lang) : '';
    }
    // the few tasks put before the member: theirs, filled up to three with free ones
    // (`taken: false`: without what they took over, for the page that lists that by itself)
    const suggestions = ({ taken = true } = {}) => R.personal(RAW.tasks, { model, me: RAW.myself, user: RAW.me, taken });
    const mine = { lines: R.linesOfMine(model, RAW.myself), me: RAW.myself, user: RAW.me };
    const concernOf = task => R.concern(task, mine);

    // the row of a task in a list: title, then importance, why it concerns the member, kind
    // (left out in a list that stands under its kind), people, deadline, who
    // `own`: the row stands among the member's own tasks: it says first where the task stands
    function row(task, { action, why, kind = true, own = false } = {}) {
      const status = R.status(task);
      const meta = [
        own ? h('span', { class: `au-badge au-badge-${status}` }, status === 'waiting' ? t('Waiting for an answer') : t('Taken over')) : null,
        own && status === 'waiting' && task.sent ? h('span', {}, t('sent on %s', task.sent)) : null,
        own && status === 'taken' && R.since(task) ? h('span', {}, t('since %s', R.since(task))) : null,
        R.importance(task) === 'high' ? h('span', { class: 'au-badge au-badge-high' }, t('Important')) : null,
        why ? h('span', { class: 'au-badge au-badge-why' }, why) : null,
        kind ? h('span', {}, kindLabel(task)) : null,
        ...task.people.filter(names).map(id => h('a', { href: personUrl(id) }, names(id))),
        task.due && status !== 'done' && status !== 'failed' ? h('span', {}, t('by %s', task.due.text)) : null,
        own || status === 'free' || why === t('Taken by you') ? null : h('span', {}, status === 'done' && task.cdate ? t('Done on %s', task.cdate) : statusLabel(task)),
        task.pending ? h('span', { class: 'au-badge au-badge-pending' }, t('Being checked')) : null,
      ].filter(Boolean);
      return h('li', { class: `au-row au-row-${status}` },
        h('div', { class: 'au-row-main' },
          h('a', { class: 'au-row-title', href: taskUrl(task) }, task.title),
          h('div', { class: 'au-row-meta' }, ...meta.flatMap((m, i) => (i ? [h('span', { class: 'au-dot', 'aria-hidden': 'true' }, '·'), m] : [m]))),
          // a finished task says what became of it
          R.outcome(task) ? h('p', { class: 'au-row-result' }, R.outcome(task)) : null),
        action || null);
    }

    /**
     * Sends one action; resolves with the task as it is now. `fields` may
     * hold result, reason, way and files.
     */
    async function send(task, action, fields = {}) {
      const body = new FormData();
      body.append('_csrf', RAW.csrf);
      body.append('action', action);
      for (const [k, v] of Object.entries(fields)) {
        if (k === 'files') for (const f of v) body.append('files[]', f);
        else body.append(k, v);
      }
      let res;
      try {
        res = await fetch(taskUrl(task), { method: 'POST', body, credentials: 'same-origin', headers: { accept: 'application/json' } });
      } catch {
        throw new Error(t('No connection. Please try again.'));
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.error) throw new Error(json.error || t('That did not work. Please reload the page and try again.'));
      if (json.reload) { location.reload(); return task; }
      Object.assign(RAW.media, json.media || {});
      const i = RAW.tasks.findIndex(x => x.record === task.record && x.id === task.id);
      if (i >= 0) RAW.tasks[i] = json.task; else RAW.tasks.push(json.task);
      return json.task;
    }

    return { RAW, t, h, R, G, model, names, personUrl, taskUrl, userName, kindLabel, statusLabel, row, send, KIND, whyForYou, suggestions, concernOf };
  }

  window.TaskView = { create, h };
})();
