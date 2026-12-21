# Operations

This instance is the family's real server. Written for agents without session memory: everything
about running it is here. Rules: `CLAUDE.md`; how the modules work: `docs/architecture.md`.

- Start/stop: `make up` / `make down` (container `webtrees-theme-m-webtrees-1`, 127.0.0.1:8082).
  Never start a second webtrees container on `./data` (the image rewrites `base_url` in
  `config.ini.php` on every start). After PHP edits `docker exec webtrees-theme-m-webtrees-1
  apache2ctl graceful` (opcache).
- **Back up before every change to the data**: `make backup` copies `./data` to
  `backups/data-<timestamp>` (git-ignored). Restore = stop, copy the folder back, start.
- Data: the research repo (`../research`) owns the GEDCOM. It builds GEDCOM and media and runs
  `make -C ../webtrees-theme-m tree-import GED=<file> MEDIA=<dir>`. A re-import replaces the tree's
  records and deletes webtrees' pending changes; settings, accounts and modules stay (they live in
  the database, not in the GEDCOM). See "Suggestions" for how the family's edits get in.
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
| Default theme | site setting `THEME_DIR` | `_myTheme_` |
| Disabled modules | `wt_module.status` | themes `webtrees clouds colors fab minimal xenea _jc-theme-justlight_ _webtrees-primer-theme_`; menus `trees-menu charts-menu lists-menu calendar-menu reports-menu search-menu clippings`; charts `ancestors_chart descendancy_chart hourglass_chart tree compact-chart fan_chart family_book_chart timeline_chart lifespans_chart pedigree_chart statistics_chart relationships_chart`; map `openstreetmap` (its tiles refuse webtrees' requests) |
| Enabled extra | `wt_module.status` | `esri-maps` (map tiles), the custom modules `_myTheme_ _stammbaum_ _zahlen_ _personen_ _gedenktage_` |
| Home page | `wt_block` (gedcom_id 1) | only `_zahlen_`, main column |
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
2. The research repo collects them with `make -C ../webtrees-theme-m pending` (JSON: id, time, xref,
   user, old and new GEDCOM of the record), checks each against sources, and builds the result into
   its GEDCOM; the member's statement itself becomes a source ("Mündliche Auskunft <Name>, <Datum>")
   with a fitting QUAY. Contradictions go into a NOTE, not silently into the data.
3. It imports with `make tree-import GED=… MEDIA=… PENDING=done`. `tree-import` archives all pending
   changes to `backups/pending-<timestamp>.json` first and refuses without `PENDING=done` while any
   exist, because webtrees' import deletes them. Edits made between `make pending` and the import are
   in that archive; the research repo picks them up from there next time.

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
- Places have no coordinates yet (the research repo works on it), so the Vorfahrenkarte is empty.
