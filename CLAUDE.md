# webtrees-theme-m

Custom theme module for webtrees 2.2.x — the Familienbuch.

## Architecture

```
webtrees-theme-m/              ← this repo
  docker-compose.yml            ← dev server on port 8081
  Makefile                      ← up/down/import/watch
  modules/
    myTheme/                    ← the webtrees module
      module.php                ← PHP entry point (ModuleThemeInterface)
      resources/
        css/theme.css           ← all styles
        views/                  ← Blade template overrides (if needed)

../research/                   ← the research repo (separate)
  server/data/                 ← shared: SQLite DB, media, config
  stammbaum/familie.ged        ← the GEDCOM
```

The dev server mounts `../research/server/data` as the data volume.
The research Makefile handles GEDCOM import and media sync (`make import`).
This repo handles the theme code only.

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

## Stammbaum-Lupe (`modules/stammbaum-lupe/`)

Chart module that replaces the stock tree charts: lens map, person panel (everything on
record at once), name list with filters, "von hier aus erkunden" anchor, hover popover.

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
- `resources/js/lupe.js` is the UI; everything from person data goes through `h()` (text only).
- Route: `/tree/{tree}/stammbaum-lupe/{xref}`; the xref is the anchor.
- The lens radius follows the stage size; `spread` (zoom buttons, pinch / ctrl+wheel) sets how much
  of the world fits under it. Person column and list can be hidden (remembered in localStorage),
  and the whole chart can go full screen.
- `myTheme` stacks all individual-page tabs (`views/individual-page-tabs.phtml`); the override
  only registers while myTheme is the active theme (webtrees boots only the active theme).
- `myTheme` replaces the pedigree page and chart with an interactive tree
  (`views/pedigree-page.phtml`, `pedigree-chart.phtml`, `pedigree-box.phtml`):
  `resources/js/pedigree-explorer.js` fetches the chart fragment from webtrees' own pedigree route
  (`?ajax=1`) instead of reloading, keeps the address bar in step (`?siblings=1` for the siblings
  switch), shows a facts popover, pans by dragging, zooms (buttons, pinch, fit) and goes full screen; `resources/js/pedigree-layout.js` arranges ancestors and their
  siblings (contour packing, child centred between parents, SVG lines). Both are tested by `make test`.
