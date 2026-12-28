# webtrees-theme-stammbuch

The family's webtrees 2.2.x server (dev and production) with the Stammbuch theme and its own
pages. Details live in `docs/`:

- `docs/architecture.md`: how the modules work (theme, Stammbaum, Statistik, Personen,
  Gedenktage, Aufgaben, menu).
- `docs/operations.md`: how any instance is run (start, backups, data import, a fresh instance
  with `make configure`, every setting and where it lives, accounts, the formats the research tools
  write), and the open points of the app.
- `INSTANCE.md` (repository root, **not in git**): what concerns this one server: that this
  checkout is the family's real server, its port and container, what was set here and when, its
  accounts, its open points. An agent reads it first when it exists. A new clone starts from
  `INSTANCE.example.md`.

```
webtrees-theme-stammbuch/              ← this repo
  docker-compose.yml            ← webtrees on 127.0.0.1:8082 (WEBTREES_PORT in .env)
  Makefile                      ← up/down/tree-import/backup/test
  data/                         ← git-ignored: SQLite DB, media, config.ini.php
  docs/                         ← architecture and operations
  INSTANCE.md                   ← this one server (git-ignored); INSTANCE.example.md is its form
  modules/
    stammbuch/                  ← the theme "Stammbuch", menu entry "Start"
    stammbaum/                  ← Stammbaum (Baum | Lupe | Zeit), GraphExtractor, graph.js, time.js
    zahlen/                     ← Familie in Zahlen, home page block, stats.js
    personen/                   ← Personen (search, filters, pictures)
    gedenktage/                 ← Gedenktage
    geschichten/                ← Geschichten: the family's stories (imported from research; index, story pages, on the tree)
    aufgaben/                   ← Aufgaben: research tasks for the family (GEDCOM _TODO, suggestions)
    dokumente/                  ← Dokumente: uploads from the family (OBJE with _UPL, suggestions)

../research/                   ← separate repo: builds GEDCOM and media, calls `make tree-import`
```

## Rules

- Real family data never goes into git or tests: fixtures are synthetic. `data/` and `backups/`
  are git-ignored.
- `make backup` before any change to the database; settings live there, not in git, so record each
  one in `docs/operations.md` (a setting every instance needs) or in `INSTANCE.md` (one made on this
  server only).
- Only one webtrees container may use `./data` (the image rewrites `base_url` on every start).
- Agents never choose, type or store passwords; the user sets them.
- The site requires login; every page reads data through `Stammbaum\GraphExtractor`, so webtrees'
  privacy rules apply in the browser data too.
- Test-driven: logic lives in DOM-free files (`graph.js`, `stats.js`, `tasks.js`) with `node:test`
  tests, PHP logic in plain classes with assert scripts (`tests/*Test.php`); `make test` runs both
  in throwaway containers (no host node or PHP). `make export-test` exports the made-up family from
  a throwaway instance and opens the folder in three browsers: run it after a change to the
  static export (`tools/export*`) or to the script of a page.
- PHP 8.1+, webtrees 2.2 module API, no new PHP dependencies. After PHP edits
  `docker exec webtrees-theme-stammbuch-webtrees-1 apache2ctl graceful` (opcache).
- Pages answer while you type or click: no form-and-submit. New pages get their own module with a
  top-level menu entry.
- Everything built from person data goes through text-only DOM helpers (`h()`), never innerHTML.
- Texts are English in the code (`I18N::translate('…')` in PHP, `t('…')` in scripts) and German in
  each module's `resources/lang/de.json`; `make test` checks both stay in step and no German is left
  in the code. Spanish is `es.json` beside it: a new or changed text gets its Spanish in the same
  change (the test fails otherwise). Translations are global in webtrees: `make i18n-check` must report no clashes with
  webtrees' own texts (pick a more specific English text when it does).
- Commits as `Tom Hanoldt <monotom@gmail.com>` (set in the repo's git config), with a
  `Co-Authored-By:` trailer naming the exact model. No real names, places or data in code, tests
  or docs: the repo may become public.

## Design

Modern, Material-inspired visual language (not Material Design Components): rounded cards,
subtle shadows, clean typography, generous whitespace. Colours as `--fb-*` custom properties on
`:root` with dark-mode overrides (`prefers-color-scheme`); module CSS reads only tokens the theme
defines (tested) and falls back to their values. One sans (Inter if available, system fonts) for
everything, headings included; page titles share `--fb-title-size` (700, letter-spacing -0.02em),
section headings 1.125rem/600. A text is one of six sizes, `--fb-text-xs` to `--fb-text-xl`
(12, 13, 14, 16, 18, 20 px: smallest labels, facts beside something, secondary text and controls,
what is read, section headings and prose, a heading inside prose), or `--fb-text-2xl` (24 px) for
a figure that stands for itself; no sizes in between (tested).

The parts every page is built from look the same everywhere:
- Button (it does something): a pill, `--fb-tap` high, filled in the primary; the quiet kind is
  outlined.
- Chip (it narrows or switches what is shown): a pill, 36 px (`--fb-tap` on touch), outlined,
  pressed = primary text on the soft primary. Groups of chips keep apart by room, not by rules.
- Tabs (the views of one page): pills in one outlined pill, beside the page title; on a phone
  they move sideways inside it.
- Field: `--fb-radius-sm`, `--fb-tap` high (`--fb-field-lg` for the one field a page is about),
  focus = primary border with a soft ring. A list that opens under a field is a card.
- Card: `--fb-radius`, outlined, on the surface colour. Mobile-first, tap targets >= 44px. Charts follow the dataviz
rules: one series in the primary, colour pairs checked for colour-vision deficiencies.
