# Architecture

How the modules in `modules/` work. Rules for working in the repo are in `CLAUDE.md`, running the
server in `docs/operations.md`.

## Stammbuch, the theme (`modules/stammbuch/`)

The Stammbuch theme: all styles in `resources/css/theme.css` (tokens `--fb-*` on `:root`, dark
mode overrides). Among the tokens is the type scale, `--fb-text-xs` to `--fb-text-2xl`: every
text besides the page title is one of these sizes, in the theme and in every module
(`theme-tokens.test.js` holds them to it; the map of the Stammbaum sizes its own labels in the
script, with the zoom). Buttons, chips, tabs, fields and cards follow the rules in `CLAUDE.md`,
"Design": each module writes them in its own stylesheet under its own prefix, with the same
shapes and heights. It stacks all individual-page tabs (`views/individual-page-tabs.phtml`; a script a tab brings
along moves to the end of the page, so it finds the page's scripts, as the map of the places tab
needs Leaflet); view
overrides only register while Stammbuch is the active theme (webtrees boots only the active theme).
It also gives the menu its first entry, "Start", and arranges the header: one row from 1200px
(title, menu, search, account), below that the menu in a second row, wrapping on phones (never scrolling: that would clip its dropdowns).
The search is a magnifier whose field slides out to the left over the menu (`header-search.js`);
open, the magnifier searches and an × closes and clears it, Escape or leaving the field closes it.
`userMenu()` puts the user's pages and "Sign out" into one "Account" menu (English text
"Your account"), next to the languages; there is no theme switcher. The person page's section
links scroll smoothly (unless the system asks for reduced motion) and wrap instead of scrolling
out of sight; a section without data is greyed out but stays open, to add something. Its
"Families" (`views/relatives-tab.phtml`, `relatives-family.phtml`) and the family page
(`views/family-page.phtml`) show people as tiles (`views/person-tile.phtml`: role, name, life
dates, colour by sex, the person themselves marked); the ways to add someone are folded into one
"add" per family. Without a picture the header shows the initials. Signed in, the site's address
leads to the tree's home page, not webtrees' "My page" (`process()`, a middleware); the account
menu has no "My page" or block editing.

A video is shown without loading anything from its host until someone asks for it. The research
names a video by its address on YouTube or Vimeo (in a story's text, or as the file of a media
object at a person: `docs/operations.md`); the server turns it into the video's id
(`Stammbaum\Video`, tested; `StoryHtml` for a story's text, `GraphExtractor` for a media file:
`video`): YouTube's own id, or `vimeo:<number>` with `:<key>` for a video that is not listed
there. The page shows a tile drawn by the theme alone: `a.fb-video` in a story, `i.fb-play` in the
place of a thumbnail among a person's pictures (Stammbaum details, Personen "Bilder", a task's
documents). A click on an element with `data-video="<id>"` (`data-video-title`) plays it: with
`data-video-inline` where the tile stands, otherwise over the page. The player is an `iframe` to
`youtube-nocookie.com` or to `player.vimeo.com` with tracking switched off (`dnt=1`)
(`resources/js/video.js`, no DOM, tested, knows the addresses; `lightbox.js` plays), sandboxed so
it cannot move the page, and told the site's address only (`referrerpolicy`: YouTube refuses a
player that names no site). Closing the player removes it. On paper a video is its name and
address. webtrees' own pages show such a media object as a link.

One viewer for every picture (`resources/js/lightbox.js`, on every page through `bodyContent()`
and `views/lightbox.phtml`): a click or Enter on a picture opens it over the page on a dark
ground, where it is enlarged and moved with the buttons, the wheel, a double click, the keys
(+, -, 0, arrows) or two fingers, and saved; several pictures that belong together are turned
like pages (arrows, the arrow keys, a sideways stroke over a whole picture). `resources/js/zoom.js`
(no DOM, `tests/zoom.test.js`) has the arithmetic: a picture is never smaller than whole and
never larger than four times its own size, its edges never come inside the window. A page opens
the viewer by saying so on the element, never by calling it: `data-lightbox="<address>"`, with
`data-lightbox-title`, `-original` (the address in full size: fetched once the reader enlarges,
and what is saved), `-name` (the file name to save under), `-more-href` and `-more-label` (a
link to the picture's record); `data-lightbox-group` on an element makes the pictures inside it
one set. A picture that is no link or button gets the place of a button. webtrees' own pictures
of media (`a.gallery`) open in the same viewer instead of webtrees' colorbox. Hooked up: a
story's and the lexicon's pictures, the pictures in the Stammbaum's person details and on the
People page, the Documents page, and every media picture webtrees itself renders. A picture
that leads somewhere (a story's tile, a portrait on a person's card) still leads there. On a large screen the viewer is a box over the page, in the page's own colours, with the page in sight around it; a click there closes it. On a small one it fills the screen, dark, because the picture needs every pixel.

## Stammbaum (`modules/stammbaum/`)

One chart with three views of the same people, switched on the page (Baum | Lupe | Zeit,
`?ansicht=baum|lupe|zeit` in the address; without it the view used last opens). It replaces webtrees' pedigree chart
(`pedigree_chart` is disabled). 'Baum': cards on a flat plane
(`flatView`/`zoomAt` in graph.js), zoom with buttons, pinch or ctrl+wheel around the pointer, details
grow with the zoom, people not connected to the anchor are left out. The tree view spreads the
columns sideways only as far as needed: each gap gets room for its lanes (`columnScale()` in
graph.js, widths from the lanes at rest), cards keep their width. It draws its lines like a metro map: each
family gets a lane in the gap right of the parents' column (`laneTracks()` in graph.js, from
the rest positions). For every two families whose lines share heights it is decided which runs
left of the other, the way round that crosses less, the pairs with the most to gain first and
never in a circle; a family's lane is the longest chain of families left of it, so families
whose lines never share heights share a lane (they have to end half a row apart at least:
closer, the end of one and the start of the other read as one line). Until 30 December 2026 neighbours of a top-down
list were swapped, which never compared two families once a third stood between them; on the
real tree's default view the gaps had 66 crossings that way and have none now (with 37 lanes
instead of 25), and with everybody on the map 367 instead of 463 (with 56 lanes instead of 66).
Lines run across, along the lane and across
again, with rounded corners, so vertical runs never lie on top of each other. (For an hour on
30 December 2026 the tree drew curves as the lens does; Tom looked at them and wanted the
corners back: "das war besser".) A child linked to a second family of parents, the candidate
beside the one that counts, gets that line drawn as a questioned link. A line leaves a card
a little below its middle and enters one a little above it (`PORT`): people of two neighbouring
columns stand on the same rows, and the line going out of one and the line coming in to the
other lay on each other in the gap and read as one line. The lanes follow
the current positions (recomputed while the map moves, lines glide to a new lane), so families
the lens pulls together never share one. In the layout's sweeps brothers and sisters pull each
other a little (`siblingPull`), so a family's children stay together and fewer lines cross. 'Lupe': the fisheye map.
`lupe.js` holds both; layout, physics and camera are shared, so switching keeps the same people in view.

- `GraphExtractor.php` reads the tree through the webtrees API (privacy applies) and hands
  raw people/families/events/media to the browser. No graph maths in PHP. It shows the accepted
  state: records are built without pending edits, which are only flagged (`pending`; the workflow is
  in `docs/operations.md`, "Suggestions"). Years are Gregorian (`Date::gregorianYear()`). A date
  that qualifies its year (ABT, EST, CAL, BEF, AFT, BET …) also carries `yearText`, the year as
  the cards show it in the reader's language ("about 1860", "after 1917"): `lifespan()` in
  graph.js and in the extractor keep it, so "last seen alive in 1917" never reads as "died 1917".
- `resources/js/graph.js` holds all maths (confidence, generations, layout, filter) without
  DOM; `make test` runs its tests (`node:test` in a throwaway container). Fixtures are
  synthetic: never commit real family data.
- Confidence is the strongest chain from the anchor: each step multiplies the status of the link
  to the parents (`STAT` under `FAMC`) with the evidence for the step. Where the link itself is
  cited (`linkQuay`: the best `QUAY` of a citation under the child's `FAMC`, the record that names
  the parents), that citation decides: a proven link cited with a primary source gives the parent
  full weight even where the parent's own record has none, and one cited with a secondary source
  counts 0.9 however well the parent is documented. Without a citation on the link the evidence
  is the best `QUAY` anywhere in the record of the person reached (`quay`: at the person, under
  the name, an event or a residence).
- The map layout (`layout()` in graph.js) is built around a root person in four steps:
  1. a fixed frame: root with partners and descendants, siblings, parents and grandparents
     (each child between its parents, paternal siblings above, maternal below), packed by contours;
  2. everyone else fitted in as whole families in the nearest free space;
  3. sweeps that pull those people towards their relatives inside their gaps, weighted by closeness
     to the root (near links count most), keeping only improvements.
  4. exchanges: a sweep moves each person towards their people and can leave two neighbours the
     wrong way round (a couple with her above him while his parents stand above her father, so
     that the two lines cross). In every column two neighbouring blocks (a person with the
     partners beside them) change places, or a block turns round, where that takes out crossings
     or, with as many crossings, makes their links shorter.
  Steps 3 and 4 do not count the same thing. The sweeps (`cost`, `countCrossings`) take every
  parent-child link as a line of its own, which makes a couple with several children cross
  itself. The exchanges count the lines as they are drawn (`drawnCrossings`): a family's lines
  meet in one hub at its parents' mean height and run from there to each child, and two families
  cross where their hubs stand one way round and two of their children, or two of their parents,
  the other. On the two real trees (30 December 2026) the default view has no crossing left that
  way (3 before the exchanges), and with everybody on the map 9 instead of 19 and 578 instead of
  749.
  5. carrying: a block whose families cross somebody is carried past up to six neighbours, up and
     down, one at a time, and stays where they cross least (with as few crossings: where its
     links are shortest). Two blocks that would have to pass a third are not freed by step 4. On
     the larger real tree with everybody on the map this leaves 485 crossings of the 578, in
     about half a second for 818 people; the default views were free of crossings before it. A
     family's reach (the rows its lines span) is remembered, and families whose reaches do not
     meet are not compared: that halved the time of step 4 as well.
  Next: let the sweeps count as steps 4 and 5 do.
  The frame of step 1 reaches two generations up on purpose. Tried and dropped on 30 December
  2026, measured on two real trees: the strict pedigree all the way up (the anchor's ancestors'
  own lines then never cross, but all crossings rose by a quarter and by more than double, because
  the side branches fit worse around a bigger frame); a band of its own for the descendants of
  every brother and sister (a third fewer crossings on the larger tree, but it was 40 % taller and
  the anchor's parents stood 119 rows apart; more crossings on the smaller one); and exchanges
  inside the sweeps with crossings first (up to a third fewer crossings, over a second per view).
  (Those counts were link by link, see above: compare arrangements by them, do not read them as
  what the eye sees.)
  Siblings and further partners grow outwards (father's side up, mother's side down); the inner
  grandparent's siblings go beyond the outer one when that scores better (both variants are tried).
- In the tree view a family's lines are drawn whole as long as they run through the view
  (`inView()`), also to its people outside it, whose cards are not drawn. Before, a line was drawn
  only between cards in the view and shrank to a dashed stub when the parents left it, so long
  branches vanished while the map was dragged. A stub now stands only for somebody who is not on
  the map at all (the siblings switched off).
- The layout is only the rest position, computed once per anchor. `physicsStep()` moves the map:
  damped particles in their generation's column, springs to the rest position and along links,
  the person under the lens pulls relatives in (strength 1/(1+steps)^2, up to 3 steps) and holds
  still. Each column keeps its rest order without overlaps (`place()`, pool adjacent violators);
  someone on the wrong side of others glides past at most half a row per step, and the velocity is
  what actually moved, so the map settles. Panning only changes who pulls, so nothing jumps. The anchor (lineage, confidence, rest layout) changes on double
  click; the centre button returns to it.
- **The lens chooses.** In the view 'Lupe' whoever comes under the glass while the map is moved
  is the person the card shows, without a click (`underGlass()`; the card follows once the hand
  rests). Letting go settles the glass on them, however far they are (`settle()`): the glass always rests on someone.
  A click on a person brings the glass to them.
- **The map's own motion always runs**, also when the system asks for reduced motion: where
  the camera travels to and how people move to their places is what the map says, not
  decoration. With the setting on, a click used to cut to another place of the map, and the
  arrangement ran one step per touch, so that people stood half way to their places and jumped
  on when the map was next moved. What is decoration (the sheet sliding in, the columns folding
  away, smooth scrolling) follows the system's setting in the stylesheets.
- Who is on the map is `scope()` in graph.js (tested), from two switches that do not depend on
  each other. Both off: the direct line alone (`directLine()`: the anchor, ancestors, descendants
  and the partners of anchor and descendants; no siblings, in-laws or step-parents). "Geschwister"
  adds the brothers and sisters, half ones too, of the anchor and of each ancestor, without their
  own families. `restrict()` cuts the model down to them, which then goes through the same
  analysis, layout and physics. Picking someone hidden (list, person column, the anchor search above
  the list) makes them the anchor.
- `resources/js/lupe.js` is the UI; everything from person data goes through `h()` (text only).
- Route: `/tree/{tree}/stammbaum/{xref}`; the xref is the anchor.
- The lens radius follows the stage size; `spread` (zoom buttons, pinch / ctrl+wheel) sets how much
  of the world fits under it. Person column and list can be hidden (remembered in localStorage),
  and the whole chart can go full screen.

The "Umfeld" switch keeps everyone else on the map, faint (people and their lines), around the
strong direct line: one sees how the family goes on around the anchor, also in later generations.
Both switches are remembered per browser; a first visit starts with both off.

A time ruler above the map, in the gap under the page's menu (`#lupe-ruler`, inside the map
under the toolbar in full screen), moves with both views: a tick every ten years, the fifties
bigger, the centuries labelled with a faint line down the map. The columns are generations, so
`columnYears()` pins each column to its median birth year (a column without years estimated
from its neighbours, 30 years a generation) and `timeRuler()` spreads the years linearly between
the columns as they are on screen, the lens' squeeze included (both in graph.js, tested).

The third view, 'Zeit' (`?ansicht=zeit`), is a journey back through the years instead of a map,
seen by someone who walks it: the ground runs up the picture to a far end under the year the
traveller stands in. What happened in that year stands at their feet in full size and can be
read; what lies further back stands higher up and smaller (far off a plain tile without words).
Scrolling, dragging, spreading two fingers, the arrow keys, the two zoom buttons (ten years) or
the line at the bottom walk into the past: what is passed sinks away at the feet, what lies
behind it grows. People stand at the year they were born (someone known only by a death a
lifetime before it), stories at the year they begin. The way in the middle carries the years
(every tenth, the single ones just ahead as on a ruler), the times the stories name
(`epochen.json`) as tinted stretches, named where the traveller enters them, and, where the
picture is wide enough, the stories themselves; the father's people stand in lanes on its left,
the mother's on its right, everyone else where there is more room. On a narrow picture the way
carries the years only and the stories stand on the side of their people. How many lanes a side
has and how wide a card is follows from the room (`layout()`); far off the ground keeps some of
its width, so the lanes stay apart. The times of the year the traveller stands in are named
under that year. It shows who the map shows (the anchor, "Geschwister", "Umfeld", the filters
dim), a story when someone it is about is on the map, and every picture of a time. As on the
map, a click on a person opens their details, a double click makes them the anchor (the
traveller stays in their year), and a mouse resting on a card brings it to the front and shows
the popover of the map beside it; a story's card leads to the story; someone chosen in the list
is walked to. `time.js` (no DOM, `tests/time.test.js`) has the arithmetic (`project()`,
`sides()`, `entries()`, `layout()`, `place()`, `band()`, `marks()`, `steps()`), `zeit.js` draws
it as plain elements moved by transforms, only what is in sight. The way is cut where nothing
stands for a long time (`warp()`): one far thing, a picture of a time that begins centuries
before anyone of the family, would otherwise make the traveller walk through hundreds of empty
years. A stretch of more than 40 years without anything is walked in a few steps, with ten
years of ground left on each side; the cut shows as a gap in the way and says which years it
leaves out. So the traveller stands at a place on the way, not in a year: what is drawn and
walked is measured in places, what is said in words (the year above, the marks, the line under
the picture) is a year. `lupe.js` tells it who is on
the map and what is chosen (`update()`) and hears whom someone picked, pointed at or made the
anchor. The server adds what it needs to what it sent already: a story's kind and picture and the epochs (`GeschichtenModule::forTree()`), and a
person's own picture where the tree gives them one (`pic`, asked for only when the record has
a picture: `GraphExtractor::person()`).

Stories on the map (when the Geschichten module is there, `StammbaumModule` puts its stories into
the page data as `stories`): `graph.js` has the logic, tested: `storyIndex()` (the stories of
each person and of each link, how many someone is at the centre of), `storyShade()` (full, half
or pale for a person, a parent-child link, a couple), `storyRelated()` (the stories to read on
with), `frame()` (the camera that takes in a
group of people) and `yearX()` (where a year lies on the time ruler). `lupe.js` draws the
counters on cards and the dots on lines, and, while a story is shown (`showStory()`), shades
people and links by it, marks its years on the ruler, flies the camera to its people and fills
the story's box with its title and a small Leaflet map of its places; the map then holds,
besides what the two switches ask for, the story's people and the way from the anchor to them
(`storyKeep()`, handed to `scope()` as `also`), so the anchor stays. The person
panel lists a person's stories; the address keeps the story (`chartUrl()`).

## Statistik (`modules/zahlen/`, "Family in numbers" in English)

Replaces webtrees' statistics chart (`statistics_chart` disabled) with one
page to read: headline, tiles, births per decade, ages at death, men and women, names, jobs, birth
places. It reads the same privacy-filtered data as the Stammbaum (`Stammbaum\GraphExtractor`), so
the Stammbaum module must be installed and enabled; links go to the Stammbaum.
`resources/js/stats.js` computes the figures without DOM (tested by `make test`), `zahlen.js` draws
them as plain SVG and HTML. Chart colours: one series in the theme's primary; men and women in a
blue/magenta pair checked for colour-vision deficiencies. Lists sit under `.fz` so webtrees'
`[dir] ol` padding does not win.

## Menu and pages

One slim menu, every page answers while you type or click (no form to send):
Start (the theme's menu entry; the home page shows the Aufgaben block "Was du für die Familie tun
kannst" and the Statistik block, which greets the member ("Hallo <first name>, wen suchst du?" over the person search) and shows the tiles People, Time span, Places and Proofs (every source named at an event)) · Stammbaum · Personen (`modules/personen/`: everyone with search, filter chips and the
pictures; the header search lands here too, as module middleware on webtrees' SearchQuickAction,
an XREF still opens its record, and suggests people while typing: `header-search.js`, added to
every page through `ModuleGlobalInterface::bodyContent()`, loads the names once from
`getNamesAction()` (through GraphExtractor) and ranks them with `suggest.js`, which forgives
umlauts written out, unfinished words and small typos; its tabs People, Pictures, Anniversaries and Statistics: the Gedenktage module, `modules/gedenktage/`, renders the anniversaries a year ahead from `stats.js` `anniversaries()` as that tab with `panel()`, the Zahlen module its statistics as the fourth tab the same way; their old addresses lead there (`#gedenktage`, `#statistik`), they have no menu entries of their own) · Aufgaben (`modules/aufgaben/`, below) · Geschichten (`modules/geschichten/`, below; only once stories are loaded). The header is the same bar on every page: the window's full width (the page below keeps its own column; the Stammbaum fills the window) and, on wide screens where it is one row, fixed at the top; `--fb-header-h` tells sticky parts of a page where to start. The home page is the Statistik block alone; with the Aufgaben module it shows two tasks the member could take on among its sections (`AufgabenModule::homePanel()`). The People page also has the tab "Neu": what the imports changed (`tools/updates.js` writes `data/updates.json` in `make tree-import`; `resources/js/updates.js`, tested, narrows it to the member's own tree and names the changes; `news.js` draws the rows, also for the box "Neu in deinem Stammbaum" that the Statistik block shows on the home page through `PersonenModule::homePanel()`). The header's right side is one Account menu (theme, `userMenu()`): tasks, person, account, "Sprache: …" (leads to the account page, where the language is chosen), control panel, sign out; signed out, webtrees' language menu and "Anmelden". The person panel of the Stammbaum names how someone is
related to the anchor (`relationship()` in graph.js: path and German name) and draws the way on
the map, in place of webtrees' relationships chart.

Disabled: the stock menus (trees, charts, lists, calendar, reports, search), the clippings cart,
all stock charts except the Vorfahrenkarte (needs place coordinates), statistics and
relationships. The home page has only the "Familie in Zahlen" block in its main column.

A page carries only what it shows, and `GraphExtractor` reads only what a page carries. The
notes the research writes at people and events are most of what is on record (three of four
megabytes on 2026-12-22), so no page gets them for everyone:

- `skeleton()`: who is whose child and partner. For a page that only has to know who belongs
  to whom (whose stories are "mine").
- `chart()`: everyone with name, dates, occupation, how well sourced, the family's links. What
  the Stammbaum's map draws, lists and searches; through `outline()` (who is who and whose
  child, with the years of a life; tested in `tests/OutlineTest.php`) also what the task and
  document pages and the header search need.
- `facts()`: `chart()` and what happened to everyone (events with place, date, sources and
  pictures, no notes). For the pages that count and list: statistics, people, anniversaries.
- `details()`: everything about one person, notes included, their events in order of time.
  The Stammbaum asks for it through `/tree/<tree>/stammbaum-person/<xref>` when someone rests
  on that person (after 150 ms, so the click finds it there) or opens them: `lupe.js` keeps
  each answer (`graph.js` `once()`: fetched once, a failure tried again on the next asking)
  and puts it into the model (`addDetails()`); the panel shows a line while it waits, only
  when that takes a moment, and a way to try again when it failed. What it sorts apart for
  the page: `notes` are the notes written at the person; `chains` the chains of evidence that
  name them (shared notes of the research with a `REFN K<n>`; `GedcomText::noteKind()`, tested,
  tells them from a story's text, `REFN G:<key>`, and from the papers of the research as a
  whole, which are no notes at a person and are left out); `cited` every citation in the record
  with its page and where it stands (the name, an event, the link to the parents); an event
  carries the page of each citation, the first year its date can mean (`from`) and whether the
  date says more than its year (`vague`). `sourceMedia` are the facsimiles that lie at the
  sources themselves, also of the sources a chain names.

**The person card and the sheet** (`lupe.js`, `lupe.css`). The card on the left says who someone
is in a few lines, so a family can be walked through person by person: picture (it opens large
in the theme's viewer once the person's details are there: `portrait`), name, years and
occupation, how they are related to the anchor, how sure the chain to them is, their life with
one line per event (a span of years stands where it begins and keeps its own words), their
family, their stories. Of several occupations the card names one (`job`,
`GraphExtractor::mainOccupation()`, tested: the one without a date, else the latest); the
stations of a career, each an occupation with its date, are lines of the life. `occupation`
stays all of them in one text, for searching and for the statistics. Nothing in it is long. What stands behind a person opens in the sheet
beside the card (`#lupe-sheet`, a dialog that is not modal, over the left of the tree; on a
small screen it takes the pane): **Belege** (how sure and why, the chains of evidence, the
sources with where they are cited and their facsimiles), **Notizen** and **Bilder** as its tabs,
or what one event says (its notes, sources and pictures). The sheet about a person follows the
card while the map is moved; Esc closes it, and the focus goes back to what opened it; a click
anywhere else puts it away as well, as a popover goes. From one person to the next the card
changes hands calmly (`renderPerson()`): what it showed fades, it waits a moment for the new
person's details so that it is drawn once and not twice, then comes in. The research
writes for itself, so its texts are taken apart for a reader in `graph.js` (tested):
`chainOf()` reads a chain (the claim; the status line with its status word and the day it stands
as of; the people; the sections with the family's own labels). The words of that format are the
family's language's: the status words and the three labels the page reads (status, people, as
of) are known in German, English and Spanish, as the research tools' language pack has them
("Format words"), and the page shows its own word for a status. `richText()` turns the people a line names into links that walk
on and drops paths into the research folder and bare references to sources, `noteHead()` takes
the word in capitals a note opens with as its heading, `evidence()` lists the sources of a
record, the best first. A story opens in the same sheet, from its line in the card or from its
marker on the tree (the counter at a person: the stories they are at the centre of; the dot on a
line: the stories about that link; one opens at once, several are offered): its people stand out
on the map and its text is read beside it, with the map of its places. A story picked from the
list on the right opens the same way. While the sheet reads a story, the story's own small box
on the tree is not shown (the sheet says all it says); it comes back when the sheet is put away
and the story is still shown on the tree, and its title opens the sheet again. On the way through time a story's card opens the
sheet as well, and the way stays where it is (leaving for the story's page and coming back
would start it anew); the card is still a link, for a new tab. The text comes from the Geschichten module as plain
values (`/tree/<tree>/geschichten/<key>/text`, `StoryHtml::tree()`, tested), because this page
builds its elements itself and takes no HTML: a person the text names walks on to them, another
story opens in place.

**The evidence in two places** (`resources/js/belege.js`, `resources/css/belege.css`). What stands
behind a person is drawn by one script: the sources with where they are cited and their
facsimiles, the chains of evidence, the notes, the strip of pictures. The sheet beside the tree
uses it, and so does the section "Belege" on a person's own page (the module is a tab of
webtrees' page: `person-evidence.phtml`, `person-evidence.js`). That page asks for the person's
details where the tree asks for them (`StammbuchData.load()`), so it carries only their address
and the texts its two scripts show; `details()` names the people the texts mention (`names`), for
a page that has no tree to look them up in, and there such a person leads to their own page.
The tree adds what only it knows: the measure of the chain to the anchor. `belege.css` also
defines the colours both use (`--lupe-*`), and the tree's page loads it before `lupe.css`.

Reading everyone, webtrees would look each family, person and source up one at a time whenever
a record refers to another: `rows()` hands it the rows that are read anyway, so those lookups
find them in its cache for the request. A page that needs the family twice (the home page: for
its statistics and for the tasks) reads it once and passes it on. The lists are drawn whole:
524 people take 10 ms to draw, so there is nothing to gain from drawing them in parts.

All pages read `Stammbaum\GraphExtractor`, so the Stammbaum module must be enabled; Gedenktage
also needs Familie in Zahlen (`stats.js`). `GraphExtractor` gives dates known to the day a
`day` ("MM-DD") for anniversaries.

## Geschichten (`modules/geschichten/`)

Shows the stories the research repo writes (format and rules: `docs/operations.md`, "Geschichten").
`tools/geschichten.js` checks a stories folder and copies it; the Makefile swaps it in.
`Stories.php` (plain PHP, tested) reads `data/geschichten/geschichten.json` and narrows it to what
one member may see (`heads()`: finished stories, none with a protected person at its centre or
beside it, protected people who are only mentioned left out, related stories only those the
member sees too, and each story in the version of the reader's language where it has one:
`sprache`, `sprachen`, `textPath()`); `LanguageFlag.php` (plain PHP, tested) draws the small flag
beside a language's name on a story's page; `StoryHtml.php` (plain PHP, tested) makes a story's text safe: it
parses it as a browser does (PHP's HTML5 parser), keeps only the tags and attributes of prose,
rewrites pictures to the module's own route, prefixes ids, turns `@I21@` into names and links and
`G:<schluessel>` into a link to that story (or into plain words, when the member may not read it).
`GeschichtenModule.php` has the menu entry and three routes, all behind login: the index, a story
(`/tree/<tree>/geschichten/<schluessel>`, with `?sprache=<code>` in the version asked for) and a picture (served only when a story the member may
read shows it). The index is drawn in the browser: `resources/js/stories.js` (tested, no DOM)
filters (line, place, years, person, kind, how we know), orders, counts what the filters offer,
groups the places by region and country (`placeGroups()`), knows whose stories are a member's own
(`own()`: the member's tree as graph.js `scope()` gives it with brothers and sisters, from the
skeleton of the family that `GeschichtenModule::kin()` takes from `GraphExtractor`), puts the
stories in the order to read them (`reading()`, `around()` for the story before and after,
`mapPoints()` for the map of all places; a picture of a time, `isEra()`, comes with the stories
of its epoch in `chosen()` and stands before the first of them in `reading()`), lays the epochs
as bands in rows (`epochLanes()`), packs the time line into rows and keeps the choices in the
address; `index.js` draws the tiles, the time line (one bar per story, two
handles for the years) and the filters; `dom.js` has what both pages share (`h()`, the
speech-bubble sign for a story someone told), `picker()`, the field with a list that person
and place are chosen with (a combobox with a listbox as the WAI-ARIA practices describe it; what
fits what is typed comes from the header search's `suggest.js`, so umlauts written out and small
typos are forgiven), and what a text and its places need: `refLinks()` (chain numbers as links to
their notes, split by `stories.js` `linkRefs()`), `figures()` (captions under pictures) and
`map()` (numbered pins on webtrees' Leaflet, places bundled by `stories.js` `bundle()`). A story
page reads like a chapter of a book, one column of about 65 characters; `story.js` adds the line
of facts, the sign and the map of the story's places. Beside the text, rendered in PHP: who is in it by role, the places, how we
know; under it the story before and after (`story.js`, from the choices in the address) and
"Weiterlesen", the related stories as the tiles of `at.phtml`. The boxes beside the text are the
margin of a chapter and are set so that they do not pull the eye off it: three small sizes, one
weight but for a box's name, the text colour and its muted shade, the accent only under the
pointer and on the map; a story's sources are a list, the short ones (a chain's number) on one
line, every title on its own and cut after three lines (`Stories::sourceLines()`). The print
rules at the end of `geschichten.css` leave one story on paper.

Words the lexicon explains: `StoryHtml` turns `L:<schluessel>` into a link to the word in the
lexicon and marks it (`class="gs-term"`, `data-term`); the story page carries what the lexicon
says about the marked words once (`#gs-terms`: not shown on the screen, a list on paper), and
`story.js` shows a copy of it as a note at the word (hover, tap or Enter; the note has the way
to the lexicon). `Stories::epochs()` and `Stories::lexicon()` read `epochen.json` and
`lexikon.json`; the lexicon is a page of its own (`/tree/<tree>/lexikon`, `lexicon.phtml`,
rendered in PHP; `lexicon.js` narrows it while typing) that shares the menu entry with the
stories: `tabs.phtml` shows the two as tabs once a lexicon is loaded. The note at a word is
`dom.js` `wordNotes()`, for a story and for a person's page alike: `OccupationWord.php` takes
the place of webtrees' element for `INDI:OCCU` (registered in `boot()`), `Stories::explain()`
(tested) finds the lexicon's words in an occupation, and on a person's page the module adds its
styles and `person.js` (`ModuleGlobalInterface`), which builds the note from the text that
comes with the word.

Colours of the epochs: `stories.js` `regionSlots()` gives each region of the epochs one of eight
colours (`--gs-series-1` to `-8` in `geschichten.css`, with their own values for the dark
theme; both sets checked against the theme's surfaces for colour-vision deficiencies), in the
order of the alphabet so a region keeps its colour. A band is a tint with the colour as its
left edge and its name in the text colour; a legend names the regions.

The stories also show where they belong, each time through this module, so the rules of who may
read what are in one place: `forTree()` hands the Stammbaum the stories for its map (below); the module is a tab
of the person page ("Geschichten", `Stories::forPerson()`), `atFamily()` is a section of the
theme's family page (`Stories::forFamily()`), and `atPlace()` a section of the place page
(`Stories::forPlace()`; the module replaces webtrees' `modules/place-hierarchy/page` view with
its own copy that adds the section). `resources/views/at.phtml` draws all three.

## Aufgaben (`modules/aufgaben/`)

The family's research tasks (format and workflow: docs/operations.md, "Aufgaben"). The page shows no task twice: first "Meine Aufgaben", what the member has taken over and not
finished (`own()`), each row with where it stands (taken over, or sent and waiting for an answer)
and since when (`since()`: the day of the last action, which every action notes in the task as
`_UPDT`), narrowed to one of the two with a chip; then "Für dich", the few tasks put before the
member as cards (`personal()` without what they took over); below, every other task under what there is to do (`byKind()`: ask the family,
write to an archive, ...), one state at a time (free, with others, waiting, finished: chips from
`groups()`), narrowed by importance, the user's four grandparent lines (`lines()`/`lineOf()`)
and search while typing. Only the cards carry a filled button; a row's action is quiet; a task view with the
note's sections, one card per way (first way and alternatives) to copy, print (`#au-print`, a
letter with the sender from the account) or open as e-mail (mailto built on click); actions
take, sent, done (result, which way, files), not possible, release, open again. Personal
suggestions ("Für dich" on the page and the home-page block): `personal()` in tasks.js (what
the member took over and what is meant for them, filled up to three with free tasks; rules in
docs/operations.md); `concern()` says for any one task why it concerns the member ("dein
Urgroßvater" in a row). Also the home-page
block "Was du für die Familie tun kannst", the person-page section "Offene Aufgaben" and
`accountMenu()` for the theme ("Meine Aufgaben (n)").

- `GraphExtractor::tasks()` (Stammbaum module) reads every `_TODO` as it stands now, pending
  changes included, so a task taken over shows at once (flag `pending`, "wird geprüft").
  Multi-line values through `GedcomText::read()` (CONT/CONC, tested in PHP).
- `TaskChanges.php`: the GEDCOM each action writes (tested in PHP); the module hands it to
  webtrees' `updateFact()`, uploads become media objects with `createMediaObject()`: both
  pending changes.
- `resources/js/tasks.js`: note sections, status, importance, groups, family lines, filter,
  mailto, letter (tested); `view.js` shared rows and the action call, `page.js`, `task.js`,
  `embed.js` (block and person page).

## Dokumente (`modules/dokumente/`)

Uploads from the family (format and states: docs/operations.md, "Dokumente"), shown as the
second tab of the Aufgaben page: `panel()` renders it with its data for that page (like the
anniversaries in the People page); its own page is only used without the Aufgaben module, and
there is no menu entry of its own. The panel: drop
zone, file and camera buttons, one card per document (thumbnails, merge and split, a people
picker with the member's lines first via the Aufgaben module's `linesOfMine()` and the header
search's `suggest()`, "Was ist das?"), one request per document with a progress bar; below,
"Meine Dokumente" with the state of each upload. `UploadGedcom.php` writes and reads the GEDCOM
and matches uploads to media objects (key first, checksum as fallback), `Picture.php` checks
files by their contents and makes pictures fit (Imagick: upright, 3000 px, HEIC to JPEG); both
tested in PHP. `resources/js/uploads.js`: grouping, the people list, the state (tested).
Translations are global in webtrees: `translations.test.js` also checks that the same English
text means the same German in every module.

## The static export (`tools/export.php`, `tools/export/`)

`make export` writes the app for one person as a folder that opens without a server
(`docs/operations.md`, "A static export"). There is no second copy of any page for it: the folder
is what the instance answers, made by the same handlers and views, changed in four ways.

- **Asked in the same process.** `tools/export.php` runs inside the container, boots webtrees and
  hands each page to webtrees' own dispatcher with the middleware a page needs, without the ones
  that keep a session or tidy up. What a page writes while it is made (webtrees counts visits) is
  rolled back (`Instance.php`). The pages are read as a member of the family who is linked to the
  person and who is in no table (`Member.php`): the id of the signed-in user, the user, the tree
  they may open and their role in it are put where webtrees looks them up. That relies on how
  webtrees works inside, so the tool runs only with a version it was tried with.
- **Who is outside is not there.** `Scope.php` works out from who belongs to which family whom the
  person can reach, and so who is left out; for one branch (`SCOPE=kin`) it takes the person's
  relatives instead (`kin()`: ancestors, everyone who descends from them, the partner of each;
  `linksOf()` reads who is a child and who a partner from the records, without a disproven
  descent), and the families a relative by blood belongs to. `Stammbaum\Export` (in the module) holds that for the
  process: `GraphExtractor` drops those rows before it makes anything of them, and the modules ask
  it where they name records themselves. For webtrees' own code the places it gets records from
  are replaced (`Limit.php`): someone outside is not found, and a record of the export is handed
  out without what points outside (`GedcomPart::within()`), with the person's name as words where
  its text names such a record. `Export::on()` is also how a module knows that a
  page is for an export: then it shows nothing about accounts and nothing that waits.
- **Addresses become paths.** The instance is asked under an address no real page has
  (`Instance::BASE`), always with paths. `Addresses.php` says where each address leads: a page (all
  pages lie side by side in `seiten/`, so a path is the same from each), a data file, a style or
  script, a picture, or nothing (a source's page, the account, whatever writes); one it does not
  know is an error. `Html.php` applies that to a page read as a document: attributes, the data a
  page carries for its scripts (also inside an attribute), texts inside that data, code written
  into the page. A link that goes keeps its words.
- **One process, many pages.** webtrees is written for one page per process, and an export makes
  every page in one. What webtrees works out "for this request" it keeps: two tabs of a person's
  page (notes, sources) in themselves, a third (media) in the cache of the request under a key
  that does not name the person. Until 28 December 2026 every person's page of an export
  therefore showed the notes, sources and media of the first person. `Fresh.php` lets each page
  begin as a request begins: with an empty cache of the request, and with the modules it had
  (their files can be loaded only once) without what they kept. Against what is not known to be
  kept, every export checks itself: it makes a sample of its pages and data files (people,
  stories, tasks) a second time, in another process and in the opposite order, and compares
  them, leaving out the ids webtrees draws anew each time (`Order.php`); a page that comes out
  differently depends on what was made before it, and then nothing is handed over. That check
  found the third tab, on the first real tree it ran on. `make export-test` tries it with the
  fresh start switched off (`--stale`) and holds each person's page to that person's own notes
  and media. A note's text is limited where webtrees really makes the record
  (`NoteFactory::make()`, which does not ask `new()` as the other factories do).
- **Data without requests.** What a page fetched (a person's details, a story's text, the names
  for the search) is written as a file that hands its content over, and the scripts ask
  `modules/stammbuch/resources/js/data.js` for it: it fetches on the site and loads the file on
  a page of an export (which says that it is one with `data-export` on its root element).

- **A map without a connection.** A map's pictures of the land (its tiles) come from the
  internet, and they are the one thing a page of an export asks for outside its folder. So every
  map of an export has a plain map under its tiles (`modules/stammbuch/resources/js/outline.js`):
  the borders and coasts of the countries and the large rivers, the countries' names in the
  page's language, and the name of each place that has a pin (a pin's `title`). With a connection
  the tiles cover it and the map is what it is on the site; without one, what lies under them is
  what is seen. Nothing asks whether there is a connection. Every map of the app is built by
  webtrees' `buildLeafletJsMap()`, which the script wraps; so the export puts it right after
  webtrees' own script (`Html::freeze()`, `$after`) and writes its data as `daten/outline.js`.
  Names that would lie on one another: the earlier one stays (`keep()`; places before countries),
  worked out again after every move. Where the country the map is in does not show its own name
  (the map is so close that it is out of sight, or a place's name lies on it), the map's lower
  left corner says it (`countryAt()`). The land and the names are two layers, both under the
  tiles. A pin's name comes and goes with its pin: webtrees' own map on a person's page gathers
  pins that lie close into one, and glides them to their places; so where a name stands is
  worked out from the map's own arithmetic (`boxAt()`), not read off the screen, where it may be
  on its way. `make export-test` gives the made-up family's places coordinates
  (`tools/export/fixture-places.geojson`) so that its person pages have that map. The data is Natural Earth 1:110m, public domain, reduced to
  shapes rounded to a hundredth of a degree and names in German, English and Spanish
  (`modules/stammbuch/resources/map/outline.json`, 198 KB; the file says where it is from). At
  that scale small islands and the smallest countries are missing, and close up a border is a
  few straight lines: it shows where a place lies, not its surroundings.

`Pages.php` writes the folder and reads every file once more before it lies there: one that still
names the instance, or points at a record outside, ends the run. `Pictures.php` reduces the
pictures, `Package.php` makes the zip and draws its password. `Stammbaum\Export` also carries
the two things an export knows about people it has no record of: the name of someone outside,
for a text that names them (`named()`, `prose()`), and the address its readers write to
(`contact()`), which a task's page and the foot turn into mail links. The plain classes have
tests in `tools/tests/`; the whole is tried by `make export-test` on the made-up family with
people it has to leave out: `test-instance.sh` starts the throwaway instance, `test.sh` exports
and checks, `check.js` reads the folder, and `browser.test.js` opens it in Chromium, Firefox and
WebKit as a relative would.

## Languages

The code speaks English; every module ships `resources/lang/de.json` (source text => German)
and `es.json` (Spanish). German holds every text the code shows; any other language holds exactly
the same texts.
`Stammbaum\ModuleTranslations` (used by all modules except the theme, which has its own few lines)
hands these to webtrees as custom translations and to the page scripts as `i18n` in their JSON,
already translated for the user's language, together with `lang` for `Intl` number and date
formats. Scripts use `t('text', ...values)`; texts follow sprintf (`%s`, `%%`). Kinship names are
not word-for-word translations but rules per language in `modules/stammbaum/resources/lang/kinship.js`
(German, English and Spanish; other languages get English), fed by the language-free description
that `relationship()` in graph.js returns. A new language = one more `xx.json` per module (and, for
kinship names, rules in kinship.js). Where webtrees itself has a translation of the same English
text, the module's file gives that translation: a different one would change webtrees' own pages.
Checks: `make test` (German complete and nothing unused; every other language with the same texts,
the same values to fill in and one meaning across the modules; no German left in code),
`make i18n-check` (no clash with webtrees' own translations, in each language the modules bring).
