/*
 * Geschichten: the parts of the index and of a story's page that need no DOM, so they can be
 * tested (tests/stories.test.js). A story is one entry of geschichten.json as the
 * module sends it (docs/operations.md, "Geschichten"); the keys are the
 * format's own.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StoryCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const KINDS = ['szene', 'leben', 'muster', 'ort', 'zeit', 'raetsel', 'legende'];
  // how we know: told (someone remembers, or it was handed down) or on paper (a record, or concluded from records)
  const TOLD = ['erinnert', 'ueberliefert'];
  const ON_PAPER = ['belegt', 'erschlossen'];

  const hasYears = s => Number.isInteger(s.zeit?.von_jahr) && Number.isInteger(s.zeit?.bis_jahr);

  // "1926–1932", "1872", or '' without a time
  function span(s) {
    if (!hasYears(s)) return '';
    return s.zeit.von_jahr === s.zeit.bis_jahr ? String(s.zeit.von_jahr) : `${s.zeit.von_jahr}–${s.zeit.bis_jahr}`;
  }

  // the small sign for how we know: a whole speech bubble, half a one, or none
  const mark = basis => (TOLD.includes(basis) ? 'full' : basis === 'gemischt' ? 'half' : '');

  function extent(stories) {
    const timed = stories.filter(hasYears);
    if (!timed.length) return null;
    return { from: Math.min(...timed.map(s => s.zeit.von_jahr)), to: Math.max(...timed.map(s => s.zeit.bis_jahr)) };
  }

  // A picture of a time: it tells an epoch, not one family's story, and comes with the stories of that epoch.
  const isEra = s => s.art === 'zeit' && (s.epochen || []).length > 0;

  /**
   * The stories that fit all choices: {line, place, from, to, person, kind, basis, epoch, own}; an
   * empty choice does not narrow. `own` is a set of people (own()): only the stories with one of them
   * at the centre or beside it. `place` is a place's name: a town with several spots (each its own
   * `ort`) is one place to choose. `basis` is 'erinnert' (only what was told) or 'belegt' (only
   * what is on paper). With a time window, stories without years drop out.
   */
  function filter(stories, f) {
    const window = f.from != null || f.to != null;
    return stories.filter(s =>
      (!f.line || (s.linien || []).includes(f.line))
      && (!f.place || (s.orte || []).some(o => o.name === f.place))
      && (!f.person || (s.personen || []).some(p => p.id === f.person))
      && (!f.own || (s.personen || []).some(p => p.rolle !== 'genannt' && f.own.has(p.id)))
      && (!f.kind || s.art === f.kind)
      && (!f.epoch || (s.epochen || []).includes(f.epoch))
      && (!f.basis || (f.basis === 'erinnert' ? TOLD : ON_PAPER).includes(s.grundlage))
      && (!window || (hasYears(s) && s.zeit.von_jahr <= (f.to ?? Infinity) && s.zeit.bis_jahr >= (f.from ?? -Infinity))));
  }

  // the order to read in: by the year a story begins, of one year the weightier first; stories without years last
  const byTime = (a, b) => (hasYears(b) - hasYears(a))
    || (hasYears(a) ? a.zeit.von_jahr - b.zeit.von_jahr || (b.gewicht || 0) - (a.gewicht || 0) || a.zeit.bis_jahr - b.zeit.bis_jahr : 0)
    || a.titel.localeCompare(b.titel);

  // 'zeit': the earliest first (the order to read in); 'gewicht': the weightiest first, then by time
  function sort(stories, by) {
    return [...stories].sort(by === 'gewicht' ? (a, b) => (b.gewicht || 0) - (a.gewicht || 0) || byTime(a, b) : byTime);
  }

  /* ---------- my stories, and reading them one after the other ---------- */

  /**
   * Whose stories are "mine": the member's own tree as the Stammbaum draws it with brothers and
   * sisters (graph.js scope(): the member, ancestors and their brothers and sisters, partner,
   * descendants). `kin` is {me, people: [{id, famc, fams}], families: [{id, husband, wife,
   * children}]}, `G` graph.js. null for a member without a person in the tree, and when none of
   * the `stories` is about these people (then there is nothing to narrow to).
   */
  function own(kin, G, stories) {
    if (!kin || !kin.me) return null;
    const model = G.buildModel(kin);
    if (!model.people.has(kin.me)) return null;
    const mine = new Set(G.scope(model, kin.me, { siblings: true, surround: false }).net.people.keys());
    return filter(stories, { own: mine }).length ? mine : null;
  }

  /**
   * What is shown for the choices: the stories that fit (filter()), the member's own ones
   * (`mine`: own()) unless `state.all`; and with them, unless `state.noEras`, the pictures of
   * the times these stories happen in (of the chosen epoch only, when one is chosen). In the
   * order of `stories`.
   */
  function chosen(stories, state, mine) {
    const tales = filter(stories.filter(s => !isEra(s)), { ...state, own: state.all ? null : mine });
    const times = new Set(tales.flatMap(s => s.epochen || []));
    const shown = new Set(tales);
    if (!state.noEras) {
      for (const s of stories) if (isEra(s) && s.epochen.some(e => times.has(e)) && (!state.epoch || s.epochen.includes(state.epoch))) shown.add(s);
    }
    return stories.filter(s => shown.has(s));
  }

  // ... in the order to read them one after the other: by time, each picture of a time right before the first story of its epoch
  function reading(stories, state, mine) {
    const all = sort(chosen(stories, state, mine), 'zeit');
    const tales = all.filter(s => !isEra(s));
    const before = new Map();
    for (const era of all.filter(isEra)) {
      const first = tales.find(s => (s.epochen || []).some(e => era.epochen.includes(e)));
      if (!before.has(first)) before.set(first, []);
      before.get(first).push(era);
    }
    return tales.flatMap(s => [...(before.get(s) || []), s]);
  }

  // Where the story `key` stands in a reading order: {index, count, prev, next}; null when it is not in it.
  function around(order, key) {
    const index = order.findIndex(s => s.schluessel === key);
    return index < 0 ? null : { index, count: order.length, prev: order[index - 1] || null, next: order[index + 1] || null };
  }

  // The places of the stories for a map, each with its story's number in the order (points as the reading maps take them).
  function mapPoints(order) {
    return order.flatMap((story, i) => (story.orte || []).filter(o => o.lat != null && o.lon != null)
      .map(o => ({ lat: o.lat, lng: o.lon, nummer: i + 1, name: o.jahr ? `${o.name} ${o.jahr}` : o.name, text: '', story })));
  }

  // Points at the same place (to about ten metres) become one pin with all their numbers, the lowest first.
  function bundle(points) {
    const groups = new Map();
    for (const p of points) {
      const key = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
      if (!groups.has(key)) groups.set(key, { lat: p.lat, lng: p.lng, points: [] });
      groups.get(key).points.push(p);
    }
    return [...groups.values()].map(g => {
      g.points.sort((a, b) => a.nummer - b.nummer);
      return { ...g, numbers: [...new Set(g.points.map(p => p.nummer))] };
    }).sort((a, b) => a.numbers[0] - b.numbers[0]);
  }

  // What a pin says: the numbers of what happened there; more than three would be a ribbon across the map.
  const pinLabel = numbers => numbers.slice(0, 3).join(' \u00b7 ') + (numbers.length > 3 ? ` +${numbers.length - 3}` : '');

  /* ---------- a story's text ---------- */

  /**
   * Splits a text into plain parts and references: a chain number ("K23") and the mark of a
   * paper of the research (a word in capitals of six letters or more: "METHODIK", "METHODS",
   * "TIME-PICTURES") become links when the tree has a shared note with that REFN
   * (`refs`: REFN => URL). Only whole words count.
   */
  function linkRefs(text, refs) {
    const out = [];
    let last = 0;
    for (const m of text.matchAll(/(?<![\p{L}\p{N}-])(K\d+|(?=[\p{Lu}-]{6,}(?![\p{L}\p{N}-]))\p{Lu}+(?:-\p{Lu}+)*)(?![\p{L}\p{N}-])/gu)) {
      const href = refs[m[1]];
      if (!href) continue;
      if (m.index > last) out.push({ text: text.slice(last, m.index) });
      out.push({ text: m[1], href });
      last = m.index + m[1].length;
    }
    if (last < text.length) out.push({ text: text.slice(last) });
    // neighbouring plain parts belong together
    return out.reduce((acc, part) => {
      const prev = acc[acc.length - 1];
      if (prev && !prev.href && !part.href) prev.text += part.text;
      else acc.push({ ...part });
      return acc;
    }, []);
  }

  /**
   * What the filters offer: lines, places (with country and region), epochs and kinds with their
   * numbers, the people, the bases; `eras`: how many pictures of a time there are (they are not
   * counted among the rest: they come with the stories).
   */
  function facets(stories) {
    const count = (map, key, more) => map.set(key, { ...more, count: (map.get(key)?.count || 0) + 1 });
    const lines = new Map(), places = new Map(), kinds = new Map(), epochs = new Map(), people = new Set();
    const bases = { erinnert: 0, belegt: 0 };
    let eras = 0;
    for (const s of stories) {
      if (isEra(s)) { eras++; continue; }
      for (const e of new Set(s.epochen || [])) count(epochs, e, { value: e });
      for (const l of new Set(s.linien || [])) count(lines, l, { value: l });
      // a place is its name; where it lies (country, region) is what any of its spots says
      for (const name of new Set((s.orte || []).map(o => o.name))) {
        const known = places.get(name)?.land ? places.get(name) : (s.orte.find(o => o.name === name && o.land) || {});
        count(places, name, { value: name, land: known.land || '', region: known.region || '' });
      }
      count(kinds, s.art, { value: s.art });
      for (const p of s.personen || []) people.add(p.id);
      if (TOLD.includes(s.grundlage)) bases.erinnert++;
      if (ON_PAPER.includes(s.grundlage)) bases.belegt++;
    }
    return {
      lines: [...lines.values()].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)),
      places: [...places.values()].sort((a, b) => a.value.localeCompare(b.value)),
      epochs: [...epochs.values()].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)),
      kinds: KINDS.filter(k => kinds.has(k)).map(k => kinds.get(k)),
      people: [...people],
      bases,
      eras,
    };
  }

  /**
   * Which colour a region's epochs wear: region => slot 1 to 8, the regions in the order of the
   * alphabet, so a colour stays with its region whatever is shown. A ninth region gets none
   * (eight colours are what eyes can tell apart); with fewer than two regions nobody needs any.
   */
  function regionSlots(epochs) {
    const regions = [...new Set(epochs.map(e => e.region).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    return new Map(regions.length < 2 ? [] : regions.slice(0, 8).map((region, i) => [region, i + 1]));
  }

  /**
   * The epochs as bands over the time line from the year `first` to the year `last`: each cut
   * to these years (`from`, `to`), in a row (`lane`), overlapping ones in different rows. An
   * epoch may begin in the year another ends. Epochs outside the years are left out.
   */
  function epochLanes(epochs, first, last) {
    const free = [];
    const bands = epochs.filter(e => e.von <= last && e.bis >= first)
      .sort((a, b) => a.von - b.von || b.bis - a.bis)
      .map(epoch => {
        let lane = free.findIndex(year => year <= epoch.von);
        if (lane < 0) lane = free.length;
        free[lane] = epoch.bis;
        return { epoch, lane, from: Math.max(epoch.von, first), to: Math.min(epoch.bis, last) };
      });
    return { bands, count: free.length };
  }

  /**
   * The places (as facets() gives them) in groups for the place filter: the country with the
   * most places by its regions, every other country as one group, places without a country
   * last under no heading (label ''). `keep`: only the places with these names; a group
   * without any is left out.
   */
  function placeGroups(places, keep = null) {
    const perLand = new Map();
    for (const p of places) if (p.land) perLand.set(p.land, (perLand.get(p.land) || 0) + 1);
    const main = [...perLand].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
    const groups = new Map();
    for (const p of places) {
      if (keep && !keep.has(p.value)) continue;
      const rank = !p.land ? 3 : p.land !== main ? 2 : p.region ? 0 : 1;
      const label = rank === 0 ? p.region : p.land;
      const key = `${rank} ${label}`;
      if (!groups.has(key)) groups.set(key, { rank, label, places: [] });
      groups.get(key).places.push(p);
    }
    return [...groups.values()].sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label))
      .map(g => ({ label: g.label, places: g.places.sort((a, b) => a.value.localeCompare(b.value)) }));
  }

  /**
   * The time line: every story with years as a bar in a row (`lane`), overlapping ones in
   * different rows, as few rows as possible. `gap` years stay free after each bar.
   */
  function lanes(stories, gap) {
    const free = []; // per row: the year from which it is free again
    const bars = sort(stories.filter(hasYears), 'zeit').map(story => {
      let lane = free.findIndex(year => year <= story.zeit.von_jahr);
      if (lane < 0) lane = free.length;
      free[lane] = story.zeit.bis_jahr + 1 + gap;
      return { story, lane };
    });
    return { bars, count: free.length };
  }

  // the years to write under the time line: round steps, about `max` of them at most
  function ticks(from, to, max) {
    const step = [5, 10, 20, 25, 50, 100, 200, 500, 1000].find(s => (to - from) / s <= max) || 1000;
    const out = [];
    for (let year = Math.ceil(from / step) * step; year <= to; year += step) out.push(year);
    return out;
  }

  // about how many minutes a story reads (200 words a minute), 0 when unknown
  const minutes = words => (words > 0 ? Math.max(1, Math.round(words / 200)) : 0);

  /* ---------- names (`t` translates: resources/lang) ---------- */

  const kindNames = t => ({
    szene: t('Scene'), leben: t('Life story'), muster: t('Pattern'), ort: t('Place story'),
    zeit: t('Picture of a time'), raetsel: t('Riddle'), legende: t('Legend'),
  });
  // how we know, said in a few words where the story itself does not say it
  const basisNames = t => ({
    erinnert: t('Remembered'), ueberliefert: t('Handed down'), gemischt: t('Partly remembered, partly on record'),
    belegt: '', erschlossen: '',
  });

  /* ---------- the address keeps the choices ---------- */

  const PARAMS = { line: 'linie', place: 'ort', from: 'von', to: 'bis', person: 'person', kind: 'art', basis: 'grundlage', epoch: 'epoche', all: 'alle', noEras: 'zeitbilder', sort: 'sort' };

  // `sort: false` leaves the order of the tiles out: a story's address carries only what narrows
  function toQuery(state, { sort: withSort = true } = {}) {
    const out = new URLSearchParams();
    for (const [key, name] of Object.entries(PARAMS)) {
      const v = state[key];
      if (key === 'all') { if (v) out.set(name, '1'); continue; }
      if (key === 'noEras') { if (v) out.set(name, '0'); continue; }
      if (key === 'sort' && (!withSort || v === 'zeit')) continue;
      if (v != null && v !== '') out.set(name, v);
    }
    return out.toString();
  }

  function fromQuery(query) {
    const q = new URLSearchParams(query);
    const year = name => (/^-?\d{1,4}$/.test(q.get(name) || '') ? Number(q.get(name)) : null);
    const one = (name, allowed) => (allowed.includes(q.get(name)) ? q.get(name) : '');
    return {
      line: q.get(PARAMS.line) || '',
      place: q.get(PARAMS.place) || '',
      from: year(PARAMS.from),
      to: year(PARAMS.to),
      person: /^[A-Za-z0-9_]+$/.test(q.get(PARAMS.person) || '') ? q.get(PARAMS.person) : '',
      kind: one(PARAMS.kind, KINDS),
      basis: one(PARAMS.basis, ['erinnert', 'belegt']),
      epoch: q.get(PARAMS.epoch) || '',
      all: q.get(PARAMS.all) === '1',
      noEras: q.get(PARAMS.noEras) === '0',
      sort: one(PARAMS.sort, ['zeit', 'gewicht']) || 'zeit',
    };
  }

  return { KINDS, span, mark, extent, isEra, filter, sort, facets, epochLanes, regionSlots, placeGroups, own, chosen, reading, around, mapPoints, bundle, pinLabel, linkRefs, lanes, ticks, minutes, kindNames, basisNames, toQuery, fromQuery };
});
