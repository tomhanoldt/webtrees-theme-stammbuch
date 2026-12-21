# Stammbuch

A modern theme and a set of pages for [webtrees](https://webtrees.net) 2.2, made for a family
that reads its family tree together rather than researches it: one slim menu, pages that answer
while you type or click, and a family tree you can zoom like a map.

*Stammbuch* is the old German word for a family book.

![The family tree: the lens glides over the family while the map rearranges itself, then the tree view: select someone, hide the side branches, show the rest of the family faintly around the direct line](docs/screenshots/stammbaum.gif)

| Tree | Lens |
|---|---|
| ![Tree view](docs/screenshots/tree.jpg) | ![Lens view](docs/screenshots/lens.jpg) |

*The screenshots show a made-up family (`docs/screenshots/demo-family.js`).*

## What you get

| Module | Menu | What it does |
|---|---|---|
| `stammbuch` | Start | The theme: calm cards, one sans-serif, dark mode, a person page with everything on one screen. |
| `stammbaum` | Family tree | The whole family as cards on a plane you zoom and pan (*Tree*) or under a fisheye lens (*Lens*). Click someone to see how they are related to you, with the way drawn on the map; hide the side branches with one switch. |
| `personen` | People | Everyone on one page: search while typing, filter with chips, and the pictures as a gallery. The header search lands here. |
| `gedenktage` | Anniversaries | Birthdays, wedding days and days of death for the coming weeks or year. |
| `zahlen` | Family in numbers | Statistics to read, not to configure: births per decade, ages, names, occupations, places. Also a block for the home page. |
| `buch` | Family book | A personal book per family member, generated elsewhere and imported here; each member reads their own. |

The pages read the tree through webtrees' API, so webtrees' privacy rules apply. Pending edits
from members are shown as "being checked" until an administrator accepts them.

The code speaks English; German ships as a translation, and kinship names ("great-aunt",
"cousin, once removed") follow rules per language.

## Requirements

- webtrees 2.2.x (developed against 2.2.6), PHP 8.1+
- The modules depend on `stammbaum` (it reads the data for all pages); `gedenktage` also needs
  `zahlen`. The theme works on its own.

## Install

1. Copy the folders from `modules/` into your webtrees `modules_v4/` folder.
2. In *Control panel → Modules* make sure they are enabled, choose *Stammbuch* as the theme, and
   arrange the menus as you like (this project disables webtrees' own chart, list, calendar,
   report and search menus in favour of its pages).
3. Optional: put the *Family in numbers* block on the home page.

The person search, the family tree's anchor and the home page start from the person linked to the
signed-in account (*My individual record*), so link each account to its person.

## Develop

Everything runs in Docker; no PHP or Node on the host.

```sh
cp .env.example .env   # set a real WT_PASS before the first start
make up                # webtrees on http://localhost:8082 with the modules mounted
make test              # the JavaScript tests (node:test in a throwaway container)
make i18n-check        # module texts must not clash with webtrees' own translations
make help              # everything else: import, backup, family books, place data
```

Logic lives in DOM-free scripts with tests (`graph.js`: layout, physics, kinship; `stats.js`:
figures); the pages only draw. `docs/architecture.md` explains how the modules work,
`docs/operations.md` how this instance is run.

## Translating

Add `resources/lang/<language>.json` (English source text => translation) to each module, and,
for kinship names, rules for the language in `modules/stammbaum/resources/lang/kinship.js`. Run
`make test` and `make i18n-check`.

## License

GPL-3.0, like webtrees. See [LICENSE](LICENSE).
