/*
 * Aufgaben, one task: why it matters, the ways to do it (the main one and the
 * alternatives, each with address, subject and letter, to copy, print or open
 * as an e-mail), what to enclose, what happens afterwards, and the actions:
 * take it over, sent, done (with the result and the answer's files), not
 * possible, release, open again. Every action is a suggestion.
 */
(function () {
  'use strict';

  const V = window.TaskView.create(document.getElementById('au-data'));
  const { RAW, t, h, R } = V;
  const $ = id => document.getElementById(id);
  const current = () => RAW.tasks.find(x => x.id === RAW.task);
  const say = text => { $('au-status').textContent = text; };

  // a text with the research repo's references ("@I12@") as links to the people
  const rich = (text, cls = 'au-pre') => h('p', { class: cls }, ...R.refs(text).map(part => (part.text !== undefined ? part.text
    : V.names(part.xref) ? h('a', { href: V.personUrl(part.xref) }, V.names(part.xref)) : `@${part.xref}@`)));

  /* ---------- header and status ---------- */

  function drawHead(task) {
    const meta = [
      R.importance(task) === 'high' ? h('span', { class: 'au-badge au-badge-high' }, t('Important')) : null,
      R.importance(task) === 'low' ? h('span', { class: 'au-badge' }, t('Later')) : null,
      h('span', {}, V.kindLabel(task)),
      ...task.people.filter(V.names).map(id => h('a', { href: V.personUrl(id) }, V.names(id))),
      task.due ? h('span', {}, t('by %s', task.due.text)) : null,
      task.cost ? h('span', {}, t('Costs: %s', task.cost)) : null,
    ].filter(Boolean);
    // why this task is for the signed-in member, when it is
    const mine = V.concernOf(task);
    const why = mine && mine.reason !== 'taken' ? V.whyForYou(mine) : '';
    $('au-why').textContent = why ? t('Why for you: %s', why) : '';
    $('au-meta').replaceChildren(...meta.flatMap((m, i) => (i ? [h('span', { class: 'au-dot', 'aria-hidden': 'true' }, '·'), m] : [m])));
  }

  const button = (label, onclick, primary = false) => h('button', { type: 'button', class: primary ? 'au-btn' : 'au-btn au-btn-quiet', onclick }, label);

  async function run(action, fields, done) {
    const task = current();
    for (const b of document.querySelectorAll('#au-state button, dialog button')) b.disabled = true;
    try {
      const now = await V.send(task, action, fields);
      // a changed task has a new id: keep following it, and keep the address right
      RAW.task = now.id;
      history.replaceState(null, '', V.taskUrl(now));
      say(done);
      for (const d of document.querySelectorAll('dialog[open]')) d.close();
    } catch (err) {
      say(err.message);
      const box = document.querySelector('dialog[open] .au-form-error');
      if (box) box.textContent = err.message;
    } finally {
      // the status card is drawn anew; the dialogs stay, so they get their buttons back
      for (const b of document.querySelectorAll('dialog button')) b.disabled = false;
    }
    draw();
  }

  function drawState(task) {
    const status = R.status(task);
    const parts = [h('p', { class: 'au-state-line' }, h('strong', {}, V.statusLabel(task)),
      task.sent && status === 'waiting' ? h('span', {}, ` · ${t('sent on %s', task.sent)}`) : null,
      status === 'taken' && R.since(task) ? h('span', {}, ` · ${t('since %s', R.since(task))}`) : null,
      task.cdate && (status === 'done' || status === 'failed') ? h('span', {}, ` · ${task.cdate}`) : null)];
    if (task.pending) parts.push(h('p', { class: 'au-state-note' }, t('This change is being checked. Everyone already sees it.')));
    if (status === 'done' && task.data) {
      const name = task.way ? R.sections(task.note).ways[task.way]?.name : '';
      const way = task.way ? (name ? t('Alternative %s: %s', task.way, name) : t('Alternative %s', task.way)) : null;
      parts.push(h('div', { class: 'au-result' }, h('h3', {}, t('Result')), way ? h('p', { class: 'au-state-note' }, t('Done this way: %s', way)) : null, h('p', { class: 'au-pre' }, task.data)));
    }
    if (status === 'failed') parts.push(h('div', { class: 'au-result' }, h('h3', {}, t('Why it was not possible')), h('p', { class: 'au-pre' }, task.fail)));

    const actions = [];
    if (RAW.canAct) {
      if (status === 'free') actions.push(button(t('I will do this'), () => run('take', {}, t('You have taken over this task.')), true));
      if (status === 'taken') actions.push(button(t('Sent, waiting for an answer'), () => run('sent', {}, t('Marked as sent.')), true));
      // a photo or a certificate: upload it right here (the Dokumente page, for this task)
      if (RAW.urls.upload && (task.cat === 'photo' || task.cat === 'certificate') && status !== 'done' && status !== 'failed') {
        actions.push(h('a', { class: 'au-btn au-btn-quiet', href: RAW.urls.upload.replace('__XREF__', task.record).replace('__TASK__', task.id) }, t('Upload')));
      }
      if (status === 'taken' || status === 'waiting') {
        actions.push(button(t('Done …'), () => openDone(), status === 'waiting'));
        actions.push(button(t('Not possible …'), () => openFail()));
        actions.push(button(t('Release'), () => run('release', {}, t('The task is free again.'))));
      }
      if (status === 'done' || status === 'failed') actions.push(button(t('Open again'), () => run('reopen', {}, t('The task is open again.'))));
    }
    // A static export cannot take a task or report on one. Where whoever made it gave an address
    // to write to, the reader hands the task in or asks about it by e-mail: the link opens their
    // own mail program with the task named, and they write the rest.
    if (RAW.contact) {
      const mail = (subject, opening) => R.taskMail(task, RAW.contact, V.names,
        { subject, opening, task: t('Task: %s', '%s'), about: t('About: %s', '%s'), reference: t('Reference: %s', '%s') });
      if (status !== 'done' && status !== 'failed') {
        actions.push(h('a', { class: 'au-btn', href: mail(t('Task handed in: %s', '%s'), t('This is what came of it:')) }, t('Hand in this task')));
      }
      actions.push(h('a', { class: 'au-btn au-btn-quiet', href: mail(t('Question about the task: %s', '%s'), t('My question:')) }, t('Ask for more information')));
    }
    $('au-state').replaceChildren(...parts, ...(actions.length ? [h('div', { class: 'au-actions' }, ...actions)] : []));
  }

  /* ---------- the ways: letter, address, buttons ---------- */

  function wayCard(way, index, ways) {
    const title = index === 0 ? (ways.length > 1 ? t('First way') : t('How to do it')) : t('Alternative %s: %s', index, way.name || '');
    const mail = R.mailto(way);
    const actions = [];
    if (way.text) {
      actions.push(button(t('Copy letter'), async () => {
        try { await navigator.clipboard.writeText(R.plainLetter(way, t('Subject'))); say(t('The letter is in the clipboard.')); } catch { say(t('Copying did not work. Select the text and copy it by hand.')); }
      }));
      actions.push(button(t('Print letter'), () => printLetter(way)));
    }
    if (mail) actions.push(button(t('Open e-mail'), () => { location.href = R.mailto(way); }, true));
    return h('section', { class: 'au-card au-way' },
      h('h2', { class: 'au-h' }, title.replace(/: $/, '')),
      way.intro ? rich(way.intro, 'au-pre au-way-intro') : null,
      way.to ? h('div', { class: 'au-field' }, h('h3', {}, t('To')), h('p', { class: 'au-pre' }, way.to)) : null,
      way.subject ? h('div', { class: 'au-field' }, h('h3', {}, t('Subject')), h('p', {}, way.subject)) : null,
      way.text ? h('div', { class: 'au-field' }, h('h3', {}, t('Letter')), h('div', { class: 'au-letter' }, way.text)) : null,
      way.enclose ? h('div', { class: 'au-field' }, h('h3', {}, t('Enclose')), h('p', { class: 'au-pre' }, way.enclose)) : null,
      actions.length ? h('div', { class: 'au-actions' }, ...actions) : null);
  }

  // the printed letter: sender, date, recipient, subject, text; only this shows on paper
  function printLetter(way) {
    const l = R.letter(way, RAW.sender || {});
    const date = new Intl.DateTimeFormat(RAW.lang || undefined, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
    $('au-print').replaceChildren(...[
      h('div', { class: 'au-print-sender' }, ...l.sender.map(s => h('div', {}, s))),
      h('div', { class: 'au-print-recipient' }, ...l.recipient.map(s => h('div', {}, s))),
      h('div', { class: 'au-print-date' }, date),
      l.subject ? h('div', { class: 'au-print-subject' }, l.subject) : null,
      h('div', { class: 'au-print-text' }, l.text),
    ].filter(Boolean));
    window.print();
  }

  function drawBody(task) {
    const s = R.sections(task.note);
    const files = task.media.map(x => RAW.media[x]).filter(Boolean).flatMap(m => m.files.map(f => ({ ...f, title: f.title || m.title })));
    // replaceChildren would write "null" for a missing part: only the parts there are
    $('au-body').replaceChildren(...[
      s.intro ? h('section', { class: 'au-card' }, rich(s.intro)) : null,
      s.why ? h('section', { class: 'au-card' }, h('h2', { class: 'au-h' }, t('Why it matters')), rich(s.why)) : null,
      ...s.ways.filter((w, i) => i === 0 ? (w.to || w.subject || w.text || w.enclose) : true).map((w, i, all) => wayCard(w, s.ways.indexOf(w), all)),
      s.after ? h('section', { class: 'au-card' }, h('h2', { class: 'au-h' }, t('Afterwards')), rich(s.after)) : null,
      files.length ? h('section', { class: 'au-card' }, h('h2', { class: 'au-h' }, t('Documents')),
        h('ul', { class: 'au-files' }, ...files.map(f => h('li', {},
          // (a video of YouTube or Vimeo is played by the theme's lightbox.js, nothing to save)
          f.video ? h('a', { href: f.full, 'data-video': f.video, 'data-video-title': f.title }, f.title) : h('a', { href: f.full, download: '' }, f.title))))) : null,
    ].filter(Boolean));
  }

  // What is copied from this page is copied as plain text. A letter stands on a tinted ground
  // here, and a mail program that is handed the page's formatting keeps that ground.
  $('au').addEventListener('copy', e => {
    const text = String(getSelection());
    if (!text || !e.clipboardData) return;
    e.clipboardData.setData('text/plain', text);
    e.preventDefault();
  });

  /* ---------- the dialogs: done and not possible ---------- */

  function openDone() {
    const task = current();
    const ways = R.sections(task.note).ways;
    const d = $('au-done');
    const choice = d.querySelector('.au-ways');
    choice.hidden = ways.length < 2;
    choice.querySelector('.au-ways-list').replaceChildren(...ways.map((w, i) => h('label', { class: 'au-radio' },
      h('input', { type: 'radio', name: 'way', value: String(i), checked: i === 0 }),
      h('span', {}, i === 0 ? t('First way') : t('Alternative %s: %s', i, w.name || '').replace(/: $/, '')))));
    d.querySelector('.au-form-error').textContent = '';
    d.querySelector('form').reset();
    d.showModal();
  }
  function openFail() {
    const d = $('au-fail');
    d.querySelector('.au-form-error').textContent = '';
    d.querySelector('form').reset();
    d.showModal();
  }

  // (the page of a static export has no dialogs: there is nobody to report to)
  $('au-done')?.querySelector('form').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.currentTarget;
    const result = f.elements.result.value.trim();
    if (!result) { f.querySelector('.au-form-error').textContent = t('Please write a few words.'); f.elements.result.focus(); return; }
    run('done', { result, way: f.elements.way?.value || '0', files: [...f.elements.files.files] }, t('Thank you! The task is done.'));
  });
  $('au-fail')?.querySelector('form').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.currentTarget;
    const reason = f.elements.reason.value.trim();
    if (!reason) { f.querySelector('.au-form-error').textContent = t('Please write a few words.'); f.elements.reason.focus(); return; }
    run('fail', { reason }, t('Noted: not possible.'));
  });
  for (const d of document.querySelectorAll('dialog.au-dialog')) {
    d.querySelector('.au-cancel').addEventListener('click', () => d.close());
  }

  function draw() {
    const task = current();
    if (!task) { say(t('This task does not exist any more. It may have been changed in the meantime.')); return; }
    drawHead(task);
    drawState(task);
    drawBody(task);
  }
  draw();
})();
