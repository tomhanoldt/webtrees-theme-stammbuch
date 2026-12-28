# Plan: Static export — V1

How `docs/specs/static-export.md` is built. Tasks are in the order of their dependencies; each ends
with tests that pass and a commit. After task 5 there is an export one can open; every later task
adds to it.

## How it works, in one page

**Reading the pages.** `tools/export.php` runs inside the webtrees container, as `tools/tree-import.php`
does. It boots webtrees and hands each page to webtrees' own dispatcher (`Dispatcher::dispatch()`)
with the middleware a page needs and without the ones that write: no session handler, no
housekeeping, no version check. So a page of the export is made by the same handler and the same
view as on the site.

**The made-up member.** The request carries a `User` that is in no table: a subclass of
`UserService` bound in the container for this process returns it for its id, and the tree's cache of
user settings is primed (through reflection, the one place that reaches into webtrees' internals)
with a member's role and X as their person. `Auth::user()`, the route middleware and the privacy
rules then all see a member. Nothing is written.

**Who is in.** `Stammbaum\Scope` holds the set of people an export is about; on the site it is
empty and restricts nothing. `GraphExtractor` (which every page of the app reads through), the
stories' rule for who may be seen and the tasks ask it, so whoever is outside is in no data a page
gets. The set itself is computed by a plain class (`tools/export/Scope.php`) from the people and
families: everyone reachable from X.

**No server.** Each rendered page goes through `tools/export/Addresses.php`: every address in
its HTML and in its embedded data becomes a path in the folder, or is removed; an address of the
instance that it does not know is an error. What a page fetches today is written as a file that
hands its content to the page (`daten/…js`), and the scripts ask one place for it
(`modules/stammbuch/resources/js/data.js`), which fetches on the site and loads the file in an
export. The pages learn from one flag in their data that they are an export: then nothing that
writes is drawn.

**Risks, and what is done about each**

| Risk | What is done |
|---|---|
| webtrees cannot be dispatched in-process without its session middleware | Task 2 proves it first, on the throwaway instance. Fallback (allowed): an account made for the export and removed after it, pages read over HTTP. |
| A page opened from a folder may not change its address | The tree is one file; person and view are in the query. Checked in a browser in task 5. |
| An address is missed and points at the instance | `Addresses` fails the export on any address of the instance it does not know; `export-test` greps the folder. |
| Someone outside the export leaks through a path that does not read through `GraphExtractor` | `export-test` has a second, unconnected family and searches every file for its ids and names. |
| The frozen person page needs scripts that call the server | Found in task 7 by the same address check; what cannot work is taken out of the page. |
| The export of the real family touches the database | Compared in `export-test` (row counts of the account, setting and session tables before and after), and once by hand on the real instance. |

## Tasks

- [ ] **1. A throwaway instance for the export's tests** (`make export-test`, first without checks)
  - Acceptance: one command copies the app to a temporary folder outside the repository, starts
    it as its own compose project on its own port, loads the made-up family of `docs/screenshots/`
    plus a second, unconnected family and the demo stories, runs what it is given, and takes
    everything down again, also when a step fails. It never touches `./data`.
  - Verify: `make export-test` ends with "instance up, 2 families, down"; `docker ps` shows no
    container left; `make mounts-check` passes.
  - Files: `Makefile`, `tools/export/test-instance.sh`, `docs/screenshots/demo-gedcom.js` (a second
    family, behind an option), `tools/tests/`.

- [ ] **2. One page, read as a made-up member, nothing written** (proof of the approach)
  - Acceptance: `make export PERSON=<id> OUT=<folder>` writes the Start page of the throwaway
    instance as `index.html`, read as a member linked to that person (a living person is shown in
    full), and the account, setting and session tables have the same rows as before.
  - Verify: `export-test` checks the file exists, names a living person with their date, and
    compares the row counts. If this cannot be made to work: stop, write down why, switch to the
    fallback before going on.
  - Files: `tools/export.php`, `tools/export/Member.php`, `Makefile`, `docker-compose.yml` (mount of
    `tools/export`, as for the other tools).

- [ ] **3. Who is in** (`scope`)
  - Acceptance: `Scope::reachable()` returns everyone connected to X over parent, child and
    partner links, tested on loose groups, half siblings, partners of partners, a person without
    any family. With a scope set, `GraphExtractor`, the stories and the tasks leave out everyone
    outside, their families' slots, and every story or task that concerns them; without one,
    nothing changes on the site.
  - Verify: `make test` (new PHP tests, the existing ones unchanged and green).
  - Files: `tools/export/Scope.php`, `tools/tests/ScopeTest.php`, `modules/stammbaum/Scope.php`,
    `modules/stammbaum/GraphExtractor.php`, `modules/geschichten/GeschichtenModule.php`,
    `modules/aufgaben/AufgabenModule.php`.

- [ ] **4. Addresses** (`freeze`, first half)
  - Acceptance: a plain class turns every kind of address the app's pages use (pages of the
    modules with and without pretty URLs, a person on the tree, a person's page, a story, the
    lexicon, a task, assets of modules and of webtrees, pictures) into a path relative to the page
    it stands on, removes those the export does not have (a source, a note, a family, a media
    object, login, account, upload), and reports any other address of the instance. It rewrites
    HTML attributes and the strings of embedded JSON, placeholders like `__XREF__` included.
  - Verify: `make test`.
  - Files: `tools/export/Addresses.php`, `tools/export/Html.php`, `tools/tests/AddressesTest.php`.

- [ ] **5. The app's own pages, their data and their scripts** (`freeze`, second half)
  - Acceptance: the export holds Start, tree, people, stories, every story, lexicon, tasks and
    every task, with their styles and scripts, and the data they used to fetch as files. The
    scripts ask `data.js`; the tree takes person and view from the query; nothing that writes is
    drawn; the Dokumente page, its menu entry and the Account menu are not there. On the site
    everything works as before.
  - Verify: `make test`; `export-test`: no address of the instance in any file, every file a page
    names exists, no form that posts, nobody of the second family anywhere. By hand in Chrome from
    the folder: every page, the three views, a story beside the tree, search, filter; console
    clean. The same on the site.
  - Files: `tools/export.php`, `tools/export/Pages.php`, `tools/export/check.js`,
    `modules/stammbuch/resources/js/data.js`, `modules/stammbaum/resources/js/lupe.js`,
    `modules/personen/resources/js/header-search.js`, `modules/aufgaben/resources/js/view.js`,
    the modules' PHP where a page says that it is an export, their tests.

- [ ] **6. Pictures** (`pictures`)
  - Acceptance: every picture a page of the export uses is written once as WebP, upright, without
    metadata, at most 1600 px wide when it hangs at a source or under a citation and 1024 px
    otherwise, with a small version beside it; documents are copied; the pages and the viewer
    point at these files.
  - Verify: `make test` (which width a picture gets, the file names); `export-test`: every
    picture named exists, none is wider than its limit, none carries metadata.
  - Files: `tools/export/Pictures.php`, `tools/tests/PicturesTest.php`, `tools/export.php`.

- [ ] **7. The person pages** (`person-pages`)
  - Acceptance: every person of the export has `person/<xref>.html`, webtrees' page as the theme
    shows it, without anything that edits, without the tab of tasks, with a new section "Belege"
    that shows what the tree's sheet shows (drawn by the same script, moved out of `lupe.js` into
    a file both use). Links to people of the export lead to their pages, every other link into
    webtrees is gone and its words stay. The section is on the site's person page as well.
  - Verify: `make test`, `make i18n-check`; `export-test`: a page per person, the address check,
    no edit control; by hand on the site and in the folder.
  - Files: `modules/stammbaum/resources/js/belege.js`, `modules/stammbaum/resources/js/lupe.js`,
    `modules/stammbaum/StammbaumModule.php` (the tab), a view for it, `tools/export/Pages.php`,
    `modules/stammbaum/resources/lang/de.json`, tests.

- [ ] **8. The GEDCOM** (`gedcom`)
  - Acceptance: `familie.ged` holds exactly the people of the export, their families and the
    sources, notes and media records these use, as a member may see them; media records name the
    reduced pictures.
  - Verify: `make test` (the part of a GEDCOM for a set of people); `export-test`: the file read
    back names exactly the people of the export and no record of the second family.
  - Files: `tools/export/GedcomPart.php`, `tools/tests/GedcomPartTest.php`, `tools/export.php`.

- [ ] **9. The package** (`package`)
  - Acceptance: every page ends with for whom and when the export was made, links to the two
    repositories and the GEDCOM. `ZIP=1` writes a zip; `PASSWORD=1` gives it a password that is
    drawn at random, written to a file beside it and never printed. The command refuses a folder
    that holds something and ends with what the export holds and how large it is.
  - Verify: `make test`; `export-test`: the foot on every page, the zip opens only with the
    password from the file, the output of the command does not contain it.
  - Files: `tools/export/Package.php`, the theme's foot, `tools/export.php`, `Makefile`,
    `docs/operations.md`, `docs/architecture.md`.

- [ ] **10. The family's own export**
  - Acceptance: an export of the real tree for the anchor, in a folder outside every repository,
    opened and looked through; its size, the time it took and the number of people written down;
    the database of the instance compared before and after.
  - Verify: by hand; the three unknowns of the spec reported.
  - Files: none in the repository except the numbers in `docs/operations.md`.

- [ ] **11. The outline map** (`offline-map`, second step)
  - Acceptance: without a connection the place of a map shows borders, coasts and large rivers
    with the places of the story, zoomable; with a connection nothing changes. The data file, its
    source and its licence are named before it is added.
  - Verify: `make test` (which map is shown); by hand with the network switched off.
  - Files: a data file under `modules/stammbuch/resources/`, a script, the places that draw maps.

## Checkpoints

- After 2: the approach holds, or the fallback is taken. Nothing else is built before this is known.
- After 5: a folder that opens. From here on every commit leaves a working export.
- After 9: `export-test` complete and green; the site unchanged except the evidence section.
- After 10: Tom looks at his tree.
