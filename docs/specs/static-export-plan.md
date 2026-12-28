# Plan: Static export — V1

How `docs/specs/static-export.md` is built. Tasks are in the order of their dependencies; each ends
with tests that pass and a commit. After task 6 there is an export one can open; every later task
adds to it. A review by a fresh reader (28 December 2026) changed the plan: tasks 2 and 3 grew,
"addresses" came before the pages, the person pages became three tasks, and two tasks were
missing (the framework's command, the hand check in a browser).

## How it works, in one page

**Reading the pages.** `tools/export.php` runs inside the webtrees container, as `tools/tree-import.php`
does. It boots webtrees and hands each page to webtrees' own dispatcher (`Dispatcher::dispatch()`)
with the middleware a page needs and without the ones that write: no session handler, no
housekeeping, no version check. So a page of the export is made by the same handler and the same
view as on the site. What a page writes while it is made (webtrees counts visits) is rolled back
(`tools/export/Instance.php`).

**The made-up member.** The request carries a `User` that is in no table
(`tools/export/Member.php`): the id of the signed-in user is set where webtrees looks for it, the
user and the one tree they may open are put into webtrees' cache, and the tree's cache of user
settings is filled with a member's role and X as their person. `Auth::user()`, the route
middleware and the privacy rules then all see a member. Nothing is written. This relies on how
webtrees works inside, so the export runs only with a version it was tried with.

**Who is in.** `tools/export/Scope.php` works out, from who belongs to which family, everyone X can
reach, and so who is left out. `Stammbaum\Export` holds who is left out; the modules ask it.
`GraphExtractor` drops those rows before it makes anything of them, and for webtrees itself the
places it gets records from do not find them (`tools/export/Limit.php`). On the site none of this
is set.

**No server.** The instance is asked under an address no real page has, always with paths. Each
rendered page goes through `tools/export/Addresses.php`: every address in its HTML and in its
embedded data becomes a path in the folder, or is removed; one it does not know is an error. All
pages lie in one folder (`seiten/`), so a path means the same wherever it stands. What a page
fetches today is written as a file that hands its content to the page (`daten/…js`), and the
scripts ask one place for it (`modules/stammbuch/resources/js/data.js`), which fetches on the site
and loads the file in an export. A page learns from its data that it is an export: then nothing
that writes is drawn.

**Risks, and what is done about each**

| Risk | What is done |
|---|---|
| webtrees cannot be dispatched in-process without its session middleware | Proven in task 2: it can. |
| Making a page writes to the database | Every page is rolled back; `export-test` compares the whole database before and after. |
| A page opened from a folder may not change its address | The tree is one file; person and view are in the query. Changing the address is tried and, where a browser refuses, left out. Checked in a browser in task 7. |
| An address is missed and points at the instance | The instance's address in an export is one word that is searched for in every file; `Addresses` fails on an address it does not know. |
| Someone outside the export leaks through a path that does not read through `GraphExtractor` | The limit sits where webtrees gets records from. `export-test` ties strangers to the family in every way that is not a family link and searches every file for their ids and names; the export searches every file it writes for the ids of who is outside, also on the family's own data. |
| A new version of webtrees works differently inside | The export names the versions it was tried with and refuses others until `export-test` passed with them. |

## Tasks

- [x] **1. A throwaway instance for the export's tests** (`make export-test`)
  - One command copies the app to a temporary folder outside the repository, starts it as its own
    compose project on its own port, loads the made-up family of `docs/screenshots/` with people
    nothing connects to it and the demo stories, runs what it is given, and takes everything down
    again, also when a step fails. It never touches `./data`.
  - Files: `Makefile`, `tools/export/test-instance.sh`, `docs/screenshots/demo-gedcom.js`.

- [x] **2. Pages read as a made-up member, nothing written** (proof of the approach)
  - `make export PERSON=<id> OUT=<folder>` writes pages of the throwaway instance, read as a member
    linked to that person (a living person is shown in full), and the database is the same before
    and after, compared as a whole.
  - Files: `tools/export.php`, `tools/export/Member.php`, `tools/export/Instance.php`, `Makefile`.

- [x] **3. Who is in** (`scope`)
  - `Scope` returns everyone connected to X over parent, child and partner links and who is left
    out. With an export being made, `GraphExtractor`, the stories, the tasks and webtrees itself
    leave out everyone outside; accounts and waiting changes are not shown. On the site nothing
    changes.
  - Verify: `make test`; `export-test` with strangers tied to the family by associates, a task
    meant for one, stories and a lexicon word that name them, a namesake, a waiting change.
  - Files: `tools/export/Scope.php`, `tools/export/Limit.php`, `modules/stammbaum/Export.php`,
    `modules/stammbaum/GraphExtractor.php`, `modules/geschichten/GeschichtenModule.php`, tests.

- [x] **4. Addresses** (`freeze`, first part)
  - A plain class turns every kind of address the pages use (a page of a module, a person on the
    tree, a person's page, a story with its language, the lexicon, a task, an asset of a module or
    of webtrees, a picture) into a path of the folder, removes those the export does not have (a
    source, a note, a family, a media object, login, account, upload, message), and reports any
    other. A second one applies it to a page: attributes, embedded JSON (also inside an attribute),
    placeholders like `__XREF__` included; a link that is removed keeps its words.
  - Verify: `make test`.
  - Files: `tools/export/Addresses.php`, `tools/export/Html.php`, their tests.

- [x] **5. One place the scripts ask for data, and pages that know they are an export**
  - The scripts ask `data.js` for what they fetched (a person's details, a story's text, the
    names of the header search); on the site it fetches as before. A page whose data says it is an
    export draws nothing that writes and changes its address only where the browser allows. The
    tree takes person and view from the query.
  - Verify: `make test`, `make i18n-check`; the site by hand.
  - Files: `modules/stammbuch/resources/js/data.js`, the scripts that fetch or write, the modules'
    PHP where a page says that it is an export, tests.

- [x] **6. The app's own pages in the folder** (`freeze`, last part)
  - The export holds Start, tree, people, stories, every story in every language it has, lexicon,
    tasks and every task, with their styles and scripts (and what those name: fonts, images), and
    the data they used to fetch as files. No header form that posts, no Account menu, no Dokumente
    page, none of webtrees' foot lines.
  - Verify: `export-test`: the instance's address in no file, every page, script, style and data
    file a page names exists, no form that posts, nobody outside and no account anywhere.
  - Files: `tools/export.php`, `tools/export/Pages.php`, `tools/export/check.js`.

- [x] **7. The folder in a browser** (by hand)
  - Opened from the folder in Chrome: every page, the three views, a story beside the tree,
    search, filter, the maps; the console clean. The same pages on the site. What only shows there
    (changing the address, map tiles, a video) is fixed or written down.

- [x] **8. Pictures** (`pictures`)
  - Every picture a page of the export uses is written once as WebP, upright, without metadata,
    at most 1600 px wide when it hangs at a source or under a citation and 1024 px otherwise, with
    a small version beside it; documents are copied; the pages and the viewer point at these files.
  - Verify: `make test` (which width a picture gets, the file names); `export-test`: every picture
    named exists (from here on the check "every file a page names exists" includes pictures),
    none is wider than its limit, none carries metadata.
  - Files: `tools/export/Pictures.php`, its test, `tools/export.php`.

- [x] **9. The evidence as its own script** (`person-pages`, first part)
  - What the tree's sheet shows of a person's evidence is drawn by a file both the tree and a
    person's page can use; the tree behaves as before.
  - Verify: `make test`; the tree by hand.
  - Files: `modules/stammbaum/resources/js/belege.js`, `lupe.js`.

- [x] **10. The evidence on the person page of the site** (`person-pages`, second part)
  - webtrees' person page has a tab with the evidence, for members.
  - Verify: `make test`, `make i18n-check`; the site by hand.
  - Files: `modules/stammbaum/StammbaumModule.php`, a view, `de.json`.

- [x] **11. The person pages in the folder** (`person-pages`, last part)
  - Every person of the export has `seiten/person-<xref>.html`, webtrees' page as the theme shows
    it, without anything that edits and without the tab of tasks. Links to people of the export
    lead to their pages, every other link into webtrees is gone and its words stay.
  - Verify: `export-test`: a page per person, the address check, no edit control, no stranger.
  - Files: `tools/export/Pages.php`, `tools/export/check.js`.

- [x] **12. The GEDCOM** (`gedcom`)
  - `familie.ged` holds exactly the people of the export, their families and the sources, notes
    and media records these use, as a member may see them; no pointer to a record that is not in
    it; no login name of an account; media records name the reduced pictures.
  - Verify: `make test` (the part of a GEDCOM for a set of people); `export-test`: the file read
    back names exactly the people of the export and every pointer in it leads to a record in it.
  - Files: `tools/export/GedcomPart.php`, its test, `tools/export.php`.

- [x] **13. The package** (`package`)
  - Every page ends with for whom and when the export was made, links to the two repositories
    and the GEDCOM. `ZIP=1` writes a zip; `PASSWORD=1` gives it a password that is drawn at
    random, written to a file beside it and never printed. The command refuses a folder that holds
    something and ends with what the export holds and how large it is.
  - Verify: `make test`; `export-test`: the foot on every page, the zip opens only with the
    password from the file, the output of the command does not contain it.
  - Files: `tools/export/Package.php`, `tools/export.php`, `Makefile`, `docs/operations.md`,
    `docs/architecture.md`.

- [x] **14. The family's own export**
  - An export of the real tree for the anchor, in a folder outside every repository, opened and
    looked through; its size, the time it took and the number of people written down; the
    database of the instance compared before and after.
  - Files: none in the repository; the numbers of the run in that server's `INSTANCE.md`, what
    they mean for any instance in `docs/operations.md` ("Open points").

- [x] **15. The framework's command**
  - The research framework gets a thin command that calls the app's `make export`, and a paragraph
    on when to make one and that it never goes into a repository. The research sessions are told.

- [x] **16. The outline map** (`offline-map`, second step)
  - Without a connection the place of a map shows borders, coasts and large rivers with the
    places of the story, zoomable; with a connection nothing changes. The data file, its source
    and its licence are named before it is added.

## Checkpoints

- After 2: the approach holds. Done: it does.
- After 7: a folder that opens and was looked at. From here on every commit leaves a working export.
- After 13: `export-test` complete and green; the site unchanged except the evidence tab.
- After 14: Tom looks at his tree.

## What came of it (28 December 2026)

- Tasks 1 to 15 were done that night; 16 (the outline map without a connection) followed the
  same day, after Tom's yes to the data file (Natural Earth 1:110m, public domain). The maps load
  from a folder as on the site (tried in Chrome), so it is a comfort for someone without a
  connection.
- **Opened by hand:** from the folder itself (`file://`) in Chrome without a window: every kind of
  page of the made-up family's export and of the family's own, with a look at each picture and at
  the console. Served on localhost, to click through: the three views of the tree, the evidence
  sheet with the viewer, a story beside the tree with its map, the search in the header and on the
  People page, the section "Belege" on a person's page. Since then also by the browser tests, in
  Firefox and WebKit too. Not tried: Safari itself and a phone.
- **What the hand check found that no test did:** a task's page stayed empty in an export, because
  its script wired dialogs the export had taken out before it drew anything. The folder checks
  read files; they do not run scripts. Tom then asked for browser tests (Decision 3, changed):
  `make export-test` now opens the folder in Chromium, Firefox and WebKit, and a task's page that
  is not drawn fails it.
- **The family's own tree:** 720 of 758 people, 73 stories, 81 tasks, 847 pictures; the numbers of
  the last run are in that server's `INSTANCE.md`. The size goal of criterion 5 (under 150 MB) is met by
  neither the folder nor the zip; the time goal (under ten minutes) is met.
- **Three things the family's data showed that the made-up family had not:** a task's text and a
  research note naming someone outside by their id (now the made-up family has both); webtrees'
  map of a person's places, which sets itself up with code in the page; and that another reader
  of the site writes session rows while an export runs, so "the database is the same" can only be
  asserted by table on a server in use (the test's throwaway instance has no other reader and
  compares everything).
- **Decided by Tom afterwards** (Decisions 7 to 9 of the specification): where a text names
  someone outside by their record, their name is shown, not linked; an export can name an address
  its readers write to, to hand a task in and to ask; the size stays as it is.
