# Spec: Static export — V1

Status: built, the outline map for a reader without a connection (`offline-map`) included; see
`docs/specs/static-export-plan.md`, "What came of it". Tom answered the open questions on 28 December 2026 (see "Decisions") and asked
for it to be built; a review by a fresh reader before building changed several points (see "What
the review changed"). The intent it serves: `docs/intent/static-export.md`.

## Objective

One command turns the running instance into a folder (or a zip) that is the app for one person
X: opened by a double click, without a server and without a login. A relative gets their part
of the Stammbuch and can walk through it as on the site: the tree in its three views, the people
with pictures, anniversaries and statistics, the stories with the lexicon, the list of tasks,
searching and filtering. What needs a server is not there: an account, taking on a task, uploading,
suggesting a change.

Acceptance, in the words of whoever opens it:

- I double-click `index.html` in the folder and see the Start page; every menu entry works.
- On the tree I can choose people, open what stands behind them, read a story beside the tree,
  switch between Baum, Lupe and Zeit, search and filter the list.
- "Details ansehen" opens that person's page; from there I reach the other people of the page.
- Nobody appears whom X could not reach over family links, wherever I look or search.
- At the foot of every page I find where the app comes from and can download the GEDCOM.

## Assumptions

Corrected before building if one of them is wrong.

1. An export is made by whoever runs the instance, with `make`, not from a page of the app.
2. It is opened from a folder on a computer (`file://`), in a current Chrome, Safari, Firefox or
   Edge. It also works when the folder is put on a web server, but that is not the aim.
3. X is a person of the tree. What X "can see" is what a member of the family sees on the site
   (the living in full), narrowed to the people X can reach over family links. X needs no account:
   the pages are read as a made-up member who is linked to X (Decision 2).
4. One language per export: the language the pages are read in, which `LANGUAGE` names (Decision 10).
5. What is added to webtrees' person page for the export (the evidence with facsimiles) is added
   on the live site as well: one code.
6. The pictures of the export are made for looking at. The originals stay with the instance.

## What was measured (28 December 2026, the family's own instance)

- 758 people; 683 of them are connected to each other over family links, 75 stand outside in 32
  small groups (refuted candidates, namesakes).
- 759 media files, 501 MB: 402 PNG (239 MB, lossless cut-outs of registers), 342 JPEG (256 MB).
  Stories: 56 MB.
- Of 744 pictures, 521 are wider than 1024 px, 185 wider than 1600 px, 122 wider than 2400 px; the
  mean width is 1714 px. (An earlier figure given in the interview, "about 9 % longer than 1600 px",
  came from the first 400 files in folder order and was wrong.)
- A sample of 62 pictures (41.3 MB) as WebP at quality 80: 5.7 MB at 1600 px, which is 14 %. Two
  register cut-outs of 2000 px width as WebP: 76 KB and 26 KB at 1024 px, 139 KB and 61 KB at
  1600 px.
- Legibility, looked at on one Kurrent cut-out of 2000 px: at 1600 px it reads like the original;
  at 1024 px the strokes are softer but the words can still be read. Not looked at: the 122
  pictures wider than 2400 px, which lose most.
- The webtrees image brings what is needed: PHP 8.4 with Imagick (WebP and JPEG) and ZipArchive
  (the simple zip password and AES). No new tool is needed for pictures or the zip.
- The tree grows while this is built: in the night of 28 December 720 of 758 people were connected
  and 38 stood outside. Of 82 stories none is about someone outside and two name one; no task is at
  someone outside or meant for one; no record names an associate (a witness, a godparent). So the
  rules below for those cases are tried on the made-up family, not on the family's own.

## Capability map

One export, seven parts that can be built and checked one after the other.

| Id | What it is responsible for | Depends on |
|---|---|---|
| `scope` | Who and what is in an export for X | — |
| `freeze` | The app's pages and data without a server | `scope` |
| `pictures` | Every picture reduced, and the pages pointing at the reduced ones | `freeze` |
| `person-pages` | webtrees' person page frozen per person, with the evidence added | `freeze`, `pictures` |
| `gedcom` | The exported part of the tree as a GEDCOM to download | `scope` |
| `package` | The folder, the foot of the page, the zip and its password | `freeze` |
| `offline-map` | An outline map where there is no connection | `freeze` |

Build order: `scope` → `freeze` → `pictures` → `person-pages` → `gedcom` → `package` → `offline-map`.
After `freeze` there is an export one can open; each later part adds to it.

## Requirements by part

### scope

- The people of an export for X are those reachable from X over parent, child and partner links
  (the connected group X stands in), among the people the account the pages are read as may see.
- Everything else follows from the people: a family with at least one of them; a story, when
  every person it is about is among them (the rule the stories already have for members); a task
  at one of them; a picture, source or note that one of them, their families or their stories use.
- Whoever is outside is in no file of the export: no page, no data file, no search list, no
  picture, no GEDCOM record, and no name inside a text that the app builds from records.
  (A name written out in the prose of a story or a note is text and stays.) Where a text someone
  wrote (a story, a word of the lexicon, a note, a source, what a task says) names someone outside
  by their record, that person's name stands there as words, without a link (Decision 7); "someone
  who is not part of this export" only where the record has no name to give. A task meant for
  someone outside loses that; a person's page does not list someone outside who is named there
  as, or who names them as, an associate.
- This holds for webtrees' own pages too, which do not read through the app's code: for the
  process that makes an export, webtrees does not find the records of whoever is outside.
- Accounts are not part of an export: no login name, no real name of an account, no address. A
  task that somebody has taken says that it is taken, not by whom; the foot of the page does not
  name the site's contact. The one address in an export is the one whoever makes it gives for its
  readers to write to (`CONTACT`, Decision 8).
- An export shows the tree as it is accepted: a change that waits to be checked is not in it.
- X must be a person of the tree; otherwise the command stops and says so.

### freeze

- The pages are made by the app's own request handlers, one request per page, so a page of the
  export is what the site shows and cannot drift from it.
- They are read as a made-up member of the family who is linked to X: someone with a member's
  rights and X as their own person, who exists only while the export runs. Nothing is written to
  the database for it: no account is created, changed or signed in. (This was the first thing
  built, and it works; the fallback Tom allowed, a real account made for the export and removed
  after it, is not needed.) The member may read and not edit: the accounts of a real family can
  usually suggest changes, so a page of the export shows a little less than they see, which is
  what an export is meant to show.
- Making a page must leave the database as it was. webtrees writes while it makes one (it counts
  visits, and a tree gets its blocks on its first visit), so every page is made inside a
  transaction that is rolled back.
- Every address in a page and in its data becomes a path inside the folder or is taken away. So
  that none is missed, the instance is asked under an address that no real page has: what is left
  of it in a file, however it is escaped, is an error, and the command fails.
- All pages of the export lie in one folder, so that a path means the same from every page, also
  inside a data file that several pages load.
- A page opened from a folder may not fetch. Whatever a page fetches today (a person's details, a
  story's text, the names for the search in the header) is written as a file that hands its content
  to the page when loaded as a script. The scripts ask one place for such data; that place fetches
  on the site and loads the file in an export. Nothing else in the scripts knows the difference.
- The tree is one page for everyone; who is chosen and which view is shown stands in the query of
  the address (a folder allows changing the query, not the path).
- Read-only: the list of tasks and a task's own page (Decision 5) show everything they show today
  except what writes (take on, done, upload). With a contact address (Decision 8) a task's page
  offers to hand the task in and to ask about it: each is a link that opens the reader's own mail
  program, with the task named in the subject and at the end of the text; the foot of every page
  offers to ask for more information the same way. Nothing is sent by the page. The Dokumente page (uploads) is not in the export, nor is its
  menu entry. The Account menu is not there.
- The Start page, with what is new and the tasks suggested for X, is frozen as it is for the
  account at the time of the export.
- What the browser works out stays alive: the anniversaries a year ahead count from the day the
  export is opened, the filters and the searches work as on the site.

### pictures

- Every picture the exported pages use is written once, reduced, never enlarged, turned upright,
  without metadata, as WebP. A small version for lists and cards is written beside it.
- Two widths (Decision 1): a picture that serves as evidence, which is one that hangs at a source
  or under a citation, is at most 1600 pixels wide, because handwriting has to stay readable;
  every other picture (a photograph at a person, a picture of a story) at most 1024. `WIDTH` and
  `WIDTH_EVIDENCE` change the two.
- A PDF or another document is copied as it is.
- The picture viewer opens the reduced picture; it offers no "original" to load or save beyond it.

### person-pages

- For every person of the export, webtrees' person page as the theme shows it, as one file.
- Taken out: everything that edits or adds, the tab of tasks, the sidebars that need the server.
- Added, on the site as in the export (Decision 4: members see it on the server as soon as it is
  built): a section with the evidence as the tree's sheet shows it (how sure, the chains of
  evidence, the sources with where they are cited and their facsimiles).
- A link to a person of the export leads to their frozen page; "Details ansehen" on the tree leads
  there too. Every other link into webtrees (a source, a note, a family, a media object, a place)
  is taken away; its words stay.

### gedcom

- One GEDCOM file with the people of the export, their families, and the sources, notes and media
  records these use. A reference to someone outside is taken out of the family that holds it.
- A media record names the reduced picture of the export.
- The foot of every page offers it for download.

### package

- The folder holds `index.html`, which opens the Start page, and everything else under a few
  folders with plain names; nothing outside the folder is needed except the map tiles.
- The foot of every page: for whom the export was made and when, a link to the repository of the
  app and to the research framework, and the GEDCOM.
- `ZIP=1` writes a zip beside the folder. `PASSWORD=1` gives it the simple zip password: the command
  draws a random one, writes it into `<name>-passwort.txt` beside the zip, and prints only where
  that file lies. The password is never printed and never an argument of the command.
- The command says at the end how many people, stories, tasks and pictures are in the export and
  how large it is.

### offline-map (second step)

- With a connection the maps are those of the site. Without one, the place of a map shows a plain
  outline map (borders, coasts, large rivers) with the places as points and names; it can be
  zoomed and moved.
- The outline data is free to pass on with the export and lies in it. It is a new data file in the
  repository (Decision 6); which one and how large is said, with its licence, before it is added.
- Built on 28 December 2026 after Tom's yes to the file: Natural Earth 1:110m (public domain),
  countries and rivers, reduced to 198 KB. The outline lies under the tiles of every map rather
  than taking their place when they fail: with a connection it is covered, without one it is what
  is seen, and nothing has to find out which of the two it is. It also names the countries. How:
  `docs/architecture.md`, "The static export".

## Tech stack

- The export runs inside the webtrees container, as the other tools do (`tools/*.php`, started by
  `make`): PHP 8.4, webtrees 2.2 API, Imagick and ZipArchive from the image.
- The pages keep their scripts and styles as they are (plain scripts, no modules, no build step).
- No new PHP or JS dependency in the app. The export's test opens the pages in browsers: the
  Playwright image with Chromium, Firefox and WebKit, and the library that drives them, both pinned
  to one version in the Makefile and used by `make export-test` only (Decision 3).

## Commands

```
make export PERSON=I12 OUT=/abs/folder                 # the folder
make export PERSON=I12 OUT=/abs/folder ZIP=1           # and a zip beside it
make export PERSON=I12 OUT=/abs/folder ZIP=1 PASSWORD=1  # the zip with a password, written to a file
make export PERSON=I12 OUT=/abs/folder CONTACT=name@example.org   # whom its readers write to
make export PERSON=I12 OUT=/abs/folder WIDTH=1024 WIDTH_EVIDENCE=1600   # the two widths, as they are without saying

make test          # as today, plus the export's logic (scope, addresses, GEDCOM part, data source)
make export-test   # the made-up family in a throwaway instance, exported and checked (see below)
```

`OUT` must not exist or must be empty: an export never writes into a folder that holds something.

## Project structure

```
tools/export.php                  started by `make export` inside the container: reads the pages as a made-up member linked to X
tools/export/                     plain classes with assert tests, no webtrees needed to test them:
  Scope.php                         who is in, from the people and families
  Addresses.php                     every address of a page or its data: a path in the folder, or gone
  GedcomPart.php                    the part of a GEDCOM for a set of people
  and what needs webtrees, tried by `make export-test`:
  Member.php                        the made-up member the pages are read as
  Instance.php                      how the instance is asked: under an address of its own, and rolled back
  Limit.php                         for webtrees, who is outside is not there
modules/stammbaum/Export.php      what the modules know of an export: that one is made, and who is outside
tools/tests/*Test.php             their tests (run by `make test`, as the other tools' tests)
modules/stammbuch/resources/js/data.js   the one place the scripts ask for data: fetch on the site, a file in an export
modules/*/resources/js/*.js       ask data.js instead of fetching themselves
modules/stammbaum/                the evidence section of the person page (a tab of webtrees' page)
docs/specs/static-export.md       this file
docs/operations.md                how to make an export, and what it holds
```

The export itself (the folder a relative gets):

```
index.html            what one double-clicks: it leads to seiten/index.html
seiten/               every page, side by side:
  index.html            Start
  stammbaum.html        the tree, for everyone (?person=I12&ansicht=lupe)
  personen.html  geschichten.html  lexikon.html  aufgaben.html
  geschichte-<key>.html  person-<xref>.html  aufgabe-<xref>-<id>.html
daten/                what the pages load: person-<xref>.js, geschichte-<key>.js, namen.js
bilder/               the reduced pictures
assets/               the styles and scripts of the app and of webtrees
familie.ged           the GEDCOM of this export
```

## Code style

As in the rest of the app: logic in plain files that can be tested without webtrees or a
browser, English in the code, comments that say why. The one new seam, as an example of the
style:

```js
// The one place a page asks the instance for data. On the site it fetches. In an export it
// loads a file that hands its content over, because a page opened from a folder may not fetch.
const load = STATIC
  ? key => fromFile(`daten/${key}.js`)      // the file calls StammbuchData.give(key, value)
  : key => fromServer(URLS[key]);
```

## Testing strategy

- **Logic, in `make test`** (plain PHP and `node:test`, as today): who is in for an anchor,
  including loose groups, partners of partners and half siblings; every kind of address the pages
  use turned into a path or removed, and an unknown address of the instance reported; the GEDCOM
  part with a family that loses a member outside; the data source in both modes.
- **The whole export, in `make export-test`:** the made-up family of `docs/screenshots/` is loaded
  into a throwaway instance (its own compose project and port, copies of the modules, never this
  folder's `./data`), with a second, unconnected family added so that there is somebody outside.
  It is exported for one person and the folder is checked without a browser:
  - no address of the instance in any file;
  - every link, script, style, picture and data file a page names exists in the folder;
  - no id and no name of a person outside the export in any file;
  - every person of the export has a page; every story, task and picture that belongs is there,
    and none that does not;
  - nothing that writes is left in a page (no form that posts, no "take on" button);
  - the GEDCOM is read back and names exactly the people of the export;
  - with `PASSWORD=1`: the zip needs the password, the password file exists, and the command's
    output does not contain the password.
- **In browsers, in `make export-test`** (Decision 3): the folder opened as a relative opens it
  (`file://`) in Chromium, Firefox and WebKit: the first page leads to Start; every kind of page
  opens without a script failing, an error in the console or a file missing; the tree shows whom
  its address names, loads their details, opens the evidence with a facsimile and switches views;
  the header search suggests names and leads to the People page; a story shows its picture; a
  task's page is drawn and its links write to the contact; a person's page draws its evidence and
  leads on to a relative. Nothing outside the folder is asked for.
- **Nothing written:** the database is the same before and after an export, compared as a whole
  (every row of every table), not by counting.
- `make export-test` is not part of `make test` (it starts an instance and three browsers and
  takes a few minutes); it is run before every commit that touches the export or a page's script.

## Boundaries

- **Always:** tests first; made-up data in every test and picture of this work; an export of the
  real family only into a folder outside every repository; `make backup` is not needed (an export
  only reads), but the export never writes into `./data`.
- **Ask first:** a new tool or dependency (a headless browser, map data); anything that changes
  what the live site shows beyond the evidence section of the person page; changing who is in an
  export.
- **Never:** an export of the real family in git, in a test, in a screenshot or on a server; a
  password chosen, typed, printed or read by an agent; map tiles downloaded in bulk; a second
  copy of a page's logic for the export.

## Success criteria

1. `make export PERSON=<id> OUT=<folder>` on the made-up family makes a folder that passes every
   check of `make export-test`.
2. Opened by a double click in Chrome, Safari and Firefox: Start, tree (three views), people,
   stories, lexicon and tasks load without an error in the console, and searching, filtering, the
   sheet beside the tree and the picture viewer work.
3. A person of the second, unconnected family appears nowhere: not on a page, not in a search,
   not in a data file, not in the GEDCOM.
4. The site itself is unchanged for its members, except that the person page has the evidence
   section. `make test` and `make i18n-check` pass.
5. For the family's own tree: the export for the anchor holds everyone connected to them (721 of
   759 when it was made) and is made in under ten minutes. (A size under 150 MB was named here
   first; the zip has 157 MB and Tom left it at that.)
6. An export leaves the database as it was, to the last row.

## Out of scope (deferred)

- **A way back into an instance with the originals.** The GEDCOM is the bridge; the original
  pictures and the research files are not in an export.
- **Frozen pages of sources, notes, families, media and places.** Their links are taken away.
- **Writing of any kind**, also by another channel (a mail link to suggest a change): not in V1.
- **An export button in the app.** An export is made with `make`.
- **Strong encryption of the zip.** The simple password opens everywhere by a double click; AES
  does not on macOS without a helper. A switch for it can follow.
- **Changes to the card on the left of the tree** (addresses, causes of death, siblings): they are
  on the person page.
- **Several languages in one export.**

## Decisions

Answered by Tom on 28 December 2026.

1. **Two widths for pictures:** 1024 px for photographs, 1600 px for cut-outs of registers and
   newspapers. Told apart by use: a picture that hangs at a source or under a citation is evidence
   (in the family's tree 625 of 757 pictures; the other 132 hang only at a person, a family or an
   event). Not measured yet: the size of the whole export with these widths.
2. **No real account.** The pages are read as if X had one: a made-up member linked to X, in
   memory only. It works. It reaches into how webtrees works inside in four places (where the
   signed-in user is noted, two entries of webtrees' cache, one private property of a tree), so
   the export runs only with a version of webtrees it was tried with and says so otherwise. The
   fallback Tom allowed ("sonst leg halt nen fake account an, wenn das hilft und dann wieder
   löschen nach dem export") is not built.
3. **Browsers in the export's test.** First decided the other way ("erst ohne"); then a task's
   page stayed empty in an export and only opening it showed that, and Tom asked for browser
   tests. They run in `make export-test`, in three engines, on the made-up family.
4. **The evidence section** of the person page is on the server too.
5. **A task's own page** is in the export, read-only.
6. **Map data** for the outline map may be added to the repository as a new file.
7. **Someone outside, named in a text:** their name is shown, not linked ("name anzeigen aber nicht
   verlinken"). The first version wrote "someone who is not part of this export" in their place.
8. **A contact address** given when the export is made (`CONTACT`): to hand a task in and to ask
   for more information, as links that open the reader's mail program.
9. **The size stays** as it is (a zip of 157 MB for the family's tree).
10. **A language to read it in** (`LANGUAGE=es`): asked for with the export of a second family,
    whose relatives read Spanish. The app's own texts were German and English until then; they
    are in Spanish too now, on the site as in an export.
11. **An export says when and by what it was made:** the day and the commit of the app are part of
    the folder's name ("diese 2 Daten sollten mit in den Ordnernamen"), and stand at the foot of
    every page and in the GEDCOM's head.

## What the review changed

A fresh reader went through intent, specification and plan against the code before building
(28 December 2026). What changed because of it:

- Reading a page wrote to the database (visit counter, blocks): every page is rolled back, and the
  test compares the whole database.
- "Everyone reads through GraphExtractor" was not enough to keep outsiders out: webtrees' own
  person page, the texts of stories and the lexicon, tasks meant for someone, associates. The
  limit now sits where webtrees gets its records from, and the modules can ask who is outside.
- Accounts leaked: the names of who took a task, the contact in the foot of the page. Accounts are
  not part of an export.
- A data file that several pages load cannot hold paths "relative to the page": all pages lie in
  one folder.
- An address can hide from a search by being escaped (in JSON, in an attribute, in a query): the
  instance is asked under an address of its own that is found as one word.
- The test family had strangers nothing pointed at; it now ties them to the family in every way
  that is not a family link.
- The plan's tasks were cut differently (see the plan).

## Open questions

None at the moment. Found out: webtrees can be asked as a made-up member; the map service answers
a page opened from a folder (Chrome); an export of the family's tree is a folder of about 280 MB
and a zip of about 160 MB, made in three to four minutes; the pages work from a folder in
Chromium, Firefox and WebKit, and come in Spanish when asked for. Not tried: Safari itself (WebKit
is its engine, not the program) and a phone.
