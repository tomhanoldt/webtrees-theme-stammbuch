/*
 * The outline map of a static export (docs/specs/static-export.md, "offline-map"). A map's
 * pictures of the land (its tiles) come from the internet; a reader who opens the folder without
 * a connection would see pins on an empty field. So every map of an export gets a plain map
 * under its tiles: the borders and coasts of the countries, the large rivers, the countries'
 * names, and the name of each place that has a pin. With a connection the tiles lie on top and
 * the map is what it is on the site; without one, what lies under them is what is seen. Nothing
 * asks whether there is a connection.
 *
 * The export puts this script right after webtrees' own (tools/export.php) and says where the
 * data lies (data-outline): Natural Earth 1:110m, public domain (resources/map/outline.json).
 * Every map of the app is built by webtrees' buildLeafletJsMap(); that is the one place this
 * hooks in. What decides is DOM-free and tested (tests/outline.test.js); that it is drawn is
 * tried in a browser (tools/export/browser.test.js).
 */
(function (root, factory) {
  const made = factory();
  if (typeof module === 'object' && module.exports) { module.exports = made; return; }
  const doc = root.document;
  const where = doc.currentScript?.dataset.outline;
  if (!where || !root.webtrees?.buildLeafletJsMap || !root.StammbuchData) return;
  const data = made.once(() => root.StammbuchData.load(where));
  const lang = doc.documentElement.lang;
  // (text only: a name comes from data)
  const label = (kind, text) => {
    const el = doc.createElement('span');
    el.className = `fb-outline-name fb-outline-${kind}`;
    el.setAttribute('aria-hidden', 'true');
    el.textContent = text;
    return el;
  };
  root.webtrees.buildLeafletJsMap = made.wrap(root.webtrees.buildLeafletJsMap, map => made.draw(map, { L: root.L, data, lang, label }), error => root.console.warn(error));
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The outline's two layers, both under a map's tiles (Leaflet puts those at 200): the land and
  // the rivers, and over them the names (in one layer the land, drawn later, would cover them).
  const PANE = 'fb-outline', NAMES = 'fb-outline-names';
  // room between two names, in pixels
  const GAP = 4;

  /** A country's name in the language of the page (`lang`: "de", "de-DE"), in English where the page speaks another. */
  const nameIn = (names, lang) => names[String(lang || '').slice(0, 2).toLowerCase()] || names.en;

  /**
   * Which names are shown: of names that would lie on one another (closer than `gap`) the
   * earlier one stays. `boxes`: where each would stand ({left, top, right, bottom}), the most
   * important first. A name without a size is not drawn and takes no room.
   */
  function keep(boxes, gap = 0) {
    const shown = [];
    return boxes.map(b => {
      if (b.right <= b.left || b.bottom <= b.top) return false;
      const free = shown.every(s => b.left >= s.right + gap || b.right + gap <= s.left || b.top >= s.bottom + gap || b.bottom + gap <= s.top);
      if (free) shown.push(b);
      return free;
    });
  }

  // whether a point lies within a ring (a closed line of [lon, lat]): the rays that cross it
  const within = (ring, x, y) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  // (a polygon: its outer ring first, then its holes)
  const inPolygon = (rings, x, y) => within(rings[0], x, y) && !rings.slice(1).some(hole => within(hole, x, y));

  /** The country a point lies in (`land`: the countries of the data), or null: the sea, or a land too small for the data. */
  function countryAt(land, lon, lat) {
    return land.features.find(f => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).some(p => inPolygon(p, lon, lat))) || null;
  }

  /**
   * Where a name stands in the window: its pin where the map's own arithmetic has it (`point`,
   * from the map's corner `origin`), the name beside it as it is drawn (`pin` and `name`: the
   * two as the screen has them now). Not simply where the screen has the name: a map moves its
   * pins there over a moment (webtrees' map of a person's places glides them), and a name
   * measured on the way would be judged by a place it is only passing.
   */
  function boxAt(origin, point, pin, name) {
    const left = origin.left + point.x + (name.left - pin.left), top = origin.top + point.y + (name.top - pin.top);
    return { left, top, right: left + (name.right - name.left), bottom: top + (name.bottom - name.top) };
  }

  /**
   * What builds a map, with the outline put under every map it builds. A map whose outline
   * cannot be drawn is handed on as it was built (`failed(error)` hears of it).
   */
  function wrap(build, under, failed = () => {}) {
    return function (...args) {
      const map = build.apply(this, args);
      try { under(map); } catch (error) { failed(error); }
      return map;
    };
  }

  /** What loads the data, asked once: by the first map that needs it. */
  function once(load) {
    let asked = null;
    return () => (asked ??= load());
  }

  /**
   * The outline under one Leaflet map: a pane below the tiles with the land, the rivers and the
   * names. `data()`: a promise of resources/map/outline.json; `label(kind, text)`: the element
   * of a name ('place', 'country', or 'here': the country the map is in).
   */
  function draw(map, { L, data, lang, label }) {
    for (const [pane, level] of [[PANE, '140'], [NAMES, '150']]) {
      const el = map.createPane(pane);
      el.style.zIndex = level;
      el.style.pointerEvents = 'none';
    }
    map.getContainer().classList.add('fb-outlined');
    let gone = false;
    map.on('unload', () => { gone = true; });

    // the names, the most important first: the places with a pin, then the countries. Where the
    // country the map is in does not show its own name (the map is so close that it is out of
    // sight, or a place's name lies on it), the map's corner says it (`here`).
    const places = [], countries = [];
    let world = null, here = null;
    const name = (kind, at, text, country = null) => ({
      el: null,
      country,
      marker: L.marker(at, { pane: NAMES, interactive: false, keyboard: false, outline: true, icon: L.divIcon({ className: 'fb-outline-at', iconSize: [0, 0], html: label(kind, text) }) }).addTo(map),
    });
    const NOWHERE = { left: 0, top: 0, right: 0, bottom: 0 };
    // shows of `names` those that have room; says which
    const show = names => {
      for (const n of names) {
        n.el ??= n.marker.getElement()?.firstElementChild;
        if (n.el) n.el.hidden = false;
      }
      const frame = map.getContainer(), within = frame.getBoundingClientRect();
      const origin = { left: within.left + frame.clientLeft, top: within.top + frame.clientTop };
      const boxes = names.map(n => {
        if (!n.el) return NOWHERE;
        const b = boxAt(origin, map.latLngToContainerPoint(n.marker.getLatLng()), n.marker.getElement().getBoundingClientRect(), n.el.getBoundingClientRect());
        // (a name outside the map is not seen: it takes no room)
        return b.right < within.left || b.left > within.right || b.bottom < within.top || b.top > within.bottom ? NOWHERE : b;
      });
      const shown = keep(boxes, GAP);
      shown.forEach((yes, i) => { if (names[i].el) names[i].el.hidden = !yes; });
      return names.filter((n, i) => shown[i]);
    };
    let waiting = 0;
    const arrange = () => {
      waiting = 0;
      if (gone) return;
      if (here?.el) here.el.hidden = true;
      const centre = map.getCenter();
      const home = world && countryAt(world.land, centre.lng, centre.lat);
      if (!home || show([...places, ...countries]).some(n => n.country === home)) return;
      // in the lower left corner, above the map's credits: the upper corners hold its buttons
      const credits = map.attributionControl?.getContainer()?.offsetHeight || 0;
      const corner = map.containerPointToLatLng([12, map.getSize().y - credits - 8]);
      here ??= name('here', corner, '');
      here.marker.setLatLng(corner);
      here.el ??= here.marker.getElement()?.firstElementChild;
      if (here.el) here.el.textContent = nameIn(home.properties, lang);
      show([...places, here, ...countries]);
    };
    // (many pins are added in one go: arrange once they are all there)
    const soon = () => { waiting ||= setTimeout(arrange, 0); };
    // a pin's name comes and goes with the pin (webtrees' own map of a person's places gathers
    // pins that lie close into one and lets them go again: the same pin is added many times)
    const named = new Map();
    map.on('layeradd', e => {
      const pin = e.layer;
      if (!(pin instanceof L.Marker) || pin.options.outline || !pin.options.title || named.has(pin)) return;
      named.set(pin, name('place', pin.getLatLng(), pin.options.title));
      places.push(named.get(pin));
      soon();
    });
    map.on('layerremove', e => {
      const left = named.get(e.layer);
      if (!left) return;
      named.delete(e.layer);
      places.splice(places.indexOf(left), 1);
      left.marker.remove();
      soon();
    });
    map.on('zoomend moveend resize', soon);

    data().then(loaded => {
      if (gone) return;
      world = loaded;
      const renderer = L.svg({ pane: PANE });
      L.geoJSON(world.land, { pane: PANE, renderer, interactive: false, className: 'fb-outline-land' }).addTo(map);
      L.geoJSON(world.rivers, { pane: PANE, renderer, interactive: false, className: 'fb-outline-river' }).addTo(map);
      for (const country of world.land.features) {
        const [lon, lat] = country.properties.at;
        countries.push(name('country', [lat, lon], nameIn(country.properties, lang), country));
      }
      soon();
    }).catch(() => { /* without the data the map is as it was: pins on an empty field */ });
  }

  return { nameIn, keep, boxAt, countryAt, wrap, once, draw };
});
