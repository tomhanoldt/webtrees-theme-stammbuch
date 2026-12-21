# Operations

This instance is the family's real server. Written for agents without session memory: everything
about running it is here. Rules: `CLAUDE.md`; how the modules work: `docs/architecture.md`.

- Start/stop: `make up` / `make down` (container `webtrees-theme-stammbuch-webtrees-1`, 127.0.0.1:8082).
  Never start a second webtrees container on `./data` (the image rewrites `base_url` in
  `config.ini.php` on every start). After PHP edits `docker exec webtrees-theme-stammbuch-webtrees-1
  apache2ctl graceful` (opcache).
- **Back up before every change to the data**: `make backup` copies `./data` to
  `backups/data-<timestamp>` (git-ignored). Restore = stop, copy the folder back, start.
- Data: the research repo (`../research`) owns the GEDCOM. It builds GEDCOM and media and runs
  `make -C ../webtrees-theme-stammbuch tree-import GED=<file> MEDIA=<dir>`. A re-import replaces the tree's
  records and deletes webtrees' pending changes; settings, accounts and modules stay (they live in
  the database, not in the GEDCOM). See "Suggestions" for how the family's edits get in.
  webtrees' CLI runs without a user and cannot see a tree that requires login, so `tree-import`
  runs webtrees' own import as an administrator (`tools/tree-import.php`); the tree stays private.
  Place data (coordinates for the maps): `make orte-import GEOJSON=<abs file>` copies it to
  `data/places/` and runs webtrees' own place import (the one behind Verwaltung → Ortsdaten →
  Importieren, "add and update") as an administrator (`tools/orte-import.php`); it prints
  "locations updated: n, locations added: m" and can be repeated.
- Docker Desktop sometimes mounts a module folder empty (after a restart, or after another
  container used the same folder): webtrees then runs without that module (menu entry gone,
  its pages redirect home). `make up` checks this (`make mounts-check`); the fix is
  `make down && make up`. It happens reliably when a second container mounts the same
  module folders and is removed again (even read-only): a throwaway test instance therefore
  gets copies of the modules (and of `data/`), never the repo's folders.
- Settings live in `data/webtrees.sqlite`, not in git. Prefer webtrees' CLI:
  `docker compose exec -T -u www-data webtrees php index.php <command>` (`site-setting`,
  `tree-setting`, `user`, `user-setting`, `user-tree-setting`, `list` for all). Module on/off has no
  CLI command: `update wt_module set status='enabled'|'disabled' where module_name=…` (back up first).

Settings made so far (2026-12-21), so they can be checked or redone:

| What | Where | Value |
|---|---|---|
| Login required | `wt_gedcom.private` (tree 1) | 1 |
| Nothing hidden from members | tree setting `HIDE_LIVE_PEOPLE`; `wt_default_resn` | 0; no rows for tree 1 (`RESN privacy` in records shows to members anyway, only `confidential` would hide) |
| No self-registration | site setting `USE_REGISTRATION_MODULE` | 0 |
| Default theme | site setting `THEME_DIR` | `_stammbuch_` |
| Disabled modules | `wt_module.status` | themes `webtrees clouds colors fab minimal xenea _jc-theme-justlight_ _webtrees-primer-theme_`; menus `trees-menu charts-menu lists-menu calendar-menu reports-menu search-menu clippings`; charts `ancestors_chart descendancy_chart hourglass_chart tree compact-chart fan_chart family_book_chart timeline_chart lifespans_chart pedigree_chart statistics_chart relationships_chart`; map `openstreetmap` (its tiles refuse webtrees' requests) |
| Enabled extra | `wt_module.status` | `esri-maps` (map tiles), the custom modules `_stammbuch_ _stammbaum_ _zahlen_ _personen_ _gedenktage_ _buch_ _aufgaben_` |
| Home page | `wt_block` (gedcom_id 1) | main column: `_zahlen_` only. The `_aufgaben_` block was removed on 2026-12-21 (`delete from wt_block where block_id = 32`): it pushed the page down; the Statistik block now shows two tasks itself |
| Person page sidebars | `wt_module.status` | `family_nav` (Familienlotse) and `descendancy` (Nachkommen) disabled 2026-12-21: the Families section and the Stammbaum show the same |
| Uploads | `wt_module.status` | `_dokumente_` enabled (2026-12-21, new modules start enabled); per account the user setting `dokumente_uploads` (written by the module) |
| Research tasks | `wt_module.status`; site setting `CUSTOM_GEDCOM_L_TAGS` | `_aufgaben_` enabled, webtrees' own `todo` block disabled (2026-12-21); GEDCOM-L tags on with `make gedcom-l` (idempotent) |
| Default language | tree setting `LANGUAGE` | `de` (2026-12-21, was `en-US`): `php index.php tree-setting familie LANGUAGE de`. It is what a visitor gets whose browser asks for none of the active languages; members keep the language of their account ("Mein Konto", reached from Account → "Sprache: …"). All 36 language modules stay enabled |
| Account `admin` | user-tree setting `gedcomid` | `I1` (the administrator's own person) |
| Family accounts | `user`, `user-tree-setting` | 3 members (2026-12-21), each `canedit edit`, linked to their own person, `TIMEZONE` Europe/Berlin; list with `user-list` |

## Accounts

Guests only get the login page (`wt_gedcom.private = 1`; webtrees 2.2.6 keeps "Besucher müssen
angemeldet sein" there, no longer in `wt_gedcom_setting`). One account per family member, linked
to their own person (user-tree setting `gedcomid`): the Stammbaum menu and the home page start from
`Tree::significantIndividual()`, which is the account's "Startperson" (`rootid`) if set, else that
linked person, else the tree's default, else the lowest XREF.

```sh
docker compose exec -T -u www-data webtrees php index.php user <login> --create --real-name="<Name>" --email=<mail>
docker compose exec -T -u www-data webtrees php index.php user-setting <login> verified 1
docker compose exec -T -u www-data webtrees php index.php user-setting <login> verified_by_admin 1
docker compose exec -T -u www-data webtrees php index.php user-tree-setting <login> familie gedcomid <XREF>
docker compose exec -T -u www-data webtrees php index.php user-tree-setting <login> familie canedit access
```

Family members get `canedit edit` (edits wait for approval, see "Suggestions"); never `accept` or
`admin`, and no `auto_accept`, or edits would go live unchecked. `access` = read only. Agents never
choose, type or store passwords: the user sets each one, e.g. with
`docker compose exec -T -u www-data webtrees php index.php user <login> --password=…` in their own
terminal (not with `!` in an agent session: the command prints the password, which would land in
the conversation), or in Verwaltung → Benutzer. Accounts are created with `-q` and no password, so
nobody knows the random one webtrees sets; they cannot sign in until the user sets one.

Invitations: `docs/einladung.md` is the e-mail template (placeholders only; the filled-in mails
are not kept in the repo, they contain personal data).

## Suggestions: how the family's edits get into the tree

The GEDCOM in the research repo is the only source of the data; webtrees shows it. Family members
edit in webtrees as usual (person page, "Bearbeiten"), but with the role `edit` every edit stays a
pending change (`wt_change`, status `pending`) and is a suggestion:

1. The pages show the accepted state. `GraphExtractor` builds records without pending edits and
   passes `pending` (`xrefs` with a suggestion, `mine` for the signed-in user): the Stammbaum person
   panel says "Deine Änderung wird geprüft" / "Eine Änderung wird geprüft", the home page lists the
   member's own waiting edits.
2. The research repo collects them with `make -C ../webtrees-theme-stammbuch pending` (JSON: id, time, xref,
   user, old and new GEDCOM of the record), checks each against sources, and builds the result into
   its GEDCOM; the member's statement itself becomes a source ("Mündliche Auskunft <Name>, <Datum>")
   with a fitting QUAY. Contradictions go into a NOTE, not silently into the data.
   The promise on the home page ("Jede Angabe hier ist mindestens einmal belegt, nichts ist
   erfunden") depends on this: every person and fact shown carries at least one SOUR.
3. It imports with `make tree-import GED=… MEDIA=… PENDING=done`. `tree-import` archives all pending
   changes to `backups/pending-<timestamp>.json` first and refuses without `PENDING=done` while any
   exist, because webtrees' import deletes them. Edits made between `make pending` and the import are
   in that archive; the research repo picks them up from there next time.

Notification: `make vorschlaege-melden` mails the administrators (webtrees' own mail settings,
`tools/vorschlaege-mail.php` in the container) when suggestions arrived since the last report
(`data/vorschlaege-gemeldet` keeps the highest reported change_id); silent when there are none, and
nothing is marked when the mail fails. Meant for cron on the server machine, e.g. every 30 minutes:
`*/30 * * * * cd <repo> && make vorschlaege-melden >> backups/vorschlaege.log 2>&1`.
Needs: SMTP set in Verwaltung → Website → E-Mail (the user enters the credentials; the container has
no sendmail) and a real e-mail address on the admin account (today `admin@example.com`).

## What is new ("Neu")

webtrees replaces the whole tree on every import and keeps no trace of what changed. So
`make tree-import` first compares the GEDCOM of the last import (`data/familie-import.ged`) with
the one coming in (`modules/personen/tools/updates.js`, tested) and notes per person and family
whether it is new or which facts were added or changed (not: tasks, change dates, a new child
alone). The notes pile up in `data/updates.json`, newest first, at most 2000; the file is part of
`make backup`. The People page shows them in the tab "Neu" (`…/personen#neu`), the home page the
three latest from the member's own tree (ancestors, everyone who descends from them, partner);
a member without a linked person sees the whole family's. People a member may not see are left
out. The first notes were made on 2026-12-21 from the GEDCOMs in `backups/`.

## Familienbücher

Each family member has their own book about their ancestry. The research repo writes it (see its
BUCH-PROMPT.md, "AUSGABE") and loads it here; webtrees only stores and shows it.

Interface (run from the research repo):

```sh
make -C ../webtrees-theme-stammbuch buch-import PERSON=I26 DIR=/abs/book-folder   # adds a new version
make -C ../webtrees-theme-stammbuch buch-liste                                     # JSON: person, versions (newest first), titel, erzeugt_am, stand
make -C ../webtrees-theme-stammbuch buch-entfernen PERSON=I26 FASSUNG=20261221-180000
```

`DIR` holds exactly:
- `meta.json` with `person` (xref, `I26` or `@I26@`, must equal `PERSON`), `titel`, `erzeugt_am`,
  `stand` (git commit of the research repo), `modell`;
- the chapters `NN-name.md` (`NN` two digits, optional letter: `02a-musterfeld.md`; lower case; the
  file names give the order). `00-…` is the research repo's working list and is not shown;
- `orte.geojson` (a FeatureCollection of points). Each point has `nummer` (the chapter number, a
  whole number), `name` (`"3 · Eichental 1902"`), `kapitel` (the chapter's file name,
  `"03-eichental.md"`) and `text` (one sentence). Older books have only `name`: their points show as
  plain dots with the name as tooltip;
- `bilder/` with `jpg jpeg png gif webp pdf`, no subfolders. Links in the chapters are relative to
  `DIR` (`![…](bilder/kb-1.jpg)`); every linked picture must exist.
Anything else (other files, symlinks, links leading out of `DIR`) makes the import stop with a
message naming the problem; nothing is written then. Each import becomes
`data/buecher/<PERSON>/<YYYYMMDD-HHMMSS>/` (UTC); older versions stay. The checks are
`modules/buch/tools/buch.js` (tested), run in a throwaway node container.

Who sees what (signed-in members only):
- a member sees the books of the person their account is linked to (`gedcomid`): menu
  "Mein Familienbuch" (only when one exists), newest version first, older ones selectable, ZIP
  download. Without a book: "Dein Buch ist noch nicht erstellt";
- managers (tree role manager, or admin) see every book: menu "Familienbücher" → "Alle
  Familienbücher", and the section "Familienbuch" on each person page with a book;
- nobody else sees someone else's book. It is a personal book, not a privacy rule; sharing with
  others is an open point.

In the book: `@I..@` and `@S..@` link to the person and source (webtrees' markdown renderer),
`K<n>` and `METHODIK` to the shared note with that REFN, pictures come from `bilder/`.
`data/buecher/` is part of `make backup`; `tree-import` does not touch it.

What the page makes of a chapter (the format: research repo, BUCH-PROMPT.md, steps 3 and 4):

```
# The miller of Eichental                        title: the chapter's entry in the contents
Eichental and Lindenberg, 1902–1910              where and when, set small under the title
Auf der Karte: Nr. 3 – Eichental, Lindenberg     becomes a link to the chapter's own map
…
![Caption in one sentence.](bilder/brief.png)    a picture alone in its paragraph: figure with caption
…
*Woher wir das wissen: K23, @S7@*                small and quiet at the end; the links stay
```

- "Karte" is the first entry of the book: every point as a marker with its chapter number,
  points at the same place as one marker with all their numbers (`2 · 7`); the popup has `name`,
  `text` and a link to the chapter; below the map a legend (number, chapter title, places). The
  map shows all points at once.
- Each chapter whose file name is the `kapitel` of at least one point gets a small map with just
  those points under its opening; a chapter without points gets none.
- The two marked lines are found by their first words (`Auf der Karte:`, `Woher wir das wissen`);
  place and map line may be one paragraph or two. Without them a chapter simply reads as text.
- Each chapter ends with "Weiterlesen: <next chapter>". Text runs about 65 characters a line.

`modules/buch/tests/demo-buch/` is a small book in this format with a made-up family: the tests
check it, and it is the book to look at the page with (`make buch-import PERSON=<xref>
DIR=$PWD/modules/buch/tests/demo-buch` on a test instance, never on the family's server).

## Aufgaben: research tasks for the family

The research repo writes tasks the family can do (letters to archives, certificates, photos,
questions, visits, reading) into its GEDCOM; `make tree-import` brings them here, the module
`_aufgaben_` (menu "Aufgaben", home-page block, section "Offene Aufgaben" on the person page,
"Meine Aufgaben" in the account menu) shows them. Members take a task over, write the letter, report
the result. A finished task shows the first line of its result (or of the reason it was not
possible) and the day it was done in the list, newest first; the line above the list counts the
open, free and done tasks. Every action is an ordinary webtrees edit, so a pending change (a suggestion) like
any other: `make pending` lists it, the research repo builds it into its GEDCOM. The module never
writes past that way, and refuses to act for an account with `auto_accept` (that would accept the
change at once). The server sends nothing: people send letters and e-mails themselves.

### Format (the research repo writes exactly this)

A task is a webtrees research task at the person (`INDI`) or family (`FAM`) it is about. webtrees'
own tags, then GEDCOM-L (switched on: `make gedcom-l`), our own only where neither has one. Values
are language-neutral; the pages translate them.

```
1 _TODO <title, one sentence>
2 _CAT archive | certificate | photo | ask | visit | read      kind (GEDCOM-L category)
2 _PRTY 0 … 8                    importance for the data model (GEDCOM-L): 0 high … 8 low
2 DATE <deadline>                optional (webtrees)
2 _COST <amount and currency>    optional, if known
2 NOTE <the text, sections below>
2 OBJE @O…@                      optional: templates or scans to enclose
2 _FOR @I…@                      optional, repeatable: the people the task is meant for
                                 (only they can do it, e.g. "ask your aunt"); see below
written by the family (through the module):
2 _WT_USER <user name>           who has the task (webtrees)
2 STAT open | completed          (GEDCOM-L)
2 _SENT <date>                   sent, waiting for an answer
2 _CDATE <date>                  completed on (GEDCOM-L)
2 DATA <result>                  what came of it (GEDCOM-L "the solution"); multi-line with CONT
2 _FAIL <reason>                 not possible, why; with STAT completed
2 _WAY <n>                       done by alternative n (missing: the first way)
2 OBJE @…@                       the answer's files the member uploaded (new media objects,
                                 pending; the files lie in data/media/aufgaben/)
```

Status, as the pages show it:

| Status | Tags |
|---|---|
| Frei (free) | no `STAT completed`, no `_WT_USER` |
| Übernommen (taken) | `_WT_USER`, no `_SENT`, no `STAT completed` |
| Wartet auf Antwort (waiting) | `_SENT`, no `STAT completed` |
| Erledigt (done) | `STAT completed` with `DATA` |
| Nicht möglich (not possible) | `STAT completed` with `_FAIL` |

Importance: `_PRTY` 0–2 "wichtig" (first in every list, filter chip), 3–5 medium (also when
missing), 6–8 "später". Within a group: importance, then deadline.

The NOTE: sections, each starting with its heading at the start of a line, the text after it on
the same and the following lines. `Warum:` (why it matters), `An:` (address lines and/or an
e-mail address), `Betreff:`, `Text:` (the finished letter, line breaks kept, may be in two
languages), `Beilegen:` (what to enclose), `Danach:` (what happens with the answer). Text before
the first heading is shown as an introduction. Alternatives: each `Alternativ: <name>` line starts
another way to the same information, with its own `An:`, `Betreff:`, `Text:`, `Beilegen:` (the
parts until the next `Alternativ:`; text right under the `Alternativ:` line introduces that way);
`Warum:` and `Danach:` always belong to the whole task. References like `@I12@` in the texts
become links to the person (keep them out of the letters: those go to archives). Notes for the
research itself (file paths, working notes) do not belong in the NOTE: the family reads it. Use
CONT for line breaks (CONC only splits long lines). Example with the demo family:

```
1 _TODO Taufeintrag von Anna Beispiel im Kirchenbuch Musterstadt anfragen
2 _CAT archive
2 _PRTY 1
2 DATE 31 JAN 2027
2 _COST etwa 15 EUR
2 NOTE Warum: Die Taufe fehlt; sie würde die Eltern belegen.
3 CONT An: Kirchenbuchamt Musterstadt
3 CONT Musterweg 1
3 CONT 12345 Musterstadt
3 CONT post@kirchenbuch.example
3 CONT Betreff: Taufeintrag Anna Beispiel, um 1890
3 CONT Text: Sehr geehrte Damen und Herren,
3 CONT
3 CONT ich suche den Taufeintrag von Anna Beispiel …
3 CONT Beilegen: Stammbaum-Auszug
3 CONT Danach: Scan hochladen, Taufdatum eintragen.
3 CONT Alternativ: Standesamt
3 CONT An: Standesamt Musterstadt
3 CONT standesamt@musterstadt.example
3 CONT Text: Guten Tag, …
```

### Suggestions for each member

The home page ("Was du für die Familie tun kannst") and the top of the Aufgaben page ("Für dich")
show only the tasks that fit the signed-in member; the full list stays visible to everyone. The
member is the person their account is linked to (user-tree setting `gedcomid`); without that
link there are no personal suggestions, only a hint to link the account. In this order, each
group important first (`_PRTY`), then by deadline:

1. **Taken over by them** (`_WT_USER`), whatever else applies.
2. **Meant for them:** the task has `2 _FOR @I…@` naming their person (one line per person, as
   many as needed). A task with `_FOR` is suggested **only** to those people; rule 3 does not
   apply to it. Use it for tasks only certain people can do (their own memories, their own
   papers, a relative only they know).
3. **Their lines:** the task is at a person (or a family with a parent) who is the member, an
   ancestor, a brother or sister of an ancestor, or a descendant of theirs. Descent only along
   child links (FAMC), not along `STAT DISPROVEN`, and people with `REFN WIDERLEGT` or
   `REFN HILFSPERSON` do not count (nor does anyone reached only through them).

The task view says why: "Warum für dich: deine Urgroßmutter" (the Stammbaum's kinship name) or
"An dich gerichtet". Logic: `linesOfMine()` and `personal()` in
`modules/aufgaben/resources/js/tasks.js` (tested with two accounts of the demo family).

### Checking before the import

```sh
make -C ../webtrees-theme-stammbuch aufgaben-check GED=/abs/familie-import.ged
```

lists every problem with record and line (`I12, line 3456: error: _CAT "archiv" is not one of …`)
and exits with 1 on errors. `make tree-import` runs it first and stops on errors, before anything
is copied. Errors: no title, `_CAT` missing or not one of the six kinds, `_PRTY` not 0–8, `STAT`
not `open`/`completed`, no `NOTE` or a `NOTE @N@` that does not exist, a letter (`Text:`) without an
address (`An:`), an `Alternativ:` without a name, a `_FOR` that is not `@I…@` or names no person in the file. Warnings: no `Warum:`, a `DATE` that is no GEDCOM
date, a title over 120 characters, an unknown tag (`_RESULT`: the result belongs in `DATA`).
The check: `modules/aufgaben/tools/check.js` (tested).

### Back into the research repo

The family's task changes arrive with `make pending` like every suggestion. They are actions, not
claims: status, user and dates (`_WT_USER STAT _SENT _CDATE _FAIL _WAY`) are taken over as they
are. The result (`DATA`) and uploaded answers are statements and get checked like any other
(source "Mündliche Auskunft …" or the uploaded document itself). Uploaded files are in
`data/media/aufgaben/` (named by date and random letters, no family data); `tree-import` keeps
them (`rsync` without delete). The tests: `modules/aufgaben/tests/` (JS: reading, status, groups,
lines, filters, letters; PHP: the GEDCOM each action writes).

## Dokumente: uploads from the family

Members upload certificates, photos and letters in the tab "Dokumente" of the Aufgaben page
(menu "Aufgaben"; also from a task with `_CAT photo` or `certificate`: its "Hochladen" opens the
tab for that task, `…/aufgaben#dokumente=<XREF>:<task id>`; the old address `/dokumente` leads
to the tab). Several files
at once, by drag and drop or, on a phone, from the gallery or the camera; files marked together
become one document (front and back). Per document, optional: people (picked by name, the
member's own lines first) and a few words "Was ist das?". Pictures are turned upright and shrunk
to 3000 px on the long side, a phone's HEIC becomes JPEG; PDFs stay as they are; at most 48 MB
per file. Everything is an ordinary webtrees change, so a pending one (a suggestion); the module
refuses accounts with `auto_accept`.

### Format (as the module writes it; the research repo reads it from `make pending`)

```
0 @X12@ OBJE                       one media object per document
1 FILE uploads/20261221-ab12cd34-1.jpg    one FILE per page or side, in data/media/uploads/
2 FORM jpg                          jpg | png | webp | gif | pdf
3 TYPE document
2 TITL <the member's words, or else the file's original name>
2 _SHA <sha-256 of the stored file>
1 FILE uploads/20261221-ab12cd34-2.jpg
...
1 _UPL 20261221-ab12cd34            the upload's key: day and random letters, also the files' names
2 _WT_USER <user name>              who uploaded it
2 DATE 21 DEC 2026                  when
2 _STAT unassigned                  only when the member chose nobody (see below)
```

Linked, each as its own pending change:
- to every person chosen: `1 OBJE @X12@` at that person;
- to the task it was uploaded for: `2 OBJE @X12@` under that `_TODO`;
- with neither: to the member's own person (`gedcomid`), and the media object carries
  `2 _STAT unassigned` under `_UPL`: "sort this, I could not".

The files lie in `data/media/uploads/` (no family data in the names); `tree-import` keeps them
(`rsync` without delete). The research repo takes the media objects and their links into its
GEDCOM: **keep the `1 _UPL` block** (key, user, date) and the FILE path, so "Meine Dokumente"
finds each upload after the import; move or rename a file only if necessary (then the `_SHA`
still finds it). Drop `_STAT unassigned` once the document is at the right people.

### What the member sees ("Meine Dokumente")

Each upload with a thumbnail and its state:

| State | When |
|---|---|
| Eingegangen (received) | still a pending change, or after the import not yet at a person or source, or still `_STAT unassigned` |
| Eingetragen (entered) | after an import: linked from a person (INDI) or a source (SOUR), not unassigned |
| Rückfrage (question back) | an open task with `_FOR` the member's person and `2 OBJE @X12@` (this upload): the research asks something; the state links to the task |

Each account remembers its uploads (keys and checksums) in the user setting
`dokumente_uploads`, which an import does not touch; the page finds the media objects by key
(the `_UPL` record or the file name) and, for uploads not found that way, by checksum. Code:
`modules/dokumente/` (`UploadGedcom.php` and `Picture.php` tested in PHP, `uploads.js` in node).

## Open points

- Hosting (decided 2026-12-21: Tailscale, not public; not set up yet). Every family member installs
  the Tailscale app. Plan: keep the container on 127.0.0.1:8082, publish it inside the tailnet with
  `tailscale serve --bg --https=443 http://127.0.0.1:8082` (HTTPS with a `*.ts.net` certificate),
  share only this machine with each member (Tailscale admin → Machines → Share, invitation by
  e-mail), set `BASE_URL` (and `WEBTREES_PORT` stays) in `.env` to `https://<machine>.<tailnet>.ts.net`
  and `make restart`, then check that links no longer point to localhost. Backups of `./data`
  (`make backup`) still need a routine and a place off this machine.
- The research export still writes `1 RESN privacy` on 155 people. Harmless for members (they see
  it), but the user wants nothing marked private; the research repo drops it.
- I129: its death `DATE` holds a note text; fix in the research GEDCOM.
- Not every record is sourced yet (27 people without any SOUR on 2026-12-21); the research repo
  closes that, the home-page promise depends on it.
- Cron for `make vorschlaege-melden` is not installed yet: it belongs on the machine the server is
  deployed to, after SMTP is set.
- Familienbücher: sharing a book with other members (not built), PDF download (later).
- Aufgaben, not built yet: a reminder mail when a task is taken over or its deadline passes, a
  release of costs before someone pays, dependencies between tasks (one waits for another).
