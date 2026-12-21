/*
 * Research tasks: the logic, free of any DOM so it can be tested.
 *
 * A task is a webtrees research task (_TODO) at a person or family, with the
 * GEDCOM-L tags for status, completion and result and a few of our own
 * (docs/operations.md, "Aufgaben"). The server hands them over as plain
 * objects; this file reads the note, works out the status, groups, filters
 * and builds letters and e-mails from it.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ResearchTasks = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The kinds of task (GEDCOM-L _CAT), fixed values; the page names them.
  const KINDS = ['archive', 'certificate', 'photo', 'ask', 'visit', 'read'];
  const kindOf = t => (KINDS.includes(t.cat) ? t.cat : 'other');

  /* ---------- the note ---------- */

  // Headings of the note's parts, at the start of a line. They are part of the
  // data format the research repo writes (in German, like its letters).
  const HEADINGS = { 'Warum': 'why', 'An': 'to', 'Betreff': 'subject', 'Text': 'text', 'Beilegen': 'enclose', 'Danach': 'after', 'Alternativ': 'alternative' };
  const HEADING = new RegExp(`^(${Object.keys(HEADINGS).join('|')}):[ \\t]?(.*)$`);
  const way = name => ({ name, intro: '', to: '', subject: '', text: '', enclose: '' });
  const tidy = s => s.replace(/^\s*\n/, '').replace(/\s+$/, '');

  /**
   * The note in its parts: why, after (for the whole task) and the ways to
   * do it, the main one first, then each "Alternativ: <name>" with its own
   * introduction (text right under that line), address, subject, text and
   * enclosures. Text before any heading: intro.
   */
  function sections(note) {
    const out = { intro: '', why: '', after: '', ways: [way('')] };
    let target = null; // [object, key]
    let buffer = [];
    const flush = () => {
      if (!target) out.intro = tidy(buffer.join('\n'));
      else target[0][target[1]] = tidy(buffer.join('\n'));
      buffer = [];
    };
    for (const line of String(note || '').replace(/\r\n?/g, '\n').split('\n')) {
      const m = HEADING.exec(line);
      if (!m) { buffer.push(line); continue; }
      flush();
      const key = HEADINGS[m[1]];
      const current = out.ways[out.ways.length - 1];
      // text right under "Alternativ: <name>" introduces that way (not the task: that would
      // overwrite the task's introduction)
      if (key === 'alternative') { out.ways.push(way(m[2].trim())); target = [out.ways[out.ways.length - 1], 'intro']; continue; }
      target = key === 'why' || key === 'after' ? [out, key] : [current, key];
      buffer.push(m[2]);
    }
    flush();
    return out;
  }

  // "@I12@" (person), "@F3@" (family), "@S2@" (source) in a text: the research repo's references
  function refs(text) {
    const out = [];
    let at = 0;
    for (const m of String(text || '').matchAll(/@([A-Z]+\d+)@/g)) {
      if (m.index > at) out.push({ text: text.slice(at, m.index) });
      out.push({ xref: m[1] });
      at = m.index + m[0].length;
    }
    if (at < String(text || '').length) out.push({ text: text.slice(at) });
    return out;
  }

  const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;
  const emailOf = to => (EMAIL.exec(to || '') || [''])[0];
  // the postal address: the lines of "An:" without the e-mail
  const addressLines = to => String(to || '').split('\n').map(l => l.trim())
    .filter(l => l && !(EMAIL.test(l) && l.replace(EMAIL, '').replace(/^[\w -]*:\s*/, '').trim() === ''));

  // mailto with subject and text; only built when someone clicks, never sent by the server
  function mailto(w) {
    const to = emailOf(w.to);
    if (!to) return '';
    const q = [['subject', w.subject], ['body', (w.text || '').replace(/\n/g, '\r\n')]]
      .filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
    return `mailto:${to}${q.length ? '?' + q.join('&') : ''}`;
  }

  // the printed letter: sender from the user's account, the recipient's address
  function letter(w, sender) {
    return {
      sender: [sender.name, sender.email].filter(Boolean),
      recipient: addressLines(w.to),
      subject: w.subject || '',
      text: w.text || '',
    };
  }

  // the letter for the clipboard
  const plainLetter = (w, subjectLabel) => (w.subject ? `${subjectLabel}: ${w.subject}\n\n${w.text || ''}` : w.text || '');

  /* ---------- status and order ---------- */

  function status(t) {
    if (t.stat === 'completed') return t.fail ? 'failed' : 'done';
    if (t.sent) return 'waiting';
    return t.user ? 'taken' : 'free';
  }

  // GEDCOM-L _PRTY: 0 = high … 8 = low, in three steps
  function importance(t) {
    if (t.priority == null || t.priority === '') return 'medium';
    return t.priority <= 2 ? 'high' : t.priority <= 5 ? 'medium' : 'low';
  }

  const collator = new Intl.Collator('de');
  const rank = t => (t.priority == null || t.priority === '' ? 4 : Number(t.priority));
  const byUrgency = (a, b) => rank(a) - rank(b)
    || (a.due?.jd ?? Infinity) - (b.due?.jd ?? Infinity)
    || collator.compare(a.title, b.title);

  /** The page's groups, each important first, then by deadline. */
  function groups(tasks, me) {
    const g = { mine: [], free: [], others: [], waiting: [], finished: [] };
    for (const t of tasks) {
      const s = status(t);
      if (s === 'done' || s === 'failed') g.finished.push(t);
      else if (s === 'waiting') g.waiting.push(t);
      else if (s === 'free') g.free.push(t);
      else (t.user === me ? g.mine : g.others).push(t);
    }
    for (const k of ['mine', 'free', 'others', 'waiting']) g[k].sort(byUrgency);
    // what was finished last comes first; without a date, by title
    g.finished.sort((a, b) => (b.cjd ?? -Infinity) - (a.cjd ?? -Infinity) || collator.compare(a.title, b.title));
    return g;
  }

  /** What became of a finished task, in one line: its result, or why it was not possible. */
  function outcome(t) {
    const s = status(t);
    const text = s === 'done' ? t.data : s === 'failed' ? t.fail : '';
    return (text || '').split('\n').map(l => l.trim()).find(Boolean) || '';
  }

  /** The numbers above the list: tasks still open, free ones among them, and those done. */
  function tally(tasks) {
    const c = { open: 0, free: 0, done: 0 };
    for (const t of tasks) {
      const s = status(t);
      if (s === 'done') c.done++;
      else if (s !== 'failed') { c.open++; if (s === 'free') c.free++; }
    }
    return c;
  }

  /* ---------- family lines ---------- */

  const parentsOf = (model, id) => {
    const f = model.families.get(model.people.get(id)?.famc);
    return f ? [f.husband, f.wife].filter(p => p && model.people.has(p)) : [];
  };
  function ancestors(model, id) {
    const seen = new Set([id]);
    const todo = [id];
    while (todo.length) for (const p of parentsOf(model, todo.pop())) if (!seen.has(p)) { seen.add(p); todo.push(p); }
    return seen;
  }

  /** My four grandparents' lines, named by surname (with the first name when two share one). */
  function lines(model, me) {
    if (!me || !model.people.has(me)) return [];
    const gps = parentsOf(model, me).flatMap(p => parentsOf(model, p));
    const surname = id => model.people.get(id).surname || model.people.get(id).label;
    return gps.map(id => {
      const twin = gps.some(o => o !== id && surname(o) === surname(id));
      return { id, name: twin ? model.people.get(id).label : surname(id) };
    });
  }

  /**
   * The lines a person belongs to: the grandparents they descend from or
   * whose ancestor they are (a cousin: both grandparents of that side).
   */
  function lineOf(model, lns, id) {
    if (!model.people.has(id)) return [];
    const up = ancestors(model, id);
    return lns.filter(l => up.has(l.id) || ancestors(model, l.id).has(id)).map(l => l.id);
  }

  /* ---------- personal suggestions ---------- */

  // People who do not count for anyone's lines (REFN in the research repo's data)
  const NOT_A_PERSON = new Set(['WIDERLEGT', 'HILFSPERSON']);
  const counts = (model, id) => {
    const p = model.people.get(id);
    return Boolean(p) && !(p.refn || []).some(r => NOT_A_PERSON.has(String(r).toUpperCase()));
  };
  // the parents along FAMC, unless that link is disproven
  const parentsAlongFamc = (model, id) => {
    const p = model.people.get(id);
    if (!p || String(p.status || '').toUpperCase() === 'DISPROVEN') return [];
    const f = model.families.get(p.famc);
    return f ? [f.husband, f.wife].filter(x => x && counts(model, x)) : [];
  };
  const childrenAlongFamc = (model, id) => (model.people.get(id)?.fams || [])
    .flatMap(fid => model.families.get(fid)?.children || [])
    .filter(c => counts(model, c) && model.people.get(c).famc && parentsAlongFamc(model, c).includes(id));

  /**
   * "My lines": the person themselves, their ancestors, the brothers and
   * sisters of their ancestors, and their descendants. Only along child
   * links (FAMC), not along disproven ones, and without people marked
   * WIDERLEGT or HILFSPERSON (the same idea of descent as the Stammbaum).
   */
  function linesOfMine(model, me) {
    const out = new Set();
    if (!me || !counts(model, me)) return out;
    out.add(me);
    const ancestors = [];
    for (let todo = [me]; todo.length;) {
      for (const p of parentsAlongFamc(model, todo.pop())) if (!out.has(p)) { out.add(p); ancestors.push(p); todo.push(p); }
    }
    for (const a of ancestors) {
      for (const parent of parentsAlongFamc(model, a)) for (const sib of childrenAlongFamc(model, parent)) out.add(sib);
    }
    for (let todo = [me]; todo.length;) {
      for (const c of childrenAlongFamc(model, todo.pop())) if (!out.has(c)) { out.add(c); todo.push(c); }
    }
    return out;
  }

  /**
   * The tasks for the signed-in member, open ones only: taken over by them
   * first, then meant for them (_FOR), then about someone in their lines
   * (tasks with a _FOR go only to those people); each group important
   * first. {task, reason: 'taken' | 'for' | 'line', person} - `person` is
   * whom a 'line' task is about, for "why for you".
   */
  function personal(tasks, { model, me, user }) {
    const lines = linesOfMine(model, me);
    const open = tasks.filter(t => !['done', 'failed'].includes(status(t)));
    const out = { taken: [], for: [], line: [] };
    for (const t of open) {
      if (user && t.user === user) out.taken.push({ task: t, reason: 'taken' });
      else if ((t.for || []).length) { if (me && t.for.includes(me)) out.for.push({ task: t, reason: 'for' }); }
      else {
        const person = t.people.find(id => lines.has(id));
        if (person) out.line.push({ task: t, reason: 'line', person });
      }
    }
    const order = (a, b) => byUrgency(a.task, b.task);
    return [...out.taken.sort(order), ...out.for.sort(order), ...out.line.sort(order)];
  }

  /* ---------- filter ---------- */

  const normalize = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u00df/g, 'ss');

  /** f: {kinds?: Set, important?: bool, lines?: Set, text?: string}; ctx: {model, lines, names(id)}. */
  function matches(t, f, ctx) {
    if (f.kinds && f.kinds.size && !f.kinds.has(kindOf(t))) return false;
    if (f.important && importance(t) !== 'high') return false;
    if (f.lines && f.lines.size && !t.people.some(id => lineOf(ctx.model, ctx.lines, id).some(l => f.lines.has(l)))) return false;
    const words = normalize(f.text).split(/\s+/).filter(Boolean);
    if (words.length) {
      const hay = normalize([t.title, t.note, ...t.people.map(ctx.names)].join(' '));
      if (!words.every(w => hay.includes(w))) return false;
    }
    return true;
  }

  return { KINDS, kindOf, sections, refs, emailOf, addressLines, mailto, letter, plainLetter, status, importance, groups, outcome, tally, lines, lineOf, matches, linesOfMine, personal };
});
