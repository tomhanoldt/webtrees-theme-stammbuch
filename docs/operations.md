# Operations

How any instance of this app is run and which formats it takes in. Written for agents without
session memory and for anyone who clones the app: everything about running an instance is here.
Rules: `CLAUDE.md`; how the modules work: `docs/architecture.md`. Notes about a particular
server (what was set there and when, its accounts, its open points) belong in `INSTANCE.md`, see
`INSTANCE.example.md`; that file is not in git.

The container is named after the compose project: `<project>-webtrees-1`, where the project is
`COMPOSE_PROJECT_NAME` from `.env` or, without it, `webtrees-theme-stammbuch`. Where this document
says "the container of this clone", that is the one `docker compose ps` shows in the clone's
folder; the port is `WEBTREES_PORT` in `.env`.

## A fresh instance

Another family gets its own clone: its own folder, its own `./data`, its own port.

```sh
git clone <this repo> <folder> && cd <folder>
make setup                    # .env from .env.example
$EDITOR .env                  # WT_PASS (the owner types it), WEBTREES_PORT, COMPOSE_PROJECT_NAME (below)
make up                       # first start: the image sets webtrees up, the administrator comes from WT_*
make configure TITLE="…"      # the tree `familie` and every setting the app needs; LANGUAGE=de unless given
make configure CHECK=1        # must say "Nothing to change."
make tree-import GED=<abs file> MEDIA=<abs dir>
```

- `.env`: the owner sets `WT_PASS` (agents never do) and a free `WEBTREES_PORT`. When another clone
  runs on the same machine, also `COMPOSE_PROJECT_NAME=stammbuch-<name>`: `docker-compose.yml`
  names its project `webtrees-theme-stammbuch`, so two clones would be one project and `make up` in
  one would replace the other's container.
- `make configure` makes the tree `familie` (the name `tree-import` loads into; `TITLE` is its
  title, "Familie" unless given, and is only changed later when `TITLE` is given) and sets the rows
  of the table below from "Login required" to "Default language". It creates no accounts and
  touches no passwords. What is wanted is plain data in `tools/Configuration.php` (tested);
  `tools/configure.php` compares it with the instance and changes what differs, one line per
  change, as an administrator and through webtrees' own services where it has them. It can be
  repeated: the second run says "Nothing to change." With `CHECK=1` it writes nothing (on SQLite
  the connection is set to read-only), lists what differs and ends with an error when something
  does. A module this webtrees does not have is listed under "To look at" and left alone.
  "Cannot read the database" right after `make up`: webtrees is still setting itself up; wait
  until the site answers.
- `make configure` was tried in throwaway containers on scratch copies: on a database made by
  webtrees' own setup steps (no tree, no module noted yet) and on a copy of an instance with
  settings changed back. **It has not yet been run on an instance started with `make up`**: at the
  first one, run `CHECK=1` before and after and open the home page (it shows "Familie in Zahlen"
  and nothing of webtrees' own blocks).
- Then, by hand: link the administrator's account to their own person and create the family's
  accounts ("Accounts"). SMTP, cron and hosting: "Suggestions" and "Open points".

## Running it

- Start/stop: `make up` / `make down` (the container of this clone, on 127.0.0.1 and the port in
  `.env`). Never start a second webtrees container on `./data` (the image rewrites `base_url` in
  `config.ini.php` on every start). After PHP edits `docker exec <container> apache2ctl graceful`
  (opcache), with the container of this clone.
- Hosting is not part of the app: the container listens on 127.0.0.1 only, and webtrees builds
  every link from `http://localhost:<port>`. To reach an instance from other devices, something
  has to publish it (a VPN, a reverse proxy), and the links need the address it is reached by:
  set `BASE_URL` in `.env` to that address and `make restart`.
- **Back up before every change to the data**: `make backup` copies `./data` to
  `backups/data-<timestamp>` (git-ignored). Restore = stop, copy the folder back, start. Only the
  newest five copies stay (`KEEP=<number>` for another limit): every import makes one, and they are
  the one thing here that grows without end. Nothing else in `backups/` is removed.
- **Moving to another computer** needs no dump and no tool: the database is one file in `data/`.
  `make down`, copy the whole folder (not a clone: `data/`, `.env` and `INSTANCE.md` are not in git),
  `make up` on the new machine. The research folder's side of it: the framework's
  `knowledge/MOVING.md`.
- Data: the research repo (`../research`) owns the GEDCOM. It builds GEDCOM and media and runs
  `make -C ../webtrees-theme-stammbuch tree-import GED=<file> MEDIA=<dir>`. A re-import replaces the tree's
  records and deletes webtrees' pending changes; settings, accounts and modules stay (they live in
  the database, not in the GEDCOM). See "Suggestions" for how the family's edits get in.
  webtrees' CLI runs without a user and cannot see a tree that requires login, so `tree-import`
  runs webtrees' own import as an administrator (`tools/tree-import.php`); the tree stays private.
  Place data (coordinates for the maps): `make places-import GEOJSON=<abs file>` copies it to
  `data/places/` and runs webtrees' own place import (the one behind Verwaltung → Ortsdaten →
  Importieren, "add and update") as an administrator (`tools/places-import.php`); it prints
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

### Settings made by `make configure`

What an instance is set to and where each setting lives, so it can be checked or redone.
`make configure` sets the rows from "Login required" to "Default language" (the list it works
from: `tools/Configuration.php`); `make configure CHECK=1` shows what differs and writes nothing.
The last two rows are made by hand ("Accounts"):

| What | Where | Value |
|---|---|---|
| Login required | `wt_gedcom.private` (tree 1) | 1 |
| Nothing hidden from members | tree setting `HIDE_LIVE_PEOPLE`; `wt_default_resn` | 0; no rows for tree 1 (`RESN privacy` in records shows to members anyway, only `confidential` would hide) |
| No self-registration | site setting `USE_REGISTRATION_MODULE` | 0 |
| Default theme | site setting `THEME_DIR` | `_stammbuch_` |
| Disabled modules | `wt_module.status` | themes `webtrees clouds colors fab minimal xenea`; menus `trees-menu charts-menu lists-menu calendar-menu reports-menu search-menu clippings`; charts `ancestors_chart descendancy_chart hourglass_chart tree compact-chart fan_chart family_book_chart timeline_chart lifespans_chart pedigree_chart statistics_chart relationships_chart`; map `openstreetmap` (its tiles refuse webtrees' requests). Rows of other themes an instance may still have (installed once, now gone) are not named by `make configure` |
| Enabled extra | `wt_module.status` | `esri-maps` (map tiles), the custom modules `_stammbuch_ _stammbaum_ _zahlen_ _personen_ _gedenktage_ _aufgaben_`; `_dokumente_` and `_geschichten_` follow below |
| Home page | `wt_block` (gedcom_id of the tree) | main column: `_zahlen_` only, side column empty. There is no `_aufgaben_` block on the home page: it pushed the page down; the Statistik block shows two tasks itself |
| Person page sidebars | `wt_module.status` | `family_nav` (Familienlotse) and `descendancy` (Nachkommen) disabled: the Families section and the Stammbaum show the same |
| Uploads | `wt_module.status` | `_dokumente_` enabled (new modules start enabled); per account the user setting `dokumente_uploads` (written by the module) |
| Stories | `wt_module.status` | `_geschichten_` enabled (new modules start enabled; its menu entry shows only once stories are loaded) |
| Research tasks | `wt_module.status`; site setting `CUSTOM_GEDCOM_L_TAGS` | `_aufgaben_` enabled, webtrees' own `todo` block disabled; GEDCOM-L tags on with `make gedcom-l` (idempotent) |
| Default language | site setting `LANGUAGE` | `de`. It is what a visitor gets whose browser asks for none of webtrees' languages; members keep the language of their account ("Mein Konto", reached from Account → "Sprache: …"). All language modules stay enabled. The tree setting `LANGUAGE` does nothing: webtrees 2.2.6 reads only the site setting (its `Migration45` calls the tree setting "no longer used") |
| Account `admin` | user-tree setting `gedcomid` | the administrator's own person (by hand) |
| Family accounts | `user`, `user-tree-setting` | one per member (by hand), each `canedit edit`, linked to their own person, `TIMEZONE` Europe/Berlin; list with `user-list` |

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

Notification: `make suggestions-notify` mails the administrators (webtrees' own mail settings,
`tools/suggestions-mail.php` in the container) when suggestions arrived since the last report
(`data/vorschlaege-gemeldet` keeps the highest reported change_id); silent when there are none, and
nothing is marked when the mail fails. Meant for cron on the server machine, e.g. every 30 minutes:
`*/30 * * * * cd <repo> && make suggestions-notify >> backups/vorschlaege.log 2>&1`.
Needs: SMTP set in Verwaltung → Website → E-Mail (the user enters the credentials; the container has
no sendmail) and a real e-mail address on the admin account (not the `admin@example.com` of
`.env.example`).

## What is new ("Neu")

webtrees replaces the whole tree on every import and keeps no trace of what changed. So
`make tree-import` first compares the GEDCOM of the last import (`data/familie-import.ged`) with
the one coming in (`modules/personen/tools/updates.js`, tested) and notes per person and family
whether it is new or which facts were added or changed (not: tasks, change dates, a new child
alone). The notes pile up in `data/updates.json`, newest first, at most 2000; the file is part of
`make backup`. The People page shows them in the tab "Neu" (`…/personen#neu`), the home page the
three latest from the member's own tree (ancestors, everyone who descends from them, partner);
a member without a linked person sees the whole family's. People a member may not see are left
out.

## Geschichten

Single stories of 300 to 1200 words, each one scene or question, anchored at people, at links
between people, at family lines, places and a span of years. The research repo writes them and
loads them here. webtrees only stores and shows them: an index with filters, a time line and a
map (menu "Geschichten", only once stories are loaded) and a page per story.

Interface (run from the research repo):

```sh
make -C ../webtrees-theme-stammbuch stories-check DIR=/abs/stories-folder    # checks only
make -C ../webtrees-theme-stammbuch stories-import DIR=/abs/stories-folder   # replaces all stories
```

There are no versions: an import replaces everything. The folder is checked and copied to
`data/geschichten.neu/`, then takes the place of `data/geschichten/` in one step; a folder that
fails the check changes nothing. The checks are `modules/geschichten/tools/geschichten.js`
(tested), run in a throwaway node container.

### Format (the research repo writes exactly this)

`DIR` holds exactly:
- `geschichten.json`, a list with one entry per story (below);
- optionally `epochen.json` (the times the stories name) and `lexikon.json` (words explained),
  both below under "Epochs, pictures of a time, the lexicon";
- `texte/<schluessel>.html`, the text of each story as HTML (below), and
  `texte/<schluessel>.<code>.html` for each translation a story names (below under "A story in
  more than one language"), no other texts;
- `bilder/` with `jpg jpeg png gif webp pdf`, no subfolders.
Anything else (other files, symlinks, a text without a story, a picture or link in a text that
is not `bilder/<name>`, `http(s):`, `mailto:`, `#…`, `G:<schluessel>` of a story in the folder
or `L:<schluessel>` of a word in `lexikon.json`) makes the import stop with a message.

One entry of `geschichten.json`:

```json
{
  "schluessel": "die-muehle",
  "titel": "The mill at the brook", "untertitel": "A purchase in March",
  "art": "szene",
  "warum": ["WENDE", "MENSCH"],
  "grundlage": "gemischt",
  "erinnert_von": ["S80"], "herkunft": "So Anna tells it.",
  "gewicht": 2,
  "personen": [{"id": "I21", "rolle": "haupt"}, {"id": "I22", "rolle": "neben"}, {"id": "I25", "rolle": "genannt"}],
  "kanten": ["I21>I16", "I21=I22"],
  "familien": ["F10"], "linien": ["Becker"],
  "orte": [{"ort": "eichental", "name": "Eichental", "land": "Nordland", "region": "Talkreis", "jahr": 1902, "text": "The mill.", "lat": 51.93, "lon": 11.74}],
  "zeit": {"von": "1902-03", "bis": "1910", "von_jahr": 1902, "bis_jahr": 1910},
  "epochen": ["Kaiserreich"],
  "belege": ["K86", "S7"],
  "quellen": [{"titel": "A book about the time", "url": "https://example.org/book"}],
  "verwandt": ["das-haus", "der-weg"],
  "bild": {"datei": "bilder/brief.png", "text": "The first page of the letter."},
  "kurz": "Three or four sentences.",
  "woerter": 850, "status": "fertig", "stand": "<git commit>",
  "text": "texte/die-muehle.html",
  "sprache": "de",
  "sprachen": {"en": {"titel": "The mill at the brook", "text": "texte/die-muehle.en.html"}}
}
```

| Field | Needed | Meaning |
|---|---|---|
| `schluessel` | yes | lower-case words with hyphens, unique; names the text file and the address of the story |
| `titel`, `untertitel` | title yes | shown on the tile and above the text |
| `art` | yes | `szene` `leben` `muster` `ort` `zeit` `raetsel` `legende` |
| `grundlage` | yes | `belegt` `erschlossen` `erinnert` `ueberliefert` `gemischt`: how we know |
| `herkunft` | | one sentence on how the story came to us; shown quietly under the title and as the tooltip of the tile's sign |
| `erinnert_von`, `belege` | | ids: a REFN of a shared note (`K86`, as the chains) or a record (`S7`); listed beside the text as "Erzählt von" and "Belegt durch" |
| `gewicht` | | `1`, `2` or `3`; the order "Nach Gewicht" puts 3 first (taken to mean: the heavier, the more important). Default 1 |
| `personen` | yes (may be empty) | `id` without `@`, `rolle` `haupt` `neben` `genannt` |
| `kanten` | | links the story is about: `parent>child`, `husband=wife` (for the tree, see below) |
| `familien`, `linien` | | lists; the lines are a filter of the index |
| `epochen` | | the times the story happens in, as names. With `epochen.json` in the folder only names from it. A filter of the index; on the story's page each leads to the stories of that time |
| `quellen` | | general sources, `titel` and `url` (`http(s)://`): listed beside the text under "Zum Nachlesen" |
| `orte` | | `ort` (key of the spot), `name` (what readers see; the place filter and the place pages go by it, so several spots with one name are one choice), optional `land` and `region` (the country and, inside it, the state or province, as readers call them; no `region` without `land`. They group the place filter: the country with the most places is listed by its regions, every other country as one group, places without `land` last under "Weitere Orte"), optional `jahr`, `text`, and `lat` with `lon` (both or neither; without them the place is listed but not on the map) |
| `zeit` | | `von_jahr`, `bis_jahr` as numbers place the story on the time line; `von`/`bis` are kept as written. Without `zeit` a story is in the index but not on the time line |
| `verwandt` | | keys of other stories of the folder (not the story itself, none twice), in the order to offer them: "Weiterlesen" under the text shows them all as tiles, the story's box in the Stammbaum the first three. A reader only gets those they may read |
| `bild` | | `datei` (`bilder/<name>`) and `text`: the tile's picture, and the first picture of the story unless the text shows it anyway |
| `kurz` | | shown on tiles without a picture |
| `woerter` | | becomes "etwa n Min." (200 words a minute) |
| `status` | yes | `fertig` is shown to members; `entwurf` and `veraltet` only to managers, with a label |
| `stand` | | the research repo's commit, shown to managers |
| `warum` | | the research repo's own reasons; checked, not shown |
| `text` | yes | must be `texte/<schluessel>.html` |
| `sprache` | with `sprachen` | the language the story is written in, as webtrees writes its languages: `de`, `en-GB`, `pt-BR` |
| `sprachen` | | the story's translations, by the code of their language (below) |

The text is HTML as a markdown renderer writes it. What reaches the page is what
`modules/geschichten/StoryHtml.php` lets through (tested): the tags of running prose (`p`, `h2` to
`h4`, `em`, `strong`, `blockquote`, lists, tables, `a`, `img`, `figure`, `figcaption`, `sup`, `sub`,
`code`, `pre`, `hr`, `br`, `div`, `span` and a few more), links to the web (`http(s):`, `mailto:`),
links inside the text (`#…`), links to other stories (below), pictures and documents from
`bilder/`, and a video of YouTube or Vimeo: a link marked as one,
`<figure><a class="video" href="https://www.youtube.com/watch?v=<id>">what it shows</a></figure>`
(also `https://youtu.be/<id>`, `https://vimeo.com/<number>` and, for a video not listed on Vimeo,
`https://vimeo.com/<number>/<key>`), becomes a tile the reader can play in place; nothing is loaded
from YouTube or Vimeo before that click. A link marked so that is no such video stays an ordinary
link.
Scripts, styles, frames and
forms go with all they hold; unknown tags go, their words stay; no other attribute survives. The
title is the page's: a heading at the very top of a text is dropped, later `h1` become `h2`.
`@I21@` becomes the person's name and link (a protected person: the name webtrees gives, no
link), `K<n>` and the mark of a paper of the research (a word in capitals of six letters or more, the name
of its file: `METHODIK`, `METHODS`, `TIME-PICTURES`) link to the shared note with that REFN, a picture alone in its
paragraph becomes a figure with its `alt` text as the caption, footnotes (`class="footnotes"`,
`footnote-ref`, `footnote-backref`) are set small at the end.

A story leads to another with `<a href="G:<schluessel>">words</a>`: `G:` and the key, nothing
after it. On the page it is a link to that story. For a reader who may not read that story (a
draft, a protected main person) the link is taken away and its words stay.

In the GEDCOM the research repo also writes a shared note per story (`0 @N…@ NOTE` with
`1 REFN G:<schluessel>`, linked at the people and families), so a story shows at its people even
without these pages.

### A story in more than one language

A story is written in one language and may carry translations. The original says which language
it is in (`sprache`), each translation is an entry of `sprachen` under the code of its language:

```json
"sprache": "de",
"sprachen": {
  "en": {
    "titel": "The mill at the brook", "untertitel": "A purchase in March",
    "herkunft": "So Anna tells it.", "kurz": "Three or four sentences.", "woerter": 790,
    "text": "texte/die-muehle.en.html",
    "bild": {"text": "The first page of the letter."},
    "orte": [{"ort": "eichental", "text": "The mill."}]
  }
}
```

A translation carries the words of a story and nothing else: `titel` and `text`
(`texte/<schluessel>.<code>.html`, HTML under the same rules as the story's own text) are needed;
`untertitel`, `herkunft`, `kurz`, `woerter`, the caption of the story's picture (`bild.text`) and
the notes at its places (`orte`: `ort` of a place the story has, `text`, and `jahr` where the
story names that place more than once) may follow. What a
translation leaves out is shown as the original has it. Everything a story is anchored at
(people, links, places, time, epochs, sources, the picture itself, `status`) is the story's and
the same in every language; the check refuses any other field in a translation, a code that is
none, the original's own language among the translations, and a text file in another language
that no story names. Epochs, the lexicon and the names of places are not translated.

What a reader gets:
- Everywhere stories are shown (index, tiles, a person, a family, a place, the Stammbaum, the
  lexicon) a story appears in the language the reader has chosen for the pages (Account,
  language), when it has that version: first the same language and region (`en-GB`), then the
  language as such (`en`), then another region of it (`en-US`). Without such a version the story
  is shown as it was written. Nothing is mixed on purpose: only where a translation leaves a
  field out does the original's stand in.
- A story's page lists its languages in its head, the original first, as chips with a small flag
  and the language's name in its own words; the one shown is marked. A chip leads to that
  version (`?sprache=<code>`), whatever language the pages are in. A code the story has no
  version for shows the story as the reader's language decides. A flag stands for a language,
  not for a country (`modules/geschichten/LanguageFlag.php` draws German, English and Spanish;
  any other language is listed by its name alone).
- The story's own words are marked with their language (`lang`), so a screen reader pronounces
  them right. The shared note of a story in the tree (`REFN G:<schluessel>`) stays the original.

### Epochs, pictures of a time, the lexicon

The stories also teach what the times were like. Three things carry that, all optional.

`epochen.json`, the times the stories name:

```json
[{"schluessel": "kaiserreich", "name": "Kaiserreich", "von": 1871, "bis": 1918, "region": "Nordland", "kurz": "One sentence."}]
```

`schluessel` and `name` are unique, `von` and `bis` are years (`von` first), `region` and `kurz`
may be left out. On the index the epochs that a story names lie as bands above the time line,
overlapping ones in rows of their own; a band, or the field "Welche Zeit?", narrows to the
stories of that time (`?epoche=<name>`). A band carries its name and wears the colour of its
`region`, with a legend above: the regions in the order of the alphabet get the first eight
colours, a ninth region and an epoch without region the theme's plain tint. Eight colours are
what eyes can tell apart, so the fewer regions the epochs name, the better the line reads. With fewer than two regions no colours are used.

A picture of a time ("Zeitbild") is an entry of `geschichten.json` with `"art": "zeit"` and at
least one epoch: it tells an epoch, not one family's story (its people usually only `genannt`).
It is shown when a story that is shown names one of its epochs, whatever else narrows the
stories ("Meine Geschichten" too); "Zeitbilder" switches them off (`?zeitbilder=0`). In the order
to read, it stands right before the first story of its epochs. Its tile wears the colour of its
epoch's region.
An entry with `"art": "zeit"` and no epoch is a story like any other.

`lexikon.json`, the words explained:

```json
[{"schluessel": "vollspaenner", "begriff": "Vollspänner", "varianten": ["Vollspänner", "Vollspännerin"],
  "text": "<p>…</p>", "epoche": ["kaiserreich"], "region": "Nordland",
  "quellen": [{"titel": "A dictionary", "url": "https://example.org/w"}], "geschichten": ["die-muehle"]}]
```

`schluessel` (unique), `begriff` and `text` are needed; `text` is HTML under the same rules as a
story's text. `epoche` are keys of `epochen.json`, `geschichten` keys of stories (a reader only
sees those they may read), `quellen` as in a story. A text marks a word with
`<a href="L:<schluessel>">word</a>`: `L:` and the key, nothing after it (the research repo marks
the first time a word comes up in a story). The page underlines the word quietly; pointing at it
or tapping it opens a note with the word, its explanation and "Im Lexikon". On paper the words
are plain and what they mean is a list at the story's end. A key the lexicon does not have
(only possible without the check): the link goes, the word stays. With a lexicon the stories
have two tabs, "Geschichten" and "Lexikon": every word in the order of the alphabet, a search
that also finds `varianten`, the sources and the stories each word comes up in.

An occupation at a person (`INDI:OCCU`) is explained too: where its text has a word of the
lexicon (`begriff` or one of `varianten`, as a whole word, upper or lower case), the word is
marked wherever webtrees shows the occupation, and on the person's page it opens the same note.
So `varianten` should hold the forms that occur in the tree's occupations.

### Where the stories show

- "Geschichten" in the menu: the index, and from there each story's page.
- "Meine Geschichten" on the index: a member with a person in the tree (the account's "Person im
  Stammbaum") starts with the stories that have one of their own people at the centre or beside
  it (`haupt`, `neben`): the member, ancestors and their brothers and sisters, partner,
  descendants, as the Stammbaum draws the tree with "Geschwister" on. "Alle Geschichten" shows
  every story (`?alle=1`). The switch is not there for a member without a person, and when it
  would not narrow anything. Nothing for this comes from the research repo.
- Reading one after the other: the stories shown have a number, their place in the order of time
  (the year a story begins; of one year the weightier first; stories without years last). "Von
  vorn lesen" opens the first; under each story "Zurück" and "Weiter" lead through that order.
  The address of a story carries the filters, so the order is that of the stories chosen; a
  story reached from elsewhere stands among all stories. The index has a map of all places of
  the stories shown, each pin with the numbers of its stories.
- A tile shows a story's picture (`bild`, its `text` as the picture's description and tooltip)
  and its opening (`kurz`), both whenever they are there; so do the sections at a person, a
  family and a place, and "Weiterlesen".
- A picture in a story (and in a word's explanation) opens large with a click: the site's
  viewer, where it can be enlarged, moved and saved; the pictures of one story are turned like
  pages (`docs/architecture.md`, the theme).
- Print: "Drucken / als PDF speichern" on a story's page opens the browser's print dialog; on
  paper there is the title, subtitle, where the story comes from, the text with its pictures
  and captions, its places as a list and the titles to read on with, nothing else. There is no
  print of several stories.
- Stammbaum, in both views: a person at the centre of stories (`haupt`) carries a small counter,
  a line some story is about (`kanten`) a dot. A click on either opens the person's details at
  the section "Geschichten"; a click on a story there shows it on the map, a second click opens
  its page. The list column has a field to choose a story; `?geschichte=<schluessel>` in the
  address does the same (the story page's "Im Baum zeigen" uses it).
- A story on the map: its main people full, those beside them (`neben`) half, everyone else pale;
  the links it names in the accent, links between two of its people as usual, all others pale; a
  band on the time ruler for `von_jahr` to `bis_jahr`; a box with the title (leading to the story),
  a small map of its places and "Weiterlesen": up to three related stories (`verwandt`), each
  putting that story on the map instead. The camera takes in the story's people; the anchor stays.
  "Geschwister" and "Umfeld" work as ever; the story's people, the ends of its links and the way
  from the anchor to each of them are on the map whatever the switches say. Esc, the
  box's cross or "back to the anchor" leave the story, and the address loses `?geschichte=`.
- Person page: the section "Geschichten" with the stories the person is at the centre of
  (picture, title, subtitle, `kurz`) and "Kommt auch vor in" for the others (beside someone,
  mentioned, or an end of a link). Without stories there is no section.
- Family page: the stories that name the family (`familien`), its couple (`a=b`) or a link from
  one of its parents to one of its children (`a>b`).
- Place page (webtrees' place hierarchy): the stories with a place of that name (`orte[].name`
  equal to the place's own name without its region, upper and lower case ignored).

### Who sees what (signed-in members only)

- Every member reads every story with `status` `fertig`; managers also see drafts and outdated
  ones, labelled, and the research state (`stand`).
- The access level an administrator sets for the menu entry "Geschichten" (control panel,
  modules, menus) holds for every way to the stories: the pages, the pictures, the lexicon, and
  what the tree, a person, a family, a place and an occupation show of them.
- A story is, for a member, not there when the member may not see someone it is about (`haupt`)
  or someone who is part of what it tells (`neben`): not in the index, not as a page, not as
  something to read on with, and its pictures are not served. The tree's privacy rules decide,
  also for managers. The same holds when an entry of `personen` cannot be read (the check
  refuses such a folder; this is the second lock).
- Protected people who are only mentioned (`genannt`) are left out of the lists, with the links
  (`kanten`) that lead to protected people. The text itself is the research repo's: it must not
  tell what the tree protects (`@I21@` in a text becomes the name webtrees gives, a name written
  out stays as written).
- Pictures come only from `bilder/` and only when a story the member may read shows them, or a
  word of the lexicon. A member's browser keeps a picture for an hour.
- What comes from the research repo is treated as text that may contain anything: the texts go
  through `StoryHtml` (an allow-list of tags and attributes), every other field reaches the page
  as text, never as HTML (`make test` holds the scripts to that). The import checks the copy it
  made, not the folder it was shown, follows no links, and runs without network.

`modules/geschichten/tests/demo-geschichten/` holds ten stories in this format about the made-up
family of `docs/screenshots/` (one of them also in English and Spanish): the tests check them, and they are the stories to look at the
pages with (`make stories-import DIR=$PWD/modules/geschichten/tests/demo-geschichten` on a
test instance, never on a server in use). `data/geschichten/` is part of `make backup`;
`tree-import` does not touch it.

### A video at a person

A video of YouTube or Vimeo belongs to a person as any picture does: a media object whose file is
the video's address, linked from the person (or one of their events).

```
0 @M12@ OBJE
1 FILE https://www.youtube.com/watch?v=<id>     or https://youtu.be/<id>, https://vimeo.com/<number>[/<key>]
2 FORM
3 TYPE video
2 TITL What the video shows
```

It appears among the person's pictures (Stammbaum details, Personen "Bilder") as a tile with a
play button and is played over the page when clicked; until then nothing is loaded from its host.
There is no file to copy to `data/media/`. Any other web address as a file stays a link.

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
2 _UPDT <date>                   the day of the last action on the task, whichever it was (taken over,
                                 sent, done, not possible, released, opened again): the pages say
                                 since when a task stands as it does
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
become links to the person (keep them out of the letters: those go to archives). The headings are
written in the family's language: the German ones named here, the English ones (`Why:`, `To:`,
`Subject:`, `Text:`, `Enclose:`, `Afterwards:`, `Alternative:`) or the Spanish ones (`Por qué:`,
`Para:`, `Asunto:`, `Texto:`, `Adjuntar:`, `Después:`, `Alternativa:`), as the research tools'
language pack has them ("Format words"). A note is read in one language, the one most of its
headings are in: a line of a letter that begins like another language's heading stays a line of
the letter. Notes for the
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

The home page ("Was du für die Familie tun kannst", the first two) and the top of the Aufgaben
page ("Für dich") put a few tasks before the signed-in member: what is theirs (rules 1 and 2,
all of it), and when that is fewer than three, free tasks fill up to three: the most important
first (`_PRTY`), of equal importance those of the member's lines (rule 3), then by deadline. A
task shown there is not in the list below again; that list has every other task, for everyone.
The member is the person their account is linked to (user-tree setting `gedcomid`); without
that link rule 3 cannot apply, and a hint says to link the account.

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
make -C ../webtrees-theme-stammbuch tasks-check GED=/abs/familie-import.ged
```

lists every problem with record and line (`I12, line 3456: error: _CAT "archiv" is not one of …`)
and exits with 1 on errors. `make tree-import` runs it first and stops on errors, before anything
is copied. Errors: no title, `_CAT` missing or not one of the six kinds, `_PRTY` not 0–8, `STAT`
not `open`/`completed`, no `NOTE` or a `NOTE @N@` that does not exist, a letter (`Text:`) without an
address (`An:`), an `Alternativ:` without a name, a `_FOR` that is not `@I…@` or names no person in the file. Warnings: no `Warum:`, a `DATE` that is no GEDCOM
date, a title over 120 characters, an unknown tag (`_RESULT`: the result belongs in `DATA`), a letter
of more than 400 characters without an empty line (a letter is plain text and is read as written:
paragraphs, and a list with "- " where several things are named).
The check: `modules/aufgaben/tools/check.js` (tested).

### Back into the research repo

The family's task changes arrive with `make pending` like every suggestion. They are actions, not
claims: status, user and dates (`_WT_USER STAT _SENT _CDATE _FAIL _WAY _UPDT`) are taken over as they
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

## A static export: the app for one person, without a server

`make export` turns the running instance into a folder that is the app for one person: opened by
a double click on its `index.html`, without a server and without an account. It is for a relative
who should be able to walk through their part of the tree: the tree in its three views, the
people with pictures, anniversaries and statistics, the stories with the lexicon, every person's
own page, the list of tasks. What needs a server is not in it: an account, taking a task,
uploading, suggesting a change. A map needs a connection for its pictures of the land; without
one it shows a plain map of borders, coasts and large rivers with the places by name. The
specification, with what was decided and why:
`docs/specs/static-export.md`; how it works: `docs/architecture.md`, "The static export".

```
make export PERSON=I12 OUT=/abs/folder                    # the folder
make export PERSON=I12 OUT=/abs/folder ZIP=1              # and /abs/folder.zip, to pass on as one file
make export PERSON=I12 OUT=/abs/folder ZIP=1 PASSWORD=1   # the zip locked; its password in /abs/folder-passwort.txt
make export PERSON=I12 OUT=/abs/folder CONTACT=name@example.org   # whom its readers write to
make export PERSON=I12 OUT=/abs/folder LANGUAGE=es TITLE="Familia Ejemplo"   # read in Spanish, under a title in that language
make export PERSON=I12 OUT=/abs/folder SCOPE=kin         # one branch: only the person's relatives
make export PERSON=I12 OUT=/abs/folder WIDTH=1024 WIDTH_EVIDENCE=1600   # the widths of the pictures (these are the ones without saying)
```

- **What it is called.** The folder is `OUT` with the day and the commit of the app added:
  `/abs/folder-2026-12-28-9870a23` (and `….zip`, `…-passwort.txt`). An export made while the app's
  folder held changes that were not committed says so: `…-9870a23-dirty`. The same day and commit
  stand at the foot of every page and in the head of the GEDCOM (`1 DATE`, `2 VERS`), so an export
  that was renamed or passed on still says when and by what it was made.
- **Who is in it.** Everyone `PERSON` can reach over family links (parents, children, partners,
  and on from each of those), the living in full, as a member of the family sees them. Whoever is
  not connected to them has no record in it: no page, no list, no search, no data, no GEDCOM
  record. Where a text someone wrote (a story, a note, what a task says) names such a person by
  their record (`@I12@`), their name stands there as words, without a link. The command says how
  many people are in and how many are left out.
- **One branch (`SCOPE=kin`).** A family is several families joined by marriages, and "everyone
  `PERSON` can reach" follows every marriage into the next family: in a large tree that is nearly
  everybody. `SCOPE=kin` gives the export of one branch instead: the person's relatives by blood
  (their ancestors and everyone who descends from one of those: brothers and sisters, uncles and
  aunts, cousins, their own children) and the partner of each of them. A partner's own parents,
  brothers and sisters are that partner's relatives and are not in it; a descent the research has
  disproven (`2 STAT disproven` under the `FAMC`) makes nobody a relative. Two things follow.
  A story is in an export only if everyone at its centre and beside it (`rolle: haupt`, `neben`)
  is: a story that gathers people of several lines is missing from the export of each single
  line, which is why a story stands on one line (the research's rule "one strand per story").
  And someone outside who is named in a text is still named, as words: the export of a branch
  hides the records of the other branches, not every mention of their people.
- **What it leaves alone.** The database: nothing is written, no account is made. Where somebody
  else is writing at that moment (an import, a reader), the export waits and goes on. Where an
  import replaces the tree or the stories while it runs, its pages would not show one state: it
  notices at its end (it compares the tree's records and the stories' files with what they were
  at its start), says so and hands nothing over. Run it again when the import is through. The folder
  must be empty or not there, and it must not be inside a repository: an export is the family's data.
- **It checks itself.** Besides the last look at every file (nothing names the instance, nothing
  points at a record left out) and the comparison of the tree before and after, an export makes
  some of its pages a second time in another order and compares them: "Checked: … come out the
  same". If it says instead that a page comes out differently, pages of the export may show what
  belongs to another page; nothing is handed over then, and the cause is something webtrees
  keeps from one page to the next (`docs/architecture.md`, "The static export").
- **A person's own page** is webtrees' page of them: facts, relatives, stories, sources, notes, the
  evidence, places. Research tasks are not on it (they have their own page): not among the facts
  and not among the notes, and where a person's only notes were those of tasks, the page has no
  notes section.
- **Accounts are not in it.** A task that somebody has taken says that it is taken, not by whom.
  A change that waits to be checked is not shown: an export is the tree as it is accepted.
- **Whom its readers write to** is said with `CONTACT`: then a task's page offers "Aufgabe abgeben"
  and "Weitere Informationen", and the foot of every page "Weitere Informationen". Each opens the
  reader's own mail program with a mail to that address, the task named in it; the page itself
  sends nothing. The address stands in every page of the export: give one that may be passed on
  with it. Without `CONTACT` the pages offer no way to write.
- **Pictures** are reduced for looking at (WebP, upright, without what a camera noted): 1600
  pixels wide at most when they serve as evidence (they hang at a source or under a citation, or
  belong to a story), 1024 otherwise. The originals stay with the instance. A picture that cannot
  be read is left out, and the command names it.
- **The GEDCOM** of the exported part lies in the folder as `familie.ged` and is offered at the foot
  of every page: for a relative who wants to go on with the data in a program of their own.
- **The password** of a locked zip is drawn at random by the command and written to a file beside
  the zip that only its owner can read. It is never printed. It is the zip format's simple
  password, which every system opens by a double click: it keeps the file from whoever comes
  across it, not from someone who sets out to break it. Send the password by another way than
  the zip.
- **The language** of an export is one: the one the instance shows to someone who has chosen none,
  or the one named with `LANGUAGE` (a language webtrees has switched on; the app's own texts exist
  in English, German and Spanish). The app's words and webtrees' come in that language; what the
  family wrote (notes, tasks, sources) stays as it was written, and a story is shown in that
  language where it has a version in it. The tree's title is the instance's; `TITLE` gives the
  export another one (nothing on the instance changes).
- **Maps** need a connection, as on the site.
- **When webtrees is updated,** the export refuses to run until it was tried with the new version:
  `make export-test`, and when that passes, add the version to `TRIED_WITH` in `tools/export.php`.
  (The export reads the pages as a member who is in no table, which relies on how webtrees works
  inside.)

`make export-test` tries the whole thing on the made-up family in a throwaway instance of its own
(another compose project and port, a copy of the app in a temporary folder; it never touches this
folder's `./data`), and opens the folder in Chromium, Firefox and WebKit as a relative would
(`tools/export/browser.test.js`): run it before every commit that touches the export or the script
of a page. The browsers come in one image (`BROWSER_IMAGE` in the Makefile, about 3.5 GB, fetched
on the first run); the library that drives them is fetched once into a Docker volume of its own.

## Open points

About the app; what concerns one server is in its `INSTANCE.md`.

- Geschichten, not built yet: `warum` is checked and kept but shown nowhere.
- Aufgaben, not built yet: a reminder mail when a task is taken over or its deadline passes, a
  release of costs before someone pays, dependencies between tasks (one waits for another).
- Static export:
  - Its test opens it in Chromium, Firefox and WebKit, on the made-up family. Not tried: Safari
    itself, a phone, and what only a large tree shows (the test's family has 141 people).
  - Without a connection a map shows the outline map (borders, coasts, large rivers, names). It is
    coarse (1:110m): small islands are missing, and close up there is little to see. Tried in the
    three engines on the made-up family, with every request outside the folder refused.
  - An export is larger than it has to be: every task's page carries the names of the whole family
    (as on the site), and every person's page the same head, menu and texts. For a tree of 700
    people with 850 pictures: a folder of about 280 MB, a zip of about 160 MB, in three to four
    minutes. The pictures are 125 MB of that; `WIDTH` and `WIDTH_EVIDENCE` make them narrower.
  - On a server that is in use, other readers write session rows while an export runs; that the
    export itself writes nothing is tried on the throwaway instance, which has no other reader.
- Stammbaum, the tree view's layout (`docs/architecture.md`, "The map layout"):
  - **Gaps, a task of its own.** Between the people of a column the tree leaves empty stretches, up
    to 74 card heights on the larger real tree with siblings and surroundings shown (measured
    30 December 2026; they are older than that day's work). People beyond the anchor's own
    pedigree are fitted into the nearest free rows and then only change places: nothing moves
    them together. What is wanted is to close up, not to sort anew: shorten the empty stretches
    without bringing back crossings, and measure height and crossings as drawn before and after.
  - Crossings: the default view of both real trees has none as drawn. With everybody on the map
    485 are left on the larger tree and 9 on the smaller. The sweeps still count link by link
    (`cost`), the exchanges and the carrying count as drawn (`drawnCrossings`); letting the sweeps
    count the same way was left, since the last step brought 16 per cent and this one is a deeper
    change for less.
  - Two cards lying on each other were seen once on the live site with siblings and surroundings
    shown and could not be reproduced: at rest the layout has nobody closer than a row, for every
    combination of the two switches.
- `make configure` is not yet tried on an instance started with `make up` ("A fresh instance").
