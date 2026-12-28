# Spec: Static export — V1

Status: proposed, waiting for Tom's review. The intent it serves: `docs/intent/static-export.md`.

## Objective

One command turns the running instance into a folder (or a zip) that is the app for one person
X: opened by a double click, without a server and without a login. A relative gets their part
of the Stammbuch and can walk through it as on the site: the tree in its three views, the people
with pictures, anniversaries and statistics, the stories with the lexicon, the list of tasks,
searching and filtering. What needs a server is not there: an account, taking on a task, uploading,
suggesting a change.

Acceptance, in the words of whoever opens it:

- I double-click `index.html` and see the Start page; every menu entry works.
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
   (the living in full), narrowed to the people X can reach over family links. Which account the
   pages are read as is Open Question 2.
4. One language per export: the language the pages are read in.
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
  (A name written out in the prose of a story or a note is text and stays.)
- X must be a person the account may see; otherwise the command stops and says so.

### freeze

- The pages are made by the app's own request handlers, read as one account, one request per
  page, so a page of the export is what the site shows and cannot drift from it.
- Every address in a page and in its data becomes a path inside the folder or is taken away. An
  export in which an address of the instance is left is an error, and the command fails.
- A page opened from a folder may not fetch. Whatever a page fetches today (a person's details, a
  story's text, the names for the search in the header) is written as a file that hands its content
  to the page when loaded as a script. The scripts ask one place for such data; that place fetches
  on the site and loads the file in an export. Nothing else in the scripts knows the difference.
- The tree is one page for everyone; who is chosen and which view is shown stands in the query of
  the address (a folder allows changing the query, not the path).
- Read-only: the list of tasks and a task's page show everything they show today except what
  writes (take on, done, upload). The Dokumente page (uploads) is not in the export, nor is its
  menu entry. The Account menu is not there.
- The Start page, with what is new and the tasks suggested for X, is frozen as it is for the
  account at the time of the export.
- What the browser works out stays alive: the anniversaries a year ahead count from the day the
  export is opened, the filters and the searches work as on the site.

### pictures

- Every picture the exported pages use is written once, reduced: at most `WIDTH` pixels wide
  (1024 unless said otherwise), never enlarged, turned upright, without metadata, as WebP. A small
  version for lists and cards is written beside it.
- A PDF or another document is copied as it is.
- The picture viewer opens the reduced picture; it offers no "original" to load or save beyond it.

### person-pages

- For every person of the export, webtrees' person page as the theme shows it, as one file.
- Taken out: everything that edits or adds, the tab of tasks, the sidebars that need the server.
- Added, on the site as in the export: a section with the evidence as the tree's sheet shows it
  (how sure, the chains of evidence, the sources with where they are cited and their facsimiles).
- A link to a person of the export leads to their frozen page; "Details ansehen" on the tree leads
  there too. Every other link into webtrees (a source, a note, a family, a media object, a place)
  is taken away; its words stay.

### gedcom

- One GEDCOM file with the people of the export, their families, and the sources, notes and media
  records these use. A reference to someone outside is taken out of the family that holds it.
- A media record names the reduced picture of the export.
- The foot of every page offers it for download.

### package

- The folder holds `index.html` (the Start page) and everything else under a few folders with plain
  names; nothing outside the folder is needed except the map tiles.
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
- The outline data is free to pass on with the export and lies in it.

## Tech stack

- The export runs inside the webtrees container, as the other tools do (`tools/*.php`, started by
  `make`): PHP 8.4, webtrees 2.2 API, Imagick and ZipArchive from the image.
- The pages keep their scripts and styles as they are (plain scripts, no modules, no build step).
- No new PHP or JS dependency. A headless browser for testing would be one: Open Question 3.

## Commands

```
make export PERSON=I12 OUT=/abs/folder                 # the folder
make export PERSON=I12 OUT=/abs/folder ZIP=1           # and a zip beside it
make export PERSON=I12 OUT=/abs/folder ZIP=1 PASSWORD=1  # the zip with a password, written to a file
make export PERSON=I12 OUT=/abs/folder AS=<account> WIDTH=1600

make test          # as today, plus the export's logic (scope, addresses, GEDCOM part, data source)
make export-test   # the made-up family in a throwaway instance, exported and checked (see below)
```

`OUT` must not exist or must be empty: an export never writes into a folder that holds something.

## Project structure

```
tools/export.php                  started by `make export` inside the container: reads the pages as one account
tools/export/                     plain classes with assert tests, no webtrees needed to test them:
  Scope.php                         who is in, from the people and families
  Addresses.php                     every address of a page or its data: a path in the folder, or gone
  GedcomPart.php                    the part of a GEDCOM for a set of people
tools/tests/*Test.php             their tests (run by `make test`, as the other tools' tests)
modules/stammbuch/resources/js/data.js   the one place the scripts ask for data: fetch on the site, a file in an export
modules/*/resources/js/*.js       ask data.js instead of fetching themselves
modules/stammbaum/                the evidence section of the person page (a tab of webtrees' page)
docs/specs/static-export.md       this file
docs/operations.md                how to make an export, and what it holds
```

The export itself (the folder a relative gets):

```
index.html            Start
stammbaum.html        the tree, for everyone (?person=I12&ansicht=lupe)
personen.html  geschichten.html  lexikon.html  aufgaben.html
geschichte/<key>.html person/<xref>.html  aufgabe/<id>.html
daten/                what the pages load: person/<xref>.js, geschichte/<key>.js, namen.js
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
- **In a browser, by hand** until Open Question 3 is decided: each page opened from the folder,
  the tree's three views, a story beside the tree, a search, a filter, the picture viewer; the
  console free of errors.
- `make export-test` is not part of `make test` (it needs Docker and takes a minute or two); it is
  run before every commit that touches the export.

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
5. For the family's own tree: the export for the anchor holds 683 of 758 people, is smaller than
   150 MB with pictures at 1024 px, and is made in under ten minutes.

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

## Open questions

1. **How wide are the pictures?** You said about 1024 px. Seven of ten pictures are wider than
   that and would be reduced, the 122 widest to less than half. On the one cut-out I looked at,
   1024 px is softer but readable, 1600 px reads like the original, at roughly twice the size
   (estimated 70 MB against 40 MB for the whole tree; only the 1600 figure rests on a sample).
   Recommendation: 1024 for photographs, 1600 for cut-outs of registers and newspapers; or one
   width for all, which is simpler. Your choice.
2. **Read as whom?** "What X can see" needs an account whose rights the pages are read with.
   Recommendation: the account linked to X when there is one; otherwise the command asks for
   `AS=<account>` and names the member accounts that exist. It never reads as an administrator
   without being told to.
3. **A browser in the tests?** Without one, "the page loads without an error" is checked by hand
   and by me in Chrome. An automatic check needs a headless browser in a container, which is a new
   tool for this repository. Recommendation: start without, add it if the hand check finds what
   the folder checks miss.
4. **The evidence section on the live person page:** it would appear for every member on the site
   as soon as it is built. Is that wanted now, or only in exports? (Only in exports is possible,
   but then the live page and the frozen one differ in that one section.)
5. **A task's own page** (the letter to an archive, its result, its pictures): in the export,
   read-only, along with the list? I assumed yes.
6. **The outline map** needs free map data in the repository (a few megabytes, to be measured).
   That is a new data file to decide on when the second step begins.
