/*
 * Dokumente, the page: choose or drop files (or take a photo), group front
 * and back into one document, name people and say what it is if you like,
 * upload with a progress bar per document; below, "My documents" with the
 * state of each upload. Everything built from data goes through h(), which
 * only ever sets text, never HTML.
 */
(function () {
  'use strict';

  const RAW = JSON.parse(document.getElementById('dk-data').textContent);
  const U = window.DocumentUploads;
  const $ = id => document.getElementById(id);
  const T = RAW.i18n || {};
  // the module sends its texts with "%%" already turned into "%"; a text it lacks keeps its "%%"
  const t = (s, ...a) => { let i = 0; return (s in T ? T[s] : s.replace(/%%/g, '%')).replace(/%s/g, () => a[i++]); };
  const say = text => { $('dk-status').textContent = text; };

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

  const model = window.LupeGraph.buildModel({ people: RAW.people, families: RAW.families });
  const names = id => model.people.get(id)?.label || id;
  // the member's own lines come first in the people picker (from the Aufgaben module, when it is there)
  const lines = window.ResearchTasks ? window.ResearchTasks.linesOfMine(model, RAW.myself) : new Set();
  const suggest = window.PersonSuggest ? window.PersonSuggest.suggest
    : (all, q, { limit }) => all.filter(p => !p.private && p.label.toLowerCase().includes(q.toLowerCase())).slice(0, limit);
  const everyone = RAW.people.filter(p => !p.private && p.label);

  // the task the page was opened for (#dokumente=XREF:id), if it is still open
  const ref = /^#dokumente=([A-Za-z0-9_.-]+):([0-9a-f]+)$/.exec(location.hash);
  const task = ref ? RAW.tasks.find(x => x.record === ref[1] && x.id === ref[2]) : null;
  if (task) {
    $('dk-task').hidden = false;
    $('dk-task').replaceChildren(t('For the task: %s', task.title));
  }

  /* ---------- the files and documents ---------- */

  const files = new Map(); // id => {file, url}
  let docs = [];           // [{id, files: [fileId], persons: [xref], text, state, progress, error}]
  const chosen = new Set();
  let n = 0;

  function add(list) {
    const refused = [];
    for (const file of list) {
      if (!U.accepted(file)) { refused.push(file.name); continue; }
      const id = `f${++n}`;
      files.set(id, { file, url: /^image\/(jpeg|png|webp|gif)$/.test(file.type) ? URL.createObjectURL(file) : '' });
      docs.push({ id: `d${n}`, files: [id], persons: [], text: '', state: 'new', progress: 0, error: '' });
    }
    if (refused.length) say(t('Not taken (only pictures and PDF up to %s MB): %s', 48, refused.join(', ')));
    draw();
  }

  $('dk-files').addEventListener('change', e => { add([...e.target.files]); e.target.value = ''; });
  $('dk-camera').addEventListener('change', e => { add([...e.target.files]); e.target.value = ''; });
  const drop = $('dk-drop');
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('is-over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('is-over'); add([...e.dataTransfer.files]); });

  $('dk-merge').addEventListener('click', () => {
    docs = U.merge(docs, docs.filter(d => chosen.has(d.id)).map(d => d.id));
    chosen.clear();
    say(t('The chosen files are one document now.'));
    draw();
  });

  // the people picker of one document: type, pick from the suggestions (own lines first)
  function picker(doc) {
    const list = h('ul', { class: 'dk-suggest', role: 'listbox', hidden: true });
    const input = h('input', {
      type: 'search', class: 'dk-input', placeholder: t('Who is on it or named in it?'), 'aria-label': t('Add a person'), autocomplete: 'off',
      oninput: () => {
        const found = U.people(everyone, input.value, lines, suggest).filter(p => !doc.persons.includes(p.id));
        list.hidden = !found.length;
        list.replaceChildren(...found.map(p => h('li', {},
          h('button', { type: 'button', class: lines.has(p.id) ? 'is-mine' : null, onclick: () => { doc.persons.push(p.id); draw(); } },
            p.label, h('span', { class: 'dk-life' }, window.LupeGraph.lifespan ? window.LupeGraph.lifespan(p) : '')))));
      },
    });
    const chips = doc.persons.map(id => h('span', { class: 'dk-chip' }, names(id),
      h('button', { type: 'button', 'aria-label': t('Remove %s', names(id)), onclick: () => { doc.persons = doc.persons.filter(x => x !== id); draw(); } }, '×')));
    return h('div', { class: 'dk-people' }, chips.length ? h('div', { class: 'dk-chips' }, ...chips) : null, input, list);
  }

  function thumb(doc, fileId) {
    const f = files.get(fileId);
    return h('figure', { class: 'dk-thumb' },
      // (a picture opens in the site's viewer, the theme's lightbox.js)
      f.url ? h('button', { type: 'button', class: 'dk-pic', 'data-lightbox': f.url, 'data-lightbox-title': f.file.name, 'data-lightbox-name': f.file.name },
        h('img', { src: f.url, alt: '' })) : h('span', { class: 'dk-file' }, f.file.name.split('.').pop().toUpperCase()),
      h('figcaption', {}, f.file.name),
      doc.state === 'new' ? h('button', { type: 'button', class: 'dk-x', 'aria-label': t('Remove %s', f.file.name), onclick: () => { docs = U.remove(docs, fileId); draw(); } }, '×') : null);
  }

  function card(doc) {
    const busy = doc.state !== 'new';
    return h('li', { class: `dk-doc dk-doc-${doc.state}` },
      h('div', { class: 'dk-doc-files' }, ...doc.files.map(f => thumb(doc, f))),
      h('div', { class: 'dk-doc-body' },
        busy ? null : h('div', { class: 'dk-doc-tools' },
          h('label', { class: 'dk-check' }, h('input', {
            type: 'checkbox', checked: chosen.has(doc.id),
            onchange: e => { if (e.target.checked) chosen.add(doc.id); else chosen.delete(doc.id); drawBar(); },
          }), t('choose')),
          doc.files.length > 1 ? h('button', { type: 'button', class: 'dk-link', onclick: () => { docs = U.split(docs, doc.id); draw(); } }, t('separate again')) : null),
        busy ? (doc.persons.length ? h('p', { class: 'dk-meta' }, doc.persons.map(names).join(', ')) : null) : picker(doc),
        busy ? (doc.text ? h('p', { class: 'dk-meta' }, doc.text) : null)
          : h('input', { type: 'text', class: 'dk-input', value: doc.text, placeholder: t('What is it? (if you like)'), 'aria-label': t('What is it?'), oninput: e => { doc.text = e.target.value; } }),
        doc.state === 'sending' ? h('progress', { class: 'dk-progress', max: 100, value: doc.progress }) : null,
        doc.state === 'done' ? h('p', { class: 'dk-ok' }, t('Uploaded. Thank you!')) : null,
        doc.error ? h('p', { class: 'dk-error', role: 'alert' }, doc.error) : null));
  }

  function drawBar() {
    const waiting = docs.filter(d => d.state === 'new' || d.state === 'failed');
    $('dk-bar').hidden = !waiting.length;
    $('dk-merge').disabled = docs.filter(d => chosen.has(d.id)).length < 2;
    $('dk-send').textContent = waiting.length === 1 ? t('Upload') : t('Upload all (%s)', waiting.length);
  }

  function draw() {
    $('dk-docs').replaceChildren(...docs.map(card));
    drawBar();
  }

  /* ---------- sending: one request per document, with progress ---------- */

  function send(doc) {
    return new Promise(resolve => {
      const body = new FormData();
      body.append('_csrf', RAW.csrf);
      body.append('text', doc.text);
      for (const p of doc.persons) body.append('persons[]', p);
      if (task) body.append('task', `${task.record}:${task.id}`);
      for (const f of doc.files) body.append('files[]', files.get(f).file);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', RAW.urls.upload);
      xhr.setRequestHeader('accept', 'application/json');
      xhr.upload.onprogress = e => { if (e.lengthComputable) { doc.progress = Math.round(e.loaded / e.total * 100); draw(); } };
      xhr.onload = () => {
        let json = {};
        try { json = JSON.parse(xhr.responseText); } catch { /* not JSON: an error page */ }
        if (xhr.status === 200 && json.upload) {
          doc.state = 'done';
          RAW.uploads.unshift(json.upload);
          drawMine();
        } else {
          doc.state = 'failed';
          doc.error = json.error || t('That did not work. Please try again.');
        }
        draw();
        resolve();
      };
      xhr.onerror = () => { doc.state = 'failed'; doc.error = t('No connection. Please try again.'); draw(); resolve(); };
      doc.state = 'sending'; doc.progress = 0; doc.error = '';
      draw();
      xhr.send(body);
    });
  }

  $('dk-send').addEventListener('click', async () => {
    for (const doc of docs.filter(d => d.state === 'new' || d.state === 'failed')) await send(doc);
    const failed = docs.filter(d => d.state === 'failed').length;
    say(failed ? t('%s documents could not be uploaded.', failed) : t('All uploaded. Thank you!'));
  });

  /* ---------- my documents ---------- */

  const STATE = { received: t('Received'), entered: t('Entered in the tree'), question: t('A question back') };
  const taskUrl = q => RAW.urls.task.replace('__XREF__', encodeURIComponent(q.record)).replace('__TASK__', encodeURIComponent(q.id));

  function drawMine() {
    const list = RAW.uploads;
    $('dk-mine-list').replaceChildren(list.length ? h('ul', { class: 'dk-mine-list' }, ...list.map(u => {
      const state = U.state(u);
      const pic = u.files.find(f => f.image);
      return h('li', { class: 'dk-up' },
        pic ? h('button', { type: 'button', class: 'dk-up-pic dk-pic', 'data-lightbox': pic.full, 'data-lightbox-original': pic.original, 'data-lightbox-title': pic.title || u.title || '' },
          h('img', { src: pic.thumb, alt: '' })) : h('span', { class: 'dk-up-pic dk-file' }, u.files.length ? 'PDF' : '…'),
        h('div', { class: 'dk-up-body' },
          h('p', { class: 'dk-up-title' }, u.title || t('Uploaded document')),
          h('p', { class: 'dk-meta' }, [u.date, u.files.length > 1 ? t('%s files', u.files.length) : null].filter(Boolean).join(' · ')),
          h('p', { class: `dk-state dk-state-${state}` }, STATE[state],
            state === 'question' && RAW.urls.task ? [': ', h('a', { href: taskUrl(u.question) }, u.question.title)] : null)));
    })) : h('p', { class: 'dk-empty' }, t('Nothing uploaded yet.')));
  }

  draw();
  drawMine();
})();
