#!/usr/bin/env node
/*
 * The stories: check a folder from the research repo and copy it. Run by the
 * Makefile (geschichten-import, geschichten-check) in a throwaway node
 * container, with the folder mounted read-only. There are no versions: an
 * import replaces all stories at once (the Makefile swaps the folders).
 *
 * A stories folder holds geschichten.json (the list: who, where, when, how we
 * know), one text per story in texte/<schluessel>.html and pictures in
 * bilder/; it may hold epochen.json (the times the stories name) and
 * lexikon.json (words explained). Nothing else, no symlinks, and links in the
 * texts stay inside the folder: to its pictures, to another of its stories
 * (G:<schluessel>) or to a word of its lexicon (L:<schluessel>).
 * The format is in docs/operations.md, "Geschichten".
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const XREF = /^[A-Za-z0-9_]+$/;
const LINK = /^[A-Za-z0-9_]+[>=][A-Za-z0-9_]+$/;
const PICTURE = /^bilder\/[^/]+\.(jpe?g|png|gif|webp|pdf)$/;
const TEXT = /^texte\/([^/]+)\.html$/;
const STORY_LINK = /^G:/;
const TERM_LINK = /^L:/;
const EXTRA = ['epochen.json', 'lexikon.json'];
const KINDS = ['szene', 'leben', 'muster', 'ort', 'zeit', 'raetsel', 'legende'];
const BASES = ['belegt', 'erschlossen', 'erinnert', 'ueberliefert', 'gemischt'];
const ROLES = ['haupt', 'neben', 'genannt'];
const STATES = ['fertig', 'entwurf', 'veraltet'];

// every file below dir, as relative posix paths; symlinks are reported, not followed
function walk(dir, rel = '', out = { files: [], links: [] }) {
  for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const name = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) out.links.push(name);
    else if (entry.isDirectory()) walk(dir, name, out);
    else out.files.push(name);
  }
  return out;
}

// The targets of all src and href attributes in a text.
const targetsIn = html => [...html.matchAll(/\s(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map(m => m[1] ?? m[2]);

const isList = (v, test) => Array.isArray(v) && v.every(test);
const isText = v => typeof v === 'string' && v !== '';
const isYear = v => Number.isInteger(v);
// general sources: a title and where to find it on the web
const isSources = v => isList(v, q => isText(q?.titel) && /^https?:\/\/\S+$/i.test(q?.url ?? ''));
const SOURCES = 'must be a list of {titel, url}, the url starting with http:// or https://';

// An optional list file of the folder: [] without the file, null (and an error) when it is not a list.
function listFile(dir, name, present, errors) {
  if (!present.has(name)) return [];
  let list;
  try { list = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch (e) { errors.push(`${name} is not valid JSON: ${e.message}`); return null; }
  if (!Array.isArray(list)) { errors.push(`${name} must be a list.`); return null; }
  return list;
}

// The keys of a list file's entries, each checked by `faults(entry)`; a key twice is an error.
function keyed(name, list, errors, faults) {
  const keys = new Set();
  (list || []).forEach((entry, i) => {
    if (!KEY.test(entry?.schluessel ?? '')) { errors.push(`${name}, entry ${i + 1}: "schluessel" must be lower-case words with hyphens.`); return; }
    if (keys.has(entry.schluessel)) errors.push(`${name}: the schluessel ${entry.schluessel} is there twice.`);
    keys.add(entry.schluessel);
    for (const fault of faults(entry)) errors.push(`${name}, ${entry.schluessel}: ${fault}`);
  });
  return keys;
}

// What is wrong with one entry of geschichten.json, as texts without the story's name.
function faults(s, present) {
  const out = [];
  const optional = (k, ok, say) => { if (s[k] != null && !ok(s[k])) out.push(`"${k}" ${say}.`); };

  if (!isText(s.titel)) out.push('"titel" is missing.');
  if (!KINDS.includes(s.art)) out.push(`"art" must be one of ${KINDS.join(', ')}.`);
  if (!BASES.includes(s.grundlage)) out.push(`"grundlage" must be one of ${BASES.join(', ')}.`);
  if (!STATES.includes(s.status)) out.push(`"status" must be one of ${STATES.join(', ')}.`);
  if (!Array.isArray(s.personen)) out.push('"personen" must be a list.');
  else {
    for (const p of s.personen) {
      if (!XREF.test(p?.id ?? '')) out.push(`"personen": the id "${p?.id}" is not an xref like I21 (without @).`);
      if (!ROLES.includes(p?.rolle)) out.push(`"personen": the rolle of ${p?.id} must be one of ${ROLES.join(', ')}.`);
    }
  }
  optional('gewicht', v => [1, 2, 3].includes(v), 'must be 1, 2 or 3');
  optional('kanten', v => isList(v, k => LINK.test(k)), 'must be a list like ["I21>I16", "I21=I22"] (parent>child, husband=wife)');
  for (const k of ['familien', 'erinnert_von', 'belege']) optional(k, v => isList(v, x => XREF.test(x)), 'must be a list of ids');
  for (const k of ['linien', 'epochen', 'warum']) optional(k, v => isList(v, isText), 'must be a list of texts');
  optional('zeit', v => isYear(v.von_jahr) && isYear(v.bis_jahr) && v.von_jahr <= v.bis_jahr, 'needs von_jahr and bis_jahr as numbers, von_jahr first');
  optional('woerter', v => Number.isInteger(v) && v >= 0, 'must be a number');
  optional('verwandt', v => isList(v, k => KEY.test(k)), 'must be a list of the keys of other stories');
  optional('quellen', isSources, SOURCES);
  optional('orte', v => isList(v, o => {
    const both = typeof o?.lat === 'number' && typeof o?.lon === 'number';
    const none = o?.lat == null && o?.lon == null;
    return isText(o?.ort) && isText(o?.name) && (o.jahr == null || isYear(o.jahr))
      && (o.land == null || isText(o.land)) && (o.region == null || (isText(o.region) && isText(o.land)))
      && (none || (both && Math.abs(o.lat) <= 90 && Math.abs(o.lon) <= 180));
  }), 'must be a list of {ort, name, land?, region?, jahr?, text?, lat?, lon?}, with lat and lon together and on the globe, and no region without its land');

  if (s.text !== `texte/${s.schluessel}.html`) out.push(`"text" must be texte/${s.schluessel}.html.`);
  else if (!present.has(s.text)) out.push(`${s.text} is missing.`);
  if (s.bild != null) {
    if (!PICTURE.test(s.bild.datei ?? '')) out.push('"bild" needs "datei" like bilder/name.jpg.');
    else if (!present.has(s.bild.datei)) out.push(`"bild": ${s.bild.datei} is not in the folder.`);
  }
  return out;
}

/** Checks a stories folder. Returns { errors, stories }. */
function check(dir) {
  const errors = [];
  const { files, links } = walk(dir);
  const present = new Set(files);
  for (const l of links) errors.push(`${l}: symlinks are not allowed.`);

  if (!present.has('geschichten.json')) return { errors: [...errors, 'geschichten.json is missing.'], stories: [] };
  let stories;
  try { stories = JSON.parse(fs.readFileSync(path.join(dir, 'geschichten.json'), 'utf8')); } catch (e) { return { errors: [...errors, `geschichten.json is not valid JSON: ${e.message}`], stories: [] }; }
  if (!Array.isArray(stories)) return { errors: [...errors, 'geschichten.json must be a list of stories.'], stories: [] };

  const keys = new Set();
  stories.forEach((s, i) => {
    if (!KEY.test(s?.schluessel ?? '')) { errors.push(`Story ${i + 1}: "schluessel" must be lower-case words with hyphens, like die-muehle.`); return; }
    if (keys.has(s.schluessel)) errors.push(`${s.schluessel}: this schluessel is there twice.`);
    keys.add(s.schluessel);
    for (const fault of faults(s, present)) errors.push(`${s.schluessel}: ${fault}`);
  });

  // the stories to read on with: other stories of this folder, each once
  for (const s of stories) {
    if (!KEY.test(s?.schluessel ?? '') || !isList(s.verwandt, k => KEY.test(k))) continue;
    s.verwandt.forEach((k, i) => {
      if (k === s.schluessel) errors.push(`${s.schluessel}: "verwandt" names the story itself.`);
      else if (!keys.has(k)) errors.push(`${s.schluessel}: "verwandt" names ${k}, but no story has this schluessel.`);
      else if (s.verwandt.indexOf(k) !== i) errors.push(`${s.schluessel}: "verwandt" names ${k} twice.`);
    });
  }

  // the times the stories name (optional): with epochen.json a story's "epochen" are names from it
  const epochs = listFile(dir, 'epochen.json', present, errors);
  const names = new Set();
  const epochKeys = keyed('epochen.json', epochs, errors, e => {
    const out = [];
    if (!isText(e.name)) out.push('"name" is missing.');
    else if (names.has(e.name)) out.push(`the name "${e.name}" is there twice.`);
    else names.add(e.name);
    if (!isYear(e.von) || !isYear(e.bis) || e.von > e.bis) out.push('needs "von" and "bis" as years, von first.');
    for (const k of ['region', 'kurz']) if (e[k] != null && typeof e[k] !== 'string') out.push(`"${k}" must be a text.`);
    return out;
  });
  if (present.has('epochen.json') && epochs) {
    for (const s of stories) {
      for (const name of isList(s?.epochen, isText) ? s.epochen : []) {
        if (!names.has(name)) errors.push(`${s.schluessel}: "epochen" names "${name}", which is not a name in epochen.json.`);
      }
    }
  }

  // the words explained (optional)
  const terms = listFile(dir, 'lexikon.json', present, errors);
  const termKeys = keyed('lexikon.json', terms, errors, t => {
    const out = [];
    if (!isText(t.begriff)) out.push('"begriff" is missing.');
    if (!isText(t.text)) out.push('"text" (the explanation as HTML) is missing.');
    if (t.varianten != null && !isList(t.varianten, isText)) out.push('"varianten" must be a list of texts.');
    if (t.region != null && typeof t.region !== 'string') out.push('"region" must be a text.');
    if (t.quellen != null && !isSources(t.quellen)) out.push(`"quellen" ${SOURCES}.`);
    if (t.epoche != null && !isList(t.epoche, isText)) out.push('"epoche" must be a list of the keys of epochs.');
    else for (const k of t.epoche || []) if (!epochKeys.has(k)) out.push(`"epoche" names ${k}, which is not a schluessel in epochen.json.`);
    if (t.geschichten != null && !isList(t.geschichten, isText)) out.push('"geschichten" must be a list of the keys of stories.');
    else for (const k of t.geschichten || []) if (!keys.has(k)) out.push(`"geschichten" names ${k}, but no story has this schluessel.`);
    return out;
  });

  // where the links of a text lead: the web, its own page, a picture, a story or a word of this folder
  const linkFaults = (where, html) => {
    for (const target of targetsIn(html)) {
      if (/^(https?:|mailto:|#)/i.test(target)) continue;
      if (STORY_LINK.test(target)) {
        if (!keys.has(target.slice(2))) errors.push(`${where}: the link "${target}" leads to no story (a link to a story is G:<schluessel>, nothing after it).`);
        continue;
      }
      if (TERM_LINK.test(target)) {
        if (!termKeys.has(target.slice(2))) errors.push(`${where}: the link "${target}" leads to no word of lexikon.json (a link to a word is L:<schluessel>, nothing after it).`);
        continue;
      }
      let clean = target.split('#')[0];
      try { clean = decodeURIComponent(clean); } catch { /* checked as written */ }
      if (!PICTURE.test(clean)) errors.push(`${where}: the link "${target}" leads out of the folder (pictures are bilder/name.jpg).`);
      else if (!present.has(clean)) errors.push(`${where}: "${target}" is not in the folder.`);
    }
  };
  for (const t of terms || []) if (KEY.test(t?.schluessel ?? '') && isText(t.text)) linkFaults(`lexikon.json, ${t.schluessel}`, t.text);

  for (const f of files) {
    const text = TEXT.exec(f);
    if (f === 'geschichten.json' || EXTRA.includes(f) || PICTURE.test(f)) continue;
    if (!text) errors.push(`${f}: this file does not belong here (allowed: geschichten.json, epochen.json, lexikon.json, texte/<schluessel>.html, bilder/*.jpg|png|gif|webp|pdf).`);
    else if (!keys.has(text[1])) errors.push(`${f}: no story has this schluessel.`);
    else linkFaults(f, fs.readFileSync(path.join(dir, f), 'utf8'));
  }
  return { errors, stories };
}

// Copies a folder into the empty folder `out` and returns how many stories it holds. The copy
// is what gets checked, so what was checked is what is there; a copy that fails is taken away.
function importAll(dir, out) {
  if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error(`${out} is not empty.`);
  fs.mkdirSync(out, { recursive: true });
  fs.cpSync(dir, out, { recursive: true, verbatimSymlinks: true });
  const { errors, stories } = check(out);
  if (errors.length) {
    for (const entry of fs.readdirSync(out)) fs.rmSync(path.join(out, entry), { recursive: true, force: true });
    throw new Error(errors.join('\n'));
  }
  return stories.length;
}

module.exports = { check, importAll };

if (require.main === module) {
  const [cmd, ...args] = process.argv.slice(2);
  try {
    if (cmd === 'import') {
      console.log(`${importAll(args[0], args[1])} stories imported.`);
    } else if (cmd === 'check') {
      const { errors, stories } = check(args[0]);
      if (errors.length) throw new Error(errors.join('\n'));
      console.log(`${stories.length} stories, all fine.`);
    } else {
      throw new Error('Usage: geschichten.js check DIR | import DIR OUT');
    }
  } catch (e) {
    console.error(`ERROR: ${e.message}`);
    process.exit(1);
  }
}
