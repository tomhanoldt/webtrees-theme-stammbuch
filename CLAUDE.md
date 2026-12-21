# webtrees-theme-m

Custom theme module for webtrees 2.2.x — the Familienbuch.

## Architecture

```
webtrees-theme-m/              ← this repo: the only webtrees server of the family tree
  docker-compose.yml            ← webtrees on port 8082 (WEBTREES_PORT in .env)
  Makefile                      ← up/down/tree-import/backup/test
  data/                         ← git-ignored: SQLite DB, media, config.ini.php
  modules/
    myTheme/                    ← the Familienbuch theme
    stammbaum/                  ← the Stammbaum chart (Baum | Lupe)
    zahlen/                     ← Familie in Zahlen (statistics)

../research/                   ← the research repo (separate): builds GEDCOM and media
  stammbaum/familie.ged        ← the GEDCOM
```

The research repo does not run webtrees. Its `make import` builds the import GEDCOM and the media
and loads them here with `make -C <this repo> tree-import GED=<file> MEDIA=<dir>`, which copies them
into `./data` and runs webtrees' `tree-import` in the running container. The image rewrites
`config.ini.php` (`base_url`) on every start, so no second webtrees container may use `./data`.

## Rules

- PHP 8.1+, webtrees 2.2 Module API.
- Responsive, mobile-first. CSS custom properties, no preprocessor unless needed.
- Dark mode via `prefers-color-scheme`.
- Touch-friendly: tap targets >= 44px.
- No new PHP dependencies beyond what webtrees ships.
- Test: `make up`, activate theme in webtrees admin, navigate the tree.
- Every commit: `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.

## Design Language

Modern Material-inspired: rounded cards with subtle shadows, clean typography,
generous whitespace. NOT Material Design Components — just the visual language.
Colors as CSS custom properties on `:root`, dark mode overrides.

Font stack: system fonts (Inter if available), monospace for data/code.

## Stammbaum (`modules/stammbaum/`)

One chart with two views of the same map, switched on the page (Baum | Lupe, `?ansicht=baum|lupe`
in the address; without it the view used last opens). It replaces webtrees' pedigree chart
(`pedigree_chart` is disabled in the local data copy). 'Baum': cards on a flat plane
(`flatView`/`zoomAt` in graph.js), zoom with buttons, pinch or ctrl+wheel around the pointer, details
grow with the zoom, people not connected to the anchor are left out. 'Lupe': the fisheye map.
`lupe.js` holds both; layout, physics and camera are shared, so switching keeps the same people in view.

- `GraphExtractor.php` reads the tree through the webtrees API (privacy applies) and hands
  raw people/families/events/media to the browser. No graph maths in PHP.
- `resources/js/graph.js` holds all maths (confidence, generations, layout, filter) without
  DOM; `make test` runs its tests (`node:test` in a throwaway container). Fixtures are
  synthetic: never commit real family data.
- The map layout (`layout()` in graph.js) is built around a root person in three steps:
  1. a fixed frame: root with partners and descendants, siblings, parents and grandparents
     (each child between its parents, paternal siblings above, maternal below), packed by contours;
  2. everyone else fitted in as whole families in the nearest free space;
  3. sweeps that pull those people towards their relatives inside their gaps, weighted by closeness
     to the root (near links count most), keeping only improvements.
  Siblings and further partners grow outwards (father's side up, mother's side down); the inner
  grandparent's siblings go beyond the outer one when that scores better (both variants are tried).
- The layout is only the rest position, computed once per anchor. `physicsStep()` moves the map:
  damped particles in their generation's column, springs to the rest position and along links,
  the person under the lens pulls relatives in (strength 1/(1+steps)^2, up to 3 steps) and holds
  still, no overlaps within a column (people swapping rest order may pass). Panning only changes
  who pulls, so nothing jumps. The anchor (lineage, confidence, rest layout) changes on double
  click; the centre button returns to it.
- The siblings switch (remembered in localStorage) shows only the direct line: `directLine()` keeps
  the anchor, ancestors, descendants and the partners of anchor and descendants (no siblings, in-laws
  or step-parents); `restrict()` cuts the model down to them, which then goes through the same
  analysis, layout and physics. Picking someone hidden (list, person column, the anchor search above
  the list) makes them the anchor.
- `resources/js/lupe.js` is the UI; everything from person data goes through `h()` (text only).
- Route: `/tree/{tree}/stammbaum/{xref}`; the xref is the anchor.
- The lens radius follows the stage size; `spread` (zoom buttons, pinch / ctrl+wheel) sets how much
  of the world fits under it. Person column and list can be hidden (remembered in localStorage),
  and the whole chart can go full screen.
- `myTheme` stacks all individual-page tabs (`views/individual-page-tabs.phtml`); the override
  only registers while myTheme is the active theme (webtrees boots only the active theme).

## Familie in Zahlen (`modules/zahlen/`)

Replaces webtrees' statistics chart (`statistics_chart` disabled in the local data copy) with one
page to read: headline, tiles, births per decade, ages at death, men and women, names, jobs, birth
places. It reads the same privacy-filtered data as the Stammbaum (`Stammbaum\GraphExtractor`), so
the Stammbaum module must be installed and enabled; links go to the Stammbaum.
`resources/js/stats.js` computes the figures without DOM (tested by `make test`), `zahlen.js` draws
them as plain SVG and HTML. Chart colours: one series in the theme's primary; men and women in a
blue/magenta pair checked for colour-vision deficiencies. Lists sit under `.fz` so webtrees'
`[dir] ol` padding does not win.

## Charts

Enabled locally: Stammbaum, Familie in Zahlen, Beziehungen, Vorfahrenkarte (needs place
coordinates). All other stock charts are disabled; on the real server the same is done in
Verwaltung → Module → Diagramme.
