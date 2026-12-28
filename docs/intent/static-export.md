# Intent: a static export of the app for one person

Confirmed by Tom on 28 December 2026, after an interview. This says what is wanted and what is not;
how it is built is in `docs/specs/static-export.md`.

- **Outcome:** One command makes, for a person X, a folder or a zip. Opened by a double click it
  is the app as it is today, without a server and without a login: Start, Stammbaum (Baum, Lupe,
  Zeit), Personen with pictures, anniversaries and statistics, Geschichten with the lexicon, and the
  list of tasks. Searching and filtering work.
- **For whom:** relatives who are to get their part of the Stammbuch without an account.
- **Who is in it:** everyone who can be reached from X over any family link (parent, child,
  partner), the living in full. Whoever is not among them is nowhere in the export: not on the tree,
  not in the alphabetical list, not in the search. Stories, tasks and pictures come along as far as
  they concern these people.
- **The detail page:** for every person in the export a frozen copy of webtrees' own person page,
  with the chains of evidence and the sources with their facsimiles added. Without editing, without
  tasks. A link to a person leads to their frozen page; every other link into webtrees is taken away
  and what it showed stays as text.
- **Pictures:** all of them, reduced to about 1024 pixels in width and optimised.
- **GEDCOM:** the part of the tree that is exported, as a file to download from the foot of every
  page, for someone who wants to go on with it.
- **Maps:** as today with a connection to the internet; without one, a plain outline map with the
  places, which can be zoomed.
- **Password:** optionally a zip with a simple password. The command draws it and writes it into a
  file beside the zip.
- **Foot of the page:** links to the repositories on GitHub, the date, and for whom it was made.
- **Success:** `make test` exports the made-up family and checks that every page loads without a
  server, that no link leads nowhere, and that nobody outside the export appears anywhere.
- **The fixed limit:** one code for the live app and the export, so that the two cannot drift apart.

**Not part of it**

- The original pictures and the files of the research.
- Everything that writes: taking on a task, uploading, suggesting a change, the account.
- Frozen pages of sources, notes, families and media.
- Changes to the card on the left of the tree.

**Order:** first the export with maps that need the internet, then the outline map for offline
use as a second step.

**Where it lives:** in the app. The research framework gets a thin command that starts it and a
paragraph in its rules that says what an export holds (the living with their data).
