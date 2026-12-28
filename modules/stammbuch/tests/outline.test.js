'use strict';
// The outline map of a static export: what a map shows where its tiles do not arrive. Without a
// DOM and without Leaflet: what builds a map, what draws under it and what loads the data are
// handed in. That it is drawn is tried in a browser (tools/export/browser.test.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const O = require('../resources/js/outline.js');

test('nameIn: a country in the language of the page, in English where the page speaks another', () => {
  const names = { de: 'Österreich', en: 'Austria', es: 'Austria' };
  assert.equal(O.nameIn(names, 'de'), 'Österreich');
  assert.equal(O.nameIn(names, 'de-DE'), 'Österreich');
  assert.equal(O.nameIn({ de: 'Spanien', en: 'Spain', es: 'España' }, 'es'), 'España');
  assert.equal(O.nameIn(names, 'fr'), 'Austria');
  assert.equal(O.nameIn(names, ''), 'Austria');
});

test('keep: of names that would lie on one another the earlier one stays', () => {
  const box = (left, top, width = 60, height = 14) => ({ left, top, right: left + width, bottom: top + height });
  assert.deepEqual(O.keep([]), []);
  assert.deepEqual(O.keep([box(0, 0), box(100, 0), box(0, 40)]), [true, true, true], 'apart: all of them');
  assert.deepEqual(O.keep([box(0, 0), box(30, 5), box(100, 0)]), [true, false, true]);
  // the third lies on the second only, and the second is not shown: it stays
  assert.deepEqual(O.keep([box(0, 0), box(50, 5), box(105, 8)]), [true, false, true]);
  // side by side with a little room between them is not on one another; touching is
  assert.deepEqual(O.keep([box(0, 0), box(64, 0)], 4), [true, true]);
  assert.deepEqual(O.keep([box(0, 0), box(62, 0)], 4), [true, false]);
  // a name that is not drawn (no size) takes no room and is not shown
  assert.deepEqual(O.keep([box(0, 0, 0, 0), box(0, 0)]), [false, true]);
});

test('boxAt: where a name stands on the map, from the map\'s own arithmetic and not from where the screen has it right now', () => {
  // the pin's point on the map, and name and pin as the screen has them: mid-way through a move, far from where they belong
  const pin = { left: 500, top: 300 };
  const name = { left: 514, top: 292, right: 574, bottom: 308 };
  assert.deepEqual(O.boxAt({ left: 100, top: 50 }, { x: 40, y: 60 }, pin, name), { left: 154, top: 102, right: 214, bottom: 118 }, 'the name keeps its place beside the pin, the pin is where the map says');
  // a name that is not drawn has no size, wherever it is
  const none = O.boxAt({ left: 100, top: 50 }, { x: 40, y: 60 }, pin, { left: 0, top: 0, right: 0, bottom: 0 });
  assert.equal(none.right - none.left, 0);
});

test('countryAt: the country a point lies in, for a map so close that the country\'s own name is out of sight', () => {
  const square = (x, y, size) => [[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]];
  const land = { features: [
    { properties: { en: 'Ring' }, geometry: { type: 'Polygon', coordinates: [square(0, 0, 10), square(4, 4, 2)] } },
    { properties: { en: 'Islands' }, geometry: { type: 'MultiPolygon', coordinates: [[square(20, 0, 2)], [square(30, 0, 2)]] } },
  ] };
  assert.equal(O.countryAt(land, 1, 1).properties.en, 'Ring');
  assert.equal(O.countryAt(land, 5, 5), null, 'in its hole: not in it');
  assert.equal(O.countryAt(land, 31, 1).properties.en, 'Islands', 'on its second part');
  assert.equal(O.countryAt(land, 25, 1), null, 'between the parts: the sea');
  assert.equal(O.countryAt(land, -5, 50), null);
  // on the real data
  const world = JSON.parse(fs.readFileSync(path.join(__dirname, '../resources/map/outline.json'), 'utf8'));
  assert.equal(O.countryAt(world.land, 11.98, 51.71).properties.de, 'Deutschland');
  assert.equal(O.countryAt(world.land, -3.7, 40.4).properties.es, 'España');
  assert.equal(O.countryAt(world.land, -30, 40), null, 'the Atlantic');
});

test('wrap: every map that is built gets the outline under it, and is handed on as it was built', () => {
  const calls = [], under = [];
  const build = function (...args) { calls.push([this, args]); return { map: args[0] }; };
  const host = { build: O.wrap(build, map => under.push(map)) };
  const made = host.build('el', { setup: 1 }, 'reset');
  assert.deepEqual(made, { map: 'el' });
  assert.deepEqual(calls, [[host, ['el', { setup: 1 }, 'reset']]], 'called as before: same host, same arguments');
  assert.deepEqual(under, [made]);
});

test('wrap: an outline that cannot be drawn leaves the map as it is', () => {
  const said = [];
  const build = O.wrap(() => 'the map', () => { throw new Error('no pane'); }, error => said.push(error.message));
  assert.equal(build(), 'the map');
  assert.deepEqual(said, ['no pane']);
});

test('once: the data is asked for when the first map needs it, and once for all of them', async () => {
  let asked = 0;
  const data = O.once(async () => { asked++; return { land: 1 }; });
  assert.equal(asked, 0, 'a page without a map does not load it');
  assert.deepEqual(await data(), { land: 1 });
  assert.deepEqual(await data(), { land: 1 });
  assert.equal(asked, 1);
});

test('the data: borders and coasts of every country with its name in the languages of the app, and the large rivers', () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../resources/map/outline.json'), 'utf8'));
  assert.match(data.source, /Natural Earth 1:110m.*Public domain/);
  assert.equal(data.land.type, 'FeatureCollection');
  assert.ok(data.land.features.length > 170);
  const inWorld = ([lon, lat]) => typeof lon === 'number' && typeof lat === 'number' && Math.abs(lon) <= 180 && Math.abs(lat) <= 90;
  for (const f of data.land.features) {
    assert.ok(['Polygon', 'MultiPolygon'].includes(f.geometry.type));
    assert.deepEqual(Object.keys(f.properties).sort(), ['at', 'de', 'en', 'es']);
    for (const lang of ['de', 'en', 'es']) assert.ok(f.properties[lang].length > 1 && !/[<>]/.test(f.properties[lang]), `${f.properties.en}: a name in ${lang}`);
    assert.ok(inWorld(f.properties.at), `${f.properties.en}: where its name stands`);
    const rings = f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates.flat();
    assert.ok(rings.every(ring => ring.length >= 4 && ring.every(inWorld)), `${f.properties.en}: its shape`);
  }
  const spain = data.land.features.find(f => f.properties.en === 'Spain');
  assert.deepEqual([spain.properties.de, spain.properties.es], ['Spanien', 'España']);
  assert.ok(data.rivers.features.length >= 10);
  for (const f of data.rivers.features) {
    assert.ok(['LineString', 'MultiLineString'].includes(f.geometry.type));
    const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
    assert.ok(lines.every(line => line.length >= 2 && line.every(inWorld)));
  }
  // small enough to lie in every export
  assert.ok(fs.statSync(path.join(__dirname, '../resources/map/outline.json')).size < 256 * 1024);
});
