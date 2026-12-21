/*
 * Familie in Zahlen: the figures, free of any DOM so they can be tested.
 *
 * Input is the same raw tree the Stammbaum gets (people, families), already
 * filtered by webtrees' privacy rules: private people count as a number and
 * nothing else. Ages are whole years from the birth and death years.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FamilyStats = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const collator = new Intl.Collator('de');
  const UNKNOWN = /^(@?N\.?\s?N\.?@?|unbekannt|\?+)$/i;

  // [{name, count}] by count, then name, at most `top`
  function rank(counts, top) {
    return [...counts]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || collator.compare(a.name, b.name))
      .slice(0, top);
  }

  function tally(values) {
    const counts = new Map();
    for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
    return counts;
  }

  const known = s => Boolean(s) && !UNKNOWN.test(s.trim());
  const firstGiven = p => (p.given || '').trim().split(/\s+/)[0] || '';
  const placeName = place => (place || '').split(',')[0].trim();
  const age = p => (p.birth?.year != null && p.death?.year != null ? p.death.year - p.birth.year : null);

  function familyStats(raw, opts = {}) {
    const top = opts.top ?? 10;
    const people = raw.people || [];
    const families = raw.families || [];
    const visible = people.filter(p => !p.private);

    const sex = { M: 0, F: 0, U: 0 };
    for (const p of people) sex[p.sex === 'M' || p.sex === 'F' ? p.sex : 'U']++;

    const years = [];
    for (const p of visible) for (const e of [p.birth, p.death]) if (e?.year != null) years.push(e.year);
    for (const f of families) if (f.marriage?.year != null) years.push(f.marriage.year);
    const span = years.length ? { from: Math.min(...years), to: Math.max(...years) } : null;

    // births per decade, the empty ones in between included
    const births = visible.map(p => p.birth?.year).filter(y => y != null);
    const birthsByDecade = [];
    if (births.length) {
      const perDecade = tally(births.map(y => Math.floor(y / 10) * 10));
      const first = Math.min(...perDecade.keys()), last = Math.max(...perDecade.keys());
      for (let d = first; d <= last; d += 10) birthsByDecade.push({ decade: d, count: perDecade.get(d) || 0 });
    }

    const lived = visible.filter(p => age(p) != null && age(p) >= 0)
      .map(p => ({ id: p.id, label: p.label, sex: p.sex, age: age(p), birth: p.birth.year, death: p.death.year }));
    const bands = [];
    if (lived.length) {
      const perBand = tally(lived.map(a => Math.floor(a.age / 10)));
      for (let b = 0; b <= Math.max(...perBand.keys()); b++) bands.push({ from: b * 10, to: b * 10 + 9, count: perBand.get(b) || 0 });
    }
    const mean = list => (list.length ? Math.round(list.reduce((s, a) => s + a.age, 0) / list.length) : null);
    const ages = {
      count: lived.length,
      average: mean(lived),
      averageBySex: { M: mean(lived.filter(a => a.sex === 'M')), F: mean(lived.filter(a => a.sex === 'F')) },
      bands,
      oldest: [...lived].sort((a, b) => b.age - a.age || collator.compare(a.label, b.label)).slice(0, 3),
    };

    const givenOf = s => rank(tally(visible.filter(p => p.sex === s).map(firstGiven).filter(known)), top);

    // each job once per person, whatever separates them
    const jobs = visible.flatMap(p => [...new Set((p.occupation || '').split(/[;,]/).map(j => j.trim()).filter(Boolean))]);

    const places = new Set();
    for (const p of visible) {
      for (const e of [p.birth, p.death, ...(p.events || [])]) if (e?.place) places.add(e.place);
    }
    for (const f of families) if (f.marriage?.place) places.add(f.marriage.place);

    // what the tree rests on: each source named at an event is one proof (the same source may
    // prove many things), and each picture or document counts once, wherever it is shown
    const events = [...visible.flatMap(p => p.events || []), ...families.flatMap(f => f.events || [])];
    const cited = events.flatMap(e => (e.sources || []).map(c => c.source));
    const media = new Set([...visible.flatMap(p => p.media || []), ...events.flatMap(e => e.media || [])]);

    const withChildren = families.filter(f => f.children.length);
    const largest = withChildren.reduce((best, f) => (!best || f.children.length > best.children.length ? f : best), null);

    return {
      people: people.length,
      families: families.length,
      hidden: people.length - visible.length,
      dead: people.filter(p => p.dead).length,
      sex,
      span,
      places: places.size,
      proofs: { citations: cited.length, sources: new Set(cited).size },
      media: media.size,
      birthsByDecade,
      ages,
      surnames: rank(tally(visible.map(p => (p.surname || '').trim()).filter(known)), top),
      givenNames: { M: givenOf('M'), F: givenOf('F') },
      occupations: rank(tally(jobs), top),
      birthPlaces: rank(tally(visible.map(p => placeName(p.birth?.place)).filter(Boolean)), top),
      children: {
        average: withChildren.length ? Math.round(withChildren.reduce((s, f) => s + f.children.length, 0) / withChildren.length * 10) / 10 : null,
        largest: largest ? { id: largest.id, count: largest.children.length, parents: [largest.husband, largest.wife].filter(Boolean) } : null,
      },
    };
  }

  const DAY = 24 * 60 * 60 * 1000;

  /**
   * Birthdays, wedding days and days of death from `today` ({year, month,
   * day}) up to `days` ahead, the coming ones first and on the same day the
   * longest ago first. Only dates known to the day count ("MM-DD" in `day`);
   * a 29 February falls on 1 March in other years. Private people stay out.
   */
  function anniversaries(raw, today, days) {
    const start = Date.UTC(today.year, today.month - 1, today.day);
    const out = [];
    const add = (kind, ids, event) => {
      if (!event?.day || event.year == null) return;
      const [m, d] = event.day.split('-').map(Number);
      // this year's date, or next year's when it has passed (Date.UTC rolls 29 February over)
      let year = today.year, at = Date.UTC(year, m - 1, d);
      if (at < start) at = Date.UTC(++year, m - 1, d);
      const inDays = Math.round((at - start) / DAY);
      if (inDays <= days) out.push({ kind, ids, day: event.day, year: event.year, years: year - event.year, inDays });
    };
    const shown = new Map((raw.people || []).filter(p => !p.private).map(p => [p.id, p]));
    for (const p of shown.values()) {
      add('birth', [p.id], p.birth);
      add('death', [p.id], p.death);
    }
    for (const f of raw.families || []) {
      const ids = [f.husband, f.wife].filter(id => shown.has(id));
      if (ids.length) add('marriage', ids, f.marriage);
    }
    return out.sort((a, b) => a.inDays - b.inDays || b.years - a.years);
  }

  return { familyStats, anniversaries };
});
