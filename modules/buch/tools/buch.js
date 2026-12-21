#!/usr/bin/env node
/*
 * The family books: check, import, list and remove versions. Run by the
 * Makefile (buch-import, buch-liste, buch-entfernen) in a throwaway node
 * container, with the book folder mounted read-only and data/buecher
 * writable. A book belongs to one person (xref); every import is a new
 * version in <out>/<xref>/<YYYYMMDD-HHMMSS>/, older ones stay.
 *
 * A book folder holds meta.json, the chapters (NN-name.md, the file names
 * give the order), orte.geojson and pictures in bilder/. Nothing else, no
 * symlinks, and links in the chapters stay inside the folder.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const XREF = /^[A-Za-z0-9_]+$/;
const CHAPTER = /^\d{2}[a-z]?-[a-z0-9\u00e4\u00f6\u00fc\u00df-]+\.md$/;
const PICTURE = /^bilder\/[^/]+\.(jpe?g|png|gif|webp|pdf)$/;
const VERSION = /^\d{8}-\d{6}$/;
const META_FIELDS = ['person', 'titel', 'erzeugt_am', 'stand', 'modell'];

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

const bare = xref => String(xref || '').replace(/^@|@$/g, '');

// The targets of all markdown links and images in a text.
function linksIn(text) {
  return [...text.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)].map(m => m[1]);
}

/**
 * Checks a book folder for the person. Returns { errors, chapters }; the
 * chapters are in reading order (by file name).
 */
function check(dir, person) {
  const errors = [];
  if (!XREF.test(person || '')) return { errors: [`PERSON "${person}" is not an xref like I26.`], chapters: [] };

  const { files, links } = walk(dir);
  for (const l of links) errors.push(`${l}: symlinks are not allowed.`);

  const chapters = files.filter(f => CHAPTER.test(f)).sort();
  for (const f of files) {
    if (f === 'meta.json' || f === 'orte.geojson' || CHAPTER.test(f) || PICTURE.test(f)) continue;
    errors.push(`${f}: this file does not belong in a book (allowed: meta.json, NN-name.md, orte.geojson, bilder/*.jpg|png|gif|webp|pdf).`);
  }
  if (!chapters.length) errors.push('No chapters (NN-name.md) found.');
  if (!files.includes('orte.geojson')) errors.push('orte.geojson is missing.');

  if (!files.includes('meta.json')) {
    errors.push('meta.json is missing.');
  } else {
    let meta = null;
    try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')); } catch (e) { errors.push(`meta.json is not valid JSON: ${e.message}`); }
    if (meta) {
      for (const k of META_FIELDS) if (meta[k] == null || meta[k] === '') errors.push(`meta.json: "${k}" is missing.`);
      if (meta.person != null && bare(meta.person) !== person) errors.push(`meta.json belongs to ${bare(meta.person)}, not to ${person}.`);
    }
  }

  const present = new Set(files);
  for (const ch of chapters) {
    for (const target of linksIn(fs.readFileSync(path.join(dir, ch), 'utf8'))) {
      if (/^(https?:|mailto:|#)/i.test(target)) continue;
      const clean = decodeURIComponent(target.split('#')[0]);
      if (clean.startsWith('/') || clean.split('/').includes('..')) errors.push(`${ch}: the link "${target}" leads out of the book.`);
      else if (!present.has(clean)) errors.push(`${ch}: "${target}" is not in the book.`);
    }
  }
  return { errors, chapters };
}

const pad = n => String(n).padStart(2, '0');
const versionOf = d => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;

// Copies a checked book into out/<person>/<version>/ and returns the version.
function importBook(dir, person, out, now) {
  const { errors } = check(dir, person);
  if (errors.length) throw new Error(errors.join('\n'));
  const version = versionOf(now);
  const target = path.join(out, person, version);
  if (fs.existsSync(target)) throw new Error(`Version ${version} exists already.`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(dir, target, { recursive: true });
  return version;
}

function readMeta(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')); } catch { return {}; }
}

// [{ person, fassungen: [{ fassung, titel, erzeugt_am, stand }] }], newest version first.
function list(out) {
  if (!fs.existsSync(out)) return [];
  return fs.readdirSync(out, { withFileTypes: true })
    .filter(e => e.isDirectory() && XREF.test(e.name))
    .map(e => ({
      person: e.name,
      fassungen: fs.readdirSync(path.join(out, e.name), { withFileTypes: true })
        .filter(v => v.isDirectory() && VERSION.test(v.name))
        .map(v => v.name).sort().reverse()
        .map(v => {
          const m = readMeta(path.join(out, e.name, v));
          return { fassung: v, titel: m.titel ?? '', erzeugt_am: m.erzeugt_am ?? '', stand: m.stand ?? '' };
        }),
    }))
    .filter(b => b.fassungen.length)
    .sort((a, b) => (a.person < b.person ? -1 : 1));
}

function remove(out, person, version) {
  if (!XREF.test(person || '')) throw new Error(`PERSON "${person}" is not an xref like I26.`);
  if (!VERSION.test(version || '')) throw new Error(`FASSUNG "${version}" is not a version like 20261221-180000.`);
  const target = path.join(out, person, version);
  if (!fs.existsSync(target)) throw new Error(`Version ${person}/${version} does not exist.`);
  fs.rmSync(target, { recursive: true });
  if (!fs.readdirSync(path.join(out, person)).length) fs.rmdirSync(path.join(out, person));
}

module.exports = { check, importBook, list, remove };

if (require.main === module) {
  const [cmd, ...args] = process.argv.slice(2);
  try {
    if (cmd === 'import') {
      const [person, dir, out] = args;
      console.log(`Version ${importBook(dir, person, out, new Date())} for ${person} imported.`);
    } else if (cmd === 'list') {
      console.log(JSON.stringify(list(args[0]), null, 2));
    } else if (cmd === 'remove') {
      const [person, version, out] = args;
      remove(out, person, version);
      console.log(`Version ${person}/${version} removed.`);
    } else {
      throw new Error('Usage: buch.js import PERSON DIR OUT | list OUT | remove PERSON FASSUNG OUT');
    }
  } catch (e) {
    console.error(`ERROR: ${e.message}`);
    process.exit(1);
  }
}
