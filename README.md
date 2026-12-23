# Stammbuch

A modern theme and a set of pages for [webtrees](https://webtrees.net) 2.2, made for a family
that reads its family tree together rather than researches it: one slim menu, pages that answer
while you type or click, and a family tree you can zoom like a map.

*Stammbuch* is the old German word for a family book.

![The home page: a greeting that asks who you are looking for, the family in four numbers, what is new in your own tree, the coming anniversaries, births per decade and two tasks you could take on](docs/screenshots/home.jpg)

*All pictures show a made-up family (`docs/screenshots/`).*

## The family tree

![The family tree: the lens glides over the family while the map rearranges itself, then the tree view: select someone, let the brothers and sisters join the direct line, and show the rest of the family faintly around it](docs/screenshots/stammbaum.gif)

| Tree | Lens |
|---|---|
| ![Tree view: cards on a plane with a time ruler, the way from the selected person to you drawn on the map](docs/screenshots/tree.jpg) | ![Lens view: the family under a fisheye lens](docs/screenshots/lens.jpg) |

The page starts with your direct line alone. One switch lets the brothers and sisters of each
ancestor join, another keeps the rest of the family on the map, faint. Click someone to see how
they are related to you; the tree fills the window and can be saved as a picture.

## The other pages

| People | Tasks |
|---|---|
| ![People: everyone as cards, search and filter chips, tabs for pictures, news, anniversaries and statistics](docs/screenshots/people.jpg) | ![Tasks: research tasks the family can take on, with the reason each one is suggested to you](docs/screenshots/tasks.jpg) |

## What you get

The menu has five entries; everything else is a tab of one of them.

| Module | Where | What it does |
|---|---|---|
| `stammbuch` | Start | The theme: one bar that stays at the top with the menu in the middle, calm cards, one sans-serif, dark mode, a person page with everything on one screen, one Account menu, an icon of its own. |
| `stammbaum` | Family tree | The family as cards on a plane you zoom and pan (*Tree*) or under a fisheye lens (*Lens*), with a time ruler. It also reads the tree for all other pages. |
| `personen` | People | Everyone on one page: search while typing, filter with chips. Tabs: pictures, what is new (what the last imports changed, your own tree first), anniversaries, statistics. The header search lands here and suggests people while you type. |
| `gedenktage` | People → Anniversaries | Birthdays, wedding days and days of death for the coming weeks or year. |
| `zahlen` | People → Statistics, home page | Statistics to read, not to configure: births per decade, ages, names, occupations, places, proofs. Its block is the home page. |
| `aufgaben` | Tasks | Research tasks the family can do (a letter to an archive, a photo, a question to a relative), written out, suggested to the members whose lines they belong to; take one over, report back. |
| `dokumente` | Tasks → Documents | Members upload certificates and photos, several at once, front and back together; each upload is a suggestion with a state the member can follow. |
| `geschichten` | Stories | The family's stories, each one scene or question, written elsewhere and imported here: tiles you narrow by line, place, years, person, kind and how we know, a time line, and a page per story that reads like a book chapter. A story can be shown on the family tree (its people stand out, its years are marked), and each person, family and place lists its stories. |

The pages read the tree through webtrees' API, so webtrees' privacy rules apply. What members
change is a suggestion ("being checked") until an administrator accepts it.

The code speaks English; German ships as a translation, and kinship names ("great-aunt",
"cousin, once removed") follow rules per language.

## Requirements

- webtrees 2.2.x (developed against 2.2.6), PHP 8.1+
- The modules depend on `stammbaum` (it reads the data for all pages); `gedenktage` also needs
  `zahlen`. The theme works on its own. A page that is a tab of another shows as a page of its
  own when that other module is missing.
- Tasks need webtrees' GEDCOM-L tags switched on (`make gedcom-l`).

## Install

1. Copy the folders from `modules/` into your webtrees `modules_v4/` folder.
2. In *Control panel → Modules* make sure they are enabled, choose *Stammbuch* as the theme, and
   arrange the menus as you like (this project disables webtrees' own chart, list, calendar,
   report and search menus in favour of its pages).
3. Put the *Statistik* block on the tree's home page; it shows the news and the tasks itself.

The person search, the family tree's anchor and the home page start from the person linked to the
signed-in account (*My individual record*), so link each account to its person.

## Develop

Everything runs in Docker; no PHP or Node on the host.

```sh
cp .env.example .env   # set a real WT_PASS before the first start
make up                # webtrees on http://localhost:8082 with the modules mounted
make configure         # a fresh instance: the tree and every setting the pages need (CHECK=1 only reports)
make test              # JavaScript (node:test) and PHP tests in throwaway containers
make i18n-check        # module texts must not clash with webtrees' own translations
make help              # everything else: import, backup, stories, place data
```

Logic lives in DOM-free scripts with tests (`graph.js`: layout, physics, kinship; `stats.js`:
figures; `tasks.js`, `updates.js`, `stories.js`); the pages only draw. `docs/architecture.md`
explains how the modules work, `docs/operations.md` how an instance is run and which formats it
takes in (tasks, uploads, stories, what an import changed). Notes about one particular server go in
`INSTANCE.md`, which is not in git; `INSTANCE.example.md` is its form.

The pictures above come from a test instance with made-up data: `docs/screenshots/demo-family.js`
makes the family, `demo-gedcom.js` turns it into a GEDCOM, `modules/geschichten/tests/demo-geschichten/` are the
stories, `demo-tour.js` plays the tour of the GIF.

## Translating

Add `resources/lang/<language>.json` (English source text => translation) to each module, and,
for kinship names, rules for the language in `modules/stammbaum/resources/lang/kinship.js`. Run
`make test` and `make i18n-check`.

## License

GPL-3.0, like webtrees. See [LICENSE](LICENSE).
